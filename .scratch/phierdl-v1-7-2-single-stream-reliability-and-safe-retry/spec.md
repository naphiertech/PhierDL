# PhierDL v1.7.2 — Single-Stream Large-File Reliability, Honest Connection Errors & Safe Retry/Resume

Status: resolved

## Problem

On large multi-hour single-connection downloads (e.g. 64.6 GB archives on `gofile.io`):

1. **Fake `"filesystem error"` on network disconnects**: `run_single_stream` and `run_multi_segment` wrapped HTTP stream truncation (`UnexpectedEof`) in `EngineError::Io`, displaying `"filesystem error: stream ended early at ... bytes"` when the remote host actually closed the TCP stream.
2. **Non-resetting retry counter**: `run_single_stream` (and `run_segment_worker` on partial progress) never reset `attempt` after a reconnect downloaded new bytes, so 5 spaced-out disconnects across a 2-hour download exhausted `max_retries = 4` and failed the transfer.
3. **Unsafe single-stream resume & Range handling**:
   - On resume, if a host's `HEAD` probe omitted `Accept-Ranges: bytes`, `run_single_stream` set `downloaded = 0` and called `File::create(temp_path)`, silently truncating an existing multi-GB `.phierdl.part` file to 0 bytes.
   - Mid-stream `Range: bytes=<offset>-` retries never validated `206 Partial Content` vs `200 OK` (a `200 OK` response appended onto offset `downloaded`) and did not clamp against actual `.part` size on disk or checkpoint `segments` on failure.
4. **Silent 0%-restart on missing `.part`**: If `.phierdl.part` was missing on disk, `retry_download` silently fell back to `restart_download()`, wiping `downloaded_bytes` and re-downloading from 0% without warning.

## Fix

### Error Classification (`crates/engine/src/error.rs`)
- Added `EngineError::StreamInterrupted(String)` (`"connection interrupted: {0}"`) and replaced `EngineError::Io(UnexpectedEof, ...)` in `crates/engine/src/transfer.rs`.

### Single-Stream & Segment Reliability (`crates/engine/src/transfer.rs`)
- Reset consecutive retry `attempt` whenever a reconnect streams new bytes (`bytes_this_attempt > 0`), bounded by `MAX_PROGRESS_RECONNECTS = 128` so multi-hour large files survive dozens of intermittent host drops without risking an infinite zero-progress loop.
- On single-stream resume (`resume && downloaded_bytes > 0`): open existing `.part` without truncating, clamp offset to actual disk file length (`min(downloaded_bytes, disk_len)`), truncate trailing unflushed bytes if needed, and complete immediately if `total_bytes == Some(downloaded)`.
- Always send `Range: bytes=<downloaded>-` when `downloaded > 0`, verify `206 Partial Content` + `Content-Range` start byte (and handle `416` when already at `total_bytes`), and fail cleanly with `RemoteFileChanged` if a server returns `200 OK` instead of corrupting or wiping `.part`.
- Flush, sync, and `checkpoint_progress` on `Failed`, `LinkExpired`, and `Cancelled` exits so SQLite always matches disk state.

### Safe Retry Guard (`crates/engine/src/engine.rs`)
- `retry_download` and `execute_download` (`launch.resume && downloaded_bytes > 0`) now return `EngineError::FileMissing` when `.phierdl.part` is missing on disk instead of silently restarting from 0%, letting the user explicitly choose **Restart**.

## Verification
- Added 3 regression tests in `crates/engine/tests/single_stream.rs`:
  - `single_stream_survives_many_spaced_disconnects_above_max_retries`
  - `single_stream_reports_connection_interrupted_and_retry_guards_missing_part`
  - `single_stream_resume_rejects_http_200_without_corrupting_or_wiping_part`
- Full workspace verification (`cargo clippy --workspace --all-targets --all-features -- -D warnings`, `cargo test --workspace`, `pnpm typecheck`, `pnpm test`, `pnpm build`) and standalone release rebuild (`target/release/phierdl-desktop.exe`).
