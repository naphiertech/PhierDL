mod category;
mod checksum;
mod db;
mod engine;
mod error;
mod file_io;
mod media;
mod model;
mod probe;
mod rate_limit;
mod scheduler;
mod tools;
mod torrent;
mod transfer;

pub use engine::DownloadEngine;
pub use error::EngineError;
pub use media::{
    MediaDownloadArgsSpec, MediaProgressLine, build_download_args, build_probe_args,
    cleanup_media_partial_files, escape_yt_dlp_template_literal, is_media_site_url,
    is_youtube_url, parse_filepath_line, parse_probe_json, parse_progress_line,
};
pub use model::{
    AddDownloadRequest, AppSettings, CategoryRecord, ChecksumAlgorithm, ChecksumStatus,
    CreateQueueRequest, DownloadFilter, DownloadKind, DownloadRecord, DownloadStatus,
    DuplicatePolicy, EngineConfig, EngineEvent, GlobalSpeedLimit, ImportLocalFileRequest,
    MediaFormatOption, MediaFormatPreset, MediaProbeResult, MediaToolInfo, MediaToolKind,
    MediaToolsStatus, QueueRecord, RefreshLinkRequest, SegmentRecord, SegmentStatus, ThemeMode,
    ToolConfig, ToolSource, TorrentFileEntry, TorrentInfo, TorrentProbeResult,
    UpdateCategoryRequest, UpdateQueueRequest,
};
pub use scheduler::{Clock, SystemClock, is_within_schedule};
pub use torrent::{
    classify_torrent_category, compute_share_ratio, decode_base32_infohash,
    delete_torrent_files_safely, is_bare_info_hash, is_magnet_url, is_safe_torrent_subfolder,
    is_torrent_http_url, is_torrent_input, is_v2_only_magnet, move_path_with_fallback,
    normalize_torrent_url, parse_magnet_display_name, parse_magnet_info_hash,
    parse_torrent_bytes_metadata, reserve_unique_torrent_dir, sanitize_torrent_folder_name,
};
