pub mod associations;
pub mod aumid;
pub mod autostart;
pub mod bridge;
pub mod clipboard;
pub mod sound;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use phierdl_engine::{
    AddDownloadRequest, AppSettings, CategoryRecord, ChecksumAlgorithm, CreateQueueRequest,
    DownloadEngine, DownloadFilter, DownloadRecord, DownloadStatus, EngineConfig, EngineEvent,
    GlobalSpeedLimit, ImportLocalFileRequest, MediaProbeResult, MediaToolKind, MediaToolsStatus,
    QueueRecord, RefreshLinkRequest, ToolConfig, TorrentProbeResult, UpdateCategoryRequest,
    UpdateQueueRequest,
};
use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
#[cfg(not(target_os = "windows"))]
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use tokio::sync::{Mutex as AsyncMutex, oneshot};
use tokio_util::sync::CancellationToken;
use tracing::{error, warn};

use crate::bridge::{
    AutoStartCallback, BridgeController, BrowserHandoffPayload, HandoffCallback,
};
use crate::clipboard::ClipboardUrlWatcher;
use crate::sound::ChimeKind;

const TRAY_ID: &str = "phierdl-tray";
const MENU_SHOW_HIDE: &str = "tray_show_hide";
const MENU_PAUSE_ALL: &str = "tray_pause_all";
const MENU_RESUME_ALL: &str = "tray_resume_all";
const MENU_SPEED_LIMIT: &str = "tray_speed_limit";
const MENU_QUIT: &str = "tray_quit";
const QUICK_SPEED_LIMIT_DEFAULT_BPS: u64 = 1024 * 1024; // 1 MB/s fallback when toggling on from 0

#[derive(Debug, Clone, Serialize)]
struct ClipboardUrlPayload {
    url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAvailableInfo {
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "stage", rename_all = "snake_case")]
enum UpdateProgressPayload {
    Started {
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Progress {
        #[serde(rename = "downloadedBytes")]
        downloaded_bytes: u64,
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Installing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct NotificationClickPayload {
    download_id: Option<String>,
    queue_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
enum NotificationTarget {
    Download {
        id: String,
        reveal_path: Option<String>,
    },
    Queue {
        id: String,
    },
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
impl NotificationTarget {
    fn to_click_payload(&self) -> NotificationClickPayload {
        match self {
            Self::Download { id, .. } => NotificationClickPayload {
                download_id: Some(id.clone()),
                queue_id: None,
            },
            Self::Queue { id } => NotificationClickPayload {
                download_id: None,
                queue_id: Some(id.clone()),
            },
        }
    }
}

struct DesktopNotificationSpec {
    title: String,
    body: String,
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    target: NotificationTarget,
}

fn build_desktop_notification(
    settings: &AppSettings,
    event: &EngineEvent,
) -> Option<DesktopNotificationSpec> {
    match event {
        EngineEvent::Completed { download } if settings.notify_on_complete => {
            Some(DesktopNotificationSpec {
                title: "Download complete".to_string(),
                body: download.filename.clone(),
                target: NotificationTarget::Download {
                    id: download.id.clone(),
                    reveal_path: download.final_path.clone(),
                },
            })
        }
        EngineEvent::StatusChanged {
            status: DownloadStatus::Failed,
            download,
            error_message,
            ..
        } if settings.notify_on_failure => Some(DesktopNotificationSpec {
            title: "Download failed".to_string(),
            body: match error_message.as_deref() {
                Some(reason) if !reason.trim().is_empty() => {
                    format!("{}: {}", download.filename, reason)
                }
                _ => download.filename.clone(),
            },
            target: NotificationTarget::Download {
                id: download.id.clone(),
                reveal_path: None,
            },
        }),
        EngineEvent::StatusChanged {
            status: DownloadStatus::NeedsRefresh,
            download,
            ..
        } if settings.notify_on_needs_refresh => Some(DesktopNotificationSpec {
            title: "Download link expired".to_string(),
            body: format!("Refresh the link to resume {}", download.filename),
            target: NotificationTarget::Download {
                id: download.id.clone(),
                reveal_path: None,
            },
        }),
        EngineEvent::QueueCompleted {
            queue_id,
            queue_name,
        } if settings.notify_on_queue_complete => Some(DesktopNotificationSpec {
            title: "Queue completed".to_string(),
            body: format!("All downloads in {queue_name} have finished"),
            target: NotificationTarget::Queue {
                id: queue_id.clone(),
            },
        }),
        _ => None,
    }
}

fn build_browser_start_notification(
    settings: &AppSettings,
    download: &DownloadRecord,
) -> Option<DesktopNotificationSpec> {
    if !settings.notify_on_browser_start {
        return None;
    }
    Some(DesktopNotificationSpec {
        title: "Download started".to_string(),
        body: download.filename.clone(),
        target: NotificationTarget::Download {
            id: download.id.clone(),
            reveal_path: None,
        },
    })
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingUiEvents {
    handoffs: Vec<BrowserHandoffPayload>,
    notification_clicks: Vec<NotificationClickPayload>,
}

struct AppState {
    engine: Arc<DownloadEngine>,
    bridge: Arc<BridgeController>,
    data_dir: PathBuf,
    quitting: Arc<AtomicBool>,
    shutdown_token: CancellationToken,
    pending_update: Arc<AsyncMutex<Option<tauri_plugin_updater::Update>>>,
    pending_torrent_opens: Arc<std::sync::Mutex<Vec<associations::TorrentOpenPayload>>>,
    pending_ui_events: Arc<std::sync::Mutex<PendingUiEvents>>,
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
async fn check_for_update(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<UpdateAvailableInfo>, String> {
    let updater = app
        .updater()
        .map_err(|err| format!("updater unavailable: {err}"))?;
    let maybe_update = updater
        .check()
        .await
        .map_err(|err| format!("failed to check for updates: {err}"))?;

    match maybe_update {
        Some(update) => {
            let info = UpdateAvailableInfo {
                current_version: update.current_version.clone(),
                version: update.version.clone(),
                date: update.date.map(|d| d.to_string()),
                body: update.body.clone(),
            };
            let mut slot = state.pending_update.lock().await;
            *slot = Some(update);
            Ok(Some(info))
        }
        None => {
            let mut slot = state.pending_update.lock().await;
            *slot = None;
            Ok(None)
        }
    }
}

#[tauri::command]
async fn install_update(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let cached = {
        let mut slot = state.pending_update.lock().await;
        slot.take()
    };

    let update = match cached {
        Some(update) => update,
        None => {
            let updater = app
                .updater()
                .map_err(|err| format!("updater unavailable: {err}"))?;
            updater
                .check()
                .await
                .map_err(|err| format!("failed to check for updates: {err}"))?
                .ok_or_else(|| "PhierDL is already up to date.".to_string())?
        }
    };

    let downloaded = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let started = Arc::new(AtomicBool::new(false));
    let progress_app = app.clone();
    let downloaded_for_cb = Arc::clone(&downloaded);
    let started_for_cb = Arc::clone(&started);
    let finish_app = app.clone();

    let bytes = update
        .download(
            move |chunk_length, content_length| {
                if !started_for_cb.swap(true, Ordering::SeqCst) {
                    let _ = progress_app.emit(
                        "phierdl://update-progress",
                        UpdateProgressPayload::Started { content_length },
                    );
                }
                let total = downloaded_for_cb
                    .fetch_add(chunk_length as u64, Ordering::SeqCst)
                    .saturating_add(chunk_length as u64);
                let _ = progress_app.emit(
                    "phierdl://update-progress",
                    UpdateProgressPayload::Progress {
                        downloaded_bytes: total,
                        content_length,
                    },
                );
            },
            move || {
                let _ = finish_app.emit(
                    "phierdl://update-progress",
                    UpdateProgressPayload::Installing,
                );
            },
        )
        .await
        .map_err(|err| format!("failed to download update: {err}"))?;

    // Release loopback listener and flush SQLite WAL cleanly before handing off to NSIS.
    state.quitting.store(true, Ordering::SeqCst);
    state.shutdown_token.cancel();
    state.bridge.shutdown().await;
    state.engine.shutdown().await;

    update
        .install(bytes)
        .map_err(|err| format!("failed to install update: {err}"))?;

    app.restart();
}

#[tauri::command]
async fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadRecord>, String> {
    state.engine.list_downloads().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn query_downloads(
    filter: DownloadFilter,
    state: State<'_, AppState>,
) -> Result<Vec<DownloadRecord>, String> {
    state
        .engine
        .query_downloads(filter)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_download(id: String, state: State<'_, AppState>) -> Result<DownloadRecord, String> {
    state
        .engine
        .get_download(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_download(
    request: AddDownloadRequest,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .add_download(request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn import_staged_blob(
    mut request: ImportLocalFileRequest,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    let validated = bridge::validate_staged_blob_path(&request.source_path)?;
    request.source_path = validated;
    state
        .engine
        .import_local_file(request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn discard_staged_blob(path: String) -> Result<(), String> {
    let validated = bridge::validate_staged_blob_path(Path::new(&path))?;
    if tokio::fs::try_exists(&validated).await.unwrap_or(false) {
        tokio::fs::remove_file(&validated)
            .await
            .map_err(|e| format!("failed to discard staged blob: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn pause_download(id: String, state: State<'_, AppState>) -> Result<DownloadRecord, String> {
    state
        .engine
        .pause_download(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn resume_download(id: String, state: State<'_, AppState>) -> Result<DownloadRecord, String> {
    state
        .engine
        .resume_download(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_download(
    id: String,
    delete_part: bool,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .cancel_download(&id, delete_part)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_download(
    id: String,
    delete_file: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .engine
        .remove_download(&id, delete_file)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn retry_download(id: String, state: State<'_, AppState>) -> Result<DownloadRecord, String> {
    state
        .engine
        .retry_download(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn restart_download(
    id: String,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .restart_download(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn refresh_download_link(
    id: String,
    request: RefreshLinkRequest,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .refresh_download_link(&id, request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pause_all(state: State<'_, AppState>) -> Result<(), String> {
    state.engine.pause_all().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn resume_all(state: State<'_, AppState>) -> Result<(), String> {
    state.engine.resume_all().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn get_global_speed_limit(state: State<'_, AppState>) -> GlobalSpeedLimit {
    state.engine.get_global_speed_limit()
}

#[tauri::command]
async fn set_global_speed_limit(
    enabled: bool,
    limit_bps: u64,
    state: State<'_, AppState>,
) -> Result<GlobalSpeedLimit, String> {
    state
        .engine
        .set_global_speed_limit(enabled, limit_bps)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_download_speed_limit(
    id: String,
    limit_bps: Option<u64>,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .set_download_speed_limit(&id, limit_bps)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn verify_download_checksum(
    id: String,
    algorithm: Option<ChecksumAlgorithm>,
    expected_hex: Option<String>,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .verify_checksum(&id, algorithm, expected_hex)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_default_download_dir(state: State<'_, AppState>) -> String {
    state.engine.get_settings().default_download_dir
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.engine.get_settings()
}

#[tauri::command]
async fn update_settings(
    settings: AppSettings,
    state: State<'_, AppState>,
) -> Result<AppSettings, String> {
    if settings.loopback_port < 1024 {
        return Err("loopback port must be between 1024 and 65535".to_string());
    }
    let prev = state.engine.get_settings();
    let prev_port = prev.loopback_port;
    let target_port = settings.loopback_port;
    let prev_autostart = prev.launch_on_startup;
    let target_autostart = settings.launch_on_startup;

    // Bind/verify the loopback bridge BEFORE persisting so failed binds never leave SQLite/UI out of sync.
    state.bridge.start_or_restart(target_port).await?;

    if target_autostart != prev_autostart {
        let sync_res = tokio::task::spawn_blocking(move || {
            autostart::sync_for_current_exe(target_autostart)
        })
        .await
        .map_err(|err| format!("autostart task failed: {err}"))?;

        if let Err(err) = sync_res {
            if target_port != prev_port {
                let _ = state.bridge.start_or_restart(prev_port).await;
            }
            return Err(err);
        }
    }

    match state.engine.update_settings(settings).await {
        Ok(saved) => Ok(saved),
        Err(err) => {
            if target_port != prev_port {
                let _ = state.bridge.start_or_restart(prev_port).await;
            }
            if target_autostart != prev_autostart {
                let _ = tokio::task::spawn_blocking(move || {
                    autostart::sync_for_current_exe(prev_autostart)
                })
                .await;
            }
            Err(err.to_string())
        }
    }
}

#[tauri::command]
async fn regenerate_loopback_token(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state
        .engine
        .regenerate_loopback_token()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn test_notification_sound(
    kind: Option<ChimeKind>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    sound::play_chime_async(
        state.data_dir.clone(),
        kind.unwrap_or(ChimeKind::Complete),
    );
    Ok(())
}

#[tauri::command]
async fn get_media_tools_status(state: State<'_, AppState>) -> Result<MediaToolsStatus, String> {
    Ok(state.engine.get_media_tools_status().await)
}

#[tauri::command]
async fn check_media_tools_updates(state: State<'_, AppState>) -> Result<MediaToolsStatus, String> {
    Ok(state.engine.check_media_tools_updates().await)
}

#[tauri::command]
fn take_pending_ui_events(state: State<'_, AppState>) -> PendingUiEvents {
    state
        .pending_ui_events
        .lock()
        .map(|mut guard| std::mem::take(&mut *guard))
        .unwrap_or_default()
}

#[tauri::command]
async fn install_media_tool(
    tool: MediaToolKind,
    state: State<'_, AppState>,
) -> Result<MediaToolsStatus, String> {
    state
        .engine
        .install_media_tool(tool)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn probe_media_url(
    url: String,
    headers: Option<BTreeMap<String, String>>,
    state: State<'_, AppState>,
) -> Result<MediaProbeResult, String> {
    let hdrs = headers.unwrap_or_default();
    state
        .engine
        .probe_media_url(&url, &hdrs)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn probe_torrent(
    url: Option<String>,
    torrent_bytes_b64: Option<String>,
    headers: Option<BTreeMap<String, String>>,
    state: State<'_, AppState>,
) -> Result<TorrentProbeResult, String> {
    state
        .engine
        .probe_torrent(url.as_deref(), torrent_bytes_b64.as_deref(), headers.as_ref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_torrent_files(
    id: String,
    selected_indices: Vec<usize>,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .update_torrent_files(&id, selected_indices)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn stop_seeding(
    id: String,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .stop_seeding(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_torrent_file(
    app: AppHandle,
) -> Result<Option<associations::TorrentOpenPayload>, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .add_filter("BitTorrent files", &["torrent"])
        .pick_file(move |file| {
            let resolved = file.and_then(|fp| fp.into_path().ok());
            let _ = tx.send(resolved);
        });
    let maybe_path = rx
        .await
        .map_err(|_| "torrent file picker closed unexpectedly".to_string())?;
    match maybe_path {
        Some(path) => tokio::task::spawn_blocking(move || associations::read_torrent_file_payload(&path))
            .await
            .map_err(|e| format!("failed to read torrent file: {e}"))?
            .map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
async fn read_local_torrent_file(
    path: String,
) -> Result<associations::TorrentOpenPayload, String> {
    let pb = PathBuf::from(path);
    tokio::task::spawn_blocking(move || associations::read_torrent_file_payload(&pb))
        .await
        .map_err(|e| format!("failed to read torrent file: {e}"))?
}

#[tauri::command]
fn take_pending_torrent_opens(
    state: State<'_, AppState>,
) -> Vec<associations::TorrentOpenPayload> {
    state
        .pending_torrent_opens
        .lock()
        .map(|mut guard| std::mem::take(&mut *guard))
        .unwrap_or_default()
}

#[tauri::command]
async fn register_torrent_associations() -> Result<(), String> {
    tokio::task::spawn_blocking(associations::register_windows_torrent_associations)
        .await
        .map_err(|e| format!("failed to register torrent associations: {e}"))?
}

#[tauri::command]
async fn list_queues(state: State<'_, AppState>) -> Result<Vec<QueueRecord>, String> {
    state.engine.list_queues().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_queue(
    request: CreateQueueRequest,
    state: State<'_, AppState>,
) -> Result<QueueRecord, String> {
    state
        .engine
        .create_queue(request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_queue(
    id: String,
    request: UpdateQueueRequest,
    state: State<'_, AppState>,
) -> Result<QueueRecord, String> {
    state
        .engine
        .update_queue(&id, request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_queue(id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .delete_queue(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn move_download_to_queue(
    id: String,
    queue_id: String,
    state: State<'_, AppState>,
) -> Result<DownloadRecord, String> {
    state
        .engine
        .move_download_to_queue(&id, &queue_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn reorder_queue(
    queue_id: String,
    ordered_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .engine
        .reorder_queue(&queue_id, ordered_ids)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_queue(queue_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .start_queue(&queue_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pause_queue(queue_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .pause_queue(&queue_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_categories(state: State<'_, AppState>) -> Result<Vec<CategoryRecord>, String> {
    state
        .engine
        .list_categories()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_category(
    id: String,
    request: UpdateCategoryRequest,
    state: State<'_, AppState>,
) -> Result<CategoryRecord, String> {
    state
        .engine
        .update_category(&id, request)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_folder(
    default_path: Option<String>,
    app: AppHandle,
) -> Result<Option<String>, String> {
    let (tx, rx) = oneshot::channel();
    let mut builder = app.dialog().file();
    if let Some(dir) = default_path
        && !dir.trim().is_empty()
    {
        builder = builder.set_directory(PathBuf::from(dir));
    }
    builder.pick_folder(move |folder| {
        let resolved = folder.and_then(|fp| fp.into_path().ok());
        let _ = tx.send(resolved.map(|p| p.to_string_lossy().into_owned()));
    });
    rx.await
        .map_err(|_| "folder picker dialog closed unexpectedly".to_string())
}

#[tauri::command]
async fn open_file(path: String, app: AppHandle) -> Result<(), String> {
    if !tokio::fs::try_exists(&path).await.unwrap_or(false) {
        return Err(format!("file missing on disk: {path}"));
    }
    app.opener()
        .open_path(&path, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn reveal_in_file_manager(path: String, app: AppHandle) -> Result<(), String> {
    if !tokio::fs::try_exists(&path).await.unwrap_or(false) {
        return Err(format!("file missing on disk: {path}"));
    }
    app.opener()
        .reveal_item_in_dir(&path)
        .map_err(|e| e.to_string())
}

fn ensure_main_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(window) = app.get_webview_window("main") {
        return Some(window);
    }
    let window_cfg = app.config().app.windows.first()?;
    match tauri::WebviewWindowBuilder::from_config(app, window_cfg) {
        Ok(builder) => match builder.build() {
            Ok(window) => Some(window),
            Err(err) => {
                warn!("failed to recreate main window: {err}");
                None
            }
        },
        Err(err) => {
            warn!("failed to configure recreated main window: {err}");
            None
        }
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(true);
        let minimized = window.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let release = app
                .try_state::<AppState>()
                .map(|s| {
                    let st = s.engine.get_settings();
                    st.close_to_tray && st.tray_release_webview
                })
                .unwrap_or(false);
            if release {
                let _ = window.close();
            } else {
                let _ = window.hide();
            }
        } else {
            show_main_window(app);
        }
    } else {
        show_main_window(app);
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = ensure_main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        #[cfg(target_os = "windows")]
        if !window.is_focused().unwrap_or(false) {
            let _ = window.set_always_on_top(true);
            let _ = window.set_focus();
            let _ = window.set_always_on_top(false);
        }
    }
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_hide = MenuItem::with_id(app, MENU_SHOW_HIDE, "Show / Hide Window", true, None::<&str>)?;
    let pause_all_item = MenuItem::with_id(app, MENU_PAUSE_ALL, "Pause All", true, None::<&str>)?;
    let resume_all_item = MenuItem::with_id(app, MENU_RESUME_ALL, "Resume All", true, None::<&str>)?;
    let speed_limit_item = MenuItem::with_id(
        app,
        MENU_SPEED_LIMIT,
        "Toggle Speed Limit",
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "Quit PhierDL", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_hide,
            &pause_all_item,
            &resume_all_item,
            &speed_limit_item,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("PhierDL")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            match id {
                MENU_SHOW_HIDE => toggle_main_window(app),
                MENU_PAUSE_ALL => {
                    if let Some(state) = app.try_state::<AppState>() {
                        let engine = Arc::clone(&state.engine);
                        tauri::async_runtime::spawn(async move {
                            let _ = engine.pause_all().await;
                        });
                    }
                }
                MENU_RESUME_ALL => {
                    if let Some(state) = app.try_state::<AppState>() {
                        let engine = Arc::clone(&state.engine);
                        tauri::async_runtime::spawn(async move {
                            let _ = engine.resume_all().await;
                        });
                    }
                }
                MENU_SPEED_LIMIT => {
                    if let Some(state) = app.try_state::<AppState>() {
                        let engine = Arc::clone(&state.engine);
                        tauri::async_runtime::spawn(async move {
                            let current = engine.get_global_speed_limit();
                            let next_enabled = !current.enabled;
                            let next_bps = if current.limit_bps > 0 {
                                current.limit_bps
                            } else {
                                QUICK_SPEED_LIMIT_DEFAULT_BPS
                            };
                            let _ = engine.set_global_speed_limit(next_enabled, next_bps).await;
                        });
                    }
                }
                MENU_QUIT => {
                    if let Some(state) = app.try_state::<AppState>() {
                        state.quitting.store(true, Ordering::SeqCst);
                    }
                    app.exit(0);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _tray = builder.build(app)?;
    Ok(())
}

fn dispatch_desktop_notification(
    app: &AppHandle,
    data_dir: &Path,
    settings: &AppSettings,
    event: &EngineEvent,
) {
    if let Some(chime) = sound::chime_for_event(settings, event) {
        sound::play_chime_async(data_dir.to_path_buf(), chime);
    }

    if let Some(spec) = build_desktop_notification(settings, event) {
        show_desktop_notification(app, spec);
    }
}

fn show_desktop_notification(app: &AppHandle, spec: DesktopNotificationSpec) {
    #[cfg(target_os = "windows")]
    {
        let app_clone = app.clone();
        drop(tokio::task::spawn_blocking(move || {
            // Explicitly target our registered HKCU AUMID (`dev.phierdl.app`) so standalone
            // portable runs show PhierDL + the PhierDL icon rather than Windows PowerShell,
            // and keep the toast silent so only PhierDL's built-in Rust chime plays when enabled.
            let mut toast = tauri_winrt_notification::Toast::new(aumid::APP_USER_MODEL_ID)
                .title(&spec.title)
                .text1(&spec.body)
                .sound(None);

            if matches!(
                spec.target,
                NotificationTarget::Download {
                    reveal_path: Some(_),
                    ..
                }
            ) {
                toast = toast.add_button("Open folder", "reveal");
            }

            let target = spec.target;
            toast = toast.on_activated(move |action| {
                if action.as_deref() == Some("reveal")
                    && let NotificationTarget::Download {
                        reveal_path: Some(ref path),
                        ..
                    } = target
                    && Path::new(path).exists()
                {
                    if let Err(err) = app_clone.opener().reveal_item_in_dir(path) {
                        warn!("failed to reveal downloaded file from notification: {err}");
                    }
                    return Ok(());
                }

                let payload = target.to_click_payload();
                if app_clone.get_webview_window("main").is_some() {
                    if let Err(err) = app_clone.emit("phierdl://notification-click", &payload) {
                        warn!("failed to emit notification click event: {err}");
                    }
                } else if let Some(state) = app_clone.try_state::<AppState>()
                    && let Ok(mut pending) = state.pending_ui_events.lock()
                {
                    pending.notification_clicks.push(payload);
                }
                let win_app = app_clone.clone();
                if let Err(err) = app_clone.run_on_main_thread(move || {
                    show_main_window(&win_app);
                }) {
                    warn!("failed to focus window on notification click: {err}");
                }
                Ok(())
            });

            if let Err(err) = toast.show() {
                warn!("failed to show Windows toast notification: {err}");
            }
        }));
    }

    #[cfg(not(target_os = "windows"))]
    {
        let app_clone = app.clone();
        drop(tokio::task::spawn_blocking(move || {
            if let Err(err) = app_clone
                .notification()
                .builder()
                .title(spec.title)
                .body(spec.body)
                .show()
            {
                warn!("failed to show desktop notification: {err}");
            }
        }));
    }
}

fn dispatch_torrent_targets(app: &AppHandle, targets: Vec<associations::TorrentCliTarget>) {
    let has_window = app.get_webview_window("main").is_some();
    for target in targets {
        match associations::load_target_payload(&target) {
            Ok(payload) => {
                if has_window {
                    if let Err(err) = app.emit("phierdl://torrent-open", &payload) {
                        warn!("failed to emit torrent-open event: {err}");
                    }
                } else if let Some(state) = app.try_state::<AppState>()
                    && let Ok(mut pending) = state.pending_torrent_opens.lock()
                {
                    pending.push(payload);
                }
            }
            Err(err) => warn!("failed to load torrent target: {err}"),
        }
    }
}

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();

    let default_download_dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("PhierDL");

    let data_dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("PhierDL");
    let db_path = data_dir.join("phierdl.db");

    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
        dispatch_torrent_targets(app, associations::extract_torrent_cli_targets(&args));
        show_main_window(app);
    }));

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && let Some(state) = window.app_handle().try_state::<AppState>()
            {
                let quitting = state.quitting.load(Ordering::SeqCst);
                let settings = state.engine.get_settings();
                if !quitting && settings.close_to_tray && !settings.tray_release_webview {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            #[cfg(target_os = "windows")]
            if let Err(err) = aumid::register_windows_aumid(&data_dir) {
                warn!("failed to register Windows notification identity: {err}");
            }

            let config = EngineConfig {
                db_path: db_path.clone(),
                default_download_dir: default_download_dir.clone(),
            };
            let tools = ToolConfig {
                managed_bin_dir: Some(data_dir.join("bin")),
                ..ToolConfig::default()
            };

            let engine = tauri::async_runtime::block_on(DownloadEngine::open_with_tools(
                config, tools,
            ))
            .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let engine = Arc::new(engine);

            let pending_ui_events = Arc::new(std::sync::Mutex::new(PendingUiEvents::default()));
            let handoff_app = app.handle().clone();
            let handoff_pending = Arc::clone(&pending_ui_events);
            let on_handoff: HandoffCallback = Arc::new(move |payload| {
                if handoff_app.get_webview_window("main").is_some() {
                    if let Err(err) = handoff_app.emit("phierdl://browser-handoff", &payload) {
                        warn!("failed to emit browser handoff event: {err}");
                    }
                } else if let Ok(mut pending) = handoff_pending.lock() {
                    pending.handoffs.push(payload);
                }
                let win_app = handoff_app.clone();
                if let Err(err) = handoff_app.run_on_main_thread(move || {
                    show_main_window(&win_app);
                }) {
                    warn!("failed to schedule window focus on main thread: {err}");
                }
            });

            let auto_start_app = app.handle().clone();
            let auto_start_engine = Arc::clone(&engine);
            let on_auto_start: AutoStartCallback = Arc::new(move |download| {
                let settings = auto_start_engine.get_settings();
                if let Some(spec) = build_browser_start_notification(&settings, &download) {
                    show_desktop_notification(&auto_start_app, spec);
                }
            });

            let bridge = Arc::new(BridgeController::with_callbacks(
                Arc::clone(&engine),
                Some(on_handoff),
                Some(on_auto_start),
            ));
            let initial_port = engine.get_settings().loopback_port;
            if let Err(err) = tauri::async_runtime::block_on(bridge.start_or_restart(initial_port))
            {
                warn!("{err}");
            }

            let quitting = Arc::new(AtomicBool::new(false));
            let shutdown_token = CancellationToken::new();
            let startup_args: Vec<String> = std::env::args().collect();
            let initial_torrent_opens: Vec<associations::TorrentOpenPayload> =
                associations::extract_torrent_cli_targets(&startup_args)
                    .iter()
                    .filter_map(|t| match associations::load_target_payload(t) {
                        Ok(p) => Some(p),
                        Err(err) => {
                            warn!("failed to load startup torrent target: {err}");
                            None
                        }
                    })
                    .collect();

            app.manage(AppState {
                engine: Arc::clone(&engine),
                bridge,
                data_dir: data_dir.clone(),
                quitting: Arc::clone(&quitting),
                shutdown_token: shutdown_token.clone(),
                pending_update: Arc::new(AsyncMutex::new(None)),
                pending_torrent_opens: Arc::new(std::sync::Mutex::new(initial_torrent_opens)),
                pending_ui_events,
            });

            if let Err(err) =
                autostart::reconcile_on_startup(engine.get_settings().launch_on_startup)
            {
                warn!("failed to reconcile Windows startup registration: {err}");
            }

            let tray_ready = match setup_tray(app) {
                Ok(()) => true,
                Err(err) => {
                    warn!("failed to initialize system tray: {err}");
                    false
                }
            };

            if !tray_ready || !autostart::is_autostart_launch(std::env::args()) {
                show_main_window(app.handle());
            }

            // Engine event forwarder + native desktop notifications + built-in chimes.
            let mut rx = engine.subscribe();
            let app_handle = app.handle().clone();
            let notif_engine = Arc::clone(&engine);
            let notif_data_dir = data_dir;
            tauri::async_runtime::spawn(async move {
                loop {
                    match rx.recv().await {
                        Ok(event) => {
                            if app_handle.get_webview_window("main").is_some()
                                && let Err(err) = app_handle.emit("phierdl://event", &event)
                            {
                                error!("failed to emit engine event: {err}");
                            }
                            let settings = notif_engine.get_settings();
                            dispatch_desktop_notification(
                                &app_handle,
                                &notif_data_dir,
                                &settings,
                                &event,
                            );
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
            });

            // Quiet deduplicated clipboard URL monitor (never steals window focus).
            let clip_app = app.handle().clone();
            let clip_engine = Arc::clone(&engine);
            let clip_shutdown = shutdown_token;
            tauri::async_runtime::spawn(async move {
                let mut watcher = ClipboardUrlWatcher::new();
                let mut interval = tokio::time::interval(Duration::from_millis(1500));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                loop {
                    tokio::select! {
                        biased;
                        () = clip_shutdown.cancelled() => break,
                        _ = interval.tick() => {}
                    }
                    if !clip_engine.get_settings().clipboard_monitor_enabled {
                        watcher.reset();
                        continue;
                    }
                    if clip_app.get_webview_window("main").is_none() {
                        continue;
                    }
                    let reader_app = clip_app.clone();
                    let read_result =
                        tokio::task::spawn_blocking(move || reader_app.clipboard().read_text())
                            .await;
                    if let Ok(Ok(text)) = read_result
                        && let Some(url) = watcher.observe(&text)
                        && let Err(err) =
                            clip_app.emit("phierdl://clipboard-url", ClipboardUrlPayload { url })
                    {
                        warn!("failed to emit clipboard url event: {err}");
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            check_for_update,
            install_update,
            list_downloads,
            query_downloads,
            get_download,
            add_download,
            import_staged_blob,
            discard_staged_blob,
            pause_download,
            resume_download,
            cancel_download,
            remove_download,
            retry_download,
            restart_download,
            refresh_download_link,
            pause_all,
            resume_all,
            get_global_speed_limit,
            set_global_speed_limit,
            set_download_speed_limit,
            verify_download_checksum,
            get_default_download_dir,
            get_settings,
            update_settings,
            regenerate_loopback_token,
            test_notification_sound,
            get_media_tools_status,
            check_media_tools_updates,
            install_media_tool,
            take_pending_ui_events,
            probe_media_url,
            probe_torrent,
            update_torrent_files,
            stop_seeding,
            pick_torrent_file,
            read_local_torrent_file,
            take_pending_torrent_opens,
            register_torrent_associations,
            list_queues,
            create_queue,
            update_queue,
            delete_queue,
            move_download_to_queue,
            reorder_queue,
            start_queue,
            pause_queue,
            list_categories,
            update_category,
            pick_folder,
            open_file,
            reveal_in_file_manager
        ])
        .build(tauri::generate_context!());

    match app {
        Ok(app) => {
            app.run(|handle, event| match event {
                #[cfg(target_os = "macos")]
                RunEvent::Reopen {
                    has_visible_windows,
                    ..
                } => {
                    if !has_visible_windows {
                        show_main_window(handle);
                    }
                }
                #[cfg(target_os = "macos")]
                RunEvent::Opened { urls } => {
                    let targets = associations::extract_torrent_open_urls(&urls);
                    if !targets.is_empty() {
                        dispatch_torrent_targets(handle, targets);
                        show_main_window(handle);
                    }
                }
                RunEvent::ExitRequested { api, .. } => {
                    if let Some(state) = handle.try_state::<AppState>()
                        && !state.quitting.load(Ordering::SeqCst)
                        && state.engine.get_settings().close_to_tray
                    {
                        api.prevent_exit();
                    }
                }
                RunEvent::Exit => {
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.quitting.store(true, Ordering::SeqCst);
                        state.shutdown_token.cancel();
                        tauri::async_runtime::block_on(async {
                            state.bridge.shutdown().await;
                            state.engine.shutdown().await;
                        });
                    }
                }
                _ => {}
            });
        }
        Err(err) => error!("failed to build PhierDL desktop app: {err}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use phierdl_engine::{ChecksumStatus, DownloadKind};

    fn sample_record(id: &str, final_path: Option<&str>) -> DownloadRecord {
        DownloadRecord {
            id: id.to_string(),
            url: "https://example.com/clip.mp4".to_string(),
            final_url: None,
            filename: "clip.mp4".to_string(),
            destination_dir: "C:/Downloads/PhierDL/Video".to_string(),
            temp_path: None,
            final_path: final_path.map(ToOwned::to_owned),
            total_bytes: Some(1024),
            downloaded_bytes: 1024,
            speed_bps: 0,
            eta_seconds: Some(0),
            status: DownloadStatus::Completed,
            error_message: None,
            etag: None,
            last_modified: None,
            accepts_ranges: true,
            queue_id: "default".to_string(),
            queue_position: 0,
            category_id: Some("video".to_string()),
            max_connections: 8,
            speed_limit_bps: None,
            headers: BTreeMap::new(),
            expected_checksum_algo: None,
            expected_checksum_hex: None,
            computed_checksum_algo: None,
            computed_checksum_hex: None,
            checksum_status: ChecksumStatus::Unverified,
            retry_count: 0,
            segments: Vec::new(),
            file_missing: false,
            kind: DownloadKind::Media,
            media_format: None,
            media_format_label: None,
            media_playlist: false,
            torrent_info: None,
            created_at: "2026-11-28T00:00:00Z".to_string(),
            updated_at: "2026-11-28T00:00:00Z".to_string(),
            completed_at: Some("2026-11-28T00:00:05Z".to_string()),
        }
    }

    #[test]
    fn builds_click_targets_for_completed_failed_and_queue_notifications() {
        let settings = AppSettings::default_with_dir(Path::new("C:/Downloads/PhierDL"));

        let completed = build_desktop_notification(
            &settings,
            &EngineEvent::Completed {
                download: sample_record("dl-9", Some("C:/Downloads/PhierDL/Video/clip.mp4")),
            },
        )
        .unwrap_or_else(|| panic!("expected completed notification"));
        assert_eq!(
            completed.target,
            NotificationTarget::Download {
                id: "dl-9".to_string(),
                reveal_path: Some("C:/Downloads/PhierDL/Video/clip.mp4".to_string()),
            }
        );
        assert_eq!(
            completed.target.to_click_payload(),
            NotificationClickPayload {
                download_id: Some("dl-9".to_string()),
                queue_id: None,
            }
        );

        let queue_done = build_desktop_notification(
            &settings,
            &EngineEvent::QueueCompleted {
                queue_id: "q-night".to_string(),
                queue_name: "Overnight".to_string(),
            },
        )
        .unwrap_or_else(|| panic!("expected queue notification"));
        assert_eq!(
            queue_done.target.to_click_payload(),
            NotificationClickPayload {
                download_id: None,
                queue_id: Some("q-night".to_string()),
            }
        );

        let mut browser_start_settings = settings;
        let started = build_browser_start_notification(
            &browser_start_settings,
            &sample_record("dl-start-1", None),
        )
        .unwrap_or_else(|| panic!("expected browser start notification"));
        assert_eq!(started.title, "Download started");
        assert_eq!(started.body, "clip.mp4");
        assert_eq!(
            started.target,
            NotificationTarget::Download {
                id: "dl-start-1".to_string(),
                reveal_path: None,
            }
        );

        browser_start_settings.notify_on_browser_start = false;
        assert!(
            build_browser_start_notification(
                &browser_start_settings,
                &sample_record("dl-start-2", None),
            )
            .is_none()
        );
    }
}
