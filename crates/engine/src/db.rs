use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::types::Value;
use rusqlite::{Connection, OptionalExtension, Row, params, params_from_iter};
use tokio::sync::{mpsc, oneshot};

use crate::error::EngineError;
use crate::model::{
    AppSettings, CategoryRecord, ChecksumAlgorithm, ChecksumStatus, DownloadFilter, DownloadKind,
    DownloadRecord, DownloadStatus, DuplicatePolicy, GlobalSpeedLimit, MediaFormatPreset,
    QueueRecord, SegmentRecord, SegmentStatus, ThemeMode, TorrentInfo,
};

const MIGRATION_0001: &str = include_str!("migrations/0001_initial.sql");
const MIGRATION_0002: &str = include_str!("migrations/0002_media_downloads.sql");
const MIGRATION_0003: &str = include_str!("migrations/0003_torrents.sql");
const DOWNLOAD_COLUMNS: &str = "id, url, final_url, filename, destination_dir, temp_path, final_path, \
    total_bytes, downloaded_bytes, status, error_message, queue_id, queue_position, category_id, \
    max_connections, speed_limit_bps, headers_json, etag, last_modified, accepts_ranges, \
    expected_checksum_algo, expected_checksum_hex, computed_checksum_algo, \
    computed_checksum_hex, checksum_status, retry_count, \
    download_kind, media_format, media_format_label, media_playlist, \
    created_at, updated_at, completed_at, torrent_info_json";

const QUEUE_COLUMNS: &str = "id, name, max_concurrent, schedule_enabled, schedule_start_time, \
    schedule_stop_time, schedule_days_mask, is_default, created_at";

pub const DEFAULT_QUEUE_ID: &str = "default";
const SETTING_GLOBAL_LIMIT_ENABLED: &str = "global_speed_limit_enabled";
const SETTING_GLOBAL_LIMIT_BPS: &str = "global_speed_limit_bps";
const SETTING_DEFAULT_DOWNLOAD_DIR: &str = "default_download_dir";
const SETTING_DEFAULT_MAX_CONNECTIONS: &str = "default_max_connections";
const SETTING_MAX_RETRIES: &str = "max_retries";
const SETTING_AUTO_RESUME: &str = "auto_resume_on_startup";
const SETTING_AUTO_CATEGORIZE: &str = "auto_categorize";
const SETTING_DUPLICATE_POLICY: &str = "duplicate_policy";
const SETTING_THEME_MODE: &str = "theme_mode";
const SETTING_ACCENT_COLOR: &str = "accent_color";
const SETTING_CLOSE_TO_TRAY: &str = "close_to_tray";
const SETTING_TRAY_RELEASE_WEBVIEW: &str = "tray_release_webview";
const SETTING_LAUNCH_ON_STARTUP: &str = "launch_on_startup";
const SETTING_NOTIFY_ON_COMPLETE: &str = "notify_on_complete";
const SETTING_NOTIFY_ON_FAILURE: &str = "notify_on_failure";
const SETTING_NOTIFY_ON_NEEDS_REFRESH: &str = "notify_on_needs_refresh";
const SETTING_NOTIFY_ON_QUEUE_COMPLETE: &str = "notify_on_queue_complete";
const SETTING_NOTIFY_ON_BROWSER_START: &str = "notify_on_browser_start";
const SETTING_NOTIFICATION_SOUNDS_ENABLED: &str = "notification_sounds_enabled";
const SETTING_AUTO_START_BROWSER_DOWNLOADS: &str = "auto_start_browser_downloads";
const SETTING_CLIPBOARD_MONITOR_ENABLED: &str = "clipboard_monitor_enabled";
const SETTING_LOOPBACK_PORT: &str = "loopback_port";
const SETTING_LOOPBACK_AUTH_TOKEN: &str = "loopback_auth_token";
const SETTING_AUTO_CHECK_UPDATES: &str = "auto_check_updates";
const SETTING_TORRENT_DHT_ENABLED: &str = "torrent_dht_enabled";
const SETTING_TORRENT_SEED_ON_COMPLETE: &str = "torrent_seed_on_complete";
const SETTING_TORRENT_MAX_SEED_RATIO_PERCENT: &str = "torrent_max_seed_ratio_percent";
const SETTING_TORRENT_UPLOAD_LIMIT_BPS: &str = "torrent_upload_limit_bps";
const SETTING_TORRENT_LISTEN_PORT: &str = "torrent_listen_port";

#[derive(Clone)]
pub struct DbHandle {
    tx: mpsc::Sender<DbCommand>,
}

enum DbCommand {
    InsertDownload {
        record: DownloadRecord,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    GetDownload {
        id: String,
        reply: oneshot::Sender<Result<DownloadRecord, EngineError>>,
    },
    ListDownloads {
        reply: oneshot::Sender<Result<Vec<DownloadRecord>, EngineError>>,
    },
    QueryDownloads {
        filter: DownloadFilter,
        reply: oneshot::Sender<Result<Vec<DownloadRecord>, EngineError>>,
    },
    ListQueuedInQueue {
        queue_id: String,
        reply: oneshot::Sender<Result<Vec<DownloadRecord>, EngineError>>,
    },
    ListDownloadsInQueue {
        queue_id: String,
        reply: oneshot::Sender<Result<Vec<DownloadRecord>, EngineError>>,
    },
    NextQueuePosition {
        queue_id: String,
        reply: oneshot::Sender<Result<i64, EngineError>>,
    },
    UpdateDownload {
        record: DownloadRecord,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    DeleteDownload {
        id: String,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    CheckpointProgress {
        id: String,
        downloaded_bytes: u64,
        segments: Vec<SegmentRecord>,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    ReplaceSegments {
        download_id: String,
        segments: Vec<SegmentRecord>,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    RecoverInterrupted {
        reply: oneshot::Sender<Result<Vec<String>, EngineError>>,
    },
    GetGlobalSpeedLimit {
        reply: oneshot::Sender<Result<GlobalSpeedLimit, EngineError>>,
    },
    SetGlobalSpeedLimit {
        limit: GlobalSpeedLimit,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    GetSettings {
        fallback_dir: PathBuf,
        reply: oneshot::Sender<Result<AppSettings, EngineError>>,
    },
    SaveSettings {
        settings: AppSettings,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    ListQueues {
        reply: oneshot::Sender<Result<Vec<QueueRecord>, EngineError>>,
    },
    GetQueue {
        id: String,
        reply: oneshot::Sender<Result<QueueRecord, EngineError>>,
    },
    InsertQueue {
        queue: QueueRecord,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    UpdateQueue {
        queue: QueueRecord,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    DeleteQueue {
        id: String,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    ReorderQueue {
        queue_id: String,
        ordered_ids: Vec<String>,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    ListCategories {
        reply: oneshot::Sender<Result<Vec<CategoryRecord>, EngineError>>,
    },
    UpdateCategory {
        id: String,
        extensions: Vec<String>,
        destination_dir: Option<String>,
        reply: oneshot::Sender<Result<CategoryRecord, EngineError>>,
    },
    SaveTorrentSource {
        download_id: String,
        bytes: Vec<u8>,
        reply: oneshot::Sender<Result<(), EngineError>>,
    },
    GetTorrentSource {
        download_id: String,
        reply: oneshot::Sender<Result<Option<Vec<u8>>, EngineError>>,
    },
}

impl DbHandle {
    pub async fn open(db_path: PathBuf) -> Result<Self, EngineError> {
        let (tx, mut rx) = mpsc::channel::<DbCommand>(512);
        let (init_tx, init_rx) = oneshot::channel::<Result<(), EngineError>>();

        std::thread::Builder::new()
            .name("phierdl-sqlite".to_string())
            .spawn(move || {
                let conn = match open_and_migrate(&db_path) {
                    Ok(c) => {
                        let _ = init_tx.send(Ok(()));
                        c
                    }
                    Err(err) => {
                        let _ = init_tx.send(Err(err));
                        return;
                    }
                };

                while let Some(cmd) = rx.blocking_recv() {
                    dispatch_db_command(&conn, cmd);
                }
            })
            .map_err(|e| EngineError::Database(format!("failed to spawn sqlite thread: {e}")))?;

        init_rx.await.map_err(|_| EngineError::ChannelClosed)??;

        Ok(Self { tx })
    }

    async fn call<T>(
        &self,
        make_cmd: impl FnOnce(oneshot::Sender<Result<T, EngineError>>) -> DbCommand,
    ) -> Result<T, EngineError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(make_cmd(reply))
            .await
            .map_err(|_| EngineError::ChannelClosed)?;
        rx.await.map_err(|_| EngineError::ChannelClosed)?
    }

    pub async fn insert_download(&self, record: DownloadRecord) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::InsertDownload { record, reply })
            .await
    }

    pub async fn get_download(&self, id: String) -> Result<DownloadRecord, EngineError> {
        self.call(|reply| DbCommand::GetDownload { id, reply })
            .await
    }

    pub async fn list_downloads(&self) -> Result<Vec<DownloadRecord>, EngineError> {
        self.call(|reply| DbCommand::ListDownloads { reply }).await
    }

    pub async fn query_downloads(
        &self,
        filter: DownloadFilter,
    ) -> Result<Vec<DownloadRecord>, EngineError> {
        self.call(|reply| DbCommand::QueryDownloads { filter, reply })
            .await
    }

    pub async fn list_queued_in_queue(
        &self,
        queue_id: String,
    ) -> Result<Vec<DownloadRecord>, EngineError> {
        self.call(|reply| DbCommand::ListQueuedInQueue { queue_id, reply })
            .await
    }

    pub async fn list_downloads_in_queue(
        &self,
        queue_id: String,
    ) -> Result<Vec<DownloadRecord>, EngineError> {
        self.call(|reply| DbCommand::ListDownloadsInQueue { queue_id, reply })
            .await
    }

    pub async fn next_queue_position(&self, queue_id: String) -> Result<i64, EngineError> {
        self.call(|reply| DbCommand::NextQueuePosition { queue_id, reply })
            .await
    }

    pub async fn update_download(&self, record: DownloadRecord) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::UpdateDownload { record, reply })
            .await
    }

    pub async fn delete_download(&self, id: String) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::DeleteDownload { id, reply })
            .await
    }

    pub async fn save_torrent_source(
        &self,
        download_id: String,
        bytes: Vec<u8>,
    ) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::SaveTorrentSource {
            download_id,
            bytes,
            reply,
        })
        .await
    }

    pub async fn get_torrent_source(
        &self,
        download_id: String,
    ) -> Result<Option<Vec<u8>>, EngineError> {
        self.call(|reply| DbCommand::GetTorrentSource { download_id, reply })
            .await
    }

    pub async fn checkpoint_progress(
        &self,
        id: String,
        downloaded_bytes: u64,
        segments: Vec<SegmentRecord>,
    ) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::CheckpointProgress {
            id,
            downloaded_bytes,
            segments,
            reply,
        })
        .await
    }

    pub async fn replace_segments(
        &self,
        download_id: String,
        segments: Vec<SegmentRecord>,
    ) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::ReplaceSegments {
            download_id,
            segments,
            reply,
        })
        .await
    }

    pub async fn recover_interrupted(&self) -> Result<Vec<String>, EngineError> {
        self.call(|reply| DbCommand::RecoverInterrupted { reply })
            .await
    }

    pub async fn get_global_speed_limit(&self) -> Result<GlobalSpeedLimit, EngineError> {
        self.call(|reply| DbCommand::GetGlobalSpeedLimit { reply })
            .await
    }

    pub async fn set_global_speed_limit(&self, limit: GlobalSpeedLimit) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::SetGlobalSpeedLimit { limit, reply })
            .await
    }

    pub async fn get_settings(&self, fallback_dir: PathBuf) -> Result<AppSettings, EngineError> {
        self.call(|reply| DbCommand::GetSettings {
            fallback_dir,
            reply,
        })
        .await
    }

    pub async fn save_settings(&self, settings: AppSettings) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::SaveSettings { settings, reply })
            .await
    }

    pub async fn list_queues(&self) -> Result<Vec<QueueRecord>, EngineError> {
        self.call(|reply| DbCommand::ListQueues { reply }).await
    }

    pub async fn get_queue(&self, id: String) -> Result<QueueRecord, EngineError> {
        self.call(|reply| DbCommand::GetQueue { id, reply }).await
    }

    pub async fn insert_queue(&self, queue: QueueRecord) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::InsertQueue { queue, reply })
            .await
    }

    pub async fn update_queue(&self, queue: QueueRecord) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::UpdateQueue { queue, reply })
            .await
    }

    pub async fn delete_queue(&self, id: String) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::DeleteQueue { id, reply })
            .await
    }

    pub async fn reorder_queue(
        &self,
        queue_id: String,
        ordered_ids: Vec<String>,
    ) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::ReorderQueue {
            queue_id,
            ordered_ids,
            reply,
        })
        .await
    }

    pub async fn list_categories(&self) -> Result<Vec<CategoryRecord>, EngineError> {
        self.call(|reply| DbCommand::ListCategories { reply }).await
    }

    pub async fn update_category(
        &self,
        id: String,
        extensions: Vec<String>,
        destination_dir: Option<String>,
    ) -> Result<CategoryRecord, EngineError> {
        self.call(|reply| DbCommand::UpdateCategory {
            id,
            extensions,
            destination_dir,
            reply,
        })
        .await
    }
}

fn dispatch_db_command(conn: &Connection, cmd: DbCommand) {
    match cmd {
        DbCommand::InsertDownload { record, reply } => {
            let _ = reply.send(insert_download(conn, &record));
        }
        DbCommand::GetDownload { id, reply } => {
            let _ = reply.send(get_download(conn, &id));
        }
        DbCommand::ListDownloads { reply } => {
            let _ = reply.send(list_downloads(conn));
        }
        DbCommand::QueryDownloads { filter, reply } => {
            let _ = reply.send(query_downloads(conn, &filter));
        }
        DbCommand::ListQueuedInQueue { queue_id, reply } => {
            let _ = reply.send(list_queued_in_queue(conn, &queue_id));
        }
        DbCommand::ListDownloadsInQueue { queue_id, reply } => {
            let _ = reply.send(list_downloads_in_queue(conn, &queue_id));
        }
        DbCommand::NextQueuePosition { queue_id, reply } => {
            let _ = reply.send(next_queue_position(conn, &queue_id));
        }
        DbCommand::UpdateDownload { record, reply } => {
            let _ = reply.send(update_download(conn, &record));
        }
        DbCommand::DeleteDownload { id, reply } => {
            let _ = reply.send(delete_download(conn, &id));
        }
        DbCommand::CheckpointProgress {
            id,
            downloaded_bytes,
            segments,
            reply,
        } => {
            let _ = reply.send(checkpoint_progress(conn, &id, downloaded_bytes, &segments));
        }
        DbCommand::ReplaceSegments {
            download_id,
            segments,
            reply,
        } => {
            let _ = reply.send(replace_segments(conn, &download_id, &segments));
        }
        DbCommand::RecoverInterrupted { reply } => {
            let _ = reply.send(recover_interrupted(conn));
        }
        DbCommand::GetGlobalSpeedLimit { reply } => {
            let _ = reply.send(get_global_speed_limit(conn));
        }
        DbCommand::SetGlobalSpeedLimit { limit, reply } => {
            let _ = reply.send(set_global_speed_limit(conn, limit));
        }
        DbCommand::GetSettings {
            fallback_dir,
            reply,
        } => {
            let _ = reply.send(get_settings(conn, &fallback_dir));
        }
        DbCommand::SaveSettings { settings, reply } => {
            let _ = reply.send(save_settings(conn, &settings));
        }
        DbCommand::ListQueues { reply } => {
            let _ = reply.send(list_queues(conn));
        }
        DbCommand::GetQueue { id, reply } => {
            let _ = reply.send(get_queue(conn, &id));
        }
        DbCommand::InsertQueue { queue, reply } => {
            let _ = reply.send(insert_queue(conn, &queue));
        }
        DbCommand::UpdateQueue { queue, reply } => {
            let _ = reply.send(update_queue(conn, &queue));
        }
        DbCommand::DeleteQueue { id, reply } => {
            let _ = reply.send(delete_queue(conn, &id));
        }
        DbCommand::ReorderQueue {
            queue_id,
            ordered_ids,
            reply,
        } => {
            let _ = reply.send(reorder_queue(conn, &queue_id, &ordered_ids));
        }
        DbCommand::ListCategories { reply } => {
            let _ = reply.send(list_categories(conn));
        }
        DbCommand::UpdateCategory {
            id,
            extensions,
            destination_dir,
            reply,
        } => {
            let _ = reply.send(update_category(
                conn,
                &id,
                &extensions,
                destination_dir.as_deref(),
            ));
        }
        DbCommand::SaveTorrentSource {
            download_id,
            bytes,
            reply,
        } => {
            let _ = reply.send(save_torrent_source(conn, &download_id, &bytes));
        }
        DbCommand::GetTorrentSource { download_id, reply } => {
            let _ = reply.send(get_torrent_source(conn, &download_id));
        }
    }
}

fn open_and_migrate(db_path: &PathBuf) -> Result<Connection, EngineError> {
    if let Some(parent) = db_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }

    let conn = Connection::open(db_path).map_err(|e| EngineError::Database(e.to_string()))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
             version INTEGER PRIMARY KEY,
             applied_at TEXT NOT NULL
         );",
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    let applied: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = 1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    if applied.is_none() {
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.execute_batch(MIGRATION_0001)
            .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?1)",
            params![Utc::now().to_rfc3339()],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.commit()
            .map_err(|e| EngineError::Database(e.to_string()))?;
    }

    let applied_v2: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = 2",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    if applied_v2.is_none() {
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.execute_batch(MIGRATION_0002)
            .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?1)",
            params![Utc::now().to_rfc3339()],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.commit()
            .map_err(|e| EngineError::Database(e.to_string()))?;
    }

    let applied_v3: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = 3",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    if applied_v3.is_none() {
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.execute_batch(MIGRATION_0003)
            .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (3, ?1)",
            params![Utc::now().to_rfc3339()],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
        tx.commit()
            .map_err(|e| EngineError::Database(e.to_string()))?;
    }

    Ok(conn)
}

fn insert_download(conn: &Connection, record: &DownloadRecord) -> Result<(), EngineError> {
    let headers_json =
        serde_json::to_string(&record.headers).map_err(|e| EngineError::Database(e.to_string()))?;
    let torrent_info_json = record
        .torrent_info
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let sql = format!(
        "INSERT INTO downloads ({DOWNLOAD_COLUMNS}) VALUES (\
         ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, \
         ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34)"
    );

    conn.execute(
        &sql,
        params![
            record.id,
            record.url,
            record.final_url,
            record.filename,
            record.destination_dir,
            record.temp_path,
            record.final_path,
            record.total_bytes.map(|v| v as i64),
            record.downloaded_bytes as i64,
            record.status.as_str(),
            record.error_message,
            record.queue_id,
            record.queue_position,
            record.category_id,
            i64::from(record.max_connections),
            record.speed_limit_bps.map(|v| v as i64),
            headers_json,
            record.etag,
            record.last_modified,
            i64::from(record.accepts_ranges),
            record.expected_checksum_algo.map(ChecksumAlgorithm::as_str),
            record.expected_checksum_hex,
            record.computed_checksum_algo.map(ChecksumAlgorithm::as_str),
            record.computed_checksum_hex,
            record.checksum_status.as_str(),
            i64::from(record.retry_count),
            record.kind.as_str(),
            record.media_format.map(MediaFormatPreset::as_str),
            record.media_format_label,
            i64::from(record.media_playlist),
            record.created_at,
            record.updated_at,
            record.completed_at,
            torrent_info_json,
        ],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    if !record.segments.is_empty() {
        replace_segments(conn, &record.id, &record.segments)?;
    }

    Ok(())
}

fn update_download(conn: &Connection, record: &DownloadRecord) -> Result<(), EngineError> {
    let headers_json =
        serde_json::to_string(&record.headers).map_err(|e| EngineError::Database(e.to_string()))?;
    let torrent_info_json = record
        .torrent_info
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let updated = conn
        .execute(
            "UPDATE downloads SET
            url = ?2,
            final_url = ?3,
            filename = ?4,
            destination_dir = ?5,
            temp_path = ?6,
            final_path = ?7,
            total_bytes = ?8,
            downloaded_bytes = ?9,
            status = ?10,
            error_message = ?11,
            queue_id = ?12,
            queue_position = ?13,
            category_id = ?14,
            max_connections = ?15,
            speed_limit_bps = ?16,
            headers_json = ?17,
            etag = ?18,
            last_modified = ?19,
            accepts_ranges = ?20,
            expected_checksum_algo = ?21,
            expected_checksum_hex = ?22,
            computed_checksum_algo = ?23,
            computed_checksum_hex = ?24,
            checksum_status = ?25,
            retry_count = ?26,
            download_kind = ?27,
            media_format = ?28,
            media_format_label = ?29,
            media_playlist = ?30,
            updated_at = ?31,
            completed_at = ?32,
            torrent_info_json = ?33
         WHERE id = ?1",
            params![
                record.id,
                record.url,
                record.final_url,
                record.filename,
                record.destination_dir,
                record.temp_path,
                record.final_path,
                record.total_bytes.map(|v| v as i64),
                record.downloaded_bytes as i64,
                record.status.as_str(),
                record.error_message,
                record.queue_id,
                record.queue_position,
                record.category_id,
                i64::from(record.max_connections),
                record.speed_limit_bps.map(|v| v as i64),
                headers_json,
                record.etag,
                record.last_modified,
                i64::from(record.accepts_ranges),
                record.expected_checksum_algo.map(ChecksumAlgorithm::as_str),
                record.expected_checksum_hex,
                record.computed_checksum_algo.map(ChecksumAlgorithm::as_str),
                record.computed_checksum_hex,
                record.checksum_status.as_str(),
                i64::from(record.retry_count),
                record.kind.as_str(),
                record.media_format.map(MediaFormatPreset::as_str),
                record.media_format_label,
                i64::from(record.media_playlist),
                record.updated_at,
                record.completed_at,
                torrent_info_json,
            ],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;

    if updated == 0 {
        return Err(EngineError::NotFound(record.id.clone()));
    }
    Ok(())
}

fn save_torrent_source(
    conn: &Connection,
    download_id: &str,
    bytes: &[u8],
) -> Result<(), EngineError> {
    conn.execute(
        "INSERT INTO torrent_sources (download_id, source_bytes, updated_at) \
         VALUES (?1, ?2, ?3) \
         ON CONFLICT(download_id) DO UPDATE SET source_bytes = excluded.source_bytes, updated_at = excluded.updated_at",
        params![download_id, bytes, Utc::now().to_rfc3339()],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn get_torrent_source(
    conn: &Connection,
    download_id: &str,
) -> Result<Option<Vec<u8>>, EngineError> {
    conn.query_row(
        "SELECT source_bytes FROM torrent_sources WHERE download_id = ?1",
        params![download_id],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| EngineError::Database(e.to_string()))
}

fn delete_download(conn: &Connection, id: &str) -> Result<(), EngineError> {
    let deleted = conn
        .execute("DELETE FROM downloads WHERE id = ?1", params![id])
        .map_err(|e| EngineError::Database(e.to_string()))?;
    if deleted == 0 {
        return Err(EngineError::NotFound(id.to_string()));
    }
    Ok(())
}

fn checkpoint_progress(
    conn: &Connection,
    id: &str,
    downloaded_bytes: u64,
    segments: &[SegmentRecord],
) -> Result<(), EngineError> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    tx.execute(
        "UPDATE downloads SET downloaded_bytes = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, downloaded_bytes as i64, Utc::now().to_rfc3339()],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    write_segments_in_tx(&tx, id, segments)?;
    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn replace_segments(
    conn: &Connection,
    download_id: &str,
    segments: &[SegmentRecord],
) -> Result<(), EngineError> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    write_segments_in_tx(&tx, download_id, segments)?;
    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn write_segments_in_tx(
    tx: &rusqlite::Transaction<'_>,
    download_id: &str,
    segments: &[SegmentRecord],
) -> Result<(), EngineError> {
    tx.execute(
        "DELETE FROM segments WHERE download_id = ?1",
        params![download_id],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut stmt = tx
        .prepare(
            "INSERT INTO segments (download_id, index_num, start_byte, end_byte, current_byte, status) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;

    for seg in segments {
        stmt.execute(params![
            download_id,
            i64::from(seg.index_num),
            seg.start_byte as i64,
            seg.end_byte as i64,
            seg.current_byte as i64,
            seg.status.as_str(),
        ])
        .map_err(|e| EngineError::Database(e.to_string()))?;
    }
    Ok(())
}

fn load_segments(conn: &Connection, download_id: &str) -> Result<Vec<SegmentRecord>, EngineError> {
    let mut stmt = conn
        .prepare(
            "SELECT index_num, start_byte, end_byte, current_byte, status \
             FROM segments WHERE download_id = ?1 ORDER BY index_num ASC",
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let rows = stmt
        .query_map(params![download_id], |row| {
            let index_num: i64 = row.get(0)?;
            let start_byte: i64 = row.get(1)?;
            let end_byte: i64 = row.get(2)?;
            let current_byte: i64 = row.get(3)?;
            let status_raw: String = row.get(4)?;
            Ok(SegmentRecord {
                index_num: u32::try_from(index_num).unwrap_or(0),
                start_byte: u64::try_from(start_byte).unwrap_or(0),
                end_byte: u64::try_from(end_byte).unwrap_or(0),
                current_byte: u64::try_from(current_byte).unwrap_or(0),
                status: SegmentStatus::parse(&status_raw).unwrap_or(SegmentStatus::Pending),
                speed_bps: 0,
            })
        })
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| EngineError::Database(e.to_string()))?);
    }
    Ok(out)
}

fn get_download(conn: &Connection, id: &str) -> Result<DownloadRecord, EngineError> {
    let sql = format!("SELECT {DOWNLOAD_COLUMNS} FROM downloads WHERE id = ?1");
    let record = conn
        .query_row(&sql, params![id], row_to_record)
        .optional()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut record = record.ok_or_else(|| EngineError::NotFound(id.to_string()))?;
    record.segments = load_segments(conn, &record.id)?;
    Ok(record)
}

fn list_downloads(conn: &Connection) -> Result<Vec<DownloadRecord>, EngineError> {
    let sql = format!("SELECT {DOWNLOAD_COLUMNS} FROM downloads ORDER BY created_at DESC");
    collect_download_rows(conn, &sql, [])
}

fn query_downloads(
    conn: &Connection,
    filter: &DownloadFilter,
) -> Result<Vec<DownloadRecord>, EngineError> {
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<Value> = Vec::new();

    if let Some(status) = filter.status.as_deref().map(str::trim) {
        match status {
            "" | "all" => {}
            "active" => {
                clauses.push(
                    "status IN ('probing', 'downloading', 'seeding', 'verifying')".to_string(),
                );
            }
            "queued" => {
                clauses.push("status = 'queued'".to_string());
            }
            "completed" => {
                clauses.push("status = 'completed'".to_string());
            }
            "failed" => {
                clauses.push("status IN ('failed', 'needs_refresh')".to_string());
            }
            other => {
                values.push(Value::Text(other.to_string()));
                clauses.push(format!("status = ?{}", values.len()));
            }
        }
    }

    if let Some(queue_id) = filter
        .queue_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        values.push(Value::Text(queue_id.to_string()));
        clauses.push(format!("queue_id = ?{}", values.len()));
    }

    if let Some(category_id) = filter
        .category_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        values.push(Value::Text(category_id.to_string()));
        clauses.push(format!("category_id = ?{}", values.len()));
    }

    if let Some(search) = filter
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let escaped = search
            .to_lowercase()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let pattern = format!("%{escaped}%");
        values.push(Value::Text(pattern));
        let idx = values.len();
        clauses.push(format!(
            "(LOWER(filename) LIKE ?{idx} ESCAPE '\\' OR LOWER(url) LIKE ?{idx} ESCAPE '\\' OR LOWER(COALESCE(final_url, '')) LIKE ?{idx} ESCAPE '\\')"
        ));
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", clauses.join(" AND "))
    };
    let order_sql = if filter.queue_id.is_some() {
        " ORDER BY queue_position ASC, created_at DESC"
    } else {
        " ORDER BY created_at DESC"
    };
    let sql = format!("SELECT {DOWNLOAD_COLUMNS} FROM downloads{where_sql}{order_sql}");

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let rows = stmt
        .query_map(params_from_iter(values), row_to_record)
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut out = Vec::new();
    for row in rows {
        let mut rec = row.map_err(|e| EngineError::Database(e.to_string()))?;
        rec.segments = load_segments(conn, &rec.id)?;
        out.push(rec);
    }
    Ok(out)
}

fn list_queued_in_queue(
    conn: &Connection,
    queue_id: &str,
) -> Result<Vec<DownloadRecord>, EngineError> {
    let sql = format!(
        "SELECT {DOWNLOAD_COLUMNS} FROM downloads \
         WHERE queue_id = ?1 AND status = 'queued' \
         ORDER BY queue_position ASC, created_at ASC"
    );
    collect_download_rows(conn, &sql, params![queue_id])
}

fn list_downloads_in_queue(
    conn: &Connection,
    queue_id: &str,
) -> Result<Vec<DownloadRecord>, EngineError> {
    let sql = format!(
        "SELECT {DOWNLOAD_COLUMNS} FROM downloads \
         WHERE queue_id = ?1 \
         ORDER BY queue_position ASC, created_at ASC"
    );
    collect_download_rows(conn, &sql, params![queue_id])
}

fn collect_download_rows<P: rusqlite::Params>(
    conn: &Connection,
    sql: &str,
    params: P,
) -> Result<Vec<DownloadRecord>, EngineError> {
    let mut stmt = conn
        .prepare(sql)
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let rows = stmt
        .query_map(params, row_to_record)
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut out = Vec::new();
    for row in rows {
        let mut rec = row.map_err(|e| EngineError::Database(e.to_string()))?;
        rec.segments = load_segments(conn, &rec.id)?;
        out.push(rec);
    }
    Ok(out)
}

fn next_queue_position(conn: &Connection, queue_id: &str) -> Result<i64, EngineError> {
    let max_pos: Option<i64> = conn
        .query_row(
            "SELECT MAX(queue_position) FROM downloads WHERE queue_id = ?1",
            params![queue_id],
            |row| row.get(0),
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(max_pos.map_or(0, |v| v.saturating_add(1)))
}

fn recover_interrupted(conn: &Connection) -> Result<Vec<String>, EngineError> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut stmt = tx
        .prepare(
            "SELECT id FROM downloads \
             WHERE status IN ('queued', 'probing', 'downloading', 'seeding', 'verifying') \
             ORDER BY queue_position ASC, created_at ASC",
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let ids: Vec<String> = stmt
        .query_map([], |row| row.get(0))
        .map_err(|e| EngineError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    drop(stmt);

    if !ids.is_empty() {
        let now = Utc::now().to_rfc3339();
        tx.execute(
            "UPDATE downloads SET status = 'paused', updated_at = ?1 \
             WHERE status IN ('queued', 'probing', 'downloading', 'seeding', 'verifying')",
            params![now],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;

        tx.execute(
            "UPDATE segments SET status = 'paused' WHERE status = 'active'",
            [],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
    }

    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(ids)
}

fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, EngineError> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| EngineError::Database(e.to_string()))
}

fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), EngineError> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) \
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn get_global_speed_limit(conn: &Connection) -> Result<GlobalSpeedLimit, EngineError> {
    let enabled = get_setting(conn, SETTING_GLOBAL_LIMIT_ENABLED)?
        .is_some_and(|v| v == "true" || v == "1");
    let limit_bps = get_setting(conn, SETTING_GLOBAL_LIMIT_BPS)?
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    Ok(GlobalSpeedLimit { enabled, limit_bps })
}

fn set_global_speed_limit(conn: &Connection, limit: GlobalSpeedLimit) -> Result<(), EngineError> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    set_setting(
        &tx,
        SETTING_GLOBAL_LIMIT_ENABLED,
        if limit.enabled { "true" } else { "false" },
    )?;
    set_setting(&tx, SETTING_GLOBAL_LIMIT_BPS, &limit.limit_bps.to_string())?;
    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn get_settings(conn: &Connection, fallback_dir: &Path) -> Result<AppSettings, EngineError> {
    let mut s = AppSettings::default_with_dir(fallback_dir);

    if let Some(dir) = get_setting(conn, SETTING_DEFAULT_DOWNLOAD_DIR)?
        && !dir.trim().is_empty()
    {
        s.default_download_dir = dir;
    }
    if let Some(val) = get_setting(conn, SETTING_DEFAULT_MAX_CONNECTIONS)?
        && let Ok(n) = val.parse::<u32>()
    {
        s.default_max_connections = n.clamp(1, 16);
    }
    if let Some(val) = get_setting(conn, SETTING_MAX_RETRIES)?
        && let Ok(n) = val.parse::<u32>()
    {
        s.max_retries = n.min(20);
    }
    if let Some(val) = get_setting(conn, SETTING_AUTO_RESUME)? {
        s.auto_resume_on_startup = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_AUTO_CATEGORIZE)? {
        s.auto_categorize = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_DUPLICATE_POLICY)?
        && let Some(policy) = DuplicatePolicy::parse(&val)
    {
        s.duplicate_policy = policy;
    }
    if let Some(val) = get_setting(conn, SETTING_THEME_MODE)?
        && let Some(mode) = ThemeMode::parse(&val)
    {
        s.theme_mode = mode;
    }
    if let Some(val) = get_setting(conn, SETTING_ACCENT_COLOR)?
        && !val.trim().is_empty()
    {
        s.accent_color = val;
    }
    if let Some(val) = get_setting(conn, SETTING_CLOSE_TO_TRAY)? {
        s.close_to_tray = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_TRAY_RELEASE_WEBVIEW)? {
        s.tray_release_webview = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_LAUNCH_ON_STARTUP)? {
        s.launch_on_startup = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_NOTIFY_ON_COMPLETE)? {
        s.notify_on_complete = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_NOTIFY_ON_FAILURE)? {
        s.notify_on_failure = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_NOTIFY_ON_NEEDS_REFRESH)? {
        s.notify_on_needs_refresh = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_NOTIFY_ON_QUEUE_COMPLETE)? {
        s.notify_on_queue_complete = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_NOTIFY_ON_BROWSER_START)? {
        s.notify_on_browser_start = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_NOTIFICATION_SOUNDS_ENABLED)? {
        s.notification_sounds_enabled = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_AUTO_START_BROWSER_DOWNLOADS)? {
        s.auto_start_browser_downloads = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_CLIPBOARD_MONITOR_ENABLED)? {
        s.clipboard_monitor_enabled = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_LOOPBACK_PORT)?
        && let Ok(port) = val.parse::<u16>()
        && port >= 1024
    {
        s.loopback_port = port;
    }
    if let Some(val) = get_setting(conn, SETTING_LOOPBACK_AUTH_TOKEN)?
        && !val.trim().is_empty()
    {
        s.loopback_auth_token = val;
    }
    if let Some(val) = get_setting(conn, SETTING_AUTO_CHECK_UPDATES)? {
        s.auto_check_updates = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_TORRENT_DHT_ENABLED)? {
        s.torrent_dht_enabled = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_TORRENT_SEED_ON_COMPLETE)? {
        s.torrent_seed_on_complete = val == "true" || val == "1";
    }
    if let Some(val) = get_setting(conn, SETTING_TORRENT_MAX_SEED_RATIO_PERCENT)?
        && let Ok(pct) = val.parse::<u32>()
    {
        s.torrent_max_seed_ratio_percent = pct.min(10_000);
    }
    if let Some(val) = get_setting(conn, SETTING_TORRENT_UPLOAD_LIMIT_BPS)?
        && let Ok(bps) = val.parse::<u64>()
    {
        s.torrent_upload_limit_bps = bps;
    }
    if let Some(val) = get_setting(conn, SETTING_TORRENT_LISTEN_PORT)?
        && let Ok(port) = val.parse::<u16>()
    {
        s.torrent_listen_port = port;
    }

    Ok(s)
}

fn save_settings(conn: &Connection, s: &AppSettings) -> Result<(), EngineError> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let bool_str = |v: bool| if v { "true" } else { "false" };
    set_setting(&tx, SETTING_DEFAULT_DOWNLOAD_DIR, &s.default_download_dir)?;
    set_setting(
        &tx,
        SETTING_DEFAULT_MAX_CONNECTIONS,
        &s.default_max_connections.to_string(),
    )?;
    set_setting(&tx, SETTING_MAX_RETRIES, &s.max_retries.to_string())?;
    set_setting(&tx, SETTING_AUTO_RESUME, bool_str(s.auto_resume_on_startup))?;
    set_setting(&tx, SETTING_AUTO_CATEGORIZE, bool_str(s.auto_categorize))?;
    set_setting(&tx, SETTING_DUPLICATE_POLICY, s.duplicate_policy.as_str())?;
    set_setting(&tx, SETTING_THEME_MODE, s.theme_mode.as_str())?;
    set_setting(&tx, SETTING_ACCENT_COLOR, &s.accent_color)?;
    set_setting(&tx, SETTING_CLOSE_TO_TRAY, bool_str(s.close_to_tray))?;
    set_setting(
        &tx,
        SETTING_TRAY_RELEASE_WEBVIEW,
        bool_str(s.tray_release_webview),
    )?;
    set_setting(
        &tx,
        SETTING_LAUNCH_ON_STARTUP,
        bool_str(s.launch_on_startup),
    )?;
    set_setting(
        &tx,
        SETTING_NOTIFY_ON_COMPLETE,
        bool_str(s.notify_on_complete),
    )?;
    set_setting(
        &tx,
        SETTING_NOTIFY_ON_FAILURE,
        bool_str(s.notify_on_failure),
    )?;
    set_setting(
        &tx,
        SETTING_NOTIFY_ON_NEEDS_REFRESH,
        bool_str(s.notify_on_needs_refresh),
    )?;
    set_setting(
        &tx,
        SETTING_NOTIFY_ON_QUEUE_COMPLETE,
        bool_str(s.notify_on_queue_complete),
    )?;
    set_setting(
        &tx,
        SETTING_NOTIFY_ON_BROWSER_START,
        bool_str(s.notify_on_browser_start),
    )?;
    set_setting(
        &tx,
        SETTING_NOTIFICATION_SOUNDS_ENABLED,
        bool_str(s.notification_sounds_enabled),
    )?;
    set_setting(
        &tx,
        SETTING_AUTO_START_BROWSER_DOWNLOADS,
        bool_str(s.auto_start_browser_downloads),
    )?;
    set_setting(
        &tx,
        SETTING_CLIPBOARD_MONITOR_ENABLED,
        bool_str(s.clipboard_monitor_enabled),
    )?;
    set_setting(&tx, SETTING_LOOPBACK_PORT, &s.loopback_port.to_string())?;
    set_setting(&tx, SETTING_LOOPBACK_AUTH_TOKEN, &s.loopback_auth_token)?;
    set_setting(
        &tx,
        SETTING_AUTO_CHECK_UPDATES,
        bool_str(s.auto_check_updates),
    )?;
    set_setting(
        &tx,
        SETTING_TORRENT_DHT_ENABLED,
        bool_str(s.torrent_dht_enabled),
    )?;
    set_setting(
        &tx,
        SETTING_TORRENT_SEED_ON_COMPLETE,
        bool_str(s.torrent_seed_on_complete),
    )?;
    set_setting(
        &tx,
        SETTING_TORRENT_MAX_SEED_RATIO_PERCENT,
        &s.torrent_max_seed_ratio_percent.to_string(),
    )?;
    set_setting(
        &tx,
        SETTING_TORRENT_UPLOAD_LIMIT_BPS,
        &s.torrent_upload_limit_bps.to_string(),
    )?;
    set_setting(
        &tx,
        SETTING_TORRENT_LISTEN_PORT,
        &s.torrent_listen_port.to_string(),
    )?;
    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn list_queues(conn: &Connection) -> Result<Vec<QueueRecord>, EngineError> {
    let sql = format!("SELECT {QUEUE_COLUMNS} FROM queues ORDER BY is_default DESC, created_at ASC");
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let rows = stmt
        .query_map([], row_to_queue)
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| EngineError::Database(e.to_string()))?);
    }
    Ok(out)
}

fn get_queue(conn: &Connection, id: &str) -> Result<QueueRecord, EngineError> {
    let sql = format!("SELECT {QUEUE_COLUMNS} FROM queues WHERE id = ?1");
    conn.query_row(&sql, params![id], row_to_queue)
        .optional()
        .map_err(|e| EngineError::Database(e.to_string()))?
        .ok_or_else(|| EngineError::InvalidQueue(format!("queue '{id}' not found")))
}

fn insert_queue(conn: &Connection, queue: &QueueRecord) -> Result<(), EngineError> {
    conn.execute(
        "INSERT INTO queues \
         (id, name, max_concurrent, schedule_enabled, schedule_start_time, schedule_stop_time, \
          schedule_days_mask, is_default, created_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            queue.id,
            queue.name,
            i64::from(queue.max_concurrent),
            i64::from(queue.schedule_enabled),
            queue.schedule_start_time,
            queue.schedule_stop_time,
            i64::from(queue.schedule_days_mask),
            i64::from(queue.is_default),
            queue.created_at,
        ],
    )
    .map_err(|e| EngineError::InvalidQueue(e.to_string()))?;
    Ok(())
}

fn update_queue(conn: &Connection, queue: &QueueRecord) -> Result<(), EngineError> {
    let updated = conn
        .execute(
            "UPDATE queues SET \
                name = ?2, \
                max_concurrent = ?3, \
                schedule_enabled = ?4, \
                schedule_start_time = ?5, \
                schedule_stop_time = ?6, \
                schedule_days_mask = ?7 \
             WHERE id = ?1",
            params![
                queue.id,
                queue.name,
                i64::from(queue.max_concurrent),
                i64::from(queue.schedule_enabled),
                queue.schedule_start_time,
                queue.schedule_stop_time,
                i64::from(queue.schedule_days_mask),
            ],
        )
        .map_err(|e| EngineError::InvalidQueue(e.to_string()))?;
    if updated == 0 {
        return Err(EngineError::InvalidQueue(format!(
            "queue '{}' not found",
            queue.id
        )));
    }
    Ok(())
}

fn delete_queue(conn: &Connection, id: &str) -> Result<(), EngineError> {
    if id == DEFAULT_QUEUE_ID {
        return Err(EngineError::InvalidQueue(
            "the built-in Default queue cannot be deleted".to_string(),
        ));
    }
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let next_pos = next_queue_position(&tx, DEFAULT_QUEUE_ID)?;
    tx.execute(
        "UPDATE downloads SET queue_id = ?1, queue_position = queue_position + ?2 WHERE queue_id = ?3",
        params![DEFAULT_QUEUE_ID, next_pos, id],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    let deleted = tx
        .execute("DELETE FROM queues WHERE id = ?1", params![id])
        .map_err(|e| EngineError::Database(e.to_string()))?;
    if deleted == 0 {
        return Err(EngineError::InvalidQueue(format!("queue '{id}' not found")));
    }
    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn reorder_queue(
    conn: &Connection,
    queue_id: &str,
    ordered_ids: &[String],
) -> Result<(), EngineError> {
    let _ = get_queue(conn, queue_id)?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut stmt = tx
        .prepare("UPDATE downloads SET queue_position = ?1 WHERE id = ?2 AND queue_id = ?3")
        .map_err(|e| EngineError::Database(e.to_string()))?;

    for (idx, dl_id) in ordered_ids.iter().enumerate() {
        stmt.execute(params![idx as i64, dl_id, queue_id])
            .map_err(|e| EngineError::Database(e.to_string()))?;
    }
    drop(stmt);

    tx.commit()
        .map_err(|e| EngineError::Database(e.to_string()))?;
    Ok(())
}

fn list_categories(conn: &Connection) -> Result<Vec<CategoryRecord>, EngineError> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, extensions_json, destination_dir, is_builtin, sort_order \
             FROM categories ORDER BY sort_order ASC, name ASC",
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let rows = stmt
        .query_map([], row_to_category)
        .map_err(|e| EngineError::Database(e.to_string()))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| EngineError::Database(e.to_string()))?);
    }
    Ok(out)
}

fn update_category(
    conn: &Connection,
    id: &str,
    extensions: &[String],
    destination_dir: Option<&str>,
) -> Result<CategoryRecord, EngineError> {
    let extensions_json =
        serde_json::to_string(extensions).map_err(|e| EngineError::Database(e.to_string()))?;
    let cleaned_dir = destination_dir
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let updated = conn
        .execute(
            "UPDATE categories SET extensions_json = ?2, destination_dir = ?3 WHERE id = ?1",
            params![id, extensions_json, cleaned_dir],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;
    if updated == 0 {
        return Err(EngineError::NotFound(format!("category '{id}'")));
    }

    conn.query_row(
        "SELECT id, name, extensions_json, destination_dir, is_builtin, sort_order \
         FROM categories WHERE id = ?1",
        params![id],
        row_to_category,
    )
    .map_err(|e| EngineError::Database(e.to_string()))
}

fn row_to_queue(row: &Row<'_>) -> rusqlite::Result<QueueRecord> {
    let max_concurrent: i64 = row.get(2)?;
    let schedule_enabled: i64 = row.get(3)?;
    let schedule_days_mask: i64 = row.get(6)?;
    let is_default: i64 = row.get(7)?;
    Ok(QueueRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        max_concurrent: u32::try_from(max_concurrent).unwrap_or(3).clamp(1, 16),
        schedule_enabled: schedule_enabled != 0,
        schedule_start_time: row.get(4)?,
        schedule_stop_time: row.get(5)?,
        schedule_days_mask: u8::try_from(schedule_days_mask).unwrap_or(0) & 0b0111_1111,
        is_default: is_default != 0,
        is_paused: false,
        created_at: row.get(8)?,
    })
}

fn row_to_category(row: &Row<'_>) -> rusqlite::Result<CategoryRecord> {
    let ext_raw: String = row.get(2)?;
    let extensions: Vec<String> = serde_json::from_str(&ext_raw).unwrap_or_default();
    let is_builtin: i64 = row.get(4)?;
    let sort_order: i64 = row.get(5)?;
    Ok(CategoryRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        extensions,
        destination_dir: row.get(3)?,
        is_builtin: is_builtin != 0,
        sort_order: i32::try_from(sort_order).unwrap_or(0),
    })
}

fn row_to_record(row: &Row<'_>) -> rusqlite::Result<DownloadRecord> {
    let status_raw: String = row.get(9)?;
    let status = DownloadStatus::parse(&status_raw).unwrap_or(DownloadStatus::Failed);
    let queue_position: i64 = row.get(12)?;
    let max_connections: i64 = row.get(14)?;
    let speed_limit_bps: Option<i64> = row.get(15)?;
    let headers_raw: String = row.get(16)?;
    let headers: BTreeMap<String, String> =
        serde_json::from_str(&headers_raw).unwrap_or_default();
    let total_bytes: Option<i64> = row.get(7)?;
    let downloaded_bytes: i64 = row.get(8)?;
    let accepts_ranges: i64 = row.get(19)?;
    let expected_algo: Option<String> = row.get(20)?;
    let computed_algo: Option<String> = row.get(22)?;
    let checksum_status_raw: String = row.get(24)?;
    let retry_count: i64 = row.get(25)?;
    let kind_raw: String = row.get(26)?;
    let media_format_raw: Option<String> = row.get(27)?;
    let media_format_label: Option<String> = row.get(28)?;
    let media_playlist: i64 = row.get(29)?;
    let torrent_info_raw: Option<String> = row.get(33)?;
    let torrent_info: Option<TorrentInfo> = torrent_info_raw
        .as_deref()
        .and_then(|raw| serde_json::from_str(raw).ok());

    Ok(DownloadRecord {
        id: row.get(0)?,
        url: row.get(1)?,
        final_url: row.get(2)?,
        filename: row.get(3)?,
        destination_dir: row.get(4)?,
        temp_path: row.get(5)?,
        final_path: row.get(6)?,
        total_bytes: total_bytes.and_then(|v| u64::try_from(v).ok()),
        downloaded_bytes: u64::try_from(downloaded_bytes).unwrap_or(0),
        speed_bps: 0,
        eta_seconds: None,
        status,
        error_message: row.get(10)?,
        etag: row.get(17)?,
        last_modified: row.get(18)?,
        accepts_ranges: accepts_ranges != 0,
        queue_id: row.get(11)?,
        queue_position,
        category_id: row.get(13)?,
        max_connections: u32::try_from(max_connections).unwrap_or(8).clamp(1, 16),
        speed_limit_bps: speed_limit_bps.and_then(|v| u64::try_from(v).ok()),
        headers,
        expected_checksum_algo: expected_algo.as_deref().and_then(ChecksumAlgorithm::parse),
        expected_checksum_hex: row.get(21)?,
        computed_checksum_algo: computed_algo.as_deref().and_then(ChecksumAlgorithm::parse),
        computed_checksum_hex: row.get(23)?,
        checksum_status: ChecksumStatus::parse(&checksum_status_raw)
            .unwrap_or(ChecksumStatus::Unverified),
        retry_count: u32::try_from(retry_count).unwrap_or(0),
        segments: Vec::new(),
        file_missing: false,
        kind: DownloadKind::parse(&kind_raw).unwrap_or(DownloadKind::Http),
        media_format: media_format_raw
            .as_deref()
            .and_then(MediaFormatPreset::parse),
        media_format_label,
        media_playlist: media_playlist != 0,
        torrent_info,
        created_at: row.get(30)?,
        updated_at: row.get(31)?,
        completed_at: row.get(32)?,
    })
}
