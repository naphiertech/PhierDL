# 02: Pre-Save-As browser interception (MediaFire/Drive) & Confirm Download handoff dialog

**What to build:** Catch direct browser downloads from hosts like MediaFire, Google Drive, and redirect CDNs before the browser's File Explorer ("Save As") dialog opens, bring PhierDL to the front with a pre-filled Confirm Download dialog (or auto-start silently when configured), and keep silent browser fallback when PhierDL is offline.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] On Chromium browsers, the Manifest V3 companion extension intercepts downloads via `downloads.onDeterminingFilename` (falling back to `downloads.onCreated` on Firefox) using a catch-all default filter (empty extensions list = catch all real non-HTML, non-`blob:`/`data:` downloads) while still respecting `Min size (KB)`, optional extension allow-list, and `Excluded domains`
- [ ] Browser downloads are cancelled and erased only after PhierDL confirms acceptance over `127.0.0.1`; if PhierDL is offline, unauthorized, or declines, the extension calls `suggest()` cleanly so the browser saves the file normally with zero error interruption
- [ ] The authenticated loopback HTTP bridge supports confirmation-mode handoff: when **Auto-start browser downloads silently** is off (default), valid handoffs return `202 Accepted` immediately, emit a typed browser-handoff event with URL, filename, file size, referrer, and cookies/headers, and restore/focus the PhierDL window to display a pre-filled **Confirm Download** modal (`Download` starts the transfer; `Cancel` discards cleanly)
- [ ] When **Auto-start browser downloads silently** is enabled in Settings, direct non-media browser handoffs enqueue immediately (`201 Created`) without stealing window focus
- [ ] Loopback HTTP contract tests, pure extension interception filter unit tests, and Vitest UI tests verify `202` vs `201` modes, extensionless MediaFire/Drive matching, `text/html` exclusion, Confirm Download submission/cancellation, and Settings toggle persistence
