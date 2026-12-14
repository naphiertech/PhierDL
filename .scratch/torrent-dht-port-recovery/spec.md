# Torrent Persistent DHT Port Recovery

Status: resolved

## Problem

When PhierDL previously initialized `librqbit::Session` with `torrent_listen_port = 0` (Auto), [`crates/engine/src/torrent.rs`](../../crates/engine/src/torrent.rs) passed `DhtSessionConfig { port: None, .. }`. Inside `librqbit-dht`, `port: None` instructs `PersistentDht` to reuse `stored_port` from `%LOCALAPPDATA%\PhierDL\torrent\dht.json`.

After a reboot, Hyper-V, or WSL startup on Windows, previously free ephemeral UDP ports saved in `dht.json` (such as `65276`) frequently become part of Windows' dynamic UDP excluded port ranges (`netsh interface ipv4/ipv6 show excludedportrange protocol=udp`), causing `Session::new_with_opts` to fail on every torrent start or probe with:

`filesystem error: failed to initialize BitTorrent session: error initializing persistent DHT`

## Decisions

1. **Always pass `port: Some(listen_port)` in `DhtSessionConfig`** ([`crates/engine/src/torrent.rs`](../../crates/engine/src/torrent.rs)):
   - Passing `Some(0)` explicitly asks the OS for a fresh available ephemeral UDP port while still preserving and loading the saved DHT routing table from `dht.json`.
2. **Resilient Fallback on Bind/Persistence Failure**:
   - Extracted `build_session_options(...)`. If initial `Session::new_with_opts` fails while `dht_enabled || listen_port > 0`, `TorrentRuntime::get_or_init_session` logs the full cause (`{primary_err:#}`) and falls back once to port `0` with non-persistent in-memory DHT so an occupied custom port or unwritable `dht.json` does not block torrent transfers.
   - Surface chained anyhow causes via `{err:#}` in `EngineError::Io`.
3. **Version Sync (`v1.2.4`)**:
   - Bumped `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `extensions/browser/manifest.json`, `src/components/SettingsView.tsx`, and `website/src/config/site.ts` to `1.2.4`.

## Verification

- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace` (includes `auto_listen_port_sets_explicit_zero_for_dht` and `recovers_when_persisted_dht_port_is_occupied` in `crates/engine/src/torrent.rs`)
- `pnpm typecheck && pnpm test`
- `pnpm --dir website typecheck && pnpm --dir website test && pnpm --dir website build`
