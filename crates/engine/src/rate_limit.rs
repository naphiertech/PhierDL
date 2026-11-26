use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

/// Live-adjustable async token-bucket rate limiter shared across segment workers.
pub struct RateLimiter {
    /// Target rate in bytes per second; 0 means unlimited.
    limit_bps: AtomicU64,
    state: Mutex<BucketState>,
}

struct BucketState {
    tokens: f64,
    last_refill: Instant,
}

impl RateLimiter {
    pub fn new(limit_bps: Option<u64>) -> Self {
        let bps = limit_bps.unwrap_or(0);
        Self {
            limit_bps: AtomicU64::new(bps),
            state: Mutex::new(BucketState {
                tokens: initial_burst(bps),
                last_refill: Instant::now(),
            }),
        }
    }

    /// Updates the rate limit immediately without interrupting active transfers.
    pub fn set_limit(&self, limit_bps: Option<u64>) {
        self.limit_bps.store(limit_bps.unwrap_or(0), Ordering::Relaxed);
    }

    /// Acquires permission to transfer `bytes`, sleeping cooperatively if needed.
    /// Returns `false` if cancelled while waiting.
    pub async fn acquire(&self, bytes: usize, cancel: &CancellationToken) -> bool {
        if bytes == 0 {
            return true;
        }

        loop {
            let bps = self.limit_bps.load(Ordering::Relaxed);
            if bps == 0 {
                return true;
            }

            let wait = {
                let mut guard = self.state.lock().await;
                let now = Instant::now();
                let elapsed = now.duration_since(guard.last_refill).as_secs_f64();
                guard.last_refill = now;

                let burst = initial_burst(bps);
                guard.tokens = (guard.tokens + elapsed * (bps as f64)).min(burst);

                let needed = bytes as f64;
                if guard.tokens >= needed {
                    guard.tokens -= needed;
                    None
                } else {
                    let deficit = needed - guard.tokens;
                    guard.tokens = 0.0;
                    // Sleep in bounded slices so live limit increases respond quickly.
                    let secs = (deficit / (bps as f64)).min(0.25);
                    Some(Duration::from_secs_f64(secs.max(0.002)))
                }
            };

            match wait {
                None => return true,
                Some(delay) => {
                    tokio::select! {
                        biased;
                        () = cancel.cancelled() => return false,
                        () = tokio::time::sleep(delay) => {}
                    }
                }
            }
        }
    }
}

fn initial_burst(bps: u64) -> f64 {
    if bps == 0 {
        return 0.0;
    }
    // ~100ms burst window, floored at 16 KiB so individual reads don't fragment unnecessarily.
    ((bps as f64) * 0.1).max(16.0 * 1024.0)
}
