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
    MediaFormatOption,
    MediaFormatPreset, MediaProbeResult, MediaToolInfo, MediaToolKind, MediaToolsStatus,
    QueueRecord, RefreshLinkRequest, SegmentRecord, SegmentStatus, ThemeMode, ToolConfig,
    ToolSource, UpdateCategoryRequest, UpdateQueueRequest,
};
pub use scheduler::{Clock, SystemClock, is_within_schedule};
