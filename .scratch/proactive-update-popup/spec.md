# Proactive Update Available Dialog & Background Update Polling

Status: resolved

## Problem

1. Previously, PhierDL only invoked `checkForUpdate()` once during initial React mount (`startupUpdateCheckedRef`), with no periodic timer and no window focus/visibility re-check. If PhierDL stayed open or in the tray while a new GitHub Release published, users had to manually navigate to **Settings → Check for updates** before seeing the update.
2. When an update was detected on launch, only a quiet top `role="status"` banner appeared rather than a prominent modal dialog.

## Decisions

1. **Modal Update Prompt ([`src/components/UpdateAvailableDialog.tsx`](../../src/components/UpdateAvailableDialog.tsx))**:
   - Added a `role="dialog"` modal popup displaying the new version, installed version, release notes (`body`), download/install progress, error feedback, **Later** dismissal (keeping the top banner visible), and **Update & Restart** (reusing the active-download confirmation guard).
2. **Startup + Periodic + Focus Checks ([`src/App.tsx`](../../src/App.tsx))**:
   - Extracted `runAutoUpdateCheck(force)` guarded by `settings.autoCheckUpdates ?? true` and a single-flight lock.
   - Invokes on startup (`force = true`), every 30 minutes via `setInterval` (`force = true`), and on window `focus` / `visibilitychange` (`visibilityState === "visible"`, throttled to >= 10 minutes between checks).
   - Tracks `promptedUpdateVersionRef` so dismissing **Later** does not re-open the same modal on subsequent focus events while still prompting automatically for a newer version.
3. **Version Sync (`v1.2.3`)**:
   - Bumped `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `extensions/browser/manifest.json`, `src/components/SettingsView.tsx`, and `website/src/config/site.ts` to `1.2.3`.

## Verification

- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `pnpm typecheck`
- `pnpm test` (includes new startup modal + throttled focus re-check tests in [`src/App.test.tsx`](../../src/App.test.tsx))
- `pnpm --dir website typecheck && pnpm --dir website test && pnpm --dir website build`
