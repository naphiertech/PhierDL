use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use tokio::sync::{broadcast, oneshot};
use tokio_util::sync::CancellationToken;
use tracing::{error, info, warn};
use url::Url;
use uuid::Uuid;

use crate::checksum::{compute_file_checksum, normalize_expected_checksum};
use crate::db::{DEFAULT_QUEUE_ID, DbHandle};
use crate::error::EngineError;
use crate::model::{
    AddDownloadRequest, ChecksumAlgorithm, ChecksumStatus, DownloadRecord, DownloadStatus,
    EngineConfig, EngineEvent, GlobalSpeedLimit, ProbeMetadata, RefreshLinkRequest,
};
use crate::probe::{build_header_map, probe_url, resolve_filename, sanitize_filename};
use crate::rate_limit::RateLimiter;
use crate::transfer::{
    MIN_SPLIT_SIZE_BYTES, TransferContext, TransferStop, run_multi_segment, run_single_stream,
};

const DEFAULT_MAX_CONNECTIONS: u32 = 8;

#[derive(Debug, Clone, Copy)]
enum StopReason {
    Pause,
    Cancel { delete_part: bool },
    Shutdown,
}

struct ActiveHandle {
    cancel: CancellationToken,
    stop_reason: Arc<Mutex<Option<StopReason>>>,
    limiter: Arc<RateLimiter>,
    done_rx: Mutex<Option<oneshot::Receiver<()>>>,
}

/// Core asynchronous HTTP/HTTPS download engine backed by SQLite persistence.
pub struct DownloadEngine {
    db: DbHandle,
    config: EngineConfig,
    client: Client,
    events: broadcast::Sender<EngineEvent>,
    global_limiter: Arc<RateLimiter>,
    global_limit_state: Arc<Mutex<GlobalSpeedLimit>>,
    active: Arc<Mutex<HashMap<String, ActiveHandle>>>,
}

impl DownloadEngine {
    /// Opens SQLite (running migrations), recovers any interrupted transfers, and initializes HTTP + rate limiting.
    pub async fn open(config: EngineConfig) -> Result<Self, EngineError> {
        tokio::fs::create_dir_all(&config.default_download_dir).await?;
        let db = DbHandle::open(config.db_path.clone()).await?;
        let recovered = db.recover_interrupted().await?;
        if recovered > 0 {
            info!(recovered, "restored interrupted downloads to paused state");
        }

        let persisted_limit = db.get_global_speed_limit().await?;
        let effective_bps = if persisted_limit.enabled && persisted_limit.limit_bps > 0 {
            Some(persisted_limit.limit_bps)
        } else {
            None
        };

        let client = Client::builder()
            .user_agent("PhierDL/0.1")
            .redirect(reqwest::redirect::Policy::limited(10))
            .connect_timeout(Duration::from_secs(20))
            .build()?;

        let (events, _) = broadcast::channel(1024);
        Ok(Self {
            db,
            config,
            client,
            events,
            global_limiter: Arc::new(RateLimiter::new(effective_bps)),
            global_limit_state: Arc::new(Mutex::new(persisted_limit)),
            active: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<EngineEvent> {
        self.events.subscribe()
    }

    pub async fn list_downloads(&self) -> Result<Vec<DownloadRecord>, EngineError> {
        self.db.list_downloads().await
    }

    pub async fn get_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        self.db.get_download(id.to_string()).await
    }

    pub fn get_global_speed_limit(&self) -> GlobalSpeedLimit {
        *self
            .global_limit_state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
    }

    /// Updates global speed limit live without interrupting active transfers and persists it to SQLite.
    pub async fn set_global_speed_limit(
        &self,
        enabled: bool,
        limit_bps: u64,
    ) -> Result<GlobalSpeedLimit, EngineError> {
        let state = GlobalSpeedLimit { enabled, limit_bps };
        self.db.set_global_speed_limit(state).await?;
        {
            let mut guard = self
                .global_limit_state
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            *guard = state;
        }
        let effective = if enabled && limit_bps > 0 {
            Some(limit_bps)
        } else {
            None
        };
        self.global_limiter.set_limit(effective);
        let _ = self
            .events
            .send(EngineEvent::GlobalSpeedLimitChanged { enabled, limit_bps });
        Ok(state)
    }

    /// Updates a download's per-transfer speed limit live (None = unlimited) and persists it.
    pub async fn set_download_speed_limit(
        &self,
        id: &str,
        limit_bps: Option<u64>,
    ) -> Result<DownloadRecord, EngineError> {
        let normalized = limit_bps.filter(|&v| v > 0);
        let mut record = self.db.get_download(id.to_string()).await?;
        record.speed_limit_bps = normalized;
        record.updated_at = Utc::now().to_rfc3339();
        self.db.update_download(record.clone()).await?;

        if let Some(handle) = self
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(id)
        {
            handle.limiter.set_limit(normalized);
        }

        let _ = self.events.send(EngineEvent::Updated {
            download: record.clone(),
        });
        Ok(record)
    }

    /// Validates, persists, and starts a new HTTP/HTTPS download.
    pub async fn add_download(
        &self,
        req: AddDownloadRequest,
    ) -> Result<DownloadRecord, EngineError> {
        let parsed = validate_http_url(&req.url)?;
        let _ = build_header_map(&req.headers)?;

        let expected_checksum = match req.expected_checksum.as_deref().map(str::trim) {
            Some(raw) if !raw.is_empty() => {
                Some(normalize_expected_checksum(raw, req.expected_checksum_algo)?)
            }
            _ => None,
        };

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

        let max_connections = req
            .max_connections
            .unwrap_or(DEFAULT_MAX_CONNECTIONS)
            .clamp(1, 16);
        let speed_limit_bps = req.speed_limit_bps.filter(|&v| v > 0);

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
            max_connections,
            speed_limit_bps,
            headers: req.headers,
            expected_checksum_algo: expected_checksum.as_ref().map(|(a, _)| *a),
            expected_checksum_hex: expected_checksum.map(|(_, h)| h),
            computed_checksum_algo: None,
            computed_checksum_hex: None,
            checksum_status: ChecksumStatus::Unverified,
            retry_count: 0,
            segments: Vec::new(),
            created_at: now.clone(),
            updated_at: now,
            completed_at: None,
        };

        self.db.insert_download(record.clone()).await?;
        let _ = self.events.send(EngineEvent::Added {
            download: record.clone(),
        });

        self.spawn_transfer(record.clone(), explicit_filename, false);
        Ok(record)
    }

    /// Cleanly pauses an active download and flushes segment checkpoints to SQLite.
    pub async fn pause_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let done_rx = {
            let guard = self.active.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(handle) = guard.get(id) {
                *handle
                    .stop_reason
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = Some(StopReason::Pause);
                handle.cancel.cancel();
                handle
                    .done_rx
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .take()
            } else {
                None
            }
        };

        if let Some(rx) = done_rx {
            let _ = rx.await;
            return self.db.get_download(id.to_string()).await;
        }

        let mut record = self.db.get_download(id.to_string()).await?;
        if record.status == DownloadStatus::Paused {
            return Ok(record);
        }
        transition_status(&self.db, &self.events, &mut record, DownloadStatus::Paused, None)
            .await?;
        Ok(record)
    }

    /// Resumes a paused download from its checkpointed offsets after verifying remote file identity.
    pub async fn resume_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let mut record = self.db.get_download(id.to_string()).await?;
        if !matches!(record.status, DownloadStatus::Paused | DownloadStatus::Failed) {
            return Err(EngineError::InvalidTransition {
                from: record.status,
                to: DownloadStatus::Queued,
            });
        }
        transition_status(&self.db, &self.events, &mut record, DownloadStatus::Queued, None)
            .await?;
        self.spawn_transfer(record.clone(), Some(record.filename.clone()), true);
        Ok(record)
    }

    /// Cancels a download, stopping workers and optionally deleting its `.phierdl.part` file.
    pub async fn cancel_download(
        &self,
        id: &str,
        delete_part: bool,
    ) -> Result<DownloadRecord, EngineError> {
        let done_rx = {
            let guard = self.active.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(handle) = guard.get(id) {
                *handle
                    .stop_reason
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = Some(StopReason::Cancel { delete_part });
                handle.cancel.cancel();
                handle
                    .done_rx
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .take()
            } else {
                None
            }
        };

        if let Some(rx) = done_rx {
            let _ = rx.await;
            return self.db.get_download(id.to_string()).await;
        }

        let mut record = self.db.get_download(id.to_string()).await?;
        if delete_part
            && let Some(temp) = record.temp_path.take()
            && tokio::fs::try_exists(&temp).await.unwrap_or(false)
        {
            let _ = tokio::fs::remove_file(&temp).await;
        }
        transition_status(
            &self.db,
            &self.events,
            &mut record,
            DownloadStatus::Cancelled,
            None,
        )
        .await?;
        Ok(record)
    }

    /// Retries a failed download (resuming if a valid `.phierdl.part` exists, otherwise starting fresh).
    pub async fn retry_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let record = self.db.get_download(id.to_string()).await?;
        if record.status != DownloadStatus::Failed {
            return Err(EngineError::InvalidTransition {
                from: record.status,
                to: DownloadStatus::Queued,
            });
        }
        let has_part = match record.temp_path.as_deref() {
            Some(p) => tokio::fs::try_exists(p).await.unwrap_or(false) && record.downloaded_bytes > 0,
            None => false,
        };
        if has_part {
            self.resume_download(id).await
        } else {
            self.restart_download(id).await
        }
    }

    /// Restarts any download from byte 0, clearing previous partial files and segments.
    pub async fn restart_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let _ = self.pause_download(id).await;
        let mut record = self.db.get_download(id.to_string()).await?;

        if let Some(temp) = record.temp_path.take()
            && tokio::fs::try_exists(&temp).await.unwrap_or(false)
        {
            let _ = tokio::fs::remove_file(&temp).await;
        }

        record.downloaded_bytes = 0;
        record.speed_bps = 0;
        record.eta_seconds = None;
        record.etag = None;
        record.last_modified = None;
        record.error_message = None;
        record.computed_checksum_algo = None;
        record.computed_checksum_hex = None;
        record.checksum_status = ChecksumStatus::Unverified;
        record.completed_at = None;
        record.segments.clear();
        self.db.replace_segments(record.id.clone(), Vec::new()).await?;

        transition_status(&self.db, &self.events, &mut record, DownloadStatus::Queued, None)
            .await?;
        self.spawn_transfer(record.clone(), Some(record.filename.clone()), false);
        Ok(record)
    }

    /// Replaces URL and/or request headers on a `NeedsRefresh` download and resumes from persisted bytes.
    pub async fn refresh_download_link(
        &self,
        id: &str,
        req: RefreshLinkRequest,
    ) -> Result<DownloadRecord, EngineError> {
        let parsed = validate_http_url(&req.url)?;
        let _ = build_header_map(&req.headers)?;

        let mut record = self.db.get_download(id.to_string()).await?;
        if record.status != DownloadStatus::NeedsRefresh {
            return Err(EngineError::InvalidTransition {
                from: record.status,
                to: DownloadStatus::Queued,
            });
        }

        record.url = parsed.to_string();
        record.final_url = None;
        if !req.headers.is_empty() {
            record.headers = req.headers;
        }
        record.error_message = None;
        record.updated_at = Utc::now().to_rfc3339();
        self.db.update_download(record.clone()).await?;

        transition_status(&self.db, &self.events, &mut record, DownloadStatus::Queued, None)
            .await?;
        self.spawn_transfer(record.clone(), Some(record.filename.clone()), true);
        Ok(record)
    }

    pub async fn pause_all(&self) -> Result<(), EngineError> {
        let ids: Vec<String> = self
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .keys()
            .cloned()
            .collect();
        for id in ids {
            let _ = self.pause_download(&id).await;
        }
        Ok(())
    }

    pub async fn resume_all(&self) -> Result<(), EngineError> {
        let downloads = self.db.list_downloads().await?;
        for dl in downloads {
            if dl.status == DownloadStatus::Paused {
                let _ = self.resume_download(&dl.id).await;
            }
        }
        Ok(())
    }

    /// Computes a streaming hash on a completed file and compares against an optional expected digest.
    pub async fn verify_checksum(
        &self,
        id: &str,
        algo: Option<ChecksumAlgorithm>,
        expected_hex: Option<String>,
    ) -> Result<DownloadRecord, EngineError> {
        let mut record = self.db.get_download(id.to_string()).await?;
        let target_path = record
            .final_path
            .as_deref()
            .map(PathBuf::from)
            .ok_or_else(|| EngineError::FileMissing("download has no completed file path".to_string()))?;

        let (resolved_algo, expected_norm) = match expected_hex.as_deref().map(str::trim) {
            Some(raw) if !raw.is_empty() => {
                let (a, hex) = normalize_expected_checksum(raw, algo)?;
                (a, Some(hex))
            }
            _ => {
                let a = algo
                    .or(record.expected_checksum_algo)
                    .unwrap_or(ChecksumAlgorithm::Sha256);
                let existing = if record.expected_checksum_algo == Some(a) {
                    record.expected_checksum_hex.clone()
                } else {
                    None
                };
                (a, existing)
            }
        };

        record.checksum_status = ChecksumStatus::Verifying;
        if let Some(ref exp) = expected_norm {
            record.expected_checksum_algo = Some(resolved_algo);
            record.expected_checksum_hex = Some(exp.clone());
        }
        record.updated_at = Utc::now().to_rfc3339();
        self.db.update_download(record.clone()).await?;
        let _ = self.events.send(EngineEvent::Updated {
            download: record.clone(),
        });

        let computed = compute_file_checksum(&target_path, resolved_algo).await?;
        record.computed_checksum_algo = Some(resolved_algo);
        record.computed_checksum_hex = Some(computed.clone());
        record.checksum_status = match expected_norm {
            Some(exp) if exp.eq_ignore_ascii_case(&computed) => ChecksumStatus::Verified,
            Some(_) => ChecksumStatus::Mismatch,
            None => ChecksumStatus::Unverified,
        };
        record.updated_at = Utc::now().to_rfc3339();
        self.db.update_download(record.clone()).await?;
        let _ = self.events.send(EngineEvent::Updated {
            download: record.clone(),
        });

        Ok(record)
    }

    /// Gracefully stops all active transfers and awaits final SQLite checkpoints.
    pub async fn shutdown(&self) {
        let receivers: Vec<oneshot::Receiver<()>> = {
            let guard = self.active.lock().unwrap_or_else(|e| e.into_inner());
            let mut rxs = Vec::new();
            for handle in guard.values() {
                *handle
                    .stop_reason
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = Some(StopReason::Shutdown);
                handle.cancel.cancel();
                if let Some(rx) = handle
                    .done_rx
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .take()
                {
                    rxs.push(rx);
                }
            }
            rxs
        };

        for rx in receivers {
            let _ = rx.await;
        }
    }

    fn spawn_transfer(
        &self,
        record: DownloadRecord,
        explicit_filename: Option<String>,
        resume: bool,
    ) {
        let cancel = CancellationToken::new();
        let stop_reason = Arc::new(Mutex::new(None));
        let limiter = Arc::new(RateLimiter::new(record.speed_limit_bps));
        let (done_tx, done_rx) = oneshot::channel();

        let id = record.id.clone();
        self.active.lock().unwrap_or_else(|e| e.into_inner()).insert(
            id.clone(),
            ActiveHandle {
                cancel: cancel.clone(),
                stop_reason: Arc::clone(&stop_reason),
                limiter: Arc::clone(&limiter),
                done_rx: Mutex::new(Some(done_rx)),
            },
        );

        let ctx = TransferContext {
            db: self.db.clone(),
            client: self.client.clone(),
            events: self.events.clone(),
            global_limiter: Arc::clone(&self.global_limiter),
            download_limiter: limiter,
            cancel,
        };
        let active_map = Arc::clone(&self.active);

        tokio::spawn(async move {
            run_download_lifecycle(ctx, record, explicit_filename, resume, stop_reason).await;
            active_map
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&id);
            let _ = done_tx.send(());
        });
    }
}

async fn run_download_lifecycle(
    ctx: TransferContext,
    mut record: DownloadRecord,
    explicit_filename: Option<String>,
    resume: bool,
    stop_reason: Arc<Mutex<Option<StopReason>>>,
) {
    let outcome = execute_download(&ctx, &mut record, explicit_filename, resume).await;

    match outcome {
        Ok(TransferStop::Completed) => {}
        Ok(TransferStop::Cancelled) => {
            let reason = *stop_reason.lock().unwrap_or_else(|e| e.into_inner());
            match reason {
                Some(StopReason::Cancel { delete_part }) => {
                    if delete_part
                        && let Some(temp) = record.temp_path.take()
                        && tokio::fs::try_exists(&temp).await.unwrap_or(false)
                    {
                        let _ = tokio::fs::remove_file(&temp).await;
                    }
                    let _ = transition_status(
                        &ctx.db,
                        &ctx.events,
                        &mut record,
                        DownloadStatus::Cancelled,
                        None,
                    )
                    .await;
                }
                Some(StopReason::Pause | StopReason::Shutdown) | None => {
                    let _ = transition_status(
                        &ctx.db,
                        &ctx.events,
                        &mut record,
                        DownloadStatus::Paused,
                        None,
                    )
                    .await;
                }
            }
        }
        Ok(TransferStop::LinkExpired { status, url }) => {
            let msg = EngineError::LinkExpired { status, url }.to_string();
            let _ = transition_status(
                &ctx.db,
                &ctx.events,
                &mut record,
                DownloadStatus::NeedsRefresh,
                Some(msg),
            )
            .await;
        }
        Ok(TransferStop::Failed(err)) | Err(err) => {
            if let EngineError::LinkExpired { .. } = &err {
                let _ = transition_status(
                    &ctx.db,
                    &ctx.events,
                    &mut record,
                    DownloadStatus::NeedsRefresh,
                    Some(err.to_string()),
                )
                .await;
                return;
            }
            warn!(download_id = %record.id, error = %err, "download failed");
            if let Err(db_err) = transition_status(
                &ctx.db,
                &ctx.events,
                &mut record,
                DownloadStatus::Failed,
                Some(err.to_string()),
            )
            .await
            {
                error!(download_id = %record.id, error = %db_err, "failed to persist Failed status");
            }
        }
    }
}

async fn execute_download(
    ctx: &TransferContext,
    record: &mut DownloadRecord,
    explicit_filename: Option<String>,
    resume: bool,
) -> Result<TransferStop, EngineError> {
    transition_status(&ctx.db, &ctx.events, record, DownloadStatus::Probing, None).await?;

    if ctx.cancel.is_cancelled() {
        return Ok(TransferStop::Cancelled);
    }

    let probe_fut = probe_url(
        &ctx.client,
        &record.url,
        &record.headers,
        explicit_filename.as_deref(),
    );

    let probe = tokio::select! {
        biased;
        () = ctx.cancel.cancelled() => return Ok(TransferStop::Cancelled),
        res = probe_fut => res?,
    };

    let meta = probe.metadata;
    let part_exists = match record.temp_path.as_deref() {
        Some(p) => tokio::fs::try_exists(p).await.unwrap_or(false),
        None => false,
    };
    let can_resume_part =
        resume && part_exists && (record.downloaded_bytes > 0 || !record.segments.is_empty());

    if can_resume_part {
        validate_resume_identity(record, &meta)?;
    }

    record.final_url = Some(meta.final_url.clone());
    if !can_resume_part {
        record.filename = meta.filename;
    }
    record.total_bytes = meta.total_bytes;
    record.accepts_ranges = meta.accepts_ranges;
    record.etag = meta.etag;
    record.last_modified = meta.last_modified;

    if record.expected_checksum_hex.is_none()
        && let Some((algo, hex)) = meta.server_digest
    {
        record.expected_checksum_algo = Some(algo);
        record.expected_checksum_hex = Some(hex);
    }

    let dest_dir = PathBuf::from(&record.destination_dir);
    tokio::fs::create_dir_all(&dest_dir).await?;

    let (final_path, temp_path) = if can_resume_part {
        let final_p = record
            .final_path
            .as_deref()
            .map(PathBuf::from)
            .unwrap_or_else(|| dest_dir.join(&record.filename));
        let temp_p = record
            .temp_path
            .as_deref()
            .map(PathBuf::from)
            .unwrap_or_else(|| part_path_for(&final_p));
        (final_p, temp_p)
    } else {
        let final_p = resolve_destination_path(&dest_dir, &record.filename).await?;
        if let Some(resolved_name) = final_p.file_name().and_then(|n| n.to_str()) {
            record.filename = resolved_name.to_string();
        }
        let temp_p = part_path_for(&final_p);
        (final_p, temp_p)
    };

    record.temp_path = Some(temp_path.to_string_lossy().into_owned());
    record.final_path = Some(final_path.to_string_lossy().into_owned());

    transition_status(
        &ctx.db,
        &ctx.events,
        record,
        DownloadStatus::Downloading,
        None,
    )
    .await?;

    let use_multi = record.accepts_ranges
        && record.max_connections > 1
        && record
            .total_bytes
            .is_some_and(|total| total >= MIN_SPLIT_SIZE_BYTES);

    let stop = if use_multi {
        // Drop any open GET stream from HEAD fallback since Range workers open per-segment streams.
        drop(probe.open_get_response);
        let total = record.total_bytes.unwrap_or(0);
        run_multi_segment(ctx, &meta.final_url, &temp_path, total, can_resume_part, record).await
    } else {
        run_single_stream(
            ctx,
            &meta.final_url,
            &temp_path,
            probe.open_get_response,
            can_resume_part,
            record,
        )
        .await
    };

    if !matches!(stop, TransferStop::Completed) {
        return Ok(stop);
    }

    if let (Some(algo), Some(expected)) = (
        record.expected_checksum_algo,
        record.expected_checksum_hex.clone(),
    ) {
        record.checksum_status = ChecksumStatus::Verifying;
        transition_status(&ctx.db, &ctx.events, record, DownloadStatus::Verifying, None).await?;
        let computed = compute_file_checksum(&temp_path, algo).await?;
        record.computed_checksum_algo = Some(algo);
        record.computed_checksum_hex = Some(computed.clone());
        record.checksum_status = if computed.eq_ignore_ascii_case(&expected) {
            ChecksumStatus::Verified
        } else {
            ChecksumStatus::Mismatch
        };
    }

    // Atomic rename once all bytes (and optional checksum verification) are finished.
    tokio::fs::rename(&temp_path, &final_path).await?;
    record.temp_path = None;
    if record.total_bytes.is_none() {
        record.total_bytes = Some(record.downloaded_bytes);
    }

    info!(download_id = %record.id, bytes = record.downloaded_bytes, "download completed");
    transition_status(&ctx.db, &ctx.events, record, DownloadStatus::Completed, None).await?;
    Ok(TransferStop::Completed)
}

fn validate_resume_identity(
    record: &DownloadRecord,
    meta: &ProbeMetadata,
) -> Result<(), EngineError> {
    if let (Some(old), Some(new)) = (record.total_bytes, meta.total_bytes)
        && old != new
    {
        return Err(EngineError::RemoteFileChanged {
            reason: format!("Content-Length changed from {old} to {new}"),
        });
    }
    if let (Some(old), Some(new)) = (record.etag.as_deref(), meta.etag.as_deref())
        && old != new
    {
        return Err(EngineError::RemoteFileChanged {
            reason: format!("ETag changed from {old} to {new}"),
        });
    }
    if let (Some(old), Some(new)) = (
        record.last_modified.as_deref(),
        meta.last_modified.as_deref(),
    ) && old != new
    {
        return Err(EngineError::RemoteFileChanged {
            reason: format!("Last-Modified changed from {old} to {new}"),
        });
    }
    Ok(())
}

async fn transition_status(
    db: &DbHandle,
    events: &broadcast::Sender<EngineEvent>,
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
    } else if matches!(
        next,
        DownloadStatus::Failed
            | DownloadStatus::Paused
            | DownloadStatus::Cancelled
            | DownloadStatus::NeedsRefresh
    ) {
        record.speed_bps = 0;
        record.eta_seconds = None;
    }

    db.update_download(record.clone()).await?;

    if next == DownloadStatus::Completed {
        let _ = events.send(EngineEvent::Completed {
            download: record.clone(),
        });
    } else {
        let _ = events.send(EngineEvent::StatusChanged {
            id: record.id.clone(),
            status: next,
            error_message,
            download: record.clone(),
        });
    }
    Ok(())
}

fn validate_http_url(raw: &str) -> Result<Url, EngineError> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| EngineError::InvalidUrl(raw.to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(EngineError::InvalidUrl(format!(
            "unsupported scheme '{}'; only http and https are supported",
            parsed.scheme()
        )));
    }
    Ok(parsed)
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
