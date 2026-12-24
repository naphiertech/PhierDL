use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use crc32fast::Hasher as Crc32Hasher;
use flate2::read::DeflateDecoder;
use futures_util::StreamExt;
use reqwest::Client;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, Command};
use uuid::Uuid;

use crate::error::EngineError;
use crate::model::{MediaToolInfo, MediaToolKind, MediaToolsStatus, ToolConfig, ToolSource};

const VERSION_TIMEOUT: Duration = Duration::from_secs(6);
const MAX_TOOL_DOWNLOAD_BYTES: u64 = 512 * 1024 * 1024;
const MAX_ZIP_CD_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES: u64 = 300 * 1024 * 1024;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Resolves the managed local `bin` directory used to store PhierDL-installed sidecars.
pub fn resolve_managed_bin_dir(db_path: &Path, config: &ToolConfig) -> PathBuf {
    if let Some(dir) = &config.managed_bin_dir
        && !dir.as_os_str().is_empty()
    {
        return dir.clone();
    }
    db_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map_or_else(|| PathBuf::from("bin"), |parent| parent.join("bin"))
}

/// Applies platform-specific process flags (suppressing console window flashes on Windows).
pub fn configure_background_command(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

/// Terminates a child process and, on Windows, its entire process tree (e.g., PyInstaller
/// `yt-dlp.exe` worker and spawned `ffmpeg.exe`) using zero `unsafe` code.
pub async fn kill_child_tree(child: &mut Child) {
    #[cfg(target_os = "windows")]
    if let Some(pid) = child.id() {
        let mut tk = Command::new("taskkill");
        tk.args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        configure_background_command(&mut tk);
        let _ = tokio::time::timeout(Duration::from_secs(3), tk.status()).await;
    }

    let _ = child.kill().await;
    let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
}

/// Resolves a tool binary checking managed `bin` first, then system `PATH`.
pub fn resolve_tool_path(
    tool: MediaToolKind,
    managed_bin_dir: &Path,
    config: &ToolConfig,
) -> (ToolSource, Option<PathBuf>) {
    let override_path = match tool {
        MediaToolKind::YtDlp => config.yt_dlp_override_path.as_ref(),
        MediaToolKind::Ffmpeg => config.ffmpeg_override_path.as_ref(),
        MediaToolKind::Deno => config.deno_override_path.as_ref(),
    };
    if let Some(explicit) = override_path {
        if explicit.is_file() {
            let source = if explicit.starts_with(managed_bin_dir) {
                ToolSource::Managed
            } else {
                ToolSource::System
            };
            return (source, Some(explicit.clone()));
        }
        return (ToolSource::Missing, None);
    }

    let managed_candidate = managed_bin_dir.join(tool.executable_name());
    if managed_candidate.is_file() {
        return (ToolSource::Managed, Some(managed_candidate));
    }

    if config.search_system_path.unwrap_or(true)
        && let Some(found) = find_on_path(tool, config.system_path_dirs.as_deref())
    {
        return (ToolSource::System, Some(found));
    }

    (ToolSource::Missing, None)
}

/// Async wrapper around [`resolve_tool_path`] that offloads filesystem/PATH probing to a blocking thread.
pub async fn resolve_tool_path_async(
    tool: MediaToolKind,
    managed_bin_dir: PathBuf,
    config: ToolConfig,
) -> (ToolSource, Option<PathBuf>) {
    tokio::task::spawn_blocking(move || resolve_tool_path(tool, &managed_bin_dir, &config))
        .await
        .unwrap_or((ToolSource::Missing, None))
}

/// Resolves a supported JavaScript runtime for `yt-dlp` YouTube challenge solving.
/// Checks PhierDL's managed `deno` first (including explicit overrides), then falls back
/// to `deno`, `node`, or `bun` on system `PATH`.
pub fn detect_js_runtime(
    managed_bin_dir: &Path,
    config: &ToolConfig,
) -> Option<(String, PathBuf)> {
    if let (_, Some(deno_path)) = resolve_tool_path(MediaToolKind::Deno, managed_bin_dir, config) {
        return Some(("deno".to_string(), deno_path));
    }

    if !config.search_system_path.unwrap_or(true) {
        return None;
    }
    let candidates: &[(&str, &str)] = {
        #[cfg(target_os = "windows")]
        {
            &[("deno", "deno.exe"), ("node", "node.exe"), ("bun", "bun.exe")]
        }
        #[cfg(not(target_os = "windows"))]
        {
            &[("deno", "deno"), ("node", "node"), ("bun", "bun")]
        }
    };

    if let Some(dirs) = config.system_path_dirs.as_deref() {
        for &(runtime, exe) in candidates {
            for dir in dirs {
                let path = dir.join(exe);
                if path.is_file() {
                    return Some((runtime.to_string(), path));
                }
            }
        }
        return None;
    }

    let path_var = std::env::var_os("PATH")?;
    for &(runtime, exe) in candidates {
        for dir in std::env::split_paths(&path_var) {
            let path = dir.join(exe);
            if path.is_file() {
                return Some((runtime.to_string(), path));
            }
        }
    }
    None
}

/// Async wrapper around [`detect_js_runtime`].
pub async fn detect_js_runtime_async(
    managed_bin_dir: PathBuf,
    config: ToolConfig,
) -> Option<(String, PathBuf)> {
    tokio::task::spawn_blocking(move || detect_js_runtime(&managed_bin_dir, &config))
        .await
        .ok()
        .flatten()
}

fn find_on_path(tool: MediaToolKind, override_dirs: Option<&[PathBuf]>) -> Option<PathBuf> {
    let exe_name = tool.executable_name();
    if let Some(dirs) = override_dirs {
        for dir in dirs {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        return None;
    }

    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(exe_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// Detects installation status, source, path, and version for `yt-dlp`, `ffmpeg`, and `deno`.
pub async fn detect_media_tools(
    managed_bin_dir: &Path,
    config: &ToolConfig,
) -> MediaToolsStatus {
    let (yt_dlp, ffmpeg, deno) = tokio::join!(
        detect_single_tool(MediaToolKind::YtDlp, managed_bin_dir, config),
        detect_single_tool(MediaToolKind::Ffmpeg, managed_bin_dir, config),
        detect_single_tool(MediaToolKind::Deno, managed_bin_dir, config),
    );
    MediaToolsStatus {
        managed_bin_dir: managed_bin_dir.to_string_lossy().into_owned(),
        yt_dlp,
        ffmpeg,
        deno,
    }
}

async fn detect_single_tool(
    tool: MediaToolKind,
    managed_bin_dir: &Path,
    config: &ToolConfig,
) -> MediaToolInfo {
    let (source, path) =
        resolve_tool_path_async(tool, managed_bin_dir.to_path_buf(), config.clone()).await;
    let version = match &path {
        Some(bin) => probe_tool_version(tool, bin).await,
        None => None,
    };
    MediaToolInfo {
        tool,
        installed: path.is_some(),
        source,
        path: path.map(|p| p.to_string_lossy().into_owned()),
        version,
        latest_version: None,
        update_available: None,
    }
}

const UPDATE_CHECK_TIMEOUT: Duration = Duration::from_secs(6);
const YT_DLP_LATEST_URL: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest";
const DENO_LATEST_URL: &str = "https://github.com/denoland/deno/releases/latest";
const FFMPEG_LATEST_VERSION_URL: &str = "https://www.gyan.dev/ffmpeg/builds/release-version";
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const FFMPEG_MACOS_DOWNLOAD_URL: &str =
    "https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip";
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
const FFMPEG_MACOS_DOWNLOAD_URL: &str =
    "https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/release/ffmpeg.zip";

/// Extracts a release version tag from a redirected GitHub `/releases/tag/<tag>` URL.
pub fn parse_release_tag_from_url(url: &str) -> Option<String> {
    let idx = url.find("/releases/tag/")?;
    let rest = &url[idx + "/releases/tag/".len()..];
    let tag = rest.split(['?', '#', '/']).next()?.trim();
    let stripped = tag.strip_prefix('v').or_else(|| tag.strip_prefix('V')).unwrap_or(tag);
    (!stripped.is_empty()).then(|| stripped.to_string())
}

/// Extracts the FFmpeg release version from a redirected Martin Riedl macOS download URL
/// (e.g. `https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip` -> `"9.1"`).
#[cfg(any(target_os = "macos", test))]
pub(crate) fn parse_martin_riedl_ffmpeg_version(url: &str) -> Option<String> {
    let path_only = url.split(['?', '#']).next()?;
    let trimmed = path_only.strip_suffix("/ffmpeg.zip")?;
    let segment = trimmed.rsplit('/').next()?;
    let (_, version) = segment.rsplit_once('_')?;
    let ver = version.trim();
    let valid = !ver.is_empty()
        && ver.len() <= 40
        && ver.chars().next().is_some_and(|c| c.is_ascii_digit())
        && ver
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    valid.then(|| ver.to_string())
}

/// Extracts leading dot-separated numeric version components (e.g. `"9.1-essentials"` -> `[9, 1]`).
fn parse_numeric_version_parts(raw: &str) -> Vec<u64> {
    let trimmed = raw.trim();
    let without_v = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let numeric_prefix: String = without_v
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    numeric_prefix
        .split('.')
        .filter(|part| !part.is_empty())
        .filter_map(|part| part.parse::<u64>().ok())
        .collect()
}

/// Returns `true` strictly when `latest` parses to a newer version than `installed`.
pub fn is_tool_update_available(installed: Option<&str>, latest: Option<&str>) -> bool {
    let (Some(inst), Some(lat)) = (installed, latest) else {
        return false;
    };
    let inst_parts = parse_numeric_version_parts(inst);
    let lat_parts = parse_numeric_version_parts(lat);
    if inst_parts.is_empty() || lat_parts.is_empty() {
        return inst.trim() != lat.trim();
    }
    let len = inst_parts.len().max(lat_parts.len());
    for i in 0..len {
        let a = inst_parts.get(i).copied().unwrap_or(0);
        let b = lat_parts.get(i).copied().unwrap_or(0);
        if b > a {
            return true;
        }
        if b < a {
            return false;
        }
    }
    false
}

async fn fetch_github_latest_tag(client: &Client, url: &str) -> Option<String> {
    let resp = client
        .head(url)
        .timeout(UPDATE_CHECK_TIMEOUT)
        .send()
        .await
        .ok()?;
    parse_release_tag_from_url(resp.url().as_str())
}

async fn fetch_ffmpeg_latest_version(client: &Client) -> Option<String> {
    #[cfg(all(target_os = "macos", any(target_arch = "aarch64", target_arch = "x86_64")))]
    {
        if let Ok(resp) = client
            .head(FFMPEG_MACOS_DOWNLOAD_URL)
            .timeout(UPDATE_CHECK_TIMEOUT)
            .send()
            .await
            && let Some(ver) = parse_martin_riedl_ffmpeg_version(resp.url().as_str())
        {
            return Some(ver);
        }
    }

    let resp = client
        .get(FFMPEG_LATEST_VERSION_URL)
        .timeout(UPDATE_CHECK_TIMEOUT)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    let ver = text.lines().next()?.trim();
    (!ver.is_empty() && ver.len() <= 40).then(|| ver.to_string())
}

fn apply_latest_version(info: &mut MediaToolInfo, latest: Option<String>) {
    if info.installed {
        info.update_available = latest
            .as_deref()
            .map(|lat| is_tool_update_available(info.version.as_deref(), Some(lat)));
    } else {
        info.update_available = None;
    }
    info.latest_version = latest;
}

/// Detects local media tools and concurrently checks upstream latest versions.
pub async fn check_media_tools_updates(
    client: &Client,
    managed_bin_dir: &Path,
    config: &ToolConfig,
) -> MediaToolsStatus {
    let (mut status, yt_latest, ff_latest, deno_latest) = tokio::join!(
        detect_media_tools(managed_bin_dir, config),
        fetch_github_latest_tag(client, YT_DLP_LATEST_URL),
        fetch_ffmpeg_latest_version(client),
        fetch_github_latest_tag(client, DENO_LATEST_URL),
    );
    apply_latest_version(&mut status.yt_dlp, yt_latest);
    apply_latest_version(&mut status.ffmpeg, ff_latest);
    apply_latest_version(&mut status.deno, deno_latest);
    status
}

async fn probe_tool_version(tool: MediaToolKind, bin: &Path) -> Option<String> {
    let mut cmd = Command::new(bin);
    match tool {
        MediaToolKind::YtDlp | MediaToolKind::Deno => {
            cmd.arg("--version");
        }
        MediaToolKind::Ffmpeg => {
            cmd.arg("-version");
        }
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    configure_background_command(&mut cmd);

    let mut child = cmd.spawn().ok()?;
    let mut stdout = child.stdout.take()?;

    let read_fut = async {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf).await;
        let _ = child.wait().await;
        buf
    };

    let Ok(bytes) = tokio::time::timeout(VERSION_TIMEOUT, read_fut).await else {
        kill_child_tree(&mut child).await;
        return None;
    };

    let text = String::from_utf8_lossy(&bytes);
    let first_line = text.lines().find(|l| !l.trim().is_empty())?.trim();
    Some(parse_version_line(tool, first_line))
}

fn parse_version_line(tool: MediaToolKind, line: &str) -> String {
    match tool {
        MediaToolKind::YtDlp => line.trim().to_string(),
        MediaToolKind::Ffmpeg => {
            if let Some(rest) = line.strip_prefix("ffmpeg version ") {
                rest.split_whitespace()
                    .next()
                    .unwrap_or(line)
                    .trim()
                    .to_string()
            } else {
                line.trim().to_string()
            }
        }
        MediaToolKind::Deno => {
            if let Some(rest) = line.strip_prefix("deno ") {
                rest.split_whitespace()
                    .next()
                    .unwrap_or(line)
                    .trim()
                    .to_string()
            } else {
                line.trim().to_string()
            }
        }
    }
}

fn default_download_url(tool: MediaToolKind) -> Result<&'static str, EngineError> {
    match tool {
        MediaToolKind::YtDlp => {
            #[cfg(target_os = "windows")]
            {
                Ok("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe")
            }
            #[cfg(target_os = "macos")]
            {
                Ok("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos")
            }
            #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
            {
                Ok("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp")
            }
        }
        MediaToolKind::Ffmpeg => {
            #[cfg(target_os = "windows")]
            {
                Ok("https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip")
            }
            #[cfg(all(target_os = "macos", any(target_arch = "aarch64", target_arch = "x86_64")))]
            {
                Ok(FFMPEG_MACOS_DOWNLOAD_URL)
            }
            #[cfg(not(any(
                target_os = "windows",
                all(target_os = "macos", target_arch = "aarch64"),
                all(target_os = "macos", target_arch = "x86_64"),
            )))]
            {
                Err(EngineError::MediaTool(
                    "automatic ffmpeg download is not configured for this platform; install ffmpeg via your system package manager".to_string(),
                ))
            }
        }
        MediaToolKind::Deno => {
            #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
            {
                Ok(
                    "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip",
                )
            }
            #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
            {
                Ok(
                    "https://github.com/denoland/deno/releases/latest/download/deno-aarch64-apple-darwin.zip",
                )
            }
            #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
            {
                Ok(
                    "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-apple-darwin.zip",
                )
            }
            #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
            {
                Ok(
                    "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip",
                )
            }
            #[cfg(not(any(
                all(target_os = "windows", target_arch = "x86_64"),
                all(target_os = "macos", target_arch = "aarch64"),
                all(target_os = "macos", target_arch = "x86_64"),
                all(target_os = "linux", target_arch = "x86_64"),
            )))]
            {
                Err(EngineError::MediaTool(
                    "automatic deno download is not configured for this architecture".to_string(),
                ))
            }
        }
    }
}

/// Downloads and atomically installs (or updates) `tool` into `managed_bin_dir`.
pub async fn install_or_update_tool(
    client: &Client,
    tool: MediaToolKind,
    managed_bin_dir: &Path,
    config: &ToolConfig,
) -> Result<MediaToolsStatus, EngineError> {
    let url = match tool {
        MediaToolKind::YtDlp => match &config.yt_dlp_download_url {
            Some(u) if !u.trim().is_empty() => u.trim().to_string(),
            _ => default_download_url(tool)?.to_string(),
        },
        MediaToolKind::Ffmpeg => match &config.ffmpeg_download_url {
            Some(u) if !u.trim().is_empty() => u.trim().to_string(),
            _ => default_download_url(tool)?.to_string(),
        },
        MediaToolKind::Deno => match &config.deno_download_url {
            Some(u) if !u.trim().is_empty() => u.trim().to_string(),
            _ => default_download_url(tool)?.to_string(),
        },
    };

    tokio::fs::create_dir_all(managed_bin_dir).await?;

    let token = Uuid::new_v4().simple().to_string();
    let download_tmp =
        managed_bin_dir.join(format!(".{}.{token}.download.tmp", tool.display_name()));
    let staged_tmp = managed_bin_dir.join(format!(".{}.{token}.staged.tmp", tool.display_name()));
    let target_path = managed_bin_dir.join(tool.executable_name());

    let result = async {
        stream_download_to_file(client, &url, &download_tmp).await?;

        let is_zip = is_zip_file(&download_tmp).await?;
        let final_staged = if is_zip {
            let src = download_tmp.clone();
            let dst = staged_tmp.clone();
            let exe_name = tool.executable_name().to_string();
            tokio::task::spawn_blocking(move || extract_binary_from_zip(&src, &exe_name, &dst))
                .await
                .map_err(|err| EngineError::MediaTool(format!("extraction task failed: {err}")))??;
            let _ = tokio::fs::remove_file(&download_tmp).await;
            staged_tmp.clone()
        } else {
            download_tmp.clone()
        };

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = tokio::fs::metadata(&final_staged).await?.permissions();
            perms.set_mode(0o755);
            tokio::fs::set_permissions(&final_staged, perms).await?;
        }

        atomic_swap_file(&final_staged, &target_path).await?;
        Ok::<(), EngineError>(())
    }
    .await;

    if result.is_err() {
        let _ = tokio::fs::remove_file(&download_tmp).await;
        let _ = tokio::fs::remove_file(&staged_tmp).await;
    }
    result?;

    Ok(detect_media_tools(managed_bin_dir, config).await)
}

async fn stream_download_to_file(
    client: &Client,
    url: &str,
    dest: &Path,
) -> Result<(), EngineError> {
    let resp = client.get(url).send().await?;
    let status = resp.status();
    if !status.is_success() {
        return Err(EngineError::MediaTool(format!(
            "download failed with HTTP {} for {url}",
            status.as_u16()
        )));
    }

    let mut file = tokio::fs::File::create(dest).await?;
    let mut stream = resp.bytes_stream();
    let mut total: u64 = 0;

    while let Some(chunk) = stream.next().await {
        let bytes = chunk?;
        total = total.saturating_add(bytes.len() as u64);
        if total > MAX_TOOL_DOWNLOAD_BYTES {
            return Err(EngineError::MediaTool(
                "downloaded tool archive exceeded maximum allowed size".to_string(),
            ));
        }
        file.write_all(&bytes).await?;
    }
    file.flush().await?;
    file.sync_all().await?;

    if total == 0 {
        return Err(EngineError::MediaTool(
            "downloaded tool binary was empty".to_string(),
        ));
    }
    Ok(())
}

async fn is_zip_file(path: &Path) -> Result<bool, EngineError> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut magic = [0u8; 4];
    match file.read_exact(&mut magic).await {
        Ok(_) => Ok(magic == [0x50, 0x4B, 0x03, 0x04]),
        Err(err) if err.kind() == std::io::ErrorKind::UnexpectedEof => Ok(false),
        Err(err) => Err(EngineError::Io(err)),
    }
}

async fn atomic_swap_file(staged: &Path, target: &Path) -> Result<(), EngineError> {
    if tokio::fs::rename(staged, target).await.is_ok() {
        return Ok(());
    }
    let backup = target.with_extension(format!("bak.{}", Uuid::new_v4().simple()));
    let moved_old = tokio::fs::rename(target, &backup).await.is_ok();
    match tokio::fs::rename(staged, target).await {
        Ok(()) => {
            if moved_old {
                let _ = tokio::fs::remove_file(&backup).await;
            }
            Ok(())
        }
        Err(err) => {
            if moved_old {
                let _ = tokio::fs::rename(&backup, target).await;
            }
            Err(EngineError::Io(err))
        }
    }
}

/// Pure safe Rust ZIP extractor that locates `target_basename` in a standard ZIP archive's
/// Central Directory, verifies bounds/encryption/CRC-32/length, and writes it safely to `dest_path`.
fn extract_binary_from_zip(
    zip_path: &Path,
    target_basename: &str,
    dest_path: &Path,
) -> Result<(), EngineError> {
    let mut file = File::open(zip_path)?;
    let file_len = file.metadata()?.len();
    if file_len < 22 {
        return Err(EngineError::MediaTool(
            "archive is too small to be a valid ZIP file".to_string(),
        ));
    }

    let search_len = file_len.min(65_557) as usize;
    file.seek(SeekFrom::Start(file_len - search_len as u64))?;
    let mut tail = vec![0u8; search_len];
    file.read_exact(&mut tail)?;

    // Locate the true EOCD record verifying its comment length ends exactly at EOF.
    let eocd_pos = (0..=tail.len().saturating_sub(22))
        .rev()
        .find(|&pos| {
            if &tail[pos..pos + 4] != b"PK\x05\x06" {
                return false;
            }
            let comment_len = u16::from_le_bytes([tail[pos + 20], tail[pos + 21]]) as usize;
            pos + 22 + comment_len == tail.len()
        })
        .ok_or_else(|| {
            EngineError::MediaTool("invalid ZIP archive: missing central directory".to_string())
        })?;

    let eocd = &tail[eocd_pos..];
    let entry_count_raw = read_u16_le(eocd, 10)?;
    let cd_size_raw = read_u32_le(eocd, 12)?;
    let cd_offset_raw = read_u32_le(eocd, 16)?;
    if entry_count_raw == u16::MAX || cd_size_raw == u32::MAX || cd_offset_raw == u32::MAX {
        return Err(EngineError::MediaTool(
            "ZIP64 archives are not supported by the built-in extractor".to_string(),
        ));
    }

    let entry_count = usize::from(entry_count_raw);
    let cd_size = u64::from(cd_size_raw);
    let cd_offset = u64::from(cd_offset_raw);
    if cd_size > MAX_ZIP_CD_BYTES || cd_offset.saturating_add(cd_size) > file_len {
        return Err(EngineError::MediaTool(
            "invalid ZIP archive: central directory out of bounds".to_string(),
        ));
    }

    file.seek(SeekFrom::Start(cd_offset))?;
    let mut cd = vec![0u8; cd_size as usize];
    file.read_exact(&mut cd)?;

    let mut cursor = 0usize;
    let mut matched: Option<ZipEntryMeta> = None;

    for _ in 0..entry_count {
        if cursor + 46 > cd.len() || &cd[cursor..cursor + 4] != b"PK\x01\x02" {
            break;
        }
        let gp_flags = read_u16_le(&cd, cursor + 8)?;
        let method = read_u16_le(&cd, cursor + 10)?;
        let expected_crc = read_u32_le(&cd, cursor + 16)?;
        let compressed_raw = read_u32_le(&cd, cursor + 20)?;
        let uncompressed_raw = read_u32_le(&cd, cursor + 24)?;
        let name_len = usize::from(read_u16_le(&cd, cursor + 28)?);
        let extra_len = usize::from(read_u16_le(&cd, cursor + 30)?);
        let comment_len = usize::from(read_u16_le(&cd, cursor + 32)?);
        let local_offset_raw = read_u32_le(&cd, cursor + 42)?;

        let name_start = cursor + 46;
        let name_end = name_start + name_len;
        if name_end > cd.len() {
            break;
        }
        let name = String::from_utf8_lossy(&cd[name_start..name_end]);
        let basename = name.rsplit(['/', '\\']).next().unwrap_or_default();

        if !name.ends_with('/')
            && !name.contains("..")
            && basename.eq_ignore_ascii_case(target_basename)
        {
            if (gp_flags & 0x0001) != 0 {
                return Err(EngineError::MediaTool(format!(
                    "encrypted ZIP entry '{target_basename}' is not supported"
                )));
            }
            if compressed_raw == u32::MAX
                || uncompressed_raw == u32::MAX
                || local_offset_raw == u32::MAX
            {
                return Err(EngineError::MediaTool(
                    "ZIP64 archive entries are not supported by the built-in extractor".to_string(),
                ));
            }
            matched = Some(ZipEntryMeta {
                method,
                expected_crc,
                compressed_size: u64::from(compressed_raw),
                uncompressed_size: u64::from(uncompressed_raw),
                local_offset: u64::from(local_offset_raw),
            });
            break;
        }

        cursor = name_end + extra_len + comment_len;
    }

    let entry = matched.ok_or_else(|| {
        EngineError::MediaTool(format!(
            "downloaded archive did not contain '{target_basename}'"
        ))
    })?;

    if entry.uncompressed_size > MAX_ZIP_ENTRY_BYTES {
        return Err(EngineError::MediaTool(format!(
            "archive entry '{target_basename}' exceeded maximum size"
        )));
    }

    if entry.local_offset.saturating_add(30) > file_len {
        return Err(EngineError::MediaTool(
            "invalid ZIP archive: local file header out of bounds".to_string(),
        ));
    }

    file.seek(SeekFrom::Start(entry.local_offset))?;
    let mut lfh = [0u8; 30];
    file.read_exact(&mut lfh)?;
    if &lfh[0..4] != b"PK\x03\x04" {
        return Err(EngineError::MediaTool(
            "invalid ZIP archive: corrupt local file header".to_string(),
        ));
    }
    let lfh_name_len = u64::from(read_u16_le(&lfh, 26)?);
    let lfh_extra_len = u64::from(read_u16_le(&lfh, 28)?);
    let data_offset = entry
        .local_offset
        .saturating_add(30)
        .saturating_add(lfh_name_len)
        .saturating_add(lfh_extra_len);
    if data_offset.saturating_add(entry.compressed_size) > file_len {
        return Err(EngineError::MediaTool(
            "invalid ZIP archive: compressed entry data out of bounds".to_string(),
        ));
    }
    file.seek(SeekFrom::Start(data_offset))?;

    let limited = file.take(entry.compressed_size);
    let mut out = File::create(dest_path)?;
    let mut hasher = Crc32Hasher::new();
    let mut written: u64 = 0;

    match entry.method {
        0 => copy_with_crc(limited, &mut out, &mut hasher, &mut written)?,
        8 => {
            let decoder = DeflateDecoder::new(limited);
            copy_with_crc(decoder, &mut out, &mut hasher, &mut written)?;
        }
        other => {
            return Err(EngineError::MediaTool(format!(
                "unsupported ZIP compression method {other} for '{target_basename}'"
            )));
        }
    }

    out.flush()?;
    out.sync_all()?;

    let actual_crc = hasher.finalize();
    if actual_crc != entry.expected_crc {
        return Err(EngineError::MediaTool(format!(
            "CRC-32 mismatch extracting '{target_basename}'"
        )));
    }
    if written == 0 || written != entry.uncompressed_size {
        return Err(EngineError::MediaTool(format!(
            "extracted '{target_basename}' size mismatch (expected {}, got {written})",
            entry.uncompressed_size
        )));
    }

    Ok(())
}

struct ZipEntryMeta {
    method: u16,
    expected_crc: u32,
    compressed_size: u64,
    uncompressed_size: u64,
    local_offset: u64,
}

fn copy_with_crc<R: Read, W: Write>(
    mut reader: R,
    writer: &mut W,
    hasher: &mut Crc32Hasher,
    written: &mut u64,
) -> Result<(), EngineError> {
    let mut buf = [0u8; 32 * 1024];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        *written = written.saturating_add(n as u64);
        if *written > MAX_ZIP_ENTRY_BYTES {
            return Err(EngineError::MediaTool(
                "extracted archive entry exceeded maximum allowed size".to_string(),
            ));
        }
        hasher.update(&buf[..n]);
        writer.write_all(&buf[..n])?;
    }
    Ok(())
}

fn read_u16_le(slice: &[u8], offset: usize) -> Result<u16, EngineError> {
    let bytes: [u8; 2] = slice
        .get(offset..offset + 2)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| EngineError::MediaTool("unexpected end of ZIP header".to_string()))?;
    Ok(u16::from_le_bytes(bytes))
}

fn read_u32_le(slice: &[u8], offset: usize) -> Result<u32, EngineError> {
    let bytes: [u8; 4] = slice
        .get(offset..offset + 4)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| EngineError::MediaTool("unexpected end of ZIP header".to_string()))?;
    Ok(u32::from_le_bytes(bytes))
}

#[cfg(test)]
mod tests {
    use super::{
        is_tool_update_available, parse_martin_riedl_ffmpeg_version, parse_release_tag_from_url,
    };

    #[test]
    fn parses_github_release_tags_from_redirect_urls() {
        assert_eq!(
            parse_release_tag_from_url("https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12"),
            Some("2026.12.12".to_string())
        );
        assert_eq!(
            parse_release_tag_from_url("https://github.com/denoland/deno/releases/tag/v2.9.9?ref=1"),
            Some("2.9.9".to_string())
        );
        assert_eq!(parse_release_tag_from_url("https://github.com/yt-dlp/yt-dlp/releases"), None);
    }

    #[test]
    fn parses_martin_riedl_macos_ffmpeg_versions() {
        assert_eq!(
            parse_martin_riedl_ffmpeg_version(
                "https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip"
            ),
            Some("9.1".to_string())
        );
        assert_eq!(
            parse_martin_riedl_ffmpeg_version(
                "https://ffmpeg.martin-riedl.de/download/macos/amd64/1795212433_8.0.1/ffmpeg.zip?v=1"
            ),
            Some("8.0.1".to_string())
        );
        assert_eq!(
            parse_martin_riedl_ffmpeg_version(
                "https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip"
            ),
            None
        );
    }

    #[test]
    fn compares_media_tool_versions_accurately() {
        assert!(!is_tool_update_available(Some("2026.12.12"), Some("2026.12.12")));
        assert!(is_tool_update_available(Some("2026.12.12"), Some("2026.12.20")));
        assert!(!is_tool_update_available(
            Some("9.1-essentials_build-www.gyan.dev"),
            Some("9.1"),
        ));
        assert!(is_tool_update_available(
            Some("9.1-essentials_build-www.gyan.dev"),
            Some("9.2"),
        ));
        assert!(!is_tool_update_available(Some("2.9.9"), Some("v2.9.9")));
        assert!(is_tool_update_available(Some("2.9.9"), Some("v2.10.0")));
        assert!(!is_tool_update_available(Some("2.10.0"), Some("v2.9.9")));
    }
}
