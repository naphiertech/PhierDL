use std::collections::{HashMap, HashSet};
use std::net::{Ipv6Addr, SocketAddr};
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use bytes::Bytes;
use librqbit::api::TorrentIdOrHash;
use librqbit::dht::DhtPersistenceConfig;
use librqbit::limits::LimitsConfig;
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, DhtSessionConfig, ListenerMode,
    ListenerOptions, ManagedTorrent, Session, SessionOptions, TorrentStats, TorrentStatsState,
    torrent_from_bytes,
};
use reqwest::Client;
use tokio::sync::OnceCell;
use url::Url;

use crate::error::EngineError;
use crate::model::{AppSettings, TorrentFileEntry, TorrentInfo, TorrentProbeResult};

/// Default timeout when resolving magnet link metadata over DHT/peers in `probe_torrent`.
pub const DEFAULT_MAGNET_PROBE_TIMEOUT: Duration = Duration::from_secs(45);

/// Maximum accepted `.torrent` file size (16 MiB) to guard against accidental huge file drops.
pub const MAX_TORRENT_FILE_BYTES: usize = 16 * 1024 * 1024;

/// Returns `true` when `raw` is a `magnet:?...` URI (case-insensitive scheme).
pub fn is_magnet_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.len() >= 8 && trimmed[..8].eq_ignore_ascii_case("magnet:?")
}

/// Returns `true` when `raw` is a bare 40-char hex SHA-1 or 32-char Base32 BitTorrent v1 infohash.
pub fn is_bare_info_hash(raw: &str) -> bool {
    let trimmed = raw.trim();
    (trimmed.len() == 40 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()))
        || (trimmed.len() == 32 && decode_base32_infohash(trimmed).is_some())
}

/// Returns `true` when `raw` is an HTTP(S) URL whose path ends in `.torrent` (ignoring query/fragment).
pub fn is_torrent_http_url(raw: &str) -> bool {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return false;
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return false;
    }
    parsed
        .path_segments()
        .and_then(|mut segs| segs.next_back())
        .is_some_and(|seg| seg.to_ascii_lowercase().ends_with(".torrent"))
}

/// Returns `true` when `raw` looks like a magnet URI, bare BitTorrent infohash, or `.torrent` URL.
pub fn is_torrent_input(raw: &str) -> bool {
    is_magnet_url(raw) || is_bare_info_hash(raw) || is_torrent_http_url(raw)
}

/// Returns `true` when `raw` is a pure BitTorrent v2-only magnet (`xt=urn:btmh:` without `xt=urn:btih:`).
pub fn is_v2_only_magnet(raw: &str) -> bool {
    if !is_magnet_url(raw) {
        return false;
    }
    let query = &raw.trim()[8..];
    let mut has_btih = false;
    let mut has_btmh = false;
    for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
        if key.eq_ignore_ascii_case("xt") {
            let lower = value.to_ascii_lowercase();
            if lower.starts_with("urn:btih:") {
                has_btih = true;
            } else if lower.starts_with("urn:btmh:") {
                has_btmh = true;
            }
        }
    }
    has_btmh && !has_btih
}

/// Decodes a 32-character RFC 4648 Base32 BitTorrent v1 infohash into 40-character lowercase hex.
pub fn decode_base32_infohash(raw: &str) -> Option<String> {
    if raw.len() != 32 {
        return None;
    }
    let mut out = [0u8; 20];
    let mut bit_buf: u64 = 0;
    let mut bits_in_buf: u32 = 0;
    let mut out_idx = 0usize;

    for byte in raw.bytes() {
        let val: u8 = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a',
            b'2'..=b'7' => byte - b'2' + 26,
            _ => return None,
        };
        bit_buf = (bit_buf << 5) | u64::from(val);
        bits_in_buf += 5;
        if bits_in_buf >= 8 {
            bits_in_buf -= 8;
            if out_idx >= out.len() {
                return None;
            }
            out[out_idx] = ((bit_buf >> bits_in_buf) & 0xFF) as u8;
            out_idx += 1;
        }
    }
    if out_idx != 20 || bits_in_buf != 0 {
        return None;
    }

    let mut hex = String::with_capacity(40);
    for b in out {
        hex.push_str(&format!("{b:02x}"));
    }
    Some(hex)
}

/// Extracts the 40-char lowercase hex SHA-1 infohash from a `magnet:` URI or bare infohash.
pub fn parse_magnet_info_hash(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() == 40 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Some(trimmed.to_ascii_lowercase());
    }
    if let Some(hex) = decode_base32_infohash(trimmed) {
        return Some(hex);
    }
    if !is_magnet_url(trimmed) {
        return None;
    }
    let query = &trimmed[8..];
    for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
        if key.eq_ignore_ascii_case("xt") {
            let trimmed_val = value.trim();
            if trimmed_val.len() > 9 && trimmed_val[..9].eq_ignore_ascii_case("urn:btih:") {
                let hash_part = &trimmed_val[9..];
                if hash_part.len() == 40 && hash_part.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Some(hash_part.to_ascii_lowercase());
                }
                if let Some(hex) = decode_base32_infohash(hash_part) {
                    return Some(hex);
                }
            }
        }
    }
    None
}

/// Extracts the human-readable `dn=` display name from a `magnet:` URI when present.
pub fn parse_magnet_display_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if !is_magnet_url(trimmed) {
        return None;
    }
    let query = &trimmed[8..];
    for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
        if key.eq_ignore_ascii_case("dn") {
            let name = value.trim();
            if !name.is_empty() {
                return Some(name.to_string());
            }
        }
    }
    None
}

/// Extracts all tracker (`tr=`) URLs from a `magnet:` URI.
pub fn parse_magnet_trackers(raw: &str) -> Vec<String> {
    let trimmed = raw.trim();
    if !is_magnet_url(trimmed) {
        return Vec::new();
    }
    let query = &trimmed[8..];
    let mut trackers = Vec::new();
    for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
        if key.eq_ignore_ascii_case("tr") {
            let tr = value.trim();
            if !tr.is_empty() && !trackers.iter().any(|existing| existing == tr) {
                trackers.push(tr.to_string());
            }
        }
    }
    trackers
}

/// Validates and normalizes a magnet URI, bare infohash, or HTTP(S) `.torrent` URL.
pub fn normalize_torrent_url(raw: &str) -> Result<String, EngineError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(EngineError::InvalidUrl(
            "torrent URL or magnet link cannot be empty".to_string(),
        ));
    }

    if is_v2_only_magnet(trimmed) {
        return Err(EngineError::InvalidUrl(
            "Pure BitTorrent v2-only magnets (urn:btmh without urn:btih) are not yet supported. Use a BitTorrent v1 or hybrid v1+v2 torrent/magnet.".to_string(),
        ));
    }

    if is_bare_info_hash(trimmed) {
        let hex = parse_magnet_info_hash(trimmed)
            .ok_or_else(|| EngineError::InvalidUrl(format!("invalid BitTorrent infohash: {trimmed}")))?;
        return Ok(format!("magnet:?xt=urn:btih:{hex}"));
    }

    if is_magnet_url(trimmed) {
        if parse_magnet_info_hash(trimmed).is_none() {
            return Err(EngineError::InvalidUrl(
                "magnet link is missing a valid BitTorrent v1 infohash (xt=urn:btih:...)".to_string(),
            ));
        }
        return Ok(trimmed.to_string());
    }

    let parsed = Url::parse(trimmed)
        .map_err(|_| EngineError::InvalidUrl(format!("invalid torrent URL: {trimmed}")))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(EngineError::InvalidUrl(format!(
            "unsupported torrent scheme '{}': expected magnet:, http:, or https:",
            parsed.scheme()
        )));
    }
    Ok(trimmed.to_string())
}

/// Decodes base64-encoded `.torrent` metainfo bytes, enforcing size limits.
pub fn decode_torrent_bytes_b64(encoded: &str) -> Result<Vec<u8>, EngineError> {
    let cleaned = encoded.trim();
    if cleaned.is_empty() {
        return Err(EngineError::InvalidUrl(
            "torrent file payload is empty".to_string(),
        ));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(cleaned)
        .map_err(|err| EngineError::InvalidUrl(format!("invalid base64 torrent payload: {err}")))?;
    if bytes.is_empty() || bytes.len() > MAX_TORRENT_FILE_BYTES {
        return Err(EngineError::InvalidUrl(format!(
            "torrent file size ({} bytes) is outside allowed bounds",
            bytes.len()
        )));
    }
    Ok(bytes)
}

/// Parses `.torrent` bencoded bytes synchronously without any network I/O.
pub fn parse_torrent_bytes_metadata(bytes: &[u8]) -> Result<TorrentProbeResult, EngineError> {
    if bytes.is_empty() || bytes.len() > MAX_TORRENT_FILE_BYTES {
        return Err(EngineError::InvalidUrl(format!(
            "torrent file size ({} bytes) is outside allowed bounds",
            bytes.len()
        )));
    }

    let parsed = torrent_from_bytes(bytes).map_err(|err| {
        let msg = err.to_string();
        if msg.contains("file tree") || msg.contains("meta version") || msg.contains("pieces") {
            EngineError::InvalidUrl(format!(
                "Pure BitTorrent v2-only .torrent files without v1 pieces are not yet supported ({msg})"
            ))
        } else {
            EngineError::InvalidUrl(format!("invalid .torrent file: {msg}"))
        }
    })?;

    let info_hash = parsed.info_hash.as_string();
    let mut trackers = Vec::new();
    for tr in parsed.iter_announce() {
        let s = String::from_utf8_lossy(tr.as_ref()).trim().to_string();
        if !s.is_empty() && !trackers.iter().any(|existing| existing == &s) {
            trackers.push(s);
        }
    }
    let validated = parsed
        .info
        .data
        .validate()
        .map_err(|err| EngineError::InvalidUrl(format!("invalid torrent info dictionary: {err}")))?;

    let name = validated
        .name()
        .map(|n| n.into_owned())
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| format!("torrent-{info_hash}"));

    let mut files = Vec::new();
    let mut total_bytes = 0u64;
    for (index, details) in validated.iter_file_details().enumerate() {
        let rel = details
            .filename
            .to_pathbuf()
            .to_string_lossy()
            .replace('\\', "/");
        total_bytes = total_bytes.saturating_add(details.len);
        files.push(TorrentFileEntry {
            index,
            path: rel,
            length: details.len,
            downloaded_bytes: 0,
            selected: true,
        });
    }

    let is_private = validated.info().private;
    let torrent_bytes_b64 = Some(base64::engine::general_purpose::STANDARD.encode(bytes));

    Ok(TorrentProbeResult {
        info_hash,
        name,
        total_bytes,
        is_private,
        trackers,
        files,
        torrent_bytes_b64,
    })
}

/// Computes share ratio (`uploaded / downloaded`), guarding division by zero.
pub fn compute_share_ratio(uploaded_bytes: u64, downloaded_bytes: u64) -> f64 {
    if downloaded_bytes == 0 {
        0.0
    } else {
        (uploaded_bytes as f64 / downloaded_bytes as f64 * 100.0).round() / 100.0
    }
}

/// Returns `true` when seeding has reached or exceeded the configured target ratio.
/// `max_seed_ratio_percent == 0` means seed indefinitely until paused/stopped.
pub fn has_reached_seed_ratio(
    uploaded_bytes: u64,
    downloaded_bytes: u64,
    max_seed_ratio_percent: u32,
) -> bool {
    if max_seed_ratio_percent == 0 || downloaded_bytes == 0 {
        return false;
    }
    let target_ratio = f64::from(max_seed_ratio_percent) / 100.0;
    (uploaded_bytes as f64 / downloaded_bytes as f64) >= target_ratio
}

/// Converts a bytes/sec rate limit (`0` = unlimited) to `librqbit`'s `Option<NonZeroU32>`.
pub fn to_rqbit_bps_limit(bps: u64) -> Option<NonZeroU32> {
    if bps == 0 {
        None
    } else {
        NonZeroU32::new(u32::try_from(bps).unwrap_or(u32::MAX))
    }
}

/// Extracts a PhierDL [`TorrentInfo`] snapshot from a live/paused `librqbit` [`ManagedTorrent`].
pub fn snapshot_torrent_info(
    handle: &Arc<ManagedTorrent>,
    stats: &TorrentStats,
) -> TorrentInfo {
    let info_hash = handle.info_hash().as_string();
    let only_files: Option<HashSet<usize>> = handle
        .only_files()
        .map(|indices| indices.into_iter().collect());

    let (is_private, files) = handle
        .with_metadata(|meta| {
            let private = meta.info.info().private;
            let list = meta
                .file_infos
                .iter()
                .enumerate()
                .map(|(index, fi)| {
                    let downloaded = stats.file_progress.get(index).copied().unwrap_or(0);
                    let selected = only_files
                        .as_ref()
                        .is_none_or(|set| set.contains(&index));
                    TorrentFileEntry {
                        index,
                        path: fi.relative_filename.to_string_lossy().replace('\\', "/"),
                        length: fi.len,
                        downloaded_bytes: downloaded,
                        selected,
                    }
                })
                .collect::<Vec<_>>();
            (private, list)
        })
        .unwrap_or_else(|_| (false, Vec::new()));

    let (upload_speed_bps, peers_connected, seeders_connected, peers_seen) =
        if let Some(live) = &stats.live {
            (
                live.upload_speed.as_bytes(),
                live.snapshot.peer_stats.live,
                live.snapshot.peer_stats.live_seeders,
                live.snapshot.peer_stats.seen,
            )
        } else {
            (0, 0, 0, 0)
        };

    let denominator = stats.progress_bytes.max(stats.total_bytes);
    let share_ratio = compute_share_ratio(stats.uploaded_bytes, denominator);

    TorrentInfo {
        info_hash,
        upload_speed_bps,
        uploaded_bytes: stats.uploaded_bytes,
        peers_connected,
        seeders_connected,
        peers_seen,
        share_ratio,
        is_private,
        files,
    }
}

/// Active managed torrent handle bound to a PhierDL `download_id`.
#[derive(Clone)]
pub struct ActiveTorrentEntry {
    pub handle: Arc<ManagedTorrent>,
}

/// Lazy-initialized BitTorrent runtime wrapping a single shared [`librqbit::Session`].
/// Zero DHT/socket resources are allocated until a user probes or starts a torrent.
pub struct TorrentRuntime {
    data_dir: PathBuf,
    default_download_dir: PathBuf,
    session: OnceCell<Arc<Session>>,
    active_torrents: Mutex<HashMap<String, ActiveTorrentEntry>>,
}

impl TorrentRuntime {
    pub fn new(data_dir: PathBuf, default_download_dir: PathBuf) -> Self {
        Self {
            data_dir,
            default_download_dir,
            session: OnceCell::new(),
            active_torrents: Mutex::new(HashMap::new()),
        }
    }

    /// Initializes or returns the shared `librqbit::Session`.
    pub async fn get_or_init_session(
        &self,
        settings: &AppSettings,
        download_limit_bps: Option<u64>,
    ) -> Result<Arc<Session>, EngineError> {
        let data_dir = self.data_dir.clone();
        let default_dir = self.default_download_dir.clone();
        let dht_enabled = settings.torrent_dht_enabled;
        let listen_port = settings.torrent_listen_port;
        let upload_limit_bps = settings.torrent_upload_limit_bps;

        let session = self
            .session
            .get_or_try_init(|| async move {
                let torrent_state_dir = data_dir.join("torrent");
                let _ = tokio::fs::create_dir_all(&torrent_state_dir).await;
                let _ = tokio::fs::create_dir_all(&default_dir).await;

                let dht = if dht_enabled {
                    Some(DhtSessionConfig {
                        bootstrap_addrs: None,
                        port: if listen_port > 0 {
                            Some(listen_port)
                        } else {
                            None
                        },
                        persistence: Some(DhtPersistenceConfig {
                            config_filename: Some(torrent_state_dir.join("dht.json")),
                            ..DhtPersistenceConfig::default()
                        }),
                    })
                } else {
                    None
                };

                let listen = Some(ListenerOptions {
                    mode: ListenerMode::TcpAndUtp,
                    listen_addr: SocketAddr::from((Ipv6Addr::UNSPECIFIED, listen_port)),
                    enable_upnp_port_forwarding: true,
                    ..ListenerOptions::default()
                });

                let opts = SessionOptions {
                    dht,
                    fastresume: true,
                    persistence: None,
                    listen,
                    ratelimits: LimitsConfig {
                        download_bps: download_limit_bps.and_then(to_rqbit_bps_limit),
                        upload_bps: to_rqbit_bps_limit(upload_limit_bps),
                    },
                    client_name_and_version: Some(format!(
                        "PhierDL/{}",
                        env!("CARGO_PKG_VERSION")
                    )),
                    ..SessionOptions::default()
                };

                Session::new_with_opts(default_dir, opts)
                    .await
                    .map_err(|err| {
                        EngineError::Io(std::io::Error::other(format!(
                            "failed to initialize BitTorrent session: {err}"
                        )))
                    })
            })
            .await?;

        Ok(Arc::clone(session))
    }

    /// Updates download/upload rate limits on the live session if already initialized.
    pub fn apply_rate_limits(&self, download_limit_bps: Option<u64>, upload_limit_bps: u64) {
        if let Some(session) = self.session.get() {
            session
                .ratelimits
                .set_download_bps(download_limit_bps.and_then(to_rqbit_bps_limit));
            session
                .ratelimits
                .set_upload_bps(to_rqbit_bps_limit(upload_limit_bps));
        }
    }

    /// Probes a `.torrent` byte payload, HTTP(S) `.torrent` URL, or `magnet:` URI for metadata and file list.
    pub async fn probe_torrent(
        &self,
        client: &Client,
        settings: &AppSettings,
        download_limit_bps: Option<u64>,
        url_or_magnet: Option<&str>,
        torrent_bytes_b64: Option<&str>,
        headers: Option<&reqwest::header::HeaderMap>,
    ) -> Result<TorrentProbeResult, EngineError> {
        let timeout_duration = DEFAULT_MAGNET_PROBE_TIMEOUT;
        if let Some(encoded) = torrent_bytes_b64.filter(|s| !s.trim().is_empty()) {
            let bytes = decode_torrent_bytes_b64(encoded)?;
            return parse_torrent_bytes_metadata(&bytes);
        }

        let raw = url_or_magnet.ok_or_else(|| {
            EngineError::InvalidUrl("provide a magnet link, .torrent URL, or .torrent file".to_string())
        })?;
        let normalized = normalize_torrent_url(raw)?;

        if normalized.starts_with("http://") || normalized.starts_with("https://") {
            let mut req_builder = client.get(&normalized);
            if let Some(hdrs) = headers {
                req_builder = req_builder.headers(hdrs.clone());
            }
            let resp = tokio::time::timeout(timeout_duration, req_builder.send())
                .await
                .map_err(|_| {
                    EngineError::Torrent("timed out fetching .torrent file".to_string())
                })?
                .map_err(|err| {
                    EngineError::Torrent(format!("failed to download .torrent file: {err}"))
                })?;
            if !resp.status().is_success() {
                return Err(EngineError::HttpStatus {
                    status: resp.status().as_u16(),
                    url: normalized,
                });
            }
            let body = resp.bytes().await.map_err(|err| {
                EngineError::Torrent(format!("failed reading .torrent response: {err}"))
            })?;
            return parse_torrent_bytes_metadata(&body);
        }

        // Magnet URI: resolve metadata via librqbit `list_only` bounded by timeout.
        let session = self.get_or_init_session(settings, download_limit_bps).await?;
        let add_fut = session.add_torrent(
            AddTorrent::from_url(normalized.clone()),
            Some(AddTorrentOptions {
                list_only: true,
                ..AddTorrentOptions::default()
            }),
        );

        let response = tokio::time::timeout(timeout_duration, add_fut)
            .await
            .map_err(|_| {
                EngineError::Torrent(
                    "Timed out fetching magnet metadata from peers/DHT. You can still start immediately without previewing files.".to_string(),
                )
            })?
            .map_err(|err| {
                EngineError::Torrent(format!("failed to resolve magnet metadata: {err}"))
            })?;

        match response {
            AddTorrentResponse::ListOnly(list) => {
                if !list.torrent_bytes.is_empty()
                    && let Ok(parsed) = parse_torrent_bytes_metadata(&list.torrent_bytes)
                {
                    return Ok(parsed);
                }
                let info_hash = list.info_hash.as_string();
                let name = list
                    .info
                    .name()
                    .map(|n| n.into_owned())
                    .or_else(|| parse_magnet_display_name(&normalized))
                    .unwrap_or_else(|| format!("torrent-{info_hash}"));
                let mut total_bytes = 0u64;
                let mut files = Vec::new();
                for (index, details) in list.info.iter_file_details().enumerate() {
                    total_bytes = total_bytes.saturating_add(details.len);
                    files.push(TorrentFileEntry {
                        index,
                        path: details
                            .filename
                            .to_pathbuf()
                            .to_string_lossy()
                            .replace('\\', "/"),
                        length: details.len,
                        downloaded_bytes: 0,
                        selected: true,
                    });
                }
                let torrent_bytes_b64 = if list.torrent_bytes.is_empty() {
                    None
                } else {
                    Some(
                        base64::engine::general_purpose::STANDARD
                            .encode(list.torrent_bytes.as_ref()),
                    )
                };
                Ok(TorrentProbeResult {
                    info_hash,
                    name,
                    total_bytes,
                    is_private: list.info.info().private,
                    trackers: parse_magnet_trackers(&normalized),
                    files,
                    torrent_bytes_b64,
                })
            }
            AddTorrentResponse::Added(_, handle) | AddTorrentResponse::AlreadyManaged(_, handle) => {
                let stats = handle.stats();
                let info = snapshot_torrent_info(&handle, &stats);
                let name = handle
                    .name()
                    .or_else(|| parse_magnet_display_name(&normalized))
                    .unwrap_or_else(|| format!("torrent-{}", info.info_hash));
                Ok(TorrentProbeResult {
                    info_hash: info.info_hash,
                    name,
                    total_bytes: stats.total_bytes,
                    is_private: info.is_private,
                    trackers: parse_magnet_trackers(&normalized),
                    files: info.files,
                    torrent_bytes_b64: None,
                })
            }
        }
    }

    /// Registers a managed torrent handle against `download_id` so live file selection and control work.
    pub fn register_active(&self, download_id: &str, handle: Arc<ManagedTorrent>) {
        if let Ok(mut guard) = self.active_torrents.lock() {
            guard.insert(download_id.to_string(), ActiveTorrentEntry { handle });
        }
    }

    /// Removes and returns the active torrent handle entry for `download_id`.
    pub fn unregister_active(&self, download_id: &str) -> Option<ActiveTorrentEntry> {
        self.active_torrents
            .lock()
            .ok()
            .and_then(|mut guard| guard.remove(download_id))
    }

    /// Looks up the active managed handle for `download_id`.
    pub fn get_active(&self, download_id: &str) -> Option<ActiveTorrentEntry> {
        self.active_torrents
            .lock()
            .ok()
            .and_then(|guard| guard.get(download_id).cloned())
    }

    /// Updates selected files on an active torrent live via `librqbit::Session::update_only_files`.
    pub async fn update_active_files(
        &self,
        download_id: &str,
        selected_indices: &[usize],
    ) -> Result<bool, EngineError> {
        let Some(entry) = self.get_active(download_id) else {
            return Ok(false);
        };
        let Some(session) = self.session.get() else {
            return Ok(false);
        };
        let set: HashSet<usize> = selected_indices.iter().copied().collect();
        session
            .update_only_files(&entry.handle, &set)
            .await
            .map_err(|err| {
                EngineError::Io(std::io::Error::other(format!(
                    "failed to update torrent selected files: {err}"
                )))
            })?;
        Ok(true)
    }

    /// Removes a managed torrent from the `librqbit` session (optionally deleting downloaded files).
    pub async fn remove_from_session(&self, rqbit_id: usize, delete_files: bool) {
        if let Some(session) = self.session.get() {
            let _ = session
                .delete(TorrentIdOrHash::Id(rqbit_id), delete_files)
                .await;
        }
    }

    /// Adds a torrent to the `librqbit` session from cached `.torrent` bytes or URL/magnet.
    pub async fn add_to_session(
        &self,
        session: &Arc<Session>,
        source_url: &str,
        cached_torrent_bytes: Option<Vec<u8>>,
        output_dir: &Path,
        only_files: Option<Vec<usize>>,
    ) -> Result<(usize, Arc<ManagedTorrent>), EngineError> {
        let _ = tokio::fs::create_dir_all(output_dir).await;
        let add_torrent = match cached_torrent_bytes {
            Some(bytes) if !bytes.is_empty() => AddTorrent::from_bytes(Bytes::from(bytes)),
            _ => AddTorrent::from_url(source_url.to_string()),
        };

        let opts = AddTorrentOptions {
            paused: false,
            only_files,
            overwrite: true,
            output_folder: Some(output_dir.to_string_lossy().into_owned()),
            ..AddTorrentOptions::default()
        };

        let resp = session
            .add_torrent(add_torrent, Some(opts))
            .await
            .map_err(|err| {
                EngineError::Torrent(format!("failed to start torrent download: {err}"))
            })?;

        match resp {
            AddTorrentResponse::Added(id, handle) => Ok((id, handle)),
            AddTorrentResponse::AlreadyManaged(id, handle) => {
                // Ensure the existing handle is unpaused if it was paused.
                if matches!(handle.stats().state, TorrentStatsState::Paused) {
                    let _ = session.unpause(&handle).await;
                }
                Ok((id, handle))
            }
            AddTorrentResponse::ListOnly(_) => Err(EngineError::Torrent(
                "unexpected list-only response when starting torrent".to_string(),
            )),
        }
    }

    /// Cleanly stops the `librqbit` session (if ever initialized) on app shutdown.
    pub async fn shutdown(&self) {
        if let Some(session) = self.session.get() {
            session.stop().await;
        }
    }
}

/// Resolves the best on-disk reveal path for a torrent once files are known.
pub fn resolve_torrent_final_path(
    output_dir: &Path,
    torrent_name: &str,
    files: &[TorrentFileEntry],
) -> PathBuf {
    if files.len() == 1
        && let Some(first) = files.first()
    {
        let single = output_dir.join(&first.path);
        if single.exists() {
            return single;
        }
    }
    let named = output_dir.join(torrent_name);
    if named.exists() {
        return named;
    }
    output_dir.to_path_buf()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_v1_torrent_bytes() -> Vec<u8> {
        // Minimal valid bencoded single-file v1 torrent:
        // d8:announce28:http://tracker.test/announce4:infod6:lengthi1024e4:name10:sample.bin12:piece lengthi16384e6:pieces20:<20 bytes>ee
        let mut out = Vec::new();
        out.extend_from_slice(
            b"d8:announce28:http://tracker.test/announce4:infod6:lengthi1024e4:name10:sample.bin12:piece lengthi16384e6:pieces20:",
        );
        out.extend_from_slice(&[0xABu8; 20]);
        out.extend_from_slice(b"ee");
        out
    }

    fn sample_multifile_v1_torrent_bytes() -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(
            b"d8:announce28:http://tracker.test/announce4:infod5:filesld6:lengthi512e4:pathl7:one.txteed6:lengthi2048e4:pathl3:sub7:two.mp4eee4:name9:demo-pack12:piece lengthi16384e6:pieces20:",
        );
        out.extend_from_slice(&[0xCDu8; 20]);
        out.extend_from_slice(b"7:privatei1eee");
        out
    }

    #[test]
    fn classifies_magnets_hashes_and_torrent_urls() {
        let hex_hash = "0123456789abcdef0123456789abcdef01234567";
        let magnet = format!("magnet:?xt=urn:btih:{hex_hash}&dn=Ubuntu+24.04+ISO&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337");
        assert!(is_magnet_url(&magnet));
        assert!(is_torrent_input(&magnet));
        assert_eq!(parse_magnet_info_hash(&magnet).as_deref(), Some(hex_hash));
        assert_eq!(
            parse_magnet_display_name(&magnet).as_deref(),
            Some("Ubuntu 24.04 ISO")
        );
        assert_eq!(
            parse_magnet_trackers(&magnet),
            vec!["udp://tracker.opentrackr.org:1337".to_string()]
        );

        assert!(is_bare_info_hash(hex_hash));
        assert_eq!(
            normalize_torrent_url(hex_hash).unwrap_or_default(),
            format!("magnet:?xt=urn:btih:{hex_hash}")
        );

        assert!(is_torrent_http_url("https://releases.ubuntu.com/ubuntu.torrent?sig=1"));
        assert!(!is_torrent_http_url("https://releases.ubuntu.com/ubuntu.iso"));
    }

    #[test]
    fn decodes_base32_btih_magnet_to_hex() {
        // 20 zero bytes in Base32 = 32 'A's -> 40 '0's in hex
        let base32 = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        let magnet = format!("magnet:?xt=urn:btih:{base32}&dn=Base32Test");
        assert_eq!(
            parse_magnet_info_hash(&magnet).as_deref(),
            Some("0000000000000000000000000000000000000000")
        );
        assert!(normalize_torrent_url(&magnet).is_ok());
    }

    #[test]
    fn rejects_v2_only_magnets_and_accepts_hybrid_magnets() {
        let v2_only = "magnet:?xt=urn:btmh:1220cafebabecafebabecafebabecafebabecafebabecafebabecafebabecafebabe";
        assert!(is_v2_only_magnet(v2_only));
        assert!(normalize_torrent_url(v2_only).is_err());

        let hybrid = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&xt=urn:btmh:1220cafebabecafebabecafebabecafebabecafebabecafebabecafebabecafebabe";
        assert!(!is_v2_only_magnet(hybrid));
        assert!(normalize_torrent_url(hybrid).is_ok());
    }

    #[test]
    fn parses_single_and_multifile_v1_torrent_bytes() {
        let single = parse_torrent_bytes_metadata(&sample_v1_torrent_bytes())
            .unwrap_or_else(|e| panic!("single torrent parse failed: {e}"));
        assert_eq!(single.name, "sample.bin");
        assert_eq!(single.total_bytes, 1024);
        assert!(!single.is_private);
        assert_eq!(single.files.len(), 1);
        assert_eq!(single.files[0].path, "sample.bin");
        assert_eq!(single.trackers, vec!["http://tracker.test/announce"]);
        assert!(single.torrent_bytes_b64.is_some());

        let multi = parse_torrent_bytes_metadata(&sample_multifile_v1_torrent_bytes())
            .unwrap_or_else(|e| panic!("multi torrent parse failed: {e}"));
        assert_eq!(multi.name, "demo-pack");
        assert_eq!(multi.total_bytes, 2560);
        assert!(multi.is_private);
        assert_eq!(multi.files.len(), 2);
        assert_eq!(multi.files[0].path, "one.txt");
        assert_eq!(multi.files[1].path, "sub/two.mp4");
    }

    #[test]
    fn computes_share_ratio_and_seed_cap() {
        assert_eq!(compute_share_ratio(0, 0), 0.0);
        assert_eq!(compute_share_ratio(500, 1000), 0.5);
        assert!(!has_reached_seed_ratio(500, 1000, 100));
        assert!(has_reached_seed_ratio(1000, 1000, 100));
        assert!(!has_reached_seed_ratio(5000, 1000, 0));
    }
}
