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
                | (Probing, Downloading | NeedsRefresh | Failed | Cancelled)
                | (
                    Downloading,
                    Verifying | Completed | Paused | NeedsRefresh | Failed | Cancelled
                )
                | (Paused, Queued | Probing | Downloading | Cancelled)
                | (NeedsRefresh, Queued | Probing | Cancelled)
                | (Verifying, Completed | Failed)
                | (Failed, Queued | Probing | Cancelled)
                | (Completed, Queued)
        )
    }
}

/// Configuration used to initialize a [`crate::DownloadEngine`].
#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub db_path: PathBuf,
    pub default_download_dir: PathBuf,
}

/// Parameters for enqueuing a new HTTP/HTTPS download.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddDownloadRequest {
    pub url: String,
    pub filename: Option<String>,
    pub destination_dir: Option<PathBuf>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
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
    pub headers: BTreeMap<String, String>,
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
        #[serde(rename = "speedBps")]
        speed_bps: u64,
        #[serde(rename = "etaSeconds")]
        eta_seconds: Option<u64>,
    },
    Completed {
        download: DownloadRecord,
    },
}
