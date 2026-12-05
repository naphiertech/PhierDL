use std::path::Path;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::header::{CONTENT_RANGE, HeaderMap, RANGE};
use reqwest::{Client, Response};
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tokio::sync::broadcast;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;
use tracing::{debug, warn};

use crate::db::DbHandle;
use crate::error::EngineError;
use crate::file_io::PositionalFile;
use crate::model::{DownloadRecord, EngineEvent, SegmentRecord, SegmentStatus};
use crate::probe::build_header_map;
use crate::rate_limit::RateLimiter;

pub const MIN_SPLIT_SIZE_BYTES: u64 = 2 * 1024 * 1024;
const MIN_STEAL_REMAINING_BYTES: u64 = 1024 * 1024;
const PROGRESS_TICK: Duration = Duration::from_millis(200);
const CHECKPOINT_EVERY_TICKS: u32 = 3; // ~600ms
const SPEED_EMA_ALPHA: f64 = 0.35;
const MAX_PROGRESS_RECONNECTS: u32 = 128;

/// Reason a transfer stopped before reaching EOF.
#[derive(Debug)]
pub enum TransferStop {
    Completed,
    Cancelled,
    LinkExpired { status: u16, url: String },
    Failed(EngineError),
}

struct SpeedTracker {
    window_bytes: u64,
    last_tick: Instant,
    ema_bps: f64,
    window_duration: Duration,
}

impl SpeedTracker {
    fn new(window_duration: Duration) -> Self {
        Self {
            window_bytes: 0,
            last_tick: Instant::now(),
            ema_bps: 0.0,
            window_duration,
        }
    }

    /// Records written bytes; returns `Some(speed_bps)` when the window elapses.
    fn record(&mut self, bytes: u64) -> Option<u64> {
        self.window_bytes = self.window_bytes.saturating_add(bytes);
        let elapsed = self.last_tick.elapsed();
        if elapsed < self.window_duration {
            return None;
        }
        let instant_bps = (self.window_bytes as f64) / elapsed.as_secs_f64().max(0.001);
        self.ema_bps = if self.ema_bps <= 0.0 {
            instant_bps
        } else {
            SPEED_EMA_ALPHA * instant_bps + (1.0 - SPEED_EMA_ALPHA) * self.ema_bps
        };
        self.window_bytes = 0;
        self.last_tick = Instant::now();
        Some(self.current_bps())
    }

    fn current_bps(&self) -> u64 {
        self.ema_bps.round().max(0.0) as u64
    }
}

/// Shared lock-minimal segment table coordinating multi-connection writes and dynamic work-stealing.
struct SegmentTable {
    segments: Mutex<Vec<SegmentRecord>>,
}

impl SegmentTable {
    fn new(segments: Vec<SegmentRecord>) -> Self {
        Self {
            segments: Mutex::new(segments),
        }
    }

    fn build_initial(total_bytes: u64, connections: u32) -> Vec<SegmentRecord> {
        let count = connections.clamp(1, 16) as u64;
        let count = count.min(total_bytes.max(1));
        let base_size = total_bytes / count;
        let remainder = total_bytes % count;

        let mut segments = Vec::with_capacity(count as usize);
        let mut offset: u64 = 0;
        for i in 0..count {
            let extra = u64::from(i < remainder);
            let len = base_size + extra;
            let end = offset + len - 1;
            segments.push(SegmentRecord {
                index_num: i as u32,
                start_byte: offset,
                end_byte: end,
                current_byte: offset,
                status: SegmentStatus::Pending,
                speed_bps: 0,
            });
            offset = end + 1;
        }
        segments
    }

    /// Claims the next pending segment, or steals the upper half of the largest active segment (> 1 MiB remaining).
    fn claim_or_steal(&self) -> Option<u32> {
        let mut guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());

        if let Some(seg) = guard
            .iter_mut()
            .find(|s| s.status == SegmentStatus::Pending && !s.is_done())
        {
            seg.status = SegmentStatus::Active;
            return Some(seg.index_num);
        }

        let donor_pos = guard
            .iter()
            .enumerate()
            .filter(|(_, s)| {
                s.status == SegmentStatus::Active && s.remaining_bytes() > MIN_STEAL_REMAINING_BYTES
            })
            .max_by_key(|(_, s)| s.remaining_bytes())
            .map(|(idx, _)| idx)?;

        let next_index = guard
            .iter()
            .map(|s| s.index_num)
            .max()
            .map_or(0, |m| m + 1);

        let (mid, old_end) = {
            let donor = &mut guard[donor_pos];
            let rem = donor.remaining_bytes();
            let mid = donor.current_byte + rem / 2;
            let old_end = donor.end_byte;
            if mid <= donor.current_byte || mid > old_end {
                return None;
            }
            donor.end_byte = mid - 1;
            (mid, old_end)
        };

        guard.push(SegmentRecord {
            index_num: next_index,
            start_byte: mid,
            end_byte: old_end,
            current_byte: mid,
            status: SegmentStatus::Active,
            speed_bps: 0,
        });

        Some(next_index)
    }

    fn bounds(&self, index_num: u32) -> Option<(u64, u64)> {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .iter()
            .find(|s| s.index_num == index_num)
            .map(|s| (s.current_byte, s.end_byte))
    }

    fn advance(&self, index_num: u32, written: u64, speed_bps: u64) -> bool {
        let mut guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(seg) = guard.iter_mut().find(|s| s.index_num == index_num) {
            seg.current_byte = seg.current_byte.saturating_add(written);
            if seg.is_done() {
                seg.status = SegmentStatus::Completed;
                seg.speed_bps = 0;
                return true;
            }
            seg.speed_bps = speed_bps;
        }
        false
    }

    fn set_status(&self, index_num: u32, status: SegmentStatus) {
        let mut guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(seg) = guard.iter_mut().find(|s| s.index_num == index_num) {
            if seg.is_done() {
                seg.status = SegmentStatus::Completed;
            } else {
                seg.status = status;
            }
            if seg.status != SegmentStatus::Active {
                seg.speed_bps = 0;
            }
        }
    }

    fn mark_all_active_paused(&self) {
        let mut guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        for seg in guard.iter_mut() {
            if !seg.is_done() && matches!(seg.status, SegmentStatus::Active | SegmentStatus::Pending)
            {
                seg.status = SegmentStatus::Paused;
                seg.speed_bps = 0;
            }
        }
    }

    fn snapshot(&self) -> (u64, u64, Vec<SegmentRecord>) {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        let mut downloaded = 0_u64;
        let mut speed = 0_u64;
        for seg in guard.iter() {
            downloaded = downloaded.saturating_add(seg.downloaded_bytes());
            if seg.status == SegmentStatus::Active {
                speed = speed.saturating_add(seg.speed_bps);
            }
        }
        (downloaded, speed, guard.clone())
    }

    fn all_completed(&self) -> bool {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        !guard.is_empty() && guard.iter().all(SegmentRecord::is_done)
    }
}

pub struct TransferContext {
    pub db: DbHandle,
    pub client: Client,
    pub events: broadcast::Sender<EngineEvent>,
    pub global_limiter: Arc<RateLimiter>,
    pub download_limiter: Arc<RateLimiter>,
    pub cancel: CancellationToken,
    pub max_retries: u32,
}

struct WorkerShared {
    url: String,
    client: Client,
    base_headers: HeaderMap,
    file: PositionalFile,
    table: Arc<SegmentTable>,
    global_limiter: Arc<RateLimiter>,
    download_limiter: Arc<RateLimiter>,
    cancel: CancellationToken,
    active_workers: Arc<AtomicUsize>,
    retry_counter: Arc<AtomicU32>,
    max_retries: u32,
}

/// Runs a multi-connection HTTP Range download with positional `.phierdl.part` writes,
/// dynamic work-stealing, 429/503 worker scale-down, jittered backoff, and periodic checkpointing.
pub async fn run_multi_segment(
    ctx: &TransferContext,
    url: &str,
    temp_path: &Path,
    total_bytes: u64,
    resume: bool,
    record: &mut DownloadRecord,
) -> TransferStop {
    let initial_segments = if resume && !record.segments.is_empty() {
        let mut segs = record.segments.clone();
        for seg in &mut segs {
            if !seg.is_done() {
                seg.status = SegmentStatus::Pending;
                seg.speed_bps = 0;
            } else {
                seg.status = SegmentStatus::Completed;
                seg.speed_bps = 0;
            }
        }
        segs
    } else {
        SegmentTable::build_initial(total_bytes, record.max_connections)
    };

    if let Err(err) = ctx
        .db
        .replace_segments(record.id.clone(), initial_segments.clone())
        .await
    {
        return TransferStop::Failed(err);
    }

    let pos_file =
        match PositionalFile::open_or_create(temp_path.to_path_buf(), total_bytes, resume).await {
            Ok(f) => f,
            Err(err) => return TransferStop::Failed(err),
        };

    let base_headers = match build_header_map(&record.headers) {
        Ok(h) => h,
        Err(err) => return TransferStop::Failed(err),
    };

    let table = Arc::new(SegmentTable::new(initial_segments));
    let worker_count = (record.max_connections.clamp(1, 16) as usize).max(1);
    let worker_cancel = ctx.cancel.child_token();
    let retry_counter = Arc::new(AtomicU32::new(record.retry_count));

    let shared = Arc::new(WorkerShared {
        url: url.to_string(),
        client: ctx.client.clone(),
        base_headers,
        file: pos_file.clone(),
        table: Arc::clone(&table),
        global_limiter: Arc::clone(&ctx.global_limiter),
        download_limiter: Arc::clone(&ctx.download_limiter),
        cancel: worker_cancel.clone(),
        active_workers: Arc::new(AtomicUsize::new(worker_count)),
        retry_counter: Arc::clone(&retry_counter),
        max_retries: ctx.max_retries,
    });

    let ticker_cancel = worker_cancel.child_token();
    let ticker_cancel_task = ticker_cancel.clone();
    let ticker_table = Arc::clone(&table);
    let ticker_db = ctx.db.clone();
    let ticker_events = ctx.events.clone();
    let ticker_id = record.id.clone();
    let ticker_handle = tokio::spawn(async move {
        let mut interval = tokio::time::interval(PROGRESS_TICK);
        let mut tick_count: u32 = 0;
        loop {
            tokio::select! {
                biased;
                () = ticker_cancel_task.cancelled() => break,
                _ = interval.tick() => {
                    tick_count = tick_count.wrapping_add(1);
                    let (downloaded, speed_bps, segments) = ticker_table.snapshot();
                    let eta_seconds = compute_eta(downloaded, Some(total_bytes), speed_bps);
                    let _ = ticker_events.send(EngineEvent::Progress {
                        id: ticker_id.clone(),
                        downloaded_bytes: downloaded,
                        total_bytes: Some(total_bytes),
                        total_bytes_is_estimate: false,
                        fragment_index: None,
                        fragment_count: None,
                        speed_bps,
                        eta_seconds,
                        segments: segments.clone(),
                        torrent_info: None,
                    });
                    if tick_count.is_multiple_of(CHECKPOINT_EVERY_TICKS) {
                        let _ = ticker_db
                            .checkpoint_progress(ticker_id.clone(), downloaded, segments)
                            .await;
                    }
                }
            }
        }
    });

    let mut join_set: JoinSet<WorkerOutcome> = JoinSet::new();
    for worker_id in 0..worker_count {
        let w_shared = Arc::clone(&shared);
        join_set.spawn(async move { run_segment_worker(worker_id, w_shared).await });
    }

    let mut fatal_stop: Option<TransferStop> = None;

    while let Some(res) = join_set.join_next().await {
        match res {
            Ok(WorkerOutcome::Done) => {}
            Ok(WorkerOutcome::LinkExpired { status, url }) => {
                if fatal_stop.is_none() {
                    fatal_stop = Some(TransferStop::LinkExpired { status, url });
                    worker_cancel.cancel();
                }
            }
            Ok(WorkerOutcome::Failed(err)) => {
                if fatal_stop.is_none() {
                    fatal_stop = Some(TransferStop::Failed(err));
                    worker_cancel.cancel();
                }
            }
            Err(join_err) => {
                if fatal_stop.is_none() {
                    fatal_stop = Some(TransferStop::Failed(EngineError::Io(
                        std::io::Error::other(format!("segment worker panicked: {join_err}")),
                    )));
                    worker_cancel.cancel();
                }
            }
        }
    }

    ticker_cancel.cancel();
    let _ = ticker_handle.await;

    if ctx.cancel.is_cancelled() || fatal_stop.is_some() {
        table.mark_all_active_paused();
    }

    let (downloaded, _, segments) = table.snapshot();
    record.downloaded_bytes = downloaded;
    record.retry_count = retry_counter.load(Ordering::Relaxed);
    record.segments = segments.clone();
    let _ = ctx
        .db
        .checkpoint_progress(record.id.clone(), downloaded, segments)
        .await;

    if ctx.cancel.is_cancelled() {
        return TransferStop::Cancelled;
    }

    if let Some(stop) = fatal_stop {
        return stop;
    }

    if !table.all_completed() {
        return TransferStop::Failed(EngineError::StreamInterrupted(
            "download stopped before all segments completed".to_string(),
        ));
    }

    if let Err(err) = pos_file.sync_data().await {
        return TransferStop::Failed(err);
    }

    TransferStop::Completed
}

enum WorkerOutcome {
    Done,
    LinkExpired { status: u16, url: String },
    Failed(EngineError),
}

async fn run_segment_worker(worker_id: usize, shared: Arc<WorkerShared>) -> WorkerOutcome {
    let mut attempt: u32 = 0;
    let mut progress_reconnects: u32 = 0;

    loop {
        if shared.cancel.is_cancelled() {
            shared.active_workers.fetch_sub(1, Ordering::Relaxed);
            return WorkerOutcome::Done;
        }

        let Some(index_num) = shared.table.claim_or_steal() else {
            shared.active_workers.fetch_sub(1, Ordering::Relaxed);
            return WorkerOutcome::Done;
        };

        match download_single_segment(&shared, index_num).await {
            SegmentResult::Completed => {
                attempt = 0;
            }
            SegmentResult::Cancelled => {
                shared.table.set_status(index_num, SegmentStatus::Paused);
                shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                return WorkerOutcome::Done;
            }
            SegmentResult::RateLimited { status } => {
                shared.table.set_status(index_num, SegmentStatus::Pending);
                let prev = shared
                    .active_workers
                    .try_update(Ordering::SeqCst, Ordering::SeqCst, |c| {
                        if c > 1 { Some(c - 1) } else { None }
                    });
                if prev.is_ok() {
                    debug!(
                        worker_id,
                        status, "scaling down worker count after server throttling"
                    );
                    return WorkerOutcome::Done;
                }
                attempt += 1;
                shared.retry_counter.fetch_add(1, Ordering::Relaxed);
                if attempt > shared.max_retries {
                    shared.table.set_status(index_num, SegmentStatus::Failed);
                    shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Failed(EngineError::HttpStatus {
                        status,
                        url: shared.url.clone(),
                    });
                }
                if !sleep_backoff(attempt, worker_id, &shared.cancel).await {
                    shared.table.set_status(index_num, SegmentStatus::Paused);
                    shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Done;
                }
            }
            SegmentResult::LinkExpired { status, url } => {
                shared.table.set_status(index_num, SegmentStatus::Paused);
                shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                return WorkerOutcome::LinkExpired { status, url };
            }
            SegmentResult::Retryable { err, made_progress } => {
                shared.table.set_status(index_num, SegmentStatus::Pending);
                if made_progress && progress_reconnects < MAX_PROGRESS_RECONNECTS {
                    progress_reconnects += 1;
                    attempt = 1;
                } else {
                    attempt += 1;
                }
                shared.retry_counter.fetch_add(1, Ordering::Relaxed);
                if attempt > shared.max_retries {
                    shared.table.set_status(index_num, SegmentStatus::Failed);
                    shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Failed(err);
                }
                warn!(worker_id, attempt, error = %err, "retrying segment after transient error");
                if !sleep_backoff(attempt, worker_id, &shared.cancel).await {
                    shared.table.set_status(index_num, SegmentStatus::Paused);
                    shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Done;
                }
            }
            SegmentResult::Fatal(err) => {
                shared.table.set_status(index_num, SegmentStatus::Failed);
                shared.active_workers.fetch_sub(1, Ordering::Relaxed);
                return WorkerOutcome::Failed(err);
            }
        }
    }
}

enum SegmentResult {
    Completed,
    Cancelled,
    RateLimited { status: u16 },
    LinkExpired { status: u16, url: String },
    Retryable { err: EngineError, made_progress: bool },
    Fatal(EngineError),
}

async fn download_single_segment(shared: &WorkerShared, index_num: u32) -> SegmentResult {
    let Some((start, end)) = shared.table.bounds(index_num) else {
        return SegmentResult::Completed;
    };
    if start > end {
        shared.table.set_status(index_num, SegmentStatus::Completed);
        return SegmentResult::Completed;
    }

    let range_header = format!("bytes={start}-{end}");
    let req_fut = shared
        .client
        .get(&shared.url)
        .headers(shared.base_headers.clone())
        .header(RANGE, range_header)
        .send();

    let resp = tokio::select! {
        biased;
        () = shared.cancel.cancelled() => return SegmentResult::Cancelled,
        res = req_fut => match res {
            Ok(r) => r,
            Err(e) => return SegmentResult::Retryable {
                err: EngineError::Network(e),
                made_progress: false,
            },
        }
    };

    let code = resp.status().as_u16();
    if matches!(code, 401 | 403 | 410) {
        return SegmentResult::LinkExpired {
            status: code,
            url: resp.url().to_string(),
        };
    }
    if matches!(code, 429 | 503) {
        return SegmentResult::RateLimited { status: code };
    }
    if code >= 500 {
        return SegmentResult::Retryable {
            err: EngineError::HttpStatus {
                status: code,
                url: resp.url().to_string(),
            },
            made_progress: false,
        };
    }
    if code != 206 && !(code == 200 && start == 0) {
        return SegmentResult::Fatal(EngineError::HttpStatus {
            status: code,
            url: resp.url().to_string(),
        });
    }

    let mut stream = resp.bytes_stream();
    let mut speed = SpeedTracker::new(Duration::from_millis(120));
    let mut bytes_written: u64 = 0;

    loop {
        let Some((cur, cur_end)) = shared.table.bounds(index_num) else {
            return SegmentResult::Completed;
        };
        if cur > cur_end {
            shared.table.set_status(index_num, SegmentStatus::Completed);
            return SegmentResult::Completed;
        }

        let next_chunk = tokio::select! {
            biased;
            () = shared.cancel.cancelled() => return SegmentResult::Cancelled,
            item = stream.next() => item,
        };

        let Some(chunk_res) = next_chunk else {
            let Some((after_cur, after_end)) = shared.table.bounds(index_num) else {
                return SegmentResult::Completed;
            };
            if after_cur > after_end {
                shared.table.set_status(index_num, SegmentStatus::Completed);
                return SegmentResult::Completed;
            }
            return SegmentResult::Retryable {
                err: EngineError::StreamInterrupted(format!(
                    "segment {index_num} stream ended early at byte {after_cur}/{after_end}"
                )),
                made_progress: bytes_written > 0,
            };
        };

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                return SegmentResult::Retryable {
                    err: EngineError::Network(e),
                    made_progress: bytes_written > 0,
                };
            }
        };

        // Re-check bounds right before write in case a peer worker just stole our upper tail.
        let Some((write_offset, latest_end)) = shared.table.bounds(index_num) else {
            return SegmentResult::Completed;
        };
        if write_offset > latest_end {
            shared.table.set_status(index_num, SegmentStatus::Completed);
            return SegmentResult::Completed;
        }

        let allowed = (latest_end - write_offset + 1) as usize;
        let to_write = if chunk.len() > allowed {
            chunk.slice(..allowed)
        } else {
            chunk
        };
        let len = to_write.len();
        if len == 0 {
            continue;
        }

        if !shared.global_limiter.acquire(len, &shared.cancel).await
            || !shared.download_limiter.acquire(len, &shared.cancel).await
        {
            return SegmentResult::Cancelled;
        }

        if let Err(err) = shared.file.write_all_at(write_offset, to_write).await {
            return SegmentResult::Fatal(err);
        }

        bytes_written = bytes_written.saturating_add(len as u64);
        let bps = speed.record(len as u64).unwrap_or_else(|| speed.current_bps());
        if shared.table.advance(index_num, len as u64, bps) {
            return SegmentResult::Completed;
        }
    }
}

fn content_range_matches_offset(headers: &HeaderMap, expected_start: u64) -> bool {
    let Some(raw) = headers.get(CONTENT_RANGE).and_then(|v| v.to_str().ok()) else {
        return true;
    };
    let trimmed = raw.trim();
    let Some(rest) = trimmed
        .strip_prefix("bytes ")
        .or_else(|| trimmed.strip_prefix("BYTES "))
    else {
        return false;
    };
    let Some((start_str, _)) = rest.split_once('-') else {
        return false;
    };
    start_str.trim().parse::<u64>() == Ok(expected_start)
}

async fn flush_and_checkpoint_single(
    ctx: &TransferContext,
    file: &mut File,
    record: &mut DownloadRecord,
    downloaded: u64,
    status: SegmentStatus,
) {
    let _ = file.flush().await;
    if downloaded > 0 {
        let _ = file.sync_data().await;
    }
    record.downloaded_bytes = downloaded;
    let segs = single_segment_snapshot(downloaded, record.total_bytes, status, 0);
    record.segments = segs.clone();
    let _ = ctx
        .db
        .checkpoint_progress(record.id.clone(), downloaded, segs)
        .await;
}

/// Runs a single-stream transfer (when `max_connections == 1`, Range is unavailable, size is unknown,
/// or file < 2 MiB) with live rate-limiting, cancellation, progress-aware retry backoff, disk-clamped
/// Range resume, strict 206 verification, and periodic checkpointing.
pub async fn run_single_stream(
    ctx: &TransferContext,
    url: &str,
    temp_path: &Path,
    open_get_response: Option<Response>,
    resume: bool,
    record: &mut DownloadRecord,
) -> TransferStop {
    use tokio::io::AsyncSeekExt;

    let mut attempt: u32 = 0;
    let mut progress_reconnects: u32 = 0;
    let mut initial_resp = open_get_response;

    let (mut file, mut downloaded) = if resume && record.downloaded_bytes > 0 {
        let f = match tokio::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(temp_path)
            .await
        {
            Ok(f) => f,
            Err(e) => return TransferStop::Failed(EngineError::Io(e)),
        };
        let disk_len = match f.metadata().await {
            Ok(m) => m.len(),
            Err(e) => return TransferStop::Failed(EngineError::Io(e)),
        };
        let clamped = record.downloaded_bytes.min(disk_len);
        if disk_len > clamped
            && let Err(e) = f.set_len(clamped).await
        {
            return TransferStop::Failed(EngineError::Io(e));
        }
        (f, clamped)
    } else {
        let f = match File::create(temp_path).await {
            Ok(f) => f,
            Err(e) => return TransferStop::Failed(EngineError::Io(e)),
        };
        (f, 0_u64)
    };

    if downloaded > 0 {
        if let Err(e) = file.seek(std::io::SeekFrom::Start(downloaded)).await {
            return TransferStop::Failed(EngineError::Io(e));
        }
        if record.total_bytes == Some(downloaded) {
            if let Err(e) = file.sync_data().await {
                return TransferStop::Failed(EngineError::Io(e));
            }
            drop(file);
            record.downloaded_bytes = downloaded;
            let segs = single_segment_snapshot(
                downloaded,
                record.total_bytes,
                SegmentStatus::Completed,
                0,
            );
            record.segments = segs.clone();
            let _ = ctx
                .db
                .checkpoint_progress(record.id.clone(), downloaded, segs)
                .await;
            return TransferStop::Completed;
        }
    }

    loop {
        if ctx.cancel.is_cancelled() {
            flush_and_checkpoint_single(ctx, &mut file, record, downloaded, SegmentStatus::Paused)
                .await;
            return TransferStop::Cancelled;
        }

        let response = match initial_resp.take() {
            Some(resp) if downloaded == 0 => resp,
            _ => {
                let header_map = match build_header_map(&record.headers) {
                    Ok(h) => h,
                    Err(err) => {
                        flush_and_checkpoint_single(
                            ctx,
                            &mut file,
                            record,
                            downloaded,
                            SegmentStatus::Failed,
                        )
                        .await;
                        return TransferStop::Failed(err);
                    }
                };
                let mut req = ctx.client.get(url).headers(header_map);
                if downloaded > 0 {
                    req = req.header(RANGE, format!("bytes={downloaded}-"));
                }
                let sent = tokio::select! {
                    biased;
                    () = ctx.cancel.cancelled() => {
                        flush_and_checkpoint_single(
                            ctx,
                            &mut file,
                            record,
                            downloaded,
                            SegmentStatus::Paused,
                        )
                        .await;
                        return TransferStop::Cancelled;
                    }
                    res = req.send() => res,
                };
                match sent {
                    Ok(r) => r,
                    Err(e) => {
                        attempt += 1;
                        record.retry_count = record.retry_count.saturating_add(1);
                        if attempt > ctx.max_retries {
                            flush_and_checkpoint_single(
                                ctx,
                                &mut file,
                                record,
                                downloaded,
                                SegmentStatus::Failed,
                            )
                            .await;
                            return TransferStop::Failed(EngineError::Network(e));
                        }
                        if !sleep_backoff(attempt, 0, &ctx.cancel).await {
                            flush_and_checkpoint_single(
                                ctx,
                                &mut file,
                                record,
                                downloaded,
                                SegmentStatus::Paused,
                            )
                            .await;
                            return TransferStop::Cancelled;
                        }
                        continue;
                    }
                }
            }
        };

        let code = response.status().as_u16();
        if matches!(code, 401 | 403 | 410) {
            flush_and_checkpoint_single(ctx, &mut file, record, downloaded, SegmentStatus::Paused)
                .await;
            return TransferStop::LinkExpired {
                status: code,
                url: response.url().to_string(),
            };
        }
        if code == 416 && downloaded > 0 {
            if record.total_bytes == Some(downloaded) {
                if let Err(e) = file.flush().await {
                    return TransferStop::Failed(EngineError::Io(e));
                }
                if let Err(e) = file.sync_data().await {
                    return TransferStop::Failed(EngineError::Io(e));
                }
                drop(file);
                record.downloaded_bytes = downloaded;
                let segs = single_segment_snapshot(
                    downloaded,
                    record.total_bytes,
                    SegmentStatus::Completed,
                    0,
                );
                record.segments = segs.clone();
                let _ = ctx
                    .db
                    .checkpoint_progress(record.id.clone(), downloaded, segs)
                    .await;
                return TransferStop::Completed;
            }
            flush_and_checkpoint_single(ctx, &mut file, record, downloaded, SegmentStatus::Failed)
                .await;
            return TransferStop::Failed(EngineError::RemoteFileChanged {
                reason: format!("server rejected Range bytes={downloaded}- with HTTP 416"),
            });
        }
        if code >= 500 || code == 429 {
            attempt += 1;
            record.retry_count = record.retry_count.saturating_add(1);
            if attempt > ctx.max_retries {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Failed,
                )
                .await;
                return TransferStop::Failed(EngineError::HttpStatus {
                    status: code,
                    url: response.url().to_string(),
                });
            }
            if !sleep_backoff(attempt, 0, &ctx.cancel).await {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Paused,
                )
                .await;
                return TransferStop::Cancelled;
            }
            continue;
        }
        if !response.status().is_success() {
            flush_and_checkpoint_single(ctx, &mut file, record, downloaded, SegmentStatus::Failed)
                .await;
            return TransferStop::Failed(EngineError::HttpStatus {
                status: code,
                url: response.url().to_string(),
            });
        }

        if downloaded > 0 {
            if code != 206 {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Failed,
                )
                .await;
                return TransferStop::Failed(EngineError::RemoteFileChanged {
                    reason: format!(
                        "server returned HTTP {code} instead of 206 Partial Content when resuming at byte {downloaded}"
                    ),
                });
            }
            if !content_range_matches_offset(response.headers(), downloaded) {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Failed,
                )
                .await;
                return TransferStop::Failed(EngineError::RemoteFileChanged {
                    reason: format!("server Content-Range did not start at byte {downloaded}"),
                });
            }
            record.accepts_ranges = true;
        } else if record.total_bytes.is_none() {
            record.total_bytes = response.content_length();
        }

        let mut stream = response.bytes_stream();
        let mut speed = SpeedTracker::new(PROGRESS_TICK);
        let mut last_checkpoint = Instant::now();
        let mut stream_err: Option<EngineError> = None;
        let mut bytes_this_attempt: u64 = 0;

        loop {
            let next_chunk = tokio::select! {
                biased;
                () = ctx.cancel.cancelled() => {
                    flush_and_checkpoint_single(
                        ctx,
                        &mut file,
                        record,
                        downloaded,
                        SegmentStatus::Paused,
                    )
                    .await;
                    return TransferStop::Cancelled;
                }
                item = stream.next() => item,
            };

            let Some(chunk_res) = next_chunk else {
                break;
            };

            let chunk = match chunk_res {
                Ok(c) => c,
                Err(e) => {
                    stream_err = Some(EngineError::Network(e));
                    break;
                }
            };

            if !ctx.global_limiter.acquire(chunk.len(), &ctx.cancel).await
                || !ctx.download_limiter.acquire(chunk.len(), &ctx.cancel).await
            {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Paused,
                )
                .await;
                return TransferStop::Cancelled;
            }

            if let Err(e) = file.write_all(&chunk).await {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Failed,
                )
                .await;
                return TransferStop::Failed(EngineError::Io(e));
            }
            let len = chunk.len() as u64;
            downloaded = downloaded.saturating_add(len);
            bytes_this_attempt = bytes_this_attempt.saturating_add(len);

            if let Some(speed_bps) = speed.record(len) {
                let eta_seconds = compute_eta(downloaded, record.total_bytes, speed_bps);
                let segs = single_segment_snapshot(
                    downloaded,
                    record.total_bytes,
                    SegmentStatus::Active,
                    speed_bps,
                );

                record.downloaded_bytes = downloaded;
                record.speed_bps = speed_bps;
                record.eta_seconds = eta_seconds;
                record.segments = segs.clone();

                let _ = ctx.events.send(EngineEvent::Progress {
                    id: record.id.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes: record.total_bytes,
                    total_bytes_is_estimate: false,
                    fragment_index: None,
                    fragment_count: None,
                    speed_bps,
                    eta_seconds,
                    segments: segs.clone(),
                    torrent_info: None,
                });

                if last_checkpoint.elapsed() >= Duration::from_millis(500) {
                    let _ = ctx
                        .db
                        .checkpoint_progress(record.id.clone(), downloaded, segs)
                        .await;
                    last_checkpoint = Instant::now();
                }
            }
        }

        let truncated = record.total_bytes.is_some_and(|total| downloaded < total);

        if let Some(err) = stream_err.or_else(|| {
            if truncated {
                Some(EngineError::StreamInterrupted(format!(
                    "stream ended early at {downloaded} bytes"
                )))
            } else {
                None
            }
        }) {
            let _ = file.flush().await;
            record.downloaded_bytes = downloaded;
            if bytes_this_attempt > 0 && progress_reconnects < MAX_PROGRESS_RECONNECTS {
                progress_reconnects += 1;
                attempt = 1;
            } else {
                attempt += 1;
            }
            record.retry_count = record.retry_count.saturating_add(1);
            if attempt > ctx.max_retries || (!record.accepts_ranges && downloaded > 0) {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Failed,
                )
                .await;
                return TransferStop::Failed(err);
            }
            warn!(
                download_id = %record.id,
                attempt,
                downloaded,
                error = %err,
                "reconnecting single-stream download after transient interruption"
            );
            if !sleep_backoff(attempt, 0, &ctx.cancel).await {
                flush_and_checkpoint_single(
                    ctx,
                    &mut file,
                    record,
                    downloaded,
                    SegmentStatus::Paused,
                )
                .await;
                return TransferStop::Cancelled;
            }
            continue;
        }

        if let Err(e) = file.flush().await {
            return TransferStop::Failed(EngineError::Io(e));
        }
        if let Err(e) = file.sync_data().await {
            return TransferStop::Failed(EngineError::Io(e));
        }
        drop(file);

        record.downloaded_bytes = downloaded;
        let final_total = record.total_bytes.or(Some(downloaded));
        let segs = single_segment_snapshot(downloaded, final_total, SegmentStatus::Completed, 0);
        record.segments = segs.clone();
        let _ = ctx
            .db
            .checkpoint_progress(record.id.clone(), downloaded, segs)
            .await;

        return TransferStop::Completed;
    }
}

fn single_segment_snapshot(
    downloaded: u64,
    total_bytes: Option<u64>,
    status: SegmentStatus,
    speed_bps: u64,
) -> Vec<SegmentRecord> {
    let Some(total) = total_bytes else {
        return Vec::new();
    };
    if total == 0 {
        return Vec::new();
    }
    vec![SegmentRecord {
        index_num: 0,
        start_byte: 0,
        end_byte: total - 1,
        current_byte: downloaded.min(total),
        status,
        speed_bps,
    }]
}

pub fn compute_eta(downloaded: u64, total: Option<u64>, speed_bps: u64) -> Option<u64> {
    let total_bytes = total?;
    if downloaded >= total_bytes {
        return Some(0);
    }
    if speed_bps == 0 {
        return None;
    }
    Some((total_bytes - downloaded).div_ceil(speed_bps))
}

async fn sleep_backoff(attempt: u32, worker_id: usize, cancel: &CancellationToken) -> bool {
    let exp = 1_u64.checked_shl(attempt.saturating_sub(1).min(5)).unwrap_or(32);
    let base_ms = 120_u64.saturating_mul(exp).min(4_000);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::from(d.subsec_nanos()));
    let jitter_ms = (nanos.wrapping_add((worker_id as u64).wrapping_mul(37))) % 80;
    let delay = Duration::from_millis(base_ms + jitter_ms);

    tokio::select! {
        biased;
        () = cancel.cancelled() => false,
        () = tokio::time::sleep(delay) => true,
    }
}
