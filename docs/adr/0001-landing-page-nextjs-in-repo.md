# 0001 — Host the Landing Page in `website/` Using Next.js (App Router)

Status: accepted

We place the public PhierDL landing page inside this repository under `website/` as an isolated **Next.js (App Router) + TypeScript + Tailwind CSS v4** application targeting Vercel, rather than reusing the root Vite + Tauri workspace or creating a separate repository. Keeping `website/` in-repo keeps marketing copy, Geist design tokens (`DESIGN.md`), and specs synchronized with product releases in a single commit history, while isolating its `package.json` prevents any interference with Tauri's desktop bundle (`dist/`). Next.js was chosen over Vite and Astro for native `next/font/google` Geist loading, built-in SEO/OpenGraph metadata routes, server-side GitHub Releases tag resolution with safe fallback, and zero-friction expansion to `/docs` or `/changelog` on Vercel.

## Considered Options

- **Vite + React 19 SPA**: Matches the desktop frontend stack, but lacks built-in static/SSR SEO, OpenGraph image routes, and server-side release metadata fetching without extra tooling.
- **Astro + React islands**: Minimal client JS for static pages, but introduces a second component/templating language alongside React for the interactive laptop UI preview.
- **Separate repository**: Avoids multi-app tooling in one repo, but causes design tokens, specs, and release notes to drift out of sync with the desktop app.

## Consequences

- Vercel deploys with **Root Directory** set to `website`, completely independent of root `pnpm build` and Cargo builds.
- Root `pnpm` scripts and `src-tauri` remain untouched; `website/` manages its own dependencies, tests, and typechecks.
