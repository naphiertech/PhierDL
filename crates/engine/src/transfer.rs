use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, RANGE};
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
const MAX_SEGMENT_RETRIES: u32 = 4;
const SPEED_EMA_ALPHA: f64 = 0.35;

/// Reason a transfer stopped before reaching EOF.
#[derive(Debug)]
pub enum TransferStop {
    Completed,
    Cancelled,
    LinkExpired { status: u16, url: String },
    Failed(EngineError),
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

        // Dynamic work-stealing: find active segment with largest remaining tail > 1 MiB.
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
    let active_workers = Arc::new(AtomicUsize::new(worker_count));
    let worker_cancel = ctx.cancel.child_token();

    // Background telemetry + ~600ms SQLite checkpoint task.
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
                        speed_bps,
                        eta_seconds,
                        segments: segments.clone(),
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
        let w_table = Arc::clone(&table);
        let w_file = pos_file.clone();
        let w_client = ctx.client.clone();
        let w_headers = base_headers.clone();
        let w_url = url.to_string();
        let w_global = Arc::clone(&ctx.global_limiter);
        let w_dl = Arc::clone(&ctx.download_limiter);
        let w_cancel = worker_cancel.clone();
        let w_active = Arc::clone(&active_workers);

        join_set.spawn(async move {
            run_segment_worker(
                worker_id,
                w_url,
                w_client,
                w_headers,
                w_file,
                w_table,
                w_global,
                w_dl,
                w_cancel,
                w_active,
            )
            .await
        });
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
        return TransferStop::Failed(EngineError::Io(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "download stopped before all segments completed",
        )));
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

#[allow(clippy::too_many_arguments)]
async fn run_segment_worker(
    worker_id: usize,
    url: String,
    client: Client,
    base_headers: HeaderMap,
    file: PositionalFile,
    table: Arc<SegmentTable>,
    global_limiter: Arc<RateLimiter>,
    download_limiter: Arc<RateLimiter>,
    cancel: CancellationToken,
    active_workers: Arc<AtomicUsize>,
) -> WorkerOutcome {
    let mut attempt: u32 = 0;

    loop {
        if cancel.is_cancelled() {
            active_workers.fetch_sub(1, Ordering::Relaxed);
            return WorkerOutcome::Done;
        }

        let Some(index_num) = table.claim_or_steal() else {
            active_workers.fetch_sub(1, Ordering::Relaxed);
            return WorkerOutcome::Done;
        };

        let seg_result = download_single_segment(
            &url,
            &client,
            &base_headers,
            &file,
            &table,
            index_num,
            &global_limiter,
            &download_limiter,
            &cancel,
        )
        .await;

        match seg_result {
            SegmentResult::Completed => {
                attempt = 0;
            }
            SegmentResult::Cancelled => {
                table.set_status(index_num, SegmentStatus::Paused);
                active_workers.fetch_sub(1, Ordering::Relaxed);
                return WorkerOutcome::Done;
            }
            SegmentResult::RateLimited { status } => {
                table.set_status(index_num, SegmentStatus::Pending);
                // Scale down worker concurrency if another worker is still active.
                let prev = active_workers.try_update(Ordering::SeqCst, Ordering::SeqCst, |c| {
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
                if attempt > MAX_SEGMENT_RETRIES {
                    table.set_status(index_num, SegmentStatus::Failed);
                    active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Failed(EngineError::HttpStatus { status, url });
                }
                if !sleep_backoff(attempt, worker_id, &cancel).await {
                    table.set_status(index_num, SegmentStatus::Paused);
                    active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Done;
                }
            }
            SegmentResult::LinkExpired { status, url } => {
                table.set_status(index_num, SegmentStatus::Paused);
                active_workers.fetch_sub(1, Ordering::Relaxed);
                return WorkerOutcome::LinkExpired { status, url };
            }
            SegmentResult::Retryable(err) => {
                table.set_status(index_num, SegmentStatus::Pending);
                attempt += 1;
                if attempt > MAX_SEGMENT_RETRIES {
                    table.set_status(index_num, SegmentStatus::Failed);
                    active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Failed(err);
                }
                warn!(worker_id, attempt, error = %err, "retrying segment after transient error");
                if !sleep_backoff(attempt, worker_id, &cancel).await {
                    table.set_status(index_num, SegmentStatus::Paused);
                    active_workers.fetch_sub(1, Ordering::Relaxed);
                    return WorkerOutcome::Done;
                }
            }
            SegmentResult::Fatal(err) => {
                table.set_status(index_num, SegmentStatus::Failed);
                active_workers.fetch_sub(1, Ordering::Relaxed);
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
    Retryable(EngineError),
    Fatal(EngineError),
}

#[allow(clippy::too_many_arguments)]
async fn download_single_segment(
    url: &str,
    client: &Client,
    base_headers: &HeaderMap,
    file: &PositionalFile,
    table: &SegmentTable,
    index_num: u32,
    global_limiter: &RateLimiter,
    download_limiter: &RateLimiter,
    cancel: &CancellationToken,
) -> SegmentResult {
    let Some((start, end)) = table.bounds(index_num) else {
        return SegmentResult::Completed;
    };
    if start > end {
        table.set_status(index_num, SegmentStatus::Completed);
        return SegmentResult::Completed;
    }

    let range_header = format!("bytes={start}-{end}");
    let req_fut = client
        .get(url)
        .headers(base_headers.clone())
        .header(RANGE, range_header)
        .send();

    let resp = tokio::select! {
        biased;
        () = cancel.cancelled() => return SegmentResult::Cancelled,
        res = req_fut => match res {
            Ok(r) => r,
            Err(e) => return SegmentResult::Retryable(EngineError::Network(e)),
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
        return SegmentResult::Retryable(EngineError::HttpStatus {
            status: code,
            url: resp.url().to_string(),
        });
    }
    if code != 206 && !(code == 200 && start == 0) {
        return SegmentResult::Fatal(EngineError::HttpStatus {
            status: code,
            url: resp.url().to_string(),
        });
    }

    let mut stream = resp.bytes_stream();
    let mut window_bytes: u64 = 0;
    let mut last_tick = Instant::now();
    let mut ema_speed: f64 = 0.0;

    loop {
        let Some((cur, cur_end)) = table.bounds(index_num) else {
            return SegmentResult::Completed;
        };
        if cur > cur_end {
            table.set_status(index_num, SegmentStatus::Completed);
            return SegmentResult::Completed;
        }

        let next_chunk = tokio::select! {
            biased;
            () = cancel.cancelled() => return SegmentResult::Cancelled,
            item = stream.next() => item,
        };

        let Some(chunk_res) = next_chunk else {
            let Some((after_cur, after_end)) = table.bounds(index_num) else {
                return SegmentResult::Completed;
            };
            if after_cur > after_end {
                table.set_status(index_num, SegmentStatus::Completed);
                return SegmentResult::Completed;
            }
            return SegmentResult::Retryable(EngineError::Io(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                format!("segment {index_num} stream ended early at byte {after_cur}/{after_end}"),
            )));
        };

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => return SegmentResult::Retryable(EngineError::Network(e)),
        };

        // Re-check bounds right before write in case a peer worker just stole our upper tail.
        let Some((write_offset, latest_end)) = table.bounds(index_num) else {
            return SegmentResult::Completed;
        };
        if write_offset > latest_end {
            table.set_status(index_num, SegmentStatus::Completed);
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

        if !global_limiter.acquire(len, cancel).await
            || !download_limiter.acquire(len, cancel).await
        {
            return SegmentResult::Cancelled;
        }

        if let Err(err) = file.write_all_at(write_offset, to_write).await {
            return SegmentResult::Fatal(err);
        }

        window_bytes = window_bytes.saturating_add(len as u64);
        let elapsed = last_tick.elapsed();
        let speed_bps = if elapsed >= Duration::from_millis(120) {
            let instant_bps = (window_bytes as f64) / elapsed.as_secs_f64().max(0.001);
            ema_speed = if ema_speed <= 0.0 {
                instant_bps
            } else {
                SPEED_EMA_ALPHA * instant_bps + (1.0 - SPEED_EMA_ALPHA) * ema_speed
            };
            window_bytes = 0;
            last_tick = Instant::now();
            ema_speed.round().max(0.0) as u64
        } else {
            ema_speed.round().max(0.0) as u64
        };

        if table.advance(index_num, len as u64, speed_bps) {
            return SegmentResult::Completed;
        }
    }
}

/// Runs a single-stream transfer (when Range is unavailable, size is unknown, or file < 2 MiB)
/// with live rate-limiting, cancellation, retry backoff, and optional Range resume for small Range-capable files.
pub async fn run_single_stream(
    ctx: &TransferContext,
    url: &str,
    temp_path: &Path,
    open_get_response: Option<Response>,
    resume: bool,
    record: &mut DownloadRecord,
) -> TransferStop {
    let mut attempt: u32 = 0;
    let mut initial_resp = open_get_response;

    let mut downloaded = if resume && record.accepts_ranges && record.downloaded_bytes > 0 {
        record.downloaded_bytes
    } else {
        0
    };

    let mut file = match if downloaded > 0 {
        tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(false)
            .open(temp_path)
            .await
    } else {
        File::create(temp_path).await
    } {
        Ok(f) => f,
        Err(e) => return TransferStop::Failed(EngineError::Io(e)),
    };

    if downloaded > 0 {
        use tokio::io::AsyncSeekExt;
        if let Err(e) = file.seek(std::io::SeekFrom::Start(downloaded)).await {
            return TransferStop::Failed(EngineError::Io(e));
        }
    }

    loop {
        if ctx.cancel.is_cancelled() {
            let _ = file.flush().await;
            record.downloaded_bytes = downloaded;
            return TransferStop::Cancelled;
        }

        let response = match initial_resp.take() {
            Some(resp) if downloaded == 0 => resp,
            _ => {
                let header_map = match build_header_map(&record.headers) {
                    Ok(h) => h,
                    Err(err) => return TransferStop::Failed(err),
                };
                let mut req = ctx.client.get(url).headers(header_map);
                if downloaded > 0 && record.accepts_ranges {
                    req = req.header(RANGE, format!("bytes={downloaded}-"));
                }
                let sent = tokio::select! {
                    biased;
                    () = ctx.cancel.cancelled() => {
                        record.downloaded_bytes = downloaded;
                        return TransferStop::Cancelled;
                    }
                    res = req.send() => res,
                };
                match sent {
                    Ok(r) => r,
                    Err(e) => {
                        attempt += 1;
                        if attempt > MAX_SEGMENT_RETRIES {
                            return TransferStop::Failed(EngineError::Network(e));
                        }
                        if !sleep_backoff(attempt, 0, &ctx.cancel).await {
                            record.downloaded_bytes = downloaded;
                            return TransferStop::Cancelled;
                        }
                        continue;
                    }
                }
            }
        };

        let code = response.status().as_u16();
        if matches!(code, 401 | 403 | 410) {
            record.downloaded_bytes = downloaded;
            return TransferStop::LinkExpired {
                status: code,
                url: response.url().to_string(),
            };
        }
        if code >= 500 || code == 429 {
            attempt += 1;
            if attempt > MAX_SEGMENT_RETRIES {
                return TransferStop::Failed(EngineError::HttpStatus {
                    status: code,
                    url: response.url().to_string(),
                });
            }
            if !sleep_backoff(attempt, 0, &ctx.cancel).await {
                record.downloaded_bytes = downloaded;
                return TransferStop::Cancelled;
            }
            continue;
        }
        if !response.status().is_success() {
            return TransferStop::Failed(EngineError::HttpStatus {
                status: code,
                url: response.url().to_string(),
            });
        }

        if record.total_bytes.is_none() && downloaded == 0 {
            record.total_bytes = response.content_length();
        }

        let mut stream = response.bytes_stream();
        let mut window_bytes: u64 = 0;
        let mut last_tick = Instant::now();
        let mut last_checkpoint = Instant::now();
        let mut ema_speed: f64 = 0.0;
        let mut stream_err: Option<EngineError> = None;

        loop {
            let next_chunk = tokio::select! {
                biased;
                () = ctx.cancel.cancelled() => {
                    let _ = file.flush().await;
                    record.downloaded_bytes = downloaded;
                    let segs = single_segment_snapshot(downloaded, record.total_bytes, SegmentStatus::Paused, 0);
                    record.segments = segs.clone();
                    let _ = ctx.db.checkpoint_progress(record.id.clone(), downloaded, segs).await;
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
                let _ = file.flush().await;
                record.downloaded_bytes = downloaded;
                let segs =
                    single_segment_snapshot(downloaded, record.total_bytes, SegmentStatus::Paused, 0);
                record.segments = segs.clone();
                let _ = ctx
                    .db
                    .checkpoint_progress(record.id.clone(), downloaded, segs)
                    .await;
                return TransferStop::Cancelled;
            }

            if let Err(e) = file.write_all(&chunk).await {
                return TransferStop::Failed(EngineError::Io(e));
            }
            let len = chunk.len() as u64;
            downloaded = downloaded.saturating_add(len);
            window_bytes = window_bytes.saturating_add(len);

            let elapsed = last_tick.elapsed();
            if elapsed >= PROGRESS_TICK {
                let instant_bps = (window_bytes as f64) / elapsed.as_secs_f64().max(0.001);
                ema_speed = if ema_speed <= 0.0 {
                    instant_bps
                } else {
                    SPEED_EMA_ALPHA * instant_bps + (1.0 - SPEED_EMA_ALPHA) * ema_speed
                };
                let speed_bps = ema_speed.round().max(0.0) as u64;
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
                    speed_bps,
                    eta_seconds,
                    segments: segs.clone(),
                });

                if last_checkpoint.elapsed() >= Duration::from_millis(500) {
                    let _ = ctx
                        .db
                        .checkpoint_progress(record.id.clone(), downloaded, segs)
                        .await;
                    last_checkpoint = Instant::now();
                }

                window_bytes = 0;
                last_tick = Instant::now();
            }
        }

        let truncated = record
            .total_bytes
            .is_some_and(|total| downloaded < total);

        if let Some(err) = stream_err.or_else(|| {
            if truncated {
                Some(EngineError::Io(std::io::Error::new(
                    std::io::ErrorKind::UnexpectedEof,
                    format!("stream ended early at {downloaded} bytes"),
                )))
            } else {
                None
            }
        }) {
            let _ = file.flush().await;
            record.downloaded_bytes = downloaded;
            attempt += 1;
            if attempt > MAX_SEGMENT_RETRIES || (!record.accepts_ranges && downloaded > 0) {
                return TransferStop::Failed(err);
            }
            if !sleep_backoff(attempt, 0, &ctx.cancel).await {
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
    // Lightweight jitter without extra RNG dependencies.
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
