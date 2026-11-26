use std::path::Path;

use base64::Engine as _;
use md5::Md5;
use reqwest::header::HeaderMap;
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha512};
use tokio::fs::File;
use tokio::io::AsyncReadExt;

use crate::error::EngineError;
use crate::model::ChecksumAlgorithm;

const HASH_BUFFER_SIZE: usize = 64 * 1024;

/// Normalizes a user-supplied expected checksum (accepting optional `algo:` prefix)
/// and auto-detects the algorithm from digest length when omitted.
pub fn normalize_expected_checksum(
    raw: &str,
    explicit_algo: Option<ChecksumAlgorithm>,
) -> Result<(ChecksumAlgorithm, String), EngineError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(EngineError::InvalidChecksum(
            "checksum cannot be empty".to_string(),
        ));
    }

    let (prefix_algo, hex_part) = match trimmed.split_once(':') {
        Some((prefix, rest)) => match ChecksumAlgorithm::parse(prefix) {
            Some(algo) => (Some(algo), rest.trim()),
            None => (None, trimmed),
        },
        None => (None, trimmed),
    };

    let normalized = hex_part.to_ascii_lowercase();
    if !normalized.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(EngineError::InvalidChecksum(
            "checksum must contain only hexadecimal characters".to_string(),
        ));
    }

    let algo = explicit_algo
        .or(prefix_algo)
        .or_else(|| ChecksumAlgorithm::detect_from_hex_len(normalized.len()))
        .ok_or_else(|| {
            EngineError::InvalidChecksum(format!(
                "unrecognized checksum length {} (expected 32, 40, 64, or 128 hex chars)",
                normalized.len()
            ))
        })?;

    if normalized.len() != algo.hex_len() {
        return Err(EngineError::InvalidChecksum(format!(
            "{} checksum must be {} hex characters, got {}",
            algo.as_str(),
            algo.hex_len(),
            normalized.len()
        )));
    }

    Ok((algo, normalized))
}

/// Parses standard server integrity headers (`Digest` / `Content-MD5`).
pub fn parse_server_digest(headers: &HeaderMap) -> Option<(ChecksumAlgorithm, String)> {
    if let Some(digest_val) = headers.get("digest").and_then(|v| v.to_str().ok()) {
        // RFC 3230: Digest: sha-256=<base64>, md5=<base64>
        for part in digest_val.split(',').map(str::trim) {
            if let Some((algo_str, val)) = part.split_once('=')
                && let Some(algo) = ChecksumAlgorithm::parse(algo_str)
                && let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(val.trim())
            {
                let hex = bytes_to_hex(&bytes);
                if hex.len() == algo.hex_len() {
                    return Some((algo, hex));
                }
            }
        }
    }

    if let Some(md5_val) = headers.get("content-md5").and_then(|v| v.to_str().ok())
        && let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(md5_val.trim())
    {
        let hex = bytes_to_hex(&bytes);
        if hex.len() == ChecksumAlgorithm::Md5.hex_len() {
            return Some((ChecksumAlgorithm::Md5, hex));
        }
    }

    None
}

/// Streams a file asynchronously in 64 KiB chunks to compute its lowercase hex digest.
pub async fn compute_file_checksum(
    path: &Path,
    algo: ChecksumAlgorithm,
) -> Result<String, EngineError> {
    if !tokio::fs::try_exists(path).await? {
        return Err(EngineError::FileMissing(
            path.to_string_lossy().into_owned(),
        ));
    }

    let mut file = File::open(path).await?;
    let mut buf = vec![0_u8; HASH_BUFFER_SIZE];

    match algo {
        ChecksumAlgorithm::Sha256 => {
            let mut hasher = Sha256::new();
            loop {
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
            }
            Ok(bytes_to_hex(&hasher.finalize()))
        }
        ChecksumAlgorithm::Sha512 => {
            let mut hasher = Sha512::new();
            loop {
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
            }
            Ok(bytes_to_hex(&hasher.finalize()))
        }
        ChecksumAlgorithm::Md5 => {
            let mut hasher = Md5::new();
            loop {
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
            }
            Ok(bytes_to_hex(&hasher.finalize()))
        }
        ChecksumAlgorithm::Sha1 => {
            let mut hasher = Sha1::new();
            loop {
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
            }
            Ok(bytes_to_hex(&hasher.finalize()))
        }
    }
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}
