# GPL-3.0 Relicensing & Updater Manifest Proxy

Status: resolved

## Problem

1. PhierDL was previously licensed under `MIT`, which permits proprietary closed-source commercial rebrands without sharing source modifications.
2. The maintainer needed aggregate download and active-check visibility (version adoption and daily checks) without adding telemetry code to the desktop client or exposing a public `/admin` route in the open-source web repository.

## Decisions

1. **License Switch (`MIT` -> `GPL-3.0-only`)**:
   - Added GNU General Public License v3.0 at [`LICENSE`](../../LICENSE) and updated [`Cargo.toml`](../../Cargo.toml), [`package.json`](../../package.json), and [`README.md`](../../README.md) for `v1.2.2+`.
2. **Privacy-Preserving Updater Proxy (`website/src/app/api/update/latest.json/route.ts`)**:
   - Added a stateless proxy route that strictly validates `?v={{current_version}}&target={{target}}&arch={{arch}}` against SemVer and platform/arch allow-lists, reads Vercel's `x-vercel-ip-country` ISO-3166-1 alpha-2 country header (with `"XX"` fallback), computes a one-way daily-salted SHA-256 hash in memory (`dayUtc + salt + ip`) to count daily hits + approximate unique devices (and daily country totals) via Supabase RPC `record_update_check`, and returns GitHub Releases' `latest.json` verbatim.
   - Configured [`src-tauri/tauri.conf.json`](../../src-tauri/tauri.conf.json) with the proxy as the primary updater endpoint and `https://github.com/naphiertech/PhierDL/releases/latest/download/latest.json` as an automatic fallback.
   - Zero raw IPs, device IDs, or personal download histories are ever stored or sent; updater checks fail open if Supabase env vars are missing or unreachable.
3. **Private Local Admin Dashboard (`PhierDL-ADMIN`)**:
   - Built completely outside this public repository in a standalone local Tauri v2 desktop app (`C:\Users\NaphierNODE\Documents\RustPROJECTS\PhierDL-ADMIN`).

## Verification

- `pnpm --dir website typecheck`
- `pnpm --dir website test` (includes `website/src/test/update-proxy.test.ts` and `website/src/test/releases.test.ts`)
- `pnpm --dir website build`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `pnpm typecheck && pnpm test`
