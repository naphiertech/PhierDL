# Low-RAM Tray WebView Teardown, Tabbed Settings & Media Tools Version Checks

Status: resolved

## Problem

1. **Idle Tray RAM (~159 MB)**: While the Rust backend uses only ~6.8 MB, keeping the hidden WebView2 window mounted in the system tray retained ~152 MB of Chromium/GPU processes.
2. **Boxed Settings Layout**: All settings groups were stacked inside bordered 2-column cards, causing heavy vertical scrolling and visual clutter.
3. **Misleading Media Tools `Update` Button**: Installed `yt-dlp`, `ffmpeg`, and `deno` always displayed `Update <tool>` even when already on the latest upstream version, with no upstream check and no `Up to date` indicator.

## Decisions

1. **Low-RAM Tray WebView Teardown (`tray_release_webview`, default `true`)**:
   - Added `tray_release_webview` to `AppSettings` ([`crates/engine/src/model.rs`](../../crates/engine/src/model.rs)) and persisted it in SQLite ([`crates/engine/src/db.rs`](../../crates/engine/src/db.rs)).
   - In [`src-tauri/src/lib.rs`](../../src-tauri/src/lib.rs), closing to tray destroys the `"main"` `WebviewWindow` when `tray_release_webview` is enabled (releasing WebView2 child processes down to ~7 MB idle) while `RunEvent::ExitRequested` keeps the Rust engine, loopback bridge, torrents, queues, tray, and notifications alive.
   - Added `ensure_main_window` (`WebviewWindowBuilder::from_config`) plus `PendingUiEvents` (`take_pending_ui_events`) so browser handoffs, notification clicks, and `.torrent` CLI opens recreate the window and replay queued events without dropping anything.
2. **Media Tools Upstream Version Checking ([`crates/engine/src/tools.rs`](../../crates/engine/src/tools.rs))**:
   - Added `latest_version` and `update_available` fields to `MediaToolInfo`.
   - Added `check_media_tools_updates`, checking `yt-dlp` and `deno` via redirected GitHub `/releases/latest` `HEAD` URLs and `ffmpeg` via `gyan.dev/ffmpeg/builds/release-version` concurrently with a 6s timeout.
   - Added unit tests for `parse_release_tag_from_url` and `is_tool_update_available`.
3. **Untitled UI Flat Tabbed Settings ([`src/components/SettingsView.tsx`](../../src/components/SettingsView.tsx))**:
   - Replaced the boxed card grid with an 8-tab underline bar (`General`, `Appearance`, `Desktop`, `Browser`, `BitTorrent`, `Media Tools`, `Categories`, `Updates`) and flat hairline-divided horizontal rows.
   - `Media Tools` auto-checks upstream versions on open, displays `Up to date` badges with quiet `Reinstall` buttons when current, and displays primary `Update to <version>` buttons only when a newer release exists.
4. **Version Sync (`v1.2.6`)**:
   - Bumped `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `extensions/browser/manifest.json`, `src/components/SettingsView.tsx`, and `website/src/config/site.ts` to `1.2.6`.

## Verification

- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `pnpm typecheck && pnpm test`
- `pnpm --dir website typecheck && pnpm --dir website test && pnpm --dir website build`
