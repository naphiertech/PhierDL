use std::collections::BTreeMap;
use std::io::Write;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use crc32fast::Hasher as Crc32Hasher;
use flate2::Compression;
use flate2::write::DeflateEncoder;
use phierdl_engine::{
    AddDownloadRequest, ChecksumAlgorithm, ChecksumStatus, DownloadEngine, DownloadKind,
    DownloadStatus, EngineConfig, EngineEvent, MediaDownloadArgsSpec, MediaFormatPreset,
    MediaToolKind, ToolConfig, ToolSource, build_download_args, build_probe_args,
    escape_yt_dlp_template_literal, is_media_site_url, is_youtube_url, parse_filepath_line,
    parse_probe_json, parse_progress_line,
};
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use tokio::net::TcpListener;

async fn spawn_router(router: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)))
        .await
        .unwrap_or_else(|e| panic!("bind: {e}"));
    let addr = listener
        .local_addr()
        .unwrap_or_else(|e| panic!("local_addr: {e}"));
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    (format!("http://{addr}"), handle)
}

fn build_deflate_zip(entry_name: &str, payload: &[u8]) -> Vec<u8> {
    let mut hasher = Crc32Hasher::new();
    hasher.update(payload);
    let crc = hasher.finalize();

    let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
    encoder
        .write_all(payload)
        .unwrap_or_else(|e| panic!("deflate write: {e}"));
    let compressed = encoder
        .finish()
        .unwrap_or_else(|e| panic!("deflate finish: {e}"));

    let name_bytes = entry_name.as_bytes();
    let mut out = Vec::new();

    // Local File Header
    out.extend_from_slice(b"PK\x03\x04");
    out.extend_from_slice(&20_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&8_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&crc.to_le_bytes());
    out.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
    out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(name_bytes);
    out.extend_from_slice(&compressed);

    let cd_offset = out.len() as u32;

    // Central Directory Header
    out.extend_from_slice(b"PK\x01\x02");
    out.extend_from_slice(&20_u16.to_le_bytes());
    out.extend_from_slice(&20_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&8_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&crc.to_le_bytes());
    out.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
    out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u32.to_le_bytes());
    out.extend_from_slice(&0_u32.to_le_bytes());
    out.extend_from_slice(name_bytes);

    let cd_size = (out.len() as u32) - cd_offset;

    // End of Central Directory Record
    out.extend_from_slice(b"PK\x05\x06");
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0_u16.to_le_bytes());

    out
}

async fn wait_for_status(
    rx: &mut tokio::sync::broadcast::Receiver<EngineEvent>,
    id: &str,
    expected: DownloadStatus,
) -> Vec<EngineEvent> {
    let mut seen = Vec::new();
    let deadline = tokio::time::sleep(Duration::from_secs(15));
    tokio::pin!(deadline);
    loop {
        tokio::select! {
            _ = &mut deadline => panic!("timed out waiting for {id} -> {expected:?}; seen={}", seen.len()),
            ev = rx.recv() => {
                match ev {
                    Ok(e) => {
                        let done = match &e {
                            EngineEvent::Completed { download } => download.id == id && expected == DownloadStatus::Completed,
                            EngineEvent::StatusChanged { id: ev_id, status, .. } => ev_id == id && *status == expected,
                            _ => false,
                        };
                        seen.push(e);
                        if done {
                            return seen;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => panic!("event channel closed"),
                }
            }
        }
    }
}

/// Writes a deterministic stub `yt-dlp` script runnable offline without touching the network.
/// Emits progress lines on `stderr` (matching real `yt-dlp` behavior with `--print`).
fn write_stub_yt_dlp(dir: &Path, args_log: &Path, slow_flag: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let script_path = dir.join("yt-dlp.cmd");
        let content = format!(
            r#"@echo off
setlocal enabledelayedexpansion
set "ARGS_LOG={args_log}"
set "SLOW_FLAG={slow_flag}"
echo %*>>"%ARGS_LOG%"

if "%~1"=="--version" (
  echo 2026.11.27-stub
  exit /b 0
)

if "%~1"=="--dump-single-json" (
  echo {{"title":"Demo Rust Talk","uploader":"PhierChannel","duration":245.4,"playlist_count":3,"formats":[{{"height":1080,"vcodec":"avc1","acodec":"none","filesize":12000000}},{{"height":720,"vcodec":"avc1","acodec":"none","filesize":6000000}},{{"height":480,"vcodec":"avc1","acodec":"none","filesize":3000000}},{{"vcodec":"none","acodec":"mp4a","filesize":1500000}}]}}
  exit /b 0
)

set "DEST_DIR="
set "OUT_TPL="
set "AUDIO_EXT="
:parse
if "%~1"=="" goto done_parse
set "ARG=%~1"
if "!ARG:~0,8!"=="--paths=" (
  set "DEST_DIR=!ARG:~8!"
  shift
  goto parse
)
if "!ARG:~0,9!"=="--output=" (
  set "OUT_TPL=!ARG:~9!"
  shift
  goto parse
)
if "%~1"=="--audio-format" (
  set "AUDIO_EXT=%~2"
  shift
  shift
  goto parse
)
shift
goto parse
:done_parse

set "EXT=mp4"
if not "%AUDIO_EXT%"=="" set "EXT=%AUDIO_EXT%"
set "STEM=!OUT_TPL:.%(ext)s=!"
set "FINAL_PATH=!DEST_DIR!\!STEM!.!EXT!"
set "PART_PATH=!FINAL_PATH!.part"

echo partial-bytes>"!PART_PATH!"
>&2 echo PHIERDL_PROG^|512^|1024^|1024^|256^|2^|!FINAL_PATH!

if exist "%SLOW_FLAG%" (
  ping -n 8 127.0.0.1 >nul
)

echo final-media-payload>"!FINAL_PATH!"
if exist "!PART_PATH!" del /q "!PART_PATH!"
>&2 echo PHIERDL_PROG^|1024^|1024^|1024^|512^|0^|!FINAL_PATH!
echo PHIERDL_FILE^|!FINAL_PATH!
exit /b 0
"#,
            args_log = args_log.display(),
            slow_flag = slow_flag.display(),
        );
        std::fs::write(&script_path, content).unwrap_or_else(|e| panic!("write stub: {e}"));
        script_path
    }

    #[cfg(not(target_os = "windows"))]
    {
        use std::os::unix::fs::PermissionsExt;
        let script_path = dir.join("yt-dlp");
        let content = format!(
            r#"#!/bin/sh
echo "$@" >> "{args_log}"
if [ "$1" = "--version" ]; then
  echo "2026.11.27-stub"
  exit 0
fi
if [ "$1" = "--dump-single-json" ]; then
  echo '{{"title":"Demo Rust Talk","uploader":"PhierChannel","duration":245.4,"playlist_count":3,"formats":[{{"height":1080,"vcodec":"avc1","acodec":"none","filesize":12000000}},{{"height":720,"vcodec":"avc1","acodec":"none","filesize":6000000}},{{"height":480,"vcodec":"avc1","acodec":"none","filesize":3000000}},{{"vcodec":"none","acodec":"mp4a","filesize":1500000}}]}}'
  exit 0
fi
DEST_DIR=""
OUT_TPL=""
EXT="mp4"
while [ $# -gt 0 ]; do
  case "$1" in
    --paths=*) DEST_DIR="${{1#--paths=}}"; shift ;;
    --output=*) OUT_TPL="${{1#--output=}}"; shift ;;
    --audio-format) EXT="$2"; shift 2 ;;
    *) shift ;;
  esac
done
STEM="${{OUT_TPL%.%(ext)s}}"
FINAL_PATH="$DEST_DIR/$STEM.$EXT"
PART_PATH="$FINAL_PATH.part"
printf "partial-bytes" > "$PART_PATH"
echo "PHIERDL_PROG|512|1024|1024|256|2|$FINAL_PATH" >&2
if [ -f "{slow_flag}" ]; then
  sleep 6
fi
printf "final-media-payload" > "$FINAL_PATH"
rm -f "$PART_PATH"
echo "PHIERDL_PROG|1024|1024|1024|512|0|$FINAL_PATH" >&2
echo "PHIERDL_FILE|$FINAL_PATH"
exit 0
"#,
            args_log = args_log.display(),
            slow_flag = slow_flag.display(),
        );
        std::fs::write(&script_path, content).unwrap_or_else(|e| panic!("write stub: {e}"));
        let mut perms = std::fs::metadata(&script_path)
            .unwrap_or_else(|e| panic!("meta: {e}"))
            .permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&script_path, perms).unwrap_or_else(|e| panic!("chmod: {e}"));
        script_path
    }
}

#[test]
fn media_url_detection_arg_generation_escaping_and_progress_parsing() {
    assert!(is_media_site_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
    assert!(is_media_site_url("https://youtu.be/dQw4w9WgXcQ"));
    assert!(is_media_site_url("https://music.youtube.com/watch?v=abc&list=PL123"));
    assert!(is_media_site_url("https://vimeo.com/123456"));
    assert!(is_media_site_url("https://www.facebook.com/reel/1156615013468242"));
    assert!(is_media_site_url("https://www.facebook.com/watch/?v=998877"));
    assert!(is_media_site_url("https://www.facebook.com/share/r/1AbCdEf/"));
    assert!(is_media_site_url("https://fb.watch/abc123/"));
    assert!(is_media_site_url("https://fb.gg/v/abc123/"));
    assert!(is_media_site_url("https://www.threads.net/@user/post/123"));
    assert!(is_media_site_url("https://kick.com/streamer/videos/123"));
    assert!(is_media_site_url("https://pin.it/abc123"));
    assert!(is_media_site_url("https://b23.tv/abc123"));
    assert!(is_media_site_url("https://www.loom.com/share/abc123"));
    assert!(is_media_site_url("https://odysee.com/@channel/video"));
    assert!(is_media_site_url("https://cdn-anime.example.net/ep4/master.m3u8?token=xyz"));
    assert!(is_media_site_url("https://video.example.org/live/manifest.mpd"));
    assert!(!is_media_site_url("https://www.miruro.tv/watch/abc/dogul-wang?ep=4"));
    assert!(!is_media_site_url("https://www.mediafire.com/file/abc/archive.zip"));
    assert!(!is_media_site_url("https://youtube.com/static/sdk.zip"));
    assert!(is_media_site_url("https://youtube.com/.zip"));
    assert!(!is_media_site_url("blob:https://www.youtube.com/123"));

    assert!(is_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
    assert!(is_youtube_url("https://music.youtube.com/watch?v=abc&list=PL123"));
    assert!(is_youtube_url("https://youtu.be/dQw4w9WgXcQ"));
    assert!(!is_youtube_url("https://vimeo.com/123456"));
    assert!(!is_youtube_url("https://notyoutube.com/watch?v=123"));

    // Template literal escaping protects `%` and `%(extractor)s` from yt-dlp expansion.
    assert_eq!(
        escape_yt_dlp_template_literal("100% %(extractor)s Talk"),
        "100%% %%(extractor)s Talk"
    );

    let mut headers = BTreeMap::new();
    headers.insert("Cookie".to_string(), "SID=abc".to_string());
    headers.insert("Authorization".to_string(), "Bearer secret".to_string());
    headers.insert("Referer".to_string(), "https://www.miruro.tv/".to_string());
    headers.insert("Origin".to_string(), "https://www.miruro.tv".to_string());
    headers.insert("User-Agent".to_string(), "Mozilla/5.0 Chrome/131".to_string());
    headers.insert("X-Bad\r\nKey".to_string(), "evil".to_string());

    // Arbitrary HLS/DASH manifest CDN preserves safe Referer + Origin headers so strict CDNs
    // do not return 403, while stripping credentials and malformed headers.
    let hls_probe_args = build_probe_args(
        "https://cdn-anime.example.net/ep4/master.m3u8?token=xyz",
        &headers,
        Some(Path::new("C:/tmp/cookies.txt")),
        Some(("node", Path::new("C:/Tools/node.exe"))),
    );
    assert!(hls_probe_args.contains(&"--dump-single-json".to_string()));
    assert!(hls_probe_args.contains(&"--no-playlist".to_string()));
    assert!(hls_probe_args.contains(&"--js-runtimes=node:C:/Tools/node.exe".to_string()));
    assert!(hls_probe_args.contains(&"--cookies=C:/tmp/cookies.txt".to_string()));
    assert!(hls_probe_args.contains(&"--add-header=Referer:https://www.miruro.tv/".to_string()));
    assert!(hls_probe_args.contains(&"--add-header=Origin:https://www.miruro.tv".to_string()));
    assert!(
        !hls_probe_args
            .iter()
            .any(|a| a.contains("SID=abc") || a.contains("Bearer secret") || a.contains("evil")),
        "Cookie, Authorization, and malformed headers must never pass via global --add-header"
    );

    let hls_download_args = build_download_args(&MediaDownloadArgsSpec {
        url: "https://cdn-anime.example.net/ep4/master.m3u8?token=xyz",
        preset: MediaFormatPreset::BestMp4,
        media_playlist: false,
        dest_dir: Path::new("C:/Downloads/PhierDL/Video"),
        output_template: "Episode 4.%(ext)s",
        force_overwrite: false,
        resume: false,
        ffmpeg_path: None,
        rate_limit_bps: None,
        headers: &headers,
        cookies_file: None,
        js_runtime: None,
    });
    assert!(hls_download_args.contains(&"--add-header=Referer:https://www.miruro.tv/".to_string()));
    assert!(hls_download_args.contains(&"--add-header=Origin:https://www.miruro.tv".to_string()));

    // Known media sites (YouTube, Facebook, Instagram, TikTok, Vimeo) omit browser UA/Referer overrides
    // so yt-dlp's extractors use their native API/client headers.
    for media_url in [
        "https://music.youtube.com/watch?v=abc&list=PL1",
        "https://www.facebook.com/reel/1156615013468242",
        "https://www.instagram.com/reel/abc123/",
        "https://www.tiktok.com/@user/video/123456",
        "https://vimeo.com/123456",
    ] {
        let probe_args = build_probe_args(
            media_url,
            &headers,
            None,
            Some(("node", Path::new("C:/Tools/node.exe"))),
        );
        assert!(probe_args.contains(&"--js-runtimes=node:C:/Tools/node.exe".to_string()));
        assert!(
            !probe_args.iter().any(|a| a.starts_with("--add-header=")),
            "Known media site {media_url} must not override extractor headers via --add-header"
        );
    }

    // Single video (--no-playlist, --no-simulate, --no-quiet, --continue on resume) + portrait-safe -f/-S + rate limit + ffmpeg + js_runtime.
    let video_args = build_download_args(&MediaDownloadArgsSpec {
        url: "https://www.facebook.com/reel/1156615013468242",
        preset: MediaFormatPreset::Video1080p,
        media_playlist: false,
        dest_dir: Path::new("C:/Downloads/Video"),
        output_template: "100%% demo.%(ext)s",
        force_overwrite: false,
        resume: true,
        ffmpeg_path: Some(Path::new("C:/Tools/ffmpeg.exe")),
        rate_limit_bps: Some(262_144),
        headers: &headers,
        cookies_file: Some(Path::new("C:/tmp/cookies.txt")),
        js_runtime: Some(("node", Path::new("C:/Tools/node.exe"))),
    });
    assert!(video_args.contains(&"--no-simulate".to_string()));
    assert!(video_args.contains(&"--no-quiet".to_string()));
    assert!(video_args.contains(&"--no-playlist".to_string()));
    assert!(video_args.contains(&"--continue".to_string()));
    assert!(video_args.contains(&"-f".to_string()));
    assert!(video_args.contains(&"bv*+ba/b".to_string()));
    assert!(video_args.contains(&"-S".to_string()));
    assert!(video_args.contains(&"res:1080,ext:mp4:m4a".to_string()));
    assert!(video_args.contains(&"--merge-output-format".to_string()));
    assert!(video_args.contains(&"--limit-rate".to_string()));
    assert!(video_args.contains(&"262144".to_string()));
    assert!(video_args.contains(&"--js-runtimes=node:C:/Tools/node.exe".to_string()));
    assert!(video_args.contains(&"--ffmpeg-location=C:/Tools/ffmpeg.exe".to_string()));
    assert!(video_args.contains(&"--paths=C:/Downloads/Video".to_string()));
    assert!(video_args.contains(&"--output=100%% demo.%(ext)s".to_string()));
    assert!(video_args.contains(&"--cookies=C:/tmp/cookies.txt".to_string()));
    assert!(
        !video_args.iter().any(|a| a.starts_with("--add-header=")),
        "Known media site downloads must not override extractor headers via --add-header"
    );

    // BestMp4 uses ext:mp4:m4a sort without resolution cap; AudioMp3 omits -S.
    let best_args = build_download_args(&MediaDownloadArgsSpec {
        url: "https://www.youtube.com/watch?v=abc",
        preset: MediaFormatPreset::BestMp4,
        media_playlist: false,
        dest_dir: Path::new("C:/Downloads/Video"),
        output_template: "best.%(ext)s",
        force_overwrite: false,
        resume: false,
        ffmpeg_path: None,
        rate_limit_bps: None,
        headers: &BTreeMap::new(),
        cookies_file: None,
        js_runtime: None,
    });
    assert!(best_args.contains(&"bv*+ba/b".to_string()));
    assert!(best_args.contains(&"-S".to_string()));
    assert!(best_args.contains(&"ext:mp4:m4a".to_string()));

    // Audio preset + playlist opt-in (--yes-playlist) + fresh start (--no-continue).
    let audio_args = build_download_args(&MediaDownloadArgsSpec {
        url: "https://www.youtube.com/watch?v=abc&list=PL1",
        preset: MediaFormatPreset::AudioMp3,
        media_playlist: true,
        dest_dir: Path::new("C:/Downloads/Audio"),
        output_template: "%(playlist_index)03d - %(title)s.%(ext)s",
        force_overwrite: true,
        resume: false,
        ffmpeg_path: None,
        rate_limit_bps: None,
        headers: &BTreeMap::new(),
        cookies_file: None,
        js_runtime: None,
    });
    assert!(audio_args.contains(&"--yes-playlist".to_string()));
    assert!(audio_args.contains(&"--no-continue".to_string()));
    assert!(!audio_args.contains(&"-S".to_string()));
    assert!(audio_args.contains(&"-x".to_string()));
    assert!(audio_args.contains(&"--audio-format".to_string()));
    assert!(audio_args.contains(&"mp3".to_string()));
    assert!(audio_args.contains(&"--force-overwrites".to_string()));

    let prog = parse_progress_line("PHIERDL_PROG|1048576|NA|2097152|524288.4|2.0|C:/dl/demo.mp4")
        .unwrap_or_else(|| panic!("expected progress"));
    assert_eq!(prog.downloaded_bytes, 1_048_576);
    assert_eq!(prog.total_bytes, Some(2_097_152));
    assert!(prog.total_bytes_is_estimate);
    assert_eq!(prog.fragment_index, None);
    assert_eq!(prog.fragment_count, None);
    assert_eq!(prog.speed_bps, 524_288);
    assert_eq!(prog.eta_seconds, Some(2));
    assert_eq!(prog.filename.as_deref(), Some("C:/dl/demo.mp4"));

    // 8-field HLS progress line distinguishes estimated total from exact total and captures fragment progress.
    let hls_prog = parse_progress_line(
        "PHIERDL_PROG|17196646|NA|174273331|1887436|77|40|100|C:/dl/ep4.mp4",
    )
    .unwrap_or_else(|| panic!("expected 8-field HLS progress"));
    assert_eq!(hls_prog.downloaded_bytes, 17_196_646);
    assert_eq!(hls_prog.total_bytes, Some(174_273_331));
    assert!(hls_prog.total_bytes_is_estimate);
    assert_eq!(hls_prog.fragment_index, Some(40));
    assert_eq!(hls_prog.fragment_count, Some(100));
    assert_eq!(hls_prog.filename.as_deref(), Some("C:/dl/ep4.mp4"));

    let exact_prog = parse_progress_line(
        "PHIERDL_PROG|5000|10000|12000|1000|5|NA|NA|C:/dl/exact.mp4",
    )
    .unwrap_or_else(|| panic!("expected exact progress"));
    assert_eq!(exact_prog.total_bytes, Some(10_000));
    assert!(!exact_prog.total_bytes_is_estimate);

    assert_eq!(
        parse_filepath_line("PHIERDL_FILE|C:/dl/demo.mp4").as_deref(),
        Some("C:/dl/demo.mp4")
    );

    let probe = parse_probe_json(
        "https://www.youtube.com/watch?v=xyz&list=PL99",
        r#"{"title":"720p Clip","duration":90,"formats":[{"height":720,"vcodec":"avc1","acodec":"none","filesize":5000000},{"vcodec":"none","acodec":"mp4a","filesize":1000000}]}"#,
    )
    .unwrap_or_else(|e| panic!("probe parse: {e}"));
    assert_eq!(probe.title, "720p Clip");
    assert!(probe.is_playlist);
    assert!(probe.formats.iter().any(|f| f.preset == MediaFormatPreset::BestMp4));
    assert!(probe.formats.iter().any(|f| f.preset == MediaFormatPreset::Video720p));
    assert!(!probe.formats.iter().any(|f| f.preset == MediaFormatPreset::Video1080p));
    assert!(probe.formats.iter().any(|f| f.preset == MediaFormatPreset::AudioMp3));

    // Portrait Facebook Reel (1080x1920): effective resolution is min(1080, 1920) = 1080p,
    // so 1080p preset is offered and receives the stream's estimated filesize.
    let reel_probe = parse_probe_json(
        "https://www.facebook.com/reel/1156615013468242",
        r#"{"title":"Vertical Reel","duration":32,"formats":[{"width":1080,"height":1920,"vcodec":"avc1","acodec":"none","filesize":8000000},{"width":720,"height":1280,"vcodec":"avc1","acodec":"none","filesize":4000000},{"vcodec":"none","acodec":"mp4a","filesize":500000}]}"#,
    )
    .unwrap_or_else(|e| panic!("reel probe parse: {e}"));
    let reel_1080 = reel_probe
        .formats
        .iter()
        .find(|f| f.preset == MediaFormatPreset::Video1080p)
        .unwrap_or_else(|| panic!("expected 1080p preset for 1080x1920 portrait reel"));
    assert_eq!(reel_1080.filesize_approx, Some(8_500_000));

    // Portrait 720x1280 reel must NOT falsely offer 1080p just because height is 1280.
    let reel_720_probe = parse_probe_json(
        "https://www.facebook.com/reel/720reel",
        r#"{"title":"720p Reel","duration":15,"formats":[{"width":720,"height":1280,"vcodec":"avc1","acodec":"mp4a","filesize":3000000}]}"#,
    )
    .unwrap_or_else(|e| panic!("720 reel probe parse: {e}"));
    assert!(
        !reel_720_probe
            .formats
            .iter()
            .any(|f| f.preset == MediaFormatPreset::Video1080p),
        "720x1280 portrait reel has effective resolution 720p and should not offer 1080p"
    );
    assert!(
        reel_720_probe
            .formats
            .iter()
            .any(|f| f.preset == MediaFormatPreset::Video720p)
    );

    // Facebook Watch stream with missing height metadata (`hd`/`sd` only) still offers presets cleanly.
    let no_height_probe = parse_probe_json(
        "https://www.facebook.com/watch/?v=998877",
        r#"{"title":"Watch Clip","formats":[{"vcodec":"avc1","acodec":"mp4a","filesize":12000000}]}"#,
    )
    .unwrap_or_else(|e| panic!("no-height probe parse: {e}"));
    assert!(
        no_height_probe
            .formats
            .iter()
            .any(|f| f.preset == MediaFormatPreset::BestMp4)
    );
    assert!(
        no_height_probe
            .formats
            .iter()
            .any(|f| f.preset == MediaFormatPreset::Video1080p)
    );
}

#[tokio::test]
async fn media_tools_priority_managed_over_system_install_zip_extract_update_and_errors() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let managed_bin = dir.path().join("managed-bin");
    let fake_system_bin = dir.path().join("system-bin");
    std::fs::create_dir_all(&fake_system_bin).unwrap_or_else(|e| panic!("mkdir sys: {e}"));

    // Seed a system ffmpeg binary to verify System PATH fallback and Managed > System priority.
    let ffmpeg_exe_name = MediaToolKind::Ffmpeg.executable_name();
    let system_ffmpeg = fake_system_bin.join(ffmpeg_exe_name);
    std::fs::write(&system_ffmpeg, b"system-ffmpeg-placeholder")
        .unwrap_or_else(|e| panic!("write sys ffmpeg: {e}"));

    let yt_hits = Arc::new(AtomicUsize::new(0));
    let yt_hits_clone = Arc::clone(&yt_hits);
    let ffmpeg_payload = b"managed-ffmpeg-binary-v1".to_vec();
    let ffmpeg_zip = Arc::new(build_deflate_zip(
        &format!("ffmpeg-9.0-essentials/bin/{ffmpeg_exe_name}"),
        &ffmpeg_payload,
    ));
    let ffmpeg_zip_clone = Arc::clone(&ffmpeg_zip);

    let mirror = Router::new()
        .route(
            "/yt-dlp",
            get(move || {
                let n = yt_hits_clone.fetch_add(1, Ordering::SeqCst);
                async move {
                    let body = if n == 0 {
                        b"yt-dlp-binary-v1".to_vec()
                    } else {
                        b"yt-dlp-binary-v2".to_vec()
                    };
                    Response::new(Body::from(body))
                }
            }),
        )
        .route(
            "/ffmpeg.zip",
            get(move || {
                let data = Arc::clone(&ffmpeg_zip_clone);
                async move { Response::new(Body::from((*data).clone())) }
            }),
        )
        .route("/broken", get(|| async { StatusCode::NOT_FOUND.into_response() }));

    let (base_url, server) = spawn_router(mirror).await;

    let tools_cfg = ToolConfig {
        managed_bin_dir: Some(managed_bin.clone()),
        yt_dlp_override_path: None,
        ffmpeg_override_path: None,
        deno_override_path: None,
        search_system_path: Some(true),
        system_path_dirs: Some(vec![fake_system_bin.clone()]),
        yt_dlp_download_url: Some(format!("{base_url}/yt-dlp")),
        ffmpeg_download_url: Some(format!("{base_url}/ffmpeg.zip")),
        deno_download_url: None,
    };

    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: dir.path().join("tools.db"),
            default_download_dir: dir.path().join("downloads"),
        },
        tools_cfg,
    )
    .await
    .unwrap_or_else(|e| panic!("open: {e}"));

    // 1. Initially yt-dlp is Missing, while ffmpeg is auto-detected from System PATH.
    let initial = engine.get_media_tools_status().await;
    assert_eq!(initial.yt_dlp.source, ToolSource::Missing);
    assert!(!initial.yt_dlp.installed);
    assert_eq!(initial.ffmpeg.source, ToolSource::System);
    assert!(initial.ffmpeg.installed);
    assert_eq!(
        initial.ffmpeg.path.as_deref(),
        Some(system_ffmpeg.to_string_lossy().as_ref())
    );

    // 2. Install yt-dlp -> lands in managed bin and updates atomically on second call.
    let after_yt_v1 = engine
        .install_media_tool(MediaToolKind::YtDlp)
        .await
        .unwrap_or_else(|e| panic!("install yt-dlp v1: {e}"));
    assert_eq!(after_yt_v1.yt_dlp.source, ToolSource::Managed);
    assert!(after_yt_v1.yt_dlp.installed);
    let yt_path = managed_bin.join(MediaToolKind::YtDlp.executable_name());
    assert_eq!(
        std::fs::read(&yt_path).unwrap_or_else(|e| panic!("read v1: {e}")),
        b"yt-dlp-binary-v1"
    );

    let after_yt_v2 = engine
        .install_media_tool(MediaToolKind::YtDlp)
        .await
        .unwrap_or_else(|e| panic!("update yt-dlp v2: {e}"));
    assert_eq!(after_yt_v2.yt_dlp.source, ToolSource::Managed);
    assert_eq!(
        std::fs::read(&yt_path).unwrap_or_else(|e| panic!("read v2: {e}")),
        b"yt-dlp-binary-v2"
    );

    // 3. Install managed ffmpeg from .zip -> extracts binary safely and takes priority over System PATH.
    let after_ff = engine
        .install_media_tool(MediaToolKind::Ffmpeg)
        .await
        .unwrap_or_else(|e| panic!("install ffmpeg zip: {e}"));
    assert_eq!(after_ff.ffmpeg.source, ToolSource::Managed);
    assert!(after_ff.ffmpeg.installed);
    let ff_path = managed_bin.join(ffmpeg_exe_name);
    assert_eq!(
        after_ff.ffmpeg.path.as_deref(),
        Some(ff_path.to_string_lossy().as_ref())
    );
    assert_eq!(
        std::fs::read(&ff_path).unwrap_or_else(|e| panic!("read ffmpeg: {e}")),
        ffmpeg_payload
    );

    // 4. Error handling on 404 mirror leaves no .tmp artifacts behind.
    let broken_bin = dir.path().join("broken-bin");
    let broken_engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: dir.path().join("broken.db"),
            default_download_dir: dir.path().join("downloads2"),
        },
        ToolConfig {
            managed_bin_dir: Some(broken_bin.clone()),
            search_system_path: Some(false),
            yt_dlp_download_url: Some(format!("{base_url}/broken")),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open broken: {e}"));

    let Err(err) = broken_engine
        .install_media_tool(MediaToolKind::YtDlp)
        .await
    else {
        panic!("expected 404 install failure");
    };
    assert!(err.to_string().contains("404"));
    let leftovers: Vec<_> = std::fs::read_dir(&broken_bin)
        .unwrap_or_else(|e| panic!("read_dir: {e}"))
        .collect();
    assert!(leftovers.is_empty(), "failed install must clean up temp files");

    broken_engine.shutdown().await;
    engine.shutdown().await;
    server.abort();
}

#[tokio::test]
async fn unified_media_engine_probe_stderr_progress_pause_resume_cancel_and_categories() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let stub_dir = dir.path().join("stubs");
    std::fs::create_dir_all(&stub_dir).unwrap_or_else(|e| panic!("mkdir stubs: {e}"));

    let args_log = dir.path().join("args.log");
    let slow_flag = dir.path().join("slow.flag");
    let stub_yt_dlp = write_stub_yt_dlp(&stub_dir, &args_log, &slow_flag);

    let dl_dir = dir.path().join("downloads");
    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: dir.path().join("media.db"),
            default_download_dir: dl_dir.clone(),
        },
        ToolConfig {
            managed_bin_dir: Some(stub_dir.clone()),
            yt_dlp_override_path: Some(stub_yt_dlp),
            ffmpeg_override_path: None,
            search_system_path: Some(false),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open media engine: {e}"));

    // 1. Version detection & probing through stub yt-dlp.
    let tools = engine.get_media_tools_status().await;
    assert!(tools.yt_dlp.installed);
    assert_eq!(tools.yt_dlp.source, ToolSource::Managed);
    assert_eq!(tools.yt_dlp.version.as_deref(), Some("2026.11.27-stub"));

    let probe = engine
        .probe_media_url(
            "https://www.youtube.com/watch?v=demo123&list=PLxyz",
            &BTreeMap::new(),
        )
        .await
        .unwrap_or_else(|e| panic!("probe: {e}"));
    assert_eq!(probe.title, "Demo Rust Talk");
    assert_eq!(probe.uploader.as_deref(), Some("PhierChannel"));
    assert_eq!(probe.duration_seconds, Some(245));
    assert!(probe.is_playlist);
    assert_eq!(probe.formats[0].preset, MediaFormatPreset::BestMp4);

    // 2. Audio-only download routes to Audio category, parses stderr progress, verifies checksum.
    let mut rx = engine.subscribe();
    let audio_rec = engine
        .add_download(AddDownloadRequest {
            url: "https://www.youtube.com/watch?v=demo123&list=PLxyz".to_string(),
            filename: Some("Demo Rust Talk".to_string()),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::AudioMp3),
            media_format_label: Some("Audio Only (MP3)".to_string()),
            media_playlist: false,
            speed_limit_bps: Some(131_072),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add audio: {e}"));
    assert_eq!(audio_rec.kind, DownloadKind::Media);
    assert_eq!(audio_rec.category_id.as_deref(), Some("audio"));

    let events = wait_for_status(&mut rx, &audio_rec.id, DownloadStatus::Completed).await;
    assert!(
        events
            .iter()
            .any(|e| matches!(e, EngineEvent::Progress { id, downloaded_bytes, .. } if id == &audio_rec.id && *downloaded_bytes > 0)),
        "media download must stream live EngineEvent::Progress from stderr"
    );

    let done_audio = engine
        .get_download(&audio_rec.id)
        .await
        .unwrap_or_else(|e| panic!("get audio: {e}"));
    assert_eq!(done_audio.status, DownloadStatus::Completed);
    let final_audio_path = done_audio
        .final_path
        .as_deref()
        .unwrap_or_else(|| panic!("missing final_path"));
    assert!(final_audio_path.ends_with(".mp3"));
    assert!(Path::new(final_audio_path).is_file());

    let bytes = std::fs::read(final_audio_path).unwrap_or_else(|e| panic!("read final: {e}"));
    let expected_sha = format!("{:x}", Sha256::digest(&bytes));
    let verified = engine
        .verify_checksum(&audio_rec.id, Some(ChecksumAlgorithm::Sha256), Some(expected_sha))
        .await
        .unwrap_or_else(|e| panic!("verify checksum: {e}"));
    assert_eq!(verified.checksum_status, ChecksumStatus::Verified);

    let logged = std::fs::read_to_string(&args_log).unwrap_or_else(|e| panic!("read args: {e}"));
    assert!(logged.contains("--no-simulate"));
    assert!(logged.contains("--no-quiet"));
    assert!(logged.contains("--no-playlist"));
    assert!(logged.contains("--limit-rate 131072"));
    assert!(logged.contains("--audio-format mp3"));

    // 3. Video download: Pause preserves .part, Resume runs with --continue and completes.
    std::fs::write(&slow_flag, b"1").unwrap_or_else(|e| panic!("write slow flag: {e}"));
    let video_rec = engine
        .add_download(AddDownloadRequest {
            url: "https://www.youtube.com/watch?v=slowvideo".to_string(),
            filename: Some("Slow Video".to_string()),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::Video720p),
            media_format_label: Some("720p (MP4)".to_string()),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add slow video: {e}"));
    assert_eq!(video_rec.category_id.as_deref(), Some("video"));

    let deadline = tokio::time::sleep(Duration::from_secs(10));
    tokio::pin!(deadline);
    loop {
        tokio::select! {
            _ = &mut deadline => panic!("timed out waiting for slow video progress"),
            ev = rx.recv() => {
                if let Ok(EngineEvent::Progress { id, .. }) = ev && id == video_rec.id {
                    break;
                }
            }
        }
    }

    let paused = engine
        .pause_download(&video_rec.id)
        .await
        .unwrap_or_else(|e| panic!("pause: {e}"));
    assert_eq!(paused.status, DownloadStatus::Paused);
    let part_path = paused
        .temp_path
        .as_deref()
        .unwrap_or_else(|| panic!("expected temp_path on paused media"));
    assert!(
        Path::new(part_path).is_file(),
        "pausing media download must preserve .part file"
    );

    let _ = std::fs::remove_file(&slow_flag);
    engine
        .resume_download(&video_rec.id)
        .await
        .unwrap_or_else(|e| panic!("resume: {e}"));
    wait_for_status(&mut rx, &video_rec.id, DownloadStatus::Completed).await;
    let done_video = engine
        .get_download(&video_rec.id)
        .await
        .unwrap_or_else(|e| panic!("get video: {e}"));
    assert!(
        done_video
            .final_path
            .as_deref()
            .is_some_and(|p| p.ends_with(".mp4") && Path::new(p).is_file())
    );
    let logged_after_resume =
        std::fs::read_to_string(&args_log).unwrap_or_else(|e| panic!("read args 2: {e}"));
    assert!(logged_after_resume.contains("--continue"));

    // 4. Cancel cleans up partial files strictly for target stem without touching sibling prefix files.
    let video_dir = dl_dir.join("Video");
    std::fs::create_dir_all(&video_dir).unwrap_or_else(|e| panic!("mkdir video: {e}"));
    let sibling_part = video_dir.join("Cancel Video (1).mp4.part");
    std::fs::write(&sibling_part, b"keep-me").unwrap_or_else(|e| panic!("write sibling: {e}"));

    std::fs::write(&slow_flag, b"1").unwrap_or_else(|e| panic!("write slow flag 2: {e}"));
    let cancel_rec = engine
        .add_download(AddDownloadRequest {
            url: "https://www.youtube.com/watch?v=cancelvideo".to_string(),
            filename: Some("Cancel Video".to_string()),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::BestMp4),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add cancel video: {e}"));

    let deadline2 = tokio::time::sleep(Duration::from_secs(10));
    tokio::pin!(deadline2);
    loop {
        tokio::select! {
            _ = &mut deadline2 => panic!("timed out waiting for cancel video progress"),
            ev = rx.recv() => {
                if let Ok(EngineEvent::Progress { id, .. }) = ev && id == cancel_rec.id {
                    break;
                }
            }
        }
    }

    let cancelled = engine
        .cancel_download(&cancel_rec.id, true)
        .await
        .unwrap_or_else(|e| panic!("cancel: {e}"));
    assert_eq!(cancelled.status, DownloadStatus::Cancelled);
    let cancelled_part = video_dir.join("Cancel Video.mp4.part");
    assert!(
        !cancelled_part.exists(),
        "cancel with delete_part=true must delete partial media files"
    );
    assert!(
        sibling_part.is_file(),
        "cleanup must never delete sibling partial files sharing only a prefix"
    );

    engine.shutdown().await;
}

#[tokio::test]
async fn additive_migration_v2_preserves_existing_v1_downloads() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let db_path = dir.path().join("legacy_v1.db");
    let dl_dir = dir.path().join("downloads");

    {
        let conn =
            rusqlite::Connection::open(&db_path).unwrap_or_else(|e| panic!("open sqlite: {e}"));
        conn.execute_batch(
            "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);",
        )
        .unwrap_or_else(|e| panic!("create schema_migrations: {e}"));
        conn.execute_batch(include_str!("../src/migrations/0001_initial.sql"))
            .unwrap_or_else(|e| panic!("apply v1: {e}"));
        conn.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (1, '2026-11-26T00:00:00Z')",
            [],
        )
        .unwrap_or_else(|e| panic!("insert v1 migration: {e}"));
        conn.execute(
            "INSERT INTO downloads (id, url, filename, destination_dir, status, queue_id, created_at, updated_at) \
             VALUES ('legacy-1', 'https://example.com/old.zip', 'old.zip', 'C:/Downloads', 'completed', 'default', '2026-11-26T00:00:00Z', '2026-11-26T00:00:00Z')",
            [],
        )
        .unwrap_or_else(|e| panic!("insert legacy row: {e}"));
    }

    let engine = DownloadEngine::open(EngineConfig {
        db_path,
        default_download_dir: dl_dir,
    })
    .await
    .unwrap_or_else(|e| panic!("open upgraded db: {e}"));

    let legacy = engine
        .get_download("legacy-1")
        .await
        .unwrap_or_else(|e| panic!("get legacy: {e}"));
    assert_eq!(legacy.filename, "old.zip");
    assert_eq!(legacy.kind, DownloadKind::Http);
    assert_eq!(legacy.media_format, None);
    assert!(!legacy.media_playlist);

    engine.shutdown().await;
}

/// Writes a stub `yt-dlp` that simulates YouTube's real SABR behavior:
/// - Normal YouTube / YouTube Music videos FAIL with `Requested format is not available` if `--cookies=` is passed.
/// - Age-gated videos (`age123`) FAIL with `Sign in to confirm your age` if `--cookies=` is NOT passed,
///   and succeed once `--cookies=` is provided (copying the temp Netscape jar to `cookie_dump` for inspection).
fn write_sabr_stub_yt_dlp(dir: &Path, args_log: &Path, cookie_dump: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let script_path = dir.join("yt-dlp-sabr.cmd");
        let content = format!(
            r#"@echo off
setlocal enabledelayedexpansion
set "ARGS_LOG={args_log}"
set "COOKIE_DUMP={cookie_dump}"
echo %*>>"%ARGS_LOG%"

set "HAS_COOKIES=0"
set "IS_AGE_GATED=0"
set "IS_PROBE=0"
set "COOKIE_FILE="
set "DEST_DIR="
set "OUT_TPL="
set "AUDIO_EXT="

if "%~1"=="--dump-single-json" set "IS_PROBE=1"

:parse
if "%~1"=="" goto done_parse
set "ARG=%~1"
if "!ARG!"=="--cookies" (
  set "HAS_COOKIES=1"
  set "COOKIE_FILE=%~2"
  shift
  shift
  goto parse
)
if "!ARG:~0,10!"=="--cookies=" (
  set "HAS_COOKIES=1"
  set "COOKIE_FILE=!ARG:~10!"
  shift
  goto parse
)
if "!ARG!"=="--paths" (
  set "DEST_DIR=%~2"
  shift
  shift
  goto parse
)
if "!ARG:~0,8!"=="--paths=" (
  set "DEST_DIR=!ARG:~8!"
  shift
  goto parse
)
if "!ARG!"=="--output" (
  set "OUT_TPL=%~2"
  shift
  shift
  goto parse
)
if "!ARG:~0,9!"=="--output=" (
  set "OUT_TPL=!ARG:~9!"
  shift
  goto parse
)
if "!ARG!"=="--audio-format" (
  set "AUDIO_EXT=%~2"
  shift
  shift
  goto parse
)
if not "!ARG:age123=!"=="!ARG!" (
  set "IS_AGE_GATED=1"
)
shift
goto parse
:done_parse

if "!HAS_COOKIES!"=="1" if not "!COOKIE_FILE!"=="" if exist "!COOKIE_FILE!" (
  copy /y "!COOKIE_FILE!" "%COOKIE_DUMP%" >nul
)

if "!IS_AGE_GATED!"=="1" (
  if "!HAS_COOKIES!"=="0" (
    >&2 echo ERROR: [youtube] age123: Sign in to confirm your age. This video may be inappropriate for some users.
    exit /b 1
  )
) else (
  if "!HAS_COOKIES!"=="1" (
    >&2 echo ERROR: [youtube] JKmoj3RcnZY: Requested format is not available. Use --list-formats for a list of available formats
    exit /b 1
  )
)

if "!IS_PROBE!"=="1" (
  echo {{"title":"YouTube Track","uploader":"MusicChannel","duration":198.0,"formats":[{{"height":1080,"vcodec":"avc1","acodec":"none","filesize":9000000}},{{"vcodec":"none","acodec":"mp4a","filesize":2000000}}]}}
  exit /b 0
)

set "EXT=mp4"
if not "%AUDIO_EXT%"=="" set "EXT=%AUDIO_EXT%"
set "STEM=!OUT_TPL:.%(ext)s=!"
set "FINAL_PATH=!DEST_DIR!\!STEM!.!EXT!"
echo media-ok>"!FINAL_PATH!"
>&2 echo PHIERDL_PROG^|1024^|1024^|1024^|512^|0^|!FINAL_PATH!
echo PHIERDL_FILE^|!FINAL_PATH!
exit /b 0
"#,
            args_log = args_log.display(),
            cookie_dump = cookie_dump.display(),
        );
        std::fs::write(&script_path, content).unwrap_or_else(|e| panic!("write sabr stub: {e}"));
        script_path
    }

    #[cfg(not(target_os = "windows"))]
    {
        use std::os::unix::fs::PermissionsExt;
        let script_path = dir.join("yt-dlp-sabr");
        let content = format!(
            r#"#!/bin/sh
echo "$@" >> "{args_log}"
HAS_COOKIES=0
IS_AGE_GATED=0
IS_PROBE=0
COOKIE_FILE=""
DEST_DIR=""
OUT_TPL=""
EXT="mp4"
if [ "$1" = "--dump-single-json" ]; then
  IS_PROBE=1
fi
while [ $# -gt 0 ]; do
  case "$1" in
    --cookies=*) HAS_COOKIES=1; COOKIE_FILE="${{1#--cookies=}}"; shift ;;
    --paths=*) DEST_DIR="${{1#--paths=}}"; shift ;;
    --output=*) OUT_TPL="${{1#--output=}}"; shift ;;
    --audio-format) EXT="$2"; shift 2 ;;
    *age123*) IS_AGE_GATED=1; shift ;;
    *) shift ;;
  esac
done
if [ "$HAS_COOKIES" = "1" ] && [ -n "$COOKIE_FILE" ] && [ -f "$COOKIE_FILE" ]; then
  cp "$COOKIE_FILE" "{cookie_dump}"
fi
if [ "$IS_AGE_GATED" = "1" ]; then
  if [ "$HAS_COOKIES" = "0" ]; then
    echo "ERROR: [youtube] age123: Sign in to confirm your age. This video may be inappropriate for some users." >&2
    exit 1
  fi
else
  if [ "$HAS_COOKIES" = "1" ]; then
    echo "ERROR: [youtube] JKmoj3RcnZY: Requested format is not available. Use --list-formats for a list of available formats" >&2
    exit 1
  fi
fi
if [ "$IS_PROBE" = "1" ]; then
  echo '{{"title":"YouTube Track","uploader":"MusicChannel","duration":198.0,"formats":[{{"height":1080,"vcodec":"avc1","acodec":"none","filesize":9000000}},{{"vcodec":"none","acodec":"mp4a","filesize":2000000}}]}}'
  exit 0
fi
STEM="${{OUT_TPL%.%(ext)s}}"
FINAL_PATH="$DEST_DIR/$STEM.$EXT"
printf "media-ok" > "$FINAL_PATH"
echo "PHIERDL_PROG|1024|1024|1024|512|0|$FINAL_PATH" >&2
echo "PHIERDL_FILE|$FINAL_PATH"
exit 0
"#,
            args_log = args_log.display(),
            cookie_dump = cookie_dump.display(),
        );
        std::fs::write(&script_path, content).unwrap_or_else(|e| panic!("write sabr stub: {e}"));
        let mut perms = std::fs::metadata(&script_path)
            .unwrap_or_else(|e| panic!("meta: {e}"))
            .permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&script_path, perms).unwrap_or_else(|e| panic!("chmod: {e}"));
        script_path
    }
}

#[tokio::test]
async fn youtube_and_yt_music_cookie_free_primary_with_auth_cookie_fallback_and_js_runtime() {
    let dir = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let stub_dir = dir.path().join("stubs");
    let js_bin_dir = dir.path().join("js-bin");
    std::fs::create_dir_all(&stub_dir).unwrap_or_else(|e| panic!("mkdir stubs: {e}"));
    std::fs::create_dir_all(&js_bin_dir).unwrap_or_else(|e| panic!("mkdir js: {e}"));

    #[cfg(target_os = "windows")]
    let fake_node = js_bin_dir.join("node.exe");
    #[cfg(not(target_os = "windows"))]
    let fake_node = js_bin_dir.join("node");
    std::fs::write(&fake_node, b"fake-node").unwrap_or_else(|e| panic!("write fake node: {e}"));

    let args_log = dir.path().join("sabr_args.log");
    let cookie_dump = dir.path().join("cookie_dump.txt");
    let stub_yt_dlp = write_sabr_stub_yt_dlp(&stub_dir, &args_log, &cookie_dump);

    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: dir.path().join("sabr.db"),
            default_download_dir: dir.path().join("downloads"),
        },
        ToolConfig {
            managed_bin_dir: Some(stub_dir.clone()),
            yt_dlp_override_path: Some(stub_yt_dlp),
            ffmpeg_override_path: None,
            search_system_path: Some(true),
            system_path_dirs: Some(vec![js_bin_dir.clone()]),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open sabr engine: {e}"));

    let mut browser_headers = BTreeMap::new();
    browser_headers.insert(
        "Cookie".to_string(),
        "SAPISID=secret123; SID=abc456".to_string(),
    );
    browser_headers.insert(
        "User-Agent".to_string(),
        "Mozilla/5.0 Chrome/131".to_string(),
    );
    browser_headers.insert(
        "Referer".to_string(),
        "https://music.youtube.com/".to_string(),
    );

    // 1. Standard YouTube & YouTube Music probe with logged-in browser cookies must run cookie-free
    //    on Attempt 1 (avoiding web-client SABR) and pass auto-detected --js-runtimes=node:...
    let yt_probe = engine
        .probe_media_url(
            "https://www.youtube.com/watch?v=JKmoj3RcnZY",
            &browser_headers,
        )
        .await
        .unwrap_or_else(|e| panic!("youtube probe should succeed cookie-free: {e}"));
    assert_eq!(yt_probe.title, "YouTube Track");

    let ytm_probe = engine
        .probe_media_url(
            "https://music.youtube.com/watch?v=JKmoj3RcnZY",
            &browser_headers,
        )
        .await
        .unwrap_or_else(|e| panic!("yt music probe should succeed cookie-free: {e}"));
    assert_eq!(ytm_probe.title, "YouTube Track");
    assert!(
        !cookie_dump.exists(),
        "normal YouTube/YouTube Music probes must not send browser cookies on Attempt 1"
    );

    // 2. YouTube Music download with browser cookies succeeds cookie-free on Attempt 1.
    let mut rx = engine.subscribe();
    let ytm_rec = engine
        .add_download(AddDownloadRequest {
            url: "https://music.youtube.com/watch?v=JKmoj3RcnZY".to_string(),
            filename: Some("YT Music Song".to_string()),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::AudioMp3),
            headers: browser_headers.clone(),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add yt music download: {e}"));
    wait_for_status(&mut rx, &ytm_rec.id, DownloadStatus::Completed).await;
    assert!(
        !cookie_dump.exists(),
        "normal YouTube Music download must succeed cookie-free without hitting web-client SABR"
    );

    // 3. Age-gated video fails cookie-free on Attempt 1 and automatically retries WITH `.youtube.com` cookies.
    let age_probe = engine
        .probe_media_url(
            "https://music.youtube.com/watch?v=age123",
            &browser_headers,
        )
        .await
        .unwrap_or_else(|e| panic!("age-gated probe should auto-retry with cookies: {e}"));
    assert_eq!(age_probe.title, "YouTube Track");

    let dumped_cookies =
        std::fs::read_to_string(&cookie_dump).unwrap_or_else(|e| panic!("read cookie dump: {e}"));
    assert!(
        dumped_cookies.contains(".youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tsecret123"),
        "YouTube auth retry must scope cookies to .youtube.com with subdomain flag TRUE; got: {dumped_cookies}"
    );

    let age_rec = engine
        .add_download(AddDownloadRequest {
            url: "https://www.youtube.com/watch?v=age123".to_string(),
            filename: Some("Age Gated Clip".to_string()),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::BestMp4),
            headers: browser_headers,
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add age-gated download: {e}"));
    wait_for_status(&mut rx, &age_rec.id, DownloadStatus::Completed).await;

    let logged =
        std::fs::read_to_string(&args_log).unwrap_or_else(|e| panic!("read sabr args: {e}"));
    let expected_js_flag = format!("--js-runtimes=node:{}", fake_node.display());
    assert!(
        logged.contains(&expected_js_flag),
        "yt-dlp invocations must include auto-detected JS runtime ({expected_js_flag}); log:\n{logged}"
    );
    assert!(
        !logged.contains("--add-header="),
        "YouTube/YouTube Music invocations must never override InnerTube headers with Chrome UA/Referer; log:\n{logged}"
    );

    engine.shutdown().await;
}

#[tokio::test]
async fn media_transfer_sets_utf8_env_and_recovers_fallback_path_for_unicode_filenames() {
    let temp = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let dl_dir = temp.path().join("PhierDL");
    let env_log = temp.path().join("env.log");

    // Stub writes the real emoji-bearing file directly into `<dl_dir>/Video/`, logs PYTHONUTF8/PYTHONIOENCODING,
    // and intentionally prints a corrupted (emoji-stripped) PHIERDL_FILE line to prove fallback recovery.
    let expected_video_dir = dl_dir.join("Video");
    let stub = if cfg!(windows) {
        let script = temp.path().join("yt-dlp-unicode.cmd");
        let ps_script = temp.path().join("yt-dlp-unicode.ps1");
        let ps_body = format!(
            r#"$envLog = '{env_log}'
Add-Content -Path $envLog -Value ("PYTHONUTF8=" + $env:PYTHONUTF8 + "|PYTHONIOENCODING=" + $env:PYTHONIOENCODING)
$dest = '{dest_dir}'
$trophy = [char]::ConvertFromUtf32(0x1F3C6)
$target = Join-Path $dest ("EMIRATES NBA CUP " + $trophy + " HIGHLIGHTS.mp4")
[System.IO.File]::WriteAllBytes($target, [byte[]](1..2048 | ForEach-Object {{ $_ % 251 }}))
$corrupted = Join-Path $dest "EMIRATES NBA CUP  HIGHLIGHTS.mp4"
Write-Output ("PHIERDL_FILE|" + $corrupted)
exit 0
"#,
            env_log = env_log.display().to_string().replace('\'', "''"),
            dest_dir = expected_video_dir.display().to_string().replace('\'', "''"),
        );
        std::fs::write(&ps_script, ps_body).unwrap_or_else(|e| panic!("write ps1: {e}"));
        let cmd_body = format!(
            "@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File \"{}\"\r\n",
            ps_script.display()
        );
        std::fs::write(&script, cmd_body).unwrap_or_else(|e| panic!("write cmd: {e}"));
        script
    } else {
        let script = temp.path().join("yt-dlp-unicode.sh");
        let body = format!(
            r#"#!/usr/bin/env sh
printf 'PYTHONUTF8=%s|PYTHONIOENCODING=%s\n' "$PYTHONUTF8" "$PYTHONIOENCODING" >> '{}'
DEST='{}'
TARGET="$DEST/EMIRATES NBA CUP 🏆 HIGHLIGHTS.mp4"
head -c 2048 /dev/zero > "$TARGET"
printf 'PHIERDL_FILE|%s/corrupted.mp4\n' "$DEST"
exit 0
"#,
            env_log.display(),
            expected_video_dir.display(),
        );
        std::fs::write(&script, body).unwrap_or_else(|e| panic!("write sh: {e}"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = std::fs::metadata(&script)
                .unwrap_or_else(|e| panic!("meta: {e}"))
                .permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(&script, perms).unwrap_or_else(|e| panic!("chmod: {e}"));
        }
        script
    };

    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: temp.path().join("phierdl.db"),
            default_download_dir: dl_dir.clone(),
        },
        ToolConfig {
            yt_dlp_override_path: Some(stub),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open engine: {e}"));

    let mut rx = engine.subscribe();
    let rec = engine
        .add_download(AddDownloadRequest {
            url: "https://www.youtube.com/watch?v=nba123".to_string(),
            filename: Some("EMIRATES NBA CUP 🏆 HIGHLIGHTS".to_string()),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::BestMp4),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add download: {e}"));

    wait_for_status(&mut rx, &rec.id, DownloadStatus::Completed).await;

    let fetched = engine
        .get_download(&rec.id)
        .await
        .unwrap_or_else(|e| panic!("get download: {e}"));
    assert!(
        !fetched.file_missing,
        "completed emoji-titled media file must not be marked file_missing; final_path={:?}",
        fetched.final_path
    );
    assert_eq!(fetched.total_bytes, Some(2048));

    let env_text = std::fs::read_to_string(&env_log).unwrap_or_else(|e| panic!("read env: {e}"));
    assert!(
        env_text.contains("PYTHONUTF8=1|PYTHONIOENCODING=utf-8"),
        "yt-dlp must be spawned with UTF-8 Python stdio env vars; got: {env_text}"
    );

    engine.shutdown().await;
}

#[tokio::test]
async fn facebook_shortlink_scopes_subdomain_cookies_and_cookie_free_login_wall_hints_extension() {
    let temp = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let cookie_dump = temp.path().join("fb_cookies.txt");

    let stub = if cfg!(windows) {
        let script = temp.path().join("yt-dlp-fb.cmd");
        let ps_script = temp.path().join("yt-dlp-fb.ps1");
        let ps_body = format!(
            r#"$cookieDump = '{cookie_dump}'
$cookiePath = $null
foreach ($a in $args) {{
  if ($a.StartsWith('--cookies=')) {{
    $cookiePath = $a.Substring(10)
  }}
}}
if ($cookiePath -and (Test-Path $cookiePath)) {{
  Copy-Item -Path $cookiePath -Destination $cookieDump -Force
  Write-Output '{{"title":"FB Reel","uploader":"Creator","duration":25,"formats":[{{"width":1080,"height":1920,"vcodec":"avc1","acodec":"mp4a","filesize":4096}}]}}'
  exit 0
}}
[Console]::Error.WriteLine('ERROR: [facebook] 1156615013468242: This video is only available for registered users')
exit 1
"#,
            cookie_dump = cookie_dump.display().to_string().replace('\'', "''"),
        );
        std::fs::write(&ps_script, ps_body).unwrap_or_else(|e| panic!("write fb ps1: {e}"));
        let cmd_body = format!(
            "@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File \"{}\" %*\r\n",
            ps_script.display()
        );
        std::fs::write(&script, cmd_body).unwrap_or_else(|e| panic!("write fb cmd: {e}"));
        script
    } else {
        let script = temp.path().join("yt-dlp-fb.sh");
        let body = format!(
            r#"#!/usr/bin/env sh
COOKIE_PATH=""
for arg in "$@"; do
  case "$arg" in
    --cookies=*) COOKIE_PATH="${{arg#--cookies=}}" ;;
  esac
done
if [ -n "$COOKIE_PATH" ] && [ -f "$COOKIE_PATH" ]; then
  cp "$COOKIE_PATH" '{}'
  echo '{{"title":"FB Reel","uploader":"Creator","duration":25,"formats":[{{"width":1080,"height":1920,"vcodec":"avc1","acodec":"mp4a","filesize":4096}}]}}'
  exit 0
fi
echo "ERROR: [facebook] 1156615013468242: This video is only available for registered users" >&2
exit 1
"#,
            cookie_dump.display()
        );
        std::fs::write(&script, body).unwrap_or_else(|e| panic!("write fb sh: {e}"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = std::fs::metadata(&script)
                .unwrap_or_else(|e| panic!("meta: {e}"))
                .permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(&script, perms).unwrap_or_else(|e| panic!("chmod: {e}"));
        }
        script
    };

    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: temp.path().join("fb.db"),
            default_download_dir: temp.path().join("PhierDL"),
        },
        ToolConfig {
            yt_dlp_override_path: Some(stub),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open fb engine: {e}"));

    // 1. Pasting a login-walled Facebook Reel without cookies appends the actionable extension hint.
    let err = match engine
        .probe_media_url(
            "https://www.facebook.com/reel/1156615013468242",
            &BTreeMap::new(),
        )
        .await
    {
        Err(e) => e,
        Ok(res) => panic!("cookie-free login-walled Facebook reel should error; got {res:?}"),
    };
    let err_msg = err.to_string();
    assert!(
        err_msg.contains("Sign-in required: open this page in your browser and send it via the PhierDL extension."),
        "expected extension sign-in hint in error; got: {err_msg}"
    );

    // 2. Handing off an `fb.watch` short link with browser cookies scopes cookies to `.facebook.com` (`TRUE`).
    let mut headers = BTreeMap::new();
    headers.insert("Cookie".to_string(), "c_user=10001; xs=token99".to_string());
    let probed = engine
        .probe_media_url("https://fb.watch/reel123/", &headers)
        .await
        .unwrap_or_else(|e| panic!("fb.watch probe with cookies should succeed: {e}"));
    assert_eq!(probed.title, "FB Reel");

    let dumped =
        std::fs::read_to_string(&cookie_dump).unwrap_or_else(|e| panic!("read fb cookies: {e}"));
    assert!(
        dumped.contains(".facebook.com\tTRUE\t/\tTRUE\t0\tc_user\t10001"),
        "fb.watch cookies must be scoped to .facebook.com with include_subdomains=TRUE; got:\n{dumped}"
    );

    engine.shutdown().await;
}

#[tokio::test]
async fn leaf_hls_variant_playlist_auto_upgrades_to_parent_master_playlist_with_audio() {
    let master_body = concat!(
        "#EXTM3U\n",
        "#EXT-X-VERSION:7\n",
        "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\",NAME=\"ENGLISH\",DEFAULT=YES,URI=\"audio-en/playlist.m3u8\"\n",
        "#EXT-X-STREAM-INF:BANDWIDTH=8128000,RESOLUTION=1920x1080,AUDIO=\"audio\"\n",
        "1080p/playlist.m3u8\n",
    );
    let leaf_body = concat!(
        "#EXTM3U\n",
        "#EXT-X-VERSION:7\n",
        "#EXT-X-TARGETDURATION:4\n",
        "#EXTINF:4.0,\n",
        "seg-v0.png\n",
    );

    let router = Router::new()
        .route(
            "/hls/ep3/1/master.m3u8",
            get(move || async move {
                (
                    [(axum::http::header::CONTENT_TYPE, "application/vnd.apple.mpegurl")],
                    master_body,
                )
            }),
        )
        .route(
            "/hls/ep3/1/1080p/playlist.m3u8",
            get(move || async move {
                (
                    [(axum::http::header::CONTENT_TYPE, "application/vnd.apple.mpegurl")],
                    leaf_body,
                )
            }),
        )
        .route(
            "/hls/standalone/video.m3u8",
            get(move || async move {
                (
                    [(axum::http::header::CONTENT_TYPE, "application/vnd.apple.mpegurl")],
                    leaf_body,
                )
            }),
        );
    let (base_url, server) = spawn_router(router).await;

    let temp = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let args_log = temp.path().join("yt_dlp_hls_args.log");
    let slow_flag = temp.path().join("slow.flag");
    let stub = write_stub_yt_dlp(temp.path(), &args_log, &slow_flag);

    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: temp.path().join("hls.db"),
            default_download_dir: temp.path().join("PhierDL"),
        },
        ToolConfig {
            yt_dlp_override_path: Some(stub),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open hls engine: {e}"));

    let leaf_url = format!("{base_url}/hls/ep3/1/1080p/playlist.m3u8");
    let master_url = format!("{base_url}/hls/ep3/1/master.m3u8");
    let standalone_url = format!("{base_url}/hls/standalone/video.m3u8");

    // 1. Probing a video-only leaf variant upgrades to the parent master playlist carrying audio.
    let probed = engine
        .probe_media_url(&leaf_url, &BTreeMap::new())
        .await
        .unwrap_or_else(|e| panic!("probe leaf hls: {e}"));
    assert_eq!(
        probed.url, master_url,
        "probe_media_url should upgrade leaf HLS variant to parent master playlist"
    );

    // 2. Starting a media transfer directly with the leaf URL also upgrades to master before invoking yt-dlp.
    let mut rx = engine.subscribe();
    let rec = engine
        .add_download(AddDownloadRequest {
            url: leaf_url.clone(),
            filename: Some("Prison Break S4 E3.mp4".to_string()),
            destination_dir: Some(temp.path().join("PhierDL")),
            kind: DownloadKind::Media,
            media_format: Some(MediaFormatPreset::Video1080p),
            ..AddDownloadRequest::default()
        })
        .await
        .unwrap_or_else(|e| panic!("add hls download: {e}"));
    let _ = wait_for_status(&mut rx, &rec.id, DownloadStatus::Completed).await;

    let logged = std::fs::read_to_string(&args_log).unwrap_or_else(|e| panic!("read args log: {e}"));
    assert!(
        logged.contains(&master_url),
        "yt-dlp must receive upgraded master.m3u8 URL; logged:\n{logged}"
    );
    assert!(
        !logged.contains(&leaf_url),
        "yt-dlp should not be invoked with video-only leaf playlist when parent master exists; logged:\n{logged}"
    );

    // 3. Standalone muxed media playlist without any parent master stays untouched.
    let standalone = engine
        .probe_media_url(&standalone_url, &BTreeMap::new())
        .await
        .unwrap_or_else(|e| panic!("probe standalone hls: {e}"));
    assert_eq!(standalone.url, standalone_url);

    engine.shutdown().await;
    server.abort();
}

#[tokio::test]
async fn managed_deno_installs_from_zip_and_wires_js_runtime_without_system_path() {
    let deno_payload = b"MZ-managed-deno-test-payload";
    let deno_zip = build_deflate_zip(MediaToolKind::Deno.executable_name(), deno_payload);
    let zip_bytes = Arc::new(deno_zip);

    let router = Router::new().route(
        "/deno.zip",
        get({
            let zip_bytes = Arc::clone(&zip_bytes);
            move || {
                let body = (*zip_bytes).clone();
                async move {
                    (
                        StatusCode::OK,
                        [(axum::http::header::CONTENT_TYPE, "application/zip")],
                        Body::from(body),
                    )
                        .into_response()
                }
            }
        }),
    );
    let (base_url, server) = spawn_router(router).await;

    let temp = TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
    let managed_bin = temp.path().join("bin");
    let args_log = temp.path().join("yt_dlp_deno_args.log");
    let slow_flag = temp.path().join("slow.flag");
    let stub = write_stub_yt_dlp(temp.path(), &args_log, &slow_flag);

    let engine = DownloadEngine::open_with_tools(
        EngineConfig {
            db_path: temp.path().join("deno.db"),
            default_download_dir: temp.path().join("PhierDL"),
        },
        ToolConfig {
            managed_bin_dir: Some(managed_bin.clone()),
            yt_dlp_override_path: Some(stub),
            search_system_path: Some(false),
            deno_download_url: Some(format!("{base_url}/deno.zip")),
            ..ToolConfig::default()
        },
    )
    .await
    .unwrap_or_else(|e| panic!("open deno engine: {e}"));

    // On a clean machine (no PATH tools), deno starts Missing.
    let before = engine.get_media_tools_status().await;
    assert!(!before.deno.installed);
    assert_eq!(before.deno.source, ToolSource::Missing);

    // One-click managed install extracts deno binary atomically into managed_bin.
    let after = engine
        .install_media_tool(MediaToolKind::Deno)
        .await
        .unwrap_or_else(|e| panic!("install managed deno: {e}"));
    assert!(after.deno.installed);
    assert_eq!(after.deno.source, ToolSource::Managed);
    let expected_deno_path = managed_bin.join(MediaToolKind::Deno.executable_name());
    assert_eq!(
        after.deno.path.as_deref(),
        Some(expected_deno_path.to_string_lossy().as_ref())
    );
    let written = std::fs::read(&expected_deno_path).unwrap_or_else(|e| panic!("read deno: {e}"));
    assert_eq!(written, deno_payload);

    // Probing YouTube passes --js-runtimes deno:<managed_path> even with system PATH disabled.
    let _ = engine
        .probe_media_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ", &BTreeMap::new())
        .await
        .unwrap_or_else(|e| panic!("probe youtube with managed deno: {e}"));
    let logged = std::fs::read_to_string(&args_log).unwrap_or_else(|e| panic!("read args log: {e}"));
    assert!(
        logged.contains("--js-runtimes") && logged.contains(&format!("deno:{}", expected_deno_path.display())),
        "yt-dlp must receive managed deno JS runtime; logged:\n{logged}"
    );

    engine.shutdown().await;
    server.abort();
}
