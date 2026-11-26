use std::collections::BTreeMap;
use std::path::PathBuf;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, Row, params};
use tokio::sync::{mpsc, oneshot};

use crate::error::EngineError;
use crate::model::{DownloadRecord, DownloadStatus};

const MIGRATION_0001: &str = include_str!("migrations/0001_initial.sql");

pub const DEFAULT_QUEUE_ID: &str = "default";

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
}

impl DbHandle {
    pub async fn open(db_path: PathBuf) -> Result<Self, EngineError> {
        if let Some(parent) = db_path.parent()
            && !parent.as_os_str().is_empty()
        {
            std::fs::create_dir_all(parent)?;
        }

        let (tx, mut rx) = mpsc::channel::<DbCommand>(256);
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
                    }
                }
            })
            .map_err(|e| EngineError::Database(format!("failed to spawn sqlite thread: {e}")))?;

        init_rx.await.map_err(|_| EngineError::ChannelClosed)??;

        Ok(Self { tx })
    }

    pub async fn insert_download(&self, record: DownloadRecord) -> Result<(), EngineError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(DbCommand::InsertDownload { record, reply })
            .await
            .map_err(|_| EngineError::ChannelClosed)?;
        rx.await.map_err(|_| EngineError::ChannelClosed)?
    }

    pub async fn get_download(&self, id: String) -> Result<DownloadRecord, EngineError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(DbCommand::GetDownload { id, reply })
            .await
            .map_err(|_| EngineError::ChannelClosed)?;
        rx.await.map_err(|_| EngineError::ChannelClosed)?
    }

    pub async fn list_downloads(&self) -> Result<Vec<DownloadRecord>, EngineError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(DbCommand::ListDownloads { reply })
            .await
            .map_err(|_| EngineError::ChannelClosed)?;
        rx.await.map_err(|_| EngineError::ChannelClosed)?
    }

    pub async fn update_download(&self, record: DownloadRecord) -> Result<(), EngineError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(DbCommand::UpdateDownload { record, reply })
            .await
            .map_err(|_| EngineError::ChannelClosed)?;
        rx.await.map_err(|_| EngineError::ChannelClosed)?
    }
}

fn open_and_migrate(db_path: &PathBuf) -> Result<Connection, EngineError> {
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

    conn.execute(
        "INSERT INTO downloads (
            id, url, final_url, filename, destination_dir, temp_path, final_path,
            total_bytes, downloaded_bytes, status, error_message, queue_id,
            headers_json, etag, last_modified, accepts_ranges,
            created_at, updated_at, completed_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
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
            headers_json,
            record.etag,
            record.last_modified,
            i64::from(record.accepts_ranges),
            record.created_at,
            record.updated_at,
            record.completed_at,
        ],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    Ok(())
}

fn update_download(conn: &Connection, record: &DownloadRecord) -> Result<(), EngineError> {
    let headers_json =
        serde_json::to_string(&record.headers).map_err(|e| EngineError::Database(e.to_string()))?;

    conn.execute(
        "UPDATE downloads SET
            final_url = ?2,
            filename = ?3,
            destination_dir = ?4,
            temp_path = ?5,
            final_path = ?6,
            total_bytes = ?7,
            downloaded_bytes = ?8,
            status = ?9,
            error_message = ?10,
            headers_json = ?11,
            etag = ?12,
            last_modified = ?13,
            accepts_ranges = ?14,
            updated_at = ?15,
            completed_at = ?16
         WHERE id = ?1",
        params![
            record.id,
            record.final_url,
            record.filename,
            record.destination_dir,
            record.temp_path,
            record.final_path,
            record.total_bytes.map(|v| v as i64),
            record.downloaded_bytes as i64,
            record.status.as_str(),
            record.error_message,
            headers_json,
            record.etag,
            record.last_modified,
            i64::from(record.accepts_ranges),
            record.updated_at,
            record.completed_at,
        ],
    )
    .map_err(|e| EngineError::Database(e.to_string()))?;

    Ok(())
}

fn get_download(conn: &Connection, id: &str) -> Result<DownloadRecord, EngineError> {
    let record = conn
        .query_row(
            "SELECT
                id, url, final_url, filename, destination_dir, temp_path, final_path,
                total_bytes, downloaded_bytes, status, error_message, queue_id,
                headers_json, etag, last_modified, accepts_ranges,
                created_at, updated_at, completed_at
             FROM downloads WHERE id = ?1",
            params![id],
            row_to_record,
        )
        .optional()
        .map_err(|e| EngineError::Database(e.to_string()))?;

    record.ok_or_else(|| EngineError::NotFound(id.to_string()))
}

fn list_downloads(conn: &Connection) -> Result<Vec<DownloadRecord>, EngineError> {
    let mut stmt = conn
        .prepare(
            "SELECT
                id, url, final_url, filename, destination_dir, temp_path, final_path,
                total_bytes, downloaded_bytes, status, error_message, queue_id,
                headers_json, etag, last_modified, accepts_ranges,
                created_at, updated_at, completed_at
             FROM downloads ORDER BY created_at DESC",
        )
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let rows = stmt
        .query_map([], row_to_record)
        .map_err(|e| EngineError::Database(e.to_string()))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| EngineError::Database(e.to_string()))?);
    }
    Ok(out)
}

fn row_to_record(row: &Row<'_>) -> rusqlite::Result<DownloadRecord> {
    let status_raw: String = row.get(9)?;
    let status = DownloadStatus::parse(&status_raw).unwrap_or(DownloadStatus::Failed);
    let headers_raw: String = row.get(12)?;
    let headers: BTreeMap<String, String> =
        serde_json::from_str(&headers_raw).unwrap_or_default();
    let total_bytes: Option<i64> = row.get(7)?;
    let downloaded_bytes: i64 = row.get(8)?;
    let accepts_ranges: i64 = row.get(15)?;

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
        etag: row.get(13)?,
        last_modified: row.get(14)?,
        accepts_ranges: accepts_ranges != 0,
        queue_id: row.get(11)?,
        headers,
        created_at: row.get(16)?,
        updated_at: row.get(17)?,
        completed_at: row.get(18)?,
    })
}
