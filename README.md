# PhierDL

Fast, local-first Rust desktop download manager & universal stream companion — 100% free and open source.

**[Website](https://phierdl.vercel.app)** · **[Latest Windows Release](https://github.com/naphiertech/PhierDL/releases/latest)** · **[Report a Bug](https://phierdl.vercel.app/#report-bug)**

---

## Features

- **Multi-segment Rust engine** (`crates/engine/`) — work-stealing HTTP range transfers, pause/resume across restarts, expired-link refresh, live speed limits, named queues with scheduling, auto-categorization, and streaming SHA-256 / SHA-512 / MD5 / SHA-1 verification.
- **Universal media & stream downloads** — one-click managed `yt-dlp`, `ffmpeg`, and `deno` installation inside **Settings → Media tools** (no dev tools required on Windows), supporting major video sites plus unencrypted HLS (`.m3u8`) and DASH (`.mpd`) streams with demuxed audio preservation.
- **Browser Companion (Manifest V3)** (`extensions/browser/`) — intercepts browser downloads, `blob:` captures, and page media streams over a strictly local authenticated `127.0.0.1` loopback bridge with zero telemetry.
- **Native Windows desktop experience** — Tauri v2 shell with system tray, native Windows toast notifications, built-in chimes, keyboard navigation, Geist monochrome light/dark themes, and signed in-app auto-updates.
- **Memory-safe & strict** — Rust Edition 2024 with `unsafe_code = "forbid"`, `clippy::unwrap_used = "deny"`, and `clippy::expect_used = "deny"`.

## Install (Windows 10/11 x64)

1. Download **`PhierDL_*_x64-setup.exe`** from [GitHub Releases](https://github.com/naphiertech/PhierDL/releases/latest) (or [phierdl.vercel.app](https://phierdl.vercel.app)).
2. Run the per-user NSIS installer (no administrator elevation required; WebView2 bootstraps automatically if missing).
   - *SmartScreen note:* PhierDL is currently unsigned. Choose **More info → Run anyway** and optionally verify integrity against `SHA256SUMS.txt` on the release page.
3. For YouTube and video-site downloads, open **Settings → Media tools → Install all** to install managed `yt-dlp`, `ffmpeg`, and `deno` locally.
4. *(Optional)* Download **`phierdl-browser-companion.zip`** from the release page, extract it, load unpacked in Chrome / Edge / Brave (`chrome://extensions`) or Firefox (`about:debugging#/runtime/this-firefox`), and paste your Pairing Token from **Settings → Browser integration**.

> macOS and Linux native builds are planned.

## Repository Layout

| Path | Description |
| --- | --- |
| `crates/engine/` | Async Tokio download engine, SQLite persistence (`rusqlite`), scheduler, checksums, and managed media tools |
| `src-tauri/` | Tauri v2 desktop shell, loopback HTTP bridge, tray, Windows notifications, and signed auto-updater |
| `src/` | React 19 + TypeScript + Tailwind CSS v4 desktop UI |
| `extensions/browser/` | Manifest V3 Browser Companion extension |
| `website/` | Next.js 15 landing page & spam-protected `/api/bug-report` route (deployed on Vercel) |
| `docs/` | ADRs (`docs/adr/`) and engineering/release runbooks (`docs/agents/`) |

## Development

Prerequisites: Rust stable, Node.js 22+, and `pnpm`.

```powershell
# Install dependencies
pnpm install
pnpm --dir website install

# Run desktop app in development
pnpm tauri dev

# Run full verification suite
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm typecheck
pnpm test
pnpm --dir website typecheck
pnpm --dir website test
pnpm --dir website build
```

For release versioning, signing, and publishing steps, see [docs/agents/release.md](docs/agents/release.md).

## License

GNU GPLv3 (`GPL-3.0-only`) © [Naphier](https://www.naphierawalie.tech/) ([@naphiertech](https://github.com/naphiertech)) — see [LICENSE](LICENSE).
