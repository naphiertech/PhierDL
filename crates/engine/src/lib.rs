mod category;
mod checksum;
mod db;
mod engine;
mod error;
mod file_io;
mod model;
mod probe;
mod rate_limit;
mod scheduler;
mod transfer;

pub use engine::DownloadEngine;
pub use error::EngineError;
pub use model::{
    AddDownloadRequest, AppSettings, CategoryRecord, ChecksumAlgorithm, ChecksumStatus,
    CreateQueueRequest, DownloadFilter, DownloadRecord, DownloadStatus, DuplicatePolicy,
    EngineConfig, EngineEvent, GlobalSpeedLimit, QueueRecord, RefreshLinkRequest, SegmentRecord,
    SegmentStatus, ThemeMode, UpdateCategoryRequest, UpdateQueueRequest,
};
pub use scheduler::{Clock, SystemClock, is_within_schedule};
