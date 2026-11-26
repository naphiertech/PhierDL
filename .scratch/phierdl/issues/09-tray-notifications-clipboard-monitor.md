# 09: System tray, close-to-tray, native notifications & quiet clipboard monitor

**What to build:** Integrate PhierDL cleanly into the desktop OS with a resident system tray, configurable close-to-tray behavior, native desktop notifications, and a quiet, deduplicated clipboard URL monitor that never steals focus.

**Blocked by:** 03: Pause, resume, cancel, crash recovery & expired-link refresh, 04: Live global & per-download speed limiting, 06: Settings shell, Light/Dark/System themes, Accent colors & keyboard navigation

**Status:** ready-for-agent

- [ ] Closing the main window minimizes PhierDL to the system tray by default (configurable in Settings to quit instead) while keeping active downloads running
- [ ] System tray menu exposes Show/Hide Window, Pause All, Resume All, Quick Speed Limit toggle, and Quit
- [ ] Native desktop notifications fire for download completion, download failure, `NeedsRefresh` link expiry, and queue completion, with per-event toggles persisted in Settings
- [ ] Optional clipboard monitoring (toggleable in Settings) detects newly copied HTTP/HTTPS downloadable URLs, deduplicates repeated reads, and surfaces a quiet in-app banner (or subtle notification) offering one-click Add Download without focus-stealing modals
- [ ] Frontend tests verify clipboard banner display, deduplication, dismiss/accept actions, and tray/notification Settings persistence
