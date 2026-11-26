# 10: Authenticated loopback HTTP bridge & Manifest V3 browser companion extension

**What to build:** Enable seamless browser download handoff across Chrome, Edge, Brave, and Firefox via an authenticated `127.0.0.1` loopback HTTP API in the desktop shell and a lightweight Manifest V3 companion extension that forwards cookies and headers and falls back silently when PhierDL is offline.

**Blocked by:** 03: Pause, resume, cancel, crash recovery & expired-link refresh, 05: Named queues, concurrency limits & time-window scheduling, 06: Settings shell, Light/Dark/System themes, Accent colors & keyboard navigation

**Status:** ready-for-agent

- [ ] Desktop shell runs an HTTP server bound strictly to `127.0.0.1:<port>` (configurable port, never `0.0.0.0`) exposing unauthenticated `GET /health` and bearer-token-protected `POST /api/v1/downloads` and `POST /api/v1/downloads/:id/refresh`
- [ ] Settings displays the loopback port and cryptographically generated pairing token with one-click copy and token regeneration persisted in SQLite
- [ ] Manifest V3 companion extension supports Chromium browsers and Firefox, intercepts downloads matching configurable minimum size, extension, and domain filters, and provides a right-click "Download with PhierDL" context-menu item
- [ ] Extension forwards URL, suggested filename, cookies, `Referer`, and `User-Agent` to PhierDL and cancels the browser's duplicate download only after PhierDL confirms acceptance; if `/health` is unreachable or handoff fails, the browser downloads normally without error interruption
- [ ] Loopback HTTP contract tests verify `/health`, `401` rejection on missing/invalid bearer tokens, valid download submission with headers/cookies and target queue, and `NeedsRefresh` link replacement
