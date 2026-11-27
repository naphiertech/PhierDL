# 04: YouTube & video-site format picker and unified yt-dlp download engine

**What to build:** Enable real video and audio downloads from YouTube and other `yt-dlp`-supported media sites via right-click "Download with PhierDL" or direct URL paste, probing streams into a clean Geist quality/format picker and running transfers seamlessly inside PhierDL's unified download list, queues, categories, Inspector, notifications, and history.

**Blocked by:** 02: Pre-Save-As browser interception (MediaFire/Drive) & Confirm Download handoff dialog, 03: Managed media tools (yt-dlp & ffmpeg) detector, installer & Settings panel

**Status:** ready-for-agent

- [ ] Browser companion context menu `"Download with PhierDL"` supports `link`, `image`, `video`, `audio`, and `page` contexts so right-clicking a YouTube video player, thumbnail link, or watch page sends the active video URL (with cookies/referrer/user-agent) to PhierDL; pasting a video-site URL into New Download or accepting it from the clipboard banner triggers the same media-detection path
- [ ] PhierDL probes media URLs via `yt-dlp --dump-single-json --no-playlist` and opens a Geist **Media Format Picker** displaying video title, duration, and quality presets — defaulting to **Best Video (MP4)**, plus **1080p / 720p / 480p** and **Audio Only (MP3 / M4A)** — defaulting to single video (`--no-playlist`) with an opt-in playlist checkbox, and showing an inline one-click **Install yt-dlp** prompt if `yt-dlp` is not yet installed
- [ ] SQLite schema (via additive migration preserving existing v1 databases) and engine model persist transfer kind (`http` vs `media`) and selected format metadata; media transfers dispatch through the same queue `Semaphore` concurrency limits and auto-categorize into `Video` or `Audio` folders
- [ ] Managed `yt-dlp` execution streams live percentage, speed, ETA, and size events into PhierDL's download list and sidebar telemetry, and supports Pause (stopping `yt-dlp` while preserving `.part`), Resume (`--continue`), Cancel (with optional `.part` cleanup), Global/Per-download Speed Limit (`--limit-rate`), Notifications + Chimes, Open/Reveal, and post-completion Checksum Verification
- [ ] Inspector drawer displays media format/resolution and a clean single-bar live progress view for media downloads (instead of the HTTP multi-segment chunk bar)
- [ ] Offline Rust integration tests (using a deterministic stub `yt-dlp` runner) and Vitest UI tests verify format probing, preset argument generation, `--no-playlist` default vs opt-in, live progress parsing, Pause/Resume/Cancel, speed limit propagation, missing-tool inline install prompt, and Inspector rendering
