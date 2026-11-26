# 02: Multi-connection segmented downloads, dynamic work-stealing & live segment inspector

**What to build:** Upgrade transfers to saturate bandwidth using multi-connection HTTP Range downloading with dynamic work-stealing into a single pre-allocated `.phierdl.part` file, while giving the user real-time visibility through the slide-over Inspector drawer featuring PhierDL's signature hairline-segmented live chunk progress bar and per-connection telemetry.

**Blocked by:** 01: Tracer bullet — Single-stream download end-to-end

**Status:** ready-for-agent

- [ ] When the server advertises `Accept-Ranges: bytes` and `Content-Length` exceeds the minimum split threshold, the engine splits the download across up to N concurrent connections (default 8, configurable 1–16) using `JoinSet`
- [ ] All segment workers write directly into a single pre-allocated `.phierdl.part` file via positional writes (no separate per-chunk files or final merge copy) and atomically rename on completion
- [ ] When a worker finishes its segment early and the largest remaining active segment has more than 1 MB unread, the coordinator atomically splits that segment at its midpoint and assigns the upper half to the idle worker
- [ ] Downloads whose server omits `Accept-Ranges` or `Content-Length` automatically fall back to a single-stream transfer cleanly
- [ ] Throttled telemetry snapshots (4–5 Hz while active, immediate on state change) stream aggregate speed, ETA, and per-segment byte progress to the frontend without UI jank
- [ ] Selecting a download opens the Inspector drawer displaying the hairline-segmented live chunk progress bar, per-connection state/speed in `tabular-nums` Geist Mono, source URL, and target file path
- [ ] Engine integration tests verify byte-exact multi-segment downloads, dynamic work-stealing with simulated slow/fast workers, and single-stream fallback against the local HTTP test server
- [ ] Frontend tests verify opening the Inspector and rendering live multi-segment progress bars from mocked IPC telemetry
