use std::fs::{File, OpenOptions};
use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use bytes::Bytes;

use crate::error::EngineError;

/// Safe, cross-platform positional file writer backed by OS `seek_write` / `write_at`
/// executed on Tokio's blocking thread pool so async workers never stall.
#[derive(Clone)]
pub struct PositionalFile {
    file: Arc<File>,
}

impl PositionalFile {
    /// Opens or creates the `.phierdl.part` file and pre-allocates `total_bytes` when new.
    pub async fn open_or_create(path: PathBuf, total_bytes: u64, resume: bool) -> Result<Self, EngineError> {
        let file = tokio::task::spawn_blocking(move || -> io::Result<File> {
            let mut opts = OpenOptions::new();
            opts.read(true).write(true).create(true);
            if !resume {
                opts.truncate(true);
            }
            let file = opts.open(&path)?;
            if !resume || file.metadata()?.len() != total_bytes {
                file.set_len(total_bytes)?;
            }
            Ok(file)
        })
        .await
        .map_err(|e| EngineError::Io(io::Error::other(e.to_string())))??;

        Ok(Self {
            file: Arc::new(file),
        })
    }

    /// Writes `data` completely at `offset` without mutating any shared seek cursor.
    pub async fn write_all_at(&self, offset: u64, data: Bytes) -> Result<(), EngineError> {
        let file = Arc::clone(&self.file);
        tokio::task::spawn_blocking(move || write_all_at_sync(&file, offset, &data))
            .await
            .map_err(|e| EngineError::Io(io::Error::other(e.to_string())))??;
        Ok(())
    }

    /// Flushes OS buffers to disk before atomic rename.
    pub async fn sync_data(&self) -> Result<(), EngineError> {
        let file = Arc::clone(&self.file);
        tokio::task::spawn_blocking(move || file.sync_data())
            .await
            .map_err(|e| EngineError::Io(io::Error::other(e.to_string())))??;
        Ok(())
    }
}

#[cfg(windows)]
fn write_all_at_sync(file: &File, mut offset: u64, mut buf: &[u8]) -> io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buf.is_empty() {
        let written = file.seek_write(buf, offset)?;
        if written == 0 {
            return Err(io::Error::new(
                io::ErrorKind::WriteZero,
                "failed to write whole buffer at offset",
            ));
        }
        offset = offset.saturating_add(written as u64);
        buf = &buf[written..];
    }
    Ok(())
}

#[cfg(unix)]
fn write_all_at_sync(file: &File, mut offset: u64, mut buf: &[u8]) -> io::Result<()> {
    use std::os::unix::fs::FileExt;
    while !buf.is_empty() {
        let written = file.write_at(buf, offset)?;
        if written == 0 {
            return Err(io::Error::new(
                io::ErrorKind::WriteZero,
                "failed to write whole buffer at offset",
            ));
        }
        offset = offset.saturating_add(written as u64);
        buf = &buf[written..];
    }
    Ok(())
}
