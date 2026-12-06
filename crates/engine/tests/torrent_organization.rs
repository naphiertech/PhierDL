#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::path::PathBuf;

use base64::Engine as _;
use phierdl_engine::{
    AddDownloadRequest, DownloadEngine, DownloadKind, DuplicatePolicy, EngineConfig,
};
use tempfile::TempDir;

fn encode_bencode_bytes(bytes: &[u8]) -> Vec<u8> {
    let mut out = format!("{}:", bytes.len()).into_bytes();
    out.extend_from_slice(bytes);
    out
}

fn make_single_file_torrent_b64(filename: &str, length: u64) -> String {
    let mut out = Vec::new();
    out.extend_from_slice(b"d8:announce28:http://tracker.test/announce4:infod6:lengthi");
    out.extend_from_slice(length.to_string().as_bytes());
    out.extend_from_slice(b"e4:name");
    out.extend_from_slice(&encode_bencode_bytes(filename.as_bytes()));
    out.extend_from_slice(b"12:piece lengthi16384e6:pieces20:");
    out.extend_from_slice(&[0x11u8; 20]);
    out.extend_from_slice(b"ee");
    base64::engine::general_purpose::STANDARD.encode(out)
}

fn make_multifile_torrent_b64(folder_name: &str, files: &[(&[&str], u64)]) -> String {
    let mut out = Vec::new();
    out.extend_from_slice(b"d8:announce28:http://tracker.test/announce4:infod5:filesl");
    for (segments, len) in files {
        out.extend_from_slice(b"d6:lengthi");
        out.extend_from_slice(len.to_string().as_bytes());
        out.extend_from_slice(b"e4:pathl");
        for seg in *segments {
            out.extend_from_slice(&encode_bencode_bytes(seg.as_bytes()));
        }
        out.extend_from_slice(b"ee");
    }
    out.extend_from_slice(b"e4:name");
    out.extend_from_slice(&encode_bencode_bytes(folder_name.as_bytes()));
    out.extend_from_slice(b"12:piece lengthi16384e6:pieces20:");
    out.extend_from_slice(&[0x22u8; 20]);
    out.extend_from_slice(b"ee");
    base64::engine::general_purpose::STANDARD.encode(out)
}

async fn new_paused_engine(tmp: &TempDir) -> (DownloadEngine, PathBuf) {
    let dl_dir = tmp.path().join("downloads");
    let engine = DownloadEngine::open(EngineConfig {
        db_path: tmp.path().join("phierdl.db"),
        default_download_dir: dl_dir.clone(),
    })
    .await
    .expect("engine init");
    // Pause default queue so queued torrents never dial external DHT/trackers during tests.
    engine.pause_queue("default").await.expect("pause queue");
    (engine, dl_dir)
}

#[tokio::test]
async fn organizes_multifile_and_singlefile_torrents_and_deletes_safely() {
    let tmp = TempDir::new().expect("tempdir");
    let (engine, dl_dir) = new_paused_engine(&tmp).await;

    // 1. Multi-file YTS-style movie torrent classifies as Video and reserves a dedicated subfolder.
    let movie_b64 = make_multifile_torrent_b64(
        "PAW Patrol The Dino Movie (2026) [1080p]",
        &[
            (&["YTSProxies.com.txt"], 848),
            (&["YTS.GG - Official site.jpg"], 38_000),
            (&["PAW.Patrol.2026.1080p.mp4"], 1_700_000_000),
            (&["Subs", "English.srt"], 45_000),
        ],
    );
    let movie = engine
        .add_download(AddDownloadRequest {
            url: String::new(),
            kind: DownloadKind::Torrent,
            torrent_bytes_b64: Some(movie_b64.clone()),
            ..AddDownloadRequest::default()
        })
        .await
        .expect("add movie torrent");

    assert_eq!(movie.category_id.as_deref(), Some("video"));
    let video_dir = dl_dir.join("Video");
    let expected_movie_dir = video_dir.join("PAW Patrol The Dino Movie (2026) [1080p]");
    assert_eq!(PathBuf::from(&movie.destination_dir), video_dir);
    assert_eq!(
        movie.final_path.as_deref().map(PathBuf::from),
        Some(expected_movie_dir.clone())
    );
    assert!(expected_movie_dir.is_dir());

    // 2. Second transfer with same name under auto_rename gets a collision-safe `(2)` subfolder.
    let movie_dup = engine
        .add_download(AddDownloadRequest {
            url: String::new(),
            kind: DownloadKind::Torrent,
            torrent_bytes_b64: Some(movie_b64.clone()),
            duplicate_policy: Some(DuplicatePolicy::AutoRename),
            ..AddDownloadRequest::default()
        })
        .await
        .expect("add duplicate movie torrent");
    assert_eq!(
        movie_dup.final_path.as_deref().map(PathBuf::from),
        Some(video_dir.join("PAW Patrol The Dino Movie (2026) [1080p] (2)"))
    );

    // 3. Deselecting video/jpg/srt and leaving only `.txt` selected classifies as Documents.
    let doc_only = engine
        .add_download(AddDownloadRequest {
            url: String::new(),
            kind: DownloadKind::Torrent,
            torrent_bytes_b64: Some(movie_b64.clone()),
            torrent_selected_files: Some(vec![0]),
            ..AddDownloadRequest::default()
        })
        .await
        .expect("add doc-only selection");
    assert_eq!(doc_only.category_id.as_deref(), Some("documents"));
    assert_eq!(PathBuf::from(&doc_only.destination_dir), dl_dir.join("Documents"));
    assert_eq!(
        doc_only.final_path.as_deref().map(PathBuf::from),
        Some(
            dl_dir
                .join("Documents")
                .join("PAW Patrol The Dino Movie (2026) [1080p]")
        )
    );

    // 4. Single-file `.mkv` torrent saves directly in `Video` without an extra wrapper folder.
    let anime_b64 = make_single_file_torrent_b64("[Judas] Beerus - S01E08.mkv", 445_000_000);
    let anime = engine
        .add_download(AddDownloadRequest {
            url: String::new(),
            kind: DownloadKind::Torrent,
            torrent_bytes_b64: Some(anime_b64),
            ..AddDownloadRequest::default()
        })
        .await
        .expect("add anime single-file torrent");
    assert_eq!(anime.category_id.as_deref(), Some("video"));
    assert_eq!(PathBuf::from(&anime.destination_dir), video_dir);
    assert_eq!(
        anime.final_path.as_deref().map(PathBuf::from),
        Some(video_dir.join("[Judas] Beerus - S01E08.mkv"))
    );

    // 5. Explicit custom destination folder is respected while still isolating multi-file torrent.
    let custom_dir = tmp.path().join("CustomMovies");
    let custom = engine
        .add_download(AddDownloadRequest {
            url: String::new(),
            kind: DownloadKind::Torrent,
            destination_dir: Some(custom_dir.clone()),
            torrent_bytes_b64: Some(movie_b64),
            ..AddDownloadRequest::default()
        })
        .await
        .expect("add custom dir torrent");
    assert_eq!(PathBuf::from(&custom.destination_dir), custom_dir);
    assert_eq!(
        custom.final_path.as_deref().map(PathBuf::from),
        Some(custom_dir.join("PAW Patrol The Dino Movie (2026) [1080p]"))
    );

    // 6. Removing `movie` with delete_file = true deletes only its dedicated subfolder,
    // preserving sibling files and the `Video` category directory.
    tokio::fs::write(expected_movie_dir.join("PAW.Patrol.2026.1080p.mp4"), b"movie")
        .await
        .expect("write mock movie");
    tokio::fs::write(video_dir.join("keep-me.mkv"), b"sibling")
        .await
        .expect("write sibling");

    engine
        .remove_download(&movie.id, true)
        .await
        .expect("remove movie with delete");
    assert!(!expected_movie_dir.exists());
    assert!(video_dir.join("keep-me.mkv").exists());
    assert!(video_dir.is_dir());

    // 7. Unprobed magnet without extension gets an isolated folder so it never spills into root.
    let magnet = engine
        .add_download(AddDownloadRequest {
            url: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Unprobed+Pack"
                .to_string(),
            kind: DownloadKind::Torrent,
            ..AddDownloadRequest::default()
        })
        .await
        .expect("add unprobed magnet");
    assert_eq!(magnet.category_id, None);
    assert_eq!(PathBuf::from(&magnet.destination_dir), dl_dir);
    assert_eq!(
        magnet.final_path.as_deref().map(PathBuf::from),
        Some(dl_dir.join("Unprobed Pack"))
    );
    assert!(dl_dir.join("Unprobed Pack").is_dir());
}
