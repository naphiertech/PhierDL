use std::path::PathBuf;
use std::sync::Arc;

use phierdl_engine::{AddDownloadRequest, DownloadEngine, DownloadRecord, EngineConfig};
use tauri::{Emitter, Manager, State};
use tracing::error;

struct AppState {
    engine: Arc<DownloadEngine>,
    default_download_dir: PathBuf,
}

#[tauri::command]
async fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadRecord>, String> {
    state
        .engine
        .list_downloads()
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

    let builder = tauri::Builder::default()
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
            add_download,
            get_default_download_dir
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        error!("failed to run PhierDL desktop app: {err}");
    }
}
