# Native BitTorrent & Magnet Support

Status: resolved

## Problem

Users downloading large archives, Linux ISOs, or multi-file packages via `.torrent` files or `magnet:` URIs had to switch to a separate BitTorrent client outside PhierDL. Adding torrent support needed to preserve PhierDL's single-binary lightweight footprint (zero external C/C++ runtime DLLs, zero OpenSSL, zero background DHT overhead unless a torrent is actually used) while covering every major desktop and browser entry point.

## Decisions & Architecture

1. **Pure-Rust BitTorrent Engine (`librqbit` v9.1)**:
   - Added `librqbit = { version = "9.1", default-features = false, features = ["rust-tls"] }` (no HTTP API/WebUI/OpenSSL bloat) behind a dedicated [`crates/engine/src/torrent.rs`](../../crates/engine/src/torrent.rs) `TorrentRuntime`.
   - Enabled release LTO + symbol stripping (`lto = "thin"`, `codegen-units = 1`, `strip = "symbols"`) in root `Cargo.toml` to keep the Windows installer lean.
   - Lazy session initialization via `tokio::sync::OnceCell`: zero UDP/TCP sockets or DHT background tasks are created until a user probes or starts a torrent.
   - Explicit v2-only rejection: pure BitTorrent v2 (`urn:btmh:` without `urn:btih:`) magnets and v2-only `.torrent` files return a clear, actionable error instead of silently stalling. Hybrid v1+v2 torrents and Base32/hex v1 infohashes are fully supported.

2. **Schema & Data Model (`crates/engine/src/migrations/0003_torrents.sql`)**:
   - Additive SQLite migration adding `torrent_info_json TEXT` to `downloads` and `torrent_sources(download_id PRIMARY KEY ... ON DELETE CASCADE, source_bytes BLOB, updated_at TEXT)` to persist `.torrent` metadata across pauses/restarts.
   - Extended `DownloadKind::Torrent`, `DownloadStatus::Seeding`, `TorrentInfo`, `TorrentFileEntry`, `TorrentProbeResult`, and `AppSettings` (`torrent_dht_enabled`, `torrent_seed_on_complete`, `torrent_max_seed_ratio_percent`, `torrent_upload_limit_bps`, `torrent_listen_port`).

3. **All Five Entry Points**:
   - **Paste / Clipboard**: `magnet:` URIs, bare 40-char hex / 32-char Base32 infohashes, and HTTP(S) `.torrent` URLs in `AddDownloadDialog`, `Ctrl+V` quick paste, and `clipboard.rs`.
   - **Local `.torrent` files**: Native file picker (`pick_torrent_file`) inside `AddDownloadDialog` and drag-and-drop onto the main window.
   - **Windows OS Associations**: Per-user `HKCU\Software\Classes\magnet`, `PhierDL.Magnet`, `.torrent` (`OpenWithProgids` -> `PhierDL.Torrent`), `Applications\<exe>\SupportedTypes`, and `RegisteredApplications` (`Software\PhierDL\Capabilities`) registered during NSIS install (`src-tauri/nsis/hooks.nsh`, cleaned up on uninstall) and on demand via Settings (`register_torrent_associations`), so PhierDL appears by name and icon in Windows 11's "Open with" dialog and Default Apps. Cold-start and single-instance CLI forwarding emit `phierdl://torrent-open`, and clicking **Open file** on a `.torrent` row inside PhierDL opens it directly in the Add torrent dialog.
   - **Browser Companion (`extensions/browser/`)**: Auto-intercepts `.torrent` / `application/x-bittorrent` downloads (including extensionless URLs whose resolved filename ends in `.torrent`, bypassing `minSizeKb`), intercepts left-clicks on `magnet:` links via `magnet.js` (falling back to the OS handler if PhierDL is offline), and adds right-click `magnet:` link handoff to `127.0.0.1:47832`, always opening the confirm dialog with forwarded browser headers for `.torrent` metadata probing.

4. **Per-File Selection, Seeding Policy & Unified UI**:
   - `.torrent` files/URLs immediately display a file-tree checklist in `AddDownloadDialog`; `magnet:` links support immediate non-blocking start plus an optional **Fetch files first** button.
   - Active/completed torrents expose live per-file checkbox selection in `InspectorDrawer` (`update_torrent_files`).
   - Seeding stops automatically on completion by default (`torrent_seed_on_complete = false`), transitioning to `Completed`. Opt-in seeding in **Settings → Torrents** enforces configurable share-ratio stop caps (default `1.0x`), upload speed limit (live-applied), DHT toggle, and listen port.
   - Unified list adds the `Torrent` pill in `ListFilterBar`, swarm telemetry (peers/seeds, upload speed, ratio), one-click `Stop seeding` actions in `DownloadList` and `InspectorDrawer`, and instant hover/focus tooltips on all row action icon buttons (`Resume`, `Pause`, `Retry`, `Cancel`, `Open file`, `Show in folder`, `Copy URL`, `Remove`, `Move up`, `Move down`).

## Verification

- `cargo test --workspace`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`
