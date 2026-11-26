# 04: Live global & per-download speed limiting

**What to build:** Give users smooth, live-adjustable bandwidth caps globally and per download so PhierDL can run alongside video calls and browsing without pausing or restarting active transfers.

**Blocked by:** 02: Multi-connection segmented downloads, dynamic work-stealing & live segment inspector

**Status:** ready-for-agent

- [ ] Shared async token-bucket rate limiter enforces both a toggleable global cap and optional per-download caps smoothly across all active segment workers
- [ ] Changing or toggling the global or per-download speed limit takes effect immediately on running downloads without pausing or reconnecting
- [ ] Speed-limit preferences persist in SQLite settings and restore on app launch
- [ ] Main toolbar provides a compact live Speed Limit toggle and rate input; New Download dialog and Inspector expose optional per-download speed caps with Geist Mono `tabular-nums` units
- [ ] Engine integration tests verify that both global and per-download caps bound observed transfer throughput within expected tolerances and update live mid-transfer
- [ ] Frontend tests verify toggling and updating global and per-download speed limits through the typed IPC client
