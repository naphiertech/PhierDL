# PhierDL v1.7.1 — Paused Queue Visibility & Automatic Unpause Recovery

Status: resolved

## Root Cause

Clicking **Pause queue** (`⏸`) on a queue (such as `Default`) sets `QueueRuntime.manual_paused = true` strictly in memory in `crates/engine/src/engine.rs`:

1. `QueueRecord` did not expose `is_paused`, `pause_queue` / `start_queue` did not emit `EngineEvent::QueueUpdated`, and the sidebar/list UI gave zero visual indication that the queue was paused.
2. Any new download added later into that queue stayed silently stuck in `Queued` (`dispatch_queue` returned early on `!rt.manual_paused`).
3. Clicking **Resume all** (`▶` in the top toolbar) skipped `Queued` rows and never cleared `manual_paused`; clicking per-item **Restart**, **Resume**, or **Refresh link** also failed to clear `manual_paused`, leaving the user trapped with a download permanently stuck in `Queued`.

## Fix

### Rust Engine (`crates/engine/src/{model,db,engine}.rs`)
- Added `is_paused: bool` (`#[serde(default)]`, hydrated from `QueueRuntime.manual_paused`) to `QueueRecord`.
- Emitted `EngineEvent::QueueUpdated` from `pause_queue`, `start_queue`, schedule-window openings, and `clear_queue_manual_pause` so the desktop UI stays in sync in real time.
- Added `clear_queue_manual_pause` and invoked it from `resume_download`, `restart_download`, `refresh_download_link`, and `resume_all`.
- Updated `resume_all` to unpause all manually paused queues, resume `Paused` items, and dispatch all queues so stuck `Queued` items start immediately.

### Desktop UI (`src/{types/download.ts,App.tsx,components/Sidebar.tsx,components/DownloadList.tsx}`)
- Added a `Paused` badge on manually paused queues in `Sidebar.tsx` and highlighted their `Start queue` (`▶`) button.
- Added an inline status banner in `App.tsx` whenever a manually paused queue is holding back waiting `Queued` downloads (or when viewing a paused queue), with a one-click **Resume queue** action.
- Updated `DownloadList.tsx` to display `Queue paused` instead of bare `Queued` when an item's queue is manually paused.

## Verification
- Rust regression test `paused_default_queue_recovers_via_resume_all_restart_and_resume` in `crates/engine/tests/batch_b.rs` (reproduced RED before fix, GREEN after fix).
- Vitest regression test in `src/App.test.tsx` verifying the sidebar `Paused` badge, `Queue paused` row status, inline `Resume queue` banner, and live clearing on `queue_updated`.
- Full workspace verification (`cargo clippy`, `cargo test --workspace`, `pnpm typecheck`, `pnpm test`, `pnpm build`) and standalone release rebuild (`target/release/phierdl-desktop.exe`).
