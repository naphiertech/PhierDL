use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// Lifecycle state of a download.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Queued,
    Probing,
    Downloading,
    Seeding,
    Paused,
    NeedsRefresh,
    Verifying,
    Completed,
    Failed,
    Cancelled,
}

impl DownloadStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Probing => "probing",
            Self::Downloading => "downloading",
            Self::Seeding => "seeding",
            Self::Paused => "paused",
            Self::NeedsRefresh => "needs_refresh",
            Self::Verifying => "verifying",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "queued" => Some(Self::Queued),
            "probing" => Some(Self::Probing),
            "downloading" => Some(Self::Downloading),
            "seeding" => Some(Self::Seeding),
            "paused" => Some(Self::Paused),
            "needs_refresh" => Some(Self::NeedsRefresh),
            "verifying" => Some(Self::Verifying),
            "completed" => Some(Self::Completed),
            "failed" => Some(Self::Failed),
            "cancelled" => Some(Self::Cancelled),
            _ => None,
        }
    }

    /// Strict state-transition table enforced on every status update.
    pub const fn can_transition_to(self, next: Self) -> bool {
        use DownloadStatus::*;
        matches!(
            (self, next),
            (Queued, Probing | Paused | Cancelled | Failed)
                | (Probing, Downloading | Paused | NeedsRefresh | Failed | Cancelled)
                | (
                    Downloading,
                    Verifying | Seeding | Completed | Paused | NeedsRefresh | Failed | Cancelled
                )
                | (Seeding, Completed | Paused | Cancelled | Failed)
                | (Paused, Queued | Probing | Downloading | Seeding | Cancelled | Failed)
                | (NeedsRefresh, Queued | Probing | Cancelled)
                | (Verifying, Downloading | Seeding | Completed | Failed | Paused | Cancelled)
                | (Failed, Queued | Probing | Cancelled)
                | (Completed, Queued | Seeding | Verifying)
                | (Cancelled, Queued)
        )
    }
}

/// Lifecycle state of an individual HTTP Range segment.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SegmentStatus {
    Pending,
    Active,
    Paused,
    Completed,
    Failed,
}

impl SegmentStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Active => "active",
            Self::Paused => "paused",
            Self::Completed => "completed",
            Self::Failed => "failed",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "pending" => Some(Self::Pending),
            "active" => Some(Self::Active),
            "paused" => Some(Self::Paused),
            "completed" => Some(Self::Completed),
            "failed" => Some(Self::Failed),
            _ => None,
        }
    }
}

/// Persisted and live progress state for one segment of a download.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentRecord {
    pub index_num: u32,
    pub start_byte: u64,
    /// Inclusive end byte offset.
    pub end_byte: u64,
    /// Next byte offset to download (`end_byte + 1` once completed).
    pub current_byte: u64,
    pub status: SegmentStatus,
    pub speed_bps: u64,
}

impl SegmentRecord {
    pub const fn downloaded_bytes(&self) -> u64 {
        self.current_byte.saturating_sub(self.start_byte)
    }

    pub const fn remaining_bytes(&self) -> u64 {
        self.end_byte
            .saturating_add(1)
            .saturating_sub(self.current_byte)
    }

    pub const fn is_done(&self) -> bool {
        self.current_byte > self.end_byte
    }
}

/// Supported file integrity hash algorithms.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChecksumAlgorithm {
    Sha256,
    Sha512,
    Md5,
    Sha1,
}

impl ChecksumAlgorithm {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Sha256 => "sha256",
            Self::Sha512 => "sha512",
            Self::Md5 => "md5",
            Self::Sha1 => "sha1",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "sha256" | "sha-256" => Some(Self::Sha256),
            "sha512" | "sha-512" => Some(Self::Sha512),
            "md5" => Some(Self::Md5),
            "sha1" | "sha-1" => Some(Self::Sha1),
            _ => None,
        }
    }

    pub const fn hex_len(self) -> usize {
        match self {
            Self::Md5 => 32,
            Self::Sha1 => 40,
            Self::Sha256 => 64,
            Self::Sha512 => 128,
        }
    }

    pub const fn detect_from_hex_len(len: usize) -> Option<Self> {
        match len {
            32 => Some(Self::Md5),
            40 => Some(Self::Sha1),
            64 => Some(Self::Sha256),
            128 => Some(Self::Sha512),
            _ => None,
        }
    }
}

/// Verification outcome for a download's checksum.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChecksumStatus {
    Unverified,
    Verifying,
    Verified,
    Mismatch,
}

impl ChecksumStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Unverified => "unverified",
            Self::Verifying => "verifying",
            Self::Verified => "verified",
            Self::Mismatch => "mismatch",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "unverified" => Some(Self::Unverified),
            "verifying" => Some(Self::Verifying),
            "verified" => Some(Self::Verified),
            "mismatch" => Some(Self::Mismatch),
            _ => None,
        }
    }
}

/// Policy applied when a target download destination path already exists on disk.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DuplicatePolicy {
    #[default]
    AutoRename,
    Overwrite,
    Prompt,
}

impl DuplicatePolicy {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::AutoRename => "auto_rename",
            Self::Overwrite => "overwrite",
            Self::Prompt => "prompt",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "auto_rename" => Some(Self::AutoRename),
            "overwrite" => Some(Self::Overwrite),
            "prompt" => Some(Self::Prompt),
            _ => None,
        }
    }
}

/// UI theme preference persisted in SQLite settings.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
    System,
}

impl ThemeMode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Light => "light",
            Self::Dark => "dark",
            Self::System => "system",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "light" => Some(Self::Light),
            "dark" => Some(Self::Dark),
            "system" => Some(Self::System),
            _ => None,
        }
    }
}

/// Application preferences persisted in the SQLite `settings` table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub default_download_dir: String,
    pub default_max_connections: u32,
    pub max_retries: u32,
    pub auto_resume_on_startup: bool,
    pub auto_categorize: bool,
    pub duplicate_policy: DuplicatePolicy,
    pub theme_mode: ThemeMode,
    /// Either `"monochrome"` or a `#RRGGBB` hex color string.
    pub accent_color: String,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default = "default_true")]
    pub tray_release_webview: bool,
    #[serde(default)]
    pub launch_on_startup: bool,
    #[serde(default = "default_true")]
    pub notify_on_complete: bool,
    #[serde(default = "default_true")]
    pub notify_on_failure: bool,
    #[serde(default = "default_true")]
    pub notify_on_needs_refresh: bool,
    #[serde(default = "default_true")]
    pub notify_on_queue_complete: bool,
    #[serde(default = "default_true")]
    pub notify_on_browser_start: bool,
    #[serde(default = "default_true")]
    pub notification_sounds_enabled: bool,
    #[serde(default)]
    pub auto_start_browser_downloads: bool,
    #[serde(default)]
    pub clipboard_monitor_enabled: bool,
    #[serde(default = "default_loopback_port")]
    pub loopback_port: u16,
    #[serde(default)]
    pub loopback_auth_token: String,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    #[serde(default = "default_true")]
    pub torrent_dht_enabled: bool,
    #[serde(default)]
    pub torrent_seed_on_complete: bool,
    /// Target share ratio percentage before stopping seeding (`0` = unlimited, `100` = 1.0x, `200` = 2.0x).
    #[serde(default = "default_seed_ratio_percent")]
    pub torrent_max_seed_ratio_percent: u32,
    /// Global torrent upload speed limit in bytes/sec (`0` = unlimited).
    #[serde(default)]
    pub torrent_upload_limit_bps: u64,
    /// Incoming BitTorrent TCP/uTP listen port (`0` = automatic).
    #[serde(default)]
    pub torrent_listen_port: u16,
}

pub const DEFAULT_LOOPBACK_PORT: u16 = 47832;

const fn default_true() -> bool {
    true
}

const fn default_seed_ratio_percent() -> u32 {
    100
}

const fn default_loopback_port() -> u16 {
    DEFAULT_LOOPBACK_PORT
}

impl AppSettings {
    pub fn default_with_dir(dir: &std::path::Path) -> Self {
        Self {
            default_download_dir: dir.to_string_lossy().into_owned(),
            default_max_connections: 1,
            max_retries: 4,
            auto_resume_on_startup: false,
            auto_categorize: true,
            duplicate_policy: DuplicatePolicy::AutoRename,
            theme_mode: ThemeMode::Light,
            accent_color: "monochrome".to_string(),
            close_to_tray: true,
            tray_release_webview: true,
            launch_on_startup: false,
            notify_on_complete: true,
            notify_on_failure: true,
            notify_on_needs_refresh: true,
            notify_on_queue_complete: true,
            notify_on_browser_start: true,
            notification_sounds_enabled: true,
            auto_start_browser_downloads: false,
            clipboard_monitor_enabled: false,
            loopback_port: DEFAULT_LOOPBACK_PORT,
            loopback_auth_token: String::new(),
            auto_check_updates: true,
            torrent_dht_enabled: true,
            torrent_seed_on_complete: false,
            torrent_max_seed_ratio_percent: 100,
            torrent_upload_limit_bps: 0,
            torrent_listen_port: 0,
        }
    }
}

/// Named download queue with concurrency limit and optional recurring schedule window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueRecord {
    pub id: String,
    pub name: String,
    pub max_concurrent: u32,
    pub schedule_enabled: bool,
    pub schedule_start_time: Option<String>,
    pub schedule_stop_time: Option<String>,
    /// Bitmask: bit 0 = Monday .. bit 6 = Sunday. 0 means every day.
    pub schedule_days_mask: u8,
    pub is_default: bool,
    /// Runtime manual-pause state (true when paused via `pause_queue`, cleared on `start_queue` / `resume_all`).
    #[serde(default)]
    pub is_paused: bool,
    pub created_at: String,
}

/// Parameters for creating a custom named queue.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateQueueRequest {
    pub name: String,
    pub max_concurrent: Option<u32>,
    #[serde(default)]
    pub schedule_enabled: bool,
    pub schedule_start_time: Option<String>,
    pub schedule_stop_time: Option<String>,
    #[serde(default)]
    pub schedule_days_mask: u8,
}

/// Parameters for updating an existing queue's name, concurrency, or schedule.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateQueueRequest {
    pub name: Option<String>,
    pub max_concurrent: Option<u32>,
    pub schedule_enabled: Option<bool>,
    pub schedule_start_time: Option<String>,
    pub schedule_stop_time: Option<String>,
    pub schedule_days_mask: Option<u8>,
}

/// Extension-based file category persisted in SQLite.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRecord {
    pub id: String,
    pub name: String,
    pub extensions: Vec<String>,
    pub destination_dir: Option<String>,
    pub is_builtin: bool,
    pub sort_order: i32,
}

/// Parameters for editing a category's extension rules and destination folder.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCategoryRequest {
    pub extensions: Vec<String>,
    pub destination_dir: Option<String>,
}

/// Filter parameters for querying persisted download history.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadFilter {
    pub status: Option<String>,
    pub queue_id: Option<String>,
    pub category_id: Option<String>,
    pub search: Option<String>,
}

/// Transfer mechanism used by a download item (`http` direct multi-segment, `media` via `yt-dlp`, or `torrent` via BitTorrent).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadKind {
    #[default]
    Http,
    Media,
    Torrent,
}

impl DownloadKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Http => "http",
            Self::Media => "media",
            Self::Torrent => "torrent",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "http" => Some(Self::Http),
            "media" => Some(Self::Media),
            "torrent" => Some(Self::Torrent),
            _ => None,
        }
    }
}

/// One file inside a single-file or multi-file BitTorrent download.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentFileEntry {
    pub index: usize,
    pub path: String,
    pub length: u64,
    #[serde(default)]
    pub downloaded_bytes: u64,
    #[serde(default = "default_true")]
    pub selected: bool,
}

/// Resolved metadata preview returned when probing a `.torrent` file, `.torrent` URL, or `magnet:` URI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentProbeResult {
    pub info_hash: String,
    pub name: String,
    pub total_bytes: u64,
    pub is_private: bool,
    pub trackers: Vec<String>,
    pub files: Vec<TorrentFileEntry>,
    /// Base64-encoded `.torrent` metainfo bytes when available so submitting skips re-fetching metadata.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub torrent_bytes_b64: Option<String>,
}

/// Persisted and live BitTorrent swarm/file telemetry attached to `DownloadKind::Torrent` records.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentInfo {
    pub info_hash: String,
    #[serde(default)]
    pub upload_speed_bps: u64,
    #[serde(default)]
    pub uploaded_bytes: u64,
    #[serde(default)]
    pub peers_connected: u32,
    #[serde(default)]
    pub seeders_connected: u32,
    #[serde(default)]
    pub peers_seen: u32,
    #[serde(default)]
    pub share_ratio: f64,
    #[serde(default)]
    pub is_private: bool,
    #[serde(default)]
    pub files: Vec<TorrentFileEntry>,
}

/// Quality/container presets supported by PhierDL's managed `yt-dlp` runner.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaFormatPreset {
    #[default]
    BestMp4,
    Video1080p,
    Video720p,
    Video480p,
    AudioMp3,
    AudioM4a,
}

impl MediaFormatPreset {
    pub const ALL: [Self; 6] = [
        Self::BestMp4,
        Self::Video1080p,
        Self::Video720p,
        Self::Video480p,
        Self::AudioMp3,
        Self::AudioM4a,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::BestMp4 => "best_mp4",
            Self::Video1080p => "video_1080p",
            Self::Video720p => "video_720p",
            Self::Video480p => "video_480p",
            Self::AudioMp3 => "audio_mp3",
            Self::AudioM4a => "audio_m4a",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "best_mp4" => Some(Self::BestMp4),
            "video_1080p" => Some(Self::Video1080p),
            "video_720p" => Some(Self::Video720p),
            "video_480p" => Some(Self::Video480p),
            "audio_mp3" => Some(Self::AudioMp3),
            "audio_m4a" => Some(Self::AudioM4a),
            _ => None,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::BestMp4 => "Best Video (MP4)",
            Self::Video1080p => "1080p (MP4)",
            Self::Video720p => "720p (MP4)",
            Self::Video480p => "480p (MP4)",
            Self::AudioMp3 => "Audio Only (MP3)",
            Self::AudioM4a => "Audio Only (M4A)",
        }
    }

    pub const fn resolution_label(self) -> Option<&'static str> {
        match self {
            Self::BestMp4 => Some("Best"),
            Self::Video1080p => Some("1080p"),
            Self::Video720p => Some("720p"),
            Self::Video480p => Some("480p"),
            Self::AudioMp3 | Self::AudioM4a => None,
        }
    }

    pub const fn max_height(self) -> Option<u32> {
        match self {
            Self::Video1080p => Some(1080),
            Self::Video720p => Some(720),
            Self::Video480p => Some(480),
            Self::BestMp4 | Self::AudioMp3 | Self::AudioM4a => None,
        }
    }

    pub const fn is_audio_only(self) -> bool {
        matches!(self, Self::AudioMp3 | Self::AudioM4a)
    }

    pub const fn output_ext(self) -> &'static str {
        match self {
            Self::BestMp4 | Self::Video1080p | Self::Video720p | Self::Video480p => "mp4",
            Self::AudioMp3 => "mp3",
            Self::AudioM4a => "m4a",
        }
    }

    pub const fn format_selector(self) -> &'static str {
        match self {
            Self::BestMp4 | Self::Video1080p | Self::Video720p | Self::Video480p => "bv*+ba/b",
            Self::AudioMp3 | Self::AudioM4a => "bestaudio/best",
        }
    }

    /// `yt-dlp` format-sort (`-S`) expression preferring MP4/M4A and resolution-aware caps.
    /// Using `res:<N>` compares `min(width, height)` so portrait Reels/Shorts/TikToks (`1080x1920`)
    /// and streams lacking explicit height metadata fall back cleanly instead of failing.
    pub const fn format_sort(self) -> Option<&'static str> {
        match self {
            Self::BestMp4 => Some("ext:mp4:m4a"),
            Self::Video1080p => Some("res:1080,ext:mp4:m4a"),
            Self::Video720p => Some("res:720,ext:mp4:m4a"),
            Self::Video480p => Some("res:480,ext:mp4:m4a"),
            Self::AudioMp3 | Self::AudioM4a => None,
        }
    }
}

/// External sidecar tools managed or detected by PhierDL for media-site downloads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaToolKind {
    YtDlp,
    Ffmpeg,
    Deno,
}

impl MediaToolKind {
    pub const fn display_name(self) -> &'static str {
        match self {
            Self::YtDlp => "yt-dlp",
            Self::Ffmpeg => "ffmpeg",
            Self::Deno => "deno",
        }
    }

    pub const fn executable_name(self) -> &'static str {
        #[cfg(target_os = "windows")]
        match self {
            Self::YtDlp => "yt-dlp.exe",
            Self::Ffmpeg => "ffmpeg.exe",
            Self::Deno => "deno.exe",
        }
        #[cfg(not(target_os = "windows"))]
        match self {
            Self::YtDlp => "yt-dlp",
            Self::Ffmpeg => "ffmpeg",
            Self::Deno => "deno",
        }
    }
}

/// Where a resolved media tool binary was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolSource {
    Managed,
    System,
    Missing,
}

/// Detection status for a single media tool (`yt-dlp`, `ffmpeg`, or `deno`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaToolInfo {
    pub tool: MediaToolKind,
    pub installed: bool,
    pub source: ToolSource,
    pub path: Option<String>,
    pub version: Option<String>,
    #[serde(default)]
    pub latest_version: Option<String>,
    #[serde(default)]
    pub update_available: Option<bool>,
}

/// Combined status snapshot of managed/system media tools.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaToolsStatus {
    pub managed_bin_dir: String,
    pub yt_dlp: MediaToolInfo,
    pub ffmpeg: MediaToolInfo,
    pub deno: MediaToolInfo,
}

/// One selectable format preset returned by media URL probing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFormatOption {
    pub preset: MediaFormatPreset,
    pub label: String,
    pub resolution: Option<String>,
    pub ext: String,
    pub audio_only: bool,
    pub filesize_approx: Option<u64>,
}

/// Probed metadata and selectable quality presets for a video/audio page URL.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbeResult {
    pub url: String,
    pub title: String,
    pub uploader: Option<String>,
    pub duration_seconds: Option<u64>,
    pub thumbnail: Option<String>,
    pub is_playlist: bool,
    pub playlist_count: Option<u32>,
    pub formats: Vec<MediaFormatOption>,
}

/// Injectable tool resolution and download mirror configuration (enables offline testing).
#[derive(Debug, Clone, Default)]
pub struct ToolConfig {
    pub managed_bin_dir: Option<PathBuf>,
    pub yt_dlp_override_path: Option<PathBuf>,
    pub ffmpeg_override_path: Option<PathBuf>,
    pub deno_override_path: Option<PathBuf>,
    pub search_system_path: Option<bool>,
    /// Optional explicit system PATH directories (replaces reading host `PATH` in tests).
    pub system_path_dirs: Option<Vec<PathBuf>>,
    pub yt_dlp_download_url: Option<String>,
    pub ffmpeg_download_url: Option<String>,
    pub deno_download_url: Option<String>,
}

/// Configuration used to initialize a [`crate::DownloadEngine`].
#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub db_path: PathBuf,
    pub default_download_dir: PathBuf,
}

/// Parameters for enqueuing a new HTTP/HTTPS or media (`yt-dlp`) download.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddDownloadRequest {
    pub url: String,
    pub filename: Option<String>,
    pub destination_dir: Option<PathBuf>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    pub max_connections: Option<u32>,
    pub speed_limit_bps: Option<u64>,
    pub expected_checksum: Option<String>,
    pub expected_checksum_algo: Option<ChecksumAlgorithm>,
    pub queue_id: Option<String>,
    pub category_id: Option<String>,
    pub duplicate_policy: Option<DuplicatePolicy>,
    #[serde(default)]
    pub kind: DownloadKind,
    pub media_format: Option<MediaFormatPreset>,
    pub media_format_label: Option<String>,
    #[serde(default)]
    pub media_playlist: bool,
    /// Optional base64-encoded `.torrent` metainfo bytes (local file picker, drag-and-drop, or pre-probed magnet).
    #[serde(default)]
    pub torrent_bytes_b64: Option<String>,
    /// Optional subset of 0-based file indices to download for a torrent (`None` = all files).
    #[serde(default)]
    pub torrent_selected_files: Option<Vec<usize>>,
}

/// Parameters for importing an already-downloaded local file (e.g., browser `blob:` / `data:` capture)
/// into PhierDL's categorized download library and history.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportLocalFileRequest {
    pub source_path: PathBuf,
    pub url: String,
    pub filename: String,
    pub destination_dir: Option<PathBuf>,
    pub queue_id: Option<String>,
    pub category_id: Option<String>,
    pub duplicate_policy: Option<DuplicatePolicy>,
    pub expected_checksum: Option<String>,
    pub expected_checksum_algo: Option<ChecksumAlgorithm>,
}

/// Updated URL and/or request headers used to resume a `NeedsRefresh` download.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshLinkRequest {
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
}

/// Global live-adjustable speed limit configuration.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSpeedLimit {
    pub enabled: bool,
    pub limit_bps: u64,
}

/// Metadata resolved during the HTTP probe phase.
#[derive(Debug, Clone)]
pub struct ProbeMetadata {
    pub final_url: String,
    pub filename: String,
    pub total_bytes: Option<u64>,
    pub accepts_ranges: bool,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub server_digest: Option<(ChecksumAlgorithm, String)>,
}

/// Persisted snapshot of a download item exposed across engine and IPC boundaries.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRecord {
    pub id: String,
    pub url: String,
    pub final_url: Option<String>,
    pub filename: String,
    pub destination_dir: String,
    pub temp_path: Option<String>,
    pub final_path: Option<String>,
    pub total_bytes: Option<u64>,
    pub downloaded_bytes: u64,
    pub speed_bps: u64,
    pub eta_seconds: Option<u64>,
    pub status: DownloadStatus,
    pub error_message: Option<String>,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub accepts_ranges: bool,
    pub queue_id: String,
    pub queue_position: i64,
    pub category_id: Option<String>,
    pub max_connections: u32,
    pub speed_limit_bps: Option<u64>,
    pub headers: BTreeMap<String, String>,
    pub expected_checksum_algo: Option<ChecksumAlgorithm>,
    pub expected_checksum_hex: Option<String>,
    pub computed_checksum_algo: Option<ChecksumAlgorithm>,
    pub computed_checksum_hex: Option<String>,
    pub checksum_status: ChecksumStatus,
    pub retry_count: u32,
    pub segments: Vec<SegmentRecord>,
    pub file_missing: bool,
    #[serde(default)]
    pub kind: DownloadKind,
    pub media_format: Option<MediaFormatPreset>,
    pub media_format_label: Option<String>,
    #[serde(default)]
    pub media_playlist: bool,
    #[serde(default)]
    pub torrent_info: Option<TorrentInfo>,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
}

/// Events broadcast by [`crate::DownloadEngine`] for live UI/shell updates.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EngineEvent {
    Added {
        download: DownloadRecord,
    },
    StatusChanged {
        id: String,
        status: DownloadStatus,
        #[serde(rename = "errorMessage")]
        error_message: Option<String>,
        download: DownloadRecord,
    },
    Progress {
        id: String,
        #[serde(rename = "downloadedBytes")]
        downloaded_bytes: u64,
        #[serde(rename = "totalBytes")]
        total_bytes: Option<u64>,
        #[serde(default, rename = "totalBytesIsEstimate")]
        total_bytes_is_estimate: bool,
        #[serde(default, rename = "fragmentIndex")]
        fragment_index: Option<u32>,
        #[serde(default, rename = "fragmentCount")]
        fragment_count: Option<u32>,
        #[serde(rename = "speedBps")]
        speed_bps: u64,
        #[serde(rename = "etaSeconds")]
        eta_seconds: Option<u64>,
        segments: Vec<SegmentRecord>,
        #[serde(default, rename = "torrentInfo", skip_serializing_if = "Option::is_none")]
        torrent_info: Option<TorrentInfo>,
    },
    Completed {
        download: DownloadRecord,
    },
    Updated {
        download: DownloadRecord,
    },
    Removed {
        id: String,
    },
    GlobalSpeedLimitChanged {
        enabled: bool,
        #[serde(rename = "limitBps")]
        limit_bps: u64,
    },
    QueueUpdated {
        queue: QueueRecord,
    },
    QueueDeleted {
        id: String,
    },
    QueueCompleted {
        #[serde(rename = "queueId")]
        queue_id: String,
        #[serde(rename = "queueName")]
        queue_name: String,
    },
    SettingsUpdated {
        settings: AppSettings,
    },
    CategoriesUpdated {
        categories: Vec<CategoryRecord>,
    },
}
