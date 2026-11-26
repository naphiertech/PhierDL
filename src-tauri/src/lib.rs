use std::path::PathBuf;
use std::sync::Arc;

use phierdl_engine::{
    AddDownloadRequest, ChecksumAlgorithm, DownloadEngine, DownloadRecord, EngineConfig,
    GlobalSpeedLimit, RefreshLinkRequest,
};
use tauri::{Emitter, Manager, RunEvent, State};
use tracing::error;

struct AppState {
    engine: Arc<DownloadEngine>,
    default_download_dir: PathBuf,
}

#[tauri::command]
async fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadRecord>, String> {
    state.engine.list_downloads().await.map_err(|e| e.to_string())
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
    state.default_download_dir.to_string_lossy().into_owned()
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
        .unwrap_or_else(|| PathBuf::from("."));

    let data_dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("PhierDL");
    let db_path = data_dir.join("phierdl.db");

    let app = tauri::Builder::default()
        .setup(move |app| {
            let config = EngineConfig {
                db_path: db_path.clone(),
                default_download_dir: default_download_dir.clone(),
            };

            let engine = tauri::async_runtime::block_on(DownloadEngine::open(config))
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let engine = Arc::new(engine);

            let mut rx = engine.subscribe();
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    match rx.recv().await {
                        Ok(event) => {
                            if let Err(err) = app_handle.emit("phierdl://event", &event) {
                                error!("failed to emit engine event: {err}");
                            }
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
            });

            app.manage(AppState {
                engine,
                default_download_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_downloads,
            get_download,
            add_download,
            pause_download,
            resume_download,
            cancel_download,
            retry_download,
            restart_download,
            refresh_download_link,
            pause_all,
            resume_all,
            get_global_speed_limit,
            set_global_speed_limit,
            set_download_speed_limit,
            verify_download_checksum,
            get_default_download_dir
        ])
        .build(tauri::generate_context!());

    match app {
        Ok(app) => {
            app.run(|handle, event| {
                if let RunEvent::Exit = event
                    && let Some(state) = handle.try_state::<AppState>()
                {
                    tauri::async_runtime::block_on(state.engine.shutdown());
                }
            });
        }
        Err(err) => error!("failed to build PhierDL desktop app: {err}"),
    }
}
