# 06: Settings shell, Light/Dark/System themes, Accent colors & keyboard navigation

**What to build:** Provide the persistent Settings view and full keyboard-first navigation across PhierDL, including Light (default `DESIGN.md` monochrome), Dark (inverted neutral graphite), and System theme modes plus a restrained Accent Color picker that preserves `DESIGN.md`'s hairline craft.

**Blocked by:** 01: Tracer bullet — Single-stream download end-to-end

**Status:** ready-for-agent

- [ ] Settings surface persists general preferences (default download directory with native folder picker, default max connections 1–16, auto-resume on startup) in SQLite
- [ ] Theme switcher supports Light (default `#fafafa`/`#ffffff`/`#171717`), Dark (neutral graphite ramp with 6–10% ink hairline borders), and System (`prefers-color-scheme`), applying instantly via CSS custom properties with zero flash on launch
- [ ] Accent Color selector defaults to Monochrome Ink and offers curated presets (including Vercel Blue `#0070f3`) plus custom hex input validated for >= 4.5:1 readable contrast; accent applies strictly to active progress bars, selected states, and focus rings (never chrome washes, glows, or gradients)
- [ ] Full keyboard navigation and shortcuts work consistently across the app (`Ctrl/Cmd+N` New Download, `Ctrl/Cmd+F` Search, `Space` Pause/Resume selected, `Delete` Remove selected, `Escape` close modals/inspector, arrow keys for list selection) with visible focus rings
- [ ] Frontend tests verify theme mode switching, custom accent contrast handling, settings persistence via IPC, and keyboard shortcut flows
