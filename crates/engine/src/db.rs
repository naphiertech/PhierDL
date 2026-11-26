use std::collections::BTreeMap;
use std::path::PathBuf;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, Row, params};
use tokio::sync::{mpsc, oneshot};

use crate::error::EngineError;
use crate::model::{
    ChecksumAlgorithm, ChecksumStatus, DownloadRecord, DownloadStatus, GlobalSpeedLimit,
    SegmentRecord, SegmentStatus,
};

const MIGRATION_0001: &str = include_str!("migrations/0001_initial.sql");
const DOWNLOAD_COLUMNS: &str = "id, url, final_url, filename, destination_dir, temp_path, final_path, \
    total_bytes, downloaded_bytes, status, error_message, queue_id, max_connections, \
    speed_limit_bps, headers_json, etag, last_modified, accepts_ranges, \
    expected_checksum_algo, expected_checksum_hex, computed_checksum_algo, \
    computed_checksum_hex, checksum_status, retry_count, \
    created_at, updated_at, completed_at";

pub const DEFAULT_QUEUE_ID: &str = "default";
const SETTING_GLOBAL_LIMIT_ENABLED: &str = "global_speed_limit_enabled";
const SETTING_GLOBAL_LIMIT_BPS: &str = "global_speed_limit_bps";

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
    UpdateDownload {
        record: DownloadRecord,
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
        reply: oneshot::Sender<Result<usize, EngineError>>,
    },
    GetGlobalSpeedLimit {
        reply: oneshot::Sender<Result<GlobalSpeedLimit, EngineError>>,
    },
    SetGlobalSpeedLimit {
        limit: GlobalSpeedLimit,
        reply: oneshot::Sender<Result<(), EngineError>>,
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
                    match cmd {
                        DbCommand::InsertDownload { record, reply } => {
                            let _ = reply.send(insert_download(&conn, &record));
                        }
                        DbCommand::GetDownload { id, reply } => {
                            let _ = reply.send(get_download(&conn, &id));
                        }
                        DbCommand::ListDownloads { reply } => {
                            let _ = reply.send(list_downloads(&conn));
                        }
                        DbCommand::UpdateDownload { record, reply } => {
                            let _ = reply.send(update_download(&conn, &record));
                        }
                        DbCommand::CheckpointProgress {
                            id,
                            downloaded_bytes,
                            segments,
                            reply,
                        } => {
                            let _ = reply.send(checkpoint_progress(
                                &conn,
                                &id,
                                downloaded_bytes,
                                &segments,
                            ));
                        }
                        DbCommand::ReplaceSegments {
                            download_id,
                            segments,
                            reply,
                        } => {
                            let _ = reply.send(replace_segments(&conn, &download_id, &segments));
                        }
                        DbCommand::RecoverInterrupted { reply } => {
                            let _ = reply.send(recover_interrupted(&conn));
                        }
                        DbCommand::GetGlobalSpeedLimit { reply } => {
                            let _ = reply.send(get_global_speed_limit(&conn));
                        }
                        DbCommand::SetGlobalSpeedLimit { limit, reply } => {
                            let _ = reply.send(set_global_speed_limit(&conn, limit));
                        }
                    }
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

    pub async fn update_download(&self, record: DownloadRecord) -> Result<(), EngineError> {
        self.call(|reply| DbCommand::UpdateDownload { record, reply })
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

    pub async fn recover_interrupted(&self) -> Result<usize, EngineError> {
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

    Ok(conn)
}

fn insert_download(conn: &Connection, record: &DownloadRecord) -> Result<(), EngineError> {
    let headers_json =
        serde_json::to_string(&record.headers).map_err(|e| EngineError::Database(e.to_string()))?;

    let sql = format!(
        "INSERT INTO downloads ({DOWNLOAD_COLUMNS}) VALUES (\
         ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, \
         ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27)"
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
            record.created_at,
            record.updated_at,
            record.completed_at,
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

    conn.execute(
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
            max_connections = ?12,
            speed_limit_bps = ?13,
            headers_json = ?14,
            etag = ?15,
            last_modified = ?16,
            accepts_ranges = ?17,
            expected_checksum_algo = ?18,
            expected_checksum_hex = ?19,
            computed_checksum_algo = ?20,
            computed_checksum_hex = ?21,
            checksum_status = ?22,
            retry_count = ?23,
            updated_at = ?24,
            completed_at = ?25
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
            record.updated_at,
            record.completed_at,
        ],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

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
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let rows = stmt
        .query_map([], row_to_record)
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut out = Vec::new();
    for row in rows {
        let mut rec = row.map_err(|e| EngineError::Database(e.to_string()))?;
        rec.segments = load_segments(conn, &rec.id)?;
        out.push(rec);
    }
    Ok(out)
}

fn recover_interrupted(conn: &Connection) -> Result<usize, EngineError> {
    let now = Utc::now().to_rfc3339();
    let changed = conn
        .execute(
            "UPDATE downloads SET status = 'paused', updated_at = ?1 \
             WHERE status IN ('queued', 'probing', 'downloading', 'verifying')",
            params![now],
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;

    conn.execute(
        "UPDATE segments SET status = 'paused' WHERE status = 'active'",
        [],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    Ok(changed)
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
    set_setting(
        conn,
        SETTING_GLOBAL_LIMIT_ENABLED,
        if limit.enabled { "true" } else { "false" },
    )?;
    set_setting(conn, SETTING_GLOBAL_LIMIT_BPS, &limit.limit_bps.to_string())?;
    Ok(())
}

fn row_to_record(row: &Row<'_>) -> rusqlite::Result<DownloadRecord> {
    let status_raw: String = row.get(9)?;
    let status = DownloadStatus::parse(&status_raw).unwrap_or(DownloadStatus::Failed);
    let max_connections: i64 = row.get(12)?;
    let speed_limit_bps: Option<i64> = row.get(13)?;
    let headers_raw: String = row.get(14)?;
    let headers: BTreeMap<String, String> =
        serde_json::from_str(&headers_raw).unwrap_or_default();
    let total_bytes: Option<i64> = row.get(7)?;
    let downloaded_bytes: i64 = row.get(8)?;
    let accepts_ranges: i64 = row.get(17)?;
    let expected_algo: Option<String> = row.get(18)?;
    let computed_algo: Option<String> = row.get(20)?;
    let checksum_status_raw: String = row.get(22)?;
    let retry_count: i64 = row.get(23)?;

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
        etag: row.get(15)?,
        last_modified: row.get(16)?,
        accepts_ranges: accepts_ranges != 0,
        queue_id: row.get(11)?,
        max_connections: u32::try_from(max_connections).unwrap_or(8).clamp(1, 16),
        speed_limit_bps: speed_limit_bps.and_then(|v| u64::try_from(v).ok()),
        headers,
        expected_checksum_algo: expected_algo.as_deref().and_then(ChecksumAlgorithm::parse),
        expected_checksum_hex: row.get(19)?,
        computed_checksum_algo: computed_algo.as_deref().and_then(ChecksumAlgorithm::parse),
        computed_checksum_hex: row.get(21)?,
        checksum_status: ChecksumStatus::parse(&checksum_status_raw)
            .unwrap_or(ChecksumStatus::Unverified),
        retry_count: u32::try_from(retry_count).unwrap_or(0),
        segments: Vec::new(),
        created_at: row.get(24)?,
        updated_at: row.get(25)?,
        completed_at: row.get(26)?,
    })
}
