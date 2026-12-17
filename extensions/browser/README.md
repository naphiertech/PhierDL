# PhierDL Browser Companion Extension (Manifest V3)

Hands off matching downloads from Chrome, Edge, Brave, and Firefox to the PhierDL desktop app over its authenticated `127.0.0.1` loopback HTTP bridge.

## Installation

### Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this `extensions/browser/` directory.

### Firefox (128+)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `extensions/browser/manifest.json`.

## Pairing with PhierDL
1. Open PhierDL → **Settings** → **Browser integration**.
2. Copy the **Pairing token** (and confirm the **Loopback port**, default `47832`).
3. Click the **PhierDL Companion** toolbar icon, open **Connection & Filters** (auto-expanded when offline or unpaired), paste the token, and click **Save settings**.
4. The status badge updates to `Connected · vX.Y.Z` when PhierDL is running.

## Features & Fallback Behavior
- Toggle **Intercept downloads** in the popup to pause or resume pre-Save-As capture immediately.
- **Client-side `blob:` & `data:` download capture (`scripting`)**: Intercepts browser-generated downloads (such as Facebook Messenger E2EE chat attachments, ChatGPT exports, WhatsApp Web files, and PDF/CSV exports, up to 128 MiB) before File Explorer opens, reads the bytes from the originating tab, and streams them to PhierDL over the authenticated `127.0.0.1` loopback bridge. Larger or already-revoked blobs fall back silently to the browser.
- **Service Worker virtual download bypass**: Automatically lets browser Service Worker-decrypted virtual download URLs (such as Telegram Web `/k/d/`, `/a/download/`, and `/z/download/` endpoints) complete inside the browser so MTProto-encrypted files are not handed off as unauthenticated HTTP `302` links.
- **Universal media stream detection (`webRequest`)**: Passively detects playing HLS (`.m3u8`), DASH (`.mpd`), progressive `.mp4`/`.webm` streams, and external subtitle tracks (`.vtt`/`.srt`/`.ass`) across streaming sites (including embedded players like Plyr/Video.js/hls.js), captures their `Referer` and `Origin` headers, displays a numeric toolbar badge, persists per-tab detected streams in `chrome.storage.session` across MV3 worker restarts, collapses subordinate video-only/audio-only child playlists beneath their captured master manifest, and lists them under **Detected media** in the popup. *(Unencrypted streams only — Widevine/PlayReady DRM is never bypassed.)*
- **BitTorrent `.torrent` & `magnet:` handoff**: Automatically intercepts `.torrent` file downloads (including extensionless `.torrent` URLs and `application/x-bittorrent` responses, bypassing the minimum file-size threshold since `.torrent` metadata files are tiny), intercepts left-clicks on `magnet:` links (`magnet.js`, with silent OS fallback if PhierDL is closed), and supports right-clicking `magnet:` links (`Download with PhierDL`), always opening PhierDL's confirm dialog with instant file selection.
- **Smart right-click & tab handoff**: Right-clicking a playing video (or clicking **Download current tab** in the popup) sends the canonical page URL on major extractor sites (YouTube, Facebook, TikTok, Instagram, X, etc., attaching parent-domain cookies for short links like `fb.watch`, `youtu.be`, `redd.it`, `vm.tiktok.com`) or hands off the top detected video stream on general streaming sites—always opening PhierDL's Confirm/Media dialog instead of silently saving HTML pages.
- Browser downloads are only cancelled after PhierDL confirms acceptance (`201 Created` or `202 Accepted`).
- If PhierDL is closed, unreachable, or rejects the handoff, the browser continues the download normally with zero interruption.
- After updating the extension, click **Reload** in `chrome://extensions` / `edge://extensions` (or `brave://extensions`) and refresh open tabs so the `"scripting"` and `"webRequest"` permissions register.
