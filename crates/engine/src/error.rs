use crate::model::DownloadStatus;

/// Errors returned by the PhierDL download engine.
#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("invalid download URL: {0}")]
    InvalidUrl(String),

    #[error("invalid destination directory: {0}")]
    InvalidDestination(String),

    #[error("invalid HTTP header: {0}")]
    InvalidHeader(String),

    #[error("invalid checksum: {0}")]
    InvalidChecksum(String),

    #[error("invalid queue: {0}")]
    InvalidQueue(String),

    #[error("invalid schedule: {0}")]
    InvalidSchedule(String),

    #[error("invalid settings: {0}")]
    InvalidSettings(String),

    #[error("duplicate_file:{filename}:{path}")]
    DuplicateFile { filename: String, path: String },

    #[error("invalid state transition from {from:?} to {to:?}")]
    InvalidTransition {
        from: DownloadStatus,
        to: DownloadStatus,
    },

    #[error("download not found: {0}")]
    NotFound(String),

    #[error("server returned HTTP {status} for {url}")]
    HttpStatus { status: u16, url: String },

    #[error("download link expired or unauthorized (HTTP {status}) for {url}")]
    LinkExpired { status: u16, url: String },

    #[error("remote file changed since pause ({reason}); restart the download to avoid corruption")]
    RemoteFileChanged { reason: String },

    #[error("file missing on disk: {0}")]
    FileMissing(String),

    #[error("media tool missing: {0}")]
    ToolMissing(String),

    #[error("media tool error: {0}")]
    MediaTool(String),

    #[error("torrent error: {0}")]
    Torrent(String),

    #[error("network error: {0}")]
    Network(#[from] reqwest::Error),

    #[error("connection interrupted: {0}")]
    StreamInterrupted(String),

    #[error("filesystem error: {0}")]
    Io(#[from] std::io::Error),

    #[error("database error: {0}")]
    Database(String),

    #[error("internal engine channel closed")]
    ChannelClosed,
}
