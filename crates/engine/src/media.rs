use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Deserialize;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::mpsc;
use url::Url;
use uuid::Uuid;

use crate::checksum::compute_file_checksum;
use crate::error::EngineError;
use crate::model::{
    ChecksumStatus, DownloadRecord, DownloadStatus, DuplicatePolicy, EngineEvent,
    MediaFormatOption, MediaFormatPreset, MediaProbeResult, MediaToolKind, ToolConfig,
};
use crate::probe::{build_header_map, sanitize_filename};
use crate::tools::{
    configure_background_command, detect_js_runtime_async, kill_child_tree,
    resolve_tool_path_async,
};
use crate::transfer::{TransferContext, TransferStop};

const PROBE_TIMEOUT: Duration = Duration::from_secs(30);
const PROGRESS_PREFIX: &str = "PHIERDL_PROG|";
const FILEPATH_PREFIX: &str = "PHIERDL_FILE|";

const MEDIA_SITE_HOSTS: &[&str] = &[
    "youtube.com",
    "youtu.be",
    "vimeo.com",
    "twitch.tv",
    "tiktok.com",
    "dailymotion.com",
    "dai.ly",
    "soundcloud.com",
    "x.com",
    "twitter.com",
    "instagram.com",
    "threads.net",
    "threads.com",
    "reddit.com",
    "redd.it",
    "bilibili.com",
    "b23.tv",
    "rumble.com",
    "bandcamp.com",
    "facebook.com",
    "fb.watch",
    "fb.gg",
    "streamable.com",
    "kick.com",
    "pinterest.com",
    "pin.it",
    "linkedin.com",
    "loom.com",
    "odysee.com",
];

/// Maps known multi-subdomain and short-link media hosts to their parent cookie domain
/// so Netscape cookie jars cover redirects and API/player subdomains safely.
const SUBDOMAIN_COOKIE_DOMAINS: &[(&str, &str)] = &[
    ("youtube.com", ".youtube.com"),
    ("youtu.be", ".youtube.com"),
    ("facebook.com", ".facebook.com"),
    ("fb.watch", ".facebook.com"),
    ("fb.gg", ".facebook.com"),
    ("instagram.com", ".instagram.com"),
    ("threads.net", ".threads.net"),
    ("threads.com", ".threads.com"),
    ("tiktok.com", ".tiktok.com"),
    ("x.com", ".x.com"),
    ("twitter.com", ".twitter.com"),
    ("reddit.com", ".reddit.com"),
    ("redd.it", ".reddit.com"),
    ("twitch.tv", ".twitch.tv"),
    ("vimeo.com", ".vimeo.com"),
    ("bilibili.com", ".bilibili.com"),
    ("b23.tv", ".bilibili.com"),
    ("pinterest.com", ".pinterest.com"),
    ("pin.it", ".pinterest.com"),
    ("linkedin.com", ".linkedin.com"),
    ("kick.com", ".kick.com"),
];

const DIRECT_NON_MEDIA_EXTENSIONS: &[&str] = &[
    "zip", "7z", "rar", "tar", "gz", "tgz", "xz", "bz2", "iso", "img", "exe", "msi", "dmg", "pkg",
    "deb", "rpm", "apk", "pdf", "doc", "docx", "xls", "xlsx", "csv", "txt", "bin",
];

const STREAM_MANIFEST_EXTENSIONS: &[&str] = &["m3u8", "mpd"];
const HLS_LEAF_INSPECT_TIMEOUT: Duration = Duration::from_secs(4);
const HLS_CANDIDATE_TIMEOUT: Duration = Duration::from_secs(3);
const HLS_LEAF_MAX_BYTES: usize = 512 * 1024;
const HLS_MASTER_MAX_BYTES: usize = 256 * 1024;

/// Returns `true` if `raw` points to an HLS `.m3u8` playlist on `http` or `https`.
fn is_hls_manifest_url(raw: &str) -> bool {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    parsed
        .path_segments()
        .and_then(Iterator::last)
        .and_then(|seg| seg.rsplit_once('.'))
        .is_some_and(|(stem, ext)| !stem.is_empty() && ext.eq_ignore_ascii_case("m3u8"))
}

async fn fetch_hls_text(
    client: &reqwest::Client,
    url: &Url,
    headers: &reqwest::header::HeaderMap,
    timeout: Duration,
    max_bytes: usize,
) -> Option<String> {
    let mut resp = client
        .get(url.clone())
        .headers(headers.clone())
        .timeout(timeout)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let mut buf = Vec::new();
    while let Ok(Some(chunk)) = resp.chunk().await {
        let remaining = max_bytes.saturating_sub(buf.len());
        if remaining == 0 {
            break;
        }
        let take = chunk.len().min(remaining);
        buf.extend_from_slice(&chunk[..take]);
        if buf.len() >= max_bytes {
            break;
        }
    }
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn hls_master_candidates(leaf_url: &Url) -> Vec<(Url, String)> {
    let Some(segments) = leaf_url
        .path_segments()
        .map(|iter| iter.filter(|s| !s.is_empty()).collect::<Vec<_>>())
    else {
        return Vec::new();
    };
    let Some(&leaf_name) = segments.last() else {
        return Vec::new();
    };

    let mut out = Vec::new();
    let mut push_candidate = |dir_segments: &[&str], filename: &str, rel_leaf: String| {
        let mut cand = leaf_url.clone();
        let mut path = String::from("/");
        for seg in dir_segments {
            path.push_str(seg);
            path.push('/');
        }
        path.push_str(filename);
        cand.set_path(&path);
        cand.set_fragment(None);
        if cand != *leaf_url && !out.iter().any(|(existing, _)| existing == &cand) {
            out.push((cand, rel_leaf));
        }
    };

    if segments.len() >= 2 {
        let parent_dir = &segments[..segments.len() - 2];
        let rel_from_parent = format!("{}/{leaf_name}", segments[segments.len() - 2]);
        for name in ["master.m3u8", "index.m3u8", "manifest.m3u8", "playlist.m3u8"] {
            push_candidate(parent_dir, name, rel_from_parent.clone());
        }
    }

    let same_dir = &segments[..segments.len() - 1];
    for name in ["master.m3u8", "manifest.m3u8"] {
        if !leaf_name.eq_ignore_ascii_case(name) {
            push_candidate(same_dir, name, leaf_name.to_string());
        }
    }

    out
}

fn is_matching_hls_master(body: &str, expected_rel_leaf: &str, leaf_filename: &str) -> bool {
    let trimmed = body.trim_start_matches('\u{feff}').trim_start();
    if !trimmed.starts_with("#EXTM3U") || !trimmed.contains("#EXT-X-STREAM-INF") {
        return false;
    }

    let expected_lower = expected_rel_leaf.to_ascii_lowercase();
    let expected_suffix = format!("/{expected_lower}");
    let expected_dot = format!("./{expected_lower}");
    let leaf_lower = leaf_filename.to_ascii_lowercase();
    let leaf_suffix = format!("/{leaf_lower}");
    let has_external_audio = trimmed.contains("#EXT-X-MEDIA:") && trimmed.contains("TYPE=AUDIO");

    for raw_line in trimmed.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let path_part = line
            .split(['?', '#'])
            .next()
            .unwrap_or(line)
            .to_ascii_lowercase();
        if path_part == expected_lower
            || path_part == expected_dot
            || path_part.ends_with(&expected_suffix)
        {
            return true;
        }
        if has_external_audio && (path_part == leaf_lower || path_part.ends_with(&leaf_suffix)) {
            return true;
        }
    }

    false
}

/// If `url` points to a leaf HLS media playlist (`#EXTINF` without `#EXT-X-STREAM-INF`), checks
/// canonical parent/sibling master playlist paths (`../master.m3u8`, etc.) and automatically
/// upgrades to the parent master when confirmed to reference the leaf stream so demuxed audio
/// tracks (`#EXT-X-MEDIA:TYPE=AUDIO`) are preserved. Fails open and returns `url` unchanged when
/// already a master playlist, standalone muxed playlist, or unreachable.
async fn resolve_hls_master_url(
    client: &reqwest::Client,
    url: &str,
    headers: &BTreeMap<String, String>,
) -> String {
    let trimmed = url.trim();
    if !is_hls_manifest_url(trimmed) || is_known_media_host(trimmed) {
        return trimmed.to_string();
    }
    let Ok(leaf_url) = Url::parse(trimmed) else {
        return trimmed.to_string();
    };
    let Some(leaf_filename) = leaf_url
        .path_segments()
        .and_then(Iterator::last)
        .filter(|s| !s.is_empty())
    else {
        return leaf_url.to_string();
    };

    let header_map = build_header_map(headers).unwrap_or_default();
    let Some(leaf_body) = fetch_hls_text(
        client,
        &leaf_url,
        &header_map,
        HLS_LEAF_INSPECT_TIMEOUT,
        HLS_LEAF_MAX_BYTES,
    )
    .await
    else {
        return leaf_url.to_string();
    };

    let clean_leaf = leaf_body.trim_start_matches('\u{feff}').trim_start();
    if !clean_leaf.starts_with("#EXTM3U")
        || clean_leaf.contains("#EXT-X-STREAM-INF")
        || !clean_leaf.contains("#EXTINF")
    {
        return leaf_url.to_string();
    }

    for (cand_url, rel_leaf) in hls_master_candidates(&leaf_url) {
        let Some(cand_body) = fetch_hls_text(
            client,
            &cand_url,
            &header_map,
            HLS_CANDIDATE_TIMEOUT,
            HLS_MASTER_MAX_BYTES,
        )
        .await
        else {
            continue;
        };
        if is_matching_hls_master(&cand_body, &rel_leaf, leaf_filename) {
            return cand_url.to_string();
        }
    }

    leaf_url.to_string()
}

/// Returns `true` if `raw` points to an adaptive streaming manifest (HLS `.m3u8` or DASH `.mpd`)
/// on any host.
pub fn is_stream_manifest_url(raw: &str) -> bool {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    parsed
        .path_segments()
        .and_then(Iterator::last)
        .and_then(|seg| seg.rsplit_once('.'))
        .is_some_and(|(stem, ext)| {
            !stem.is_empty()
                && STREAM_MANIFEST_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
        })
}

/// Returns `true` if `raw` targets a known social/video extractor host whose headers `yt-dlp`
/// should manage natively without desktop browser overrides.
fn is_known_media_host(raw: &str) -> bool {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str().map(str::to_ascii_lowercase) else {
        return false;
    };

    let host_matches = MEDIA_SITE_HOSTS
        .iter()
        .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")));
    if !host_matches {
        return false;
    }

    // Never treat an explicit direct archive/installer link as a streaming page.
    if let Some(last_segment) = parsed.path_segments().and_then(Iterator::last)
        && let Some((stem, ext)) = last_segment.rsplit_once('.')
        && !stem.is_empty()
        && DIRECT_NON_MEDIA_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
    {
        return false;
    }

    true
}

/// Returns `true` if `raw` points to a known streaming video/audio site or an HLS/DASH manifest
/// (`.m3u8` / `.mpd`) that should be probed and downloaded with `yt-dlp` instead of directly.
pub fn is_media_site_url(raw: &str) -> bool {
    is_known_media_host(raw) || is_stream_manifest_url(raw)
}

/// Returns `true` if `raw` targets YouTube or YouTube Music (`youtube.com`, `youtu.be`, `music.youtube.com`, etc.).
pub fn is_youtube_url(raw: &str) -> bool {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return false;
    };
    let Some(host) = parsed.host_str().map(str::to_ascii_lowercase) else {
        return false;
    };
    host == "youtube.com"
        || host.ends_with(".youtube.com")
        || host == "youtu.be"
        || host.ends_with(".youtu.be")
}

/// Returns `true` if a `yt-dlp` error indicates authentication/age-gating where retrying with
/// browser cookies (or handing off from the browser extension) can unlock the stream.
fn error_requires_auth_cookies(err_msg: &str) -> bool {
    let lower = err_msg.to_ascii_lowercase();
    lower.contains("sign in")
        || lower.contains("confirm your age")
        || lower.contains("age-restricted")
        || lower.contains("members-only")
        || lower.contains("premium members")
        || lower.contains("private video")
        || lower.contains("login required")
        || lower.contains("logged in")
        || lower.contains("not logged-in")
        || lower.contains("registered users")
        || lower.contains("cookies are needed")
        || lower.contains("authentication required")
        || lower.contains("use --cookies")
        || lower.contains("only available for")
        || lower.contains("cannot parse data")
}

/// Appends an actionable browser-extension hint when a cookie-free attempt hits a login wall.
fn enrich_auth_error(err: EngineError, had_cookies: bool) -> EngineError {
    if had_cookies {
        return err;
    }
    match err {
        EngineError::MediaTool(msg) if error_requires_auth_cookies(&msg) => EngineError::MediaTool(
            format!(
                "{msg} — Sign-in required: open this page in your browser and send it via the PhierDL extension."
            ),
        ),
        other => other,
    }
}

/// Resolves the Netscape cookie domain and `include_subdomains` flag for a target URL host.
fn cookie_scope_for_host(host: &str) -> (&str, bool) {
    let lower = host.to_ascii_lowercase();
    for &(suffix, cookie_domain) in SUBDOMAIN_COOKIE_DOMAINS {
        if lower
            .strip_suffix(suffix)
            .is_some_and(|prefix| prefix.is_empty() || prefix.ends_with('.'))
        {
            return (cookie_domain, true);
        }
    }
    (host, false)
}

/// Returns `true` if a `yt-dlp` error with cookies indicates SABR/web-client format exhaustion
/// where retrying without cookies lets unauthenticated clients succeed.
fn error_suggests_cookie_free_retry(err_msg: &str) -> bool {
    let lower = err_msg.to_ascii_lowercase();
    lower.contains("requested format is not available")
        || lower.contains("only images are available")
}

/// Escapes `%` as `%%` so literal filenames/titles never trigger `yt-dlp` output template expansion.
pub fn escape_yt_dlp_template_literal(raw: &str) -> String {
    raw.replace('%', "%%")
}

/// Builds deterministic `yt-dlp` probe CLI arguments for a URL, safe non-credential headers,
/// an optional JS runtime (`deno`/`node`/`bun`), and an optional domain-scoped Netscape cookie file.
pub fn build_probe_args(
    url: &str,
    headers: &BTreeMap<String, String>,
    cookies_file: Option<&Path>,
    js_runtime: Option<(&str, &Path)>,
) -> Vec<String> {
    let mut args = vec![
        "--dump-single-json".to_string(),
        "--no-warnings".to_string(),
        "--no-playlist".to_string(),
    ];
    if let Some((runtime, path)) = js_runtime {
        args.push(format!("--js-runtimes={runtime}:{}", path.to_string_lossy()));
    }
    if let Some(cookie_path) = cookies_file {
        args.push(format!("--cookies={}", cookie_path.to_string_lossy()));
    }
    if !is_known_media_host(url) {
        append_safe_header_args(&mut args, headers);
    }
    args.push("--".to_string());
    args.push(url.trim().to_string());
    args
}

/// Parameters for generating `yt-dlp` execution arguments.
#[derive(Debug, Clone)]
pub struct MediaDownloadArgsSpec<'a> {
    pub url: &'a str,
    pub preset: MediaFormatPreset,
    pub media_playlist: bool,
    pub dest_dir: &'a Path,
    pub output_template: &'a str,
    pub force_overwrite: bool,
    pub resume: bool,
    pub ffmpeg_path: Option<&'a Path>,
    pub rate_limit_bps: Option<u64>,
    pub headers: &'a BTreeMap<String, String>,
    pub cookies_file: Option<&'a Path>,
    pub js_runtime: Option<(&'a str, &'a Path)>,
}

/// Builds deterministic `yt-dlp` download CLI arguments.
pub fn build_download_args(spec: &MediaDownloadArgsSpec<'_>) -> Vec<String> {
    let mut args = vec![
        "--no-simulate".to_string(),
        "--no-quiet".to_string(),
        "--newline".to_string(),
        "--no-warnings".to_string(),
        if spec.resume {
            "--continue".to_string()
        } else {
            "--no-continue".to_string()
        },
        "--progress".to_string(),
        format!(
            "--progress-template=download:{PROGRESS_PREFIX}%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress.fragment_index)s|%(progress.fragment_count)s|%(progress.filename)s"
        ),
        format!("--print=after_move:{FILEPATH_PREFIX}%(filepath)s"),
    ];

    if spec.media_playlist {
        args.push("--yes-playlist".to_string());
    } else {
        args.push("--no-playlist".to_string());
    }

    args.push("-f".to_string());
    args.push(spec.preset.format_selector().to_string());
    if let Some(sort) = spec.preset.format_sort() {
        args.push("-S".to_string());
        args.push(sort.to_string());
    }

    if spec.preset.is_audio_only() {
        args.push("-x".to_string());
        args.push("--audio-format".to_string());
        args.push(spec.preset.output_ext().to_string());
    } else {
        args.push("--merge-output-format".to_string());
        args.push("mp4".to_string());
    }

    if spec.force_overwrite {
        args.push("--force-overwrites".to_string());
    } else {
        args.push("--no-overwrites".to_string());
    }

    if let Some((runtime, path)) = spec.js_runtime {
        args.push(format!("--js-runtimes={runtime}:{}", path.to_string_lossy()));
    }

    if let Some(ffmpeg) = spec.ffmpeg_path {
        args.push(format!("--ffmpeg-location={}", ffmpeg.to_string_lossy()));
    }

    if let Some(bps) = spec.rate_limit_bps.filter(|&v| v > 0) {
        args.push("--limit-rate".to_string());
        args.push(bps.to_string());
    }

    if let Some(cookie_path) = spec.cookies_file {
        args.push(format!("--cookies={}", cookie_path.to_string_lossy()));
    }

    // Pass destination directory separately via --paths so directory paths containing `%`
    // are never evaluated as output-template placeholders.
    args.push(format!("--paths={}", spec.dest_dir.to_string_lossy()));
    args.push(format!("--output={}", spec.output_template));

    // For known social/video extractor hosts (YouTube, Facebook, Instagram, TikTok, etc.),
    // let yt-dlp manage its own extractor-tuned headers. For arbitrary HLS/DASH CDN manifests
    // and generic probed URLs, forward safe Referer/Origin headers so hotlink-protected CDNs work.
    if !is_known_media_host(spec.url) {
        append_safe_header_args(&mut args, spec.headers);
    }

    args.push("--".to_string());
    args.push(spec.url.trim().to_string());
    args
}

/// Appends safe non-credential HTTP headers using `--add-header=<k>:<v>` (preventing flag
/// ambiguity and CRLF/NUL injection). `Cookie` and `Authorization` are intentionally excluded
/// from global `--add-header` so credentials never leak cross-origin to redirects/CDNs.
fn append_safe_header_args(args: &mut Vec<String>, headers: &BTreeMap<String, String>) {
    for (key, value) in headers {
        let k = key.trim();
        let v = value.trim();
        if k.is_empty() || v.is_empty() {
            continue;
        }
        if k.eq_ignore_ascii_case("cookie") || k.eq_ignore_ascii_case("authorization") {
            continue;
        }
        if k.contains(':')
            || k.contains('\r')
            || k.contains('\n')
            || k.contains('\0')
            || v.contains('\r')
            || v.contains('\n')
            || v.contains('\0')
        {
            continue;
        }
        args.push(format!("--add-header={k}:{v}"));
    }
}

/// RAII guard that removes a temporary Netscape cookies file when dropped.
struct TempCookieFile {
    path: PathBuf,
}

impl TempCookieFile {
    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempCookieFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Writes any `Cookie` header from `headers` into a domain-scoped temporary Netscape cookie jar
/// restricted strictly to `url`'s host so `yt-dlp` never leaks cookies to third-party origins.
async fn create_scoped_cookie_file(
    url: &str,
    headers: &BTreeMap<String, String>,
) -> Option<TempCookieFile> {
    let raw_cookie = headers
        .iter()
        .find(|(k, _)| k.trim().eq_ignore_ascii_case("cookie"))
        .map(|(_, v)| v.trim())
        .filter(|v| !v.is_empty())?;

    let parsed = Url::parse(url.trim()).ok()?;
    let host = parsed.host_str()?.trim();
    if host.is_empty() {
        return None;
    }
    let secure_flag = if parsed.scheme() == "https" {
        "TRUE"
    } else {
        "FALSE"
    };

    let mut content = String::from("# Netscape HTTP Cookie File\n");
    let mut count = 0usize;
    for pair in raw_cookie.split(';') {
        let trimmed = pair.trim();
        let Some((name, val)) = trimmed.split_once('=') else {
            continue;
        };
        let n = name.trim();
        let v = val.trim();
        if n.is_empty()
            || n.contains(['\t', '\r', '\n', '\0'])
            || v.contains(['\t', '\r', '\n', '\0'])
        {
            continue;
        }
        // Scope known multi-subdomain media platforms (`.facebook.com`, `.youtube.com`, etc.)
        // with `TRUE` so cookies survive redirects and API/player subdomain hops; keep unknown
        // hosts strictly scoped to exact host (`FALSE`).
        let (cookie_domain, include_subdomains) = cookie_scope_for_host(host);
        let sub_flag = if include_subdomains { "TRUE" } else { "FALSE" };
        content.push_str(&format!(
            "{cookie_domain}\t{sub_flag}\t/\t{secure_flag}\t0\t{n}\t{v}\n"
        ));
        count += 1;
    }
    if count == 0 {
        return None;
    }

    let path = std::env::temp_dir().join(format!("phierdl-cookies-{}.txt", Uuid::new_v4().simple()));
    tokio::fs::write(&path, content.as_bytes()).await.ok()?;
    Some(TempCookieFile { path })
}

/// Parsed live progress snapshot emitted by our `--progress-template`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaProgressLine {
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub total_bytes_is_estimate: bool,
    pub fragment_index: Option<u32>,
    pub fragment_count: Option<u32>,
    pub speed_bps: u64,
    pub eta_seconds: Option<u64>,
    pub filename: Option<String>,
}

/// Parses a single stdout/stderr line emitted by `yt-dlp --progress-template`.
/// Supports both the 8-field template (with `fragment_index|fragment_count`) and the
/// legacy 6-field template for offline stubs.
pub fn parse_progress_line(line: &str) -> Option<MediaProgressLine> {
    let payload = line.trim().strip_prefix(PROGRESS_PREFIX)?;
    let parts: Vec<&str> = payload.splitn(8, '|').collect();
    if parts.len() < 6 {
        return None;
    }
    let downloaded_raw = parts[0];
    let total_raw = parts[1];
    let total_est_raw = parts[2];
    let speed_raw = parts[3];
    let eta_raw = parts[4];
    let (frag_idx_raw, frag_cnt_raw, filename_raw) = if parts.len() == 8 {
        (Some(parts[5]), Some(parts[6]), parts[7])
    } else {
        (None, None, parts[5])
    };

    let downloaded_bytes = parse_optional_u64(downloaded_raw).unwrap_or(0);
    let exact_total = parse_optional_u64(total_raw);
    let est_total = parse_optional_u64(total_est_raw);
    let (total_bytes, total_bytes_is_estimate) = match (exact_total, est_total) {
        (Some(exact), _) => (Some(exact), false),
        (None, Some(est)) => (Some(est), true),
        (None, None) => (None, false),
    };
    let fragment_index = frag_idx_raw
        .and_then(parse_optional_u64)
        .and_then(|v| u32::try_from(v).ok());
    let fragment_count = frag_cnt_raw
        .and_then(parse_optional_u64)
        .and_then(|v| u32::try_from(v).ok())
        .filter(|&c| c > 0);
    let speed_bps = parse_optional_u64(speed_raw).unwrap_or(0);
    let eta_seconds = parse_optional_u64(eta_raw);
    let filename = Some(filename_raw.trim())
        .filter(|s| !s.is_empty() && *s != "NA" && *s != "None")
        .map(ToOwned::to_owned);

    Some(MediaProgressLine {
        downloaded_bytes,
        total_bytes,
        total_bytes_is_estimate,
        fragment_index,
        fragment_count,
        speed_bps,
        eta_seconds,
        filename,
    })
}

/// Parses a final file path line emitted by `--print=after_move:PHIERDL_FILE|%(filepath)s`.
pub fn parse_filepath_line(line: &str) -> Option<String> {
    let path = line.trim().strip_prefix(FILEPATH_PREFIX)?.trim();
    if path.is_empty() || path == "NA" || path == "None" {
        return None;
    }
    Some(path.to_string())
}

fn parse_optional_u64(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("na")
        || trimmed.eq_ignore_ascii_case("none")
    {
        return None;
    }
    if let Ok(int_val) = trimmed.parse::<u64>() {
        return Some(int_val);
    }
    let float_val = trimmed.parse::<f64>().ok()?;
    if float_val.is_finite() && float_val >= 0.0 {
        Some(float_val.round() as u64)
    } else {
        None
    }
}

#[derive(Debug, Deserialize)]
struct RawYtDlpFormat {
    width: Option<u32>,
    height: Option<u32>,
    vcodec: Option<String>,
    acodec: Option<String>,
    filesize: Option<u64>,
    filesize_approx: Option<u64>,
}

impl RawYtDlpFormat {
    /// Returns the video's shorter dimension (`min(width, height)`) when both are known so
    /// vertical Reels/Shorts/TikToks (`1080x1920`) report `1080` rather than `1920`.
    fn effective_resolution(&self) -> Option<u32> {
        match (self.width, self.height) {
            (Some(w), Some(h)) if w > 0 && h > 0 => Some(w.min(h)),
            (_, Some(h)) if h > 0 => Some(h),
            _ => None,
        }
    }
}

#[derive(Debug, Deserialize)]
struct RawYtDlpProbe {
    #[serde(rename = "_type")]
    kind: Option<String>,
    title: Option<String>,
    uploader: Option<String>,
    channel: Option<String>,
    duration: Option<f64>,
    thumbnail: Option<String>,
    playlist_count: Option<u32>,
    entries: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    formats: Vec<RawYtDlpFormat>,
}

/// Parses `yt-dlp --dump-single-json` output into normalized PhierDL probe metadata and presets.
pub fn parse_probe_json(url: &str, raw_json: &str) -> Result<MediaProbeResult, EngineError> {
    let parsed: RawYtDlpProbe = serde_json::from_str(raw_json)
        .map_err(|err| EngineError::MediaTool(format!("failed to parse yt-dlp metadata: {err}")))?;

    let title = parsed
        .title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Untitled media".to_string());
    let uploader = parsed
        .uploader
        .or(parsed.channel)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let duration_seconds = parsed
        .duration
        .filter(|d| d.is_finite() && *d >= 0.0)
        .map(|d| d.round() as u64);
    let url_has_list_param = Url::parse(url)
        .ok()
        .is_some_and(|u| u.query_pairs().any(|(k, v)| k == "list" && !v.trim().is_empty()));
    let playlist_count = parsed
        .playlist_count
        .or_else(|| parsed.entries.as_ref().map(|e| e.len() as u32));
    let is_playlist = parsed.kind.as_deref() == Some("playlist")
        || url_has_list_param
        || playlist_count.is_some_and(|c| c > 1);

    let max_video_res = parsed
        .formats
        .iter()
        .filter(|f| f.vcodec.as_deref() != Some("none"))
        .filter_map(RawYtDlpFormat::effective_resolution)
        .max();

    let best_audio_size = parsed
        .formats
        .iter()
        .filter(|f| {
            f.vcodec.as_deref() == Some("none")
                && f.acodec.as_deref().is_some_and(|a| a != "none")
        })
        .filter_map(|f| f.filesize.or(f.filesize_approx))
        .max();

    let mut formats = Vec::new();
    for preset in MediaFormatPreset::ALL {
        if let Some(cap_res) = preset.max_height()
            && let Some(max_res) = max_video_res
            && max_res < cap_res
        {
            continue;
        }
        let filesize_approx = if preset.is_audio_only() {
            best_audio_size
        } else {
            estimate_video_preset_size(&parsed.formats, preset.max_height(), best_audio_size)
        };
        formats.push(MediaFormatOption {
            preset,
            label: preset.label().to_string(),
            resolution: preset.resolution_label().map(ToOwned::to_owned),
            ext: preset.output_ext().to_string(),
            audio_only: preset.is_audio_only(),
            filesize_approx,
        });
    }

    Ok(MediaProbeResult {
        url: url.trim().to_string(),
        title,
        uploader,
        duration_seconds,
        thumbnail: parsed.thumbnail,
        is_playlist,
        playlist_count,
        formats,
    })
}

fn estimate_video_preset_size(
    formats: &[RawYtDlpFormat],
    max_height: Option<u32>,
    best_audio_size: Option<u64>,
) -> Option<u64> {
    let best_video = formats
        .iter()
        .filter(|f| f.vcodec.as_deref() != Some("none"))
        .filter(|f| match (max_height, f.effective_resolution()) {
            (Some(cap), Some(res)) => res <= cap,
            (Some(_), None) => false,
            (None, _) => true,
        })
        .max_by_key(|f| {
            (
                f.effective_resolution().unwrap_or(0),
                f.filesize.or(f.filesize_approx).unwrap_or(0),
            )
        })?;

    let video_size = best_video.filesize.or(best_video.filesize_approx)?;
    if best_video.acodec.as_deref() == Some("none") {
        Some(video_size.saturating_add(best_audio_size.unwrap_or(0)))
    } else {
        Some(video_size)
    }
}

/// Probes a video/audio page URL via `yt-dlp --dump-single-json --no-playlist`.
/// On YouTube/YouTube Music, probes without cookies first (avoiding YouTube's `web`-client SABR
/// format restriction) and retries with browser cookies automatically if auth/age-gating is hit.
pub async fn probe_media_url(
    client: &reqwest::Client,
    managed_bin_dir: &Path,
    tool_config: &ToolConfig,
    url: &str,
    headers: &BTreeMap<String, String>,
) -> Result<MediaProbeResult, EngineError> {
    let parsed_url = Url::parse(url.trim())
        .map_err(|_| EngineError::InvalidUrl(format!("invalid URL: {url}")))?;
    if parsed_url.scheme() != "http" && parsed_url.scheme() != "https" {
        return Err(EngineError::InvalidUrl(
            "only http and https URLs are supported".to_string(),
        ));
    }

    let effective_url = resolve_hls_master_url(client, parsed_url.as_str(), headers).await;

    let ((_, yt_dlp_opt), js_runtime) = tokio::join!(
        resolve_tool_path_async(
            MediaToolKind::YtDlp,
            managed_bin_dir.to_path_buf(),
            tool_config.clone(),
        ),
        detect_js_runtime_async(managed_bin_dir.to_path_buf(), tool_config.clone()),
    );
    let yt_dlp = yt_dlp_opt.ok_or_else(|| {
        EngineError::ToolMissing(
            "yt-dlp is not installed. Install it from Settings → Media tools or click Install yt-dlp."
                .to_string(),
        )
    })?;

    let js_ref = js_runtime
        .as_ref()
        .map(|(name, path)| (name.as_str(), path.as_path()));
    let has_cookies = headers
        .iter()
        .any(|(k, v)| k.trim().eq_ignore_ascii_case("cookie") && !v.trim().is_empty());

    if is_youtube_url(&effective_url) {
        // Primary: cookie-free so yt-dlp can use unauthenticated multi-client extraction (avoids web SABR).
        match run_probe_once(&yt_dlp, &effective_url, headers, None, js_ref).await {
            Ok(result) => return Ok(result),
            Err(err) if has_cookies && error_requires_auth_cookies(&err.to_string()) => {
                let cookie_file = create_scoped_cookie_file(&effective_url, headers).await;
                return run_probe_once(
                    &yt_dlp,
                    &effective_url,
                    headers,
                    cookie_file.as_ref().map(TempCookieFile::path),
                    js_ref,
                )
                .await;
            }
            Err(err) => return Err(enrich_auth_error(err, has_cookies)),
        }
    }

    let cookie_file = create_scoped_cookie_file(&effective_url, headers).await;
    match run_probe_once(
        &yt_dlp,
        &effective_url,
        headers,
        cookie_file.as_ref().map(TempCookieFile::path),
        js_ref,
    )
    .await
    {
        Ok(result) => Ok(result),
        Err(err) if cookie_file.is_some() && error_suggests_cookie_free_retry(&err.to_string()) => {
            run_probe_once(&yt_dlp, &effective_url, headers, None, js_ref).await
        }
        Err(err) => Err(enrich_auth_error(err, cookie_file.is_some())),
    }
}

async fn run_probe_once(
    yt_dlp: &Path,
    url: &str,
    headers: &BTreeMap<String, String>,
    cookies_file: Option<&Path>,
    js_runtime: Option<(&str, &Path)>,
) -> Result<MediaProbeResult, EngineError> {
    let args = build_probe_args(url, headers, cookies_file, js_runtime);
    let mut cmd = Command::new(yt_dlp);
    cmd.args(&args)
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    configure_background_command(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|err| EngineError::MediaTool(format!("failed to start yt-dlp: {err}")))?;

    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| EngineError::MediaTool("yt-dlp stdout pipe unavailable".to_string()))?;
    let mut stderr = child
        .stderr
        .take()
        .ok_or_else(|| EngineError::MediaTool("yt-dlp stderr pipe unavailable".to_string()))?;

    let out_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf).await;
        buf
    });
    let err_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        let _ = stderr.read_to_end(&mut buf).await;
        buf
    });

    let wait_res = tokio::time::timeout(PROBE_TIMEOUT, child.wait()).await;
    let status = match wait_res {
        Ok(Ok(st)) => st,
        Ok(Err(err)) => {
            kill_child_tree(&mut child).await;
            out_task.abort();
            err_task.abort();
            return Err(EngineError::MediaTool(format!("yt-dlp probe failed: {err}")));
        }
        Err(_) => {
            kill_child_tree(&mut child).await;
            out_task.abort();
            err_task.abort();
            return Err(EngineError::MediaTool(
                "yt-dlp probe timed out after 30 seconds".to_string(),
            ));
        }
    };

    let stdout_bytes = out_task.await.unwrap_or_default();
    let stderr_bytes = err_task.await.unwrap_or_default();

    if !status.success() {
        let stderr_str = String::from_utf8_lossy(&stderr_bytes);
        let detail = stderr_str
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("yt-dlp exited with an error")
            .trim();
        return Err(EngineError::MediaTool(detail.to_string()));
    }

    let stdout_str = String::from_utf8_lossy(&stdout_bytes);
    let json_line = stdout_str
        .lines()
        .find(|l| l.trim_start().starts_with('{'))
        .unwrap_or(stdout_str.trim());

    parse_probe_json(url, json_line)
}

/// Ensures `filename` has the expected extension for `preset` (e.g., `.mp4`, `.mp3`, `.m4a`).
pub fn ensure_media_filename(raw_name: &str, preset: MediaFormatPreset) -> String {
    let clean = sanitize_filename(raw_name);
    let ext = preset.output_ext();
    let stem = match clean.rsplit_once('.') {
        Some((s, existing_ext))
            if !s.is_empty()
                && matches!(
                    existing_ext.to_ascii_lowercase().as_str(),
                    "mp4" | "mkv" | "webm" | "mov" | "mp3" | "m4a" | "opus" | "wav" | "flac"
                ) =>
        {
            s
        }
        _ => clean.as_str(),
    };
    let stem = if stem.trim().is_empty() {
        "media"
    } else {
        stem.trim()
    };
    format!("{stem}.{ext}")
}

/// Resolves a non-colliding output filename in `dest_dir` according to `policy` for single-media transfers.
pub async fn resolve_media_output_filename(
    dest_dir: &Path,
    base_filename: &str,
    policy: DuplicatePolicy,
    resume: bool,
) -> Result<(String, bool), EngineError> {
    if resume {
        return Ok((base_filename.to_string(), false));
    }
    let candidate = dest_dir.join(base_filename);
    let exists = tokio::fs::try_exists(&candidate).await.unwrap_or(false);
    if !exists {
        return Ok((base_filename.to_string(), false));
    }

    match policy {
        DuplicatePolicy::Overwrite => Ok((base_filename.to_string(), true)),
        DuplicatePolicy::Prompt => Err(EngineError::DuplicateFile {
            filename: base_filename.to_string(),
            path: candidate.to_string_lossy().into_owned(),
        }),
        DuplicatePolicy::AutoRename => {
            let (stem, ext) = match base_filename.rsplit_once('.') {
                Some((s, e)) if !s.is_empty() => (s, Some(e)),
                _ => (base_filename, None),
            };
            for idx in 1..10_000_u32 {
                let next_name = match ext {
                    Some(e) => format!("{stem} ({idx}).{e}"),
                    None => format!("{stem} ({idx})"),
                };
                if !tokio::fs::try_exists(dest_dir.join(&next_name))
                    .await
                    .unwrap_or(false)
                {
                    return Ok((next_name, false));
                }
            }
            Err(EngineError::InvalidDestination(
                "too many duplicate files in destination directory".to_string(),
            ))
        }
    }
}

enum PipeLine {
    Stdout(String),
    Stderr(String),
}

/// Executes a unified media download via `yt-dlp`, streaming live progress from both stdout and
/// stderr into `ctx.events` and honoring pause, cancel, resume (`--continue`), speed limits
/// (`--limit-rate`), and post-completion checksums.
#[allow(clippy::too_many_arguments)]
pub async fn run_media_transfer(
    ctx: &TransferContext,
    managed_bin_dir: &Path,
    tool_config: &ToolConfig,
    record: &mut DownloadRecord,
    effective_rate_limit_bps: Option<u64>,
    duplicate_policy: DuplicatePolicy,
    resume: bool,
) -> Result<TransferStop, EngineError> {
    let ((_, yt_dlp_opt), (_, ffmpeg_opt), js_runtime) = tokio::join!(
        resolve_tool_path_async(
            MediaToolKind::YtDlp,
            managed_bin_dir.to_path_buf(),
            tool_config.clone(),
        ),
        resolve_tool_path_async(
            MediaToolKind::Ffmpeg,
            managed_bin_dir.to_path_buf(),
            tool_config.clone(),
        ),
        detect_js_runtime_async(managed_bin_dir.to_path_buf(), tool_config.clone()),
    );
    let yt_dlp = yt_dlp_opt.ok_or_else(|| {
        EngineError::ToolMissing(
            "yt-dlp is not installed. Install it from Settings → Media tools.".to_string(),
        )
    })?;

    let dest_dir = PathBuf::from(&record.destination_dir);
    tokio::fs::create_dir_all(&dest_dir).await?;

    let preset = record.media_format.unwrap_or(MediaFormatPreset::BestMp4);
    if record.media_format.is_none() {
        record.media_format = Some(preset);
    }
    if record.media_format_label.is_none() {
        record.media_format_label = Some(preset.label().to_string());
    }

    let (resolved_filename, force_overwrite) = if record.media_playlist {
        (
            record.filename.clone(),
            duplicate_policy == DuplicatePolicy::Overwrite,
        )
    } else {
        let desired = ensure_media_filename(&record.filename, preset);
        resolve_media_output_filename(&dest_dir, &desired, duplicate_policy, resume).await?
    };

    record.filename = resolved_filename.clone();
    let stem = resolved_filename
        .rsplit_once('.')
        .map_or(resolved_filename.as_str(), |(s, _)| s);
    let output_template = if record.media_playlist {
        "%(playlist_index)03d - %(title)s.%(ext)s".to_string()
    } else {
        format!("{}.%(ext)s", escape_yt_dlp_template_literal(stem))
    };

    let expected_part = dest_dir.join(format!("{resolved_filename}.part"));
    if record.temp_path.is_none() && !record.media_playlist {
        record.temp_path = Some(expected_part.to_string_lossy().into_owned());
    }

    let resolved_url = resolve_hls_master_url(&ctx.client, &record.url, &record.headers).await;
    if resolved_url != record.url {
        record.url = resolved_url;
    }

    record.status = DownloadStatus::Downloading;
    record.error_message = None;
    record.updated_at = Utc::now().to_rfc3339();
    ctx.db.update_download(record.clone()).await?;
    let _ = ctx.events.send(EngineEvent::StatusChanged {
        id: record.id.clone(),
        status: DownloadStatus::Downloading,
        error_message: None,
        download: record.clone(),
    });

    if ctx.cancel.is_cancelled() {
        return Ok(TransferStop::Cancelled);
    }

    let js_ref = js_runtime
        .as_ref()
        .map(|(name, path)| (name.as_str(), path.as_path()));
    let has_cookies = record
        .headers
        .iter()
        .any(|(k, v)| k.trim().eq_ignore_ascii_case("cookie") && !v.trim().is_empty());

    let primary_use_cookies = !is_youtube_url(&record.url) && has_cookies;
    let first_cookie = if primary_use_cookies {
        create_scoped_cookie_file(&record.url, &record.headers).await
    } else {
        None
    };

    let first_attempt = execute_yt_dlp_attempt(
        ctx,
        &yt_dlp,
        ffmpeg_opt.as_deref(),
        js_ref,
        &dest_dir,
        &output_template,
        preset,
        force_overwrite,
        resume,
        effective_rate_limit_bps,
        first_cookie.as_ref().map(TempCookieFile::path),
        record,
    )
    .await;
    drop(first_cookie);

    let reported_final_path = match first_attempt {
        Ok(AttemptOutcome::Cancelled) => return Ok(TransferStop::Cancelled),
        Ok(AttemptOutcome::Completed(fp)) => fp,
        Err(err)
            if !primary_use_cookies
                && has_cookies
                && error_requires_auth_cookies(&err.to_string()) =>
        {
            let auth_cookie = create_scoped_cookie_file(&record.url, &record.headers).await;
            match execute_yt_dlp_attempt(
                ctx,
                &yt_dlp,
                ffmpeg_opt.as_deref(),
                js_ref,
                &dest_dir,
                &output_template,
                preset,
                force_overwrite,
                resume,
                effective_rate_limit_bps,
                auth_cookie.as_ref().map(TempCookieFile::path),
                record,
            )
            .await?
            {
                AttemptOutcome::Cancelled => return Ok(TransferStop::Cancelled),
                AttemptOutcome::Completed(fp) => fp,
            }
        }
        Err(err)
            if primary_use_cookies && error_suggests_cookie_free_retry(&err.to_string()) =>
        {
            match execute_yt_dlp_attempt(
                ctx,
                &yt_dlp,
                ffmpeg_opt.as_deref(),
                js_ref,
                &dest_dir,
                &output_template,
                preset,
                force_overwrite,
                resume,
                effective_rate_limit_bps,
                None,
                record,
            )
            .await?
            {
                AttemptOutcome::Cancelled => return Ok(TransferStop::Cancelled),
                AttemptOutcome::Completed(fp) => fp,
            }
        }
        Err(err) => return Err(enrich_auth_error(err, has_cookies)),
    };

    let fallback_path = dest_dir.join(&resolved_filename);
    let final_path = match reported_final_path.map(PathBuf::from) {
        Some(reported) if tokio::fs::try_exists(&reported).await.unwrap_or(false) => reported,
        Some(reported) => {
            if tokio::fs::try_exists(&fallback_path).await.unwrap_or(false) {
                fallback_path
            } else {
                reported
            }
        }
        None => fallback_path,
    };

    if let Some(name) = final_path.file_name().and_then(|n| n.to_str())
        && !name.trim().is_empty()
    {
        record.filename = name.to_string();
    }
    let final_size = tokio::fs::metadata(&final_path)
        .await
        .map(|m| m.len())
        .ok();
    if let Some(size) = final_size {
        record.total_bytes = Some(size);
        record.downloaded_bytes = size;
    } else if let Some(total) = record.total_bytes {
        record.downloaded_bytes = total;
    }

    record.final_path = Some(final_path.to_string_lossy().into_owned());
    record.temp_path = None;
    record.speed_bps = 0;
    record.eta_seconds = Some(0);

    if let (Some(algo), Some(expected_hex)) = (
        record.expected_checksum_algo,
        record.expected_checksum_hex.clone(),
    ) && tokio::fs::try_exists(&final_path).await.unwrap_or(false)
    {
        record.status = DownloadStatus::Verifying;
        record.checksum_status = ChecksumStatus::Verifying;
        record.updated_at = Utc::now().to_rfc3339();
        ctx.db.update_download(record.clone()).await?;
        let _ = ctx.events.send(EngineEvent::StatusChanged {
            id: record.id.clone(),
            status: DownloadStatus::Verifying,
            error_message: None,
            download: record.clone(),
        });

        let computed = compute_file_checksum(&final_path, algo).await?;
        record.computed_checksum_algo = Some(algo);
        record.computed_checksum_hex = Some(computed.clone());
        record.checksum_status = if computed.eq_ignore_ascii_case(&expected_hex) {
            ChecksumStatus::Verified
        } else {
            ChecksumStatus::Mismatch
        };
    }

    let now = Utc::now().to_rfc3339();
    record.status = DownloadStatus::Completed;
    record.completed_at = Some(now.clone());
    record.updated_at = now;
    ctx.db.update_download(record.clone()).await?;
    let _ = ctx.events.send(EngineEvent::Completed {
        download: record.clone(),
    });

    Ok(TransferStop::Completed)
}

async fn read_lossy_lines<R, F>(reader: R, tx: mpsc::Sender<PipeLine>, make_line: F)
where
    R: AsyncRead + Unpin,
    F: Fn(String) -> PipeLine,
{
    let mut buf_reader = BufReader::new(reader);
    let mut raw = Vec::new();
    loop {
        raw.clear();
        match buf_reader.read_until(b'\n', &mut raw).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                while matches!(raw.last(), Some(b'\n' | b'\r')) {
                    raw.pop();
                }
                let line = String::from_utf8_lossy(&raw).into_owned();
                if tx.send(make_line(line)).await.is_err() {
                    break;
                }
            }
        }
    }
}

enum AttemptOutcome {
    Completed(Option<String>),
    Cancelled,
}

#[allow(clippy::too_many_arguments)]
async fn execute_yt_dlp_attempt(
    ctx: &TransferContext,
    yt_dlp: &Path,
    ffmpeg_path: Option<&Path>,
    js_runtime: Option<(&str, &Path)>,
    dest_dir: &Path,
    output_template: &str,
    preset: MediaFormatPreset,
    force_overwrite: bool,
    resume: bool,
    effective_rate_limit_bps: Option<u64>,
    cookies_file: Option<&Path>,
    record: &mut DownloadRecord,
) -> Result<AttemptOutcome, EngineError> {
    let args = build_download_args(&MediaDownloadArgsSpec {
        url: &record.url,
        preset,
        media_playlist: record.media_playlist,
        dest_dir,
        output_template,
        force_overwrite,
        resume,
        ffmpeg_path,
        rate_limit_bps: effective_rate_limit_bps,
        headers: &record.headers,
        cookies_file,
        js_runtime,
    });

    let mut cmd = Command::new(yt_dlp);
    cmd.args(&args)
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    configure_background_command(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|err| EngineError::MediaTool(format!("failed to spawn yt-dlp: {err}")))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| EngineError::MediaTool("yt-dlp stdout pipe unavailable".to_string()))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| EngineError::MediaTool("yt-dlp stderr pipe unavailable".to_string()))?;

    let (line_tx, mut line_rx) = mpsc::channel::<PipeLine>(256);
    let out_tx = line_tx.clone();
    let stdout_task = tokio::spawn(read_lossy_lines(stdout, out_tx, PipeLine::Stdout));
    let err_tx = line_tx;
    let stderr_task = tokio::spawn(read_lossy_lines(stderr, err_tx, PipeLine::Stderr));

    let mut reported_final_path: Option<String> = None;
    let mut stderr_tail: Vec<String> = Vec::new();
    let mut last_checkpoint = Instant::now();

    loop {
        let next_msg = tokio::select! {
            biased;
            () = ctx.cancel.cancelled() => {
                kill_child_tree(&mut child).await;
                stdout_task.abort();
                stderr_task.abort();
                record.speed_bps = 0;
                record.eta_seconds = None;
                record.updated_at = Utc::now().to_rfc3339();
                let _ = ctx.db.update_download(record.clone()).await;
                return Ok(AttemptOutcome::Cancelled);
            }
            msg = line_rx.recv() => msg,
        };

        let Some(pipe_line) = next_msg else {
            break;
        };

        let (is_stderr, line) = match pipe_line {
            PipeLine::Stdout(l) => (false, l),
            PipeLine::Stderr(l) => (true, l),
        };

        if let Some(fp) = parse_filepath_line(&line) {
            reported_final_path = Some(fp);
            continue;
        }
        if let Some(prog) = parse_progress_line(&line) {
            record.downloaded_bytes = prog.downloaded_bytes;
            if prog.total_bytes.is_some() {
                record.total_bytes = prog.total_bytes;
            }
            record.speed_bps = prog.speed_bps;
            record.eta_seconds = prog.eta_seconds;
            if let Some(ref active_file) = prog.filename {
                record.temp_path = Some(format!("{active_file}.part"));
            }

            let _ = ctx.events.send(EngineEvent::Progress {
                id: record.id.clone(),
                downloaded_bytes: record.downloaded_bytes,
                total_bytes: record.total_bytes,
                total_bytes_is_estimate: prog.total_bytes_is_estimate,
                fragment_index: prog.fragment_index,
                fragment_count: prog.fragment_count,
                speed_bps: record.speed_bps,
                eta_seconds: record.eta_seconds,
                segments: Vec::new(),
                torrent_info: None,
            });

            if last_checkpoint.elapsed() >= Duration::from_secs(1) {
                last_checkpoint = Instant::now();
                record.updated_at = Utc::now().to_rfc3339();
                let _ = ctx.db.update_download(record.clone()).await;
            }
            continue;
        }

        if is_stderr {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                stderr_tail.push(trimmed.to_string());
                if stderr_tail.len() > 24 {
                    stderr_tail.remove(0);
                }
            }
        }
    }

    let status = tokio::select! {
        biased;
        () = ctx.cancel.cancelled() => {
            kill_child_tree(&mut child).await;
            stdout_task.abort();
            stderr_task.abort();
            record.speed_bps = 0;
            record.eta_seconds = None;
            record.updated_at = Utc::now().to_rfc3339();
            let _ = ctx.db.update_download(record.clone()).await;
            return Ok(AttemptOutcome::Cancelled);
        }
        res = child.wait() => res?,
    };
    let _ = stdout_task.await;
    let _ = stderr_task.await;

    if !status.success() {
        let detail = stderr_tail
            .last()
            .map(String::as_str)
            .unwrap_or("yt-dlp failed to download media");
        return Err(EngineError::MediaTool(detail.to_string()));
    }

    Ok(AttemptOutcome::Completed(reported_final_path))
}

/// Cleans up `.part` / `.ytdl` sidecar files belonging strictly to `record` (requiring a `.`
/// separator after `stem` so sibling downloads like `Video (1).mp4.part` are never touched).
pub async fn cleanup_media_partial_files(record: &DownloadRecord) {
    if let Some(temp) = record.temp_path.as_deref()
        && tokio::fs::try_exists(temp).await.unwrap_or(false)
    {
        let _ = tokio::fs::remove_file(temp).await;
    }
    let dest_dir = PathBuf::from(&record.destination_dir);
    let stem = record
        .filename
        .rsplit_once('.')
        .map_or(record.filename.as_str(), |(s, _)| s);
    if stem.is_empty() {
        return;
    }
    let Ok(mut entries) = tokio::fs::read_dir(&dest_dir).await else {
        return;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        let belongs_to_stem = name_str
            .strip_prefix(stem)
            .is_some_and(|rest| rest.starts_with('.'));
        if belongs_to_stem
            && (name_str.ends_with(".part")
                || name_str.contains(".part-")
                || name_str.ends_with(".ytdl"))
        {
            let _ = tokio::fs::remove_file(entry.path()).await;
        }
    }
}
