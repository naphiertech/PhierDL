# macOS Universal Desktop Support

Status: resolved

## Problem

PhierDL previously built and shipped only for Windows x64 (`PhierDL_X.Y.Z_x64-setup.exe`), leaving macOS users without a downloadable `.dmg`, managed macOS `ffmpeg` sidecar installation, native LaunchAgent startup, Dock reopen / `.torrent` / `magnet:` open handling, or macOS auto-updater entries in `latest.json`.

## Design & Changes

### 1. macOS App Bundle & Icons
- Generated Apple HIG Dock-padded `src-tauri/icons/icon.icns` (32–1024px PNG-backed ICNS) and `src-tauri/icons/128x128@2x.png`.
- Added `src-tauri/Info.plist` declaring `CFBundleDocumentTypes` for `.torrent` (`application/x-bittorrent`) and `CFBundleURLTypes` for `magnet:` URIs without interfering with Windows NSIS `hooks.nsh`.
- Updated `src-tauri/tauri.conf.json` with `bundle.macOS.minimumSystemVersion: "11.0"` and `signingIdentity: "-"` (ad-hoc signing required by Apple Silicon when no paid Apple Developer certificate is configured; automatically overridden if `APPLE_SIGNING_IDENTITY` CI secrets are supplied later).

### 2. Engine Media Tools on macOS (`crates/engine/src/tools.rs`)
- Added native macOS static release download URLs for `ffmpeg` via Martin Riedl's official static builds (`aarch64` -> `arm64/release/ffmpeg.zip`, `x86_64` -> `amd64/release/ffmpeg.zip`).
- Added `parse_martin_riedl_ffmpeg_version` + macOS `HEAD` version check in `fetch_ffmpeg_latest_version` (with fallback to `gyan.dev/ffmpeg/builds/release-version`) so **Settings → Media Tools** reports accurate `Up to date` vs `Update to <ver>` state on macOS.
- `yt-dlp_macos` (universal), `deno` (`aarch64` / `x86_64`), and Unix `0o755` permissions were already wired.

### 3. Native macOS Desktop Integration (`src-tauri/src/`)
- **Launch at login (`autostart.rs`)**: Implemented per-user macOS LaunchAgent persistence (`~/Library/LaunchAgents/dev.phierdl.app.plist`) with XML-escaped executable path and `--autostart`, self-healing on startup, and idempotent removal.
- **Notification chimes (`sound.rs`)**: Plays the Rust-synthesized WAV chimes via `/usr/bin/afplay -v 0.6`.
- **Dock reopen & `.torrent` / `magnet:` opening (`associations.rs`, `lib.rs`)**:
  - Added `extract_torrent_open_urls(&[url::Url])` for `magnet:` URIs and `file://.../*.torrent` URLs.
  - Wired `RunEvent::Reopen` to restore/recreate the main window when clicking the Dock icon (including after WKWebView tray teardown).
  - Wired `RunEvent::Opened` to route opened `magnet:` / `.torrent` URLs into the existing `pending_torrent_opens` / `phierdl://torrent-open` flow.
- **Settings UI (`src/components/SettingsView.tsx`)**: OS-aware copy for macOS login/menu bar/WKWebView labels while preserving Windows copy verbatim.

### 4. Website & Multi-Platform CI
- Updated `website/src/lib/releases.ts`, `site.ts`, `Hero.tsx`, `Footer.tsx`, `FaqSection.tsx`, and `BugReportSection.tsx` / `bug-report-options.ts` to detect `*_universal.dmg`, render both **Download for Windows** and **Download for macOS** CTAs, document the macOS unsigned Gatekeeper command (`xattr -cr /Applications/PhierDL.app`), and accept macOS versions in bug reports.
- Upgraded `.github/workflows/release.yml` (`Release Desktop`) to run parallel `verify-windows` + `verify-macos` (`cargo clippy --workspace --all-targets -- -D warnings` + `cargo test --workspace`), parallel `build-windows` (NSIS `.exe`) + `build-macos` (`universal-apple-darwin` `.dmg` + `.app.tar.gz` + `.sig`), and a single race-free `publish-release` job assembling unified multi-platform `latest.json`, `SHA256SUMS.txt`, and `phierdl-browser-companion.zip`.

## Verification

- Local Rust clippy & tests, desktop frontend typecheck & tests, and website typecheck, tests & build.
- Live GitHub Actions `Release Desktop` run on `v1.2.7` verifying real `macos-latest` compilation, tests, universal `.dmg` + `.app.tar.gz` signing, and unified `latest.json` publication.
