use std::collections::BTreeMap;

use reqwest::header::{
    ACCEPT_RANGES, CONTENT_DISPOSITION, CONTENT_LENGTH, ETAG, HeaderMap, HeaderName, HeaderValue,
    LAST_MODIFIED,
};
use reqwest::{Client, Response};
use url::Url;

use crate::checksum::parse_server_digest;
use crate::error::EngineError;
use crate::model::ProbeMetadata;

pub struct ProbeOutcome {
    pub metadata: ProbeMetadata,
    /// Present when HEAD was rejected and we fell back to GET, allowing reuse of the open stream.
    pub open_get_response: Option<Response>,
}

/// Validates and converts user-supplied custom headers into a reqwest `HeaderMap`.
pub fn build_header_map(headers: &BTreeMap<String, String>) -> Result<HeaderMap, EngineError> {
    let mut map = HeaderMap::new();
    for (k, v) in headers {
        let name = HeaderName::from_bytes(k.as_bytes())
            .map_err(|_| EngineError::InvalidHeader(format!("invalid header name '{k}'")))?;
        let val = HeaderValue::from_str(v)
            .map_err(|_| EngineError::InvalidHeader(format!("invalid value for header '{k}'")))?;
        map.insert(name, val);
    }
    Ok(map)
}

/// Probes an HTTP(S) URL using HEAD, falling back to GET (and returning that stream) if HEAD fails.
/// Retries transient 5xx/network failures up to `max_retries` times with exponential backoff.
pub async fn probe_url(
    client: &Client,
    url: &str,
    headers: &BTreeMap<String, String>,
    explicit_filename: Option<&str>,
    max_retries: u32,
) -> Result<ProbeOutcome, EngineError> {
    let mut attempt: u32 = 0;
    loop {
        match probe_url_once(client, url, headers, explicit_filename).await {
            Ok(outcome) => return Ok(outcome),
            Err(err) if is_retryable_probe_error(&err) && attempt < max_retries => {
                attempt += 1;
                let delay_ms = 200u64.saturating_mul(1u64 << attempt.min(4));
                tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            }
            Err(err) => return Err(err),
        }
    }
}

fn is_retryable_probe_error(err: &EngineError) -> bool {
    match err {
        EngineError::Network(_) => true,
        EngineError::HttpStatus { status, .. } => matches!(*status, 429 | 500 | 502 | 503 | 504),
        _ => false,
    }
}

async fn probe_url_once(
    client: &Client,
    url: &str,
    headers: &BTreeMap<String, String>,
    explicit_filename: Option<&str>,
) -> Result<ProbeOutcome, EngineError> {
    let header_map = build_header_map(headers)?;

    let head_res = client.head(url).headers(header_map.clone()).send().await;
    let (resp, is_get) = match head_res {
        Ok(r) if r.status().is_success() => (r, false),
        Ok(r) if matches!(r.status().as_u16(), 405 | 501 | 400) => {
            (client.get(url).headers(header_map).send().await?, true)
        }
        Ok(r) if matches!(r.status().as_u16(), 401 | 403 | 410) => {
            // Confirm via GET in case the server only blocks HEAD on signed URLs.
            let get_resp = client.get(url).headers(header_map).send().await?;
            let code = get_resp.status().as_u16();
            if matches!(code, 401 | 403 | 410) {
                return Err(EngineError::LinkExpired {
                    status: code,
                    url: get_resp.url().to_string(),
                });
            }
            (get_resp, true)
        }
        Ok(r) => {
            return Err(EngineError::HttpStatus {
                status: r.status().as_u16(),
                url: r.url().to_string(),
            });
        }
        Err(_) => (client.get(url).headers(header_map).send().await?, true),
    };

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let target = resp.url().to_string();
        if matches!(code, 401 | 403 | 410) {
            return Err(EngineError::LinkExpired {
                status: code,
                url: target,
            });
        }
        return Err(EngineError::HttpStatus {
            status: code,
            url: target,
        });
    }

    let final_url = resp.url().to_string();
    let resp_headers = resp.headers();

    let total_bytes = resp_headers
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok());

    let accepts_ranges = resp_headers
        .get(ACCEPT_RANGES)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.eq_ignore_ascii_case("bytes"));

    let etag = resp_headers
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);

    let last_modified = resp_headers
        .get(LAST_MODIFIED)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);

    let cd_filename = resp_headers
        .get(CONTENT_DISPOSITION)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_content_disposition_filename);

    let server_digest = parse_server_digest(resp_headers);
    let filename = resolve_filename(explicit_filename, cd_filename.as_deref(), &final_url);

    Ok(ProbeOutcome {
        metadata: ProbeMetadata {
            final_url,
            filename,
            total_bytes,
            accepts_ranges,
            etag,
            last_modified,
            server_digest,
        },
        open_get_response: if is_get { Some(resp) } else { None },
    })
}

pub fn resolve_filename(
    explicit_filename: Option<&str>,
    content_disposition: Option<&str>,
    url: &str,
) -> String {
    let raw = explicit_filename
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| content_disposition.map(ToOwned::to_owned))
        .or_else(|| filename_from_url(url))
        .unwrap_or_else(|| "download.bin".to_string());
    sanitize_filename(&raw)
}

pub fn filename_from_url(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    let seg = parsed.path_segments()?.rfind(|s| !s.is_empty())?;
    let decoded = percent_decode(seg);
    let trimmed = decoded.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(sanitize_filename(trimmed))
    }
}

fn parse_content_disposition_filename(header: &str) -> Option<String> {
    for part in header.split(';').map(str::trim) {
        if let Some(rest) = strip_ascii_prefix(part, "filename*=") {
            let value = rest
                .split_once("''")
                .map_or(rest, |(_, encoded)| encoded)
                .trim_matches('"');
            let decoded = percent_decode(value);
            if !decoded.trim().is_empty() {
                return Some(decoded);
            }
        }
    }

    for part in header.split(';').map(str::trim) {
        if let Some(rest) = strip_ascii_prefix(part, "filename=") {
            let unquoted = rest.trim_matches('"').trim();
            if !unquoted.is_empty() {
                return Some(unquoted.to_string());
            }
        }
    }

    None
}

fn strip_ascii_prefix<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let head = s.get(..prefix.len())?;
    if head.eq_ignore_ascii_case(prefix) {
        s.get(prefix.len()..)
    } else {
        None
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

const fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Removes path traversal, Windows reserved device names, and OS-disallowed filename characters.
pub fn sanitize_filename(name: &str) -> String {
    let leaf = name.rsplit(['/', '\\']).next().unwrap_or(name).trim();
    let cleaned: String = leaf
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim_matches([' ', '.']);
    if trimmed.is_empty() {
        return "download.bin".to_string();
    }

    // Guard Windows reserved device names (CON, PRN, AUX, NUL, COM1..9, LPT1..9).
    let stem = trimmed.split('.').next().unwrap_or(trimmed);
    let is_windows_reserved = matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    );
    let mut safe = if is_windows_reserved {
        format!("_{trimmed}")
    } else {
        trimmed.to_string()
    };

    // Cap overly long filenames while preserving extension.
    if safe.chars().count() > 200 {
        let path = std::path::Path::new(&safe);
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .filter(|e| e.chars().count() <= 20)
            .map(ToOwned::to_owned);
        let max_stem = 200 - ext.as_ref().map_or(0, |e| e.chars().count() + 1);
        let trunc_stem: String = safe.chars().take(max_stem).collect();
        safe = match ext {
            Some(e) => format!("{}.{}", trunc_stem.trim_end_matches('.'), e),
            None => trunc_stem,
        };
    }
    safe
}
