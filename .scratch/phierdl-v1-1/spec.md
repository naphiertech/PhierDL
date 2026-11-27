# PhierDL v1.1 — Seamless Browser Interception, Media Site Downloads, Native Toast Identity & Notification Sounds

Status: ready-for-agent

## Problem Statement

While PhierDL v1 handles multi-connection HTTP/HTTPS downloads, queues, rate limiting, checksums, tray minimization, and basic browser handoff, real-world daily usage hits four rough edges:

1. **Missed browser downloads and unwanted Save-As popups**: On file hosts like MediaFire, Google Drive, and CDN redirectors, Chromium fires `downloads.onCreated` before the resolved filename is known and often without a visible file extension in the URL. The companion extension's strict extension allow-list skips those downloads, letting the browser's File Explorer ("Save As") dialog take over instead of PhierDL. Even when a download is caught, it starts silently in the background rather than presenting an immediate confirmation dialog showing filename, size, folder, and queue.
2. **Streaming video pages download raw HTML**: When a user right-clicks a YouTube video (or pastes a YouTube watch link into PhierDL), direct HTTP fetching only downloads the webpage HTML or fails on `blob:` URLs because YouTube serves adaptive, ciphered DASH audio+video streams rather than static `.mp4` files.
3. **Misleading Windows notification branding**: When running PhierDL as a standalone desktop executable without a registered Windows Application User Model ID (AUMID), Windows toast notifications fall back to displaying **Windows PowerShell** and the PowerShell icon instead of **PhierDL** and the PhierDL app icon.
4. **Silent background completions and errors**: Users working in other windows or minimized to the system tray have no subtle audio cue when a download finishes, a queue completes, or an error / expired link requires attention.
5. **Minor desktop layout crowding**: At the default 1080px window width, the main toolbar slightly truncates `"All downloads"` and the search placeholder, and the default Windows sidebar scrollbar crowds the bottom category row.

## Solution

PhierDL v1.1 closes every gap cleanly while keeping the application lightweight (~20 MB), offline-capable, and faithful to the Geist monochrome design system:

- **Pre-Save-As Browser Interception & Confirmation Dialog**: The Manifest V3 companion extension switches Chromium interception to `downloads.onDeterminingFilename` (with `onCreated` fallback on Firefox), catching all real non-HTML, non-`blob:`/`data:` file downloads by default (optional extension allow-list, minimum size, and excluded domains still supported). Once PhierDL confirms receipt over `127.0.0.1`, the browser cancels its duplicate download before File Explorer opens, PhierDL restores/focuses its window, and opens a pre-filled **Confirm Download** modal (filename, detected size, destination folder, queue, connections, **Download** / **Cancel**) — or auto-starts silently when the user enables **"Auto-start browser downloads silently"** in Settings.
- **Managed `yt-dlp` + `ffmpeg` Media Downloads**: Right-clicking a YouTube video, thumbnail link, media element, or supported video page (or pasting a video-site URL into PhierDL) probes available streams via `yt-dlp`, presents a clean Geist **Media Format Picker** (Best Video MP4 default, 1080p / 720p / 480p, or Audio Only MP3 / M4A, single-video `--no-playlist` by default with optional playlist toggle), and runs the transfer inside PhierDL's unified download list, queues, categories, notifications, sounds, and history with Pause/Resume (`--continue`), Cancel, Speed Limit (`--limit-rate`), and post-completion Open/Reveal/Checksum verification. PhierDL auto-detects `yt-dlp` and `ffmpeg` in its local app-data tools folder and system `PATH`, and provides one-click in-app Install/Update in **Settings → Media tools** so the app binary stays small and `yt-dlp` stays current as YouTube changes.
- **Native Windows Toast Identity & Built-in Sounds**: On Windows startup, PhierDL registers a per-user `HKCU` AppUserModelId entry pointing to `"PhierDL"` and its extracted application icon so Windows toast notifications immediately display **PhierDL** and the PhierDL icon even in portable standalone runs. Distinct, subtle built-in chimes embedded directly in the Rust backend play natively (even while minimized to the system tray) for completion and error/link-expiry events, paired with an **Enable notification sounds** toggle and **Test sound** action in Settings.
- **Toolbar & Sidebar Polish**: Tightens toolbar spacing/widths at 1080px so titles and search placeholders display cleanly and styles a slim, restrained sidebar scrollbar.

## User Stories

### Seamless Browser Interception & Confirm Dialog

1. As a user downloading a file from MediaFire, Google Drive, or a redirect CDN in Chrome, Edge, or Brave, I want PhierDL to catch the download before the browser's File Explorer ("Save As") dialog appears, so that I do not have to right-click every link or dismiss native browser prompts.
2. As a user with default extension settings, I want the browser companion extension to intercept all real non-HTML file downloads (including unusual extensions and extensionless URLs resolved via `Content-Disposition`), while automatically ignoring webpages (`text/html`), `blob:` URLs, and `data:` URLs, so that normal browsing is never interrupted.
3. As a user who prefers selective interception, I want to optionally configure an extension allow-list, a minimum file size threshold, and excluded domains in the extension popup, so that tiny files or specific sites still download in the browser.
4. As a user whose browser download is intercepted by PhierDL, I want PhierDL to immediately cancel the browser's duplicate download once handoff succeeds, bring PhierDL to the front, and show a pre-filled Confirm Download dialog with the filename, detected file size, destination folder, queue, and connection settings, so that I can verify or tweak where the file saves before starting.
5. As a user viewing the Confirm Download dialog from a browser handoff, I want clicking Cancel to cleanly discard the pending download without writing a file or re-triggering the browser, so that accidental clicks are effortless to back out of.
6. As a user who prefers zero popups for direct file downloads, I want a Settings toggle to auto-start browser downloads silently in the background, so that intercepted files begin immediately without pulling focus.
7. As a user on Firefox, I want the companion extension to continue intercepting downloads cleanly via `downloads.onCreated` and silently fall back to Firefox's built-in downloader whenever PhierDL is closed or unreachable, so that my downloads never break.
8. As a user right-clicking any link, image, video, audio element, or supported video page in my browser, I want the "Download with PhierDL" context menu to remain available and work reliably even when automatic interception is turned off or bypassed by a filter, so that I always have explicit one-click handoff.

### YouTube & Video-Site Media Downloads (`yt-dlp` + `ffmpeg`)

9. As a user on YouTube, I want to right-click a video player, video thumbnail link, or watch page and choose "Download with PhierDL" so that PhierDL downloads the actual video (muxed video + audio) instead of a webpage HTML file.
10. As a user pasting a YouTube or other supported video-site URL directly into PhierDL's New Download dialog (or clipboard banner), I want PhierDL to recognize it as a media page and offer the same media quality picker instead of downloading raw HTML.
11. As a user preparing a media download, I want PhierDL to probe the video's title, duration, thumbnail metadata, and available formats via `yt-dlp` and present a clean Geist format picker defaulting to Best Video (MP4), alongside resolution presets (1080p, 720p, 480p) and Audio Only (MP3 / M4A), so that I can grab the exact quality I need with minimal clicks.
12. As a user downloading a YouTube watch link that includes a `&list=` parameter, I want PhierDL to download only the single current video (`--no-playlist`) by default unless I explicitly enable the playlist option, so that I never accidentally queue hundreds of videos.
13. As a user whose machine does not have `yt-dlp` (or `ffmpeg`) installed yet, I want PhierDL to clearly detect missing media tools, show their status in Settings under Media tools, and offer a one-click Install / Update button (and an inline install button inside the media dialog) that downloads official releases into PhierDL's local app-data bin directory, so that media downloads work out of the box without manual terminal commands.
14. As a user who already has `ffmpeg` or `yt-dlp` installed on system `PATH` (for example via WinGet), I want PhierDL to detect and reuse the existing binary automatically without forcing a redundant download, while still preferring any managed copy in PhierDL's local bin folder.
15. As a user whose YouTube downloads break after a YouTube site change, I want a one-click Update `yt-dlp` button in Settings → Media tools, so that I can pull the latest `yt-dlp` release immediately without waiting for a full PhierDL app update.
16. As a user monitoring an active YouTube / media download, I want live percentage progress, download speed, ETA, and total size to appear in the exact same PhierDL download list and sidebar telemetry as standard HTTP downloads, so that all transfers live in one unified workspace.
17. As a user managing a media download, I want to pause it (stopping `yt-dlp` while preserving partial files), resume it (`--continue`), cancel it (optionally cleaning up partial files), respect queue concurrency caps, and enforce global or per-download speed limits (`--limit-rate`), so that media downloads obey the same controls as HTTP downloads.
18. As a user inspecting a media download in the Inspector drawer, I want to see the selected format/resolution, media title, source URL, and clean single-bar live progress (instead of the HTTP multi-segment chunk grid), plus Open, Reveal in File Manager, Copy URL, and streaming Checksum Verification once completed, so that the Inspector stays accurate and honest.
19. As a user with auto-categorization enabled, I want completed video media downloads to route automatically into my `Video` category folder and audio-only downloads into my `Audio` category folder, so that media files stay organized alongside direct downloads.
20. As a user whose media download finishes or fails, I want the same desktop notifications, notification sounds, and searchable SQLite history as standard HTTP downloads, so that experience is seamless across download types.

### Native Windows Notification Identity & Built-in Sounds

21. As a Windows user running PhierDL (whether standalone portable or installed), I want native toast notifications to display **PhierDL** as the app name and show the PhierDL app icon rather than **Windows PowerShell**, so that notifications look trustworthy and clearly identify their source.
22. As a user working in other apps or with PhierDL minimized to the system tray, I want a subtle, crisp built-in chime when a download completes or a queue finishes, and a distinct understated low tone when a download fails or its link expires (`NeedsRefresh`), so that I notice important events without staring at the window.
23. As a user who prefers silence, I want a persisted **Enable notification sounds** toggle in Settings → Desktop & Notifications (respecting the existing per-event notification toggles) plus a **Test sound** button so I can preview or mute audio feedback at any time.
24. As a user with PhierDL minimized to the system tray, I want notification sounds to play reliably from the native Rust backend rather than being throttled or muted by a hidden WebView.

### Toolbar & Sidebar Polish

25. As a user running PhierDL at the default 1080px window width, I want the main view heading (`All downloads`) and search input placeholder to display cleanly without awkward mid-word truncation, so that the top bar feels balanced and intentional.
26. As a user browsing sidebar queues and categories on Windows, I want a slim, unobtrusive custom scrollbar rather than a thick default OS scrollbar, so that the monochrome Geist layout stays calm and uncrowded.

## Implementation Decisions

### Browser Interception & Confirmation Handoff

- **Extension interception lifecycle**:
  - On Chromium browsers, hook `chrome.downloads.onDeterminingFilename` returning `true` to handle interception asynchronously before the Save-As File Explorer dialog opens. Extract the resolved filename, MIME type (`item.mime`), file size (`item.fileSize`), referrer, and final URL.
  - Skip interception when disabled, URL is not `http:`/`https:`, domain matches `excludedDomains`, MIME type is `text/html` (or HTML webpage save), size is known and below `minSizeKb`, or `extensions` is non-empty and the resolved extension is not in `extensions`. Default `extensions` to empty so all real file downloads (including MediaFire, Drive, and extensionless CDN URLs) are intercepted out of the box.
  - Only cancel/erase the browser download after PhierDL confirms acceptance; if PhierDL is offline, unauthorized, or declines, invoke `suggest()` cleanly so the browser completes the download normally with zero interruption.
  - On Firefox (where `onDeterminingFilename` is unavailable), retain `downloads.onCreated` interception using the same unified `shouldInterceptDownload` predicate.
  - Expand the `"Download with PhierDL"` context menu to cover `link`, `image`, `video`, `audio`, and `page` contexts so right-clicking a YouTube video player, thumbnail link, or watch page always sends the active video/link URL (falling back from `linkUrl` → `srcUrl` if HTTP(S) → `pageUrl` / `tab.url`).
- **Loopback bridge & confirmation contract**:
  - Extend the authenticated `127.0.0.1:<port>` loopback HTTP bridge so browser submissions distinguish between direct automatic interceptions and explicit user context-menu requests, and check the persisted `autoStartBrowserDownloads` setting (default `false`) plus media-URL detection.
  - When confirmation is required (either a media-site URL, or a direct download while `autoStartBrowserDownloads` is `false`), the bridge responds `202 Accepted` immediately (so the browser suppresses File Explorer without blocking), emits a typed `phierdl://browser-handoff` event containing URL, suggested filename, file size, cookies/headers, referrer, and detected media flag, and restores/focuses the PhierDL desktop window to show the pre-filled **Confirm Download / Media Picker** dialog.
  - When `autoStartBrowserDownloads` is `true` and the URL is a direct non-media file, the bridge enqueues immediately via the engine (`201 Created`) without stealing window focus.

### Media-Site Downloads (`yt-dlp` + `ffmpeg`) & Sidecar Management

- **Tool resolution & managed installation**:
  - Add a pure Rust media-tool manager inside the engine crate that resolves `yt-dlp` and `ffmpeg` by checking PhierDL's managed local bin directory (`%LOCALAPPDATA%\PhierDL\bin` on Windows; platform app-data bin elsewhere) first, then falling back to system `PATH`.
  - Expose status inspection (`installed`, `source: managed | system | missing`, `path`, `version`) and one-click managed installation/update over HTTPS (downloading official `yt-dlp` release binary and, if missing, official `ffmpeg` static release zip and extracting `ffmpeg.exe` safely into the managed bin folder with atomic temp-file swap).
  - Support injectable tool paths and mirror URLs in `EngineConfig` so tests run completely offline without touching GitHub or system `PATH`.
- **Media URL classification & probing**:
  - Recognize known video/media page hosts (e.g., `youtube.com`, `youtu.be`, `music.youtube.com`, `vimeo.com`, `twitch.tv`, `tiktok.com`, `dailymotion.com`, `soundcloud.com`, `x.com`/`twitter.com`, `instagram.com`, `reddit.com` video pages) as media-probe candidates while still allowing explicit media probing from the dialog.
  - Run `yt-dlp --dump-single-json --no-warnings --no-playlist` (with forwarded cookies/headers/user-agent when supplied from the browser) on a managed async child process with timeout to return title, uploader, duration, thumbnail URL, playlist indicator, and normalized quality presets: **Best Video (MP4)**, **1080p (MP4)**, **720p (MP4)**, **480p (MP4)**, **Audio Only (MP3)**, and **Audio Only (M4A)**.
- **Unified transfer execution & SQLite persistence**:
  - Extend the download model and SQLite schema (additive migration preserving existing databases cleanly) with transfer source metadata: download kind (`http` vs `media`), selected media format preset / label, and playlist flag (`--no-playlist` default).
  - Dispatch media downloads through the same queue `Semaphore` concurrency controller as HTTP downloads, spawning `yt-dlp` with `--newline`, `--progress-template`, `--continue`, `--no-overwrites` / duplicate-policy filename resolution, `--ffmpeg-location` (pointing to resolved `ffmpeg`), `--limit-rate` (honoring effective global and per-download caps), and browser cookies/headers when provided.
  - Parse structured progress lines from `yt-dlp` stdout in real time to emit the exact same `EngineEvent::Progress`, `StatusChanged`, `Completed`, and `QueueCompleted` events.
  - Support Pause (terminate child process cleanly while keeping `.part` files -> `Paused`), Resume (re-spawn with `--continue` -> `Downloading`), Cancel (terminate + optionally delete `.part` files -> `Cancelled`), Retry, and post-completion Checksum Verification, Open, and Reveal.
  - In the Inspector drawer, display media metadata (format preset / resolution) and a clean single-bar progress display for `media` downloads instead of the HTTP multi-segment chunk visualization.

### Windows Native Toast Identity & Built-in Notification Sounds

- **Windows per-user AUMID registration**:
  - On Windows desktop startup, write the PhierDL app icon (`.ico` embedded in the binary) into `%LOCALAPPDATA%\PhierDL\app.ico` if absent/outdated, and register `HKCU\Software\Classes\AppUserModelId\dev.phierdl.app` with `DisplayName = "PhierDL"` and `IconUri = <path to app.ico>` via safe Rust Windows registry APIs (no `unsafe`, no admin rights required).
  - Configure Tauri notifications to use `dev.phierdl.app` as the explicit application identifier so Windows toasts show **PhierDL** and the PhierDL icon immediately in both portable standalone and future installed builds.
- **Native Rust notification chimes**:
  - Synthesize two short, understated, low-volume PCM WAV chimes purely in Rust (no external asset files, no unasked heavy audio frameworks): a soft two-note ascending chime for **Download complete / Queue complete**, and a gentle muted descending tone for **Download failed / Link expired**.
  - Play the selected WAV buffer natively on a blocking worker thread (`PlaySound` via safe Windows wrapper or cross-platform fallback) so sounds work reliably even when the main window is hidden in the system tray.
  - Persist `notificationSoundsEnabled: bool` (default `true`) in SQLite `AppSettings` alongside `autoStartBrowserDownloads: bool` (default `false`), and expose both toggles plus a **Test sound** button in Settings → Desktop & Notifications.

### UI Polish & `DESIGN.md` Compliance

- Tighten main toolbar spacing, icon-only or compact secondary controls / flexible search input width at `1080px` so `"All downloads"` and search placeholder remain readable without mid-word truncation while preserving `minWidth: 820`.
- Apply a minimal 4px monochrome scrollbar style to scrollable sidebar/list regions matching `--color-hairline` / `--color-mute` in both Light and Dark modes.
- Keep all new modals, pickers, and Settings cards strictly faithful to `DESIGN.md` (4px spacing grid, `12`/`14`/`16`px type scale, `1px` hairlines, `6px` square controls, `12px` panels, Geist Mono `tabular-nums`, uniform 16px/1.5px Lucide icons, WCAG AA >= 4.5:1 contrast, full keyboard navigation + modal focus trap, zero gradients/glows/emojis/`transition-all`).

## Testing Decisions

- **Testing philosophy**: Test observable external behavior through public module/HTTP/UI boundaries rather than internal implementation details. All automated tests must run completely offline and deterministically without contacting YouTube, MediaFire, GitHub, mutating the host Windows registry, or playing live audio.
- **Seam 1 — Rust Engine & Loopback Bridge Integration Tests** (following prior art in existing engine and bridge contract integration suites):
  - **Media engine & tool manager**: Inject a deterministic stub `yt-dlp` script/executable and a local `127.0.0.1` Axum file server in `EngineConfig` to verify: format probing JSON parsing, Best MP4 / resolution / Audio-only command generation, `--no-playlist` default vs playlist opt-in, live progress/speed/ETA event streaming, Pause keeping `.part` and Resume with `--continue`, Cancel cleanup, `--limit-rate` propagation, queue concurrency enforcement, auto-categorization (`Video` / `Audio`), and one-click managed tool download/install into a `TempDir`.
  - **Loopback bridge handoff contract**: Verify confirmation-mode handoff returns `202 Accepted` and emits a pending handoff event without auto-starting when `autoStartBrowserDownloads` is `false` (or for media URLs), and auto-starts immediately (`201 Created`) for direct files when `autoStartBrowserDownloads` is `true`, while still enforcing bearer authentication, extension-only CORS, and hop-by-hop header rejection.
  - **Toast identity & chime synthesis**: Unit-test AUMID metadata generation and pure WAV header/PCM chime synthesis plus event-to-chime routing cleanly without touching host OS registry or audio hardware.
- **Seam 2 — Frontend & Extension Behavioral Tests** (following prior art in existing Vitest + Testing Library suite mocking only the typed IPC client):
  - **Frontend**: Verify browser-handoff Confirm Download modal (pre-filled fields, Download submits, Cancel discards), Media Format Picker (probe loading state, selecting Best MP4 / 720p / Audio MP3, playlist toggle, missing `yt-dlp` inline install prompt), Settings → Media tools status + Install/Update, and Settings → Desktop & Notifications (`autoStartBrowserDownloads`, `notificationSoundsEnabled`, and **Test sound** IPC call).
  - **Extension filter logic**: Pure Vitest unit tests on the extension's extracted interception filter predicate verifying extensionless MediaFire/Drive downloads are intercepted once filename/MIME resolves, `text/html` and `blob:`/`data:` are skipped, and `minSizeKb`, optional `extensions` allow-list, and `excludedDomains` behave accurately.

## Out of Scope

- **Windows MSI / NSIS installer packaging (`@tauri-apps/cli` / `pnpm tauri build`)**: Explicitly deferred until the user confirms v1.1 is 100% production-ready.
- **Custom user sound file pickers (`.wav`/`.mp3`) or per-event custom sound uploads**: Built-in minimal chimes only for v1.1.
- **Browser extension store publishing / signing** (Chrome Web Store / Firefox Add-ons) or Native Messaging OS registry installers.
- **DRM-protected streaming services** (Widevine / FairPlay encrypted streams like Netflix, Disney+, Spotify) or authentication bypassing.
- **Built-in video player or video transcoding editor**: `ffmpeg` is used strictly by `yt-dlp` for stream muxing and audio extraction.

## Further Notes

- Windows AUMID registry self-registration requires zero admin privileges (`HKCU`) and makes portable standalone `.exe` notifications immediately display **PhierDL**; once the user later opts into production MSI/NSIS packaging, Start Menu shortcut registration complements the same `dev.phierdl.app` AUMID seamlessly.
- Because `unsafe_code = "forbid"` is enforced workspace-wide, native Windows registry and sound playback must use safe Rust bindings/crates or safe process/Win32 wrappers (never raw `unsafe` blocks in workspace crates).
- `yt-dlp` updates frequently in response to upstream video-host changes; keeping it in `%LOCALAPPDATA%\PhierDL\bin\` with one-click in-app update ensures users never wait on a PhierDL release to restore YouTube compatibility.
