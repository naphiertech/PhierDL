# PhierDL Landing Page

Status: resolved

## Problem Statement

PhierDL has a working Windows desktop application (Rust multi-segment HTTP engine, `yt-dlp`/`ffmpeg` media pipeline, Geist monochrome UI) and a Manifest V3 Browser Companion with a universal Stream Sniffer, but text-heavy sections and heavy dark bezels cause reading fatigue instead of letting crisp monochrome visuals and the live product interface carry the page.

## Solution

Deliver a serene, visual-first light monochrome Next.js (App Router) landing page in `website/` combining Mobbin-style soft pearl UI framing with Scribblit-inspired monochrome 3D studio illustrations:

1. **Minimal Nav & Monochrome ASCII Hero + Soft Pearl UI Showcase**:
   - Plain navigation bar with wordmark, 3 links (`Engine`, `Companion`, `Compare`), `GitHub`, and one `Download` action.
   - Bold 2-line max Geist Sans display headline (`Downloads, built in Rust.`) where the word **`Rust`** periodically pops a bare floating Rust language cogwheel icon (no white box) at its top-right shoulder with smooth ease-out enter/exit transitions (paused off-tab and disabled under `prefers-reduced-motion`) and is interactive on hover, keyboard focus, and tap—illuminating in machined copper (`#ce422b`), locking the icon visible, and revealing a floating Geist engine-spec popover (`Rust Edition 2024`, `#![forbid(unsafe_code)]`, `tokio + reqwest`, `Tauri v2 + rusqlite`).
   - One concise line, `Download for Windows` + `View on GitHub` pill CTAs, and honest Windows-first / planned macOS & Linux metadata over a crisp 60fps monochrome HTML5 `<canvas>` ASCII-dithered field (`prefers-reduced-motion` safe).
   - Soft pearl gallery frame cradling the live, interactive mini-replica of the PhierDL desktop UI (deep module under `laptop-preview/`: sidebar filters, search, live simulated download progression advancing active HTTP byte progress, aggregate `MB/s` speed, and HLS `seg X/142` fragment counts with automatic `~` clearing on completion and clean loop reset, interactive pause/resume freezing progress live, Inspector telemetry, mobile Inspector summary, and inner light/dark chrome toggle; static under `prefers-reduced-motion`).
   - **Dual-Row Opposite-Direction Tech Stack Marquee (`StackMarquee`)**: Bridges the hero UI showcase and the 2×2 feature grid with verified PhierDL languages and packages (`Rust`, `Tokio`, `Tauri v2`, `Reqwest`, `Axum`, `rusqlite`, `SHA-256` moving smoothly to the right on row 1; `TypeScript`, `React 19`, `Tailwind v4`, `Vite`, `Manifest V3`, `yt-dlp`, `FFmpeg`, `Vitest` moving smoothly to the left on row 2), pausing on hover and collapsing to a static wrapped layout under `prefers-reduced-motion`.
2. **2×2 Monochrome Studio Illustration Grid with Live PhierDL App Transitions (`EngineChapter` + `engine-showcase/`)**:
   - Retains all four bespoke monochrome 3D studio renders (`Parallel Rust Engine`, `Universal Stream Sniffer`, `Demuxed Audio Preserved`, `100% Local & Private`) as resting cover artwork, while smoothly cross-fading (`opacity` + `scale` with `cubic-bezier(0.23, 1, 0.32, 1)`) into real-time PhierDL desktop UI views on scroll (`IntersectionObserver` spotlight cycling), hover, or manual `Live view` / `Artwork` toggle (and keeping hidden layers `inert` for keyboard/a11y cleanliness):
     - Multi-segment 8-lane Inspector (`blender-4.4.0-windows-x64.zip`, live advancing byte ranges + SHA-256).
     - Interactive Confirm Download / Media Format Picker (`Best MP4 · 1080p`, `720p MP4`, `Audio only · M4A` + subtitle track).
     - Live Demuxed HLS master auto-upgrade & ticking fragment Inspector (`seg 48/142`, `~166.2 MB`).
     - Local SQLite (`phierdl.db`), Overnight Queue schedule, and `127.0.0.1:47832` Loopback Bridge panel.
3. **Scroll-Triggered Browser Companion Setup Tutorial (`CompanionSection` + `companion-tutorial/`)**:
   - Widened side-by-side layout (`lg:col-span-8` / `lg:col-span-4`, `~440px` stage height) hosting a real-time 3-scene, 4-beat (`5600ms`/scene) guided walkthrough built from faithful **Chromium browser (`ChromeFrame`)**, **real Browser Companion popup (`CompanionPopupMock` mirroring `extensions/browser/popup.html` & `popup.css`)**, and **real PhierDL Desktop App (`DesktopAppFrame` mirroring `Sidebar`, `SettingsView`, and `DownloadList`)** modules triggered via `IntersectionObserver` (with Play/Pause + 3 segmented progress tabs and instant conclusive beat 3 under `prefers-reduced-motion`):
     - Scene 1 (`Load unpacked`): Authentic Chromium `chrome://extensions` tab toggling `Developer mode`, clicking `Load unpacked` (`extensions/browser/`), and loading the `PhierDL Browser Companion 1.1.0` extension card + pinned toolbar icon.
     - Scene 2 (`Pair locally`): Full-frame **PhierDL Desktop App** (`Settings → Browser integration`, `127.0.0.1:47832`) copying `Pairing token`, transitioning smoothly into **Chromium** with the anchored `popup.html` Companion popover (`Connection & Filters` open) pasting the token and saving until the green `Connected · v1.1` badge illuminates.
     - Scene 3 (`One-click handoff`): Real Chromium video player page with toolbar badge `3` and the anchored `popup.html` popover displaying `Detected media` (`HLS` / `MP4` / `SUB`) and `Intercept downloads`; clicking `Download` → `Sent ✓` slides the real **PhierDL Desktop App** window into focus with `Episode 04 — Master Playlist (1080p).mp4` actively streaming (`seg 14/142 · 28.4 MB/s`) and an arrival toast.
   - Synced clickable steps on the right (`Load unpacked`, `Pair locally`, `One-click handoff`) plus one-click copy pills (`chrome://extensions`, `about:debugging#/runtime/this-firefox`), direct Companion `.zip` download, and GitHub extension source link.
5. **Minimal 4-Row Free & Open Source Comparison (`ComparisonSection`) + Compact 5-Question Collapsible FAQ (`FaqSection`)**:
   - Unboxed, hairline-separated 4-row table comparing PhierDL against Browser and Paid Managers.
   - 2-column collapsible FAQ accordion (`Questions, answered.`, collapsed by default) answering real pre-download questions: Windows SmartScreen & building from source, one-click inline `yt-dlp`/`ffmpeg` installation, supported sites vs. non-DRM scope, unpacked MV3 extension / Loopback Bridge safety, and planned macOS/Linux builds.
6. **Monochrome Mist Visual CTA Banner & Airy Light Footer (`Footer`)**:
   - Rounded fine-art monochrome backdrop banner (`Own your downloads.`) above an unboxed light footer featuring a full-width **"Support the Creator"** row crediting **Naphier (`@naphiertech`)** with `Sponsor on GitHub`, `https://www.naphierawalie.tech/`, and `https://github.com/naphiertech`.

## User Stories

1. As a visitor arriving at PhierDL, I want a bright, uncluttered first screen with a 1–2 line headline, crisp monochrome ASCII backdrop, and a pearl-framed interactive preview of the real desktop UI, so that the product feels refined and immediately legible.
2. As a visitor scanning the page, I want four bespoke monochrome illustrations with single-line captions that smoothly transition into live PhierDL system views on scroll, hover, or toggle, so that I see how PhierDL works without walls of text.
3. As a visitor evaluating PhierDL before downloading, I want to filter Transfers and Categories, pause/resume transfers, inspect `~` HLS size and `seg 48/142` fragment telemetry, and switch the inner preview between light and dark themes.
4. As a visitor with `prefers-reduced-motion` enabled, I want the ASCII hero canvas to render one static frame without starting an animation loop.
5. As a Windows user, I want every Download CTA to target the latest GitHub Release (with automatic static fallback on API failure) alongside an honest note that macOS and Linux builds are planned.
6. As a user setting up the Browser Companion, I want an interactive popup preview alongside three brief scannable setup points with one-click copy pills for `chrome://extensions` and Firefox debugging.
7. As a user wanting to support the creator, I want an unboxed, cleanly readable **"Support the Creator"** footer row crediting Naphier (`@naphiertech`) with direct links to GitHub Sponsors, `naphierawalie.tech`, and `@naphiertech`.
8. As a mobile visitor on a 390px viewport, I want every visual tile, interactive preview filter, mobile Inspector summary, comparison table, and footer button to reflow cleanly with zero horizontal overflow.

## Implementation Decisions

- **Visual-First Light Monochrome Architecture (ADR 0002)**: Pure white `#ffffff` and soft pearl `#f4f4f4` / `#efefef` surfaces with `#171717` ink, removing heavy dark bezels, text-heavy bento cards, eyebrow labels, and hero pill badges.
- **Deep Module Split for Interactive UI Preview**: Pure state/data helpers separated from focused sub-views behind a zero-prop `<LaptopPreview />` wrapper.
- **Bespoke Monochrome Studio Assets**: Five cohesive zero-text studio `.jpg` assets served from `website/public/images/` (four 4:3 monochrome 3D renders + one serene monochrome mist CTA backdrop).
- **Centralized Config & Resilient Release Loader**: Typed config module + server-side GitHub Releases resolver with ISR caching and static fallback.

## Testing Decisions

- **Seam 1 — Full Landing Page & Interactive Hero Integration Suite (`website/src/test/landing-page.test.tsx`)**: Verifies Windows GitHub Releases CTAs, honest macOS/Linux planned status, dual-row tech stack marquee, interactive `Rust` hero popover, 2×2 live PhierDL tile transitions + format selection, scroll-triggered Browser Companion setup tutorial, Naphier creator support links, interactive desktop UI preview (filters, pause/resume, HLS `~` & `seg 48/142` Inspector, theme switch), valid Canvas 2D font resolution, and `prefers-reduced-motion` static fallback / unmount cleanup.
- **Seam 2 — Release Loader Contract & Production Build Verification (`website/src/test/releases.test.ts` + `tsc --noEmit` + `next build` + Live Browser QA)**: Verifies GitHub Releases resolution + error fallback, clean Next.js build, and live rendered 1440px / 390px visual QA.

## Out of Scope

- External UI libraries (`@uiarc/*` / shadcn), WebGL/Three.js, SaaS accounts/billing, or multi-page docs routes.
- Building macOS/Linux binaries or GitHub Release CI workflows.

## Further Notes

- Verified across automated Vitest + TypeScript + Next.js production builds and live Browser QA on 1440×900 desktop and 390×844 mobile viewports.
