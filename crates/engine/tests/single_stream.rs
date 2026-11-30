#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::header::{
    ACCEPT_RANGES, CONTENT_DISPOSITION, CONTENT_LENGTH, CONTENT_RANGE, ETAG, LAST_MODIFIED, RANGE,
};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::get;
use futures_util::stream;
use phierdl_engine::{
    AddDownloadRequest, DownloadEngine, DownloadStatus, EngineConfig, EngineError, EngineEvent,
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

#[tokio::test]
async fn single_stream_survives_many_spaced_disconnects_above_max_retries() {
    let payload: Vec<u8> = (0..(96 * 1024)).map(|i| (i % 251) as u8).collect();
    let payload_ref = Arc::new(payload.clone());

    let app = Router::new().route(
        "/flaky-large.rar",
        get(move |method: Method, headers: HeaderMap| {
            let data = Arc::clone(&payload_ref);
            async move {
                let total = data.len();
                if method == Method::HEAD {
                    let mut resp = Response::new(Body::empty());
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&total.to_string()).unwrap(),
                    );
                    return resp;
                }

                let start: usize = headers
                    .get(RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.strip_prefix("bytes="))
                    .and_then(|s| s.split('-').next())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0);

                // Deliberately send only 12 KiB per connection then close stream early (8 drops > max_retries=4).
                let end_excl = (start + 12 * 1024).min(total);
                let slice = data[start..end_excl].to_vec();
                let chunks: Vec<Vec<u8>> = slice.chunks(4096).map(<[u8]>::to_vec).collect();
                let body = Body::from_stream(stream::unfold(
                    chunks.into_iter(),
                    |mut iter| async move {
                        let chunk = iter.next()?;
                        tokio::time::sleep(Duration::from_millis(5)).await;
                        Some((Ok::<_, std::io::Error>(chunk), iter))
                    },
                ));

                let mut resp = Response::new(body);
                resp.headers_mut()
                    .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                if start > 0 {
                    *resp.status_mut() = StatusCode::PARTIAL_CONTENT;
                    resp.headers_mut().insert(
                        CONTENT_RANGE,
                        HeaderValue::from_str(&format!("bytes {start}-{}/{total}", total - 1))
                            .unwrap(),
                    );
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&(total - start).to_string()).unwrap(),
                    );
                } else {
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&total.to_string()).unwrap(),
                    );
                }
                resp
            }
        }),
    );

    let base_url = start_test_server(app).await;
    let temp = TempDir::new().expect("temp dir");
    let download_dir = temp.path().join("downloads");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: download_dir.clone(),
    })
    .await
    .expect("open engine");

    let mut events = engine.subscribe();
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/flaky-large.rar"),
            max_connections: Some(1),
            ..Default::default()
        })
        .await
        .expect("add download");

    let (_, event) = collect_until_terminal(&mut events, &added.id).await;
    assert!(
        matches!(event, EngineEvent::Completed { .. }),
        "single-stream download must survive > max_retries spaced drops, got {event:?}"
    );
    let final_bytes = std::fs::read(download_dir.join("Archives").join("flaky-large.rar"))
        .expect("read completed archive");
    assert_eq!(final_bytes, payload);
    engine.shutdown().await;
}

#[tokio::test]
async fn single_stream_reports_connection_interrupted_and_retry_guards_missing_part() {
    let app = Router::new().route(
        "/truncated.bin",
        get(|method: Method| async move {
            let mut resp = if method == Method::HEAD {
                Response::new(Body::empty())
            } else {
                // Non-range stream declaring 32 KiB but ending cleanly after 8 KiB.
                let chunks: Vec<Vec<u8>> = vec![vec![0xCD_u8; 4096], vec![0xCD_u8; 4096]];
                let body = Body::from_stream(stream::unfold(
                    chunks.into_iter(),
                    |mut iter| async move {
                        let chunk = iter.next()?;
                        tokio::time::sleep(Duration::from_millis(5)).await;
                        Some((Ok::<_, std::io::Error>(chunk), iter))
                    },
                ));
                Response::new(body)
            };
            resp.headers_mut()
                .insert(CONTENT_LENGTH, HeaderValue::from_static("32768"));
            resp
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
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/truncated.bin"),
            max_connections: Some(1),
            ..Default::default()
        })
        .await
        .expect("add download");

    let (_, event) = collect_until_terminal(&mut events, &added.id).await;
    match event {
        EngineEvent::StatusChanged {
            status,
            error_message,
            ..
        } => {
            assert_eq!(status, DownloadStatus::Failed);
            let msg = error_message.unwrap_or_default().to_lowercase();
            assert!(
                msg.contains("connection interrupted") || msg.contains("network error"),
                "early stream EOF must not report a fake filesystem error: {msg}"
            );
            assert!(
                !msg.contains("filesystem error"),
                "early stream EOF must not say filesystem error: {msg}"
            );
        }
        other => panic!("expected Failed event, got {other:?}"),
    }

    let failed = engine.get_download(&added.id).await.expect("get failed");
    assert!(
        failed.downloaded_bytes >= 4096 && failed.downloaded_bytes <= 8192,
        "expected partial progress persisted before stream abort, got {}",
        failed.downloaded_bytes
    );
    let saved_bytes = failed.downloaded_bytes;
    let part_path = failed.temp_path.expect("temp_path must be recorded");
    std::fs::remove_file(&part_path).expect("delete part file externally");

    // Retry must refuse to silently wipe progress when .part is missing on disk.
    let retry_err = engine
        .retry_download(&added.id)
        .await
        .expect_err("retry_download must fail with FileMissing when .part is gone");
    assert!(
        matches!(retry_err, EngineError::FileMissing(_)),
        "expected EngineError::FileMissing, got {retry_err:?}"
    );
    let still_failed = engine.get_download(&added.id).await.expect("still failed");
    assert_eq!(still_failed.downloaded_bytes, saved_bytes);
    engine.shutdown().await;
}

#[tokio::test]
async fn single_stream_resume_rejects_http_200_without_corrupting_or_wiping_part() {
    let payload: Vec<u8> = (0..(32 * 1024)).map(|i| (i % 199) as u8).collect();
    let payload_ref = Arc::new(payload.clone());
    let reject_ranges = Arc::new(AtomicBool::new(false));
    let reject_ref = Arc::clone(&reject_ranges);

    let app = Router::new().route(
        "/ignore-range.bin",
        get(move |method: Method, headers: HeaderMap| {
            let data = Arc::clone(&payload_ref);
            let ignore = Arc::clone(&reject_ref);
            async move {
                let total = data.len();
                if method == Method::HEAD {
                    let mut resp = Response::new(Body::empty());
                    if !ignore.load(Ordering::SeqCst) {
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    }
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&total.to_string()).unwrap(),
                    );
                    return resp;
                }

                if headers.contains_key(RANGE) && ignore.load(Ordering::SeqCst) {
                    // Misbehaving server ignores Range and returns 200 OK full body.
                    let mut resp = Response::new(Body::from((*data).clone()));
                    resp.headers_mut().insert(
                        CONTENT_LENGTH,
                        HeaderValue::from_str(&total.to_string()).unwrap(),
                    );
                    return resp;
                }

                // First GET sends 12 KiB then ends early so reconnect attempts Range against HTTP 200.
                ignore.store(true, Ordering::SeqCst);
                let chunks: Vec<Vec<u8>> = data[..(12 * 1024)]
                    .chunks(4096)
                    .map(<[u8]>::to_vec)
                    .collect();
                let body = Body::from_stream(stream::unfold(
                    chunks.into_iter(),
                    |mut iter| async move {
                        let chunk = iter.next()?;
                        tokio::time::sleep(Duration::from_millis(5)).await;
                        Some((Ok::<_, std::io::Error>(chunk), iter))
                    },
                ));
                let mut resp = Response::new(body);
                resp.headers_mut()
                    .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                resp.headers_mut().insert(
                    CONTENT_LENGTH,
                    HeaderValue::from_str(&total.to_string()).unwrap(),
                );
                resp
            }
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
    let added = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/ignore-range.bin"),
            max_connections: Some(1),
            ..Default::default()
        })
        .await
        .expect("add download");

    let (_, event) = collect_until_terminal(&mut events, &added.id).await;
    match event {
        EngineEvent::StatusChanged {
            status,
            error_message,
            ..
        } => {
            assert_eq!(status, DownloadStatus::Failed);
            assert!(
                error_message
                    .as_deref()
                    .unwrap_or("")
                    .contains("206 Partial Content"),
                "expected clear HTTP 200 vs 206 resume rejection, got {error_message:?}"
            );
        }
        other => panic!("expected Failed event, got {other:?}"),
    }

    let failed = engine.get_download(&added.id).await.expect("get failed");
    assert!(
        failed.downloaded_bytes >= 4096 && failed.downloaded_bytes <= 12 * 1024,
        "expected partial bytes preserved before 200 OK rejection, got {}",
        failed.downloaded_bytes
    );
    let saved_len = failed.downloaded_bytes as usize;
    let part_path = failed.temp_path.expect("temp_path");
    let part_bytes = std::fs::read(&part_path).expect("read preserved part file");
    assert_eq!(
        part_bytes,
        payload[..saved_len],
        "part file must remain byte-exact (neither truncated nor doubled)"
    );
    engine.shutdown().await;
}
