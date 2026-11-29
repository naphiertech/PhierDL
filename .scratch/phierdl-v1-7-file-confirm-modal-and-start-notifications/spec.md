# PhierDL v1.7 — Rich 2-Column File Confirm Modal, Single-Connection Default & Silent Auto-Start Notification

Status: resolved

## Problem

1. When `auto_start_browser_downloads` was enabled in Settings, browser-intercepted files (`.rar`, `.zip`, `.exe`, `.pdf`, etc.) started silently in the background with neither a confirmation popup nor a Windows desktop notification, whereas media links (`is_media = true`) always surfaced the rich 2-column `Download media` modal.
2. Even in confirm mode (`auto_start_browser_downloads = false`), non-media browser handoffs rendered a plain single-column form rather than a structured summary + quick-pick panel matching `Download media`.
3. Default connection count was `8`, which can trigger rate-limiting or range-rejection on strict file hosts when the user wants a safe single stream by default and optional 4× / 8× / 16× multi-connection bursts per download.
4. On Windows, bringing PhierDL from the background/tray over an active browser window can be blocked by Windows' foreground lock when relying only on `set_focus()`.

## Design & Behavior

### 1. 2-Column File Confirm Modal (`AddDownloadDialog.tsx`)
- Applies to all non-media browser handoffs (HTTP files such as `.rar`/`.zip`/`.exe`/`.pdf` and captured `blob:`/`data:` files), while manual `+ New download` stays compact single-column.
- Populates **instantly** from browser handoff metadata (`filename`, `fileSize`, `mime`, `url`, `categories`, `defaultDir`) with zero extra HTTP `HEAD` requests (protecting single-use file-host tokens).
- **Left `File summary` card**:
  - File-type icon, live display filename, metadata line (`<Category> · <Size or Size unknown> · <EXT>`).
  - `Source` host and resolved `Save to` folder preview (reflecting `autoCategorize` and custom folder overrides).
  - For HTTP file handoffs: **Connections** radio group (`Single (1 connection)` / `Balanced (4 connections)` / `Fast (8 connections)` / `Max (16 connections)`, plus a dynamic custom preset if `defaultMaxConnections` is configured to another integer), with keyboard arrow navigation and **Single (1)** pre-selected by default.
  - For captured `blob:`/`data:` handoffs: displays `Captured from browser · Instant local save` with no HTTP connection selector.
- **Right transfer options column**: matches `Download media` (`Filename`, `Destination folder` + `Browse`, `Queue` + `Speed limit (KB/s)` for HTTP or `Queue` for staged blobs, `Expected checksum`, and `Custom headers` with attached browser header count for HTTP). No duplicate numeric Connections input is shown when the left card owns the radio selector.

### 2. Default Connection Count (`Single = 1`)
- `AppSettings::default_with_dir` (`crates/engine/src/model.rs`) and frontend `DEFAULT_SETTINGS` (`src/App.tsx`) default `default_max_connections` to `1`.
- Users can still choose `4`, `8`, or `16` per download in the File Confirm modal or change their global default in Settings.

### 3. Silent Auto-Start Desktop Notification (`notify_on_browser_start`)
- Added `notify_on_browser_start: bool` (default `true`) to `AppSettings` (`crates/engine/src/model.rs`, SQLite persistence in `crates/engine/src/db.rs`, TypeScript `AppSettings`, and Settings → Native desktop notifications: *Notify when a browser download starts silently*).
- Added `AutoStartCallback` (`on_auto_start`) to `src-tauri/src/bridge.rs` (`build_bridge_router_with_callbacks` / `BridgeController::with_callbacks`), invoked only when an HTTP browser download auto-starts silently (`201 Created`, status != `Completed`).
- Fires a **silent (no chime)** clickable Windows WinRT toast (`Download started` / `<filename>`) that focuses PhierDL and highlights the row on click via `phierdl://notification-click`. Never fires on manual modal confirmation.

### 4. Windows Foreground Activation (`src-tauri/src/lib.rs`)
- Hardened `show_main_window` on Windows: after `show()`, `unminimize()`, and `set_focus()`, if the window is still unfocused, briefly pulses `set_always_on_top(true)` → `set_focus()` → `set_always_on_top(false)` so the Confirm modal pops cleanly in front of the browser.

## Verification
- Rust unit tests (`src-tauri/src/lib.rs`) & bridge contract tests (`src-tauri/tests/bridge_contract.rs`) verify `default_max_connections == 1`, `notify_on_browser_start` toggle/notification builder, and `on_auto_start` firing only on silent `201 Created` starts (not `202 Accepted` confirm handoffs).
- Vitest (`src/App.test.tsx`) verifies 2-column `File summary` rendering for HTTP and staged `blob:` handoffs, `Single (1 connection)` default + switching to `Fast (8 connections)`, and persisting `notifyOnBrowserStart` in Settings.
- Full workspace checks (`cargo clippy --workspace --all-targets --all-features -- -D warnings`, `cargo test --workspace`, `pnpm typecheck`, `pnpm test`, `pnpm build`) and standalone release build (`phierdl-desktop.exe`).
