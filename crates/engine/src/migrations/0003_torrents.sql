ALTER TABLE downloads ADD COLUMN torrent_info_json TEXT;

CREATE TABLE IF NOT EXISTS torrent_sources (
    download_id TEXT PRIMARY KEY REFERENCES downloads(id) ON DELETE CASCADE,
    source_bytes BLOB NOT NULL,
    updated_at TEXT NOT NULL
);
