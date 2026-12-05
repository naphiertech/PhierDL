use std::collections::HashSet;

use url::Url;

const DOWNLOADABLE_EXTENSIONS: &[&str] = &[
    "zip", "tar", "gz", "tgz", "7z", "rar", "xz", "bz2", "zst", "exe", "msi", "dmg", "pkg", "deb",
    "rpm", "appimage", "iso", "img", "pdf", "epub", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "mp4", "mkv", "webm", "mov", "avi", "mp3", "flac", "wav", "ogg", "m4a", "apk", "bin", "whl",
    "jar", "war", "torrent",
];

const MAX_SEEN_URLS: usize = 512;

/// Pure URL detector for quiet clipboard monitoring.
/// Accepts single-line HTTP/HTTPS URLs whose path ends in a common downloadable extension
/// or carries an explicit download query hint.
pub fn extract_downloadable_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 || trimmed.chars().any(char::is_whitespace) {
        return None;
    }

    if phierdl_engine::is_magnet_url(trimmed)
        && phierdl_engine::normalize_torrent_url(trimmed).is_ok()
    {
        return Some(trimmed.to_string());
    }

    let parsed = Url::parse(trimmed).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    parsed.host_str()?;

    let has_download_ext = parsed
        .path_segments()
        .and_then(|mut segs| segs.next_back())
        .and_then(|last| last.rsplit_once('.').map(|(_, ext)| ext))
        .is_some_and(|ext| {
            let lower = ext.to_ascii_lowercase();
            DOWNLOADABLE_EXTENSIONS.contains(&lower.as_str())
        });

    let has_download_query = parsed.query_pairs().any(|(k, v)| {
        let key = k.to_ascii_lowercase();
        (key == "download" && (v == "1" || v.eq_ignore_ascii_case("true")))
            || (key == "response-content-disposition"
                && v.to_ascii_lowercase().contains("attachment"))
    });

    if has_download_ext
        || has_download_query
        || phierdl_engine::is_media_site_url(parsed.as_str())
    {
        Some(parsed.to_string())
    } else {
        None
    }
}

/// Deduplicating stateful watcher over repeated clipboard reads.
#[derive(Default)]
pub struct ClipboardUrlWatcher {
    initialized: bool,
    last_raw: Option<String>,
    seen_urls: HashSet<String>,
}

impl ClipboardUrlWatcher {
    pub fn new() -> Self {
        Self::default()
    }

    /// Resets state when monitoring is disabled so re-enabling ignores stale clipboard text.
    pub fn reset(&mut self) {
        self.initialized = false;
        self.last_raw = None;
    }

    /// Processes a clipboard text reading, returning `Some(url)` only for newly copied,
    /// unseen downloadable HTTP/HTTPS URLs. The very first read after enabling seeds `last_raw`
    /// without firing a notification.
    pub fn observe(&mut self, current_raw: &str) -> Option<String> {
        if !self.initialized {
            self.initialized = true;
            self.last_raw = Some(current_raw.to_string());
            return None;
        }

        if self.last_raw.as_deref() == Some(current_raw) {
            return None;
        }
        self.last_raw = Some(current_raw.to_string());

        let url = extract_downloadable_url(current_raw)?;
        if self.seen_urls.len() >= MAX_SEEN_URLS {
            self.seen_urls.clear();
        }
        if self.seen_urls.insert(url.clone()) {
            Some(url)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{ClipboardUrlWatcher, extract_downloadable_url};

    #[test]
    fn extracts_downloadable_urls_and_rejects_plain_pages() {
        assert_eq!(
            extract_downloadable_url("https://example.com/releases/app-v1.0.tar.gz"),
            Some("https://example.com/releases/app-v1.0.tar.gz".to_string())
        );
        assert_eq!(
            extract_downloadable_url("  https://cdn.example.com/installer.exe?sig=abc  "),
            Some("https://cdn.example.com/installer.exe?sig=abc".to_string())
        );
        assert_eq!(
            extract_downloadable_url("https://files.example.com/item?id=42&download=1"),
            Some("https://files.example.com/item?id=42&download=1".to_string())
        );
        assert_eq!(
            extract_downloadable_url(
                "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu"
            ),
            Some(
                "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu".to_string()
            )
        );
        assert_eq!(
            extract_downloadable_url("https://releases.ubuntu.com/ubuntu-24.04.torrent"),
            Some("https://releases.ubuntu.com/ubuntu-24.04.torrent".to_string())
        );
        assert_eq!(extract_downloadable_url("https://example.com/docs"), None);
        assert_eq!(extract_downloadable_url("ftp://example.com/a.zip"), None);
        assert_eq!(
            extract_downloadable_url("https://example.com/a.zip\nhttps://example.com/b.zip"),
            None
        );
    }

    #[test]
    fn watcher_ignores_initial_clipboard_and_deduplicates_repeats() {
        let mut watcher = ClipboardUrlWatcher::new();
        assert_eq!(watcher.observe("https://example.com/existing.zip"), None);
        assert_eq!(watcher.observe("https://example.com/existing.zip"), None);

        assert_eq!(
            watcher.observe("https://example.com/new.iso"),
            Some("https://example.com/new.iso".to_string())
        );
        // Same URL read again or copied later is deduplicated.
        assert_eq!(watcher.observe("https://example.com/new.iso"), None);
        assert_eq!(watcher.observe("plain text"), None);
        assert_eq!(watcher.observe("https://example.com/new.iso"), None);
    }
}
