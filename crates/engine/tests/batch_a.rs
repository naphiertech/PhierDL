#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::Body;
use axum::http::header::{
    ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, ETAG, RANGE,
};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use base64::Engine as _;
use futures_util::stream;
use md5::Md5;
use phierdl_engine::{
    AddDownloadRequest, ChecksumAlgorithm, ChecksumStatus, DownloadEngine, DownloadStatus,
    EngineConfig, EngineEvent, RefreshLinkRequest,
};
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha512};
use tempfile::TempDir;
use tokio::net::TcpListener;

async fn start_server(app: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    format!("http://{addr}")
}

fn deterministic_payload(len: usize) -> Vec<u8> {
    (0..len).map(|i| ((i.wrapping_mul(31) ^ (i >> 7)) & 0xff) as u8).collect()
}

fn parse_range(headers: &HeaderMap, total: usize) -> Option<(usize, usize)> {
    let raw = headers.get(RANGE)?.to_str().ok()?;
    let spec = raw.strip_prefix("bytes=")?;
    let (s, e) = spec.split_once('-')?;
    let start: usize = s.parse().ok()?;
    let end: usize = if e.is_empty() {
        total - 1
    } else {
        e.parse::<usize>().ok()?.min(total - 1)
    };
    if start <= end && start < total {
        Some((start, end))
    } else {
        None
    }
}

fn hex_of(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

async fn wait_for_status(
    rx: &mut tokio::sync::broadcast::Receiver<EngineEvent>,
    id: &str,
    targets: &[DownloadStatus],
) -> EngineEvent {
    tokio::time::timeout(Duration::from_secs(20), async {
        loop {
            match rx.recv().await {
                Ok(EngineEvent::Completed { download })
                    if download.id == id && targets.contains(&DownloadStatus::Completed) =>
                {
                    return EngineEvent::Completed { download };
                }
                Ok(EngineEvent::StatusChanged {
                    id: eid,
                    status,
                    error_message,
                    download,
                }) if eid == id && targets.contains(&status) => {
                    return EngineEvent::StatusChanged {
                        id: eid,
                        status,
                        error_message,
                        download,
                    };
                }
                Ok(_) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(e) => panic!("event channel closed: {e}"),
            }
        }
    })
    .await
    .expect("timed out waiting for status")
}

#[tokio::test]
async fn multi_connection_work_stealing_produces_byte_exact_file() {
    let payload = Arc::new(deterministic_payload(3 * 1024 * 1024)); // 3 MiB > 2 MiB split threshold
    let p_route = Arc::clone(&payload);

    let app = Router::new().route(
        "/big.bin",
        get(move |headers: HeaderMap| {
            let data = Arc::clone(&p_route);
            async move {
                let total = data.len();
                if let Some((start, end)) = parse_range(&headers, total) {
                    let slice = data[start..=end].to_vec();
                    // Artificially slow segment starting at byte 0 so fast sibling workers steal its tail.
                    let slow = start == 0;
                    let chunks: Vec<Vec<u8>> = slice.chunks(32 * 1024).map(<[u8]>::to_vec).collect();
                    let body = Body::from_stream(stream::unfold(
                        (chunks.into_iter(), slow),
                        |(mut iter, is_slow)| async move {
                            let next = iter.next()?;
                            if is_slow {
                                tokio::time::sleep(Duration::from_millis(8)).await;
                            }
                            Some((Ok::<_, std::io::Error>(next), (iter, is_slow)))
                        },
                    ));
                    let mut resp = (StatusCode::PARTIAL_CONTENT, body).into_response();
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    resp.headers_mut().insert(
                        CONTENT_RANGE,
                        HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")).unwrap(),
                    );
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&(end - start + 1).to_string()).unwrap(),
                    );
                    resp
                } else {
                    let mut resp = (StatusCode::OK, data.as_ref().clone()).into_response();
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    resp
                }
            }
        }),
    );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let dl_dir = temp.path().join("downloads");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    let mut events = engine.subscribe();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/big.bin"),
            max_connections: Some(2),
            ..Default::default()
        })
        .await
        .unwrap();

    let ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    let completed = match ev {
        EngineEvent::Completed { download } => download,
        other => panic!("expected Completed, got {other:?}"),
    };

    // With 2 initial segments of 1.5 MiB and segment 0 slowed, worker 1 finishes and steals >1 MiB tail -> >=3 segments.
    assert!(
        completed.segments.len() >= 3,
        "expected dynamic work-stealing to split slow segment, got {} segments",
        completed.segments.len()
    );
    let written = std::fs::read(dl_dir.join("Other").join("big.bin")).unwrap();
    assert_eq!(written.len(), payload.len());
    assert_eq!(written, *payload);
    assert!(!dl_dir.join("Other").join("big.bin.phierdl.part").exists());
}

#[tokio::test]
async fn pause_resume_across_restart_and_detects_etag_change() {
    let payload = Arc::new(deterministic_payload(2_500_000));
    let etag_changed = Arc::new(AtomicBool::new(false));
    let throttle_on = Arc::new(AtomicBool::new(true));

    let p_route = Arc::clone(&payload);
    let e_route = Arc::clone(&etag_changed);
    let t_route = Arc::clone(&throttle_on);

    let app = Router::new().route(
        "/resumable.bin",
        get(move |headers: HeaderMap| {
            let data = Arc::clone(&p_route);
            let changed = e_route.load(Ordering::SeqCst);
            let slow = t_route.load(Ordering::SeqCst);
            async move {
                let etag = if changed { "\"etag-v2\"" } else { "\"etag-v1\"" };
                let total = data.len();
                if let Some((start, end)) = parse_range(&headers, total) {
                    let chunks: Vec<Vec<u8>> =
                        data[start..=end].chunks(16 * 1024).map(<[u8]>::to_vec).collect();
                    let body = Body::from_stream(stream::unfold(
                        (chunks.into_iter(), slow),
                        |(mut iter, is_slow)| async move {
                            let next = iter.next()?;
                            if is_slow {
                                tokio::time::sleep(Duration::from_millis(12)).await;
                            }
                            Some((Ok::<_, std::io::Error>(next), (iter, is_slow)))
                        },
                    ));
                    let mut resp = (StatusCode::PARTIAL_CONTENT, body).into_response();
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    resp.headers_mut()
                        .insert(ETAG, HeaderValue::from_static(etag));
                    resp.headers_mut().insert(
                        CONTENT_RANGE,
                        HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")).unwrap(),
                    );
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&(end - start + 1).to_string()).unwrap(),
                    );
                    resp
                } else {
                    let mut resp = (StatusCode::OK, data.as_ref().clone()).into_response();
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    resp.headers_mut()
                        .insert(ETAG, HeaderValue::from_static(etag));
                    resp
                }
            }
        }),
    );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let db_path = temp.path().join("phierdl.db");
    let dl_dir = temp.path().join("downloads");

    let engine = DownloadEngine::open(EngineConfig {
        db_path: db_path.clone(),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/resumable.bin"),
            max_connections: Some(4),
            ..Default::default()
        })
        .await
        .unwrap();

    tokio::time::sleep(Duration::from_millis(180)).await;
    let paused = engine.pause_download(&added.id).await.unwrap();
    assert_eq!(paused.status, DownloadStatus::Paused);
    assert!(paused.downloaded_bytes > 0);
    assert!(dl_dir.join("Other").join("resumable.bin.phierdl.part").exists());

    // Simulate full app restart.
    engine.shutdown().await;
    drop(engine);

    let reopened = DownloadEngine::open(EngineConfig {
        db_path,
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    let restored = reopened.get_download(&added.id).await.unwrap();
    assert_eq!(restored.status, DownloadStatus::Paused);
    assert!(restored.downloaded_bytes > 0);

    // Mutate remote ETag and verify resume refuses to corrupt the partial file.
    etag_changed.store(true, Ordering::SeqCst);
    let mut events = reopened.subscribe();
    reopened.resume_download(&added.id).await.unwrap();
    let failed_ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Failed, DownloadStatus::Completed]).await;
    match failed_ev {
        EngineEvent::StatusChanged {
            status,
            error_message,
            ..
        } => {
            assert_eq!(status, DownloadStatus::Failed);
            assert!(
                error_message.as_deref().unwrap_or("").contains("ETag"),
                "expected ETag mismatch warning, got {error_message:?}"
            );
        }
        other => panic!("expected Failed on ETag mismatch, got {other:?}"),
    }

    // Restore original ETag, turn off server throttle, and finish cleanly from checkpoint.
    etag_changed.store(false, Ordering::SeqCst);
    throttle_on.store(false, Ordering::SeqCst);
    reopened.retry_download(&added.id).await.unwrap();
    let done_ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    assert!(matches!(done_ev, EngineEvent::Completed { .. }));

    let written = std::fs::read(dl_dir.join("Other").join("resumable.bin")).unwrap();
    assert_eq!(written, *payload);
}

#[tokio::test]
async fn scales_down_on_429_and_recovers_from_dropped_stream() {
    let payload = Arc::new(deterministic_payload(2_200_000));
    let active_reqs = Arc::new(AtomicUsize::new(0));
    let dropped_once = Arc::new(AtomicBool::new(false));

    let p_route = Arc::clone(&payload);
    let a_route = Arc::clone(&active_reqs);
    let d_route = Arc::clone(&dropped_once);

    let app = Router::new().route(
        "/flaky.bin",
        get(move |headers: HeaderMap| {
            let data = Arc::clone(&p_route);
            let active = Arc::clone(&a_route);
            let dropped = Arc::clone(&d_route);
            async move {
                let total = data.len();
                let Some((start, end)) = parse_range(&headers, total) else {
                    let mut resp = (StatusCode::OK, data.as_ref().clone()).into_response();
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    return resp;
                };

                let concurrent = active.fetch_add(1, Ordering::SeqCst) + 1;
                if concurrent > 1 {
                    active.fetch_sub(1, Ordering::SeqCst);
                    return StatusCode::TOO_MANY_REQUESTS.into_response();
                }

                let should_drop = !dropped.swap(true, Ordering::SeqCst);
                let slice = data[start..=end].to_vec();
                let limit_len = if should_drop {
                    (slice.len() / 2).max(1)
                } else {
                    slice.len()
                };

                let chunks: Vec<Vec<u8>> = slice[..limit_len]
                    .chunks(64 * 1024)
                    .map(<[u8]>::to_vec)
                    .collect();
                struct ActiveDropGuard(Arc<AtomicUsize>);
                impl Drop for ActiveDropGuard {
                    fn drop(&mut self) {
                        self.0.fetch_sub(1, Ordering::SeqCst);
                    }
                }

                let active_guard = ActiveDropGuard(Arc::clone(&active));
                let body = Body::from_stream(stream::unfold(
                    (chunks.into_iter(), active_guard),
                    |(mut iter, guard)| async move {
                        let chunk = iter.next()?;
                        tokio::time::sleep(Duration::from_millis(5)).await;
                        Some((Ok::<_, std::io::Error>(chunk), (iter, guard)))
                    },
                ));

                let mut resp = (StatusCode::PARTIAL_CONTENT, body).into_response();
                resp.headers_mut()
                    .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                resp.headers_mut().insert(
                    CONTENT_RANGE,
                    HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")).unwrap(),
                );
                resp.headers_mut().insert(
                    CONTENT_LENGTH,
                    HeaderValue::from_str(&(end - start + 1).to_string()).unwrap(),
                );
                resp
            }
        }),
    );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let dl_dir = temp.path().join("downloads");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    let mut events = engine.subscribe();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/flaky.bin"),
            max_connections: Some(4),
            ..Default::default()
        })
        .await
        .unwrap();

    let ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    assert!(matches!(ev, EngineEvent::Completed { .. }), "got {ev:?}");
    let written = std::fs::read(dl_dir.join("Other").join("flaky.bin")).unwrap();
    assert_eq!(written, *payload);
}

#[tokio::test]
async fn enters_needs_refresh_on_403_and_resumes_after_link_swap() {
    let payload = Arc::new(deterministic_payload(2_200_000));
    let expired = Arc::new(AtomicBool::new(false));
    let p_old = Arc::clone(&payload);
    let exp_flag = Arc::clone(&expired);
    let p_new = Arc::clone(&payload);

    let app = Router::new()
        .route(
            "/signed-v1.bin",
            get(move |headers: HeaderMap| {
                let data = Arc::clone(&p_old);
                let flag = Arc::clone(&exp_flag);
                async move {
                    if let Some((start, end)) = parse_range(&headers, data.len()) {
                        if flag.swap(true, Ordering::SeqCst) {
                            return StatusCode::FORBIDDEN.into_response();
                        }
                        let mut resp =
                            (StatusCode::PARTIAL_CONTENT, data[start..=end].to_vec()).into_response();
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                        resp.headers_mut().insert(
                            CONTENT_RANGE,
                            HeaderValue::from_str(&format!("bytes {start}-{end}/{}", data.len()))
                                .unwrap(),
                        );
                        resp
                    } else {
                        let mut resp = (StatusCode::OK, data.as_ref().clone()).into_response();
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                        resp
                    }
                }
            }),
        )
        .route(
            "/signed-v2.bin",
            get(move |headers: HeaderMap| {
                let data = Arc::clone(&p_new);
                async move {
                    let auth = headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");
                    if auth != "Bearer fresh-token" {
                        return StatusCode::UNAUTHORIZED.into_response();
                    }
                    if let Some((start, end)) = parse_range(&headers, data.len()) {
                        let mut resp =
                            (StatusCode::PARTIAL_CONTENT, data[start..=end].to_vec()).into_response();
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                        resp.headers_mut().insert(
                            CONTENT_RANGE,
                            HeaderValue::from_str(&format!("bytes {start}-{end}/{}", data.len()))
                                .unwrap(),
                        );
                        resp
                    } else {
                        let mut resp = (StatusCode::OK, data.as_ref().clone()).into_response();
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                        resp
                    }
                }
            }),
        );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let dl_dir = temp.path().join("downloads");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    let mut events = engine.subscribe();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/signed-v1.bin"),
            max_connections: Some(2),
            ..Default::default()
        })
        .await
        .unwrap();

    let refresh_ev = wait_for_status(
        &mut events,
        &added.id,
        &[DownloadStatus::NeedsRefresh, DownloadStatus::Failed],
    )
    .await;
    match refresh_ev {
        EngineEvent::StatusChanged { status, download, .. } => {
            assert_eq!(status, DownloadStatus::NeedsRefresh);
            assert!(download.temp_path.is_some());
        }
        other => panic!("expected NeedsRefresh, got {other:?}"),
    }

    let mut headers = BTreeMap::new();
    headers.insert("Authorization".to_string(), "Bearer fresh-token".to_string());
    engine
        .refresh_download_link(
            &added.id,
            RefreshLinkRequest {
                url: format!("{base_url}/signed-v2.bin"),
                headers,
            },
        )
        .await
        .unwrap();

    let done_ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    assert!(matches!(done_ev, EngineEvent::Completed { .. }), "got {done_ev:?}");

    let written = std::fs::read(dl_dir.join("Other").join("signed-v1.bin")).unwrap();
    assert_eq!(written, *payload);
}

#[tokio::test]
async fn single_stream_fallback_when_accept_ranges_absent() {
    let payload = Arc::new(deterministic_payload(2_200_000));
    let p_route = Arc::clone(&payload);

    let app = Router::new().route(
        "/no-range.bin",
        get(move || {
            let data = p_route.as_ref().clone();
            async move { (StatusCode::OK, data) }
        }),
    );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let dl_dir = temp.path().join("downloads");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    let mut events = engine.subscribe();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/no-range.bin"),
            max_connections: Some(8),
            ..Default::default()
        })
        .await
        .unwrap();

    let ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    let completed = match ev {
        EngineEvent::Completed { download } => download,
        other => panic!("expected Completed, got {other:?}"),
    };
    assert!(!completed.accepts_ranges);
    assert_eq!(completed.segments.len(), 1);
    assert_eq!(std::fs::read(dl_dir.join("Other").join("no-range.bin")).unwrap(), *payload);
}

#[tokio::test]
async fn enforces_global_speed_limit_and_persists_setting() {
    // 64 KiB chunks intentionally exceed the ~15 KiB burst window to prove zero token-bucket livelock.
    let payload = Arc::new(deterministic_payload(256 * 1024));
    let p_route = Arc::clone(&payload);

    let app = Router::new().route(
        "/throttled.bin",
        get(move || {
            let chunks: Vec<Result<Vec<u8>, std::io::Error>> =
                p_route.chunks(64 * 1024).map(|c| Ok(c.to_vec())).collect();
            async move { Body::from_stream(stream::iter(chunks)) }
        }),
    );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let db_path = temp.path().join("phierdl.db");
    let dl_dir = temp.path().join("downloads");

    let engine = DownloadEngine::open(EngineConfig {
        db_path: db_path.clone(),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();

    // Global cap: 150 KiB/s -> 256 KiB should take >= ~1.1s.
    engine.set_global_speed_limit(true, 150 * 1024).await.unwrap();
    let mut events = engine.subscribe();

    let started = Instant::now();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/throttled.bin"),
            ..Default::default()
        })
        .await
        .unwrap();

    let ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    let elapsed = started.elapsed();
    assert!(matches!(ev, EngineEvent::Completed { .. }));
    assert!(
        elapsed >= Duration::from_millis(900),
        "rate limiter should throttle transfer; elapsed={elapsed:?}"
    );

    // Disable global limit and verify per-download cap throttles independently.
    engine.set_global_speed_limit(false, 150 * 1024).await.unwrap();
    let started_dl = Instant::now();
    let dl_capped = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/throttled.bin"),
            filename: Some("per-dl.bin".to_string()),
            speed_limit_bps: Some(150 * 1024),
            ..Default::default()
        })
        .await
        .unwrap();
    let ev2 = wait_for_status(&mut events, &dl_capped.id, &[DownloadStatus::Completed, DownloadStatus::Failed]).await;
    assert!(matches!(ev2, EngineEvent::Completed { .. }));
    assert!(
        started_dl.elapsed() >= Duration::from_millis(900),
        "per-download speed cap should throttle transfer"
    );

    // Re-enable global limit and verify SQLite persistence across restart.
    engine.set_global_speed_limit(true, 180 * 1024).await.unwrap();
    drop(engine);
    let reopened = DownloadEngine::open(EngineConfig {
        db_path,
        default_download_dir: dl_dir,
    })
    .await
    .unwrap();
    let persisted = reopened.get_global_speed_limit();
    assert!(persisted.enabled);
    assert_eq!(persisted.limit_bps, 180 * 1024);
}

#[tokio::test]
async fn verifies_checksums_auto_and_on_demand_across_all_algorithms() {
    let payload = Arc::new(b"phierdl streaming integrity verification payload".to_vec());
    let sha256_bytes = Sha256::digest(&*payload);
    let sha256_hex = hex_of(&sha256_bytes);
    let sha512_hex = hex_of(&Sha512::digest(&*payload));
    let md5_bytes = Md5::digest(&*payload);
    let md5_hex = hex_of(&md5_bytes);
    let sha1_hex = hex_of(&Sha1::digest(&*payload));
    let digest_b64 = base64::engine::general_purpose::STANDARD.encode(sha256_bytes);
    let md5_b64 = base64::engine::general_purpose::STANDARD.encode(md5_bytes);

    let p1 = Arc::clone(&payload);
    let p2 = Arc::clone(&payload);
    let p3 = Arc::clone(&payload);
    let d_hdr = format!("sha-256={digest_b64}");

    let app = Router::new()
        .route(
            "/plain.bin",
            get(move || {
                let data = p1.as_ref().clone();
                async move { (StatusCode::OK, data) }
            }),
        )
        .route(
            "/with-digest.bin",
            get(move || {
                let data = p2.as_ref().clone();
                let hdr = d_hdr.clone();
                async move {
                    let mut resp = (StatusCode::OK, data).into_response();
                    resp.headers_mut()
                        .insert("digest", HeaderValue::from_str(&hdr).unwrap());
                    resp
                }
            }),
        )
        .route(
            "/with-md5.bin",
            get(move || {
                let data = p3.as_ref().clone();
                let hdr = md5_b64.clone();
                async move {
                    let mut resp = (StatusCode::OK, data).into_response();
                    resp.headers_mut()
                        .insert("content-md5", HeaderValue::from_str(&hdr).unwrap());
                    resp
                }
            }),
        );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: temp.path().join("downloads"),
    })
    .await
    .unwrap();

    let mut events = engine.subscribe();

    // 1. User-supplied matching SHA-256 (auto-detected by 64 hex chars).
    let ok_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/plain.bin"),
            filename: Some("ok.bin".to_string()),
            expected_checksum: Some(sha256_hex.clone()),
            ..Default::default()
        })
        .await
        .unwrap();
    let ev = wait_for_status(&mut events, &ok_dl.id, &[DownloadStatus::Completed]).await;
    if let EngineEvent::Completed { download } = ev {
        assert_eq!(download.checksum_status, ChecksumStatus::Verified);
        assert_eq!(download.computed_checksum_hex.as_deref(), Some(sha256_hex.as_str()));
    } else {
        panic!("expected Completed");
    }

    // 2. User-supplied mismatching SHA-256 -> persists Mismatch.
    let bad_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/plain.bin"),
            filename: Some("bad.bin".to_string()),
            expected_checksum: Some("0".repeat(64)),
            ..Default::default()
        })
        .await
        .unwrap();
    let ev = wait_for_status(&mut events, &bad_dl.id, &[DownloadStatus::Completed]).await;
    if let EngineEvent::Completed { download } = ev {
        assert_eq!(download.checksum_status, ChecksumStatus::Mismatch);
    } else {
        panic!("expected Completed");
    }

    // 3. Server Digest header auto-verification.
    let hdr_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/with-digest.bin"),
            ..Default::default()
        })
        .await
        .unwrap();
    let ev = wait_for_status(&mut events, &hdr_dl.id, &[DownloadStatus::Completed]).await;
    if let EngineEvent::Completed { download } = ev {
        assert_eq!(download.checksum_status, ChecksumStatus::Verified);
        assert_eq!(download.expected_checksum_algo, Some(ChecksumAlgorithm::Sha256));
    } else {
        panic!("expected Completed");
    }

    // 3b. Server Content-MD5 header auto-verification + SQLite persistence.
    let md5_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/with-md5.bin"),
            ..Default::default()
        })
        .await
        .unwrap();
    let ev = wait_for_status(&mut events, &md5_dl.id, &[DownloadStatus::Completed]).await;
    if let EngineEvent::Completed { download } = ev {
        assert_eq!(download.checksum_status, ChecksumStatus::Verified);
        assert_eq!(download.expected_checksum_algo, Some(ChecksumAlgorithm::Md5));
    } else {
        panic!("expected Completed");
    }
    let persisted_md5 = engine.get_download(&md5_dl.id).await.unwrap();
    assert_eq!(persisted_md5.checksum_status, ChecksumStatus::Verified);

    // 4. On-demand verification across SHA-512, MD5, and SHA-1 (matching + mismatching).
    for (algo, expected) in [
        (ChecksumAlgorithm::Sha512, sha512_hex),
        (ChecksumAlgorithm::Md5, md5_hex),
        (ChecksumAlgorithm::Sha1, sha1_hex),
    ] {
        let verified = engine
            .verify_checksum(&ok_dl.id, Some(algo), Some(expected.clone()))
            .await
            .unwrap();
        assert_eq!(verified.checksum_status, ChecksumStatus::Verified);
        assert_eq!(verified.computed_checksum_algo, Some(algo));
        assert_eq!(verified.computed_checksum_hex.as_deref(), Some(expected.as_str()));

        let mismatched = engine
            .verify_checksum(&ok_dl.id, Some(algo), Some("f".repeat(algo.hex_len())))
            .await
            .unwrap();
        assert_eq!(mismatched.checksum_status, ChecksumStatus::Mismatch);
    }
}
