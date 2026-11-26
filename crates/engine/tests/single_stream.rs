#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::collections::BTreeMap;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::header::{ACCEPT_RANGES, CONTENT_DISPOSITION, ETAG, LAST_MODIFIED};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Redirect};
use axum::routing::get;
use futures_util::stream;
use phierdl_engine::{
    AddDownloadRequest, DownloadEngine, DownloadStatus, EngineConfig, EngineEvent,
};
use tempfile::TempDir;
use tokio::net::TcpListener;

async fn start_test_server(app: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind local test server");
    let addr = listener.local_addr().expect("local addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    format!("http://{addr}")
}

async fn collect_until_terminal(
    rx: &mut tokio::sync::broadcast::Receiver<EngineEvent>,
    id: &str,
) -> (Vec<DownloadStatus>, EngineEvent) {
    tokio::time::timeout(Duration::from_secs(10), async {
        let mut seen = Vec::new();
        loop {
            match rx.recv().await {
                Ok(EngineEvent::Added { download }) if download.id == id => {
                    seen.push(download.status);
                }
                Ok(EngineEvent::Completed { download }) if download.id == id => {
                    seen.push(download.status);
                    return (seen, EngineEvent::Completed { download });
                }
                Ok(EngineEvent::StatusChanged {
                    id: eid,
                    status,
                    error_message,
                    download,
                }) if eid == id => {
                    seen.push(status);
                    if status == DownloadStatus::Failed {
                        return (
                            seen,
                            EngineEvent::StatusChanged {
                                id: eid,
                                status,
                                error_message,
                                download,
                            },
                        );
                    }
                }
                Ok(_) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(e) => panic!("event channel closed unexpectedly: {e}"),
            }
        }
    })
    .await
    .expect("timed out waiting for terminal download event")
}

#[tokio::test]
async fn downloads_known_length_file_with_content_disposition_and_headers() {
    let payload = vec![0xAB_u8; 64 * 1024];
    let payload_for_route = payload.clone();

    let app = Router::new().route(
        "/redirect",
        get(|| async { Redirect::temporary("/asset") }),
    ).route(
        "/asset",
        get(move |headers: HeaderMap| {
            let body = payload_for_route.clone();
            async move {
                let token = headers
                    .get("x-phierdl-test")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("");
                if token != "secret-123" {
                    return StatusCode::UNAUTHORIZED.into_response();
                }
                let mut resp = (StatusCode::OK, body).into_response();
                resp.headers_mut().insert(
                    CONTENT_DISPOSITION,
                    HeaderValue::from_static("attachment; filename=\"archive.bin\""),
                );
                resp.headers_mut()
                    .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                resp.headers_mut()
                    .insert(ETAG, HeaderValue::from_static("\"etag-v1\""));
                resp.headers_mut().insert(
                    LAST_MODIFIED,
                    HeaderValue::from_static("Wed, 21 Oct 2026 07:28:00 GMT"),
                );
                resp
            }
        }),
    );

    let base_url = start_test_server(app).await;
    let temp = TempDir::new().expect("temp dir");
    let db_path = temp.path().join("phierdl.db");
    let download_dir = temp.path().join("downloads");

    let engine = DownloadEngine::open(EngineConfig {
        db_path: db_path.clone(),
        default_download_dir: download_dir.clone(),
    })
    .await
    .expect("open engine");

    let mut events = engine.subscribe();

    let mut headers = BTreeMap::new();
    headers.insert("X-PhierDL-Test".to_string(), "secret-123".to_string());

    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/redirect"),
            filename: None,
            destination_dir: None,
            headers,
            ..Default::default()
        })
        .await
        .expect("add download");

    let (transitions, event) = collect_until_terminal(&mut events, &added.id).await;
    assert_eq!(
        transitions,
        vec![
            DownloadStatus::Queued,
            DownloadStatus::Probing,
            DownloadStatus::Downloading,
            DownloadStatus::Completed,
        ]
    );
    let completed = match event {
        EngineEvent::Completed { download } => download,
        other => panic!("expected Completed event, got {other:?}"),
    };

    assert_eq!(completed.status, DownloadStatus::Completed);
    assert_eq!(completed.filename, "archive.bin");
    assert_eq!(completed.final_url.as_deref(), Some(format!("{base_url}/asset").as_str()));
    assert_eq!(completed.total_bytes, Some(payload.len() as u64));
    assert_eq!(completed.downloaded_bytes, payload.len() as u64);
    assert!(completed.accepts_ranges);
    assert_eq!(completed.etag.as_deref(), Some("\"etag-v1\""));
    assert_eq!(
        completed.last_modified.as_deref(),
        Some("Wed, 21 Oct 2026 07:28:00 GMT")
    );

    let final_path = download_dir.join("Other").join("archive.bin");
    assert!(final_path.exists(), "final file must exist");
    assert!(
        !download_dir.join("Other").join("archive.bin.phierdl.part").exists(),
        "temp part file must be atomically renamed away"
    );
    let written = std::fs::read(&final_path).expect("read downloaded file");
    assert_eq!(written, payload);

    // Verify persistence across engine restart
    drop(engine);
    let reopened = DownloadEngine::open(EngineConfig {
        db_path,
        default_download_dir: download_dir,
    })
    .await
    .expect("reopen engine");

    let persisted = reopened.get_download(&added.id).await.expect("get download");
    assert_eq!(persisted.status, DownloadStatus::Completed);
    assert_eq!(persisted.filename, "archive.bin");
    assert_eq!(persisted.downloaded_bytes, payload.len() as u64);
}

#[tokio::test]
async fn downloads_chunked_stream_with_unknown_content_length() {
    let chunks: Vec<Vec<u8>> = vec![
        b"hello ".to_vec(),
        b"phierdl ".to_vec(),
        b"world".to_vec(),
    ];

    let app = Router::new().route(
        "/stream/notes.txt",
        get(move || {
            let stream_chunks: Vec<Result<Vec<u8>, std::io::Error>> =
                chunks.clone().into_iter().map(Ok).collect();
            async move { Body::from_stream(stream::iter(stream_chunks)) }
        }),
    );

    let base_url = start_test_server(app).await;
    let temp = TempDir::new().expect("temp dir");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: temp.path().join("downloads"),
    })
    .await
    .expect("open engine");

    let mut events = engine.subscribe();
    let custom_dir = temp.path().join("custom");
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/stream/notes.txt"),
            filename: Some("custom-notes.txt".to_string()),
            destination_dir: Some(custom_dir.clone()),
            ..Default::default()
        })
        .await
        .expect("add download");

    let (transitions, event) = collect_until_terminal(&mut events, &added.id).await;
    assert_eq!(
        transitions,
        vec![
            DownloadStatus::Queued,
            DownloadStatus::Probing,
            DownloadStatus::Downloading,
            DownloadStatus::Completed,
        ]
    );
    let completed = match event {
        EngineEvent::Completed { download } => download,
        other => panic!("expected Completed event, got {other:?}"),
    };

    assert_eq!(completed.filename, "custom-notes.txt");
    assert_eq!(completed.downloaded_bytes, 19);
    let written = std::fs::read(custom_dir.join("custom-notes.txt")).expect("read file");
    assert_eq!(written, b"hello phierdl world");

    let persisted = engine.get_download(&added.id).await.expect("persisted");
    assert_eq!(persisted.status, DownloadStatus::Completed);
    assert_eq!(persisted.downloaded_bytes, 19);
}

#[tokio::test]
async fn rejects_non_http_urls_invalid_headers_and_marks_404_as_failed() {
    let app = Router::new().route("/missing", get(|| async { StatusCode::NOT_FOUND }));
    let base_url = start_test_server(app).await;
    let temp = TempDir::new().expect("temp dir");

    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: temp.path().join("downloads"),
    })
    .await
    .expect("open engine");

    let invalid = engine
        .add_download(AddDownloadRequest {
            url: "ftp://example.com/file.bin".to_string(),
            ..Default::default()
        })
        .await;
    assert!(invalid.is_err(), "non-HTTP(S) schemes must be rejected");

    let mut bad_headers = BTreeMap::new();
    bad_headers.insert("Bad Header Name".to_string(), "val".to_string());
    let bad_hdr_res = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/missing"),
            headers: bad_headers,
            ..Default::default()
        })
        .await;
    assert!(bad_hdr_res.is_err(), "invalid header names must return error");

    let mut events = engine.subscribe();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/missing"),
            ..Default::default()
        })
        .await
        .expect("enqueue 404 url");

    let (_, event) = collect_until_terminal(&mut events, &added.id).await;
    match event {
        EngineEvent::StatusChanged {
            status,
            error_message,
            ..
        } => {
            assert_eq!(status, DownloadStatus::Failed);
            assert!(
                error_message.as_deref().unwrap_or("").contains("404"),
                "error message should mention HTTP 404"
            );
        }
        other => panic!("expected Failed status event, got {other:?}"),
    }

    let persisted = engine.get_download(&added.id).await.expect("persisted failed");
    assert_eq!(persisted.status, DownloadStatus::Failed);
}
