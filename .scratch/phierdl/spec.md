# PhierDL — Cross-Platform Desktop Download Manager

Status: ready-for-agent

## Problem Statement

Users who regularly download large or numerous files across the web rely on built-in browser downloaders that use single-connection transfers, break silently on flaky networks, lose progress when signed download links expire, lack structured queue scheduling or bandwidth controls, scatter files into an unorganized Downloads folder, and provide no built-in file integrity verification. Existing third-party desktop download managers are frequently Windows-only, closed-source, bloated with dated UI chrome, or heavy on system resources.

Users need a lightweight, fast, cross-platform desktop download manager with a reliable native engine and a calm, distraction-free interface that handles multi-connection acceleration, resilient recovery, organization, and browser handoff without getting in the way.

## Solution

PhierDL is a cross-platform desktop download manager built on a custom Rust async download engine, a thin Tauri v2 desktop shell, SQLite persistence, a minimalist React + TypeScript interface faithful to the Geist monochrome design language, and an optional Manifest V3 browser companion extension.

The Rust engine saturates available bandwidth through multi-connection HTTP/HTTPS range downloads with dynamic work-stealing, writing directly into a single pre-allocated partial file and checkpointing progress to SQLite so transfers survive pauses, drops, crashes, and even expired signed URLs. Users manage transfers through named queues, schedules, live-adjustable global and per-download speed limits, extension-based auto-categorization, streaming checksum verification, quiet clipboard URL detection, browser handoff, system tray controls, and native desktop notifications. The interface defaults to a stark near-white monochrome canvas with 1px hairlines, tabular monospace telemetry, and a live hairline-segmented chunk progress visualization, while allowing Light/Dark/System modes and restrained accent customization in Settings.

## User Stories

### Core Download Engine & Transfers

1. As a user, I want to add a download by pasting an HTTP or HTTPS URL with an optional custom filename, destination folder, and request headers, so that I can start transfers with exact control over where and how files are saved.
2. As a user, I want PhierDL to probe the target URL before starting (resolving redirects, filename from `Content-Disposition` or URL path, total size, `Accept-Ranges`, `ETag`, and `Last-Modified`), so that I see accurate metadata before bytes hit disk.
3. As a user, I want downloads from servers supporting HTTP Range requests to split across multiple concurrent connections (default 8, configurable 1–16), so that I can saturate my connection speed.
4. As a user, I want idle download workers to dynamically split the largest remaining active segment (when more than 1 MB remains), so that slow tail segments do not bottleneck completion.
5. As a user, I want downloads from servers that do not support Range requests or omit `Content-Length` to automatically fall back to a reliable single-stream transfer, so that every valid HTTP/HTTPS link downloads cleanly.
6. As a user, I want all multi-connection segments to write directly into a single pre-allocated temporary `.phierdl.part` file using positional writes and atomically rename on completion, so that I avoid double disk usage and long merge stalls on large files.
7. As a user, I want to pause any active download cleanly and resume it later without losing progress, so that I can free bandwidth or restart my computer safely.
8. As a user, I want to cancel a download with the option to delete its partial file or keep it, so that aborted transfers do not leave orphaned clutter on disk.
9. As a user, I want to retry a failed download or restart a completed/corrupted download from scratch, so that I can recover from any error state in one action.
10. As a user, I want PhierDL to gracefully handle servers that reject multiple simultaneous connections (such as 429 or 503 responses per worker) by scaling down worker count for that download, so that strict hosts still complete successfully.

### Intelligent Recovery & Persistence

11. As a user, I want transient network errors, timeouts, and retryable server errors (5xx, 429) to automatically retry with jittered exponential backoff up to a configurable limit, so that brief connection blips do not require manual intervention.
12. As a user, I want segment byte offsets to checkpoint periodically to SQLite (roughly every 500ms and immediately on pause or app shutdown), so that an unexpected power loss or crash loses at most a fraction of a second of progress.
13. As a user, I want PhierDL to validate `ETag`, `Last-Modified`, and `Content-Length` when resuming a paused or interrupted transfer, so that if the remote file changed I am warned and offered a clean restart instead of ending up with a silently corrupted file.
14. As a user, I want a download that fails with HTTP 401, 403, or 410 (expired signed link) to enter a `NeedsRefresh` state while preserving all already-downloaded bytes, so that I can supply a fresh URL or updated headers/cookies and finish the remaining bytes without starting over.
15. As a user, I want incomplete transfers that were active when PhierDL exited to restore safely on next launch (either paused or auto-resumed per my preference), so that nothing disappears across restarts.

### Queues, Concurrency & Scheduling

16. As a user, I want downloads to run within a built-in `Default` queue with a configurable concurrency limit (default 3 active downloads), so that adding twenty links does not overwhelm my network or disk.
17. As a user, I want to create, rename, configure, and delete additional named queues (for example, `Overnight` or `Work`), so that I can group downloads with separate concurrency rules and schedules.
18. As a user, I want to move downloads between queues and reorder queued downloads by priority, so that urgent files finish first.
19. As a user, I want to attach an optional time schedule (start time, stop time, and recurring days of the week) to any queue, so that large downloads automatically run during off-peak hours and pause when the window ends.
20. As a user, I want to manually start, pause, or stop an entire queue with one action, so that I can override a schedule whenever needed.

### Speed Limiting & Bandwidth Control

21. As a user, I want to set a global download speed limit in bytes/KB/MB per second and toggle it on or off live without pausing active downloads, so that I can keep video calls and browsing responsive.
22. As a user, I want to set an optional per-download speed cap in addition to the global limit, so that one transfer does not starve others.
23. As a user, I want speed limiting to enforce smooth throughput across all active segments using a token-bucket limiter, so that bandwidth usage stays steady rather than spiking.

### Automatic File Categorization, Duplicates & History

24. As a user, I want completed downloads to be automatically categorized by file extension into configurable categories (`Documents`, `Archives`, `Video`, `Audio`, `Software`, `Images`, `Other`) and routed to corresponding category subfolders under my default download directory, so that my files stay organized automatically.
25. As a user, I want to customize category extension rules and destination directories in Settings, and override the destination folder for any individual download, so that the layout fits my personal workflow.
26. As a user, I want configurable duplicate-filename handling — defaulting to automatic renaming (`file (1).ext`), with Settings options for Overwrite or Prompt — so that downloading a file with an existing name never unexpectedly destroys an earlier file.
27. As a user, I want a searchable, filterable download history persisted in SQLite (filter by status, category, queue, and text query on filename or URL), so that I can find past downloads quickly.
28. As a user, I want quick actions on completed items to open the file, reveal it in the OS file manager, copy its source URL, verify its checksum, or remove it from history (with or without deleting the file on disk), so that managing finished downloads takes a single click.
29. As a user, I want PhierDL to detect if a completed file was moved or deleted externally and reflect that clearly without crashing, so that history stays honest.

### File Integrity Verification

30. As a user, I want to optionally paste an expected checksum (with algorithm auto-detected by length or selected manually among SHA-256, SHA-512, MD5, and SHA-1) when adding or inspecting a download, so that PhierDL automatically verifies the file upon completion.
31. As a user, I want PhierDL to honor standard server integrity headers (`Digest` / `Content-MD5`) when present, so that integrity checks happen automatically whenever the host provides a hash.
32. As a user, I want checksum calculation to stream the file asynchronously in chunks without loading large files into memory, displaying a clear Verified / Mismatch / Unverified status in the inspector, so that multi-gigabyte ISOs verify smoothly without freezing the UI.
33. As a user, I want to trigger on-demand checksum calculation for any completed download in the inspector and copy the resulting digest with one click, so that I can compare against hashes published elsewhere.

### Clipboard Monitoring & Browser Integration

34. As a user, I want optional clipboard monitoring (toggleable in Settings) that detects newly copied HTTP/HTTPS URLs matching downloadable file patterns and surfaces a quiet, deduplicated in-app banner or desktop notification without stealing window focus, so that I can capture links quickly without disruptive modal popups.
35. As a user, I want to install a lightweight Manifest V3 browser companion extension (Chrome, Edge, Brave, Firefox) that pairs with PhierDL using a generated local authentication token, so that browser downloads can be handed off securely without OS registry hacks.
36. As a user, I want the browser extension to intercept browser downloads (configurable minimum size threshold and domain/extension filters) and provide a context-menu "Download with PhierDL" action, forwarding the URL, suggested filename, cookies, `Referer`, and `User-Agent` to PhierDL, so that authenticated downloads work seamlessly.
37. As a user, I want the browser extension to silently fall back to the browser's built-in downloader whenever PhierDL is not running or declines the handoff, so that my browsing is never broken.
38. As a user, I want to view, copy, and regenerate the local API pairing token and configure the loopback port in Settings, so that I stay in control of local access security.

### System Tray & Desktop Notifications

39. As a user, I want closing the main PhierDL window to minimize the application to the system tray (configurable in Settings to quit instead), so that background downloads and browser handoff stay active unobtrusively.
40. As a user, I want the system tray menu to expose Show/Hide Window, Pause All, Resume All, Quick Speed Limit toggle, and Quit, so that I can control downloads without opening the full app.
41. As a user, I want native desktop notifications for download completion, download failure, `NeedsRefresh` link expiry, and queue completion (individually toggleable in Settings), so that I am informed while working in other apps.

### Minimalist UI, Telemetry & Theme Customization

42. As a user, I want the interface to follow the Geist monochrome aesthetic from `DESIGN.md` by default — near-white canvas (`#fafafa`), pure white elevated surfaces (`#ffffff`), `#171717` ink, `1px #ebebeb` hairlines, 6px square app controls, Geist Sans headings, and Geist Mono `tabular-nums` metrics — so that the app feels exact, quiet, and readable during long sessions.
43. As a user, I want a 2-pane desktop shell with a fixed left sidebar (status views, queues, categories, Settings, and compact live aggregate speed readout) and a fluid main download list with clean toolbar controls (Add Download, Search, Pause All/Resume All, Speed Limit toggle), so that I can scan and act on transfers immediately.
44. As a user, I want an Inspector drawer for the selected download displaying a live hairline-segmented multi-connection progress bar (each segment filling proportionally in real time), per-connection speed/state, file path, source URL, link-refresh input when needed, and checksum verifier, so that I have deep visibility without cluttering the main list.
45. As a user, I want to switch between Light (default monochrome), Dark (inverted neutral graphite monochrome), and System theme modes in Settings, and pick an Accent Color (default Monochrome Ink, plus curated presets and custom hex) applied strictly to active progress bars, selected states, and focus rings, so that I can personalize the app without breaking its minimalist restraint.
46. As a user, I want full keyboard navigation across the download list, toolbar actions, dialogs, and inspector (including shortcuts like `Ctrl/Cmd+N` for New Download, `Ctrl/Cmd+F` for Search, `Space` to Pause/Resume selected, `Delete` to remove, and `Escape` to close drawers/modals) with visible focus rings, so that power users can operate PhierDL without touching the mouse.

## Implementation Decisions

### Workspace & Architectural Boundaries

- **Two-crate Rust workspace + frontend + browser extension**:
  - **Engine crate (`phierdl-engine`)**: Pure Rust library owning HTTP/HTTPS networking, multi-segment orchestration, positional file I/O, token-bucket rate limiting, queue scheduling, retry/recovery, auto-categorization, streaming checksum verification, event broadcasting, and SQLite persistence. Has zero dependency on Tauri or GUI crates so it compiles and tests independently.
  - **Desktop shell crate (Tauri v2)**: Thin host wiring `phierdl-engine` to Tauri IPC commands and event streaming, OS system tray, native desktop notifications, OS file-open/reveal dialogs, clipboard monitoring, and the authenticated loopback HTTP bridge for browser handoff.
  - **Frontend app**: Vite + React 19 + strict TypeScript + Tailwind CSS v4 + Lucide icons, managed with `pnpm`. Communicates with the backend exclusively through a single typed IPC client module. No direct SQLite or filesystem calls from the frontend.
  - **Browser companion extension**: Lightweight Manifest V3 extension supporting Chromium-based browsers and Firefox, talking to the desktop shell's loopback HTTP bridge over `127.0.0.1` with bearer-token authentication and automatic fallback to native browser downloads when unreachable.

### Download Engine Design (Rust Async & Ownership)

- **Runtime & concurrency**: Tokio async runtime with structured concurrency (`JoinSet` for per-download segment workers, `CancellationToken` per download and per segment for clean pause/cancel, `Semaphore` per queue for concurrency control, and bounded `mpsc`/`broadcast` channels for commands and telemetry). Never hold mutex locks across `.await` points; never block Tokio worker threads with synchronous I/O.
- **Error taxonomy**: Typed `thiserror` error hierarchy inside the engine crate distinguishing transient network/5xx errors (retryable), rate-limit/worker-rejection errors (scale down workers + backoff), auth/expiry errors (`401`/`403`/`410` -> `NeedsRefresh`), remote-file-changed errors (`ETag`/`Last-Modified`/`Content-Length` mismatch), filesystem/disk-space errors, integrity-mismatch errors, and invalid-input errors. No `unwrap()`/`expect()` in production paths.
- **Explicit download state machine**: Every download transitions strictly across defined states: `Queued`, `Probing`, `Downloading`, `Paused`, `NeedsRefresh`, `Verifying`, `Completed`, `Failed`, and `Cancelled`. Invalid state transitions are rejected explicitly.
- **Multi-connection segmenting & dynamic work-stealing**:
  - Probe request inspects final redirect URL, `Content-Disposition` filename, `Content-Length`, `Accept-Ranges`, `ETag`, `Last-Modified`, and `Digest`/`Content-MD5`.
  - When `Accept-Ranges: bytes` and a known `Content-Length` above a minimum split threshold (e.g., 2 MB) are present, split into up to N segments (default 8, configurable 1–16).
  - When a worker finishes its segment early, the coordinator checks the largest remaining active segment; if its remaining unread byte count exceeds 1 MB, its end offset is shrunk atomically at the midpoint and the idle worker steals the upper half.
  - If Range is unsupported or size is unknown, run a single-stream transfer cleanly without work-stealing.
- **Single-file positional I/O**:
  - Pre-allocate `<final-name>.phierdl.part` (reserving space where supported) and write segment chunks directly at their byte offsets via positional file writes on blocking I/O tasks (or dedicated buffered writers per segment), avoiding N separate part files and eliminating post-download merge copies.
  - On completion of all segments (and optional checksum verification), atomically rename `.phierdl.part` to the resolved final filename (applying the configured duplicate policy: auto-rename, overwrite, or prompt).
- **Speed limiting**:
  - Shared async token-bucket rate limiter supporting live reconfiguration without interrupting active streams.
  - Each segment worker acquires byte permits from both the global limiter (when enabled) and its per-download limiter (when set) before committing reads, producing smooth, non-bursty throttling.
- **Recovery & checkpointing**:
  - Segment progress (`downloaded_bytes` per segment) is flushed to SQLite every ~500ms while active and synchronously on pause, failure, `NeedsRefresh`, or graceful shutdown.
  - Resuming re-probes the server and checks `ETag` / `Last-Modified` / `Content-Length`; mismatches transition to a conflict/warning state rather than corrupting the `.phierdl.part` file.
  - Updating a `NeedsRefresh` download's URL and/or request headers (Cookies, Authorization, Referer, User-Agent) preserves existing segments and resumes from their persisted offsets.
- **Telemetry emission**:
  - Engine aggregates per-download and per-segment speed (exponential moving average), downloaded bytes, ETA, and segment progress into throttled snapshot/delta events (e.g., 4–5 Hz while active, immediate on state transitions) so the Tauri IPC bridge and React UI stay smooth at low CPU.

### Persistence (SQLite)

- **Driver & ownership**: Bundled `rusqlite` in WAL mode with `foreign_keys = ON`, owned exclusively by `phierdl-engine` behind a dedicated single-threaded DB actor communicating over channels (keeping SQLite off Tokio async worker threads and eliminating lock contention).
- **Embedded versioned migrations**: Forward-only SQL migrations embedded in the engine crate and applied atomically on startup.
- **Core relational schema**:
  - `queues`: id, name, max_concurrent, schedule_enabled, schedule_start_time, schedule_stop_time, schedule_days_mask, is_default, created_at.
  - `categories`: id, name, extensions_json, destination_dir, is_builtin, sort_order.
  - `downloads`: id, url, final_url, filename, destination_dir, temp_path, final_path, total_bytes, downloaded_bytes, status, error_code, error_message, queue_id, queue_position, category_id, max_connections, speed_limit_bps, headers_json (cookies/referer/user-agent/custom headers), etag, last_modified, accepts_ranges, expected_checksum_algo, expected_checksum_hex, computed_checksum_algo, computed_checksum_hex, checksum_status, retry_count, created_at, updated_at, completed_at.
  - `segments`: id, download_id, index_num, start_byte, end_byte, current_byte, status.
  - `settings`: key-value table storing default download directory, default connection count, global speed limit & enabled flag, duplicate policy, auto-categorize toggle, clipboard monitor toggle, close-to-tray toggle, notification toggles, theme mode (`light` | `dark` | `system`), accent color token/hex, loopback API port, and loopback auth token.

### Loopback HTTP Bridge & Browser Extension

- **Local bridge**: Bound strictly to `127.0.0.1:<port>` (default configurable port, e.g., `47832`) inside the Tauri desktop shell.
- **Authentication & safety**: Every mutating or read endpoint requires an `Authorization: Bearer <token>` header matching the locally generated cryptographically random token stored in SQLite settings (plus a minimal unauthenticated `/health` probe returning only `{ ok: true, version }` so the extension can detect whether PhierDL is running). CORS restricted to extension origins; never binds to `0.0.0.0`.
- **Bridge endpoints**:
  - `GET /health`: liveness check for graceful browser fallback.
  - `POST /api/v1/downloads`: accepts URL, optional suggested filename, cookies, `Referer`, `User-Agent`, optional checksum, and target queue; returns download ID and status.
  - `POST /api/v1/downloads/:id/refresh`: allows the extension (or user) to push a refreshed URL + headers for a `NeedsRefresh` download.
- **MV3 Extension**: Listens to browser download events (`downloads.onCreated`) when enabled and matching size/extension/domain rules, checks `/health`, hands off via `POST /api/v1/downloads`, and cancels the browser's duplicate download only after PhierDL confirms acceptance; otherwise lets the browser proceed uninterrupted. Also adds a right-click context menu item for links/media and a minimal popup to toggle interception and configure port/token.

### UI/UX & Design System (`DESIGN.md` + `unslop`)

- **Aesthetic direction**:
  - **Product**: Native multi-connection desktop download manager for technical and everyday users.
  - **Character**: Calm, exact, instrument-grade.
  - **World**: Technical spec sheet and precision network telemetry — stark monochrome ink on paper-light canvas (or inverted graphite in dark mode).
  - **Signature visual anchor**: A crisp hairline-segmented live multi-connection progress bar in the Inspector (and compact inline bar in table rows) showing each active segment filling in real time with `tabular-nums` Geist Mono speeds and offsets.
- **Strict `DESIGN.md` token adherence**:
  - Light default tokens: canvas `#fafafa`, elevated surface `#ffffff`, subtle inset well `#f2f2f2`, 1px hairline border `#ebebeb`, text ladder `#171717` (ink) -> `#4d4d4d` (body) -> `#8f8f8f` (mute) -> `#a1a1a1` (faint), semantic error `#ee0000`, warning `#f5a623`.
  - Dark mode tokens: inverted neutral graphite ramp (no blue/purple cast), preserving the exact same 4-tier text ladder and subtle hairline borders (6–10% opacity ink).
  - Accent system: CSS custom properties defaulting to monochrome ink (`#171717` light / `#ededed` dark), with curated presets (including Vercel Blue `#0070f3` and muted tones) and custom hex validation ensuring readable contrast (>= 4.5:1 for text on accent). Accent applies solely to active progress fills, selected navigation/row indicators, and keyboard focus rings — never large chrome fills, glows, or hue gradients.
  - Typography: Geist Sans (400 body, 500 buttons/labels, 600 headings with tight negative display tracking) + Geist Mono (400/500 for speeds, byte sizes, ETAs, hashes, URLs, and subtle technical metadata with `tabular-nums`). Sentence case across UI labels; no bold-700+ weights, no italics, no exclamation marks, no emojis.
  - Geometry & spacing: Strict 4px grid; tight `6px` square radius for app buttons and inputs (`button-primary-sm`, `button-ghost-sm`, `text-input`), `12px` for cards/panels, circular icon buttons where appropriate. Flat 1px hairlines by default; whisper shadow only on floating popovers/modals.
  - Icons: Lucide exclusively at uniform 16px size and 1.5px stroke, inheriting their text role color.
  - Motion: Purposeful, sparse CSS transitions naming explicit properties (`transition-colors`, `transition-[transform,opacity]`); zero looping animations on idle states, zero `transition-all`.

### Module-by-Module Development Phases

1. **Phase 1 — Workspace Scaffold & Core Engine Foundation**: Initialize Cargo workspace (`phierdl-engine` + Tauri v2 shell), Vite + React 19 + strict TypeScript + Tailwind v4 frontend, SQLite schema/migrations & DB actor, typed error hierarchy, download state machine, and single-stream + multi-connection HTTP/HTTPS downloader with positional `.phierdl.part` writes and dynamic work-stealing.
2. **Phase 2 — Resilience, Speed Control, Queues & Organization**: Implement periodic checkpointing, `ETag`/`Last-Modified` resume validation, jittered exponential backoff retries, `NeedsRefresh` link swap, live global/per-download token-bucket rate limiter, named queues with concurrency and time-window scheduler, extension-based auto-categorization, duplicate filename policies, and streaming SHA-256/SHA-512/MD5/SHA-1 integrity verification.
3. **Phase 3 — Tauri Desktop Shell & Core Geist UI**: Wire typed Tauri IPC commands and throttled telemetry event streams; build the `DESIGN.md` token/theme system (Light/Dark/System + Accent Color), 2-pane desktop layout, New Download modal, searchable/filterable download list, Inspector drawer with live hairline-segmented chunk progress bar and checksum verifier, Settings views, and keyboard navigation.
4. **Phase 4 — System Integrations & Browser Companion**: Add system tray with close-to-tray behavior and quick actions, native desktop notifications, quiet clipboard URL monitor, authenticated `127.0.0.1` loopback HTTP bridge, and the Manifest V3 browser companion extension with cookie/header handoff and graceful fallback.
5. **Phase 5 — Hardening, Accessibility & Release Polish**: Complete end-to-end integration test coverage across failure modes, verify keyboard/focus/contrast/reduced-motion accessibility and `unslop` audit across Light/Dark + accent variants, tune memory/CPU footprint under concurrent multi-segment load, and verify Windows packaging and cross-platform compatibility.

## Testing Decisions

### Testing Philosophy

Tests verify observable external behavior — files written to disk, byte-exact integrity, HTTP range requests sent, persisted SQLite state surviving restarts, speed-limit bounds, queue ordering/scheduling, API auth enforcement, and user-visible UI flows — never internal helper methods, private structs, or mock call counts.

### Testing Seams (2 Total)

1. **Primary Seam — `phierdl-engine` Public API (Rust integration tests)**:
   - Drives the engine directly against a real in-process local HTTP test server (supporting byte ranges, missing `Accept-Ranges`, unknown `Content-Length`, throttled responses, mid-stream connection drops, `429`/`503` worker rejections, `403` link expiry, `ETag` mutation on resume, `Content-Disposition`, and `Digest` headers), backed by a temporary SQLite database and temporary filesystem directory.
   - Covers: multi-segment downloading and dynamic work-stealing byte accuracy, single-stream fallback, pause/resume across full engine restarts, `ETag` change detection, `NeedsRefresh` URL/header replacement without losing prior bytes, exponential backoff recovery, live global/per-download rate limit accuracy, queue concurrency & schedule windows, extension-based categorization & duplicate renaming, and streaming SHA-256/SHA-512/MD5/SHA-1 verification.

2. **Secondary Seam — Loopback HTTP Bridge & Frontend Typed IPC Boundary**:
   - **Loopback bridge contract tests (Rust)**: Exercise the live `127.0.0.1` HTTP bridge against a test engine instance to verify `/health`, bearer-token rejection (`401`) on missing/invalid tokens, valid download submission with headers/cookies, and `NeedsRefresh` handoff.
   - **Frontend behavioral tests (Vitest + React Testing Library)**: Mock only the single typed Tauri IPC client module and test real rendered React components for key user journeys: adding a download, filtering/searching history, live progress & segment inspector updates, link refresh flow, clipboard banner dismissal/acceptance, theme/accent switching, and keyboard shortcuts.

### Prior Art

This is a greenfield repository with no pre-existing test suites; these two seams establish the baseline testing architecture for the project.

## Out of Scope

- Non-HTTP/HTTPS protocols (BitTorrent/magnet, FTP/SFTP, HLS/DASH video stream demuxing, or `yt-dlp` integration).
- Native Messaging browser host installers (OS registry / per-browser manifest provisioning to auto-launch PhierDL when fully quit).
- OS power-management post-queue actions (automatic system shutdown, sleep, or hibernate).
- Multi-palette third-party visual themes (such as Nord, Dracula, Catppuccin, or Solarized) that override the neutral Geist surface ramp.
- Cloud account sync, remote web UI access over LAN/internet, or mobile (iOS/Android) app targets.

## Further Notes

- **Local toolchain prerequisite**: Node (`v26.12.1`), `pnpm` (`11.1.3`), `bun` (`1.4.2`), and `npm` (`11.20.0`) are already installed on this machine, while `rustc`/`cargo` (and MSVC Build Tools for Windows targets) are not yet installed on `PATH` and must be set up before executing Phase 1 Rust builds and tests.
- **Font bundling**: Bundle open-source Geist Sans and Geist Mono locally in the frontend build (so the desktop app renders identically offline with zero external CDN requests), with `Inter` / system sans and `JetBrains Mono` / `ui-monospace` fallbacks per `DESIGN.md`.
- **Cross-platform hygiene**: All file paths, app config/data directories, tray behavior, and atomic renames must use cross-platform abstractions from Phase 1 while local compilation and verification run on Windows first.
- **Next step**: Once reviewed, this spec can be broken down into ordered implementation tickets using `/to-tickets` or implemented phase by phase.
