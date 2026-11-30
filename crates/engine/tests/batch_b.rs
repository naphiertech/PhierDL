#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone};
use futures_util::stream;
use phierdl_engine::{
    AddDownloadRequest, Clock, CreateQueueRequest, DownloadEngine, DownloadFilter, DownloadStatus,
    DuplicatePolicy, EngineConfig, EngineError, EngineEvent, ThemeMode, UpdateCategoryRequest,
    UpdateQueueRequest,
};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::sync::Notify;

async fn start_server(app: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    format!("http://{addr}")
}

struct FakeClock {
    now: Mutex<DateTime<Local>>,
}

impl FakeClock {
    fn new(year: i32, month: u32, day: u32, hour: u32, min: u32) -> Self {
        let dt = make_local(year, month, day, hour, min);
        Self {
            now: Mutex::new(dt),
        }
    }

    fn set(&self, year: i32, month: u32, day: u32, hour: u32, min: u32) {
        *self.now.lock().unwrap() = make_local(year, month, day, hour, min);
    }
}

fn make_local(year: i32, month: u32, day: u32, hour: u32, min: u32) -> DateTime<Local> {
    let naive = NaiveDateTime::new(
        NaiveDate::from_ymd_opt(year, month, day).unwrap(),
        NaiveTime::from_hms_opt(hour, min, 0).unwrap(),
    );
    Local
        .from_local_datetime(&naive)
        .earliest()
        .unwrap_or_else(Local::now)
}

impl Clock for FakeClock {
    fn now_local(&self) -> DateTime<Local> {
        *self.now.lock().unwrap()
    }
}

async fn wait_for_status(
    rx: &mut tokio::sync::broadcast::Receiver<EngineEvent>,
    id: &str,
    targets: &[DownloadStatus],
) -> EngineEvent {
    tokio::time::timeout(Duration::from_secs(15), async {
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
async fn queue_concurrency_cap_and_priority_promotion() {
    let active_now = Arc::new(AtomicUsize::new(0));
    let peak_active = Arc::new(AtomicUsize::new(0));
    let gate_open = Arc::new(AtomicBool::new(false));
    let gate_first = Arc::new(Notify::new());
    let first_started = Arc::new(Notify::new());

    let active_1 = Arc::clone(&active_now);
    let peak_1 = Arc::clone(&peak_active);
    let open_1 = Arc::clone(&gate_open);
    let gate_1 = Arc::clone(&gate_first);
    let started_1 = Arc::clone(&first_started);

    let active_fast = Arc::clone(&active_now);
    let peak_fast = Arc::clone(&peak_active);

    let app = Router::new()
        .route(
            "/first.bin",
            get(move || {
                let active = Arc::clone(&active_1);
                let peak = Arc::clone(&peak_1);
                let open = Arc::clone(&open_1);
                let gate = Arc::clone(&gate_1);
                let started = Arc::clone(&started_1);
                async move {
                    let cur = active.fetch_add(1, Ordering::SeqCst) + 1;
                    peak.fetch_max(cur, Ordering::SeqCst);
                    if !open.load(Ordering::SeqCst) {
                        started.notify_waiters();
                        while !open.load(Ordering::SeqCst) {
                            gate.notified().await;
                        }
                    }
                    active.fetch_sub(1, Ordering::SeqCst);
                    (StatusCode::OK, vec![1u8; 4096]).into_response()
                }
            }),
        )
        .route(
            "/{name}",
            get(move || {
                let active = Arc::clone(&active_fast);
                let peak = Arc::clone(&peak_fast);
                async move {
                    let cur = active.fetch_add(1, Ordering::SeqCst) + 1;
                    peak.fetch_max(cur, Ordering::SeqCst);
                    tokio::time::sleep(Duration::from_millis(60)).await;
                    active.fetch_sub(1, Ordering::SeqCst);
                    (StatusCode::OK, vec![2u8; 4096]).into_response()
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

    let queue = engine
        .create_queue(CreateQueueRequest {
            name: "SingleLane".to_string(),
            max_concurrent: Some(1),
            ..Default::default()
        })
        .await
        .unwrap();

    let mut events = engine.subscribe();

    let d1 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/first.bin"),
            queue_id: Some(queue.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();

    // Wait until d1 actually hits the server so slot 1 is occupied.
    tokio::time::timeout(Duration::from_secs(5), first_started.notified())
        .await
        .expect("d1 started");

    let d2 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/second.bin"),
            queue_id: Some(queue.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();
    let d3 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/third.bin"),
            queue_id: Some(queue.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();

    // Both d2 and d3 must remain Queued while d1 occupies the single slot.
    tokio::time::sleep(Duration::from_millis(80)).await;
    assert_eq!(engine.get_download(&d2.id).await.unwrap().status, DownloadStatus::Queued);
    assert_eq!(engine.get_download(&d3.id).await.unwrap().status, DownloadStatus::Queued);

    // Promote d3 ahead of d2.
    engine
        .reorder_queue(&queue.id, vec![d1.id.clone(), d3.id.clone(), d2.id.clone()])
        .await
        .unwrap();

    // Release d1 and record completion order.
    gate_open.store(true, Ordering::SeqCst);
    gate_first.notify_waiters();

    let mut completed_order = Vec::new();
    tokio::time::timeout(Duration::from_secs(10), async {
        while completed_order.len() < 3 {
            if let Ok(EngineEvent::Completed { download }) = events.recv().await {
                completed_order.push(download.id);
            }
        }
    })
    .await
    .expect("all 3 completed");

    assert_eq!(completed_order, vec![d1.id, d3.id, d2.id]);
    assert_eq!(
        peak_active.load(Ordering::SeqCst),
        1,
        "queue concurrency cap of 1 must never be exceeded"
    );
}

#[tokio::test]
async fn queue_crud_cross_queue_move_and_delete_fallback() {
    let app = Router::new().route("/item.txt", get(|| async { (StatusCode::OK, "ok") }));
    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: temp.path().join("downloads"),
    })
    .await
    .unwrap();

    // Default queue is seeded and cannot be deleted.
    let queues = engine.list_queues().await.unwrap();
    assert!(queues.iter().any(|q| q.id == "default" && q.max_concurrent == 3));
    assert!(engine.delete_queue("default").await.is_err());

    let custom = engine
        .create_queue(CreateQueueRequest {
            name: "Work".to_string(),
            max_concurrent: Some(2),
            ..Default::default()
        })
        .await
        .unwrap();

    let renamed = engine
        .update_queue(
            &custom.id,
            UpdateQueueRequest {
                name: Some("Urgent".to_string()),
                max_concurrent: Some(4),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(renamed.name, "Urgent");
    assert_eq!(renamed.max_concurrent, 4);

    // Pause custom queue so item stays paused/queued when moved into it.
    engine.pause_queue(&custom.id).await.unwrap();

    let mut events = engine.subscribe();
    let dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/item.txt"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &dl.id, &[DownloadStatus::Completed]).await;

    let moved = engine.move_download_to_queue(&dl.id, &custom.id).await.unwrap();
    assert_eq!(moved.queue_id, custom.id);

    // Deleting custom queue migrates downloads back to Default.
    engine.delete_queue(&custom.id).await.unwrap();
    let after_del = engine.get_download(&dl.id).await.unwrap();
    assert_eq!(after_del.queue_id, "default");
}

#[tokio::test]
async fn queue_schedule_window_starts_and_pauses_with_injectable_clock() {
    let chunk_data = vec![0x55u8; 64 * 1024];
    let app = Router::new().route(
        "/scheduled.bin",
        get(move || {
            let chunks: Vec<Vec<u8>> = chunk_data.chunks(8 * 1024).map(<[u8]>::to_vec).collect();
            async move {
                let body = Body::from_stream(stream::unfold(chunks.into_iter(), |mut iter| async move {
                    let next = iter.next()?;
                    tokio::time::sleep(Duration::from_millis(80)).await;
                    Some((Ok::<_, std::io::Error>(next), iter))
                }));
                (StatusCode::OK, body).into_response()
            }
        }),
    );

    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    // Monday 2026-11-23 01:30 (outside 02:00..06:00 window).
    let clock = Arc::new(FakeClock::new(2026, 11, 23, 1, 30));
    let engine = DownloadEngine::open_with_clock(
        EngineConfig {
            db_path: temp.path().join("phierdl.db"),
            default_download_dir: temp.path().join("downloads"),
        },
        Arc::clone(&clock) as Arc<dyn Clock>,
    )
    .await
    .unwrap();

    let night = engine
        .create_queue(CreateQueueRequest {
            name: "Overnight".to_string(),
            max_concurrent: Some(2),
            schedule_enabled: true,
            schedule_start_time: Some("02:00".to_string()),
            schedule_stop_time: Some("06:00".to_string()),
            schedule_days_mask: 0, // daily
        })
        .await
        .unwrap();

    let mut events = engine.subscribe();
    let dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/scheduled.bin"),
            queue_id: Some(night.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();

    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(
        engine.get_download(&dl.id).await.unwrap().status,
        DownloadStatus::Queued,
        "download must stay Queued while outside schedule window"
    );

    // Enter schedule window (02:05) -> automatically starts.
    clock.set(2026, 11, 23, 2, 5);
    engine.evaluate_schedules().await.unwrap();
    let _ = wait_for_status(&mut events, &dl.id, &[DownloadStatus::Downloading]).await;

    // Exit schedule window (06:05) -> automatically pauses active item.
    clock.set(2026, 11, 23, 6, 5);
    engine.evaluate_schedules().await.unwrap();
    assert_eq!(
        engine.get_download(&dl.id).await.unwrap().status,
        DownloadStatus::Paused,
        "active download must pause when schedule window closes"
    );

    // Re-enter window next day (02:10) -> automatically resumes and finishes.
    clock.set(2026, 11, 24, 2, 10);
    engine.evaluate_schedules().await.unwrap();
    let ev = wait_for_status(
        &mut events,
        &dl.id,
        &[DownloadStatus::Completed, DownloadStatus::Failed],
    )
    .await;
    assert!(matches!(ev, EngineEvent::Completed { .. }), "got {ev:?}");

    // Also verify manual Start Queue overrides a closed schedule window and survives evaluate_schedules.
    clock.set(2026, 11, 24, 14, 0);
    let manual_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/scheduled.bin"),
            filename: Some("manual-override.bin".to_string()),
            queue_id: Some(night.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(60)).await;
    assert_eq!(
        engine.get_download(&manual_dl.id).await.unwrap().status,
        DownloadStatus::Queued
    );
    engine.start_queue(&night.id).await.unwrap();
    engine.evaluate_schedules().await.unwrap();
    let done_manual = wait_for_status(
        &mut events,
        &manual_dl.id,
        &[DownloadStatus::Completed, DownloadStatus::Failed],
    )
    .await;
    assert!(
        matches!(done_manual, EngineEvent::Completed { .. }),
        "manual Start Queue override must not be reverted by evaluate_schedules"
    );
}

#[tokio::test]
async fn auto_categorization_custom_routing_and_settings_toggle() {
    let app = Router::new().route("/{name}", get(|| async { (StatusCode::OK, b"hello".to_vec()) }));
    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let dl_dir = temp.path().join("downloads");
    let custom_archives = temp.path().join("custom-archives");

    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .unwrap();
    for folder in [
        "Documents",
        "Archives",
        "Video",
        "Audio",
        "Software",
        "Images",
        "Other",
    ] {
        assert!(
            dl_dir.join(folder).is_dir(),
            "startup with auto_categorize enabled should pre-create {folder} folder"
        );
    }
    let mut events = engine.subscribe();

    // Built-in classification + <DefaultDir>/<Category> routing.
    for (file, expected_cat, expected_folder) in [
        ("spec.pdf", "documents", "Documents"),
        ("release.zip", "archives", "Archives"),
        ("clip.mp4", "video", "Video"),
        ("raw.xyz", "other", "Other"),
    ] {
        let added = engine
            .add_download(AddDownloadRequest {
                url: format!("{base_url}/{file}"),
                ..Default::default()
            })
            .await
            .unwrap();
        let ev = wait_for_status(&mut events, &added.id, &[DownloadStatus::Completed]).await;
        if let EngineEvent::Completed { download } = ev {
            assert_eq!(download.category_id.as_deref(), Some(expected_cat));
            assert!(dl_dir.join(expected_folder).join(file).exists());
        } else {
            panic!("expected Completed");
        }
    }

    // Customize Archives extensions and destination directory.
    engine
        .update_category(
            "archives",
            UpdateCategoryRequest {
                extensions: vec!["zip".to_string(), ".pkgz".to_string()],
                destination_dir: Some(custom_archives.to_string_lossy().into_owned()),
            },
        )
        .await
        .unwrap();

    let custom_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/bundle.pkgz"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &custom_dl.id, &[DownloadStatus::Completed]).await;
    assert!(custom_archives.join("bundle.pkgz").exists());

    // Per-download explicit destination_dir overrides auto-categorization.
    let explicit_dir = temp.path().join("explicit-dest");
    let explicit_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/override.pdf"),
            destination_dir: Some(explicit_dir.clone()),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &explicit_dl.id, &[DownloadStatus::Completed]).await;
    assert!(explicit_dir.join("override.pdf").exists());

    // Disable auto-categorize in Settings -> saves directly to default_download_dir.
    let mut settings = engine.get_settings();
    settings.auto_categorize = false;
    engine.update_settings(settings).await.unwrap();

    let flat_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/memo.pdf"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &flat_dl.id, &[DownloadStatus::Completed]).await;
    assert!(dl_dir.join("memo.pdf").exists());
    assert_eq!(
        engine.get_download(&flat_dl.id).await.unwrap().category_id.as_deref(),
        Some("documents")
    );
}

#[tokio::test]
async fn duplicate_policies_auto_rename_overwrite_and_prompt() {
    let version = Arc::new(AtomicUsize::new(1));
    let v_route = Arc::clone(&version);
    let app = Router::new().route(
        "/dup.txt",
        get(move || {
            let v = v_route.load(Ordering::SeqCst);
            async move { (StatusCode::OK, format!("payload-v{v}")) }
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
    for folder in [
        "Documents",
        "Archives",
        "Video",
        "Audio",
        "Software",
        "Images",
        "Other",
    ] {
        assert!(
            dl_dir.join(folder).is_dir(),
            "startup with auto_categorize enabled should pre-create {folder} folder"
        );
    }
    let mut events = engine.subscribe();

    // 1. Default AutoRename creates dup.txt then dup (1).txt.
    let first = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/dup.txt"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &first.id, &[DownloadStatus::Completed]).await;
    assert_eq!(
        std::fs::read_to_string(dl_dir.join("Documents").join("dup.txt")).unwrap(),
        "payload-v1"
    );

    version.store(2, Ordering::SeqCst);
    let second = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/dup.txt"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &second.id, &[DownloadStatus::Completed]).await;
    assert_eq!(
        std::fs::read_to_string(dl_dir.join("Documents").join("dup (1).txt")).unwrap(),
        "payload-v2"
    );

    // 2. Overwrite replaces dup.txt in place.
    let mut settings = engine.get_settings();
    settings.duplicate_policy = DuplicatePolicy::Overwrite;
    engine.update_settings(settings.clone()).await.unwrap();

    version.store(3, Ordering::SeqCst);
    let third = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/dup.txt"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &third.id, &[DownloadStatus::Completed]).await;
    assert_eq!(
        std::fs::read_to_string(dl_dir.join("Documents").join("dup.txt")).unwrap(),
        "payload-v3"
    );

    // 3. Prompt rejects collision with DuplicateFile error, and per-request override resolves it.
    settings.duplicate_policy = DuplicatePolicy::Prompt;
    engine.update_settings(settings).await.unwrap();

    let err = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/dup.txt"),
            ..Default::default()
        })
        .await
        .expect_err("prompt policy must return DuplicateFile");
    assert!(matches!(err, EngineError::DuplicateFile { .. }));

    let resolved = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/dup.txt"),
            duplicate_policy: Some(DuplicatePolicy::AutoRename),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &resolved.id, &[DownloadStatus::Completed]).await;
    assert!(dl_dir.join("Documents").join("dup (2).txt").exists());
}

#[tokio::test]
async fn history_filtering_missing_file_detection_remove_and_settings_persistence() {
    let app = Router::new()
        .route("/alpha.pdf", get(|| async { (StatusCode::OK, b"pdf".to_vec()) }))
        .route("/beta.mp4", get(|| async { (StatusCode::OK, b"mp4".to_vec()) }))
        .route("/broken.zip", get(|| async { StatusCode::NOT_FOUND }));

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
    let mut events = engine.subscribe();

    let media_q = engine
        .create_queue(CreateQueueRequest {
            name: "Media".to_string(),
            max_concurrent: Some(2),
            ..Default::default()
        })
        .await
        .unwrap();

    let d_pdf = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/alpha.pdf"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &d_pdf.id, &[DownloadStatus::Completed]).await;

    let d_mp4 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/beta.mp4"),
            queue_id: Some(media_q.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &d_mp4.id, &[DownloadStatus::Completed]).await;

    let d_fail = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/broken.zip"),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &d_fail.id, &[DownloadStatus::Failed]).await;

    // Filter by status, category, queue, and search.
    let failed_rows = engine
        .query_downloads(DownloadFilter {
            status: Some("failed".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    assert_eq!(failed_rows.len(), 1);
    assert_eq!(failed_rows[0].id, d_fail.id);

    let video_rows = engine
        .query_downloads(DownloadFilter {
            category_id: Some("video".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    assert_eq!(video_rows.len(), 1);
    assert_eq!(video_rows[0].id, d_mp4.id);

    let search_rows = engine
        .query_downloads(DownloadFilter {
            search: Some("ALPHA".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    assert_eq!(search_rows.len(), 1);
    assert_eq!(search_rows[0].id, d_pdf.id);

    let queue_rows = engine
        .query_downloads(DownloadFilter {
            queue_id: Some(media_q.id.clone()),
            ..Default::default()
        })
        .await
        .unwrap();
    assert_eq!(queue_rows.len(), 1);
    assert_eq!(queue_rows[0].id, d_mp4.id);

    // Remove with delete_file = false removes DB row while preserving disk file.
    let keep_dl = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/alpha.pdf"),
            filename: Some("keep-me.pdf".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    let _ = wait_for_status(&mut events, &keep_dl.id, &[DownloadStatus::Completed]).await;
    let keep_path = dl_dir.join("Documents").join("keep-me.pdf");
    assert!(keep_path.exists());
    engine.remove_download(&keep_dl.id, false).await.unwrap();
    assert!(keep_path.exists(), "delete_file=false must preserve disk file");
    assert!(engine.get_download(&keep_dl.id).await.is_err());

    // External deletion triggers file_missing == true.
    let pdf_path = dl_dir.join("Documents").join("alpha.pdf");
    std::fs::remove_file(&pdf_path).unwrap();
    let inspected_pdf = engine.get_download(&d_pdf.id).await.unwrap();
    assert!(inspected_pdf.file_missing);

    // Remove with delete_file = true deletes both DB entry and disk file.
    let mp4_path = dl_dir.join("Video").join("beta.mp4");
    assert!(mp4_path.exists());
    engine.remove_download(&d_mp4.id, true).await.unwrap();
    assert!(!mp4_path.exists());
    assert!(engine.get_download(&d_mp4.id).await.is_err());

    // Persist settings across restart.
    let mut settings = engine.get_settings();
    settings.default_max_connections = 12;
    settings.max_retries = 6;
    settings.theme_mode = ThemeMode::Dark;
    settings.accent_color = "#0070f3".to_string();
    settings.auto_resume_on_startup = true;
    engine.update_settings(settings.clone()).await.unwrap();

    engine.shutdown().await;
    drop(engine);

    let reopened = DownloadEngine::open(EngineConfig {
        db_path,
        default_download_dir: dl_dir,
    })
    .await
    .unwrap();
    let persisted = reopened.get_settings();
    assert_eq!(persisted.default_max_connections, 12);
    assert_eq!(persisted.max_retries, 6);
    assert_eq!(persisted.theme_mode, ThemeMode::Dark);
    assert_eq!(persisted.accent_color, "#0070f3");
    assert!(persisted.auto_resume_on_startup);
}

#[tokio::test]
async fn paused_default_queue_recovers_via_resume_all_restart_and_resume() {
    let app = Router::new().route("/file.bin", get(|| async { vec![0xABu8; 4096] }));
    let base_url = start_server(app).await;
    let temp = TempDir::new().unwrap();
    let engine = DownloadEngine::open(EngineConfig {
        db_path: temp.path().join("phierdl.db"),
        default_download_dir: temp.path().join("downloads"),
    })
    .await
    .unwrap();

    // Pause the Default queue (simulates clicking Pause queue Default in sidebar).
    engine.pause_queue("default").await.unwrap();
    let queues_paused = engine.list_queues().await.unwrap();
    assert!(
        queues_paused
            .iter()
            .find(|q| q.id == "default")
            .unwrap()
            .is_paused,
        "list_queues must report is_paused = true after pause_queue"
    );

    // Adding a download into the paused queue leaves it Queued.
    let mut events = engine.subscribe();
    let dl1 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/file.bin"),
            filename: Some("first.bin".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(120)).await;
    assert_eq!(
        engine.get_download(&dl1.id).await.unwrap().status,
        DownloadStatus::Queued
    );

    // 1. Clicking Resume All must unpause the queue and start the queued item.
    engine.resume_all().await.unwrap();
    let queues_resumed = engine.list_queues().await.unwrap();
    assert!(
        !queues_resumed
            .iter()
            .find(|q| q.id == "default")
            .unwrap()
            .is_paused,
        "resume_all must clear is_paused on manually paused queues"
    );
    let done1 = tokio::time::timeout(
        Duration::from_secs(3),
        wait_for_status(&mut events, &dl1.id, &[DownloadStatus::Completed, DownloadStatus::Failed]),
    )
    .await
    .expect("resume_all must unpause Default queue and dispatch queued download");
    assert!(matches!(done1, EngineEvent::Completed { .. }));

    // 2. Clicking Restart on a queued download in a manually paused queue must unpause and run it.
    engine.pause_queue("default").await.unwrap();
    let dl2 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/file.bin"),
            filename: Some("second.bin".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(120)).await;
    assert_eq!(
        engine.get_download(&dl2.id).await.unwrap().status,
        DownloadStatus::Queued
    );
    engine.restart_download(&dl2.id).await.unwrap();
    let done2 = tokio::time::timeout(
        Duration::from_secs(3),
        wait_for_status(&mut events, &dl2.id, &[DownloadStatus::Completed, DownloadStatus::Failed]),
    )
    .await
    .expect("restart_download must unpause manually paused queue and start item");
    assert!(matches!(done2, EngineEvent::Completed { .. }));

    // 3. Clicking Resume on a paused download in a manually paused queue must unpause and run it.
    engine.pause_queue("default").await.unwrap();
    let dl3 = engine
        .add_download(AddDownloadRequest {
            url: format!("{base_url}/file.bin"),
            filename: Some("third.bin".to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
    engine.pause_download(&dl3.id).await.unwrap();
    engine.resume_download(&dl3.id).await.unwrap();
    let done3 = tokio::time::timeout(
        Duration::from_secs(3),
        wait_for_status(&mut events, &dl3.id, &[DownloadStatus::Completed, DownloadStatus::Failed]),
    )
    .await
    .expect("resume_download must unpause manually paused queue and start item");
    assert!(matches!(done3, EngineEvent::Completed { .. }));

    engine.shutdown().await;
}
