# PhierDL Landing Page

Status: resolved

## Problem Statement

PhierDL has a working Windows desktop application (Rust multi-segment HTTP engine, `yt-dlp`/`ffmpeg` media pipeline, Geist monochrome UI) and a Manifest V3 Browser Companion with a universal Stream Sniffer, but it needs a restrained, studio-grade public website. An initial 7-section card-heavy layout introduced too many text blocks, decorative eyebrow labels, and bordered bento cards instead of letting large typography, structured monochrome ASCII artwork, and the live product interface carry the page.

## Solution

Deliver a lean, editorial 5-chapter Next.js (App Router) landing page in `website/` alternating Geist Light (`#fafafa`) and Deep Obsidian (`#0c0c0d`) chapters, inspired by minimal SaaS editorial galleries:

1. **Chapter 1 — Minimal Nav & Monochrome ASCII Hero + Live Laptop UI (`#fafafa`)**:
   - Plain navigation bar with wordmark, 3 clean section links (`Engine`, `Companion`, `Compare`), `GitHub`, and one crisp `Download` action—no glass blur clutter or version pills.
   - Oversized 2-line max Geist Sans display headline (`Downloads, built in Rust.`), one concise supporting sentence, primary `Download for Windows` pill CTA + subtle `GitHub` pill, and honest Windows-first / planned macOS & Linux metadata.
   - Crisp, zero-dependency 60fps monochrome HTML5 `<canvas>` ASCII-dithered wave field framing the hero and laptop stage (high-contrast monochrome glyphs with subtle pointer-reactive accent pulse, clean headline clearance, and strict `prefers-reduced-motion` static fallback).
   - Oversized monochrome laptop bezel rendering a live, interactive mini-replica of the real PhierDL desktop UI refactored into a clean deep module (sidebar filters, search, pause/resume, honest `~` HLS size & `seg 48/142` Inspector telemetry, mobile/tablet Inspector summary, and inner light/dark chrome toggle).
2. **Chapter 2 — Deep Obsidian Engine Showcase (`#0c0c0d`)**:
   - Full-bleed dark contrast chapter presenting 3 unboxed, visual-first columns with custom diagrams and ≤ 15-word captions: 8-segment parallel HTTP range matrix, demuxed HLS `master.m3u8` audio auto-upgrade trace, and authenticated `127.0.0.1` Loopback Bridge + local SQLite / honest VBR telemetry.
3. **Chapter 3 — Browser Companion Split Showcase (`#fafafa`)**:
   - Asymmetric 2-column split: concise 3-step unpacked setup list (`chrome://extensions` and `about:debugging#/runtime/this-firefox` one-click copy chips + Pairing Token note + extension source link) paired with an authentic, interactive MV3 Stream Sniffer popup (`Connected · v0.1`, `HLS` / `MP4` / `SUB` detected streams, non-DRM scope footnote).
4. **Chapter 4 — Minimal Free & Open Source Comparison (`#fafafa`)**:
   - Unboxed, hairline-separated 4-row editorial comparison contrasting PhierDL against Browser Default and Legacy Paid Managers—zero fake SaaS pricing tiers.
5. **Chapter 5 — Obsidian Closing CTA & Editorial Footer (`#0c0c0d`)**:
   - Bold centered closing CTA (`Own your downloads.`) transitioning cleanly into an unboxed editorial footer featuring a full-width **"Support the Creator"** row crediting **Naphier (`@naphiertech`)** with non-truncating links to `Sponsor on GitHub`, `https://www.naphierawalie.tech/`, and `https://github.com/naphiertech`.

## User Stories

1. As a visitor arriving at PhierDL, I want a spacious first screen with a 2-line headline, one plain sentence, a clear Windows download CTA, crisp monochrome ASCII artwork, and a large interactive preview of the desktop app, so that the page feels calm and studio-crafted rather than cluttered.
2. As a visitor evaluating PhierDL before installing, I want to interact with the laptop preview—filtering Transfers and Categories, pausing or resuming a transfer, inspecting `~` HLS size and `seg 48/142` fragment telemetry, and toggling the inner app theme—so that I experience the real desktop UI directly.
3. As a visitor with `prefers-reduced-motion` enabled, I want the ASCII hero canvas to draw one crisp static composition with zero `requestAnimationFrame` loop, so that the site remains comfortable and accessible.
4. As a Windows user, I want every Download CTA to point directly to the latest GitHub Release (falling back cleanly to the canonical GitHub Releases URL if the API fails), alongside an honest note that macOS and Linux builds are planned.
5. As a user exploring how PhierDL works under the hood, I want a high-contrast dark section highlighting parallel HTTP segments, demuxed HLS audio preservation, and local-only SQLite / Loopback Bridge security in visual diagrams rather than dense walls of cards.
6. As a user setting up the Browser Companion, I want an interactive popup preview alongside a concise 3-step setup guide with copyable browser extension URLs and Pairing Token guidance.
7. As a visitor comparing options, I want a concise 4-row comparison confirming PhierDL is 100% free, open source, and zero-telemetry without fake pricing tiers.
8. As a user wanting to support ongoing development, I want an unboxed, clearly readable **"Support the Creator"** footer row crediting Naphier (`@naphiertech`) with direct links to GitHub Sponsors, `naphierawalie.tech`, and `@naphiertech`.
9. As a mobile visitor on a 390px screen, I want every headline, interactive laptop filter, Inspector summary, comparison table, and footer link to reflow cleanly with zero horizontal page overflow.

## Implementation Decisions

- **Alternating Light & Obsidian Chapters (ADR 0002)**: Use Geist Light (`#fafafa` ground, `#171717` ink) for Hero, Companion, and Comparison chapters, and Deep Obsidian (`#0c0c0d` ground, `#ededed` ink) for the Engine showcase and Closing CTA + Footer—stripping all decorative eyebrows, hero pills, numbered icon tiles, and bordered 6-card grids.
- **Deep Module Split for Interactive Laptop Preview**: Separate the interactive PhierDL desktop preview into a pure state/data module and focused sub-views behind a zero-prop public wrapper so callers and tests interact through one narrow seam while internal maintenance stays modular.
- **Monochrome ASCII-Magic Hero Canvas**: Render crisp Geist Mono characters (resolved via computed style so Canvas 2D never receives CSS `var(...)`) at 60fps across flowing monochrome wave ribbons with subtle pointer-reactive accent highlights, clean headline clearance, and reduced-motion static rendering.
- **Centralized Config & Resilient Release Loader**: Keep all creator, repository, platform, and fallback release metadata in one typed config module and fetch latest GitHub Releases server-side with ISR caching and unconditional static fallback.
- **Zero New Dependencies & Root Isolation**: Keep `website/` strictly isolated from the root Tauri/Vite app (`vite.config.ts` scoped to `src/**`) with zero additional npm packages.

## Testing Decisions

- **Seam 1 — Full Landing Page & Interactive Hero Integration Suite (Vitest + React Testing Library)**: Verify Windows GitHub Releases CTAs, honest macOS/Linux planned status, Browser Companion setup (`chrome://extensions`), Naphier creator support links (`Sponsor on GitHub`, `naphierawalie.tech`, `@naphiertech`), interactive Laptop PhierDL UI (status/category filters, pause/resume, HLS `~` & `seg 48/142` Inspector, inner theme toggle), valid Canvas 2D font resolution, and `prefers-reduced-motion` static fallback / unmount cleanup.
- **Seam 2 — Release Loader Contract & Production Build Verification**: Unit-test GitHub Releases resolution + fallback behavior, verify `website/` `pnpm test`, `pnpm typecheck`, `pnpm build`, and root desktop `pnpm typecheck` + `pnpm test`, plus live Browser QA across 1440px and 390px viewports.

## Out of Scope

- External UI libraries (`@uiarc/*` / shadcn installs), WebGL/Three.js, SaaS accounts/billing, or multi-page docs/blog routes.
- Building macOS/Linux desktop binaries or GitHub Release automation workflows.

## Further Notes

- Update `Status:` to `resolved` once the redesigned 5-chapter landing page passes all automated tests, builds, and visual Browser QA checks.
