use std::collections::HashSet;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::extract::Path as AxumPath;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use phierdl_engine::{
    AddDownloadRequest, ChecksumAlgorithm, ChecksumStatus, CreateQueueRequest, DownloadEngine,
    DownloadStatus, EngineConfig, EngineEvent,
};
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use tokio::net::TcpListener;

fn parse_range(raw: &str, total: usize) -> Option<(usize, usize)> {
    let spec = raw.strip_prefix("bytes=")?;
    let (start_s, end_s) = spec.split_once('-')?;
    let start = start_s.parse::<usize>().ok()?;
    let end = if end_s.is_empty() {
        total.checked_sub(1)?
    } else {
        end_s.parse::<usize>().ok()?.min(total.saturating_sub(1))
    };
    if start <= end && start < total {
        Some((start, end))
    } else {
        None
    }
}

fn sha256_hex(data: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(data);
    let digest = h.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

#[tokio::test]
async fn concurrent_multi_segment_stress_with_rate_limit_transient_503_and_queue_completion() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let engine = DownloadEngine::open(EngineConfig {
        db_path: dir.path().join("stress.db"),
        default_download_dir: dir.path().join("downloads"),
    })
    .await
    .unwrap_or_else(|e| panic!("open: {e}"));

    // 6 distinct 2.4 MiB deterministic payloads (above 2 MiB MIN_SPLIT_SIZE_BYTES threshold).
    let file_size = 2_400_000usize;
    let payloads: Arc<Vec<Vec<u8>>> = Arc::new(
        (0..6u8)
            .map(|seed| {
                (0..file_size)
                    .map(|i| ((i.wrapping_mul(31).wrapping_add(usize::from(seed) * 17)) % 256) as u8)
                    .collect()
            })
            .collect(),
    );
    let hashes: Vec<String> = payloads.iter().map(|p| sha256_hex(p)).collect();

    // Inject transient 503 on the very first 2 Range GET requests to verify retry + recovery under concurrency.
    let fault_counter = Arc::new(AtomicUsize::new(0));
    let payloads_srv = Arc::clone(&payloads);
    let faults_srv = Arc::clone(&fault_counter);

    let router = Router::new().route(
        "/blob/{idx}",
        get(move |AxumPath(idx): AxumPath<usize>, headers: HeaderMap| {
            let payloads = Arc::clone(&payloads_srv);
            let faults = Arc::clone(&faults_srv);
            async move {
                let Some(data) = payloads.get(idx) else {
                    return StatusCode::NOT_FOUND.into_response();
                };
                if let Some(range_raw) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
                    if faults.fetch_add(1, Ordering::SeqCst) < 2 {
                        return StatusCode::SERVICE_UNAVAILABLE.into_response();
                    }
                    let Some((start, end)) = parse_range(range_raw, data.len()) else {
                        return StatusCode::RANGE_NOT_SATISFIABLE.into_response();
                    };
                    let slice = data[start..=end].to_vec();
                    let mut resp = Response::new(Body::from(slice.clone()));
                    *resp.status_mut() = StatusCode::PARTIAL_CONTENT;
                    resp.headers_mut().insert(
                        header::ACCEPT_RANGES,
                        "bytes".parse().unwrap_or_else(|_| unreachable!()),
                    );
                    resp.headers_mut().insert(
                        header::CONTENT_RANGE,
                        format!("bytes {start}-{end}/{}", data.len())
                            .parse()
                            .unwrap_or_else(|_| unreachable!()),
                    );
                    resp.headers_mut().insert(
                        header::CONTENT_LENGTH,
                        slice
                            .len()
                            .to_string()
                            .parse()
                            .unwrap_or_else(|_| unreachable!()),
                    );
                    return resp;
                }

                let mut resp = Response::new(Body::from(data.clone()));
                resp.headers_mut().insert(
                    header::ACCEPT_RANGES,
                    "bytes".parse().unwrap_or_else(|_| unreachable!()),
                );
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

    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)))
        .await
        .unwrap_or_else(|e| panic!("bind: {e}"));
    let addr = listener
        .local_addr()
        .unwrap_or_else(|e| panic!("local_addr: {e}"));
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let queue_b = engine
        .create_queue(CreateQueueRequest {
            name: "BatchB".to_string(),
            max_concurrent: Some(3),
            ..CreateQueueRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("create_queue: {e}"));

    // Apply a live global limit initially, then lift it mid-flight to exercise dynamic token-bucket updates.
    engine
        .set_global_speed_limit(true, 12 * 1024 * 1024)
        .await
        .unwrap_or_else(|e| panic!("set_global_speed_limit: {e}"));

    let mut rx = engine.subscribe();
    let mut ids = Vec::new();
    for (idx, hash) in hashes.iter().enumerate() {
        let qid = if idx < 3 {
            "default".to_string()
        } else {
            queue_b.id.clone()
        };
        let rec = engine
            .add_download(AddDownloadRequest {
                url: format!("http://{addr}/blob/{idx}"),
                filename: Some(format!("stress-{idx}.bin")),
                max_connections: Some(4),
                expected_checksum: Some(hash.clone()),
                expected_checksum_algo: Some(ChecksumAlgorithm::Sha256),
                queue_id: Some(qid),
                ..AddDownloadRequest::default()
            })
            .await
            .unwrap_or_else(|e| panic!("add_download {idx}: {e}"));
        ids.push(rec.id);
    }

    // Lift global speed limit mid-flight.
    tokio::time::sleep(Duration::from_millis(80)).await;
    engine
        .set_global_speed_limit(false, 0)
        .await
        .unwrap_or_else(|e| panic!("lift limit: {e}"));

    let mut completed_ids: HashSet<String> = HashSet::new();
    let mut completed_queue_events: Vec<String> = Vec::new();
    let deadline = tokio::time::sleep(Duration::from_secs(25));
    tokio::pin!(deadline);

    while completed_ids.len() < ids.len() || completed_queue_events.len() < 2 {
        tokio::select! {
            _ = &mut deadline => panic!(
                "timed out: completed={}/{} queues={completed_queue_events:?}",
                completed_ids.len(),
                ids.len()
            ),
            ev = rx.recv() => {
                match ev {
                    Ok(EngineEvent::Completed { download }) => {
                        completed_ids.insert(download.id);
                    }
                    Ok(EngineEvent::QueueCompleted { queue_id, .. }) => {
                        completed_queue_events.push(queue_id);
                    }
                    Ok(EngineEvent::StatusChanged { id, status: DownloadStatus::Failed, error_message, .. }) => {
                        panic!("download {id} failed unexpectedly: {error_message:?}");
                    }
                    Ok(_) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    // Drain any straggler events briefly to confirm QueueCompleted never fired duplicates.
    tokio::time::sleep(Duration::from_millis(80)).await;
    while let Ok(ev) = rx.try_recv() {
        if let EngineEvent::QueueCompleted { queue_id, .. } = ev {
            completed_queue_events.push(queue_id);
        }
    }

    assert_eq!(
        completed_queue_events
            .iter()
            .filter(|q| q.as_str() == "default")
            .count(),
        1,
        "default queue completion must emit exactly once"
    );
    assert_eq!(
        completed_queue_events
            .iter()
            .filter(|q| q.as_str() == queue_b.id)
            .count(),
        1,
        "custom queue completion must emit exactly once"
    );
    assert!(
        fault_counter.load(Ordering::SeqCst) >= 2,
        "multi-segment Range requests must have triggered and recovered from transient 503 faults"
    );

    for (idx, id) in ids.iter().enumerate() {
        let rec = engine
            .get_download(id)
            .await
            .unwrap_or_else(|e| panic!("get_download: {e}"));
        assert_eq!(rec.status, DownloadStatus::Completed);
        assert_eq!(rec.checksum_status, ChecksumStatus::Verified);
        assert!(
            rec.segments.len() >= 2,
            "expected multi-segment transfer for stress-{idx}.bin"
        );
        let final_path = rec
            .final_path
            .as_deref()
            .unwrap_or_else(|| panic!("missing final_path"));
        let disk = tokio::fs::read(final_path)
            .await
            .unwrap_or_else(|e| panic!("read disk: {e}"));
        assert_eq!(disk, payloads[idx], "payload mismatch for stress-{idx}.bin");
    }

    engine.shutdown().await;
    server.abort();
}

#[tokio::test]
async fn settings_tray_notifications_clipboard_and_token_regeneration_persist() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let db_path = dir.path().join("settings.db");
    let dl_dir = dir.path().join("downloads");

    let engine = DownloadEngine::open(EngineConfig {
        db_path: db_path.clone(),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap_or_else(|e| panic!("open: {e}"));

    let initial = engine.get_settings();
    assert!(initial.close_to_tray);
    assert!(initial.notify_on_complete);
    assert!(!initial.clipboard_monitor_enabled);
    assert_eq!(initial.loopback_port, 47832);
    assert_eq!(initial.loopback_auth_token.len(), 64);

    let mut updated = initial.clone();
    updated.close_to_tray = false;
    updated.notify_on_failure = false;
    updated.clipboard_monitor_enabled = true;
    updated.loopback_port = 49111;
    engine
        .update_settings(updated)
        .await
        .unwrap_or_else(|e| panic!("update_settings: {e}"));

    let regen = engine
        .regenerate_loopback_token()
        .await
        .unwrap_or_else(|e| panic!("regenerate_loopback_token: {e}"));
    assert_ne!(regen.loopback_auth_token, initial.loopback_auth_token);
    assert_eq!(regen.loopback_auth_token.len(), 64);

    engine.shutdown().await;

    // Reopen from same SQLite DB and verify persistence across restart.
    let reopened = DownloadEngine::open(EngineConfig {
        db_path,
        default_download_dir: dl_dir,
    })
    .await
    .unwrap_or_else(|e| panic!("reopen: {e}"));
    let persisted = reopened.get_settings();
    assert!(!persisted.close_to_tray);
    assert!(!persisted.notify_on_failure);
    assert!(persisted.clipboard_monitor_enabled);
    assert_eq!(persisted.loopback_port, 49111);
    assert_eq!(persisted.loopback_auth_token, regen.loopback_auth_token);
    reopened.shutdown().await;
}
