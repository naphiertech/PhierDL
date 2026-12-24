use std::f64::consts::TAU;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use phierdl_engine::{AppSettings, DownloadStatus, EngineEvent};
use serde::{Deserialize, Serialize};
use tracing::warn;

const SAMPLE_RATE: u32 = 22_050;
const CHANNELS: u16 = 1;
const BITS_PER_SAMPLE: u16 = 16;
const CHIME_DEBOUNCE: Duration = Duration::from_millis(400);

static CHIME_PLAY_LOCK: OnceLock<Mutex<Option<(ChimeKind, Instant)>>> = OnceLock::new();

/// Built-in subtle notification chime variants synthesized natively in Rust.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChimeKind {
    Complete,
    Attention,
}

impl ChimeKind {
    pub const fn filename(self) -> &'static str {
        match self {
            Self::Complete => "complete.wav",
            Self::Attention => "attention.wav",
        }
    }
}

/// Routes an [`EngineEvent`] to the appropriate [`ChimeKind`], honoring both the global
/// sound preference and per-event notification toggles.
pub fn chime_for_event(settings: &AppSettings, event: &EngineEvent) -> Option<ChimeKind> {
    if !settings.notification_sounds_enabled {
        return None;
    }

    match event {
        EngineEvent::Completed { .. } if settings.notify_on_complete => Some(ChimeKind::Complete),
        EngineEvent::QueueCompleted { .. } if settings.notify_on_queue_complete => {
            Some(ChimeKind::Complete)
        }
        EngineEvent::StatusChanged {
            status: DownloadStatus::Failed,
            ..
        } if settings.notify_on_failure => Some(ChimeKind::Attention),
        EngineEvent::StatusChanged {
            status: DownloadStatus::NeedsRefresh,
            ..
        } if settings.notify_on_needs_refresh => Some(ChimeKind::Attention),
        _ => None,
    }
}

/// Synthesizes a short, understated 16-bit mono PCM WAV chime completely in memory.
pub fn synthesize_chime_wav(kind: ChimeKind) -> Vec<u8> {
    let samples = match kind {
        ChimeKind::Complete => render_notes(&[
            // Soft ascending two-note chime (E5 -> B5)
            NoteSpec {
                freq_hz: 659.25,
                start_ms: 0,
                duration_ms: 150,
                amplitude: 0.22,
            },
            NoteSpec {
                freq_hz: 987.77,
                start_ms: 95,
                duration_ms: 230,
                amplitude: 0.20,
            },
        ]),
        ChimeKind::Attention => render_notes(&[
            // Understated muted low two-note descending tone (D4 -> A3)
            NoteSpec {
                freq_hz: 293.66,
                start_ms: 0,
                duration_ms: 150,
                amplitude: 0.20,
            },
            NoteSpec {
                freq_hz: 220.00,
                start_ms: 110,
                duration_ms: 240,
                amplitude: 0.18,
            },
        ]),
    };

    encode_pcm_wav(&samples)
}

/// Writes the synthesized WAV buffer atomically to `<data_dir>/sounds/<kind>.wav` if missing or changed.
pub fn ensure_chime_file(data_dir: &Path, kind: ChimeKind) -> std::io::Result<PathBuf> {
    let sounds_dir = data_dir.join("sounds");
    std::fs::create_dir_all(&sounds_dir)?;
    let path = sounds_dir.join(kind.filename());
    let bytes = synthesize_chime_wav(kind);
    let up_to_date = std::fs::read(&path)
        .map(|existing| existing == bytes)
        .unwrap_or(false);
    if !up_to_date {
        let tmp_path = sounds_dir.join(format!("{}.tmp", kind.filename()));
        std::fs::write(&tmp_path, bytes)?;
        std::fs::rename(&tmp_path, &path)?;
    }
    Ok(path)
}

/// Plays a built-in chime asynchronously on Tauri's managed blocking thread pool so audio works
/// safely from any caller thread (including sync commands and tray-minimized background events).
pub fn play_chime_async(data_dir: PathBuf, kind: ChimeKind) {
    drop(tauri::async_runtime::spawn_blocking(move || {
        if let Err(err) = play_chime_serialized(&data_dir, kind) {
            warn!("failed to play notification chime ({kind:?}): {err}");
        }
    }));
}

fn play_chime_serialized(data_dir: &Path, kind: ChimeKind) -> Result<(), String> {
    let lock = CHIME_PLAY_LOCK.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let now = Instant::now();
    if let Some((last_kind, last_at)) = *guard
        && last_kind == kind
        && now.saturating_duration_since(last_at) < CHIME_DEBOUNCE
    {
        return Ok(());
    }
    *guard = Some((kind, now));

    let wav_path = ensure_chime_file(data_dir, kind)
        .map_err(|err| format!("failed to prepare chime wav: {err}"))?;

    #[cfg(target_os = "windows")]
    {
        let res = play_wav_windows(&wav_path);
        *guard = Some((kind, Instant::now()));
        res
    }

    #[cfg(target_os = "macos")]
    {
        let res = play_wav_macos(&wav_path);
        *guard = Some((kind, Instant::now()));
        res
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = wav_path;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn play_wav_macos(wav_path: &Path) -> Result<(), String> {
    let status = std::process::Command::new("/usr/bin/afplay")
        .arg("-v")
        .arg("0.6")
        .arg(wav_path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|err| format!("failed to launch afplay: {err}"))?;
    if !status.success() {
        return Err(format!("afplay exited with status {status}"));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn play_wav_windows(wav_path: &Path) -> Result<(), String> {
    use windows::Foundation::Uri;
    use windows::Media::Core::MediaSource;
    use windows::Media::Playback::MediaPlayer;
    use windows::core::HSTRING;

    let file_url = url::Url::from_file_path(wav_path)
        .map_err(|()| format!("invalid chime path: {}", wav_path.display()))?;
    let uri = Uri::CreateUri(&HSTRING::from(file_url.as_str()))
        .map_err(|err| format!("failed to construct WinRT URI: {err}"))?;
    let source = MediaSource::CreateFromUri(&uri)
        .map_err(|err| format!("failed to load chime media source: {err}"))?;
    let player =
        MediaPlayer::new().map_err(|err| format!("failed to initialize MediaPlayer: {err}"))?;

    let play_res = (|| -> Result<(), String> {
        player
            .SetVolume(0.6)
            .map_err(|err| format!("failed to set chime volume: {err}"))?;
        player
            .SetSource(&source)
            .map_err(|err| format!("failed to bind chime source: {err}"))?;
        player
            .Play()
            .map_err(|err| format!("failed to start chime playback: {err}"))?;
        // Allow cold WinRT Media Foundation startup + ~360ms chime duration to finish cleanly.
        std::thread::sleep(Duration::from_millis(650));
        Ok(())
    })();

    let _ = player.Close();
    let _ = source.Close();
    play_res
}

struct NoteSpec {
    freq_hz: f64,
    start_ms: u32,
    duration_ms: u32,
    amplitude: f64,
}

fn render_notes(notes: &[NoteSpec]) -> Vec<i16> {
    let total_ms = notes
        .iter()
        .map(|n| n.start_ms.saturating_add(n.duration_ms))
        .max()
        .unwrap_or(0);
    let total_samples = ((u64::from(total_ms) * u64::from(SAMPLE_RATE)) / 1000) as usize;
    let mut mix = vec![0.0_f64; total_samples];

    for note in notes {
        let start_idx = ((u64::from(note.start_ms) * u64::from(SAMPLE_RATE)) / 1000) as usize;
        let note_len = ((u64::from(note.duration_ms) * u64::from(SAMPLE_RATE)) / 1000) as usize;
        let attack_samples = (SAMPLE_RATE as f64 * 0.012).max(1.0);

        for offset in 0..note_len {
            let idx = start_idx + offset;
            if idx >= mix.len() {
                break;
            }
            let t = offset as f64 / f64::from(SAMPLE_RATE);
            let progress = offset as f64 / (note_len.max(1) as f64);
            // Smooth 12ms linear attack + gentle exponential decay to prevent clicks.
            let attack = (offset as f64 / attack_samples).min(1.0);
            let decay = (-4.2 * progress).exp();
            let tail_fade = if progress > 0.85 {
                (1.0 - progress) / 0.15
            } else {
                1.0
            };
            let env = attack * decay * tail_fade.max(0.0);
            // Fundamental sine plus very gentle second harmonic for warmth.
            let wave = (TAU * note.freq_hz * t).sin() + 0.12 * (TAU * note.freq_hz * 2.0 * t).sin();
            mix[idx] += wave * note.amplitude * env;
        }
    }

    mix.into_iter()
        .map(|s| (s.clamp(-0.95, 0.95) * f64::from(i16::MAX)) as i16)
        .collect()
}

fn encode_pcm_wav(samples: &[i16]) -> Vec<u8> {
    let data_len = std::mem::size_of_val(samples) as u32;
    let riff_chunk_size = 36_u32.saturating_add(data_len);
    let byte_rate = SAMPLE_RATE * u32::from(CHANNELS) * u32::from(BITS_PER_SAMPLE / 8);
    let block_align = CHANNELS * (BITS_PER_SAMPLE / 8);

    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_chunk_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");

    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16_u32.to_le_bytes()); // PCM fmt chunk size
    out.extend_from_slice(&1_u16.to_le_bytes()); // AudioFormat = PCM
    out.extend_from_slice(&CHANNELS.to_le_bytes());
    out.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&block_align.to_le_bytes());
    out.extend_from_slice(&BITS_PER_SAMPLE.to_le_bytes());

    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for &sample in samples {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use phierdl_engine::{ChecksumStatus, DownloadKind, DownloadRecord};

    use super::*;

    fn sample_record(status: DownloadStatus) -> DownloadRecord {
        DownloadRecord {
            id: "dl-1".to_string(),
            url: "https://example.com/file.zip".to_string(),
            final_url: None,
            filename: "file.zip".to_string(),
            destination_dir: "C:/Downloads".to_string(),
            temp_path: None,
            final_path: None,
            total_bytes: Some(1024),
            downloaded_bytes: 1024,
            speed_bps: 0,
            eta_seconds: None,
            status,
            error_message: None,
            etag: None,
            last_modified: None,
            accepts_ranges: true,
            queue_id: "default".to_string(),
            queue_position: 0,
            category_id: None,
            max_connections: 4,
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
            kind: DownloadKind::Http,
            media_format: None,
            media_format_label: None,
            media_playlist: false,
            torrent_info: None,
            created_at: "2026-11-27T00:00:00Z".to_string(),
            updated_at: "2026-11-27T00:00:00Z".to_string(),
            completed_at: None,
        }
    }

    #[test]
    fn synthesize_complete_and_attention_produce_distinct_valid_wav_buffers() {
        let complete = synthesize_chime_wav(ChimeKind::Complete);
        let attention = synthesize_chime_wav(ChimeKind::Attention);

        for wav in [&complete, &attention] {
            assert!(wav.len() > 44);
            assert_eq!(&wav[0..4], b"RIFF");
            assert_eq!(&wav[8..12], b"WAVE");
            assert_eq!(&wav[12..16], b"fmt ");
            assert_eq!(&wav[36..40], b"data");

            let sample_rate = u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]);
            assert_eq!(sample_rate, SAMPLE_RATE);

            let data_len = u32::from_le_bytes([wav[40], wav[41], wav[42], wav[43]]) as usize;
            assert_eq!(wav.len() - 44, data_len);

            let has_signal = wav[44..]
                .as_chunks::<2>()
                .0
                .iter()
                .any(|&c| i16::from_le_bytes(c).unsigned_abs() > 500);
            assert!(has_signal, "synthesized WAV must contain audible PCM energy");
        }

        assert_ne!(
            complete, attention,
            "complete and attention chimes must sound distinct"
        );
    }

    #[test]
    fn chime_for_event_respects_master_and_per_event_toggles() {
        let mut settings = AppSettings::default_with_dir(Path::new("C:/Downloads"));
        let completed_ev = EngineEvent::Completed {
            download: sample_record(DownloadStatus::Completed),
        };
        let queue_ev = EngineEvent::QueueCompleted {
            queue_id: "default".to_string(),
            queue_name: "Default".to_string(),
        };
        let failed_ev = EngineEvent::StatusChanged {
            id: "dl-1".to_string(),
            status: DownloadStatus::Failed,
            error_message: Some("timeout".to_string()),
            download: sample_record(DownloadStatus::Failed),
        };
        let refresh_ev = EngineEvent::StatusChanged {
            id: "dl-1".to_string(),
            status: DownloadStatus::NeedsRefresh,
            error_message: None,
            download: sample_record(DownloadStatus::NeedsRefresh),
        };
        let progress_ev = EngineEvent::Progress {
            id: "dl-1".to_string(),
            downloaded_bytes: 512,
            total_bytes: Some(1024),
            total_bytes_is_estimate: false,
            fragment_index: None,
            fragment_count: None,
            speed_bps: 100,
            eta_seconds: Some(5),
            segments: Vec::new(),
            torrent_info: None,
        };

        assert_eq!(chime_for_event(&settings, &completed_ev), Some(ChimeKind::Complete));
        assert_eq!(chime_for_event(&settings, &queue_ev), Some(ChimeKind::Complete));
        assert_eq!(chime_for_event(&settings, &failed_ev), Some(ChimeKind::Attention));
        assert_eq!(chime_for_event(&settings, &refresh_ev), Some(ChimeKind::Attention));
        assert_eq!(chime_for_event(&settings, &progress_ev), None);

        settings.notify_on_complete = false;
        assert_eq!(chime_for_event(&settings, &completed_ev), None);
        assert_eq!(chime_for_event(&settings, &queue_ev), Some(ChimeKind::Complete));

        settings.notify_on_failure = false;
        assert_eq!(chime_for_event(&settings, &failed_ev), None);
        assert_eq!(chime_for_event(&settings, &refresh_ev), Some(ChimeKind::Attention));

        settings.notify_on_complete = true;
        settings.notify_on_failure = true;
        settings.notification_sounds_enabled = false;
        assert_eq!(chime_for_event(&settings, &completed_ev), None);
        assert_eq!(chime_for_event(&settings, &queue_ev), None);
        assert_eq!(chime_for_event(&settings, &failed_ev), None);
        assert_eq!(chime_for_event(&settings, &refresh_ev), None);
    }
}
