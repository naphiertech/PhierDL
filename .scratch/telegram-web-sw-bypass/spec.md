# Telegram Web Service Worker Virtual Download Bypass

Status: resolved

## Problem

When downloading files inside Telegram Web (`web.telegram.org`), Telegram's in-browser MTProto client fetches encrypted chunks over WebSockets, decrypts them client-side, and exposes a virtual same-origin Service Worker download URL such as `https://web.telegram.org/k/d/402617229`.

The browser extension intercepted this HTTPS URL and handed it off to the external PhierDL HTTP engine (`crates/engine/src/probe.rs`), which contacted `https://web.telegram.org/k/d/402617229` outside the browser's Service Worker context. Because no real file exists on Telegram's web server at that path, the server returned `HTTP 302` (`server returned HTTP 302 for https://web.telegram.org/k/d/402617229`), failing the transfer.

## Decisions

1. **Service Worker Virtual Download Filter ([`extensions/browser/filter.js`](../../extensions/browser/filter.js) & [`extensions/browser/filter.d.ts`](../../extensions/browser/filter.d.ts))**:
   - Exported `isServiceWorkerVirtualDownloadUrl(rawUrl)` matching known client-decrypted Service Worker download/stream prefixes (`web.telegram.org` `/k/d/`, `/a/download/`, `/z/download/`, `/k/stream/`; `webk.telegram.org` `/d/`, `/stream/`; `webz.telegram.org` `/download/`, `/stream/`).
   - Hooked `isServiceWorkerVirtualDownloadUrl` into `shouldInterceptDownload(item, config)` right after domain exclusion (and before the `.torrent` extension/MIME bypass) so the browser completes these downloads via its Service Worker instead of cancelling and handing them to PhierDL.
2. **Documentation & Release (`v1.2.5`)**:
   - Added unit assertions in [`src/test/extensionFilter.test.ts`](../../src/test/extensionFilter.test.ts) covering `.zip`, `.torrent`, `.mp4`, `.7z` virtual URLs and verifying direct binaries on `telegram.org` remain intercepted.
   - Documented the behavior in [`extensions/browser/README.md`](../../extensions/browser/README.md) and bumped `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `extensions/browser/manifest.json`, `src/components/SettingsView.tsx`, and `website/src/config/site.ts` to `1.2.5`.

## Verification

- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `pnpm typecheck && pnpm test`
- `pnpm --dir website typecheck && pnpm --dir website test && pnpm --dir website build`
