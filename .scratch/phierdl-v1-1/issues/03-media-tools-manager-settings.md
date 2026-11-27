# 03: Managed media tools (yt-dlp & ffmpeg) detector, installer & Settings panel

**What to build:** Let PhierDL automatically find `yt-dlp` and `ffmpeg` on the user's system or in its own managed local `bin` folder, and provide one-click in-app Install / Update controls in Settings → Media tools so end users can enable and keep video-site downloads working without manual CLI setup or a bloated installer.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Engine media-tool manager resolves `yt-dlp` and `ffmpeg` by checking PhierDL's managed local app-data `bin` folder first and system `PATH` second (automatically reusing an existing system `ffmpeg` such as WinGet), reporting installation status, source (`managed` / `system` / `missing`), resolved path, and detected version
- [ ] One-click managed install/update downloads official release binaries over HTTPS into PhierDL's managed `bin` directory with atomic temp-file swap (extracting `ffmpeg` safely when packaged as an archive) and supports injectable tool paths and download mirror URLs for offline testing
- [ ] Settings displays a Geist-compliant **Media tools** section showing `yt-dlp` and `ffmpeg` status, source, and version alongside one-click **Install** / **Update** actions and clear inline loading/error feedback
- [ ] Rust offline integration tests (against a local HTTP mirror and temporary directories) and Vitest Settings UI tests verify tool detection priority (`managed` over `system`), download/extraction/atomic swap, update flow, and error handling
