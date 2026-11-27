ALTER TABLE downloads ADD COLUMN download_kind TEXT NOT NULL DEFAULT 'http';
ALTER TABLE downloads ADD COLUMN media_format TEXT;
ALTER TABLE downloads ADD COLUMN media_format_label TEXT;
ALTER TABLE downloads ADD COLUMN media_playlist INTEGER NOT NULL DEFAULT 0;
