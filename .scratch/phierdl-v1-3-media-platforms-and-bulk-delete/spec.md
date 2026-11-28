# PhierDL v1.3 — Cross-Platform Media Reliability & Multi-Select Delete

Status: resolved

## Problem Statement

1. **Facebook Reels, Watch, and vertical social videos fail with `"Requested format is not available"`**: Choosing a resolution-capped preset such as `1080p (MP4)` on a portrait video (such as a `1080×1920` Facebook Reel, Instagram Reel, TikTok, or YouTube Short) or on streams whose extractor omits explicit `height` metadata (`hd`/`sd`) rejects every stream because the current format selector filters strictly on `height<=N` with no fallback. Format probing similarly evaluates raw `height` rather than the shorter video dimension.
2. **Cross-platform cookie, header, and short-link gaps**: Only YouTube cookies are scoped to parent domains with subdomain sharing; all other platforms write exact-host cookies that fail across redirects and subdomains (for example `fb.watch`, `m.facebook.com`, `web.facebook.com`, `i.instagram.com`, `api.x.com`, `gql.twitch.tv`, `player.vimeo.com`). Browser handoffs from short links (`fb.watch`, `youtu.be`, `redd.it`, `vm.tiktok.com`) miss the logged-in parent domain's cookies, desktop Chrome headers are forwarded to non-YouTube extractors where they can conflict with extractor APIs, several mainstream media hosts are omitted from auto-detection, and pasted login-walled URLs surface cryptic extractor errors without telling the user how to supply session cookies via the companion extension.
3. **No multi-select delete in the download list**: Users can only delete downloads one row at a time or clear all completed items at once. Selecting specific failed, cancelled, or unwanted transfers to delete together is not possible.

## Solution

1. **Portrait-safe, fallback-resilient media probing & format selection**: Switch media downloads to a single resilient format selector (`bv*+ba/b`) paired with `yt-dlp`'s resolution-aware sort order (`-S "res:1080,ext:mp4:m4a"` for capped presets and `-S "ext:mp4:m4a"` for Best MP4), and compute probed video resolution from the shorter edge (`min(width, height)`) when both dimensions are reported. Portrait `1080×1920` Reels/Shorts/TikToks and missing-height `hd`/`sd` streams download reliably without format-not-available dead ends while still honoring MP4/M4A preference and resolution caps.
2. **Cross-platform cookie scoping, extractor-safe headers, expanded hosts & auth guidance**:
   - Scope temporary Netscape cookie jars to parent domains (`include_subdomains = TRUE`) for multi-subdomain media platforms (`.facebook.com`, `.instagram.com`, `.tiktok.com`, `.x.com`, `.twitter.com`, `.reddit.com`, `.twitch.tv`, `.vimeo.com`, `.bilibili.com`, `.youtube.com`).
   - Stop overriding `User-Agent` and `Referer` via `--add-header` on known media platforms so `yt-dlp` uses each extractor's native client headers.
   - Update the browser extension to collect parent-domain cookies when handing off known short links (`fb.watch` → `facebook.com`, `youtu.be` → `youtube.com`, `redd.it` → `reddit.com`, `vm.tiktok.com` / `vt.tiktok.com` → `tiktok.com`).
   - Expand auto-detected media site hosts in both backend and frontend to include `fb.gg`, `threads.net`, `threads.com`, `kick.com`, `pinterest.com`, `pin.it`, `linkedin.com`, `b23.tv`, `loom.com`, and `odysee.com`.
   - Broaden auth-required error detection for Facebook, Instagram, TikTok, and X login messages, appending a clear actionable hint instructing the user to open the page in their browser and send it through the PhierDL extension when no cookies were attached.
3. **Direct multi-select delete**:
   - Place subtle checkboxes on every download row (supporting individual toggle and `Shift+click` range selection) while preserving single-click on the row body to open the Inspector drawer.
   - Add a **Select all** control in the list filter strip and swap in a compact contextual selection bar (`N selected · Clear · Delete selected`) whenever one or more rows are checked.
   - Extend the Remove confirmation dialog to support bulk deletion, displaying the item count, noting any active transfers that will be cancelled and cleaned up, and offering a single *"Also delete N files from disk"* checkbox when at least one selected item has an existing completed file on disk. Pressing `Delete` when items are checked opens bulk removal.

## User Stories

### Facebook & Cross-Platform Media Downloads

1. As a user downloading a portrait Facebook Reel (`1080×1920`) with the `1080p (MP4)` preset selected, I want PhierDL to recognize the video as 1080p and download it cleanly instead of failing with `Requested format is not available`.
2. As a user downloading a Facebook Watch video or Reel whose formats expose `hd`/`sd` without numeric `height` metadata, I want PhierDL to gracefully pick the best available compatible stream instead of aborting on a missing height field.
3. As a user downloading portrait videos from TikTok, Instagram Reels, YouTube Shorts, or X, I want resolution-capped presets (`1080p`, `720p`, `480p`) to cap by effective resolution (`min(width, height)`) so vertical HD clips are neither rejected nor misclassified as 1920p.
4. As a user choosing `Best Video (MP4)` on any supported site, I want PhierDL to prefer MP4 video + M4A audio and fall back to any best video/audio pair or single muxed stream when MP4 is absent, merging cleanly to MP4.
5. As a user handing off a Facebook Watch, Facebook Reel, `fb.watch`, or `facebook.com/share/r/...` link from my logged-in browser via the PhierDL extension, I want my `.facebook.com` session cookies scoped across subdomains so `yt-dlp` can follow redirects and authenticate GraphQL/mobile endpoints reliably.
6. As a user handing off a short link (`fb.watch`, `youtu.be`, `redd.it`, `vm.tiktok.com`, `vt.tiktok.com`) from the browser extension, I want the extension to attach cookies from the corresponding parent platform domain so logged-in or restricted videos work without manually expanding the URL first.
7. As a user downloading from Instagram, TikTok, X/Twitter, Reddit, Twitch, Vimeo, or Bilibili via browser handoff, I want cookies scoped to each platform's parent domain with subdomain sharing so API and player subdomains receive valid auth state.
8. As a user downloading from any known media platform, I want PhierDL to let `yt-dlp` send its own extractor-tuned `User-Agent` and `Referer` headers rather than forcing desktop browser headers that trigger extractor blocks or format mismatches.
9. As a user pasting or dropping links from `fb.gg`, Threads (`threads.net` / `threads.com`), Kick, Pinterest (`pinterest.com` / `pin.it`), LinkedIn, Bilibili short links (`b23.tv`), Loom, or Odysee, I want PhierDL to automatically recognize them as media URLs and open the Media Format Picker without needing to click **Probe as media**.
10. As a user pasting a private, friends-only, or login-walled Facebook, Instagram, TikTok, or X link directly into the desktop app without browser cookies, I want the resulting failure message to clearly suggest opening the page in my browser and sending it via the PhierDL companion extension, so I immediately know how to unlock it.
11. As a YouTube user, I want PhierDL to preserve its cookie-free primary attempt with automatic JS-runtime detection and auth-error cookie retry, so YouTube SABR format handling never regresses.

### Multi-Select Delete

12. As a user managing a long download list, I want a checkbox on each download row so I can select specific items to delete without switching into a separate mode.
13. As a user inspecting a download, I want clicking the row body to continue opening or toggling the Inspector drawer without toggling the row's selection checkbox, and clicking the checkbox to never unexpectedly hijack the Inspector.
14. As a user selecting several consecutive rows, I want `Shift+click` on a row checkbox to select the contiguous range between my last toggled row and the clicked row, matching standard desktop list behavior.
15. As a user clearing a filtered slice of downloads (such as all failed transfers or all media transfers in a category), I want a **Select all** checkbox in the filter bar that selects or deselects all currently visible downloads (showing an indeterminate state when only some visible items are checked).
16. As a user with one or more items checked, I want the filter strip to present a clear selection summary (`N selected`), a **Clear** button to deselect all, and a **Delete selected** button so bulk removal is immediately accessible without cluttering the list when nothing is selected.
17. As a keyboard-first user with one or more items checked, I want pressing `Delete` (when not typing in a field or dialog) to open the bulk removal dialog for the checked items, and pressing `Escape` when no modal is open to clear the current selection.
18. As a user confirming a bulk deletion of completed downloads, I want a single *"Also delete N files from disk"* checkbox (shown only when at least one selected item has an existing completed file on disk) defaulting to unchecked so I can safely choose between history-only cleanup and disk deletion.
19. As a user whose selection includes one or more active or queued transfers, I want the bulk confirmation dialog to warn me how many active transfers will be cancelled before removing them and cleaning up their partial files, so no active transfer is cancelled silently.
20. As a user navigating between views, filtering the list, or removing items, I want stale checked IDs for removed downloads to be automatically pruned and selections scoped cleanly so I never accidentally delete hidden items from another view.

## Implementation Decisions

- **Format selection & sorting contract**: Update the media preset definitions so video presets emit a universal fallback format selector (`bv*+ba/b`) alongside an explicit `yt-dlp` format-sort specification (`-S`): `ext:mp4:m4a` for `BestMp4` and `res:<cap>,ext:mp4:m4a` for `Video1080p` (`1080`), `Video720p` (`720`), and `Video480p` (`480`). Audio-only presets continue using `bestaudio/best` with audio extraction (`-x --audio-format <ext>`).
- **Effective resolution probing**: Extend the raw `yt-dlp` probe format deserialization to read `width` in addition to `height`. Compute each video format's effective resolution as `min(width, height)` when both dimensions are present, falling back to `height` when `width` is absent. Use this effective resolution both for filtering which resolution presets are offered and for estimating per-preset file sizes.
- **Multi-subdomain cookie jar scoping**: Replace the YouTube-only branch in temporary Netscape cookie jar generation with a table of multi-subdomain media platforms mapping host suffixes and known short-link hosts (`fb.watch`, `fb.gg` → `.facebook.com`; `youtu.be` → `.youtube.com`; `redd.it` → `.reddit.com`; `b23.tv` → `.bilibili.com`; plus `.instagram.com`, `.tiktok.com`, `.x.com`, `.twitter.com`, `.twitch.tv`, `.vimeo.com`) to parent-domain entries with `include_subdomains = TRUE`. All unrecognized hosts retain strict exact-host (`FALSE`) scoping so credentials never leak across unrelated origins.
- **Extractor-safe headers**: Skip forwarding `--add-header` (`User-Agent`, `Referer`, etc.) whenever a target URL is recognized as a known media site (generalizing the existing YouTube guard), while keeping custom header forwarding intact for arbitrary generic URLs probed via **Probe as media**.
- **Auth-required error detection & actionable hint**: Expand auth-error keyword matching to cover Facebook, Instagram, TikTok, and X login-wall phrases (`registered users`, `logged in`, `not logged-in`, `cookies are needed`, `authentication required`, `login`, `only available for`, `cannot parse data`). When a probe or download fails with an auth-required error and no cookies were supplied in request headers, enrich the surfaced error message with a concise hint directing the user to send the tab from the PhierDL browser extension while signed in. Keep YouTube's cookie-free primary path and auth-cookie retry unchanged.
- **Expanded media host detection**: Synchronize the expanded `MEDIA_SITE_HOSTS` list across the Rust engine and TypeScript frontend so both auto-detect `facebook.com`, `fb.watch`, `fb.gg`, `threads.net`, `threads.com`, `kick.com`, `pinterest.com`, `pin.it`, `linkedin.com`, `b23.tv`, `loom.com`, and `odysee.com` alongside all existing hosts.
- **Extension short-link parent cookie resolution**: Add a pure helper in the extension filter module that returns the ordered list of cookie lookup URLs for a target URL (the target URL itself plus the canonical parent origin for known short links such as `fb.watch` → `https://www.facebook.com/`, `youtu.be` → `https://www.youtube.com/`, `redd.it` → `https://www.reddit.com/`, `vm.tiktok.com` / `vt.tiktok.com` → `https://www.tiktok.com/`). Use it in the extension background script when assembling the deduplicated `Cookie` header for handoffs.
- **Frontend multi-select state & UX**:
  - Track `checkedIds: Set<string>` and a `lastCheckedIdRef` anchor in the root desktop shell, pruning any IDs no longer present in the currently visible filtered download list when filters/views change or removals complete so hidden downloads are never deleted unintentionally.
  - Extend the download list component with a compact checkbox column on each row (clicking the checkbox stops propagation so row inspection stays independent; `Shift+click` selects the contiguous range in visible order).
  - Extend the list filter strip with a **Select all** tri-state checkbox (`checked` / `indeterminate` / unchecked for visible items) and, when `checkedCount > 0`, render a contextual selection bar displaying `N selected`, **Clear**, and **Delete selected**.
  - Generalize the Remove confirmation dialog to accept an array of one or more `DownloadRecord` items (`downloads: DownloadRecord[]`), preserving single-item phrasing when `length === 1` and switching to bulk phrasing when `length > 1` (showing disk-file deletion count when any item has an existing file on disk and an explicit cancellation warning when any item is active/queued/probing/verifying).
  - Execute bulk deletion via `Promise.allSettled` over existing per-item removal IPC (keeping backend IPC surface unchanged and zero new commands/dependencies), pruning succeeded IDs and reporting the first error if any item fails.
  - Update keyboard shortcuts handling (and the Keyboard Shortcuts reference modal) so `Delete` opens bulk removal when rows are checked, and `Escape` clears checked selection when no modal is open.

## Testing Decisions

- **Testing philosophy**: Test user-observable behavior at the highest existing integration seams with deterministic offline stubs and mocked IPC—avoid testing private internal helpers where public module boundaries or full-app flows cover them.
- **Seam 1 — Rust media engine integration suite (existing)**:
  - Verify portrait (`1080×1920`) and missing-height (`hd`/`sd`) probe JSON parsing computes effective resolution via `min(width, height)` and exposes `1080p (MP4)` appropriately.
  - Verify `build_download_args` emits `-f bv*+ba/b` and `-S res:1080,ext:mp4:m4a` (and `-S ext:mp4:m4a` for `BestMp4`) and omits browser `--add-header` overrides for Facebook/Instagram/TikTok/YouTube while preserving them for generic URLs.
  - Verify newly added hosts (`fb.gg`, `threads.net`, `kick.com`, `pin.it`, `b23.tv`, `loom.com`, etc.) are detected by `is_media_site_url`.
  - Verify Facebook/short-link (`fb.watch`) cookie jar scoping writes `.facebook.com` with `TRUE` subdomain flag, and verify auth-required errors without cookies include the browser-extension handoff hint.
- **Seam 2 — Frontend React App integration suite (existing)**:
  - Verify checking individual rows, `Shift+click` range selection, and **Select all** / **Clear** in the list filter bar without disrupting Inspector selection on row click.
  - Verify clicking **Delete selected** (and pressing `Delete` with items checked) opens the bulk Remove dialog with accurate item count, active-transfer cancellation notice, and optional disk-file deletion toggle, calling `removeDownload` for each checked item and clearing removed rows from state.
  - Verify switching navigation views or filters clears out-of-view selections so hidden items cannot be deleted accidentally.
- **Seam 3 — Browser extension filter unit suite (existing)**:
  - Verify short-link parent-domain cookie URL resolution returns parent platform URLs for `fb.watch`, `youtu.be`, `redd.it`, and `vm.tiktok.com` / `vt.tiktok.com`, and returns only the original URL for regular links.

## Out of Scope

- Adding `--cookies-from-browser` Settings UI or reading encrypted Chromium/Edge profile databases directly from disk (Windows Chrome/Edge v127+ App-Bound Encryption makes this unreliable compared to the browser extension).
- Bulk pause, resume, retry, or move-to-queue actions (only multi-select delete is requested in this iteration; can reuse the selection foundation later if desired).
- New backend batch-delete Tauri IPC commands (existing per-item `remove_download` handles history removal, active transfer cancellation, `.part` cleanup, and optional disk deletion cleanly).
- MSI / NSIS installer packaging.

## Further Notes

- Existing browser extension installations must click **Reload** in `chrome://extensions` or `edge://extensions` after updating to pick up the short-link parent-domain cookie lookup.
- Keeping `target/release/phierdl-desktop.exe` closed before rebuilding the standalone release binary avoids Windows file-lock errors.
