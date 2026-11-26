# 03: Pause, resume, cancel, crash recovery & expired-link refresh

**What to build:** Make every download resilient to user pauses, cancellations, network drops, transient server failures, app crashes, and expired signed URLs so users never lose already-downloaded bytes.

**Blocked by:** 02: Multi-connection segmented downloads, dynamic work-stealing & live segment inspector

**Status:** ready-for-agent

- [ ] Users can pause, resume, cancel (with choice to delete or keep `.phierdl.part`), retry failed transfers, or restart any download cleanly via `CancellationToken` coordination
- [ ] Active segment offsets checkpoint to SQLite roughly every 500ms and synchronously on pause, failure, `NeedsRefresh`, and graceful app shutdown; interrupted transfers restore safely on next launch
- [ ] Resuming a transfer re-probes `ETag`, `Last-Modified`, and `Content-Length`; if the remote file changed, PhierDL warns the user and offers a clean restart instead of corrupting the partial file
- [ ] Transient network drops, timeouts, and 5xx errors automatically retry with jittered exponential backoff up to a configurable limit; per-worker 429/503 responses gracefully scale down active workers for that download
- [ ] HTTP 401, 403, and 410 responses transition the download to `NeedsRefresh` while preserving partial bytes; users can supply a refreshed URL and/or headers/cookies in the Inspector and resume from persisted offsets
- [ ] Engine integration tests verify pause/resume across a full engine restart, dropped mid-stream recovery, 429 worker scale-down, `ETag` mutation conflict warning, and `403` `NeedsRefresh` link swap
- [ ] Frontend tests verify Pause/Resume/Cancel controls and the Inspector's expired-link refresh submission flow
