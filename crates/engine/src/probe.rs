use std::collections::BTreeMap;

use reqwest::Client;
use reqwest::header::{
    ACCEPT_RANGES, CONTENT_DISPOSITION, CONTENT_LENGTH, ETAG, HeaderMap, HeaderName, HeaderValue,
    LAST_MODIFIED,
};
use url::Url;

use crate::error::EngineError;
use crate::model::ProbeMetadata;

pub fn build_header_map(headers: &BTreeMap<String, String>) -> HeaderMap {
    let mut map = HeaderMap::new();
    for (k, v) in headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            map.insert(name, val);
        }
    }
    map
}

/// Probes an HTTP(S) URL using HEAD (falling back to GET headers if HEAD is rejected).
pub async fn probe_url(
    client: &Client,
    url: &str,
    headers: &BTreeMap<String, String>,
    explicit_filename: Option<&str>,
) -> Result<ProbeMetadata, EngineError> {
    let header_map = build_header_map(headers);

    let head_res = client.head(url).headers(header_map.clone()).send().await;
    let resp = match head_res {
        Ok(r) if r.status().is_success() => r,
        Ok(r) if matches!(r.status().as_u16(), 405 | 501 | 400 | 403) => {
            // Some servers reject HEAD; fall back to reading GET response headers.
            client.get(url).headers(header_map).send().await?
        }
        Ok(r) => {
            return Err(EngineError::HttpStatus {
                status: r.status().as_u16(),
                url: r.url().to_string(),
            });
        }
        Err(_) => client.get(url).headers(header_map).send().await?,
    };

    if !resp.status().is_success() {
        return Err(EngineError::HttpStatus {
            status: resp.status().as_u16(),
            url: resp.url().to_string(),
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

    let raw_filename = explicit_filename
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or(cd_filename)
        .or_else(|| filename_from_url(&final_url))
        .unwrap_or_else(|| "download.bin".to_string());

    Ok(ProbeMetadata {
        final_url,
        filename: sanitize_filename(&raw_filename),
        total_bytes,
        accepts_ranges,
        etag,
        last_modified,
    })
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
    // Prefer RFC 5987 filename*=UTF-8''... over plain filename="..."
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

/// Removes path traversal and OS-disallowed filename characters.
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
        "download.bin".to_string()
    } else {
        trimmed.to_string()
    }
}
