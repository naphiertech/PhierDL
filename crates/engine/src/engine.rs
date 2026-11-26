use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chrono::Utc;
use futures_util::StreamExt;
use reqwest::{Client, Response};
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tokio::sync::broadcast;
use tracing::{error, info, warn};
use url::Url;
use uuid::Uuid;

use crate::db::{DEFAULT_QUEUE_ID, DbHandle};
use crate::error::EngineError;
use crate::model::{AddDownloadRequest, DownloadRecord, DownloadStatus, EngineConfig, EngineEvent};
use crate::probe::{build_header_map, probe_url, resolve_filename, sanitize_filename};

const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(200);
const SPEED_EMA_ALPHA: f64 = 0.35;

/// Core asynchronous HTTP/HTTPS download engine backed by SQLite persistence.
pub struct DownloadEngine {
    db: DbHandle,
    config: EngineConfig,
    client: Client,
    events: broadcast::Sender<EngineEvent>,
}

struct TransferRunner {
    db: DbHandle,
    client: Client,
    events: broadcast::Sender<EngineEvent>,
}

impl DownloadEngine {
    /// Opens the SQLite database (running embedded migrations) and prepares the HTTP client.
    pub async fn open(config: EngineConfig) -> Result<Self, EngineError> {
        tokio::fs::create_dir_all(&config.default_download_dir).await?;
        let db = DbHandle::open(config.db_path.clone()).await?;
        let client = Client::builder()
            .user_agent("PhierDL/0.1")
            .redirect(reqwest::redirect::Policy::limited(10))
            .connect_timeout(Duration::from_secs(20))
            .build()?;

        let (events, _) = broadcast::channel(512);
        Ok(Self {
            db,
            config,
            client,
            events,
        })
    }

    /// Subscribes to live engine lifecycle and progress events.
    pub fn subscribe(&self) -> broadcast::Receiver<EngineEvent> {
        self.events.subscribe()
    }

    /// Returns all persisted download records ordered newest first.
    pub async fn list_downloads(&self) -> Result<Vec<DownloadRecord>, EngineError> {
        self.db.list_downloads().await
    }

    /// Returns a single download record by ID.
    pub async fn get_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        self.db.get_download(id.to_string()).await
    }

    /// Validates, persists, and starts a new HTTP/HTTPS download.
    pub async fn add_download(
        &self,
        req: AddDownloadRequest,
    ) -> Result<DownloadRecord, EngineError> {
        let trimmed_url = req.url.trim();
        let parsed =
            Url::parse(trimmed_url).map_err(|_| EngineError::InvalidUrl(req.url.clone()))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(EngineError::InvalidUrl(format!(
                "unsupported scheme '{}'; only http and https are supported",
                parsed.scheme()
            )));
        }

        // Validate custom headers upfront before persisting.
        let _ = build_header_map(&req.headers)?;

        let dest_dir = req
            .destination_dir
            .clone()
            .unwrap_or_else(|| self.config.default_download_dir.clone());
        if dest_dir.as_os_str().is_empty() {
            return Err(EngineError::InvalidDestination(
                "destination directory cannot be empty".to_string(),
            ));
        }
        tokio::fs::create_dir_all(&dest_dir).await?;

        let explicit_filename = req
            .filename
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(sanitize_filename);

        let initial_filename =
            resolve_filename(explicit_filename.as_deref(), None, parsed.as_str());

        let now = Utc::now().to_rfc3339();
        let record = DownloadRecord {
            id: Uuid::new_v4().to_string(),
            url: parsed.to_string(),
            final_url: None,
            filename: initial_filename,
            destination_dir: dest_dir.to_string_lossy().into_owned(),
            temp_path: None,
            final_path: None,
            total_bytes: None,
            downloaded_bytes: 0,
            speed_bps: 0,
            eta_seconds: None,
            status: DownloadStatus::Queued,
            error_message: None,
            etag: None,
            last_modified: None,
            accepts_ranges: false,
            queue_id: DEFAULT_QUEUE_ID.to_string(),
            headers: req.headers,
            created_at: now.clone(),
            updated_at: now,
            completed_at: None,
        };

        self.db.insert_download(record.clone()).await?;
        let _ = self.events.send(EngineEvent::Added {
            download: record.clone(),
        });

        let runner = TransferRunner {
            db: self.db.clone(),
            client: self.client.clone(),
            events: self.events.clone(),
        };
        let task_record = record.clone();

        tokio::spawn(async move {
            runner.run(task_record, explicit_filename).await;
        });

        Ok(record)
    }
}

impl TransferRunner {
    async fn transition_status(
        &self,
        record: &mut DownloadRecord,
        next: DownloadStatus,
        error_message: Option<String>,
    ) -> Result<(), EngineError> {
        if !record.status.can_transition_to(next) {
            return Err(EngineError::InvalidTransition {
                from: record.status,
                to: next,
            });
        }
        record.status = next;
        record.error_message = error_message.clone();
        record.updated_at = Utc::now().to_rfc3339();
        if next == DownloadStatus::Completed {
            record.completed_at = Some(record.updated_at.clone());
            record.speed_bps = 0;
            record.eta_seconds = Some(0);
        } else if next == DownloadStatus::Failed {
            record.speed_bps = 0;
            record.eta_seconds = None;
        }

        self.db.update_download(record.clone()).await?;

        if next == DownloadStatus::Completed {
            let _ = self.events.send(EngineEvent::Completed {
                download: record.clone(),
            });
        } else {
            let _ = self.events.send(EngineEvent::StatusChanged {
                id: record.id.clone(),
                status: next,
                error_message,
                download: record.clone(),
            });
        }
        Ok(())
    }

    async fn run(self, mut record: DownloadRecord, explicit_filename: Option<String>) {
        if let Err(err) = self.execute(&mut record, explicit_filename).await {
            warn!(download_id = %record.id, error = %err, "download failed");
            let msg = err.to_string();
            if let Err(db_err) = self
                .transition_status(&mut record, DownloadStatus::Failed, Some(msg))
                .await
            {
                error!(download_id = %record.id, error = %db_err, "failed to persist Failed status");
            }
        }
    }

    async fn execute(
        &self,
        record: &mut DownloadRecord,
        explicit_filename: Option<String>,
    ) -> Result<(), EngineError> {
        self.transition_status(record, DownloadStatus::Probing, None)
            .await?;

        let probe = probe_url(
            &self.client,
            &record.url,
            &record.headers,
            explicit_filename.as_deref(),
        )
        .await?;

        let meta = probe.metadata;
        record.final_url = Some(meta.final_url.clone());
        record.filename = meta.filename;
        record.total_bytes = meta.total_bytes;
        record.accepts_ranges = meta.accepts_ranges;
        record.etag = meta.etag;
        record.last_modified = meta.last_modified;

        let dest_dir = PathBuf::from(&record.destination_dir);
        tokio::fs::create_dir_all(&dest_dir).await?;

        let final_path = resolve_destination_path(&dest_dir, &record.filename).await?;
        if let Some(resolved_name) = final_path.file_name().and_then(|n| n.to_str()) {
            record.filename = resolved_name.to_string();
        }
        let temp_path = part_path_for(&final_path);

        record.temp_path = Some(temp_path.to_string_lossy().into_owned());
        record.final_path = Some(final_path.to_string_lossy().into_owned());

        self.transition_status(record, DownloadStatus::Downloading, None)
            .await?;

        self.stream_to_part_file(&meta.final_url, &temp_path, probe.open_get_response, record)
            .await?;

        // Atomic rename once all bytes are flushed to disk.
        tokio::fs::rename(&temp_path, &final_path).await?;
        record.temp_path = None;
        if record.total_bytes.is_none() {
            record.total_bytes = Some(record.downloaded_bytes);
        }

        info!(download_id = %record.id, bytes = record.downloaded_bytes, "download completed");
        self.transition_status(record, DownloadStatus::Completed, None)
            .await?;
        Ok(())
    }

    async fn stream_to_part_file(
        &self,
        url: &str,
        temp_path: &Path,
        open_get_response: Option<Response>,
        record: &mut DownloadRecord,
    ) -> Result<(), EngineError> {
        let response = match open_get_response {
            Some(resp) => resp,
            None => {
                let header_map = build_header_map(&record.headers)?;
                let resp = self.client.get(url).headers(header_map).send().await?;
                if !resp.status().is_success() {
                    return Err(EngineError::HttpStatus {
                        status: resp.status().as_u16(),
                        url: resp.url().to_string(),
                    });
                }
                resp
            }
        };

        if record.total_bytes.is_none() {
            record.total_bytes = response.content_length();
        }

        let mut file = File::create(temp_path).await?;
        let mut stream = response.bytes_stream();

        let mut downloaded: u64 = 0;
        let mut window_bytes: u64 = 0;
        let mut last_tick = Instant::now();
        let mut ema_speed: f64 = 0.0;

        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res?;
            file.write_all(&chunk).await?;
            let len = chunk.len() as u64;
            downloaded = downloaded.saturating_add(len);
            window_bytes = window_bytes.saturating_add(len);

            let elapsed = last_tick.elapsed();
            if elapsed >= PROGRESS_EMIT_INTERVAL {
                let secs = elapsed.as_secs_f64().max(0.001);
                let instant_bps = (window_bytes as f64) / secs;
                ema_speed = if ema_speed <= 0.0 {
                    instant_bps
                } else {
                    SPEED_EMA_ALPHA * instant_bps + (1.0 - SPEED_EMA_ALPHA) * ema_speed
                };
                let speed_bps = ema_speed.round().max(0.0) as u64;
                let eta_seconds = compute_eta(downloaded, record.total_bytes, speed_bps);

                record.downloaded_bytes = downloaded;
                record.speed_bps = speed_bps;
                record.eta_seconds = eta_seconds;

                let _ = self.events.send(EngineEvent::Progress {
                    id: record.id.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes: record.total_bytes,
                    speed_bps,
                    eta_seconds,
                });

                window_bytes = 0;
                last_tick = Instant::now();
            }
        }

        file.flush().await?;
        file.sync_data().await?;
        drop(file);

        record.downloaded_bytes = downloaded;
        Ok(())
    }
}

fn compute_eta(downloaded: u64, total: Option<u64>, speed_bps: u64) -> Option<u64> {
    let total_bytes = total?;
    if downloaded >= total_bytes {
        return Some(0);
    }
    if speed_bps == 0 {
        return None;
    }
    Some((total_bytes - downloaded).div_ceil(speed_bps))
}

fn part_path_for(final_path: &Path) -> PathBuf {
    let mut os = final_path.as_os_str().to_os_string();
    os.push(".phierdl.part");
    PathBuf::from(os)
}

async fn path_is_occupied(final_path: &Path) -> Result<bool, EngineError> {
    Ok(tokio::fs::try_exists(final_path).await?
        || tokio::fs::try_exists(part_path_for(final_path)).await?)
}

/// Ensures neither an existing file nor an in-flight `.phierdl.part` is clobbered.
async fn resolve_destination_path(dest_dir: &Path, filename: &str) -> Result<PathBuf, EngineError> {
    let candidate = dest_dir.join(filename);
    if !path_is_occupied(&candidate).await? {
        return Ok(candidate);
    }

    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(filename);
    let ext = path.extension().and_then(|e| e.to_str());

    for n in 1..10_000_u32 {
        let next_name = match ext {
            Some(e) => format!("{stem} ({n}).{e}"),
            None => format!("{stem} ({n})"),
        };
        let next = dest_dir.join(next_name);
        if !path_is_occupied(&next).await? {
            return Ok(next);
        }
    }

    Ok(dest_dir.join(format!("{}-{filename}", Uuid::new_v4())))
}
