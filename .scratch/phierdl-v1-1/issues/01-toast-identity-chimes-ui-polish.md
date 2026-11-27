# 01: Windows notification identity (PhierDL icon), built-in chimes & toolbar/sidebar polish

**What to build:** Replace the fallback Windows PowerShell branding on native toast notifications with PhierDL's own display name and icon for both portable and installed runs, add subtle built-in notification sounds played natively from Rust so they work while minimized to the system tray, and fix the 1080px toolbar truncation and thick sidebar scrollbar.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] On Windows startup, PhierDL safely registers a per-user `HKCU` AppUserModelId (`dev.phierdl.app`) with display name `PhierDL` and its extracted `.ico` icon path (using zero `unsafe` code and zero admin elevation), and configures native toasts to use `dev.phierdl.app` so notifications display **PhierDL** and the PhierDL icon instead of **Windows PowerShell**
- [ ] Subtle, distinct built-in PCM WAV chimes are synthesized natively in Rust for completion events (download complete, queue complete) and attention events (download failed, link expired) and played asynchronously on a blocking worker thread so audio works even when minimized to the system tray
- [ ] Settings persists an **Enable notification sounds** toggle (default on, respecting existing per-event notification toggles) and exposes a **Test sound** button in Desktop & Notifications
- [ ] At the default 1080px window width, the main toolbar displays `All downloads` and the search input cleanly without mid-word truncation (while remaining overflow-safe down to 820px min-width), and the sidebar uses a slim monochrome scrollbar matching Light and Dark tokens
- [ ] Rust unit tests verify AUMID metadata construction, WAV chime generation, and event-to-chime routing cleanly offline; Vitest UI tests verify notification sound toggle persistence and Test sound invocation
