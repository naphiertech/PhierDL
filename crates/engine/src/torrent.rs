use std::collections::{HashMap, HashSet};
use std::net::{Ipv6Addr, SocketAddr};
use std::num::NonZeroU32;
use std::path::{Component, Path, PathBuf};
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

use crate::category::{classify_filename, extract_extension, resolve_category_dir};
use crate::error::EngineError;
use crate::model::{
    AppSettings, CategoryRecord, DownloadRecord, DuplicatePolicy, TorrentFileEntry, TorrentInfo,
    TorrentProbeResult,
};
use crate::probe::sanitize_filename;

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

fn build_session_options(
    torrent_state_dir: &Path,
    dht_enabled: bool,
    listen_port: u16,
    persist_dht: bool,
    download_limit_bps: Option<u64>,
    upload_limit_bps: u64,
) -> SessionOptions {
    let dht = if dht_enabled {
        Some(DhtSessionConfig {
            bootstrap_addrs: None,
            // Explicitly pass `Some(listen_port)` (including `Some(0)`) so librqbit-dht
            // requests a fresh ephemeral UDP port when Auto is selected instead of reusing
            // a stale port from `dht.json` that Windows may have reserved after reboot.
            port: Some(listen_port),
            persistence: persist_dht.then(|| DhtPersistenceConfig {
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

    SessionOptions {
        dht,
        fastresume: true,
        persistence: None,
        listen,
        ratelimits: LimitsConfig {
            download_bps: download_limit_bps.and_then(to_rqbit_bps_limit),
            upload_bps: to_rqbit_bps_limit(upload_limit_bps),
        },
        client_name_and_version: Some(format!("PhierDL/{}", env!("CARGO_PKG_VERSION"))),
        ..SessionOptions::default()
    }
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

                let primary_opts = build_session_options(
                    &torrent_state_dir,
                    dht_enabled,
                    listen_port,
                    true,
                    download_limit_bps,
                    upload_limit_bps,
                );

                match Session::new_with_opts(default_dir.clone(), primary_opts).await {
                    Ok(session) => Ok(session),
                    Err(primary_err) if dht_enabled || listen_port > 0 => {
                        tracing::warn!(
                            error = %format!("{primary_err:#}"),
                            listen_port,
                            "BitTorrent session init failed; retrying on ephemeral port without persistent DHT cache"
                        );
                        let fallback_opts = build_session_options(
                            &torrent_state_dir,
                            dht_enabled,
                            0,
                            false,
                            download_limit_bps,
                            upload_limit_bps,
                        );
                        Session::new_with_opts(default_dir, fallback_opts)
                            .await
                            .map_err(|fallback_err| {
                                EngineError::Io(std::io::Error::other(format!(
                                    "failed to initialize BitTorrent session: {fallback_err:#}"
                                )))
                            })
                    }
                    Err(err) => Err(EngineError::Io(std::io::Error::other(format!(
                        "failed to initialize BitTorrent session: {err:#}"
                    )))),
                }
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

/// Selects the primary file of a torrent (largest selected file, falling back to largest overall)
/// and classifies it against active categories.
///
/// For unprobed magnet transfers (`files` is empty), only classifies from `fallback_name` when it
/// carries an explicit file extension (e.g. `Episode.08.mkv`); otherwise returns `None` so the
/// transfer can be classified once peer metadata arrives instead of prematurely routing to `other`.
pub fn classify_torrent_category<'a>(
    files: &[TorrentFileEntry],
    fallback_name: Option<&str>,
    categories: &'a [CategoryRecord],
) -> Option<&'a CategoryRecord> {
    let primary = files
        .iter()
        .filter(|f| f.selected)
        .max_by(|a, b| a.length.cmp(&b.length).then_with(|| b.index.cmp(&a.index)))
        .or_else(|| {
            files
                .iter()
                .max_by(|a, b| a.length.cmp(&b.length).then_with(|| b.index.cmp(&a.index)))
        });

    if let Some(entry) = primary {
        let leaf = entry.path.rsplit(['/', '\\']).next().unwrap_or(&entry.path);
        return classify_filename(leaf, categories);
    }

    let candidate = fallback_name?.trim();
    if candidate.is_empty() {
        return None;
    }
    let stripped = strip_torrent_suffix(candidate);
    extract_extension(stripped).and_then(|_| classify_filename(stripped, categories))
}

fn strip_torrent_suffix(raw: &str) -> &str {
    let trimmed = raw.trim();
    if trimmed.len() > 8 && trimmed[trimmed.len() - 8..].eq_ignore_ascii_case(".torrent") {
        &trimmed[..trimmed.len() - 8]
    } else {
        trimmed
    }
}

/// Sanitizes a torrent display name into a Windows-safe single directory name.
pub fn sanitize_torrent_folder_name(raw: &str) -> String {
    let stripped = strip_torrent_suffix(raw);
    if stripped.is_empty() {
        return "torrent".to_string();
    }
    let sanitized = sanitize_filename(stripped);
    if sanitized == "download.bin" && !stripped.eq_ignore_ascii_case("download.bin") {
        "torrent".to_string()
    } else {
        sanitized
    }
}

/// Reserves a dedicated subfolder path for a multi-file torrent (or unprobed magnet) inside `base_dir`,
/// honoring `policy` when a colliding folder already exists.
pub async fn reserve_unique_torrent_dir(
    base_dir: &Path,
    raw_folder_name: &str,
    policy: DuplicatePolicy,
) -> Result<PathBuf, EngineError> {
    let clean = sanitize_torrent_folder_name(raw_folder_name);
    let initial = base_dir.join(&clean);
    let occupied = tokio::fs::try_exists(&initial).await.unwrap_or(false);
    if !occupied || policy == DuplicatePolicy::Overwrite {
        return Ok(initial);
    }
    if policy == DuplicatePolicy::Prompt {
        return Err(EngineError::DuplicateFile {
            filename: clean,
            path: initial.to_string_lossy().into_owned(),
        });
    }
    for n in 2..=9_999u32 {
        let candidate = base_dir.join(format!("{clean} ({n})"));
        if !tokio::fs::try_exists(&candidate).await.unwrap_or(false) {
            return Ok(candidate);
        }
    }
    Err(EngineError::Io(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        format!("could not find a unique folder name for '{clean}'"),
    )))
}

/// Reserves a unique single-file path inside `base_dir` for relocating a completed single-file magnet.
pub async fn reserve_unique_single_file(
    base_dir: &Path,
    relative_path: &str,
    policy: DuplicatePolicy,
) -> Result<PathBuf, EngineError> {
    let leaf = relative_path
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(relative_path);
    let clean = sanitize_filename(leaf);
    let initial = base_dir.join(&clean);
    let occupied = tokio::fs::try_exists(&initial).await.unwrap_or(false);
    if !occupied || policy == DuplicatePolicy::Overwrite {
        return Ok(initial);
    }
    let (stem, ext) = match Path::new(&clean)
        .file_stem()
        .and_then(|s| s.to_str())
        .zip(Path::new(&clean).extension().and_then(|e| e.to_str()))
    {
        Some((s, e)) => (s.to_string(), Some(e.to_string())),
        None => (clean.clone(), None),
    };
    for n in 2..=9_999u32 {
        let name = match &ext {
            Some(e) => format!("{stem} ({n}).{e}"),
            None => format!("{stem} ({n})"),
        };
        let candidate = base_dir.join(name);
        if !tokio::fs::try_exists(&candidate).await.unwrap_or(false) {
            return Ok(candidate);
        }
    }
    Err(EngineError::Io(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        format!("could not find a unique filename for '{clean}'"),
    )))
}

fn normalize_path_for_compare(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        out.push(comp);
    }
    out
}

fn paths_equal_normalized(a: &Path, b: &Path) -> bool {
    let na = normalize_path_for_compare(a);
    let nb = normalize_path_for_compare(b);
    #[cfg(target_os = "windows")]
    {
        na.to_string_lossy()
            .eq_ignore_ascii_case(&nb.to_string_lossy())
    }
    #[cfg(not(target_os = "windows"))]
    {
        na == nb
    }
}

fn is_strict_descendant(candidate: &Path, ancestor: &Path) -> bool {
    let nc = normalize_path_for_compare(candidate);
    let na = normalize_path_for_compare(ancestor);
    if paths_equal_normalized(&nc, &na) {
        return false;
    }
    #[cfg(target_os = "windows")]
    {
        let c_str = nc.to_string_lossy().to_ascii_lowercase();
        let mut a_str = na.to_string_lossy().to_ascii_lowercase();
        if !a_str.ends_with('\\') && !a_str.ends_with('/') {
            a_str.push('\\');
        }
        c_str.starts_with(&a_str)
    }
    #[cfg(not(target_os = "windows"))]
    {
        nc.starts_with(&na)
    }
}

/// Returns `true` only when `target` is a transfer-owned dedicated subfolder strictly nested inside
/// `base_dir` and is neither the default download root nor any configured category directory.
pub fn is_safe_torrent_subfolder(
    target: &Path,
    base_dir: &Path,
    default_download_dir: &Path,
    categories: &[CategoryRecord],
) -> bool {
    if !is_strict_descendant(target, base_dir) {
        return false;
    }
    if paths_equal_normalized(target, default_download_dir) {
        return false;
    }
    for cat in categories {
        let cat_dir = resolve_category_dir(default_download_dir, cat);
        if paths_equal_normalized(target, &cat_dir) {
            return false;
        }
    }
    true
}

/// Validates a relative torrent entry path so `..`, root prefixes, or drive letters can never escape `base`.
fn safe_relative_torrent_path(raw: &str) -> Option<PathBuf> {
    let normalized = raw.replace('\\', "/");
    let mut out = PathBuf::new();
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

async fn remove_file_with_retry(path: &Path) -> Result<(), std::io::Error> {
    let mut last_err = None;
    for attempt in 0..5u32 {
        match tokio::fs::remove_file(path).await {
            Ok(()) => return Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                if attempt < 4 {
                    tokio::time::sleep(Duration::from_millis(120 * u64::from(attempt + 1))).await;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::other("failed to remove file")))
}

async fn remove_dir_all_with_retry(path: &Path) -> Result<(), std::io::Error> {
    let mut last_err = None;
    for attempt in 0..5u32 {
        match tokio::fs::remove_dir_all(path).await {
            Ok(()) => return Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                if attempt < 4 {
                    tokio::time::sleep(Duration::from_millis(120 * u64::from(attempt + 1))).await;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::other("failed to remove directory")))
}

/// Safely removes on-disk files owned by a torrent transfer:
/// 1. Dedicated subfolder strictly nested inside `destination_dir`: deletes the entire subfolder.
/// 2. Single-file path: deletes that file.
/// 3. Legacy flat-layout torrent (`final_path == destination_dir`): deletes every safe relative file
///    listed in `record.torrent_info.files` and prunes any now-empty torrent subdirectories without
///    touching sibling transfers or the root/category directory.
pub async fn delete_torrent_files_safely(
    record: &DownloadRecord,
    default_download_dir: &Path,
    categories: &[CategoryRecord],
) -> Result<(), std::io::Error> {
    let base_dest = Path::new(&record.destination_dir);

    if let Some(final_path_str) = record.final_path.as_deref() {
        let target = Path::new(final_path_str);
        if let Ok(meta) = tokio::fs::metadata(target).await {
            if meta.is_dir() {
                if is_safe_torrent_subfolder(target, base_dest, default_download_dir, categories) {
                    return remove_dir_all_with_retry(target).await;
                }
                // Legacy flat-layout fallback: delete listed torrent files strictly inside `target`.
                return delete_listed_torrent_files(record, target).await;
            }
            return remove_file_with_retry(target).await;
        }
    }

    // Fallback if `final_path` was never set yet (e.g. cancelled early): clean up any listed files in `base_dest`.
    delete_listed_torrent_files(record, base_dest).await
}

async fn delete_listed_torrent_files(
    record: &DownloadRecord,
    root_dir: &Path,
) -> Result<(), std::io::Error> {
    let Some(info) = record.torrent_info.as_ref() else {
        return Ok(());
    };
    let mut candidate_dirs: Vec<PathBuf> = Vec::new();
    let mut first_err: Option<std::io::Error> = None;

    for entry in &info.files {
        let Some(rel) = safe_relative_torrent_path(&entry.path) else {
            continue;
        };
        let full = root_dir.join(&rel);
        if !is_strict_descendant(&full, root_dir) {
            continue;
        }
        if tokio::fs::try_exists(&full).await.unwrap_or(false)
            && let Err(err) = remove_file_with_retry(&full).await
            && first_err.is_none()
        {
            first_err = Some(err);
        }
        let mut cursor = full.parent();
        while let Some(parent) = cursor {
            if !is_strict_descendant(parent, root_dir) {
                break;
            }
            candidate_dirs.push(parent.to_path_buf());
            cursor = parent.parent();
        }
    }

    // Prune deepest subdirectories first; `remove_dir` only removes empty directories.
    candidate_dirs.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    candidate_dirs.dedup();
    for dir in candidate_dirs {
        let _ = tokio::fs::remove_dir(&dir).await;
    }

    match first_err {
        Some(err) => Err(err),
        None => Ok(()),
    }
}

/// Moves a file or directory from `src` to `dst`, retrying briefly for Windows handle release
/// and falling back to recursive copy + remove across drives/filesystems.
pub async fn move_path_with_fallback(src: &Path, dst: &Path) -> Result<(), std::io::Error> {
    if paths_equal_normalized(src, dst) {
        return Ok(());
    }
    if let Some(parent) = dst.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let mut last_err = None;
    for attempt in 0..4u32 {
        match tokio::fs::rename(src, dst).await {
            Ok(()) => return Ok(()),
            Err(err) => {
                let is_cross_device = err.kind() == std::io::ErrorKind::CrossesDevices
                    || matches!(err.raw_os_error(), Some(17) | Some(18));
                if is_cross_device {
                    copy_path_recursive(src, dst).await?;
                    let meta = tokio::fs::metadata(src).await?;
                    if meta.is_dir() {
                        remove_dir_all_with_retry(src).await?;
                    } else {
                        remove_file_with_retry(src).await?;
                    }
                    return Ok(());
                }
                last_err = Some(err);
                if attempt < 3 {
                    tokio::time::sleep(Duration::from_millis(120 * u64::from(attempt + 1))).await;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::other("failed to move torrent path")))
}

async fn copy_path_recursive(src: &Path, dst: &Path) -> Result<(), std::io::Error> {
    let meta = tokio::fs::metadata(src).await?;
    if !meta.is_dir() {
        if let Some(parent) = dst.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::copy(src, dst).await?;
        return Ok(());
    }
    let mut stack = vec![(src.to_path_buf(), dst.to_path_buf())];
    while let Some((cur_src, cur_dst)) = stack.pop() {
        tokio::fs::create_dir_all(&cur_dst).await?;
        let mut entries = tokio::fs::read_dir(&cur_src).await?;
        while let Some(entry) = entries.next_entry().await? {
            let file_type = entry.file_type().await?;
            let child_src = entry.path();
            let child_dst = cur_dst.join(entry.file_name());
            if file_type.is_dir() {
                stack.push((child_src, child_dst));
            } else {
                tokio::fs::copy(&child_src, &child_dst).await?;
            }
        }
    }
    Ok(())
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

    fn sample_categories() -> Vec<CategoryRecord> {
        vec![
            CategoryRecord {
                id: "video".to_string(),
                name: "Video".to_string(),
                extensions: vec!["mp4".to_string(), "mkv".to_string()],
                destination_dir: None,
                is_builtin: true,
                sort_order: 1,
            },
            CategoryRecord {
                id: "documents".to_string(),
                name: "Documents".to_string(),
                extensions: vec!["pdf".to_string(), "txt".to_string()],
                destination_dir: None,
                is_builtin: true,
                sort_order: 2,
            },
            CategoryRecord {
                id: "images".to_string(),
                name: "Images".to_string(),
                extensions: vec!["jpg".to_string(), "png".to_string()],
                destination_dir: None,
                is_builtin: true,
                sort_order: 3,
            },
            CategoryRecord {
                id: "other".to_string(),
                name: "Other".to_string(),
                extensions: Vec::new(),
                destination_dir: None,
                is_builtin: true,
                sort_order: 4,
            },
        ]
    }

    #[test]
    fn classifies_multifile_torrent_by_largest_selected_file() {
        let cats = sample_categories();
        let files = vec![
            TorrentFileEntry {
                index: 0,
                path: "YTSProxies.com.txt".to_string(),
                length: 848,
                downloaded_bytes: 0,
                selected: true,
            },
            TorrentFileEntry {
                index: 1,
                path: "YTS.GG - Official site.jpg".to_string(),
                length: 38_000,
                downloaded_bytes: 0,
                selected: true,
            },
            TorrentFileEntry {
                index: 2,
                path: "PAW.Patrol.2026.1080p.mp4".to_string(),
                length: 1_700_000_000,
                downloaded_bytes: 0,
                selected: true,
            },
        ];

        assert_eq!(
            classify_torrent_category(&files, Some("PAW Patrol (2026)"), &cats)
                .map(|c| c.id.as_str()),
            Some("video")
        );

        // Deselecting the video and jpg leaves only the .txt selected -> Documents.
        let mut only_txt = files;
        only_txt[1].selected = false;
        only_txt[2].selected = false;
        assert_eq!(
            classify_torrent_category(&only_txt, Some("PAW Patrol (2026)"), &cats)
                .map(|c| c.id.as_str()),
            Some("documents")
        );

        // Unprobed magnet without extension returns None (deferred until metadata).
        assert!(classify_torrent_category(&[], Some("PAW Patrol (2026)"), &cats).is_none());
        // Unprobed magnet with explicit .mkv display name classifies immediately.
        assert_eq!(
            classify_torrent_category(&[], Some("[Judas] Beerus - S01E08.mkv"), &cats)
                .map(|c| c.id.as_str()),
            Some("video")
        );
    }

    #[test]
    fn sanitizes_torrent_folder_names_safely() {
        assert_eq!(
            sanitize_torrent_folder_name("Movie: Title? *2026*... "),
            "Movie_ Title_ _2026_"
        );
        assert_eq!(
            sanitize_torrent_folder_name("../escape/Pack.Name.torrent"),
            "Pack.Name"
        );
        assert_eq!(sanitize_torrent_folder_name("   ...  "), "torrent");
    }

    #[tokio::test]
    async fn reserves_unique_torrent_subfolders_and_deletes_safely() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("tempdir: {e}"));
        let root = tmp.path();
        let cats = sample_categories();
        let video_dir = root.join("Video");
        let _ = tokio::fs::create_dir_all(&video_dir).await;

        // First reservation -> <root>/Video/Demo Movie
        let first = reserve_unique_torrent_dir(&video_dir, "Demo Movie", DuplicatePolicy::AutoRename)
            .await
            .unwrap_or_else(|e| panic!("first reserve: {e}"));
        assert_eq!(first, video_dir.join("Demo Movie"));
        let _ = tokio::fs::create_dir_all(&first).await;
        let _ = tokio::fs::write(first.join("movie.mp4"), b"video").await;
        let _ = tokio::fs::write(video_dir.join("sibling.mkv"), b"keep").await;

        // Second reservation with collision -> <root>/Video/Demo Movie (2)
        let second =
            reserve_unique_torrent_dir(&video_dir, "Demo Movie", DuplicatePolicy::AutoRename)
                .await
                .unwrap_or_else(|e| panic!("second reserve: {e}"));
        assert_eq!(second, video_dir.join("Demo Movie (2)"));

        // Safety checks refuse root and category directories.
        assert!(!is_safe_torrent_subfolder(&video_dir, root, root, &cats));
        assert!(!is_safe_torrent_subfolder(root, root, root, &cats));
        assert!(is_safe_torrent_subfolder(&first, &video_dir, root, &cats));

        // Dedicated subfolder deletion removes ONLY `Demo Movie`, preserving sibling & Video dir.
        let mut record = DownloadRecord {
            id: "t1".to_string(),
            url: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567".to_string(),
            final_url: None,
            filename: "Demo Movie".to_string(),
            destination_dir: video_dir.to_string_lossy().into_owned(),
            temp_path: None,
            final_path: Some(first.to_string_lossy().into_owned()),
            total_bytes: Some(5),
            downloaded_bytes: 5,
            speed_bps: 0,
            eta_seconds: None,
            status: crate::model::DownloadStatus::Completed,
            error_message: None,
            etag: None,
            last_modified: None,
            accepts_ranges: false,
            queue_id: "default".to_string(),
            queue_position: 0,
            category_id: Some("video".to_string()),
            max_connections: 1,
            speed_limit_bps: None,
            headers: std::collections::BTreeMap::new(),
            expected_checksum_algo: None,
            expected_checksum_hex: None,
            computed_checksum_algo: None,
            computed_checksum_hex: None,
            checksum_status: crate::model::ChecksumStatus::Unverified,
            retry_count: 0,
            segments: Vec::new(),
            file_missing: false,
            kind: crate::model::DownloadKind::Torrent,
            media_format: None,
            media_format_label: None,
            media_playlist: false,
            torrent_info: None,
            created_at: String::new(),
            updated_at: String::new(),
            completed_at: None,
        };
        delete_torrent_files_safely(&record, root, &cats)
            .await
            .unwrap_or_else(|e| panic!("delete subfolder: {e}"));
        assert!(!first.exists());
        assert!(video_dir.join("sibling.mkv").exists());

        // Legacy flat-layout fallback: two torrents share root & Subs\ folder; deleting first
        // removes only its listed files and keeps sibling + non-empty Subs\ intact.
        let subs = root.join("Subs");
        let _ = tokio::fs::create_dir_all(&subs).await;
        let _ = tokio::fs::write(root.join("paw.mp4"), b"paw").await;
        let _ = tokio::fs::write(root.join("whalefall.mp4"), b"whale").await;
        let _ = tokio::fs::write(subs.join("paw.srt"), b"s1").await;
        let _ = tokio::fs::write(subs.join("whale.srt"), b"s2").await;

        record.destination_dir = root.to_string_lossy().into_owned();
        record.final_path = Some(root.to_string_lossy().into_owned());
        record.torrent_info = Some(TorrentInfo {
            files: vec![
                TorrentFileEntry {
                    index: 0,
                    path: "paw.mp4".to_string(),
                    length: 3,
                    downloaded_bytes: 3,
                    selected: true,
                },
                TorrentFileEntry {
                    index: 1,
                    path: "Subs/paw.srt".to_string(),
                    length: 2,
                    downloaded_bytes: 2,
                    selected: true,
                },
                // Traversal path must be ignored safely.
                TorrentFileEntry {
                    index: 2,
                    path: "../outside.txt".to_string(),
                    length: 1,
                    downloaded_bytes: 1,
                    selected: true,
                },
            ],
            ..TorrentInfo::default()
        });

        delete_torrent_files_safely(&record, root, &cats)
            .await
            .unwrap_or_else(|e| panic!("delete legacy flat: {e}"));
        assert!(!root.join("paw.mp4").exists());
        assert!(!subs.join("paw.srt").exists());
        assert!(root.join("whalefall.mp4").exists());
        assert!(subs.join("whale.srt").exists());
        assert!(root.exists());
    }

    #[test]
    fn auto_listen_port_sets_explicit_zero_for_dht() {
        let state_dir = Path::new("state");
        let auto_opts = build_session_options(state_dir, true, 0, true, None, 0);
        let dht = auto_opts
            .dht
            .unwrap_or_else(|| panic!("expected DHT config when enabled"));
        assert_eq!(dht.port, Some(0));
        assert!(dht.persistence.is_some());

        let custom_opts = build_session_options(state_dir, true, 51413, false, None, 0);
        let custom_dht = custom_opts
            .dht
            .unwrap_or_else(|| panic!("expected DHT config when enabled"));
        assert_eq!(custom_dht.port, Some(51413));
        assert!(custom_dht.persistence.is_none());
    }

    #[tokio::test]
    async fn recovers_when_persisted_dht_port_is_occupied() {
        let dir = tempfile::tempdir().unwrap_or_else(|e| panic!("tempdir: {e}"));
        let data_dir = dir.path().join("data");
        let download_dir = dir.path().join("downloads");
        let torrent_dir = data_dir.join("torrent");
        std::fs::create_dir_all(&torrent_dir).unwrap_or_else(|e| panic!("mkdir: {e}"));

        // Occupy a local UDP port and persist it in dht.json to simulate Windows reserving
        // the previously stored ephemeral DHT port across a reboot.
        let occupied = std::net::UdpSocket::bind((Ipv6Addr::UNSPECIFIED, 0))
            .or_else(|_| std::net::UdpSocket::bind((std::net::Ipv4Addr::UNSPECIFIED, 0)))
            .unwrap_or_else(|e| panic!("bind udp socket: {e}"));
        let occupied_port = occupied
            .local_addr()
            .unwrap_or_else(|e| panic!("local_addr: {e}"))
            .port();

        let dht_json = format!(
            r#"{{"addr":"[::]:{occupied_port}","table":{{"id":"2d7251393130302db2ea1802f30273e09a2322a6","size":0,"buckets":{{"data":[{{"bits":160,"start":"0000000000000000000000000000000000000000","end_inclusive":"ffffffffffffffffffffffffffffffffffffffff","data":{{"Leaf":{{"nodes":[]}}}}}}]}}}}}}"#
        );
        std::fs::write(torrent_dir.join("dht.json"), dht_json)
            .unwrap_or_else(|e| panic!("write dht.json: {e}"));

        let runtime = TorrentRuntime::new(data_dir, download_dir.clone());
        let mut settings = AppSettings::default_with_dir(&download_dir);
        settings.torrent_listen_port = 0;
        settings.torrent_dht_enabled = true;

        let result = runtime.get_or_init_session(&settings, None).await;
        assert!(
            result.is_ok(),
            "expected session init to bypass occupied persisted port {occupied_port}, got: {:?}",
            result.err()
        );
    }
}
