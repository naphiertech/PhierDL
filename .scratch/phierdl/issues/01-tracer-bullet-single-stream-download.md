# 01: Tracer bullet — Single-stream download end-to-end

**What to build:** Stand up the working PhierDL desktop app end to end so a user can paste an HTTP or HTTPS URL (with optional filename, destination folder, and custom request headers), watch live speed and byte progress inside a calm Geist monochrome desktop window, and get the finished file atomically saved to disk and recorded in SQLite. This slice scaffolds the two-crate Rust workspace (`phierdl-engine` + Tauri v2 desktop shell) and the Vite + React 19 + strict TypeScript + Tailwind v4 frontend with bundled Geist fonts, Lucide icons, SQLite WAL persistence via a dedicated DB actor, typed Tauri IPC commands and event streaming, and both high-level testing seams (local HTTP integration server for the engine and mocked typed IPC client for the UI).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Two-crate Cargo workspace (`phierdl-engine` library with zero GUI dependencies, plus thin Tauri v2 desktop shell) and `pnpm`-managed React 19 + strict TypeScript + Tailwind v4 frontend build cleanly
- [ ] Embedded SQLite migrations initialize WAL mode and core tables (`downloads`, `segments`, `queues`, `categories`, `settings`) through a dedicated single-threaded DB actor inside `phierdl-engine`
- [ ] Adding an HTTP/HTTPS URL probes redirects, `Content-Disposition` filename, `Content-Length`, `Accept-Ranges`, `ETag`, and `Last-Modified`, streams bytes into a `.phierdl.part` file, and atomically renames to the final filename on completion
- [ ] Download state transitions strictly enforce `Queued`, `Probing`, `Downloading`, `Completed`, and `Failed` with typed `thiserror` errors and zero `unwrap()`/`expect()` in production paths
- [ ] Minimal Geist monochrome 2-pane UI shell (`#fafafa` canvas, `#ffffff` elevated surfaces, `1px #ebebeb` hairlines, 6px square app buttons, `tabular-nums` Geist Mono metrics) lets a user add a download and view live speed, downloaded bytes, percentage, and completion state
- [ ] Engine integration tests drive `DownloadEngine` against a real local in-process HTTP server (known length, unknown length, redirect, `Content-Disposition`) and assert byte-exact output and persisted SQLite state
- [ ] Frontend Vitest + Testing Library test mocks only the typed IPC client module and verifies adding a download and rendering live progress updates
