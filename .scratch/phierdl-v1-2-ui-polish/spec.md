# PhierDL v1.2 — Responsive Layout, Collapsible Sidebar, Media UTF-8 Fixes, Default Folder Structure & Extension UX

Status: resolved

## Problem Statement

After shipping v1.1, daily desktop use surfaced eight UX and reliability rough edges across navigation, modal ergonomics, narrow-window responsiveness, media path handling, default folder organization, and extension usability:

1. **Identical folder icons in Categories**: Every built-in category in the sidebar (`Documents`, `Archives`, `Video`, `Audio`, `Software`, `Images`, `Other`) rendered the same generic folder icon, forcing users to read every label instead of scanning visually.
2. **Cramped vertical download modal with cut-off actions**: The New Download / Confirm Download / Media Format Picker modal used a narrow single-column vertical layout, pushing the primary **Download** and **Cancel** buttons below the viewport fold on standard desktop windows when media formats were listed.
3. **Hidden filenames and clipped controls on narrow windows**: When resizing the window down or opening the Inspector drawer alongside the Sidebar, fixed-width telemetry columns (`shrink-0`) crushed the download row's filename column to zero width—hiding what was being downloaded—while wrapping byte sizes awkwardly, clipping the toolbar's `KB/s` speed-limit placeholder behind native number spinners, colliding toolbar controls at half-screen widths, and squeezing narrow Settings/Inspector controls.
4. **No way to reclaim horizontal workspace**: The left navigation sidebar stayed fixed at full width even when users wanted more room for the download list and Inspector drawer on smaller monitors or split-screen windows.
5. **Abrupt UI state transitions**: Opening modals, sliding in the Inspector drawer, switching navigation views, toggling the sidebar, and dismissing/showing banners snapped instantaneously without spatial cues or tactile button press feedback.
6. **Over-scrolled single-column Settings & missing everyday list utilities**: Settings stacked all six configuration cards in a narrow centered column with large unused side margins, and the download list lacked sorting, direct-vs-media quick filtering, one-click completed cleanup, quick URL paste/drop, and a discoverable keyboard-shortcuts reference.
7. **False `"Missing file"` on Unicode/emoji media titles on Windows**: Spawning `yt-dlp` on Windows without UTF-8 Python stdio encoding caused piped stdout to corrupt emojis (such as `🏆`) in reported output paths and abort strict UTF-8 line reading, leaving completed videos misflagged as missing on disk with stale size telemetry.
8. **Unstructured default downloads folder & barebones extension popup**: Fresh installs saved directly into `<Downloads>` without a dedicated `PhierDL` folder or pre-created category subfolders, and the browser extension popup exposed raw developer settings up front with no quick tab-download action, no dark mode, no token reveal toggle, and no one-click way to clear legacy extension filters.

## Solution

Deliver a cohesive desktop UX polish, reliability fix, and extension redesign strictly within PhierDL's monochrome Geist design system and zero new dependencies:

- **Semantic Category Icons**: Map each built-in category to a distinct, recognizable monochrome vector icon matching its media type (documents, archives, video, audio, software, images, other), with a safe folder fallback for unknown categories.
- **Collapsible Icon-Rail Sidebar**: Add a toggle button in the sidebar header (plus `Ctrl+B`) that smoothly transitions between the full navigation sidebar and a compact icon rail, preserving tooltips, accessible names, active indicators, and compact speed/active telemetry while persisting the user's preference locally.
- **Rectangular Desktop Download Modal**: Reflow the Add/Confirm/Media Download dialog into a wider landscape rectangle with a two-column split (media format picker beside transfer options in media mode, balanced two-column form rows in standard mode) and a pinned header and footer so **Download** and **Cancel** are always immediately visible.
- **Container-Responsive Download Rows & Overlap Elimination**: Convert download rows to a container-query CSS Grid so filename, host, and row actions always remain visible on row 1 at narrow widths while telemetry wraps cleanly onto row 2 without line-breaking byte counters or clipping buttons; remove clipping number spinners from compact speed inputs, progressively collapse secondary toolbar controls on ultra-narrow half-screen panes, and tighten flex/grid wrapping, truncation, and control heights across the Inspector drawer, banners, and Settings cards.
- **Responsive 2-Column Bento Settings Grid**: Expand Settings to a full-width container-query Bento grid—Row 1 (*General* | *Appearance*), Row 2 (*Desktop & Notifications* | *Browser Integration*), Row 3 (*Media Tools* 2-up tiles), Row 4 (*Categories* 2-column card grid)—collapsing cleanly to a single column on narrow windows.
- **Download List Sort, Quick-Filters, Clear Completed, Quick Paste/Drop & Shortcuts Modal**: Add a slim sort/filter bar (`All / Direct / Media`, secondary status filter inside Queue/Category views, sort by Default/Queue order, Name, Size, Speed, or Progress, and two-step inline **Clear completed** history cleanup), global `Ctrl+V` and drag-and-drop `http(s)://` URL capture into the pre-filled download dialog, and a `?` Keyboard Shortcuts modal with a sidebar footer trigger.
- **Purposeful UI Motion System**: Introduce shared custom easing and duration tokens powering modal backdrop/scale entrances, Inspector drawer slide-in and item crossfade, view-switch transitions, banner reveals, smooth sidebar width transitions, and subtle button press feedback—all respecting OS reduced-motion preferences.
- **UTF-8 Media Path Reliability**: Spawn `yt-dlp` with `PYTHONUTF8=1` and `PYTHONIOENCODING=utf-8`, consume child stdout/stderr via lossy byte-line reading so invalid bytes never abort the reader, and fall back to verifying the expected resolved output path on disk before marking a completed file missing.
- **Dedicated `Downloads\PhierDL` Root & Pre-Created Category Subfolders**: Default fresh installs to `<Downloads>\PhierDL` and automatically create all built-in category subfolders (`Documents`, `Archives`, `Video`, `Audio`, `Software`, `Images`, `Other`) inside the configured default download directory on startup and whenever changing the default folder in Settings (while auto-categorization is enabled).
- **User-Friendly Browser Companion Extension Popup**: Redesign the MV3 popup in Geist monochrome with automatic Light/Dark theme support, live colored connection badge + refresh button, instant auto-saving **Intercept downloads** switch, **Download current tab** quick handoff button, contextual offline/unpaired callout, and a collapsible **Connection & Filters** drawer (auto-opened only when offline or unpaired) with token show/hide toggle and one-click **Clear (catch all)** extensions reset.

## User Stories

### Semantic Category Icons

1. As a user glancing at the sidebar Categories list, I want each built-in category (`Documents`, `Archives`, `Video`, `Audio`, `Software`, `Images`, `Other`) to show a distinct icon matching its content type instead of a generic folder, so that I can identify and filter categories visually at a glance.
2. As a user with custom or future categories, I want unrecognized category IDs to gracefully fall back to a default folder icon, so that the sidebar never breaks or renders blank icon slots.

### Collapsible Sidebar

3. As a user working in a smaller or split-screen window, I want a collapse button in the sidebar header that shrinks the sidebar into a compact icon rail, so that my download list and Inspector drawer gain extra horizontal space.
4. As a user operating with a collapsed sidebar, I want hovering any icon button to show a tooltip with its label and transfer count, and screen readers / keyboard users to still receive clear accessible button names, so that collapsing the sidebar never sacrifices usability or accessibility.
5. As a user operating with a collapsed sidebar, I want to still see aggregate download speed and active transfer count in a compact footer readout, and still access Settings and New Queue creation, so that essential status and actions remain one click away.
6. As a user who prefers a compact sidebar, I want my collapsed or expanded state to persist across sessions via local browser storage (failing safely in restricted environments), so that PhierDL opens in my preferred layout.

### Rectangular Download & Media Modal

7. As a user downloading a YouTube or video-site link, I want the Download Media modal to open in a balanced landscape rectangle with the format picker on the left and transfer options on the right, so that I can review quality options and destination settings side by side without tedious scrolling.
8. As a user opening the New Download or Confirm Download modal, I want the modal header and **Cancel** / **Download** footer bar to remain pinned while only the inner form body scrolls on very short windows, so that primary actions are never cut off below the fold.
9. As a user scanning long video titles or format presets inside the modal, I want long titles to clamp cleanly with a full-title tooltip and format labels to truncate cleanly beside non-wrapping file sizes, so that text never overlaps or pushes layout columns off-screen.
10. As a user editing the destination folder inside the modal, I want the folder text input and **Browse** button to share identical heights and alignment, so that the form looks engineered and cohesive.

### Narrow-Window Visibility & Overlap Prevention

11. As a user shrinking the PhierDL window or opening the Inspector drawer alongside the Sidebar, I want every download row's filename, host, and quick-action buttons to stay clearly visible at the top of the row instead of collapsing to zero width, so that I always know what is downloading.
12. As a user viewing active download telemetry (`downloaded / total`, speed, ETA, percentage, status), I want each metric to stay on a single line (`whitespace-nowrap`) and reflow cleanly below the filename on narrow containers while returning to aligned tabular columns on wide containers, so that numbers never wrap mid-unit or clip past the card edge.
13. As a user adjusting the global speed limit in the toolbar, I want the `KB/s` placeholder and typed value to fit cleanly without being clipped by native browser number spinners, so that speed caps remain legible at all toolbar widths.
14. As a user inspecting a download with a long filename or active HTTP segments in the Inspector drawer, I want proper spacing between the filename and Close button, aligned input and **Apply** button heights, horizontally scrollable non-wrapping segment tables, and a narrower Inspector width below extra-large viewports, so that text never collides or crowds the download list.
15. As a user browsing Settings or seeing a long error/clipboard banner on a narrow window, I want two-column forms, pairing token rows, media tool rows, and dismissible banners to wrap or truncate cleanly without squishing buttons or overlapping text.

### Purposeful Animations & Micro-Interactions

16. As a user opening or switching between modals (Add Download, Queue configuration, Remove confirmation), I want a subtle backdrop fade and centered scale-up entrance (`0.96 → 1`) using a crisp ease-out curve, so that dialogs feel grounded rather than jarring.
17. As a user selecting a download to open the Inspector drawer or switching between selected downloads, I want the drawer to slide in smoothly from the right and its details to subtly crossfade, so that context changes feel continuous.
18. As a user switching between navigation views (Transfers, Queues, Categories, Settings), collapsing/expanding the sidebar, revealing the recurring queue schedule, or receiving a clipboard/error banner, I want fast, understated transitions (under 260ms) that clarify state changes without slowing down workflow.
19. As a user clicking primary, ghost, or icon buttons, I want subtle press feedback (`scale(0.97)` on active press) using explicit transitioned properties (never `transition: all`), so that every control feels immediately responsive.
20. As a user with OS reduced-motion enabled (`prefers-reduced-motion: reduce`), I want all UI animations and transitions to collapse automatically, so that accessibility preferences are always honored.

### Responsive Bento Settings Layout

21. As a user opening Settings on a wide desktop window, I want related settings cards arranged side by side in a balanced 2-column Bento grid (*General* + *Appearance*, *Desktop & Notifications* + *Browser Integration*, full-width 2-up *Media Tools*, and full-width 2-column *Categories*) so that empty side margins are reclaimed and vertical scrolling is minimized.
22. As a user shrinking the window while viewing Settings, I want the Bento grid to smoothly collapse back into a single column with wrapped buttons and inputs, so that no control clips or overflows horizontally.

### Sort, Quick-Filters, Clear Completed, Paste/Drop & Shortcuts

23. As a user with many transfers, I want a compact control strip above the download list to filter by transfer type (`All`, `Direct`, `Media`), apply a secondary status filter when browsing inside a Queue or Category, and sort by `Newest` (or `Queue order` in Queue views), `Name`, `Size`, `Speed`, or `Progress` with my sort preference persisted locally.
24. As a user tidying up finished transfers, I want a **Clear completed** button with an inline two-step confirmation (`Confirm clear (N)`) that removes completed items from history without deleting files on disk, so that cleanup is fast and safe against accidental clicks.
25. As a user copying or dragging a link from another app, I want pressing `Ctrl+V` anywhere outside a text input or dropping an `http(s)://` URL onto the PhierDL window to immediately open the pre-filled New Download / Download Media dialog (while silently ignoring non-URL text), so that adding downloads takes zero extra clicks.
26. As a keyboard-first user, I want `Ctrl+B` to toggle the sidebar and `?` (plus a subtle `?` button in the sidebar footer) to open a compact Keyboard Shortcuts modal listing every shortcut, so that power-user controls are fast and discoverable.

### Unicode Media Paths & Default Folder Structure

27. As a user downloading YouTube videos with emojis or non-ASCII characters in the title (such as `🏆`), I want PhierDL to capture the exact UTF-8 final path and file size on Windows without flagging an existing file as **Missing file**, so that Open, Reveal, and Checksum Verification work reliably on every video.
28. As a first-time user launching PhierDL, I want PhierDL to default to `<Downloads>\PhierDL` and automatically create the built-in category subfolders (`Documents`, `Archives`, `Video`, `Audio`, `Software`, `Images`, `Other`) inside it (and inside any new default folder I choose in Settings while auto-categorization is enabled), so that my download folders are immediately organized and visible in File Explorer.

### Browser Extension Popup UX

29. As a browser extension user, I want the PhierDL Companion popup to show a clear live status pill (`Connected` / `Offline`), an instant **Intercept downloads** toggle switch, and a one-click **Download current tab** button (reusing authenticated cookies), so that daily actions take one click without wading through technical settings.
30. As a browser extension user configuring or troubleshooting pairing, I want technical fields (Pairing token with a Show/Hide toggle, Loopback port, Min size, Extensions filter with a one-click **Clear (catch all)** button, and Excluded domains) neatly tucked inside a collapsible **Connection & Filters** drawer that opens automatically only when offline or unpaired, styled cleanly in both Light and Dark OS themes.

## Implementation Decisions

- **Motion token layer**: Define shared custom easing curves (smooth ease-out and drawer curve) and short duration tokens (`150ms`–`240ms`) in the global design token stylesheet, paired with lightweight CSS keyframe/utility classes for modal backdrops, modal panels, drawer slides, view switches, banner reveals, and tactile button press states. Keep modal unmounts synchronous on Escape/Cancel so keyboard dismissal remains instant and focus restoration stays deterministic.
- **Sidebar module**: Extend the Sidebar props with controlled `collapsed` state and `onToggleCollapse` handler owned by the root App shell (persisted in `localStorage` with safe fallback when storage is unavailable). Replace hardcoded folder icons with a case-insensitive category ID/name icon lookup map using existing monochrome vector icons. Animate sidebar width transitions purely via CSS with `overflow-hidden`.
- **Add/Confirm/Media Download dialog module**: Switch dialog sizing to wider landscape breakpoints (`max-w-3xl` in media mode with a responsive two-column layout; `max-w-2xl` in standard mode). Restructure the internal form as a flex column wrapping a scrollable body and a sticky footer bar so action buttons never clip out of view. Standardize single-line inputs to a uniform `36px` height matching adjacent buttons.
- **Download list module**: Mark the list scroll viewport as a CSS container (`@container`) and convert each row's header/stats/actions region to a single DOM CSS Grid (no duplicated DOM nodes) that places identity + actions on row 1 and wrapping single-line telemetry on row 2 below the wide threshold, transitioning to a 3-column aligned row at wide widths.
- **Toolbar, Inspector, Dialogs & Settings polish**: Add a reusable spinner-suppression class for compact numeric speed inputs; progressively hide secondary toolbar controls at ultra-narrow container widths (`@[300px]` / `@[380px]` / `@[440px]`) so half-screen layouts with Sidebar + Inspector open stay overlap-free; narrow the Inspector below extra-large viewports; refactor Settings into a container-query 2-column Bento grid (paired cards on Rows 1–2, full-width 2-up Media Tools on Row 3, full-width 2-column Categories on Row 4); add explicit `shrink-0`, `min-w-0`, `gap-*`, and responsive `grid-cols-1 sm:grid-cols-2` / `flex-wrap` guards across Settings, Inspector, Toolbar, and banners to eliminate text collisions.
- **List filter/sort bar & power-user shortcuts**: Add a dedicated filter/sort bar module using an accessible `radiogroup` for type filtering (`All` / `Direct` / `Media`), contextual status select in Queue/Category views, persisted sort order (`localStorage`) that defers to manual queue priority order by default in Queue views, and a 4-second auto-resetting inline two-step **Clear completed** action calling existing history-only removal IPC. Add global `paste` and drag-and-drop URL capture restricted to valid `http:`/`https:` URLs (ignored when modals or editable fields are active), `Ctrl+B` sidebar toggle, and a focus-trapped `?` Keyboard Shortcuts modal with a sidebar footer trigger.
- **Media engine UTF-8 & fallback path recovery**: Inject `PYTHONUTF8=1` and `PYTHONIOENCODING=utf-8` on every `yt-dlp` probe and download child process, replace strict UTF-8 line reading with lossy byte-line reading so invalid bytes never close the pipe early, and verify disk existence of reported paths with fallback to the expected resolved destination path.
- **Default `Downloads\PhierDL` & category directory provisioning**: Default desktop startup to `<Downloads>\PhierDL` for fresh databases (preserving existing users' saved directory choices), and ensure built-in category directories exist inside the active default download directory on engine open and on Settings updates whenever `auto_categorize` is enabled.
- **Browser extension MV3 popup & tab handoff**: Add `activeTab` permission and a runtime message handler in the extension background script reusing the existing authenticated cookie-aware handoff helper. Rebuild the popup around a status header, instant switch + current-tab action card, contextual warning callout, and collapsible **Connection & Filters** `<details>` drawer with automatic Light/Dark `prefers-color-scheme` tokens.
- **Constraint adherence**: Zero new Cargo or npm dependencies; full adherence to Geist monochrome tokens, Rust safety lints (`unsafe_code = "forbid"`, no `unwrap`/`expect`), and accessibility semantics.

## Testing Decisions

- **Testing philosophy**: Verify external, user-observable behavior at the top-level React application seam and Rust engine integration seam with deterministic offline stubs and mocked IPC, keeping all tests fast and isolated from host OS state.
- **Seam 1 — Frontend UI integration suite** (Vitest + Testing Library):
  - Assert that built-in categories render their distinct semantic vector icons (not generic folders).
  - Assert that the sidebar collapse/expand button and `Ctrl+B` toggle collapsed state attributes and `aria-expanded`, keeping icon-rail navigation buttons accessible by name.
  - Assert that type quick-filters, sorting, inline two-step **Clear completed** (preserving disk files), the `?` Keyboard Shortcuts dialog, and global URL paste (ignoring non-URLs) behave accurately.
- **Seam 2 — Rust engine integration suites** (`cargo test --workspace`):
  - Assert that engine startup with auto-categorization enabled pre-creates all seven built-in category directories inside the default download directory.
  - Assert that media transfers pass `PYTHONUTF8=1` and `PYTHONIOENCODING=utf-8` to `yt-dlp` and recover accurately (correct `total_bytes`, `file_missing == false`) even when a stub reports a corrupted emoji-stripped path while writing a real Unicode/emoji filename.
  - Re-run TypeScript typecheck, production Vite bundle, strict Clippy (`-D warnings`), and all existing frontend and Rust tests to prove zero regressions.

## Out of Scope

- Custom user-uploaded or user-selectable icons per category.
- Drag-to-resize split panes for the Sidebar or Inspector drawer.
- Auto-migrating existing users' already-persisted `default_download_dir` or mutating historical SQLite download paths.
- Spring-physics JS animation libraries (e.g., Framer Motion) or delayed unmount exit animations that slow keyboard Escape dismissal.
- MSI / NSIS installer packaging changes.

## Further Notes

- Live visual verification inside the compiled Windows WebView2 binary (`target/release/phierdl-desktop.exe`) should confirm animation feel, minimum window width readability (`820px` with sidebar collapsed/expanded and Inspector open), and both Light and Dark themes after rebuilding the standalone binary.
