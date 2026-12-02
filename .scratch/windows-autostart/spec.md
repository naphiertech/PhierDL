# Windows Auto-Start & Single-Instance Guard

Status: resolved

## Problem Statement

Users who rely on the PhierDL Browser Companion and background downloads currently have to manually open PhierDL after every Windows reboot. If PhierDL were started automatically at login into the system tray without single-instance handling, subsequently launching PhierDL from the Start Menu or Desktop shortcut would spawn a duplicate process that collides on the `127.0.0.1:47832` loopback bridge and SQLite database.

## Solution

1. **Opt-In Windows Auto-Start Setting (`launchOnStartup`, default `false`)**:
   - Persisted in SQLite `AppSettings` (`crates/engine/src/model.rs`, `crates/engine/src/db.rs`) as `launch_on_startup`.
   - Surfaced in Desktop `Settings → Desktop & Notifications → System tray, startup & clipboard` (`src/components/SettingsView.tsx`) as **`Launch PhierDL on Windows startup (starts in system tray)`**.
2. **Deep `autostart` Module (`src-tauri/src/autostart.rs`)**:
   - Uses the existing `winreg` crate with zero `unsafe` code to manage per-user `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\PhierDL = "\"<exe>\" --autostart"` (no admin elevation required).
   - Places registry access behind a private `RegistryStore` seam (`WinRegStore` adapter on Windows, `MemoryRegistryStore` fake in unit tests).
   - `update_settings` applies the registry change inside `tokio::task::spawn_blocking` **before** persisting to SQLite, rolling back both the registry and loopback bridge if persistence fails.
   - Explicit enable clears any stale `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run\PhierDL` Task Manager override so toggling on in Settings takes effect cleanly; startup reconciliation (`reconcile_on_startup`) self-heals a relocated/updated executable path without overriding a Task Manager disable flag.
3. **Zero-Flash Silent Tray Launch & Single-Instance Reveal**:
   - `src-tauri/tauri.conf.json` sets `"visible": false` on the `"main"` window so `--autostart` boots directly into the system tray with zero window flash (keeping the loopback bridge and tray menu active). Normal launches immediately reveal and focus the window in `setup()` (and fall back to showing the window if tray setup fails).
   - `tauri-plugin-single-instance = "2"` is registered first in `tauri::Builder`, revealing and focusing the existing tray/background window whenever a second instance is launched.
4. **Clean NSIS Post-Uninstall Registry Cleanup (`src-tauri/nsis/hooks.nsh`)**:
   - Wired via `bundle.windows.nsis.installerHooks` to remove `HKCU\...\Run\PhierDL`, `HKCU\...\StartupApproved\Run\PhierDL`, and `HKCU\Software\Classes\AppUserModelId\dev.phierdl.app` on uninstall.

## Verification

- Rust unit tests (`cargo test`): covers `autostart` flag parsing, quoted path formatting, enable/disable idempotency, Task Manager override clearing vs startup reconciliation self-healing, and `engine` SQLite persistence.
- Clippy (`cargo clippy --all-targets -- -D warnings`): enforces zero warnings, `unsafe_code = "forbid"`, and no `unwrap`/`expect`.
- Desktop frontend (`tsc --noEmit`, Vitest `App.test.tsx`, `vite build`): verifies default-off state and IPC persistence when toggling `Launch PhierDL on Windows startup (starts in system tray)`.
