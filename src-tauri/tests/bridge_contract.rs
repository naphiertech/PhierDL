use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use phierdl_desktop_lib::bridge::{
    BrowserHandoffPayload, build_bridge_router, build_bridge_router_with_handoff,
};
use phierdl_engine::{
    AddDownloadRequest, CreateQueueRequest, DownloadEngine, DownloadStatus, EngineConfig,
    EngineEvent,
};
use reqwest::Client;
use serde_json::Value;
use tempfile::TempDir;
use tokio::net::TcpListener;

async fn spawn_router(router: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)))
        .await
        .unwrap_or_else(|e| panic!("bind failed: {e}"));
    let addr = listener
        .local_addr()
        .unwrap_or_else(|e| panic!("local_addr failed: {e}"));
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    (format!("http://{addr}"), handle)
}

async fn wait_for_status(
    rx: &mut tokio::sync::broadcast::Receiver<EngineEvent>,
    id: &str,
    expected: DownloadStatus,
) {
    let deadline = tokio::time::sleep(Duration::from_secs(10));
    tokio::pin!(deadline);
    loop {
        tokio::select! {
            _ = &mut deadline => panic!("timed out waiting for {id} -> {expected:?}"),
            ev = rx.recv() => {
                match ev {
                    Ok(EngineEvent::Completed { download }) if download.id == id && expected == DownloadStatus::Completed => return,
                    Ok(EngineEvent::StatusChanged { id: ev_id, status, .. }) if ev_id == id && status == expected => return,
                    Ok(_) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => panic!("event channel closed"),
                }
            }
        }
    }
}

#[tokio::test]
async fn bridge_contract_health_auth_cors_add_and_refresh() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let engine = Arc::new(
        DownloadEngine::open(EngineConfig {
            db_path: dir.path().join("bridge.db"),
            default_download_dir: dir.path().join("downloads"),
        })
        .await
        .unwrap_or_else(|e| panic!("open engine: {e}")),
    );
    let token = engine.get_settings().loopback_auth_token;
    assert!(token.len() >= 32, "pairing token must be auto-generated");

    let custom_queue = engine
        .create_queue(CreateQueueRequest {
            name: "BrowserQueue".to_string(),
            max_concurrent: Some(2),
            ..CreateQueueRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("create_queue: {e}"));

    // Local file server capturing headers and offering an expired URL + fresh URL.
    let captured_headers: Arc<Mutex<Vec<(String, String)>>> = Arc::new(Mutex::new(Vec::new()));
    let captured_clone = Arc::clone(&captured_headers);
    let payload: Vec<u8> = (0..64 * 1024).map(|i| (i % 251) as u8).collect();
    let payload_ok = Arc::new(payload.clone());
    let payload_fresh = Arc::new(payload.clone());

    let file_router = Router::new()
        .route(
            "/protected.zip",
            get(move |headers: HeaderMap| {
                let captured = Arc::clone(&captured_clone);
                let data = Arc::clone(&payload_ok);
                async move {
                    {
                        let mut guard = captured.lock().unwrap_or_else(|e| e.into_inner());
                        for (k, v) in &headers {
                            if let Ok(s) = v.to_str() {
                                guard.push((k.as_str().to_ascii_lowercase(), s.to_string()));
                            }
                        }
                    }
                    let mut resp = Response::new(Body::from((*data).clone()));
                    resp.headers_mut().insert(
                        header::CONTENT_LENGTH,
                        data.len()
                            .to_string()
                            .parse()
                            .unwrap_or_else(|_| unreachable!()),
                    );
                    resp
                }
            }),
        )
        .route(
            "/expired.bin",
            get(|| async { StatusCode::FORBIDDEN.into_response() }),
        )
        .route(
            "/fresh.bin",
            get(move |headers: HeaderMap| {
                let data = Arc::clone(&payload_fresh);
                async move {
                    let cookie_ok = headers
                        .get(header::COOKIE)
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|c| c.contains("fresh=1"));
                    if !cookie_ok {
                        return StatusCode::UNAUTHORIZED.into_response();
                    }
                    let mut resp = Response::new(Body::from((*data).clone()));
                    resp.headers_mut().insert(
                        header::CONTENT_LENGTH,
                        data.len()
                            .to_string()
                            .parse()
                            .unwrap_or_else(|_| unreachable!()),
                    );
                    resp
                }
            }),
        );

    let (file_base, file_server) = spawn_router(file_router).await;
    let (bridge_base, bridge_server) = spawn_router(build_bridge_router(Arc::clone(&engine))).await;

    let client = Client::new();

    // 1. Unauthenticated /health works + CORS allows extension origins and rejects arbitrary web origins.
    let health_ext = client
        .get(format!("{bridge_base}/health"))
        .header("Origin", "chrome-extension://abcdefghijklmnop")
        .send()
        .await
        .unwrap_or_else(|e| panic!("health req: {e}"));
    assert_eq!(health_ext.status(), StatusCode::OK);
    assert_eq!(
        health_ext
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("chrome-extension://abcdefghijklmnop")
    );
    let health_bytes = health_ext
        .bytes()
        .await
        .unwrap_or_else(|e| panic!("health body: {e}"));
    let health_body: Value =
        serde_json::from_slice(&health_bytes).unwrap_or_else(|e| panic!("health json: {e}"));
    assert_eq!(health_body["ok"], Value::Bool(true));

    let health_web = client
        .get(format!("{bridge_base}/health"))
        .header("Origin", "https://evil.example")
        .send()
        .await
        .unwrap_or_else(|e| panic!("web origin health req: {e}"));
    assert!(
        health_web
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none(),
        "non-extension origin must not receive ACAO header"
    );
    assert_eq!(
        health_web
            .headers()
            .get(header::VARY)
            .and_then(|v| v.to_str().ok()),
        Some("Origin")
    );

    // 2. Missing or invalid bearer token returns 401 — even when body is malformed or empty.
    let malformed_no_auth = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .body("not-json")
        .send()
        .await
        .unwrap_or_else(|e| panic!("malformed no auth req: {e}"));
    assert_eq!(malformed_no_auth.status(), StatusCode::UNAUTHORIZED);

    let no_auth = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::json!({ "url": format!("{file_base}/protected.zip") }).to_string())
        .send()
        .await
        .unwrap_or_else(|e| panic!("no auth req: {e}"));
    assert_eq!(no_auth.status(), StatusCode::UNAUTHORIZED);

    let wrong_auth = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth("wrong-token")
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::json!({ "url": format!("{file_base}/protected.zip") }).to_string())
        .send()
        .await
        .unwrap_or_else(|e| panic!("wrong auth req: {e}"));
    assert_eq!(wrong_auth.status(), StatusCode::UNAUTHORIZED);

    // Hop-by-hop framing headers in `headers` are rejected with 400.
    let forbidden_hdr = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/protected.zip"),
                "headers": { "Host": "spoofed.example" },
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("forbidden hdr req: {e}"));
    assert_eq!(forbidden_hdr.status(), StatusCode::BAD_REQUEST);

    // 3. Valid bearer token submits download with cookies/Referer/User-Agent & custom queue.
    let mut rx = engine.subscribe();
    let add_resp = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/protected.zip"),
                "filename": "handoff.zip",
                "cookies": "session=xyz123",
                "referer": "https://downloads.example/page",
                "userAgent": "PhierDL-Extension-Test/1.0",
                "queueId": custom_queue.id,
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("valid add req: {e}"));
    assert_eq!(add_resp.status(), StatusCode::CREATED);
    let add_bytes = add_resp
        .bytes()
        .await
        .unwrap_or_else(|e| panic!("add body: {e}"));
    let created_json: Value =
        serde_json::from_slice(&add_bytes).unwrap_or_else(|e| panic!("add json: {e}"));
    let created_id = created_json["id"]
        .as_str()
        .unwrap_or_else(|| panic!("missing id"))
        .to_string();

    wait_for_status(&mut rx, &created_id, DownloadStatus::Completed).await;
    let rec = engine
        .get_download(&created_id)
        .await
        .unwrap_or_else(|e| panic!("get_download: {e}"));
    assert_eq!(rec.queue_id, custom_queue.id);
    assert_eq!(rec.filename, "handoff.zip");

    let seen = captured_headers
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    assert!(
        seen.iter()
            .any(|(k, v)| k == "cookie" && v == "session=xyz123"),
        "expected Cookie header forwarded"
    );
    assert!(
        seen.iter()
            .any(|(k, v)| k == "referer" && v == "https://downloads.example/page"),
        "expected Referer header forwarded"
    );
    assert!(
        seen.iter()
            .any(|(k, v)| k == "user-agent" && v == "PhierDL-Extension-Test/1.0"),
        "expected User-Agent header forwarded"
    );

    // 4. NeedsRefresh link replacement via /api/v1/downloads/:id/refresh.
    let expired_rec = engine
        .add_download(AddDownloadRequest {
            url: format!("{file_base}/expired.bin"),
            filename: Some("signed.bin".to_string()),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add expired: {e}"));
    wait_for_status(&mut rx, &expired_rec.id, DownloadStatus::NeedsRefresh).await;

    let refresh_unauth = client
        .post(format!(
            "{bridge_base}/api/v1/downloads/{}/refresh",
            expired_rec.id
        ))
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::json!({ "url": format!("{file_base}/fresh.bin") }).to_string())
        .send()
        .await
        .unwrap_or_else(|e| panic!("unauth refresh: {e}"));
    assert_eq!(refresh_unauth.status(), StatusCode::UNAUTHORIZED);

    let refresh_ok = client
        .post(format!(
            "{bridge_base}/api/v1/downloads/{}/refresh",
            expired_rec.id
        ))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/fresh.bin"),
                "cookies": "fresh=1",
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("auth refresh: {e}"));
    assert_eq!(refresh_ok.status(), StatusCode::OK);

    wait_for_status(&mut rx, &expired_rec.id, DownloadStatus::Completed).await;
    let refreshed = engine
        .get_download(&expired_rec.id)
        .await
        .unwrap_or_else(|e| panic!("get refreshed: {e}"));
    let final_bytes = tokio::fs::read(
        refreshed
            .final_path
            .as_deref()
            .unwrap_or_else(|| panic!("missing final_path")),
    )
    .await
    .unwrap_or_else(|e| panic!("read final: {e}"));
    assert_eq!(final_bytes, payload);

    engine.shutdown().await;
    bridge_server.abort();
    file_server.abort();
}

#[tokio::test]
async fn bridge_contract_confirm_mode_202_vs_auto_start_201() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let engine = Arc::new(
        DownloadEngine::open(EngineConfig {
            db_path: dir.path().join("handoff.db"),
            default_download_dir: dir.path().join("downloads"),
        })
        .await
        .unwrap_or_else(|e| panic!("open engine: {e}")),
    );
    let settings = engine.get_settings();
    assert!(
        !settings.auto_start_browser_downloads,
        "auto_start_browser_downloads must default to false"
    );
    assert!(
        settings.notification_sounds_enabled,
        "notification_sounds_enabled must default to true"
    );
    let token = settings.loopback_auth_token.clone();

    let payload_bytes = b"mediafire-binary-content".to_vec();
    let payload_clone = payload_bytes.clone();
    let file_router = Router::new().route(
        "/dl/token-abc",
        get(move || {
            let data = payload_clone.clone();
            async move {
                let mut resp = Response::new(Body::from(data.clone()));
                resp.headers_mut().insert(
                    header::CONTENT_LENGTH,
                    data.len()
                        .to_string()
                        .parse()
                        .unwrap_or_else(|_| unreachable!()),
                );
                resp
            }
        }),
    );
    let (file_base, file_server) = spawn_router(file_router).await;

    let handoffs: Arc<Mutex<Vec<BrowserHandoffPayload>>> = Arc::new(Mutex::new(Vec::new()));
    let handoffs_sink = Arc::clone(&handoffs);
    let router = build_bridge_router_with_handoff(
        Arc::clone(&engine),
        Some(Arc::new(move |payload| {
            handoffs_sink
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .push(payload);
        })),
    );
    let (bridge_base, bridge_server) = spawn_router(router).await;
    let client = Client::new();

    // 1. Invalid URLs and malformed/forbidden headers still fail with 400 in confirm mode.
    let bad_url = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::json!({ "url": "blob:https://example.com/123" }).to_string())
        .send()
        .await
        .unwrap_or_else(|e| panic!("bad url req: {e}"));
    assert_eq!(bad_url.status(), StatusCode::BAD_REQUEST);

    let bad_header_val = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/dl/token-abc"),
                "cookies": "a=1\r\nInjected: bad",
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("bad header req: {e}"));
    assert_eq!(bad_header_val.status(), StatusCode::BAD_REQUEST);

    // 2. Default (auto_start = false): returns 202 Accepted and emits BrowserHandoffPayload without starting.
    let confirm_resp = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/dl/token-abc"),
                "filename": "archive.7z",
                "fileSize": 12582912,
                "mime": "application/x-7z-compressed",
                "cookies": "mf=ok",
                "referer": "https://www.mediafire.com/file/abc",
                "userAgent": "Chrome/130",
                "source": "intercept",
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("confirm req: {e}"));
    assert_eq!(confirm_resp.status(), StatusCode::ACCEPTED);
    let confirm_body: Value = serde_json::from_slice(
        &confirm_resp
            .bytes()
            .await
            .unwrap_or_else(|e| panic!("confirm bytes: {e}")),
    )
    .unwrap_or_else(|e| panic!("confirm json: {e}"));
    assert_eq!(confirm_body["accepted"], Value::Bool(true));
    assert_eq!(confirm_body["mode"], Value::String("confirm".to_string()));

    let received = handoffs.lock().unwrap_or_else(|e| e.into_inner()).clone();
    assert_eq!(received.len(), 1);
    assert_eq!(received[0].filename.as_deref(), Some("archive.7z"));
    assert_eq!(received[0].file_size, Some(12_582_912));
    assert_eq!(
        received[0].headers.get("Cookie").map(String::as_str),
        Some("mf=ok")
    );
    assert_eq!(
        received[0].headers.get("Referer").map(String::as_str),
        Some("https://www.mediafire.com/file/abc")
    );
    assert!(
        engine
            .list_downloads()
            .await
            .unwrap_or_else(|e| panic!("list: {e}"))
            .is_empty(),
        "confirm mode must not auto-start downloads"
    );

    // 3. Enable auto_start_browser_downloads: direct handoff returns 201 Created and starts immediately.
    let mut updated_settings = engine.get_settings();
    updated_settings.auto_start_browser_downloads = true;
    engine
        .update_settings(updated_settings)
        .await
        .unwrap_or_else(|e| panic!("update_settings: {e}"));

    let mut rx = engine.subscribe();
    let auto_resp = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/dl/token-abc"),
                "filename": "silent.bin",
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("auto req: {e}"));
    assert_eq!(auto_resp.status(), StatusCode::CREATED);
    let auto_body: Value = serde_json::from_slice(
        &auto_resp
            .bytes()
            .await
            .unwrap_or_else(|e| panic!("auto bytes: {e}")),
    )
    .unwrap_or_else(|e| panic!("auto json: {e}"));
    assert_eq!(auto_body["accepted"], Value::Bool(true));
    assert_eq!(auto_body["mode"], Value::String("started".to_string()));
    let auto_id = auto_body["id"]
        .as_str()
        .unwrap_or_else(|| panic!("missing id"))
        .to_string();
    wait_for_status(&mut rx, &auto_id, DownloadStatus::Completed).await;

    // 4. forceConfirm=true and media-site URLs still route to 202 Accepted even when auto_start is enabled.
    let force_resp = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": format!("{file_base}/dl/token-abc"),
                "filename": "forced.bin",
                "forceConfirm": true,
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("force req: {e}"));
    assert_eq!(force_resp.status(), StatusCode::ACCEPTED);

    let yt_resp = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "source": "context_menu",
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("yt req: {e}"));
    assert_eq!(yt_resp.status(), StatusCode::ACCEPTED);

    // 5. Sniffed HLS (.m3u8) manifest handoff forwards Origin + Referer and routes as media (202 Accepted).
    let hls_resp = client
        .post(format!("{bridge_base}/api/v1/downloads"))
        .bearer_auth(&token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({
                "url": "https://cdn-stream.example.net/ep4/master.m3u8?token=abc",
                "filename": "Episode 4.mp4",
                "referer": "https://www.miruro.tv/",
                "headers": { "Origin": "https://www.miruro.tv" },
                "source": "sniffer",
                "forceConfirm": true,
                "isMedia": true,
            })
            .to_string(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("hls req: {e}"));
    assert_eq!(hls_resp.status(), StatusCode::ACCEPTED);

    let captured = handoffs.lock().unwrap_or_else(|e| e.into_inner()).clone();
    assert_eq!(captured.len(), 4);
    assert!(!captured[1].is_media);
    assert!(captured[2].is_media);
    assert!(captured[3].is_media);
    assert_eq!(captured[3].filename.as_deref(), Some("Episode 4.mp4"));
    assert_eq!(
        captured[3].headers.get("Origin").map(String::as_str),
        Some("https://www.miruro.tv")
    );
    assert_eq!(
        captured[3].headers.get("Referer").map(String::as_str),
        Some("https://www.miruro.tv/")
    );

    engine.shutdown().await;
    bridge_server.abort();
    file_server.abort();
}
