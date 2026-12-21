use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, broadcast, oneshot};
use tokio_util::sync::CancellationToken;
use tracing::{error, info, warn};
use url::Url;
use uuid::Uuid;

use crate::category::{classify_filename, normalize_extensions, resolve_category_dir};
use crate::checksum::{compute_file_checksum, normalize_expected_checksum};
use crate::db::{DEFAULT_QUEUE_ID, DbHandle};
use crate::error::EngineError;
use crate::media::{
    cleanup_media_partial_files, ensure_media_filename, probe_media_url, run_media_transfer,
};
use crate::model::{
    AddDownloadRequest, AppSettings, CategoryRecord, ChecksumAlgorithm, ChecksumStatus,
    CreateQueueRequest, DownloadFilter, DownloadKind, DownloadRecord, DownloadStatus,
    DuplicatePolicy, EngineConfig, EngineEvent, GlobalSpeedLimit, ImportLocalFileRequest,
    MediaFormatPreset, MediaProbeResult, MediaToolKind, MediaToolsStatus, ProbeMetadata,
    QueueRecord, RefreshLinkRequest, ToolConfig, TorrentInfo, TorrentProbeResult,
    UpdateCategoryRequest, UpdateQueueRequest,
};
use crate::probe::{build_header_map, probe_url, resolve_filename, sanitize_filename};
use crate::rate_limit::RateLimiter;
use crate::scheduler::{Clock, SystemClock, is_within_schedule, validate_schedule};
use crate::tools::{detect_media_tools, install_or_update_tool, resolve_managed_bin_dir};
use crate::torrent::{
    DEFAULT_MAGNET_PROBE_TIMEOUT, TorrentRuntime, classify_torrent_category,
    decode_torrent_bytes_b64, delete_torrent_files_safely, has_reached_seed_ratio,
    is_torrent_input, move_path_with_fallback, normalize_torrent_url, parse_magnet_display_name,
    parse_magnet_info_hash, parse_torrent_bytes_metadata, reserve_unique_single_file,
    reserve_unique_torrent_dir, resolve_torrent_final_path, sanitize_torrent_folder_name,
    snapshot_torrent_info,
};
use crate::transfer::{
    MIN_SPLIT_SIZE_BYTES, TransferContext, TransferStop, run_multi_segment, run_single_stream,
};

#[derive(Debug, Clone, Copy)]
enum StopReason {
    Pause,
    CompleteSeeding,
    Cancel { delete_part: bool },
    Shutdown,
}

struct ActiveHandle {
    queue_id: String,
    cancel: CancellationToken,
    stop_reason: Arc<Mutex<Option<StopReason>>>,
    limiter: Arc<RateLimiter>,
    done_rx: Mutex<Option<oneshot::Receiver<()>>>,
}

#[derive(Debug, Clone)]
struct PendingLaunch {
    explicit_filename: Option<String>,
    explicit_category: bool,
    auto_route: bool,
    resume: bool,
    duplicate_policy: DuplicatePolicy,
}

struct QueueRuntime {
    semaphore: Arc<Semaphore>,
    max_concurrent: u32,
    shrink_debt: Arc<AtomicUsize>,
    manual_paused: bool,
    manual_override_open: bool,
    last_window_open: Option<bool>,
    paused_by_schedule: HashSet<String>,
    completion_notified: bool,
}

impl QueueRuntime {
    fn new(max_concurrent: u32) -> Self {
        let cap = max_concurrent.clamp(1, 16);
        Self {
            semaphore: Arc::new(Semaphore::new(cap as usize)),
            max_concurrent: cap,
            shrink_debt: Arc::new(AtomicUsize::new(0)),
            manual_paused: false,
            manual_override_open: false,
            last_window_open: None,
            paused_by_schedule: HashSet::new(),
            completion_notified: true,
        }
    }

    fn resize(&mut self, new_max: u32) {
        let target = new_max.clamp(1, 16);
        if target > self.max_concurrent {
            let mut delta = (target - self.max_concurrent) as usize;
            let mut absorbed = 0usize;
            let _ = self.shrink_debt.try_update(Ordering::SeqCst, Ordering::SeqCst, |v| {
                if v == 0 {
                    absorbed = 0;
                    None
                } else {
                    absorbed = v.min(delta);
                    Some(v - absorbed)
                }
            });
            delta -= absorbed;
            if delta > 0 {
                self.semaphore.add_permits(delta);
            }
        } else if target < self.max_concurrent {
            let mut to_remove = (self.max_concurrent - target) as usize;
            while to_remove > 0 {
                match self.semaphore.try_acquire() {
                    Ok(permit) => {
                        permit.forget();
                        to_remove -= 1;
                    }
                    Err(_) => {
                        self.shrink_debt.fetch_add(to_remove, Ordering::SeqCst);
                        break;
                    }
                }
            }
        }
        self.max_concurrent = target;
    }
}

struct EngineInner {
    db: DbHandle,
    client: Client,
    events: broadcast::Sender<EngineEvent>,
    clock: Arc<dyn Clock>,
    managed_bin_dir: PathBuf,
    tool_config: ToolConfig,
    torrent: Arc<TorrentRuntime>,
    global_limiter: Arc<RateLimiter>,
    global_limit_state: Mutex<GlobalSpeedLimit>,
    settings: Mutex<AppSettings>,
    queues: Mutex<HashMap<String, QueueRuntime>>,
    pending_launches: Mutex<HashMap<String, PendingLaunch>>,
    active: Mutex<HashMap<String, ActiveHandle>>,
    shutdown_token: CancellationToken,
}

/// Core asynchronous HTTP/HTTPS download engine backed by SQLite persistence.
pub struct DownloadEngine {
    inner: Arc<EngineInner>,
}

impl DownloadEngine {
    /// Opens SQLite (running migrations), recovers any interrupted transfers, and initializes HTTP, queues, and settings.
    pub async fn open(config: EngineConfig) -> Result<Self, EngineError> {
        Self::open_with_clock_and_tools(config, Arc::new(SystemClock), ToolConfig::default()).await
    }

    /// Opens the engine with a custom [`Clock`] for deterministic schedule-window testing.
    pub async fn open_with_clock(
        config: EngineConfig,
        clock: Arc<dyn Clock>,
    ) -> Result<Self, EngineError> {
        Self::open_with_clock_and_tools(config, clock, ToolConfig::default()).await
    }

    /// Opens the engine with injectable [`ToolConfig`] paths and mirrors for offline media testing.
    pub async fn open_with_tools(
        config: EngineConfig,
        tools: ToolConfig,
    ) -> Result<Self, EngineError> {
        Self::open_with_clock_and_tools(config, Arc::new(SystemClock), tools).await
    }

    /// Opens the engine with both a custom [`Clock`] and injectable [`ToolConfig`].
    pub async fn open_with_clock_and_tools(
        config: EngineConfig,
        clock: Arc<dyn Clock>,
        tools: ToolConfig,
    ) -> Result<Self, EngineError> {
        tokio::fs::create_dir_all(&config.default_download_dir).await?;
        let db = DbHandle::open(config.db_path.clone()).await?;
        let recovered_ids = db.recover_interrupted().await?;
        if !recovered_ids.is_empty() {
            info!(
                recovered = recovered_ids.len(),
                "restored interrupted downloads to paused state"
            );
        }

        let mut settings = db.get_settings(config.default_download_dir.clone()).await?;
        if settings.loopback_auth_token.trim().is_empty() {
            settings.loopback_auth_token = generate_loopback_token();
            db.save_settings(settings.clone()).await?;
        }
        if !settings.default_download_dir.trim().is_empty() {
            let active_base = PathBuf::from(settings.default_download_dir.trim());
            let _ = tokio::fs::create_dir_all(&active_base).await;
            if settings.auto_categorize
                && let Ok(categories) = db.list_categories().await
            {
                ensure_category_dirs(&active_base, &categories).await;
            }
        }
        let persisted_limit = db.get_global_speed_limit().await?;
        let effective_bps = if persisted_limit.enabled && persisted_limit.limit_bps > 0 {
            Some(persisted_limit.limit_bps)
        } else {
            None
        };

        let existing_queues = db.list_queues().await?;
        let mut queue_map = HashMap::new();
        for q in existing_queues {
            queue_map.insert(q.id.clone(), QueueRuntime::new(q.max_concurrent));
        }
        queue_map
            .entry(DEFAULT_QUEUE_ID.to_string())
            .or_insert_with(|| QueueRuntime::new(3));

        let client = Client::builder()
            .user_agent("PhierDL/0.1")
            .redirect(reqwest::redirect::Policy::limited(10))
            .connect_timeout(Duration::from_secs(20))
            .build()?;

        let (events, _) = broadcast::channel(1024);
        let shutdown_token = CancellationToken::new();
        let auto_resume = settings.auto_resume_on_startup;
        let managed_bin_dir = resolve_managed_bin_dir(&config.db_path, &tools);
        let data_dir = config
            .db_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        let torrent = Arc::new(TorrentRuntime::new(
            data_dir,
            config.default_download_dir.clone(),
        ));

        let inner = Arc::new(EngineInner {
            db,
            client,
            events,
            clock,
            managed_bin_dir,
            tool_config: tools,
            torrent,
            global_limiter: Arc::new(RateLimiter::new(effective_bps)),
            global_limit_state: Mutex::new(persisted_limit),
            settings: Mutex::new(settings),
            queues: Mutex::new(queue_map),
            pending_launches: Mutex::new(HashMap::new()),
            active: Mutex::new(HashMap::new()),
            shutdown_token: shutdown_token.clone(),
        });

        let engine = Self {
            inner: Arc::clone(&inner),
        };

        // Background schedule evaluator (15s cadence, cleanly cancelled on shutdown).
        let weak_inner = Arc::downgrade(&inner);
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(15));
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                tokio::select! {
                    biased;
                    () = shutdown_token.cancelled() => break,
                    _ = ticker.tick() => {
                        let Some(strong) = weak_inner.upgrade() else { break };
                        let _ = evaluate_schedules_inner(&strong).await;
                    }
                }
            }
        });

        if auto_resume && !recovered_ids.is_empty() {
            for id in recovered_ids {
                let _ = engine.resume_download(&id).await;
            }
        }

        Ok(engine)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<EngineEvent> {
        self.inner.events.subscribe()
    }

    /// Detects installation status, source (`managed` / `system` / `missing`), path, and version for `yt-dlp` and `ffmpeg`.
    pub async fn get_media_tools_status(&self) -> MediaToolsStatus {
        detect_media_tools(&self.inner.managed_bin_dir, &self.inner.tool_config).await
    }

    /// Detects local media tools and concurrently checks upstream latest release versions.
    pub async fn check_media_tools_updates(&self) -> MediaToolsStatus {
        crate::tools::check_media_tools_updates(
            &self.inner.client,
            &self.inner.managed_bin_dir,
            &self.inner.tool_config,
        )
        .await
    }

    /// Downloads and atomically installs or updates `yt-dlp` or `ffmpeg` into PhierDL's managed `bin` directory.
    pub async fn install_media_tool(
        &self,
        tool: MediaToolKind,
    ) -> Result<MediaToolsStatus, EngineError> {
        install_or_update_tool(
            &self.inner.client,
            tool,
            &self.inner.managed_bin_dir,
            &self.inner.tool_config,
        )
        .await
    }

    /// Probes a video/audio page URL via `yt-dlp --dump-single-json --no-playlist`.
    pub async fn probe_media_url(
        &self,
        url: &str,
        headers: &std::collections::BTreeMap<String, String>,
    ) -> Result<MediaProbeResult, EngineError> {
        let _ = build_header_map(headers)?;
        probe_media_url(
            &self.inner.client,
            &self.inner.managed_bin_dir,
            &self.inner.tool_config,
            url,
            headers,
        )
        .await
    }

    /// Probes a `.torrent` file (base64), HTTP `.torrent` URL, or `magnet:` URI for metadata and file list.
    pub async fn probe_torrent(
        &self,
        url_or_magnet: Option<&str>,
        torrent_bytes_b64: Option<&str>,
        headers: Option<&BTreeMap<String, String>>,
    ) -> Result<TorrentProbeResult, EngineError> {
        let settings = self.get_settings();
        let limit = self.get_global_speed_limit();
        let effective_dl = (limit.enabled && limit.limit_bps > 0).then_some(limit.limit_bps);
        let header_map = match headers {
            Some(map) if !map.is_empty() => Some(build_header_map(map)?),
            _ => None,
        };
        self.inner
            .torrent
            .probe_torrent(
                &self.inner.client,
                &settings,
                effective_dl,
                url_or_magnet,
                torrent_bytes_b64,
                header_map.as_ref(),
            )
            .await
    }

    /// Updates which files are selected inside a torrent (applies live if active and persists to SQLite).
    pub async fn update_torrent_files(
        &self,
        id: &str,
        selected_indices: Vec<usize>,
    ) -> Result<DownloadRecord, EngineError> {
        if selected_indices.is_empty() {
            return Err(EngineError::InvalidSettings(
                "select at least one file in the torrent".to_string(),
            ));
        }
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        if record.kind != DownloadKind::Torrent {
            return Err(EngineError::InvalidSettings(
                "file selection is only supported for torrent downloads".to_string(),
            ));
        }

        let selected_set: HashSet<usize> = selected_indices.iter().copied().collect();
        if let Some(tinfo) = record.torrent_info.as_mut() {
            let mut total = 0u64;
            for file in &mut tinfo.files {
                file.selected = selected_set.contains(&file.index);
                if file.selected {
                    total = total.saturating_add(file.length);
                }
            }
            if !tinfo.files.is_empty() {
                record.total_bytes = Some(total);
            }
        }
        record.updated_at = Utc::now().to_rfc3339();
        self.inner.db.update_download(record.clone()).await?;

        let _ = self
            .inner
            .torrent
            .update_active_files(id, &selected_indices)
            .await?;

        let _ = self.inner.events.send(EngineEvent::Updated {
            download: record.clone(),
        });
        Ok(record)
    }

    /// Stops seeding an active seeding torrent and marks it `Completed`.
    pub async fn stop_seeding(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        if let Some(rx) = signal_active_stop(&self.inner, id, StopReason::CompleteSeeding) {
            let _ = rx.await;
            return self.get_download(id).await;
        }
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        if record.status == DownloadStatus::Seeding {
            record.speed_bps = 0;
            transition_status(
                &self.inner.db,
                &self.inner.events,
                &mut record,
                DownloadStatus::Completed,
                None,
            )
            .await?;
        }
        Ok(record)
    }

    pub async fn list_downloads(&self) -> Result<Vec<DownloadRecord>, EngineError> {
        let mut records = self.inner.db.list_downloads().await?;
        populate_file_missing_batch(&mut records).await;
        Ok(records)
    }

    pub async fn query_downloads(
        &self,
        filter: DownloadFilter,
    ) -> Result<Vec<DownloadRecord>, EngineError> {
        let mut records = self.inner.db.query_downloads(filter).await?;
        populate_file_missing_batch(&mut records).await;
        Ok(records)
    }

    pub async fn get_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        populate_file_missing(&mut record).await;
        Ok(record)
    }

    pub fn get_global_speed_limit(&self) -> GlobalSpeedLimit {
        *self
            .inner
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
        self.inner.db.set_global_speed_limit(state).await?;
        {
            let mut guard = self
                .inner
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
        self.inner.global_limiter.set_limit(effective);
        let upload_limit = self.get_settings().torrent_upload_limit_bps;
        self.inner.torrent.apply_rate_limits(effective, upload_limit);
        let _ = self
            .inner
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
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        record.speed_limit_bps = normalized;
        record.updated_at = Utc::now().to_rfc3339();
        self.inner.db.update_download(record.clone()).await?;

        if let Some(handle) = self
            .inner
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(id)
        {
            handle.limiter.set_limit(normalized);
        }

        let _ = self.inner.events.send(EngineEvent::Updated {
            download: record.clone(),
        });
        Ok(record)
    }

    /// Returns the current persisted application settings.
    pub fn get_settings(&self) -> AppSettings {
        self.inner
            .settings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Validates and persists application settings to SQLite.
    pub async fn update_settings(&self, mut next: AppSettings) -> Result<AppSettings, EngineError> {
        let dir_trimmed = next.default_download_dir.trim();
        if dir_trimmed.is_empty() {
            return Err(EngineError::InvalidSettings(
                "default download directory cannot be empty".to_string(),
            ));
        }
        if next.loopback_port < 1024 {
            return Err(EngineError::InvalidSettings(
                "loopback port must be between 1024 and 65535".to_string(),
            ));
        }
        next.default_download_dir = dir_trimmed.to_string();
        next.default_max_connections = next.default_max_connections.clamp(1, 16);
        next.max_retries = next.max_retries.min(20);
        next.accent_color = validate_accent_color(&next.accent_color)?;

        // Keep loopback_auth_token server-owned so stale drafts or weak values cannot overwrite it.
        // Token rotation happens exclusively via `regenerate_loopback_token`.
        let current_token = self.get_settings().loopback_auth_token;
        next.loopback_auth_token = if current_token.trim().is_empty() {
            generate_loopback_token()
        } else {
            current_token
        };

        tokio::fs::create_dir_all(&next.default_download_dir).await?;
        if next.auto_categorize
            && let Ok(categories) = self.inner.db.list_categories().await
        {
            ensure_category_dirs(Path::new(&next.default_download_dir), &categories).await;
        }
        self.inner.db.save_settings(next.clone()).await?;
        {
            let mut guard = self
                .inner
                .settings
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            *guard = next.clone();
        }
        let limit = self.get_global_speed_limit();
        let effective_dl = (limit.enabled && limit.limit_bps > 0).then_some(limit.limit_bps);
        self.inner
            .torrent
            .apply_rate_limits(effective_dl, next.torrent_upload_limit_bps);
        let _ = self.inner.events.send(EngineEvent::SettingsUpdated {
            settings: next.clone(),
        });
        Ok(next)
    }

    /// Generates a new cryptographically random loopback pairing token and persists it to SQLite.
    pub async fn regenerate_loopback_token(&self) -> Result<AppSettings, EngineError> {
        let mut next = self.get_settings();
        next.loopback_auth_token = generate_loopback_token();
        self.inner.db.save_settings(next.clone()).await?;
        {
            let mut guard = self
                .inner
                .settings
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            *guard = next.clone();
        }
        let limit = self.get_global_speed_limit();
        let effective_dl = (limit.enabled && limit.limit_bps > 0).then_some(limit.limit_bps);
        self.inner
            .torrent
            .apply_rate_limits(effective_dl, next.torrent_upload_limit_bps);
        let _ = self.inner.events.send(EngineEvent::SettingsUpdated {
            settings: next.clone(),
        });
        Ok(next)
    }

    pub async fn list_queues(&self) -> Result<Vec<QueueRecord>, EngineError> {
        let mut queues = self.inner.db.list_queues().await?;
        let guard = self.inner.queues.lock().unwrap_or_else(|e| e.into_inner());
        for q in &mut queues {
            q.is_paused = guard.get(&q.id).is_some_and(|rt| rt.manual_paused);
        }
        Ok(queues)
    }

    pub async fn create_queue(&self, req: CreateQueueRequest) -> Result<QueueRecord, EngineError> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(EngineError::InvalidQueue(
                "queue name cannot be empty".to_string(),
            ));
        }
        validate_schedule(
            req.schedule_enabled,
            req.schedule_start_time.as_deref(),
            req.schedule_stop_time.as_deref(),
            req.schedule_days_mask,
        )?;

        let queue = QueueRecord {
            id: Uuid::new_v4().to_string(),
            name: name.to_string(),
            max_concurrent: req.max_concurrent.unwrap_or(3).clamp(1, 16),
            schedule_enabled: req.schedule_enabled,
            schedule_start_time: req.schedule_start_time.map(|s| s.trim().to_string()),
            schedule_stop_time: req.schedule_stop_time.map(|s| s.trim().to_string()),
            schedule_days_mask: req.schedule_days_mask & 0b0111_1111,
            is_default: false,
            is_paused: false,
            created_at: Utc::now().to_rfc3339(),
        };

        self.inner.db.insert_queue(queue.clone()).await?;
        self.inner
            .queues
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(queue.id.clone(), QueueRuntime::new(queue.max_concurrent));

        let _ = self.inner.events.send(EngineEvent::QueueUpdated {
            queue: queue.clone(),
        });
        Ok(queue)
    }

    pub async fn update_queue(
        &self,
        id: &str,
        req: UpdateQueueRequest,
    ) -> Result<QueueRecord, EngineError> {
        let mut queue = self.inner.db.get_queue(id.to_string()).await?;
        if let Some(name) = req.name {
            let trimmed = name.trim();
            if trimmed.is_empty() {
                return Err(EngineError::InvalidQueue(
                    "queue name cannot be empty".to_string(),
                ));
            }
            queue.name = trimmed.to_string();
        }
        if let Some(max_c) = req.max_concurrent {
            queue.max_concurrent = max_c.clamp(1, 16);
        }
        if let Some(enabled) = req.schedule_enabled {
            queue.schedule_enabled = enabled;
            if !enabled {
                queue.schedule_start_time = None;
                queue.schedule_stop_time = None;
                queue.schedule_days_mask = 0;
            }
        }
        if let Some(start) = req.schedule_start_time {
            let trimmed = start.trim();
            queue.schedule_start_time = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            };
        }
        if let Some(stop) = req.schedule_stop_time {
            let trimmed = stop.trim();
            queue.schedule_stop_time = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            };
        }
        if let Some(mask) = req.schedule_days_mask {
            queue.schedule_days_mask = mask & 0b0111_1111;
        }

        validate_schedule(
            queue.schedule_enabled,
            queue.schedule_start_time.as_deref(),
            queue.schedule_stop_time.as_deref(),
            queue.schedule_days_mask,
        )?;

        self.inner.db.update_queue(queue.clone()).await?;
        let open_now = is_within_schedule(&queue, self.inner.clock.now_local());
        {
            let mut guard = self.inner.queues.lock().unwrap_or_else(|e| e.into_inner());
            let rt = guard
                .entry(queue.id.clone())
                .or_insert_with(|| QueueRuntime::new(queue.max_concurrent));
            rt.resize(queue.max_concurrent);
            rt.last_window_open = Some(open_now);
            queue.is_paused = rt.manual_paused;
        }

        let _ = self.inner.events.send(EngineEvent::QueueUpdated {
            queue: queue.clone(),
        });
        dispatch_queue(&self.inner, &queue.id).await;
        Ok(queue)
    }

    pub async fn delete_queue(&self, id: &str) -> Result<(), EngineError> {
        if id == DEFAULT_QUEUE_ID {
            return Err(EngineError::InvalidQueue(
                "the built-in Default queue cannot be deleted".to_string(),
            ));
        }
        // Pause all active transfers in this queue first so no in-flight task holds a stale FK queue_id.
        let previously_active: Vec<String> = {
            let guard = self.inner.active.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .iter()
                .filter(|(_, h)| h.queue_id == id)
                .map(|(dl_id, _)| dl_id.clone())
                .collect()
        };
        if !previously_active.is_empty() {
            pause_active_in_queue(&self.inner, id, false).await;
        }
        let migrated_ids: Vec<String> = self
            .inner
            .db
            .list_downloads_in_queue(id.to_string())
            .await?
            .into_iter()
            .map(|d| d.id)
            .collect();

        self.inner.db.delete_queue(id.to_string()).await?;
        self.inner
            .queues
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id);
        let _ = self
            .inner
            .events
            .send(EngineEvent::QueueDeleted { id: id.to_string() });

        let active_set: HashSet<&str> = previously_active.iter().map(String::as_str).collect();
        for dl_id in migrated_ids {
            if let Ok(mut rec) = self.inner.db.get_download(dl_id).await {
                if active_set.contains(rec.id.as_str()) && rec.status == DownloadStatus::Paused {
                    let _ = transition_status(
                        &self.inner.db,
                        &self.inner.events,
                        &mut rec,
                        DownloadStatus::Queued,
                        None,
                    )
                    .await;
                } else {
                    let _ = self.inner.events.send(EngineEvent::Updated { download: rec });
                }
            }
        }
        dispatch_queue(&self.inner, DEFAULT_QUEUE_ID).await;
        Ok(())
    }

    /// Moves a download into a different queue and triggers queue dispatch if queued.
    pub async fn move_download_to_queue(
        &self,
        id: &str,
        target_queue_id: &str,
    ) -> Result<DownloadRecord, EngineError> {
        let _ = self.inner.db.get_queue(target_queue_id.to_string()).await?;
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        if record.queue_id == target_queue_id {
            return Ok(record);
        }

        let was_active = self
            .inner
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains_key(id);
        if was_active {
            let _ = self.pause_download(id).await;
            record = self.inner.db.get_download(id.to_string()).await?;
        }

        let old_queue = record.queue_id.clone();
        record.queue_id = target_queue_id.to_string();
        record.queue_position = self
            .inner
            .db
            .next_queue_position(target_queue_id.to_string())
            .await?;
        record.updated_at = Utc::now().to_rfc3339();
        self.inner.db.update_download(record.clone()).await?;

        if was_active {
            transition_status(
                &self.inner.db,
                &self.inner.events,
                &mut record,
                DownloadStatus::Queued,
                None,
            )
            .await?;
        } else {
            let _ = self.inner.events.send(EngineEvent::Updated {
                download: record.clone(),
            });
        }

        dispatch_queue(&self.inner, &old_queue).await;
        dispatch_queue(&self.inner, target_queue_id).await;
        Ok(record)
    }

    /// Reorders items within a queue according to the supplied download ID order.
    pub async fn reorder_queue(
        &self,
        queue_id: &str,
        ordered_ids: Vec<String>,
    ) -> Result<(), EngineError> {
        self.inner
            .db
            .reorder_queue(queue_id.to_string(), ordered_ids)
            .await?;
        let items = self
            .inner
            .db
            .list_downloads_in_queue(queue_id.to_string())
            .await?;
        for dl in items {
            let _ = self.inner.events.send(EngineEvent::Updated { download: dl });
        }
        Ok(())
    }

    /// Manually starts a queue (overriding any closed schedule window until the next boundary).
    pub async fn start_queue(&self, queue_id: &str) -> Result<(), EngineError> {
        let mut queue = self.inner.db.get_queue(queue_id.to_string()).await?;
        let open_now = is_within_schedule(&queue, self.inner.clock.now_local());
        {
            let mut guard = self.inner.queues.lock().unwrap_or_else(|e| e.into_inner());
            let rt = guard
                .entry(queue.id.clone())
                .or_insert_with(|| QueueRuntime::new(queue.max_concurrent));
            rt.manual_paused = false;
            rt.manual_override_open = true;
            rt.last_window_open = Some(open_now);
            rt.paused_by_schedule.clear();
        }
        queue.is_paused = false;
        let _ = self.inner.events.send(EngineEvent::QueueUpdated { queue });

        let items = self
            .inner
            .db
            .list_downloads_in_queue(queue_id.to_string())
            .await?;
        for mut dl in items {
            if dl.status == DownloadStatus::Paused {
                let _ = transition_status(
                    &self.inner.db,
                    &self.inner.events,
                    &mut dl,
                    DownloadStatus::Queued,
                    None,
                )
                .await;
            }
        }
        dispatch_queue(&self.inner, queue_id).await;
        Ok(())
    }

    /// Manually pauses all active transfers in a queue and halts further dispatches until started.
    pub async fn pause_queue(&self, queue_id: &str) -> Result<(), EngineError> {
        let mut queue = self.inner.db.get_queue(queue_id.to_string()).await?;
        let open_now = is_within_schedule(&queue, self.inner.clock.now_local());
        {
            let mut guard = self.inner.queues.lock().unwrap_or_else(|e| e.into_inner());
            let rt = guard
                .entry(queue.id.clone())
                .or_insert_with(|| QueueRuntime::new(queue.max_concurrent));
            rt.manual_paused = true;
            rt.manual_override_open = false;
            rt.last_window_open = Some(open_now);
        }
        queue.is_paused = true;
        let _ = self.inner.events.send(EngineEvent::QueueUpdated { queue });
        pause_active_in_queue(&self.inner, queue_id, false).await;
        Ok(())
    }

    /// Evaluates all queue schedules against the current engine clock and applies start/pause transitions.
    pub async fn evaluate_schedules(&self) -> Result<(), EngineError> {
        evaluate_schedules_inner(&self.inner).await
    }

    pub async fn list_categories(&self) -> Result<Vec<CategoryRecord>, EngineError> {
        self.inner.db.list_categories().await
    }

    pub async fn update_category(
        &self,
        id: &str,
        req: UpdateCategoryRequest,
    ) -> Result<CategoryRecord, EngineError> {
        let extensions = normalize_extensions(&req.extensions);
        let updated = self
            .inner
            .db
            .update_category(id.to_string(), extensions, req.destination_dir)
            .await?;
        let all = self.inner.db.list_categories().await?;
        let _ = self
            .inner
            .events
            .send(EngineEvent::CategoriesUpdated { categories: all });
        Ok(updated)
    }

    /// Validates, categorizes, enforces duplicate policy, persists, and enqueues a new HTTP/HTTPS, media, or torrent download.
    pub async fn add_download(
        &self,
        req: AddDownloadRequest,
    ) -> Result<DownloadRecord, EngineError> {
        let is_torrent = req.kind == DownloadKind::Torrent
            || req
                .torrent_bytes_b64
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty())
            || is_torrent_input(&req.url)
            || req
                .filename
                .as_deref()
                .is_some_and(|f| f.trim().to_ascii_lowercase().ends_with(".torrent"));

        let mut cached_torrent_bytes: Option<Vec<u8>> = None;
        let mut initial_torrent_info: Option<TorrentInfo> = None;
        let mut initial_total_bytes: Option<u64> = None;

        let normalized_url = if is_torrent {
            if let Some(encoded) = req
                .torrent_bytes_b64
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let raw_bytes = decode_torrent_bytes_b64(encoded)?;
                let parsed_meta = parse_torrent_bytes_metadata(&raw_bytes)?;
                let selected_set: Option<HashSet<usize>> = req
                    .torrent_selected_files
                    .as_ref()
                    .filter(|v| !v.is_empty())
                    .map(|v| v.iter().copied().collect());
                let mut files = parsed_meta.files;
                let mut total = 0u64;
                for f in &mut files {
                    if let Some(ref set) = selected_set {
                        f.selected = set.contains(&f.index);
                    }
                    if f.selected {
                        total = total.saturating_add(f.length);
                    }
                }
                initial_total_bytes = Some(total);
                initial_torrent_info = Some(TorrentInfo {
                    info_hash: parsed_meta.info_hash.clone(),
                    is_private: parsed_meta.is_private,
                    files,
                    ..TorrentInfo::default()
                });
                cached_torrent_bytes = Some(raw_bytes);
                if req.url.trim().is_empty() {
                    format!("magnet:?xt=urn:btih:{}", parsed_meta.info_hash)
                } else {
                    normalize_torrent_url(&req.url).unwrap_or_else(|_| {
                        format!("magnet:?xt=urn:btih:{}", parsed_meta.info_hash)
                    })
                }
            } else {
                let norm = normalize_torrent_url(&req.url)?;
                if norm.starts_with("http://") || norm.starts_with("https://") {
                    let hdrs = if req.headers.is_empty() {
                        None
                    } else {
                        build_header_map(&req.headers).ok()
                    };
                    let mut req_builder = self.inner.client.get(&norm);
                    if let Some(ref map) = hdrs {
                        req_builder = req_builder.headers(map.clone());
                    }
                    if let Ok(Ok(resp)) = tokio::time::timeout(
                        DEFAULT_MAGNET_PROBE_TIMEOUT,
                        req_builder.send(),
                    )
                    .await
                        && resp.status().is_success()
                        && let Ok(body) = resp.bytes().await
                        && let Ok(parsed_meta) = parse_torrent_bytes_metadata(&body)
                    {
                        let selected_set: Option<HashSet<usize>> = req
                            .torrent_selected_files
                            .as_ref()
                            .filter(|v| !v.is_empty())
                            .map(|v| v.iter().copied().collect());
                        let mut files = parsed_meta.files;
                        let mut total = 0u64;
                        for f in &mut files {
                            if let Some(ref set) = selected_set {
                                f.selected = set.contains(&f.index);
                            }
                            if f.selected {
                                total = total.saturating_add(f.length);
                            }
                        }
                        initial_total_bytes = Some(total);
                        initial_torrent_info = Some(TorrentInfo {
                            info_hash: parsed_meta.info_hash,
                            is_private: parsed_meta.is_private,
                            files,
                            ..TorrentInfo::default()
                        });
                        cached_torrent_bytes = Some(body.to_vec());
                    }
                }
                if initial_torrent_info.is_none() {
                    let info_hash = parse_magnet_info_hash(&norm).unwrap_or_default();
                    initial_torrent_info = Some(TorrentInfo {
                        info_hash,
                        ..TorrentInfo::default()
                    });
                }
                norm
            }
        } else {
            let parsed = validate_http_url(&req.url)?;
            let _ = build_header_map(&req.headers)?;
            parsed.to_string()
        };

        let expected_checksum = match req.expected_checksum.as_deref().map(str::trim) {
            Some(raw) if !raw.is_empty() => {
                Some(normalize_expected_checksum(raw, req.expected_checksum_algo)?)
            }
            _ => None,
        };

        let queue_id = req
            .queue_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_QUEUE_ID)
            .to_string();
        let _ = self.inner.db.get_queue(queue_id.clone()).await?;

        let settings = self.get_settings();
        let categories = self.inner.db.list_categories().await?;

        let effective_kind = if is_torrent {
            DownloadKind::Torrent
        } else {
            req.kind
        };
        let is_media = effective_kind == DownloadKind::Media;
        let media_preset = if is_media {
            Some(req.media_format.unwrap_or(MediaFormatPreset::BestMp4))
        } else {
            None
        };
        let media_format_label = if is_media {
            req.media_format_label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .or_else(|| media_preset.map(|p| p.label().to_string()))
        } else {
            None
        };

        let explicit_filename = req
            .filename
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|name| match media_preset {
                Some(preset) => ensure_media_filename(name, preset),
                None => sanitize_filename(name),
            });

        let initial_filename = if is_torrent {
            if let Some(name) = explicit_filename.as_deref() {
                name.to_string()
            } else if let Some(ref raw_bytes) = cached_torrent_bytes
                && let Ok(meta) = parse_torrent_bytes_metadata(raw_bytes)
            {
                sanitize_filename(&meta.name)
            } else if let Some(dn) = parse_magnet_display_name(&normalized_url) {
                sanitize_filename(&dn)
            } else if let Some(hash) = parse_magnet_info_hash(&normalized_url) {
                format!("torrent-{hash}")
            } else {
                resolve_filename(None, None, &normalized_url)
            }
        } else {
            match (explicit_filename.as_deref(), media_preset) {
                (Some(name), _) => name.to_string(),
                (None, Some(preset)) => ensure_media_filename(
                    &resolve_filename(None, None, &normalized_url),
                    preset,
                ),
                (None, None) => resolve_filename(None, None, &normalized_url),
            }
        };

        let torrent_files = initial_torrent_info
            .as_ref()
            .map(|t| t.files.as_slice())
            .unwrap_or(&[]);

        let matched_category = req
            .category_id
            .as_deref()
            .and_then(|cid| categories.iter().find(|c| c.id == cid))
            .or_else(|| {
                if let Some(preset) = media_preset {
                    let target_id = if preset.is_audio_only() {
                        "audio"
                    } else {
                        "video"
                    };
                    categories.iter().find(|c| c.id == target_id)
                } else {
                    None
                }
            })
            .or_else(|| {
                if is_torrent {
                    classify_torrent_category(torrent_files, Some(&initial_filename), &categories)
                } else {
                    classify_filename(&initial_filename, &categories)
                }
            });
        let category_id = matched_category.map(|c| c.id.clone());

        let explicit_dir = req
            .destination_dir
            .clone()
            .filter(|p| !p.as_os_str().is_empty());

        let (dest_dir, auto_route) = match explicit_dir {
            Some(dir) => (dir, false),
            None => {
                let base_dir = PathBuf::from(&settings.default_download_dir);
                if settings.auto_categorize && !is_torrent {
                    if let Some(cat) = matched_category {
                        (resolve_category_dir(&base_dir, cat), true)
                    } else {
                        (base_dir, true)
                    }
                } else if settings.auto_categorize && is_torrent {
                    let needs_deferred_route = torrent_files.is_empty();
                    if let Some(cat) = matched_category {
                        (resolve_category_dir(&base_dir, cat), needs_deferred_route)
                    } else {
                        (base_dir, needs_deferred_route)
                    }
                } else {
                    (base_dir, false)
                }
            }
        };

        if dest_dir.as_os_str().is_empty() {
            return Err(EngineError::InvalidDestination(
                "destination directory cannot be empty".to_string(),
            ));
        }

        let effective_policy = req.duplicate_policy.unwrap_or(settings.duplicate_policy);
        if !is_torrent && effective_policy == DuplicatePolicy::Prompt {
            let candidate = dest_dir.join(&initial_filename);
            if path_is_occupied(&candidate).await? {
                return Err(EngineError::DuplicateFile {
                    filename: initial_filename,
                    path: candidate.to_string_lossy().into_owned(),
                });
            }
        }

        if !auto_route || is_torrent {
            tokio::fs::create_dir_all(&dest_dir).await?;
        }

        let initial_final_path: Option<String> = if is_torrent {
            if torrent_files.len() == 1
                && let Some(first) = torrent_files.first()
            {
                Some(dest_dir.join(&first.path).to_string_lossy().into_owned())
            } else {
                // Multi-file torrents and unprobed magnets always get a dedicated sanitized subfolder
                // so files never spill loosely into the root or category directory.
                let subfolder =
                    reserve_unique_torrent_dir(&dest_dir, &initial_filename, effective_policy)
                        .await?;
                tokio::fs::create_dir_all(&subfolder).await?;
                Some(subfolder.to_string_lossy().into_owned())
            }
        } else {
            None
        };

        let max_connections = req
            .max_connections
            .unwrap_or(settings.default_max_connections)
            .clamp(1, 16);
        let speed_limit_bps = req.speed_limit_bps.filter(|&v| v > 0);
        let queue_position = self.inner.db.next_queue_position(queue_id.clone()).await?;
        let explicit_category = req.category_id.is_some();

        let now = Utc::now().to_rfc3339();
        let record = DownloadRecord {
            id: Uuid::new_v4().to_string(),
            url: normalized_url,
            final_url: None,
            filename: initial_filename,
            destination_dir: dest_dir.to_string_lossy().into_owned(),
            temp_path: None,
            final_path: initial_final_path,
            total_bytes: initial_total_bytes,
            downloaded_bytes: 0,
            speed_bps: 0,
            eta_seconds: None,
            status: DownloadStatus::Queued,
            error_message: None,
            etag: None,
            last_modified: None,
            accepts_ranges: false,
            queue_id: queue_id.clone(),
            queue_position,
            category_id,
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
            file_missing: false,
            kind: effective_kind,
            media_format: media_preset,
            media_format_label,
            media_playlist: is_media && req.media_playlist,
            torrent_info: initial_torrent_info,
            created_at: now.clone(),
            updated_at: now,
            completed_at: None,
        };

        self.inner.db.insert_download(record.clone()).await?;
        if let Some(bytes) = cached_torrent_bytes {
            self.inner
                .db
                .save_torrent_source(record.id.clone(), bytes)
                .await?;
        }
        self.inner
            .pending_launches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(
                record.id.clone(),
                PendingLaunch {
                    explicit_filename,
                    explicit_category,
                    auto_route,
                    resume: false,
                    duplicate_policy: effective_policy,
                },
            );

        let _ = self.inner.events.send(EngineEvent::Added {
            download: record.clone(),
        });

        dispatch_queue(&self.inner, &queue_id).await;
        Ok(record)
    }

    /// Imports an already-downloaded local file (such as a browser `blob:` or `data:` attachment)
    /// into PhierDL's categorized destination directory, honoring duplicate policy and checksums,
    /// persisting it as a completed download, and broadcasting completion events.
    pub async fn import_local_file(
        &self,
        req: ImportLocalFileRequest,
    ) -> Result<DownloadRecord, EngineError> {
        let meta = tokio::fs::metadata(&req.source_path).await.map_err(|_| {
            EngineError::InvalidDestination("staged file is missing or unreadable".to_string())
        })?;
        if !meta.is_file() {
            return Err(EngineError::InvalidDestination(
                "staged source path must be a regular file".to_string(),
            ));
        }
        let file_size = meta.len();

        let display_url = req.url.trim();
        if display_url.is_empty() {
            return Err(EngineError::InvalidUrl(
                "source URL cannot be empty".to_string(),
            ));
        }

        let expected_checksum = match req.expected_checksum.as_deref().map(str::trim) {
            Some(raw) if !raw.is_empty() => {
                Some(normalize_expected_checksum(raw, req.expected_checksum_algo)?)
            }
            _ => None,
        };

        let queue_id = req
            .queue_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_QUEUE_ID)
            .to_string();
        let _ = self.inner.db.get_queue(queue_id.clone()).await?;

        let settings = self.get_settings();
        let categories = self.inner.db.list_categories().await?;

        let raw_name = req.filename.trim();
        let clean_name = if raw_name.is_empty() {
            "download.bin".to_string()
        } else {
            let sanitized = sanitize_filename(raw_name);
            if sanitized.is_empty() {
                "download.bin".to_string()
            } else {
                sanitized
            }
        };

        let matched_category = req
            .category_id
            .as_deref()
            .and_then(|cid| categories.iter().find(|c| c.id == cid))
            .or_else(|| classify_filename(&clean_name, &categories));
        let category_id = matched_category.map(|c| c.id.clone());

        let dest_dir = match req
            .destination_dir
            .clone()
            .filter(|p| !p.as_os_str().is_empty())
        {
            Some(dir) => dir,
            None => {
                let base_dir = PathBuf::from(&settings.default_download_dir);
                if settings.auto_categorize {
                    if let Some(cat) = matched_category {
                        resolve_category_dir(&base_dir, cat)
                    } else {
                        base_dir
                    }
                } else {
                    base_dir
                }
            }
        };

        if dest_dir.as_os_str().is_empty() {
            return Err(EngineError::InvalidDestination(
                "destination directory cannot be empty".to_string(),
            ));
        }
        tokio::fs::create_dir_all(&dest_dir).await?;

        let effective_policy = req.duplicate_policy.unwrap_or(settings.duplicate_policy);
        let initial_candidate = dest_dir.join(&clean_name);
        let final_path = match effective_policy {
            DuplicatePolicy::Prompt => {
                if path_is_occupied(&initial_candidate).await? {
                    return Err(EngineError::DuplicateFile {
                        filename: clean_name,
                        path: initial_candidate.to_string_lossy().into_owned(),
                    });
                }
                initial_candidate
            }
            DuplicatePolicy::Overwrite => {
                if tokio::fs::try_exists(&initial_candidate)
                    .await
                    .unwrap_or(false)
                {
                    tokio::fs::remove_file(&initial_candidate).await?;
                }
                initial_candidate
            }
            DuplicatePolicy::AutoRename => {
                if !path_is_occupied(&initial_candidate).await? {
                    initial_candidate
                } else {
                    let path_obj = Path::new(&clean_name);
                    let stem = path_obj
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("download");
                    let ext = path_obj.extension().and_then(|e| e.to_str());
                    let mut chosen: Option<PathBuf> = None;
                    for idx in 1..10_000_u32 {
                        let next_name = match ext {
                            Some(e) if !e.is_empty() => format!("{stem} ({idx}).{e}"),
                            _ => format!("{stem} ({idx})"),
                        };
                        let cand = dest_dir.join(next_name);
                        if !path_is_occupied(&cand).await? {
                            chosen = Some(cand);
                            break;
                        }
                    }
                    chosen.ok_or_else(|| {
                        EngineError::InvalidDestination(
                            "too many duplicate files in destination directory".to_string(),
                        )
                    })?
                }
            }
        };

        // Move staged temp file into place, falling back to copy + remove across drives.
        if tokio::fs::rename(&req.source_path, &final_path)
            .await
            .is_err()
        {
            tokio::fs::copy(&req.source_path, &final_path).await?;
            let _ = tokio::fs::remove_file(&req.source_path).await;
        }

        let final_filename = final_path
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&clean_name)
            .to_string();

        let (computed_algo, computed_hex, checksum_status) = match expected_checksum {
            Some((algo, ref expected_hex)) => {
                let computed = compute_file_checksum(&final_path, algo).await?;
                let status = if computed.eq_ignore_ascii_case(expected_hex) {
                    ChecksumStatus::Verified
                } else {
                    ChecksumStatus::Mismatch
                };
                (Some(algo), Some(computed), status)
            }
            None => (None, None, ChecksumStatus::Unverified),
        };

        let queue_position = self.inner.db.next_queue_position(queue_id.clone()).await?;
        let now = Utc::now().to_rfc3339();
        let record = DownloadRecord {
            id: Uuid::new_v4().to_string(),
            url: display_url.to_string(),
            final_url: None,
            filename: final_filename,
            destination_dir: dest_dir.to_string_lossy().into_owned(),
            temp_path: None,
            final_path: Some(final_path.to_string_lossy().into_owned()),
            total_bytes: Some(file_size),
            downloaded_bytes: file_size,
            speed_bps: 0,
            eta_seconds: Some(0),
            status: DownloadStatus::Completed,
            error_message: None,
            etag: None,
            last_modified: None,
            accepts_ranges: false,
            queue_id,
            queue_position,
            category_id,
            max_connections: 1,
            speed_limit_bps: None,
            headers: std::collections::BTreeMap::new(),
            expected_checksum_algo: expected_checksum.as_ref().map(|(a, _)| *a),
            expected_checksum_hex: expected_checksum.map(|(_, h)| h),
            computed_checksum_algo: computed_algo,
            computed_checksum_hex: computed_hex,
            checksum_status,
            retry_count: 0,
            segments: Vec::new(),
            file_missing: false,
            kind: DownloadKind::Http,
            media_format: None,
            media_format_label: None,
            media_playlist: false,
            torrent_info: None,
            created_at: now.clone(),
            updated_at: now.clone(),
            completed_at: Some(now),
        };

        self.inner.db.insert_download(record.clone()).await?;
        let _ = self.inner.events.send(EngineEvent::Added {
            download: record.clone(),
        });
        let _ = self.inner.events.send(EngineEvent::Completed {
            download: record.clone(),
        });
        Ok(record)
    }

    /// Cleanly pauses an active or queued download and flushes segment checkpoints to SQLite.
    pub async fn pause_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        if let Some(rx) = signal_active_stop(&self.inner, id, StopReason::Pause) {
            let _ = rx.await;
            return self.get_download(id).await;
        }

        let mut record = self.inner.db.get_download(id.to_string()).await?;
        if record.status == DownloadStatus::Paused {
            return Ok(record);
        }
        transition_status(
            &self.inner.db,
            &self.inner.events,
            &mut record,
            DownloadStatus::Paused,
            None,
        )
        .await?;
        Ok(record)
    }

    /// Resumes a paused or failed download by re-queuing it in its queue.
    pub async fn resume_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        if !matches!(record.status, DownloadStatus::Paused | DownloadStatus::Failed) {
            return Err(EngineError::InvalidTransition {
                from: record.status,
                to: DownloadStatus::Queued,
            });
        }
        transition_status(
            &self.inner.db,
            &self.inner.events,
            &mut record,
            DownloadStatus::Queued,
            None,
        )
        .await?;

        let settings = self.get_settings();
        self.inner
            .pending_launches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(
                record.id.clone(),
                PendingLaunch {
                    explicit_filename: Some(record.filename.clone()),
                    explicit_category: true,
                    auto_route: false,
                    resume: true,
                    duplicate_policy: settings.duplicate_policy,
                },
            );

        clear_queue_manual_pause(&self.inner, &record.queue_id).await;
        dispatch_queue(&self.inner, &record.queue_id).await;
        Ok(record)
    }

    /// Cancels a download, stopping workers and optionally deleting its `.phierdl.part` file.
    pub async fn cancel_download(
        &self,
        id: &str,
        delete_part: bool,
    ) -> Result<DownloadRecord, EngineError> {
        if let Some(rx) = signal_active_stop(&self.inner, id, StopReason::Cancel { delete_part }) {
            let _ = rx.await;
            return self.get_download(id).await;
        }

        let mut record = self.inner.db.get_download(id.to_string()).await?;
        if delete_part {
            if record.kind == DownloadKind::Media {
                cleanup_media_partial_files(&record).await;
                record.temp_path = None;
            } else if let Some(temp) = record.temp_path.take()
                && tokio::fs::try_exists(&temp).await.unwrap_or(false)
            {
                let _ = tokio::fs::remove_file(&temp).await;
            }
        }
        transition_status(
            &self.inner.db,
            &self.inner.events,
            &mut record,
            DownloadStatus::Cancelled,
            None,
        )
        .await?;
        Ok(record)
    }

    /// Removes a download from SQLite history, stopping it if active and optionally deleting the completed file on disk.
    pub async fn remove_download(&self, id: &str, delete_file: bool) -> Result<(), EngineError> {
        if let Some(rx) =
            signal_active_stop(&self.inner, id, StopReason::Cancel { delete_part: true })
        {
            let _ = rx.await;
        }
        self.inner
            .pending_launches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id);

        let record = self.inner.db.get_download(id.to_string()).await?;
        if record.kind == DownloadKind::Media {
            cleanup_media_partial_files(&record).await;
        } else if let Some(temp) = record.temp_path.as_deref()
            && tokio::fs::try_exists(temp).await.unwrap_or(false)
        {
            let _ = tokio::fs::remove_file(temp).await;
        }
        if delete_file {
            if record.kind == DownloadKind::Torrent {
                let settings = self.get_settings();
                let categories = self.inner.db.list_categories().await.unwrap_or_default();
                if let Err(err) = delete_torrent_files_safely(
                    &record,
                    Path::new(&settings.default_download_dir),
                    &categories,
                )
                .await
                {
                    warn!(
                        download_id = %record.id,
                        error = %err,
                        "failed to remove one or more torrent files from disk"
                    );
                }
            } else if let Some(final_path) = record.final_path.as_deref()
                && tokio::fs::try_exists(final_path).await.unwrap_or(false)
            {
                let _ = tokio::fs::remove_file(final_path).await;
            }
        }

        self.inner.db.delete_download(id.to_string()).await?;
        let _ = self
            .inner
            .events
            .send(EngineEvent::Removed { id: id.to_string() });
        dispatch_queue(&self.inner, &record.queue_id).await;
        Ok(())
    }

    /// Retries a failed download (resuming if a valid `.phierdl.part` exists, otherwise starting fresh
    /// when no bytes were previously saved). Refuses to silently wipe multi-byte progress if the
    /// `.phierdl.part` file is missing on disk so the user can explicitly choose Restart.
    pub async fn retry_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let record = self.inner.db.get_download(id.to_string()).await?;
        if record.status != DownloadStatus::Failed {
            return Err(EngineError::InvalidTransition {
                from: record.status,
                to: DownloadStatus::Queued,
            });
        }
        if record.kind == DownloadKind::Torrent {
            return self.resume_download(id).await;
        }
        let part_exists = match record.temp_path.as_deref() {
            Some(p) => tokio::fs::try_exists(p).await.unwrap_or(false),
            None => false,
        };
        if record.downloaded_bytes > 0 {
            if part_exists {
                self.resume_download(id).await
            } else {
                let missing_path = record.temp_path.as_deref().unwrap_or(&record.filename);
                Err(EngineError::FileMissing(format!(
                    "partial file missing on disk ({missing_path}); use Restart to re-download from 0%"
                )))
            }
        } else {
            self.restart_download(id).await
        }
    }

    /// Restarts any download from byte 0, clearing previous partial files and segments.
    pub async fn restart_download(&self, id: &str) -> Result<DownloadRecord, EngineError> {
        let _ = self.pause_download(id).await;
        let mut record = self.inner.db.get_download(id.to_string()).await?;

        if record.kind == DownloadKind::Media {
            cleanup_media_partial_files(&record).await;
            record.temp_path = None;
        } else if let Some(temp) = record.temp_path.take()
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
        record.file_missing = false;
        record.segments.clear();
        self.inner
            .db
            .replace_segments(record.id.clone(), Vec::new())
            .await?;

        transition_status(
            &self.inner.db,
            &self.inner.events,
            &mut record,
            DownloadStatus::Queued,
            None,
        )
        .await?;

        let settings = self.get_settings();
        let restart_policy = match settings.duplicate_policy {
            DuplicatePolicy::Prompt => DuplicatePolicy::Overwrite,
            other => other,
        };
        self.inner
            .pending_launches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(
                record.id.clone(),
                PendingLaunch {
                    explicit_filename: Some(record.filename.clone()),
                    explicit_category: true,
                    auto_route: false,
                    resume: false,
                    duplicate_policy: restart_policy,
                },
            );

        clear_queue_manual_pause(&self.inner, &record.queue_id).await;
        dispatch_queue(&self.inner, &record.queue_id).await;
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

        let mut record = self.inner.db.get_download(id.to_string()).await?;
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
        self.inner.db.update_download(record.clone()).await?;

        transition_status(
            &self.inner.db,
            &self.inner.events,
            &mut record,
            DownloadStatus::Queued,
            None,
        )
        .await?;

        let settings = self.get_settings();
        self.inner
            .pending_launches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(
                record.id.clone(),
                PendingLaunch {
                    explicit_filename: Some(record.filename.clone()),
                    explicit_category: true,
                    auto_route: false,
                    resume: true,
                    duplicate_policy: settings.duplicate_policy,
                },
            );

        clear_queue_manual_pause(&self.inner, &record.queue_id).await;
        dispatch_queue(&self.inner, &record.queue_id).await;
        Ok(record)
    }

    pub async fn pause_all(&self) -> Result<(), EngineError> {
        // Pause all Queued items first so finishing active transfers cannot immediately promote them.
        let downloads = self.inner.db.list_downloads().await?;
        for mut dl in downloads {
            if dl.status == DownloadStatus::Queued {
                let _ = transition_status(
                    &self.inner.db,
                    &self.inner.events,
                    &mut dl,
                    DownloadStatus::Paused,
                    None,
                )
                .await;
            }
        }

        let ids: Vec<String> = self
            .inner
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
        let queues = self.inner.db.list_queues().await?;
        for queue in &queues {
            clear_queue_manual_pause(&self.inner, &queue.id).await;
        }
        let downloads = self.inner.db.list_downloads().await?;
        for dl in downloads {
            if dl.status == DownloadStatus::Paused {
                let _ = self.resume_download(&dl.id).await;
            }
        }
        for queue in &queues {
            dispatch_queue(&self.inner, &queue.id).await;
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
        let mut record = self.inner.db.get_download(id.to_string()).await?;
        let target_path = record
            .final_path
            .as_deref()
            .map(PathBuf::from)
            .ok_or_else(|| {
                EngineError::FileMissing("download has no completed file path".to_string())
            })?;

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
        self.inner.db.update_download(record.clone()).await?;
        let _ = self.inner.events.send(EngineEvent::Updated {
            download: record.clone(),
        });

        let computed = match compute_file_checksum(&target_path, resolved_algo).await {
            Ok(hex) => hex,
            Err(err) => {
                record.checksum_status = ChecksumStatus::Unverified;
                record.updated_at = Utc::now().to_rfc3339();
                let _ = self.inner.db.update_download(record.clone()).await;
                let _ = self.inner.events.send(EngineEvent::Updated {
                    download: record,
                });
                return Err(err);
            }
        };
        record.computed_checksum_algo = Some(resolved_algo);
        record.computed_checksum_hex = Some(computed.clone());
        record.checksum_status = match expected_norm {
            Some(exp) if exp.eq_ignore_ascii_case(&computed) => ChecksumStatus::Verified,
            Some(_) => ChecksumStatus::Mismatch,
            None => ChecksumStatus::Unverified,
        };
        record.updated_at = Utc::now().to_rfc3339();
        self.inner.db.update_download(record.clone()).await?;
        let _ = self.inner.events.send(EngineEvent::Updated {
            download: record.clone(),
        });

        Ok(record)
    }

    /// Gracefully stops background scheduler + all active transfers and awaits final SQLite checkpoints.
    pub async fn shutdown(&self) {
        self.inner.shutdown_token.cancel();
        let receivers: Vec<oneshot::Receiver<()>> = {
            let guard = self.inner.active.lock().unwrap_or_else(|e| e.into_inner());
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
        self.inner.torrent.shutdown().await;
    }
}

fn signal_active_stop(
    inner: &EngineInner,
    id: &str,
    reason: StopReason,
) -> Option<oneshot::Receiver<()>> {
    let guard = inner.active.lock().unwrap_or_else(|e| e.into_inner());
    let handle = guard.get(id)?;
    *handle
        .stop_reason
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(reason);
    handle.cancel.cancel();
    handle
        .done_rx
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
}

async fn pause_active_in_queue(inner: &Arc<EngineInner>, queue_id: &str, record_for_schedule: bool) {
    let active_ids: Vec<String> = {
        let guard = inner.active.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .iter()
            .filter(|(_, h)| h.queue_id == queue_id)
            .map(|(id, _)| id.clone())
            .collect()
    };

    let mut receivers = Vec::new();
    for id in &active_ids {
        if let Some(rx) = signal_active_stop(inner, id, StopReason::Pause) {
            receivers.push(rx);
        }
    }
    for rx in receivers {
        let _ = rx.await;
    }

    if record_for_schedule && !active_ids.is_empty() {
        let mut guard = inner.queues.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(rt) = guard.get_mut(queue_id) {
            for id in active_ids {
                rt.paused_by_schedule.insert(id);
            }
        }
    }
}

async fn evaluate_schedules_inner(inner: &Arc<EngineInner>) -> Result<(), EngineError> {
    let queues = inner.db.list_queues().await?;
    let now = inner.clock.now_local();

    for queue in queues {
        if !queue.schedule_enabled {
            continue;
        }
        let open_now = is_within_schedule(&queue, now);
        let (transition, to_resume) = {
            let mut guard = inner.queues.lock().unwrap_or_else(|e| e.into_inner());
            let rt = guard
                .entry(queue.id.clone())
                .or_insert_with(|| QueueRuntime::new(queue.max_concurrent));
            let prev = rt.last_window_open;
            rt.last_window_open = Some(open_now);

            match (prev, open_now) {
                (Some(false), true) => {
                    rt.manual_paused = false;
                    rt.manual_override_open = false;
                    let resumed: Vec<String> = rt.paused_by_schedule.drain().collect();
                    (Some(true), resumed)
                }
                (None, true) if !rt.manual_paused => {
                    let resumed: Vec<String> = rt.paused_by_schedule.drain().collect();
                    (Some(true), resumed)
                }
                (Some(true), false) => {
                    rt.manual_override_open = false;
                    (Some(false), Vec::new())
                }
                (None, false) if !rt.manual_override_open => (Some(false), Vec::new()),
                _ => (None, Vec::new()),
            }
        };

        match transition {
            Some(true) => {
                let mut updated_queue = queue.clone();
                updated_queue.is_paused = false;
                let _ = inner.events.send(EngineEvent::QueueUpdated {
                    queue: updated_queue,
                });
                for dl_id in to_resume {
                    if let Ok(mut rec) = inner.db.get_download(dl_id).await
                        && rec.status == DownloadStatus::Paused
                    {
                        let _ = transition_status(
                            &inner.db,
                            &inner.events,
                            &mut rec,
                            DownloadStatus::Queued,
                            None,
                        )
                        .await;
                    }
                }
                dispatch_queue(inner, &queue.id).await;
            }
            Some(false) => {
                pause_active_in_queue(inner, &queue.id, true).await;
            }
            None => {
                if open_now {
                    dispatch_queue(inner, &queue.id).await;
                }
            }
        }
    }

    Ok(())
}

/// Clears `manual_paused` on a queue when an explicit user action (Resume All / Resume / Restart /
/// Refresh) requests transfer execution, emitting `QueueUpdated` so the UI clears its paused badge.
async fn clear_queue_manual_pause(inner: &EngineInner, queue_id: &str) {
    let was_paused = {
        let mut guard = inner.queues.lock().unwrap_or_else(|e| e.into_inner());
        guard.get_mut(queue_id).is_some_and(|rt| {
            let prev = rt.manual_paused;
            rt.manual_paused = false;
            prev
        })
    };
    if was_paused && let Ok(mut queue) = inner.db.get_queue(queue_id.to_string()).await {
        queue.is_paused = false;
        let _ = inner.events.send(EngineEvent::QueueUpdated { queue });
    }
}

/// Promotes highest-priority `Queued` items in `queue_id` up to its `max_concurrent` Semaphore cap.
async fn dispatch_queue(inner: &Arc<EngineInner>, queue_id: &str) {
    if inner.shutdown_token.is_cancelled() {
        return;
    }

    let Ok(queue) = inner.db.get_queue(queue_id.to_string()).await else {
        return;
    };

    let now = inner.clock.now_local();
    let schedule_open = is_within_schedule(&queue, now);

    let (semaphore, shrink_debt, allowed) = {
        let mut guard = inner.queues.lock().unwrap_or_else(|e| e.into_inner());
        let rt = guard
            .entry(queue.id.clone())
            .or_insert_with(|| QueueRuntime::new(queue.max_concurrent));
        let can_run = !rt.manual_paused && (schedule_open || rt.manual_override_open);
        (
            Arc::clone(&rt.semaphore),
            Arc::clone(&rt.shrink_debt),
            can_run,
        )
    };

    if !allowed {
        return;
    }

    let Ok(queued_items) = inner.db.list_queued_in_queue(queue_id.to_string()).await else {
        return;
    };

    let settings = inner
        .settings
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();

    for record in queued_items {
        if inner.shutdown_token.is_cancelled() {
            break;
        }
        {
            let active_guard = inner.active.lock().unwrap_or_else(|e| e.into_inner());
            if active_guard.contains_key(&record.id) {
                continue;
            }
        }

        let Ok(permit) = semaphore.clone().try_acquire_owned() else {
            break;
        };

        let launch = inner
            .pending_launches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&record.id)
            .unwrap_or(PendingLaunch {
                explicit_filename: None,
                explicit_category: false,
                auto_route: false,
                resume: record.downloaded_bytes > 0 || !record.segments.is_empty(),
                duplicate_policy: settings.duplicate_policy,
            });

        spawn_transfer_with_permit(
            Arc::clone(inner),
            record,
            launch,
            settings.max_retries,
            permit,
            Arc::clone(&shrink_debt),
        );
    }
}

fn spawn_transfer_with_permit(
    inner: Arc<EngineInner>,
    record: DownloadRecord,
    launch: PendingLaunch,
    max_retries: u32,
    permit: OwnedSemaphorePermit,
    shrink_debt: Arc<AtomicUsize>,
) {
    let cancel = CancellationToken::new();
    let stop_reason = Arc::new(Mutex::new(None));
    let limiter = Arc::new(RateLimiter::new(record.speed_limit_bps));
    let (done_tx, done_rx) = oneshot::channel();

    let id = record.id.clone();
    let queue_id = record.queue_id.clone();

    {
        let mut active_guard = inner.active.lock().unwrap_or_else(|e| e.into_inner());
        if active_guard.contains_key(&id) {
            release_permit(permit, &shrink_debt);
            return;
        }
        active_guard.insert(
            id.clone(),
            ActiveHandle {
                queue_id: queue_id.clone(),
                cancel: cancel.clone(),
                stop_reason: Arc::clone(&stop_reason),
                limiter: Arc::clone(&limiter),
                done_rx: Mutex::new(Some(done_rx)),
            },
        );
    }

    {
        let mut guard = inner.queues.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(rt) = guard.get_mut(&queue_id) {
            rt.completion_notified = false;
        }
    }

    let ctx = TransferContext {
        db: inner.db.clone(),
        client: inner.client.clone(),
        events: inner.events.clone(),
        global_limiter: Arc::clone(&inner.global_limiter),
        download_limiter: limiter,
        cancel,
        max_retries,
    };

    tokio::spawn(async move {
        let completed = run_download_lifecycle(&inner, ctx, record, launch, stop_reason).await;

        inner
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
        release_permit(permit, &shrink_debt);
        let _ = done_tx.send(());

        if !inner.shutdown_token.is_cancelled() {
            dispatch_queue(&inner, &queue_id).await;
            if completed {
                maybe_emit_queue_completed(&inner, &queue_id).await;
            }
        }
    });
}

async fn maybe_emit_queue_completed(inner: &EngineInner, queue_id: &str) {
    let Ok(items) = inner.db.list_downloads_in_queue(queue_id.to_string()).await else {
        return;
    };
    let has_remaining = items.iter().any(|d| {
        matches!(
            d.status,
            DownloadStatus::Queued
                | DownloadStatus::Probing
                | DownloadStatus::Downloading
                | DownloadStatus::Verifying
        )
    });
    if has_remaining {
        return;
    }

    let should_notify = {
        let active_guard = inner.active.lock().unwrap_or_else(|e| e.into_inner());
        let has_active_in_queue = active_guard.values().any(|h| h.queue_id == queue_id);
        if has_active_in_queue {
            false
        } else {
            let mut queues_guard = inner.queues.lock().unwrap_or_else(|e| e.into_inner());
            queues_guard.get_mut(queue_id).is_some_and(|rt| {
                if rt.completion_notified {
                    false
                } else {
                    rt.completion_notified = true;
                    true
                }
            })
        }
    };

    if should_notify && let Ok(queue) = inner.db.get_queue(queue_id.to_string()).await {
        let _ = inner.events.send(EngineEvent::QueueCompleted {
            queue_id: queue.id,
            queue_name: queue.name,
        });
    }
}

fn generate_loopback_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

fn release_permit(permit: OwnedSemaphorePermit, shrink_debt: &AtomicUsize) {
    let consumed = shrink_debt
        .try_update(Ordering::SeqCst, Ordering::SeqCst, |v| {
            if v > 0 { Some(v - 1) } else { None }
        })
        .is_ok();
    if consumed {
        permit.forget();
    } else {
        drop(permit);
    }
}

async fn run_download_lifecycle(
    inner: &EngineInner,
    ctx: TransferContext,
    mut record: DownloadRecord,
    launch: PendingLaunch,
    stop_reason: Arc<Mutex<Option<StopReason>>>,
) -> bool {
    let outcome = execute_download(inner, &ctx, &mut record, &launch).await;

    match outcome {
        Ok(TransferStop::Completed) => true,
        Ok(TransferStop::Cancelled) => {
            let reason = *stop_reason.lock().unwrap_or_else(|e| e.into_inner());
            match reason {
                Some(StopReason::Cancel { delete_part }) => {
                    if delete_part {
                        if record.kind == DownloadKind::Media {
                            cleanup_media_partial_files(&record).await;
                            record.temp_path = None;
                        } else if let Some(temp) = record.temp_path.take()
                            && tokio::fs::try_exists(&temp).await.unwrap_or(false)
                        {
                            let _ = tokio::fs::remove_file(&temp).await;
                        }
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
                Some(StopReason::CompleteSeeding) => {
                    record.speed_bps = 0;
                    record.eta_seconds = Some(0);
                    let _ = transition_status(
                        &ctx.db,
                        &ctx.events,
                        &mut record,
                        DownloadStatus::Completed,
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
            false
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
            false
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
                return false;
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
            false
        }
    }
}

async fn execute_download(
    inner: &EngineInner,
    ctx: &TransferContext,
    record: &mut DownloadRecord,
    launch: &PendingLaunch,
) -> Result<TransferStop, EngineError> {
    // Re-read latest persisted state so a stale dispatch snapshot never revives a paused/cancelled/deleted row.
    match ctx.db.get_download(record.id.clone()).await {
        Ok(latest) if latest.status == DownloadStatus::Queued => {
            *record = latest;
        }
        Ok(_) | Err(EngineError::NotFound(_)) => {
            return Ok(TransferStop::Cancelled);
        }
        Err(err) => return Err(err),
    }

    transition_status(&ctx.db, &ctx.events, record, DownloadStatus::Probing, None).await?;

    if ctx.cancel.is_cancelled() {
        return Ok(TransferStop::Cancelled);
    }

    if record.kind == DownloadKind::Torrent {
        return run_torrent_transfer(inner, ctx, record, launch).await;
    }

    if record.kind == DownloadKind::Media {
        let global_limit = *inner
            .global_limit_state
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let effective_limit = match (
            global_limit
                .enabled
                .then_some(global_limit.limit_bps)
                .filter(|&v| v > 0),
            record.speed_limit_bps.filter(|&v| v > 0),
        ) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        return run_media_transfer(
            ctx,
            &inner.managed_bin_dir,
            &inner.tool_config,
            record,
            effective_limit,
            launch.duplicate_policy,
            launch.resume,
        )
        .await;
    }

    let probe_fut = probe_url(
        &ctx.client,
        &record.url,
        &record.headers,
        launch.explicit_filename.as_deref(),
        ctx.max_retries,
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
    if launch.resume && record.downloaded_bytes > 0 && !part_exists {
        let missing_path = record.temp_path.as_deref().unwrap_or(&record.filename);
        return Err(EngineError::FileMissing(format!(
            "partial file missing on disk ({missing_path}); use Restart to re-download from 0%"
        )));
    }
    let can_resume_part =
        launch.resume && part_exists && (record.downloaded_bytes > 0 || !record.segments.is_empty());

    if can_resume_part {
        validate_resume_identity(record, &meta)?;
    }

    record.final_url = Some(meta.final_url.clone());
    if !can_resume_part {
        let filename_changed = record.filename != meta.filename;
        record.filename = meta.filename;
        if filename_changed && !launch.explicit_category {
            let categories = inner.db.list_categories().await?;
            if let Some(cat) = classify_filename(&record.filename, &categories) {
                record.category_id = Some(cat.id.clone());
                if launch.auto_route {
                    let base_dir = PathBuf::from(
                        inner
                            .settings
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .default_download_dir
                            .clone(),
                    );
                    record.destination_dir = resolve_category_dir(&base_dir, cat)
                        .to_string_lossy()
                        .into_owned();
                }
            }
        }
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
        let (final_p, temp_p) =
            reserve_destination_paths(&dest_dir, &record.filename, launch.duplicate_policy).await?;
        if let Some(resolved_name) = final_p.file_name().and_then(|n| n.to_str()) {
            record.filename = resolved_name.to_string();
        }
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
        drop(probe.open_get_response);
        let total = record.total_bytes.unwrap_or(0);
        run_multi_segment(
            ctx,
            &meta.final_url,
            &temp_path,
            total,
            can_resume_part,
            record,
        )
        .await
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
        let computed = tokio::select! {
            biased;
            () = ctx.cancel.cancelled() => {
                record.checksum_status = ChecksumStatus::Unverified;
                return Ok(TransferStop::Cancelled);
            }
            res = compute_file_checksum(&temp_path, algo) => res?,
        };
        record.computed_checksum_algo = Some(algo);
        record.computed_checksum_hex = Some(computed.clone());
        record.checksum_status = if computed.eq_ignore_ascii_case(&expected) {
            ChecksumStatus::Verified
        } else {
            ChecksumStatus::Mismatch
        };
    }

    if launch.duplicate_policy == DuplicatePolicy::Overwrite
        && tokio::fs::try_exists(&final_path).await.unwrap_or(false)
    {
        tokio::fs::remove_file(&final_path).await?;
    }

    // Atomic rename once all bytes (and optional checksum verification) are finished.
    tokio::fs::rename(&temp_path, &final_path).await?;
    record.temp_path = None;
    record.file_missing = false;
    if record.total_bytes.is_none() {
        record.total_bytes = Some(record.downloaded_bytes);
    }

    info!(download_id = %record.id, bytes = record.downloaded_bytes, "download completed");
    transition_status(&ctx.db, &ctx.events, record, DownloadStatus::Completed, None).await?;
    Ok(TransferStop::Completed)
}

async fn relocate_completed_magnet(
    record: &mut DownloadRecord,
    output_dir: &Path,
    files: &[crate::model::TorrentFileEntry],
    settings: &AppSettings,
    categories: &[CategoryRecord],
    launch: &PendingLaunch,
) -> bool {
    if !launch.explicit_category
        && let Some(cat) = classify_torrent_category(files, Some(&record.filename), categories)
    {
        record.category_id = Some(cat.id.clone());
    }

    let base_dir = PathBuf::from(&settings.default_download_dir);
    let target_parent = if launch.auto_route && settings.auto_categorize {
        if let Some(cat) = record
            .category_id
            .as_deref()
            .and_then(|cid| categories.iter().find(|c| c.id == cid))
        {
            resolve_category_dir(&base_dir, cat)
        } else {
            base_dir
        }
    } else {
        PathBuf::from(&record.destination_dir)
    };

    if files.len() == 1
        && let Some(first) = files.first()
    {
        let src_file = output_dir.join(&first.path);
        if tokio::fs::try_exists(&src_file).await.unwrap_or(false)
            && let Ok(dst_file) =
                reserve_unique_single_file(&target_parent, &first.path, launch.duplicate_policy)
                    .await
            && move_path_with_fallback(&src_file, &dst_file).await.is_ok()
        {
            // Clean up now-empty staging folder.
            let _ = tokio::fs::remove_dir(output_dir).await;
            record.destination_dir = target_parent.to_string_lossy().into_owned();
            record.final_path = Some(dst_file.to_string_lossy().into_owned());
            return true;
        }
        return false;
    }

    if files.len() > 1 {
        let desired_name = sanitize_torrent_folder_name(&record.filename);
        let already_in_place = output_dir
            .parent()
            .is_some_and(|p| p == target_parent)
            && output_dir
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case(&desired_name));
        if !already_in_place
            && let Ok(target_dir) =
                reserve_unique_torrent_dir(&target_parent, &desired_name, launch.duplicate_policy)
                    .await
            && move_path_with_fallback(output_dir, &target_dir).await.is_ok()
        {
            record.destination_dir = target_parent.to_string_lossy().into_owned();
            record.final_path = Some(target_dir.to_string_lossy().into_owned());
            return true;
        }
    }

    false
}

async fn run_torrent_transfer(
    inner: &EngineInner,
    ctx: &TransferContext,
    record: &mut DownloadRecord,
    launch: &PendingLaunch,
) -> Result<TransferStop, EngineError> {
    let settings = inner
        .settings
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let global_limit = *inner
        .global_limit_state
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let effective_dl = (global_limit.enabled && global_limit.limit_bps > 0)
        .then_some(global_limit.limit_bps);

    let cached_bytes = inner
        .db
        .get_torrent_source(record.id.clone())
        .await
        .unwrap_or(None);

    let only_files: Option<Vec<usize>> = record.torrent_info.as_ref().and_then(|info| {
        if info.files.is_empty() || info.files.iter().all(|f| f.selected) {
            None
        } else {
            Some(
                info.files
                    .iter()
                    .filter(|f| f.selected)
                    .map(|f| f.index)
                    .collect(),
            )
        }
    });

    let parent_dir = PathBuf::from(&record.destination_dir);
    let initial_files_len = record.torrent_info.as_ref().map_or(0, |t| t.files.len());
    let (mut output_dir, mut uses_dedicated_subfolder) = if initial_files_len == 1 {
        if let Some(fp) = record.final_path.as_deref() {
            let fp_path = PathBuf::from(fp);
            if fp_path != parent_dir && fp_path.is_dir() {
                (fp_path, true)
            } else {
                (parent_dir.clone(), false)
            }
        } else {
            (parent_dir.clone(), false)
        }
    } else if let Some(fp) = record.final_path.as_deref() {
        let fp_path = PathBuf::from(fp);
        if fp_path != parent_dir {
            (fp_path, true)
        } else {
            (parent_dir.clone(), false)
        }
    } else {
        (parent_dir.clone(), false)
    };
    let mut metadata_classified = initial_files_len > 0;
    let mut relocated_on_complete = initial_files_len > 0;

    let session = tokio::select! {
        biased;
        () = ctx.cancel.cancelled() => return Ok(TransferStop::Cancelled),
        res = inner.torrent.get_or_init_session(&settings, effective_dl) => res?,
    };

    let (mut rqbit_id, mut handle) = tokio::select! {
        biased;
        () = ctx.cancel.cancelled() => return Ok(TransferStop::Cancelled),
        res = inner.torrent.add_to_session(
            &session,
            &record.url,
            cached_bytes.clone(),
            &output_dir,
            only_files.clone(),
        ) => res?,
    };

    inner.torrent.register_active(&record.id, Arc::clone(&handle));

    let mut source_cached = cached_bytes.is_some();
    let mut last_checkpoint = std::time::Instant::now();
    let mut ticker = tokio::time::interval(Duration::from_millis(500));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    loop {
        tokio::select! {
            biased;
            () = ctx.cancel.cancelled() => {
                let _ = inner.torrent.unregister_active(&record.id);
                let delete_files = matches!(
                    inner
                        .active
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .get(&record.id)
                        .and_then(|h| *h.stop_reason.lock().unwrap_or_else(|e| e.into_inner())),
                    Some(StopReason::Cancel { delete_part: true })
                );
                let _ = session.pause(&handle).await;
                inner.torrent.remove_from_session(rqbit_id, delete_files).await;
                if delete_files {
                    let live_settings = inner
                        .settings
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .clone();
                    let categories = inner.db.list_categories().await.unwrap_or_default();
                    let _ = delete_torrent_files_safely(
                        record,
                        Path::new(&live_settings.default_download_dir),
                        &categories,
                    )
                    .await;
                }
                record.speed_bps = 0;
                record.eta_seconds = None;
                return Ok(TransferStop::Cancelled);
            }
            _ = ticker.tick() => {
                let stats = handle.stats();

                if !source_cached {
                    let maybe_bytes = handle
                        .with_metadata(|meta| {
                            if meta.torrent_bytes.is_empty() {
                                None
                            } else {
                                Some(meta.torrent_bytes.to_vec())
                            }
                        })
                        .ok()
                        .flatten();
                    if let Some(bytes) = maybe_bytes {
                        let _ = inner
                            .db
                            .save_torrent_source(record.id.clone(), bytes)
                            .await;
                        source_cached = true;
                    }
                }

                let tinfo = snapshot_torrent_info(&handle, &stats);
                if let Some(resolved_name) = handle.name()
                    && !resolved_name.trim().is_empty()
                {
                    let clean = sanitize_filename(&resolved_name);
                    if record.filename != clean {
                        record.filename = clean;
                    }
                }
                if !metadata_classified && !tinfo.files.is_empty() {
                    if !launch.explicit_category {
                        let categories = inner.db.list_categories().await.unwrap_or_default();
                        if let Some(cat) =
                            classify_torrent_category(&tinfo.files, Some(&record.filename), &categories)
                        {
                            record.category_id = Some(cat.id.clone());
                            record.updated_at = Utc::now().to_rfc3339();
                            let _ = ctx.db.update_download(record.clone()).await;
                            let _ = ctx.events.send(EngineEvent::Updated {
                                download: record.clone(),
                            });
                        }
                    }
                    metadata_classified = true;
                }
                if stats.total_bytes > 0 {
                    record.total_bytes = Some(stats.total_bytes);
                }
                record.downloaded_bytes = stats.progress_bytes;
                let (dl_bps, eta_secs) = if let Some(live) = &stats.live {
                    let bps = live.download_speed.as_bytes();
                    let eta = live
                        .time_remaining
                        .as_ref()
                        .and_then(|_| {
                            stats
                                .total_bytes
                                .saturating_sub(stats.progress_bytes)
                                .checked_div(bps)
                        })
                        .filter(|&v| v > 0);
                    (bps, eta)
                } else {
                    (0, None)
                };
                record.speed_bps = dl_bps;
                record.eta_seconds = eta_secs;
                let resolved_path = if uses_dedicated_subfolder {
                    output_dir.clone()
                } else {
                    resolve_torrent_final_path(&output_dir, &record.filename, &tinfo.files)
                };
                record.final_path = Some(resolved_path.to_string_lossy().into_owned());
                record.torrent_info = Some(tinfo.clone());

                match stats.state {
                    librqbit::TorrentStatsState::Error => {
                        let msg = stats
                            .error
                            .unwrap_or_else(|| "torrent engine encountered an error".to_string());
                        let _ = inner.torrent.unregister_active(&record.id);
                        inner.torrent.remove_from_session(rqbit_id, false).await;
                        return Err(EngineError::Torrent(msg));
                    }
                    librqbit::TorrentStatsState::Initializing { .. } => {
                        if record.status == DownloadStatus::Probing {
                            let _ = transition_status(
                                &ctx.db,
                                &ctx.events,
                                record,
                                DownloadStatus::Verifying,
                                None,
                            )
                            .await;
                        }
                    }
                    librqbit::TorrentStatsState::Live => {
                        if stats.finished {
                            let live_settings = inner
                                .settings
                                .lock()
                                .unwrap_or_else(|e| e.into_inner())
                                .clone();
                            let denom = stats.progress_bytes.max(stats.total_bytes);
                            let should_stop = !live_settings.torrent_seed_on_complete
                                || has_reached_seed_ratio(
                                    stats.uploaded_bytes,
                                    denom,
                                    live_settings.torrent_max_seed_ratio_percent,
                                );
                            if should_stop {
                                let _ = inner.torrent.unregister_active(&record.id);
                                let _ = session.pause(&handle).await;
                                inner.torrent.remove_from_session(rqbit_id, false).await;
                                if !relocated_on_complete
                                    && uses_dedicated_subfolder
                                    && !tinfo.files.is_empty()
                                {
                                    let categories =
                                        inner.db.list_categories().await.unwrap_or_default();
                                    let _ = relocate_completed_magnet(
                                        record,
                                        &output_dir,
                                        &tinfo.files,
                                        &live_settings,
                                        &categories,
                                        launch,
                                    )
                                    .await;
                                }
                                record.speed_bps = 0;
                                record.eta_seconds = Some(0);
                                record.file_missing = false;
                                if let Some(info) = record.torrent_info.as_mut() {
                                    info.upload_speed_bps = 0;
                                    info.peers_connected = 0;
                                    info.seeders_connected = 0;
                                }
                                transition_status(
                                    &ctx.db,
                                    &ctx.events,
                                    record,
                                    DownloadStatus::Completed,
                                    None,
                                )
                                .await?;
                                return Ok(TransferStop::Completed);
                            } else if record.status != DownloadStatus::Seeding {
                                if !relocated_on_complete
                                    && uses_dedicated_subfolder
                                    && !tinfo.files.is_empty()
                                {
                                    let _ = inner.torrent.unregister_active(&record.id);
                                    let _ = session.pause(&handle).await;
                                    inner.torrent.remove_from_session(rqbit_id, false).await;
                                    let categories =
                                        inner.db.list_categories().await.unwrap_or_default();
                                    let moved = relocate_completed_magnet(
                                        record,
                                        &output_dir,
                                        &tinfo.files,
                                        &live_settings,
                                        &categories,
                                        launch,
                                    )
                                    .await;
                                    relocated_on_complete = true;
                                    if moved {
                                        if tinfo.files.len() == 1 {
                                            output_dir = PathBuf::from(&record.destination_dir);
                                            uses_dedicated_subfolder = false;
                                        } else if let Some(fp) = record.final_path.as_deref() {
                                            output_dir = PathBuf::from(fp);
                                        }
                                    }
                                    let cached_for_seed = inner
                                        .db
                                        .get_torrent_source(record.id.clone())
                                        .await
                                        .unwrap_or(None);
                                    if let Ok((new_id, new_handle)) = inner
                                        .torrent
                                        .add_to_session(
                                            &session,
                                            &record.url,
                                            cached_for_seed,
                                            &output_dir,
                                            only_files.clone(),
                                        )
                                        .await
                                    {
                                        rqbit_id = new_id;
                                        handle = new_handle;
                                        inner
                                            .torrent
                                            .register_active(&record.id, Arc::clone(&handle));
                                    }
                                }
                                record.speed_bps = 0;
                                record.eta_seconds = Some(0);
                                transition_status(
                                    &ctx.db,
                                    &ctx.events,
                                    record,
                                    DownloadStatus::Seeding,
                                    None,
                                )
                                .await?;
                            }
                        } else if record.status != DownloadStatus::Downloading {
                            transition_status(
                                &ctx.db,
                                &ctx.events,
                                record,
                                DownloadStatus::Downloading,
                                None,
                            )
                            .await?;
                        }
                    }
                    librqbit::TorrentStatsState::Paused => {}
                }

                let _ = ctx.events.send(EngineEvent::Progress {
                    id: record.id.clone(),
                    downloaded_bytes: record.downloaded_bytes,
                    total_bytes: record.total_bytes,
                    total_bytes_is_estimate: false,
                    fragment_index: None,
                    fragment_count: None,
                    speed_bps: record.speed_bps,
                    eta_seconds: record.eta_seconds,
                    segments: Vec::new(),
                    torrent_info: Some(tinfo),
                });

                if last_checkpoint.elapsed() >= Duration::from_secs(2) {
                    record.updated_at = Utc::now().to_rfc3339();
                    let _ = ctx.db.update_download(record.clone()).await;
                    last_checkpoint = std::time::Instant::now();
                }
            }
        }
    }
}

async fn ensure_category_dirs(base_dir: &Path, categories: &[CategoryRecord]) {
    for cat in categories {
        let dir = resolve_category_dir(base_dir, cat);
        if !dir.as_os_str().is_empty()
            && let Err(err) = tokio::fs::create_dir_all(&dir).await
        {
            warn!(
                category = %cat.id,
                path = %dir.display(),
                error = %err,
                "failed to pre-create category directory"
            );
        }
    }
}

async fn populate_file_missing(record: &mut DownloadRecord) {
    if record.status == DownloadStatus::Completed {
        record.file_missing = match record.final_path.as_deref() {
            Some(path) => !tokio::fs::try_exists(path).await.unwrap_or(false),
            None => true,
        };
    } else {
        record.file_missing = false;
    }
}

async fn populate_file_missing_batch(records: &mut [DownloadRecord]) {
    for rec in records {
        populate_file_missing(rec).await;
    }
}

fn validate_accent_color(raw: &str) -> Result<String, EngineError> {
    let trimmed = raw.trim();
    if trimmed.eq_ignore_ascii_case("monochrome") {
        return Ok("monochrome".to_string());
    }
    let hex = trimmed.strip_prefix('#').unwrap_or("");
    if hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(format!("#{}", hex.to_ascii_lowercase()))
    } else {
        Err(EngineError::InvalidSettings(format!(
            "accent color '{trimmed}' must be 'monochrome' or #RRGGBB"
        )))
    }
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

async fn try_reserve_pair(final_path: &Path) -> Result<Option<(PathBuf, PathBuf)>, EngineError> {
    if tokio::fs::try_exists(final_path).await? {
        return Ok(None);
    }
    let temp = part_path_for(final_path);
    match tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .await
    {
        Ok(_) => Ok(Some((final_path.to_path_buf(), temp))),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(None),
        Err(e) => Err(EngineError::Io(e)),
    }
}

async fn reserve_destination_paths(
    dest_dir: &Path,
    filename: &str,
    policy: DuplicatePolicy,
) -> Result<(PathBuf, PathBuf), EngineError> {
    let candidate = dest_dir.join(filename);
    match policy {
        DuplicatePolicy::Overwrite => {
            let temp = part_path_for(&candidate);
            return Ok((candidate, temp));
        }
        DuplicatePolicy::Prompt => {
            if let Some(pair) = try_reserve_pair(&candidate).await? {
                return Ok(pair);
            }
            return Err(EngineError::InvalidDestination(format!(
                "file '{}' already exists at {}",
                filename,
                candidate.display()
            )));
        }
        DuplicatePolicy::AutoRename => {}
    }

    if let Some(pair) = try_reserve_pair(&candidate).await? {
        return Ok(pair);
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
        if let Some(pair) = try_reserve_pair(&next).await? {
            return Ok(pair);
        }
    }

    let fallback = dest_dir.join(format!("{}-{filename}", Uuid::new_v4()));
    let temp = part_path_for(&fallback);
    Ok((fallback, temp))
}
