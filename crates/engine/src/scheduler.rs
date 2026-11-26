use chrono::{DateTime, Datelike, Local, NaiveTime};

use crate::error::EngineError;
use crate::model::QueueRecord;

/// Injectable clock interface allowing deterministic schedule testing.
pub trait Clock: Send + Sync {
    fn now_local(&self) -> DateTime<Local>;
}

/// Default production clock backed by the OS local time.
#[derive(Debug, Default)]
pub struct SystemClock;

impl Clock for SystemClock {
    fn now_local(&self) -> DateTime<Local> {
        Local::now()
    }
}

/// Parses a 24-hour `HH:MM` schedule time string.
pub fn parse_hhmm(raw: &str) -> Result<NaiveTime, EngineError> {
    let trimmed = raw.trim();
    NaiveTime::parse_from_str(trimmed, "%H:%M").map_err(|_| {
        EngineError::InvalidSchedule(format!(
            "time '{trimmed}' must be in 24-hour HH:MM format"
        ))
    })
}

/// Validates schedule fields before persisting a queue.
pub fn validate_schedule(
    enabled: bool,
    start: Option<&str>,
    stop: Option<&str>,
    days_mask: u8,
) -> Result<(), EngineError> {
    if days_mask > 0b0111_1111 {
        return Err(EngineError::InvalidSchedule(
            "schedule days mask must use only bits 0..6 (Mon..Sun)".to_string(),
        ));
    }
    if let Some(s) = start {
        let _ = parse_hhmm(s)?;
    }
    if let Some(e) = stop {
        let _ = parse_hhmm(e)?;
    }
    if enabled {
        let s = start
            .map(parse_hhmm)
            .transpose()?
            .ok_or_else(|| EngineError::InvalidSchedule("start time is required".to_string()))?;
        let e = stop
            .map(parse_hhmm)
            .transpose()?
            .ok_or_else(|| EngineError::InvalidSchedule("stop time is required".to_string()))?;
        if s == e {
            return Err(EngineError::InvalidSchedule(
                "start and stop times cannot be identical".to_string(),
            ));
        }
    }
    Ok(())
}

/// Evaluates whether a queue's schedule window is currently open at `now`.
/// Returns `true` when scheduling is disabled.
pub fn is_within_schedule(queue: &QueueRecord, now: DateTime<Local>) -> bool {
    if !queue.schedule_enabled {
        return true;
    }
    let (Some(start_raw), Some(stop_raw)) = (
        queue.schedule_start_time.as_deref(),
        queue.schedule_stop_time.as_deref(),
    ) else {
        return true;
    };
    let (Ok(start), Ok(stop)) = (parse_hhmm(start_raw), parse_hhmm(stop_raw)) else {
        return true;
    };

    let mask = if queue.schedule_days_mask == 0 {
        0b0111_1111
    } else {
        queue.schedule_days_mask
    };

    let current_time = now.time();
    let today_idx = now.weekday().num_days_from_monday(); // 0=Mon..6=Sun
    let today_bit = 1u8 << today_idx;

    if start < stop {
        // Same-day window, e.g. 09:00..17:00
        (mask & today_bit) != 0 && current_time >= start && current_time < stop
    } else {
        // Overnight window wrapping midnight, e.g. 22:00..06:00
        if current_time >= start {
            (mask & today_bit) != 0
        } else if current_time < stop {
            let yesterday_idx = (today_idx + 6) % 7;
            let yesterday_bit = 1u8 << yesterday_idx;
            (mask & yesterday_bit) != 0
        } else {
            false
        }
    }
}
