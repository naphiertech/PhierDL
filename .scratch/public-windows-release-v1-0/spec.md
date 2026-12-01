# PhierDL Public Windows Release (`v1.0.0`)

- **Status:** Shipped (`v1.0.0`)
- **Target Version:** `1.0.0` (tag `v1.0.0`)
- **Platforms:** Windows 10/11 (`x64`) primary release; macOS & Linux planned

## Scope & Goals

1. **Zero-Error End-User Windows Packaging**
   - Synchronize workspace version to `1.0.0` across `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `extensions/browser/manifest.json`, and `website/src/config/site.ts`.
   - Configure Tauri v2 Windows bundling for a per-user NSIS installer (`targets: ["nsis"]`, `installMode: "currentUser"`, `webviewInstallMode: { type: "downloadBootstrapper" }`, `createUpdaterArtifacts: true`) so non-admin end users on clean Windows 10/11 machines can install with zero developer prerequisites.
   - Close the clean-machine YouTube JS runtime gap: add `deno` as a managed runtime (`MediaToolKind::Deno`) in `crates/engine/src/tools.rs`, resolved from `<data_dir>/bin` first and then system `PATH` (`deno`/`node`/`bun`), downloadable atomically via pure-Rust ZIP extraction (`deno-x86_64-pc-windows-msvc.zip`). Expose `deno` alongside `yt-dlp` and `ffmpeg` in Settings -> Media tools plus a one-click **Install all** action.
   - Package `extensions/browser/` as `phierdl-browser-companion.zip` on every GitHub Release for non-developer installation.

2. **Automated Release & In-App Auto-Updater**
   - Add GitHub Actions workflow `.github/workflows/release.yml` triggered on `v*` tags (and manual `workflow_dispatch`):
     - Verifies tag matches `src-tauri/tauri.conf.json` version.
     - Runs Rust + frontend test gates.
     - Builds the signed Tauri NSIS installer and updater artifacts via `tauri-apps/tauri-action` (`latest.json` + `.sig`).
     - Packages `phierdl-browser-companion.zip` and `SHA256SUMS.txt` and attaches them to the GitHub Release.
     - Optional post-publish Vercel deploy hook / revalidation ping.
   - Integrate `tauri-plugin-updater` in `src-tauri/` with typed Rust commands (`get_app_version`, `check_for_update`, `install_update`) and `phierdl://update-progress` events.
   - Add `auto_check_updates` setting (default `true`) persisted in SQLite `settings`.
   - Add non-intrusive in-app update banner + Settings -> App updates panel with release version, download progress, one-click **Update & Restart**, and active-download confirmation guard.

3. **Vercel Deployment for `website/`**
   - Add `website/vercel.json` and `website/.env.example` documenting `NEXT_PUBLIC_SITE_URL`, `GITHUB_BUG_REPORT_TOKEN`, `BUG_REPORT_SIGNING_SECRET`, and optional `TURNSTILE_SECRET_KEY` / `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
   - Update `website/src/lib/releases.ts` to prefer the Windows NSIS installer (`*setup*.exe`), expose the `phierdl-browser-companion.zip` asset URL (`companionZipUrl`), and align fallback metadata to `v1.0.0`.
   - Update landing page copy (`Hero`, `CompanionSection`, `FaqSection`, `Footer`) from standalone `.exe` to Windows Installer (`.exe`) + direct Browser Companion ZIP download.

4. **Spam-Protected Bug Report Feature on `website/`**
   - Add `/api/bug-report` (`GET` issues a signed HMAC timestamp challenge token; `POST` validates honeypot, minimum human fill time, token expiry, one-time challenge nonce consumption, per-IP sliding-window rate limit (2 reports / 15 min) before outbound verification, strict semver `appVersion` + allowlisted `windowsVersion` + word-structure/gibberish/keyboard-mash checks, and fail-closed production Cloudflare Turnstile verification with hostname pinning and 5s timeout, then files a structured GitHub Issue in `naphiertech/PhierDL` with `description` wrapped in a fenced `text` block to neutralize Markdown/link/`@mention` spoofing and labels `["bug", "needs-triage", "user-report"]`).
   - Add a matching Geist monochrome `#report-bug` section (`BugReportSection.tsx`) on the landing page with navbar/footer links, accessible shared client/server validation, pre-filled release version, Windows version selector, optional error/log box, explicit-rendered Cloudflare Turnstile widget (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`), and clear loading/error/success states linking directly to the created issue.

## Clean-Machine Windows Verification Checklist

Run on a clean Windows 10 or Windows 11 x64 VM/sandbox (no Rust, Node.js, Python, Deno, yt-dlp, or ffmpeg installed):

- [ ] **SmartScreen & Checksum**: Verify installer SHA-256 matches `SHA256SUMS.txt` from the GitHub Release; confirm SmartScreen "More info -> Run anyway" launches the NSIS wizard cleanly.
- [ ] **Per-User Install (No Admin)**: Install under a standard (non-admin) Windows account; confirm zero UAC elevation prompt and Start Menu / Desktop shortcuts created.
- [ ] **WebView2 Bootstrapper**: On a machine without Edge WebView2 Runtime, confirm the installer bootstraps WebView2 automatically before launching PhierDL.
- [ ] **First Launch & Direct HTTP Download**: Launch PhierDL, verify window renders cleanly (no blank screen, no console flashes), download a multi-segment HTTP file, pause/resume, and verify checksum.
- [ ] **Clean-Machine YouTube / Media Download**: Open Settings -> Media tools, click **Install all**, confirm `yt-dlp`, `ffmpeg`, and `deno` all install into `%LOCALAPPDATA%\PhierDL\bin` (`Managed`), then probe and download a YouTube video (1080p MP4 + audio muxing) with zero errors and zero `PATH` tools installed.
- [ ] **Browser Companion ZIP**: Download `phierdl-browser-companion.zip` from the landing page, extract it, load unpacked in Edge/Chrome, paste Pairing Token from Settings -> Browser integration, confirm stream sniffer & download handoff work.
- [ ] **Native Windows Toast & System Tray**: Verify notifications display "PhierDL" with the PhierDL icon (`HKCU` AUMID) and close-to-tray restores cleanly.
- [ ] **In-App Auto-Updater**: Install `vN` and publish `vN+1` (with `latest.json` + `.sig`); confirm startup banner appears, active-download warning blocks accidental mid-transfer restart, and **Update & Restart** upgrades in place cleanly.
- [ ] **Clean Uninstall**: Uninstall via Windows Installed Apps; confirm app binaries and shortcuts are removed cleanly.

## External Configuration Checklist (One-Time Setup)

1. **Updater Signing Keypair** (run once locally, keep private key out of git):
   - Generate with `pnpm tauri signer generate -w "$env:USERPROFILE\.tauri\phierdl.key"` (or via `@tauri-apps/cli`).
   - Paste the public key string into `src-tauri/tauri.conf.json` -> `plugins.updater.pubkey`.
   - Add GitHub repository secrets in `naphiertech/PhierDL`:
     - `TAURI_SIGNING_PRIVATE_KEY`: contents of `phierdl.key`
     - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: key password (if set)
2. **Vercel Project (`website/`)**:
   - Import `naphiertech/PhierDL` in Vercel with **Root Directory** = `website`, Framework = Next.js.
   - Set Environment Variables:
     - `NEXT_PUBLIC_SITE_URL=https://phierdl.vercel.app` (or custom domain)
     - `GITHUB_BUG_REPORT_TOKEN=<fine-grained PAT scoped ONLY to Issues: Read & Write on naphiertech/PhierDL>`
     - `BUG_REPORT_SIGNING_SECRET=<32+ char random hex secret>`
     - `NEXT_PUBLIC_TURNSTILE_SITE_KEY=<Cloudflare Turnstile Site Key>`
     - `TURNSTILE_SECRET_KEY=<Cloudflare Turnstile Secret Key>`
     - Optional: `VERCEL_DEPLOY_HOOK_URL` in GitHub Secrets to trigger instant landing page rebuild on release publish.
