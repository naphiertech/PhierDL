CREATE TABLE IF NOT EXISTS queues (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    max_concurrent INTEGER NOT NULL DEFAULT 3,
    schedule_enabled INTEGER NOT NULL DEFAULT 0,
    schedule_start_time TEXT,
    schedule_stop_time TEXT,
    schedule_days_mask INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    extensions_json TEXT NOT NULL,
    destination_dir TEXT,
    is_builtin INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS downloads (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    final_url TEXT,
    filename TEXT NOT NULL,
    destination_dir TEXT NOT NULL,
    temp_path TEXT,
    final_path TEXT,
    total_bytes INTEGER,
    downloaded_bytes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    error_code TEXT,
    error_message TEXT,
    queue_id TEXT NOT NULL REFERENCES queues(id),
    queue_position INTEGER NOT NULL DEFAULT 0,
    category_id TEXT REFERENCES categories(id),
    max_connections INTEGER NOT NULL DEFAULT 8,
    speed_limit_bps INTEGER,
    headers_json TEXT NOT NULL DEFAULT '{}',
    etag TEXT,
    last_modified TEXT,
    accepts_ranges INTEGER NOT NULL DEFAULT 0,
    expected_checksum_algo TEXT,
    expected_checksum_hex TEXT,
    computed_checksum_algo TEXT,
    computed_checksum_hex TEXT,
    checksum_status TEXT NOT NULL DEFAULT 'unverified',
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS segments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    download_id TEXT NOT NULL REFERENCES downloads(id) ON DELETE CASCADE,
    index_num INTEGER NOT NULL,
    start_byte INTEGER NOT NULL,
    end_byte INTEGER NOT NULL,
    current_byte INTEGER NOT NULL,
    status TEXT NOT NULL,
    UNIQUE(download_id, index_num)
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status);
CREATE INDEX IF NOT EXISTS idx_downloads_queue ON downloads(queue_id, queue_position);
CREATE INDEX IF NOT EXISTS idx_downloads_created ON downloads(created_at DESC);

INSERT OR IGNORE INTO queues (id, name, max_concurrent, is_default, created_at)
VALUES ('default', 'Default', 3, 1, '1970-01-01T00:00:00Z');

INSERT OR IGNORE INTO categories (id, name, extensions_json, is_builtin, sort_order) VALUES
    ('documents', 'Documents', '["pdf","doc","docx","xls","xlsx","ppt","pptx","txt","md","csv","epub"]', 1, 1),
    ('archives', 'Archives', '["zip","tar","gz","tgz","bz2","xz","7z","rar","zst"]', 1, 2),
    ('video', 'Video', '["mp4","mkv","mov","avi","webm","flv","wmv","m4v"]', 1, 3),
    ('audio', 'Audio', '["mp3","flac","wav","ogg","aac","m4a","opus"]', 1, 4),
    ('software', 'Software', '["exe","msi","dmg","pkg","deb","rpm","appimage","apk","iso"]', 1, 5),
    ('images', 'Images', '["png","jpg","jpeg","webp","gif","svg","bmp","tiff","ico","avif"]', 1, 6),
    ('other', 'Other', '[]', 1, 7);
