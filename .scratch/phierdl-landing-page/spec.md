# PhierDL Landing Page

Status: resolved

## Problem Statement

PhierDL has a working Windows desktop application (Rust multi-segment HTTP engine, `yt-dlp`/`ffmpeg` media pipeline, Geist monochrome UI) and a Manifest V3 Browser Companion with a universal Stream Sniffer, but it has no public product website. Prospective users discovering PhierDL only see raw repository files instead of a clear visual demonstration of the desktop app, an obvious Windows download path, setup instructions for the Browser Companion, or a way to support the creator.

## Solution

Build a public, Saaspo-inspired marketing landing page for PhierDL housed in an isolated Next.js (App Router) application inside the repository and styled strictly with PhierDL's Geist monochrome design system:

1. **ASCII-Magic Hero & Interactive Laptop UI Showcase**:
   - Pair tightly-tracked Geist Sans display typography and Geist Mono technical eyebrows with a custom, zero-dependency HTML5 canvas ASCII-dithered mesh backdrop that renders the brand's multi-stop hero gradient (`cyan → blue → violet → magenta → amber`) through animated monochrome/accent glyphs at 60fps, subtly responding to pointer movement and cleanly degrading to a crisp static frame under `prefers-reduced-motion`.
   - Center a realistic, minimal laptop hardware frame directly below the hero CTAs that renders a live, interactive mini-replica of the real PhierDL desktop UI—complete with sidebar navigation (Transfers, Queues, Categories, live aggregate speed), toolbar controls, realistic seeded transfers (including a multi-segment HTTP download and an HLS stream displaying `~` estimated size and fragment progress), row selection with Inspector details, and an interactive light/dark preview toggle inside the app window.
2. **Honest Windows-First Download & Browser Companion Onboarding**:
   - Lead with a pill-shaped primary CTA targeting Windows 10/11 (x64) via GitHub Releases, enriched with the latest release tag fetched server-side with a guaranteed static fallback so builds and page loads never fail.
   - Communicate platform support transparently ("Windows 10/11 · Standalone `.exe` · Free & Open Source", with an explicit "macOS & Linux planned" status note).
   - Include a dedicated Browser Companion showcase and 3-step unpacked setup walkthrough (Chrome, Edge, Brave, Firefox + Loopback Bridge Pairing Token) illustrating passive HLS/DASH/MP4 Stream Sniffer detection and smart right-click Handoff.
3. **Saaspo-Grade Bento Architecture & Local-First Proof (No Fake Pricing)**:
   - Follow the Geist monochrome rhythm—hairline-bordered elevated white cards on a near-white canvas, zero decorative clutter outside the hero mesh—to present PhierDL's core capabilities in a crisp bento grid: multi-segment Rust engine, universal Stream Sniffer with demuxed HLS audio preservation, Queues & Categories, clipboard/desktop notifications, and zero-telemetry local storage.
   - Replace SaaS pricing tiers with a transparent **"100% Free & Open Source"** comparison band contrasting PhierDL against browser default downloaders and legacy paid download managers.
4. **Geist Footer with "Support the Creator"**:
   - Close with a clean multi-column Geist footer featuring a dedicated **"Support the Creator"** card crediting Naphier (`naphiertech`), backed by a single centralized site configuration for GitHub Sponsors, creator portfolio (`naphierawalie.tech`), GitHub profile (`@naphiertech`), and repository links.

## User Stories

### First Impression & Hero Experience

1. As a visitor arriving at the PhierDL website, I want to immediately understand within five seconds that PhierDL is a fast, local-first Rust download manager and Browser Companion, so that I know whether it solves my downloading needs.
2. As a visitor viewing the hero section, I want to see a refined, Geist-styled ASCII-dithered hero mesh backdrop that moves smoothly and reacts subtly to my cursor, so that the product feels engineered and memorable without visual clutter.
3. As a visitor with `prefers-reduced-motion` enabled, I want the ASCII hero backdrop to render a crisp static composition with zero animation loop, so that the page remains comfortable and accessible.
4. As a visitor evaluating the app before downloading, I want to interact with a live mini-replica of PhierDL inside the hero laptop mockup—filtering by Transfers or Categories, pausing/resuming a transfer, and selecting a row to view its Inspector—so that I can experience the real desktop UI before installing anything.
5. As a visitor inspecting the laptop preview, I want to see realistic PhierDL details such as multi-segment connection progress, a `~` estimated HLS stream total with fragment counts, and the Geist light/dark app theme toggle, so that the preview accurately reflects the shipped desktop app.
6. As a mobile or tablet visitor, I want the hero typography, pill CTAs, ASCII backdrop, and laptop UI showcase to reflow cleanly without horizontal overflow or unreadable tiny controls, so that the page feels polished on every viewport.

### Downloading & Platform Clarity

7. As a Windows user ready to try PhierDL, I want a clear primary pill CTA ("Download for Windows") that takes me directly to the latest GitHub Release with the current version label visible, so that I can grab the standalone executable immediately.
8. As a macOS or Linux user visiting the site, I want to see an honest status note stating that Windows (x64) is available today and macOS/Linux builds are planned, so that I am never misled by broken or fake download buttons.
9. As a visitor inspecting the project's credibility, I want a secondary pill CTA linking straight to the GitHub source repository (and a compact technical spec strip noting Rust + Tauri v2 + local SQLite + zero telemetry), so that I can verify PhierDL is open source before running an executable.
10. As a site maintainer publishing new releases on GitHub, I want the site to resolve the latest release tag automatically while safely falling back to the canonical GitHub Releases URL if the API is unreachable or rate-limited, so that deployments and live renders never break.

### Feature Discovery & Browser Companion

11. As a power user tired of slow single-connection browser downloads, I want a hairline bento grid explaining PhierDL's multi-segment Rust engine, resumable transfers, speed limits, and scheduled Queues, so that I understand what makes it faster and more reliable than a browser.
12. As a user who downloads videos and streams from across the web, I want a dedicated Browser Companion section showcasing the passive Stream Sniffer (HLS `.m3u8`, DASH `.mpd`, progressive `.mp4`/`.webm`, and `.vtt`/`.srt` subtitles), automatic demuxed HLS audio preservation, and smart right-click Handoff, so that I see how PhierDL handles both major platforms and embedded players.
13. As a user installing the Browser Companion for the first time, I want concise, copyable step-by-step instructions covering Chrome/Edge/Brave developer-mode loading and Pairing Token setup over the Loopback Bridge, so that I can pair the extension in under a minute.
14. As a privacy-conscious user, I want clear documentation that PhierDL runs 100% locally with zero telemetry, uses a loopback-only authenticated bridge, and operates strictly on non-DRM streams, so that I understand its security and legal boundaries.
15. As a visitor deciding whether to switch from a browser downloader or a legacy paid manager, I want a clean comparison section (instead of a SaaS pricing table) highlighting PhierDL's free open-source model, modern Geist UI, multi-segment speed, and universal Stream Sniffer, so that I can evaluate the trade-offs quickly.

### Navigation, Footer & Creator Support

16. As a visitor browsing the page, I want a sticky, translucent Geist top navigation bar with smooth section anchors (Features, Extension, Compare, Install), a GitHub link, and a compact square Download button (matching the design system's nav-chrome button rule), so that I can jump anywhere on the page effortlessly.
17. As a grateful user who wants to fund ongoing development, I want a dedicated **"Support the Creator"** card in the footer crediting Naphier (`naphiertech`) with direct links to GitHub Sponsors, `naphierawalie.tech`, and `@naphiertech`, so that I can support the project without intrusive popups.
18. As the creator maintaining the landing page, I want all external URLs (GitHub repository, releases endpoint, sponsor links, social handles, and current fallback version) centralized in a single typed site configuration module, so that updating donation links or release targets requires editing one place.
19. As a visitor sharing the PhierDL link on Discord, X, or Slack, I want complete OpenGraph, Twitter card, and favicon metadata generated by the app, so that shared links render crisp, branded previews.
20. As a keyboard-only or screen-reader user, I want semantic HTML landmarks, visible focus rings, proper `aria-label` / `aria-pressed` states on interactive preview controls, and high-contrast Geist monochrome typography, so that the entire landing page is accessible.

## Implementation Decisions

- **Isolated Next.js App Router Subproject**: House the landing page in a dedicated `website` workspace directory completely decoupled from the root Tauri/Vite desktop application and Cargo workspace, targeting Vercel with `website` as the Vercel Root Directory.
- **Design System Fidelity**: Implement the exact Geist monochrome token system—near-white canvas (`#fafafa`), pure white elevated cards (`#ffffff`), `#ebebeb` 1px hairlines, near-black ink (`#171717`), Geist Sans and Geist Mono loaded via `next/font/google`, bimodal button radii (100px pills for marketing CTAs, 6px squares for nav and in-app controls), and color strictly confined to the hero mesh gradient and subtle link/status accents.
- **Custom Zero-Dependency ASCII Hero Engine**: Build a dedicated client-side HTML5 `<canvas>` ASCII-dithered mesh component that maps animated multi-stop gradient fields (`#007cf0`, `#00dfd8`, `#7928ca`, `#ff0080`, `#ff4d4d`, `#f9cb28`) onto a crisp Geist Mono character density ramp with gentle pointer-reactive ripples, DPR scaling, `ResizeObserver` sizing, visibility/unmount cleanup, and full `prefers-reduced-motion` static fallback—requiring zero WebGL/Three.js or third-party ASCII runtime dependencies.
- **Interactive Laptop PhierDL UI Replica**: Build a self-contained, deterministic client component framed inside a minimal monochrome laptop silhouette that mirrors PhierDL's real desktop chrome (Sidebar with Transfers/Queues/Categories + live aggregate speed, Toolbar with search & pause/resume, Transfer rows with progress bars, `~` estimated HLS badge, fragment counter, and selectable Inspector detail panel, plus an inner light/dark theme switch matching the desktop app's graphite dark ramp). State lives purely in React memory with realistic seeded data—no Tauri IPC dependency.
- **Centralized Site Configuration & Resilient Release Loader**: Store repository links, Windows download metadata, creator attribution (`Naphier` / `naphiertech`), and creator support links (GitHub Sponsors, `naphierawalie.tech`, `@naphiertech`) in a single typed configuration module. Resolve the latest GitHub Release tag and asset URL through a small pure server helper with ISR caching and an unconditional static fallback to the canonical GitHub Releases URL on error or timeout.
- **Page Architecture (Saaspo-Inspired Rhythm)**: Compose the landing page as a focused single-route vertical flow: sticky Geist nav bar → ASCII-magic hero band with pill CTAs & interactive laptop showcase → technical credibility spec strip (Rust / Tauri v2 / MV3 / Local SQLite / Zero Telemetry) → 6-card hairline bento feature grid → Browser Companion + Stream Sniffer interactive visual & 3-step install walkthrough → Free & Open Source comparison table (PhierDL vs. Browser Default vs. Legacy Paid Managers) → final pill-CTA download band → multi-column Geist footer with the dedicated "Support the Creator" card.
- **SEO & Social Metadata**: Configure Next.js App Router metadata (title, description, OpenGraph, Twitter card, icons, canonical metadata base) and a clean generated OpenGraph preview image aligned with the Geist monochrome + ASCII aesthetic.

## Testing Decisions

- **Testing Philosophy**: Test only user-visible external behavior (rendered copy, links, ARIA states, user interactions, reduced-motion behavior, and network-error fallbacks)—never assert on CSS class names, internal React state variables, or canvas pixel buffers.
- **Prior Art**: Follow the repository's existing Vitest + React Testing Library + jsdom convention used in the desktop frontend suite, keeping `website`'s test suite fast, deterministic, and independent of the root desktop test suite.
- **Seam 1 — Full Landing Page & Interactive Hero Integration Suite (Vitest + React Testing Library)**:
  - Render the composed landing page (with a lightweight stubbed canvas 2D context and controllable `matchMedia`) and verify:
    - Primary Download CTA resolves to the Windows GitHub Releases target, macOS/Linux planned note is visible, Browser Companion setup steps appear, and Footer "Support the Creator" credits Naphier with configured sponsor links.
    - Visitors can interact with the Laptop PhierDL UI preview: switch sidebar filters (e.g., All / Active / Completed or Video category), toggle pause/resume on a transfer, select a transfer row to inspect HLS `~` estimated size and fragment telemetry, and toggle the inner preview theme.
    - When `prefers-reduced-motion: reduce` is active, the ASCII hero canvas draws once without scheduling a continuous `requestAnimationFrame` loop, and unmounting cancels any active frame handle cleanly.
- **Seam 2 — Release Loader Contract & Production Build Verification**:
  - Unit-test the GitHub Releases metadata resolver against both a valid GitHub Releases JSON payload (extracting tag name and `.exe` asset URL when present) and error/non-200/network-failure cases (falling back cleanly to the static releases URL and fallback version without throwing).
  - Run `website` TypeScript typecheck, Vitest suite, and `next build` cleanly, and confirm root desktop verification (`pnpm typecheck`, `pnpm test`) remains unaffected.

## Out of Scope

- Backend user accounts, authentication, analytics/telemetry scripts, or SaaS billing/Stripe integration.
- Multi-page documentation portal (`/docs`), blog, or automated changelog generator (deferred cleanly to a future milestone if needed).
- Building or publishing macOS/Linux binaries or GitHub Actions release pipelines (tracked separately from the marketing site).
- Installing WebGL/Three.js or heavy 3D shader packages for the hero.
- Creating actual GitHub Sponsors / Ko-fi / Buy Me a Coffee external accounts (links are cleanly wired in site config so the creator can drop in live URLs anytime).

## Further Notes

- Check `pnpm-workspace.yaml` and root `package.json` before scaffolding `website/` so root Tauri/Vite builds and tests stay strictly isolated from Next.js dependencies.
- Because `website/` introduces new npm packages (`next`, `react`, `tailwindcss`, `lucide-react`, etc.) inside `website/package.json`, confirm package installation with the user before running `pnpm install` inside `website/`.
- Update this spec's `Status:` to `resolved` once the landing page is implemented and verified.
