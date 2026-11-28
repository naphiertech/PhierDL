# PhierDL v1.5 — Universal Browser Media Stream Sniffer & HLS/DASH Handoff

Status: resolved

## Problem Statement

Many video websites (including anime streaming sites like Miruro, embedded Plyr/Video.js/JWPlayer/Shaka/hls.js players, course platforms, and news sites) load media dynamically through JavaScript into `<video src="blob:...">` using HLS (`.m3u8`), DASH (`.mpd`), or CDN-hosted progressive video streams, often protected by strict `Referer` and `Origin` checks. Because these domains are not hardcoded in `MEDIA_SITE_HOSTS` and `yt-dlp` has no dedicated extractor for arbitrary player pages, right-clicking a playing video falls back to the HTML page URL and downloads a small extensionless HTML file (e.g. `35.6 KB`) into the `Other` folder instead of the video.

## Solution

Add universal, passive network stream sniffing to the PhierDL Companion browser extension and stream-aware routing to the PhierDL engine so unencrypted video/audio streams and external subtitles work across virtually any website without hardcoding domains:

1. **Passive `webRequest` media sniffer in the browser extension**: Observe per-tab network headers (read-only, non-blocking) to detect HLS playlists (`.m3u8` / `mpegurl`), DASH manifests (`.mpd` / `dash+xml`), progressive video/audio streams (`.mp4`, `.webm`, `.mkv`, `.m4v`, `.m4a`, `.mp3`, or `video/*` / `audio/*` above a noise threshold), and external subtitle tracks (`.vtt`, `.srt`, `.ass`), while filtering out noisy individual media segments (`.ts`, `.m4s`, `.cmf*`, init/range chunks) and tiny non-video assets. Capture each stream's exact request `Referer`, `Origin`, cookies, content length, and tab title.
2. **Toolbar badge, popup "Detected media" list & smart right-click**:
   - Show the count of detected media streams for the active tab on the extension's toolbar icon badge.
   - Display a compact **"Detected media on this tab"** section in the extension popup (video/audio streams first, external subtitle tracks grouped below) showing stream format badges (`HLS`, `DASH`, `MP4`, `WEBM`, `SUB`), hostname/size hints, and a 1-click **Download** button.
   - Upgrade right-click **Download with PhierDL** so when invoked on a non-listed site where video streams were detected on the active tab, it hands off the highest-priority detected video stream (with its captured `Referer`, `Origin`, cookies, and sanitized tab-title filename) instead of the HTML page.
3. **Stream-aware engine & bridge routing**:
   - Treat `.m3u8` and `.mpd` manifest URLs on any host as media transfers (`yt-dlp` + `ffmpeg` → merged `.mp4` in `Video/`), preserving captured `Referer` and `Origin` headers so strict streaming CDNs do not reject with HTTP 403.
   - Route detected progressive video files (`.mp4`, `.webm`, etc.) through PhierDL's multi-segment HTTP downloader with the clean tab-derived filename and proper video extension so they categorize into `Video/`.
   - Always set `forceConfirm: true` on manual context-menu and popup handoffs so right-clicking a webpage without detected media opens the Confirm dialog (with **Probe as media** available) rather than silently saving an HTML file into `Other/`.
   - **Honest HLS progress & estimated size telemetry**: Distinguish `yt-dlp`'s rolling VBR `total_bytes_estimate` from exact `total_bytes` (`~` prefix while estimating, cleared to exact disk size on completion) and emit exact `fragment_index / fragment_count` progress so HLS progress bars and percentages advance smoothly by segment count without jumping when VBR bitrate shifts.
   - **Demuxed HLS audio preservation (3-layer safeguard)**: Prevent silent video downloads on HLS v7 demuxed streams (where video and audio live in separate child playlists under a master manifest):
     - Classify audio/video sub-playlists (`audio-*`, `1080p`, `video`, etc.) as non-master variants, rank explicit `master`/`manifest` playlists highest with smaller-manifest tie-breaking, collapse subordinate child playlists beneath a captured master, and omit raw `.m3u8` text byte size in popup subtitles.
     - Persist per-tab detected streams and page URLs in `chrome.storage.session` so `master.m3u8` survives MV3 service worker sleep.
     - Auto-upgrade leaf HLS media playlists (`#EXTINF` without `#EXT-X-STREAM-INF`) in `probe_media_url` and `run_media_transfer` to a verified parent/sibling master playlist when it references the leaf stream (failing open if standalone or unreachable).

## User Stories

### Universal Stream Detection

1. As a user watching a video on an unsupported streaming site (such as an anime, drama, course, or news site using Plyr, hls.js, Video.js, or embedded iframes), I want the PhierDL browser extension to automatically detect the underlying `.m3u8`, `.mpd`, or `.mp4` stream as soon as playback loads, so I can download videos universally without waiting for site-specific host lists.
2. As a user watching an HLS or DASH stream composed of hundreds of `.ts` or `.m4s` segment requests, I want the extension to ignore individual media chunks and tiny ad/UI audio clips, so the detected media list only shows real downloadable master/media manifests and full video files.
3. As a user playing a video hosted on a CDN that requires a matching `Referer` and `Origin` header from the player page or iframe, I want the extension to capture the exact request `Referer` and `Origin` used by the browser for that stream and forward them to PhierDL, so downloads do not fail with HTTP 403 Forbidden.
4. As a user opening multiple tabs or navigating to a new episode in the same tab, I want detected streams to be tracked per tab and cleared cleanly on top-level navigation or tab close, so streams from previous episodes or other tabs never mix together.
5. As a user on a site that loads both a master HLS playlist (`master.m3u8`) and variant sub-playlists (`720p.m3u8`, `1080p.m3u8`), I want master playlists ranked first and duplicate URLs deduplicated, so the best multi-quality entry appears at the top.

### Extension Popup, Badge & Smart Right-Click

6. As a user browsing with the PhierDL extension pinned, I want a subtle numeric badge on the extension icon whenever playable media is detected on the active tab, so I know at a glance that the video is ready to download.
7. As a user opening the PhierDL extension popup while a video is playing, I want to see a **"Detected media"** list showing each stream's format badge (`HLS`, `DASH`, `MP4`, `WEBM`), clean title or host/size details, and a 1-click **Download** button, so I can pick the exact stream I want.
8. As a user watching subbed anime or courses where subtitles load separately (`.vtt`, `.srt`, `.ass`), I want detected subtitle tracks listed cleanly beneath the video streams in the popup with a `SUB` badge and 1-click **Download** button, so I can save matching subtitles alongside the video.
9. As a user who right-clicks a playing video on a site like Miruro and chooses **Download with PhierDL**, I want the extension to automatically hand off the top detected video stream (with its captured headers and episode/tab title) rather than the HTML page URL, so the video opens straight in PhierDL's format picker or download dialog.
10. As a user who right-clicks a video on a known extractor site (like YouTube, Facebook, TikTok, or Instagram), I want right-click to continue sending the canonical page URL so `yt-dlp`'s native extractor handles titles, thumbnails, and formats cleanly without being hijacked by low-level CDN chunk requests.
11. As a user who right-clicks a regular webpage where no video stream was detected, I want PhierDL to always open the Confirm Download dialog (even if *"Auto-start browser downloads"* is enabled), so I never accidentally dump a 35 KB HTML page into `Other/` and can still click **Probe as media** if I want.

### Engine & Bridge HLS/DASH Handling

12. As a user downloading any `.m3u8` or `.mpd` stream handed off by the extension or pasted into PhierDL, I want PhierDL to automatically recognize it as a media transfer (`yt-dlp` + `ffmpeg`), display available quality presets in the Media Format Picker, forward the captured `Referer` and `Origin` headers, and save a merged `.mp4` into the `Video` category folder.
13. As a user downloading a sniffed direct `.mp4` or `.webm` video stream, I want PhierDL to download it using its fast multi-segment HTTP engine with the tab-derived filename and correct video extension, saving it directly into the `Video` folder.
14. As a user pasting or dropping a direct `.m3u8` or `.mpd` URL into the desktop app, I want PhierDL to auto-detect it as a media URL immediately without requiring me to click **Probe as media**.
15. As a user downloading a Variable Bitrate (VBR) HLS stream whose total byte size is unknown upfront, I want PhierDL to mark rolling estimated totals with `~` (e.g. `16.4 MB / ~166.2 MB`), compute progress percentage from exact HLS fragment counts (`fragment_index / fragment_count`), and switch to the exact final file size on disk once finished, so progress telemetry is transparent and never jumps erratically.

## Implementation Decisions

- **Stream classification module (pure & testable)**: Add pure helper functions in the extension's shared filter module to classify network requests into `hls`, `dash`, `video`, `audio`, or `subtitle` candidates (or ignore them as segments/HTML/too-small assets), deduplicate and rank per-tab streams (master HLS/DASH playlists above variant streams, direct videos by size/recency, subtitles grouped separately), derive a clean safe filename from the tab title + stream extension, and distinguish canonical extractor sites (YouTube, Facebook, TikTok, Instagram, X, etc.) where page URLs remain preferred over sniffed CDN requests.
- **Browser extension passive `webRequest` sniffer**: Add `"webRequest"` permission to the MV3 manifest (using existing `"<all_urls>"` host permissions). Listen passively to `onBeforeSendHeaders` (to capture exact per-request `Referer` and `Origin` headers keyed by `requestId`, bounded/pruned on completion/error) and `onHeadersReceived` (to inspect URL, MIME `Content-Type`, and `Content-Length` on HTTP 200/206 responses). Store per-tab detected streams in memory (capped per tab to prevent unbounded growth), clear them on main-frame navigation and tab removal, and update the tab's action badge count.
- **Extension popup & context menu integration**: Add runtime message handlers for querying a tab's detected streams (`phierdl-get-tab-media`) and handing off a chosen detected stream (`phierdl-handoff-stream`) with its captured `Referer`, `Origin`, cookies, `filename`, `isMedia`, and `forceConfirm: true`. Render a compact Geist-styled **Detected media** list inside the extension popup above **Download current tab** (hidden when empty). In the context-menu handler, when the active tab is not a known canonical media host and has detected video/audio streams, hand off the top detected video stream with `forceConfirm: true`; also set `forceConfirm: true` for all manual `context_menu` and `popup` handoffs.
- **Loopback bridge & media URL detection**:
  - Extend the Rust and TypeScript media URL detectors to recognize HLS (`.m3u8`) and DASH (`.mpd`) manifest URLs on any host as media transfers, while keeping header forwarding enabled for arbitrary manifest CDNs (unlike known social extractors that manage their own headers).
  - Add an optional `isMedia` boolean field on the bridge's `POST /api/v1/downloads` request payload so the extension can explicitly mark HLS/DASH handoffs while leaving progressive `.mp4`/`.webm` streams on the multi-segment HTTP path.
  - Ensure `Origin` (alongside `Referer` and `User-Agent`) passes cleanly through the bridge header allow/block filter and into `yt-dlp`'s `--add-header` arguments for non-social manifest CDNs so hotlink-protected HLS/DASH CDNs succeed.
- **HLS estimated total & fragment telemetry**: Extend `yt-dlp`'s `--progress-template` to include `fragment_index` and `fragment_count` alongside `total_bytes` and `total_bytes_estimate` (maintaining backwards-compatible parsing for 6-field test stubs). Emit `totalBytesIsEstimate`, `fragmentIndex`, and `fragmentCount` on live `EngineEvent::Progress` events (no SQLite schema migration required). Render `~` before estimated totals in both the download row and Inspector (plus `seg X/Y` in the Inspector), compute HLS progress percentage from `fragmentIndex / fragmentCount` when available, and clear the estimate flag automatically when completion reports exact file size from disk.
- **Documentation**: Update the browser extension README alongside this spec to document universal stream detection, the `"webRequest"` permission, and non-DRM scope.

## Testing Decisions

- **Seam 1 — Browser extension filter & sniffer unit suite (existing)**:
  - Verify `classifyMediaCandidate` detects `.m3u8`, `.mpd`, `application/vnd.apple.mpegurl`, progressive `video/mp4` (> 256 KB), and `.vtt`/`.srt`/`.ass` subtitles while rejecting `.ts`/`.m4s` segments, `text/html`, and tiny clips.
  - Verify per-tab stream ranking prioritizes master HLS/DASH manifests above variant and demuxed audio-only/video-only sub-playlists, collapses subordinate child playlists once their parent master is captured, sorts manifest ties by smaller playlist size, deduplicates URLs, caps list length, and separates subtitles.
  - Verify `buildStreamFilename` produces clean video/subtitle filenames from tab titles and `isCanonicalMediaPage` preserves native page URLs for YouTube/Facebook/TikTok/Instagram.
- **Seam 2 — Rust media engine integration suite (existing)**:
  - Verify `is_media_site_url` / manifest detection recognizes `.m3u8` and `.mpd` URLs on arbitrary CDN hosts (including query-string tokens like `master.m3u8?token=abc`).
  - Verify `build_probe_args` and `build_download_args` for arbitrary `.m3u8` / `.mpd` CDN URLs preserve safe `Referer` and `Origin` via `--add-header=` (while still stripping `Cookie`/`Authorization` and omitting `--add-header=` for known social extractors like YouTube/Facebook).
  - Verify `probe_media_url` and `run_media_transfer` auto-upgrade a leaf video-only HLS variant playlist (`.../1/1080p/playlist.m3u8`) to its verified parent master playlist (`.../1/master.m3u8`) carrying `#EXT-X-MEDIA:TYPE=AUDIO`, while leaving standalone muxed `.m3u8` playlists unchanged.
- **Seam 3 — Rust loopback bridge contract suite (existing)**:
  - Verify `POST /api/v1/downloads` preserves `Origin` + `Referer` headers, honors `forceConfirm: true` and `isMedia` hints, and triggers `202 Accepted` confirmation for `.m3u8` manifests and manual right-click handoffs even when `auto_start_browser_downloads` is enabled.
- **Seam 4 — Frontend React App integration suite (existing)**:
  - Verify HLS live progress with `totalBytesIsEstimate: true` and `fragmentIndex / fragmentCount` renders `~` on the estimated total, computes percentage from exact fragments, and clears `~` once `completed` delivers the exact final disk size.

## Out of Scope

- Bypassing DRM encryption (Widevine, PlayReady, FairPlay) on subscription streaming services (Netflix, Disney+, Crunchyroll, etc.).
- Injecting floating overlay "Download this video" buttons directly into third-party webpages (keeps the extension lightweight, avoids breaking site layouts, and avoids CSP/content-script conflicts).
- Built-in subtitle muxing/burn-in inside PhierDL (subtitles download as clean `.vtt`/`.srt`/`.ass` files alongside the video).
- MSI / NSIS installer packaging.

## Further Notes

- Existing browser extension users must click **Reload** in `chrome://extensions` or `edge://extensions` after updating so the new `"webRequest"` permission and stream sniffer register.
- If a video page was already open before reloading the extension, refreshing the tab or starting playback lets `webRequest` capture the manifest request.
