# Torrent Auto-Categorization & Dedicated Subfolder Organization

Status: resolved

## Problem Statement

When a user downloads multi-file BitTorrent transfers (such as movies bundled with subtitles, cover art, and tracker `.txt` notes, or multi-episode anime packs), PhierDL drops every file from those torrents loosely into the root `Downloads\PhierDL` folder instead of organizing them into the matching **Category** directory and isolating each multi-file transfer inside its own named subfolder.

As a result:
- Loose `.mp4`, `.srt`, `.jpg`, `.txt`, and shared `Subs` folders from multiple unrelated movie torrents pile up in `Downloads\PhierDL` right beside the **Category** folders (`Video`, `Audio`, `Documents`, `Archives`, `Software`, `Images`, `Other`).
- Multi-file movie/anime torrents are left uncategorized in the sidebar (showing `Video: 1` for a single-file `.mkv` while multi-file movie torrents are missing from `Video`).
- Multiple torrents that contain identically named helper folders (such as `Subs`) or tracker notes collide and overwrite one another in the shared root directory.
- Inspecting or revealing a completed multi-file torrent transfer points to the cluttered root folder instead of the transfer's own directory.
- Removing a multi-file torrent transfer with "Also delete downloaded file(s) from disk" enabled removes the row from PhierDL's list while silently leaving all downloaded files (e.g. a 1.7 GB `.mp4` plus `.jpg`/`.txt` files) behind on disk.

## Solution

Organize every BitTorrent **Transfer** cleanly and predictably on disk and in the sidebar:

1. **Primary-file Category routing**: When auto-categorization is enabled and the user has not chosen a custom destination folder or explicit **Category**, classify multi-file torrents using their largest selected file (for example, a 1.6 GB `.mp4` bundled with a 38 KB `.jpg` and 1 KB `.txt` classifies as **Video** and routes into `Downloads\PhierDL\Video`).
2. **Dedicated subfolder isolation for multi-file torrents**: Every multi-file torrent transfer (two or more files in torrent metadata) downloads into its own sanitized, collision-safe named subfolder inside the resolved destination directory (e.g. `Downloads\PhierDL\Video\PAW Patrol The Dino Movie (2026) [1080p] [BluRay]\`), while single-file torrents continue saving cleanly as a single file inside their **Category** directory (e.g. `Downloads\PhierDL\Video\[Judas] Beerus - S01E08.mkv`).
3. **Consistent handling for unprobed magnet links**: Magnet **Transfers** started immediately without pre-fetching metadata still stage inside an isolated transfer folder (never spilling loose files into the root download directory) and resolve their final **Category** and organized location once peer metadata arrives.
4. **Accurate UI preview, sidebar counts, reveal, and safe deletion**: The add-transfer dialog previews the resolved **Category** and subfolder before starting; sidebar **Category** counts include multi-file torrent **Transfers**; **Reveal** opens the transfer's dedicated folder (or single file); and removing a multi-file torrent with file deletion removes only that torrent's dedicated folder cleanly.

## User Stories

1. As a PhierDL user downloading a multi-file movie torrent containing a `.mp4`, `.srt`, `.jpg`, and `.txt`, I want PhierDL to classify the **Transfer** as **Video** based on the primary `.mp4` file, so that it appears under the **Video** **Category** in the sidebar.
2. As a PhierDL user downloading a multi-file movie torrent with auto-categorization enabled, I want all files in that torrent placed inside a dedicated folder named after the torrent under `Downloads\PhierDL\Video\<Torrent Name>\`, so that `Downloads\PhierDL` and `Downloads\PhierDL\Video` never accumulate loose `.txt`, `.jpg`, or `Subs` clutter.
3. As a PhierDL user downloading two different movie torrents that both include a `Subs` folder or `YTSProxies.com.txt`, I want each torrent isolated in its own named subfolder, so that files from one movie never overwrite or mix with files from another movie.
4. As a PhierDL user downloading a single-file anime torrent (one `.mkv` file), I want PhierDL to save that file directly inside `Downloads\PhierDL\Video\<Filename>.mkv` without creating a redundant single-file wrapper folder, so that single-file torrents match the cleanliness of direct HTTP and media **Transfers**.
5. As a PhierDL user downloading a multi-file torrent where I unchecked the video file and only selected a `.pdf` or `.flac` track, I want auto-categorization to classify the **Transfer** using the largest *selected* file rather than unchecked files, so that my chosen files land in the right **Category** folder.
6. As a PhierDL user downloading a multi-file music album torrent (`.flac`/`.mp3` files plus `cover.jpg` and `info.txt`), I want PhierDL to route the torrent folder into `Downloads\PhierDL\Audio\<Album Name>\`, so that music packs stay organized under **Audio**.
7. As a PhierDL user downloading a multi-file software or ISO torrent (`.exe`/`.iso` plus `README.txt`), I want PhierDL to route the torrent folder into `Downloads\PhierDL\Software\<Package Name>\`, so that installers stay organized under **Software**.
8. As a PhierDL user downloading a multi-file archive torrent (`.zip`/`.7z`/`.rar` parts plus `.nfo`), I want PhierDL to route the torrent folder into `Downloads\PhierDL\Archives\<Archive Pack>\`, so that archives stay organized under **Archives**.
9. As a PhierDL user downloading a multi-file torrent whose largest file has an unrecognized extension, I want PhierDL to classify it under **Other** and place it in `Downloads\PhierDL\Other\<Torrent Name>\`, so that it still never pollutes the root `Downloads\PhierDL` folder.
10. As a PhierDL user who turns off automatic categorization in Settings, I want multi-file torrents to still download into `Downloads\PhierDL\<Torrent Name>\` (their own dedicated subfolder) rather than spilling loose files into `Downloads\PhierDL\`, so that torrent files remain grouped even without **Category** folders.
11. As a PhierDL user who picks a custom destination folder in the Add Download dialog for a multi-file torrent, I want PhierDL to place the torrent inside `<Custom Folder>\<Torrent Name>\` without overriding my chosen directory with auto-categorization, so that my explicit folder choice is respected while keeping files grouped.
12. As a PhierDL user who starts a `magnet:` link immediately without clicking "Fetch files first", I want PhierDL to prevent loose files from spilling into the root download directory and still organize the completed **Transfer** into the right **Category** and named folder once peer metadata resolves, so that instant magnet downloads stay just as tidy as `.torrent` files.
13. As a PhierDL user downloading the same multi-file torrent name twice with the `auto_rename` duplicate policy, I want PhierDL to create a collision-safe folder name (such as `<Torrent Name> (2)`), so that existing completed downloads are not clobbered.
14. As a PhierDL user previewing a probed `.torrent` in the Add Download dialog, I want the destination preview to display the resolved **Category** folder and torrent subfolder before I click Download, so that I know exactly where the files will be saved.
15. As a PhierDL user clicking **Reveal** (Show in folder) on a completed multi-file torrent **Transfer**, I want File Explorer to open or highlight that torrent's dedicated subfolder (never the root `Downloads\PhierDL` folder), so that I land directly on my movie or season pack.
16. As a PhierDL user clicking **Open file** on a completed multi-file torrent **Transfer**, I want PhierDL to open the transfer's dedicated folder (or primary playable/document file cleanly) without opening the unrelated root folder, so that playback and inspection take one click.
17. As a PhierDL user inspecting a multi-file torrent **Transfer** in the Inspector drawer, I want `Saved path` to display the transfer's dedicated subfolder path rather than `Downloads\PhierDL`, so that the displayed path matches reality on disk.
18. As a PhierDL user choosing **Remove** with "Also delete downloaded file(s) from disk" on a multi-file torrent **Transfer**, I want PhierDL to delete only that transfer's dedicated subfolder and never delete the root download directory or any **Category** directory, so that cleanup is thorough and safe.
19. As a PhierDL user choosing **Remove** with "Also delete downloaded file(s) from disk" on a legacy multi-file torrent **Transfer** that was previously saved flat into `Downloads\PhierDL\` (from an earlier version before dedicated subfolders), I want PhierDL to delete each individual file belonging to that torrent (plus any now-empty torrent-owned subdirectories) without deleting sibling transfers or the root folder, so that deleting older torrents actually frees disk space.
20. As a PhierDL user deleting an active (downloading or seeding) or paused multi-file torrent **Transfer** with "Also delete downloaded file(s) from disk", I want PhierDL to release the BitTorrent engine's file handles first and verify the files are removed from disk, so that Windows file locks never silently leave multi-gigabyte files orphaned on disk.
21. As a PhierDL user pausing and resuming a multi-file torrent **Transfer** across an app restart, I want PhierDL to resume into the exact same dedicated subfolder path persisted on the **Transfer** record, so that previously downloaded pieces are reused without re-downloading or creating duplicate folders.
22. As a PhierDL user with a torrent whose metadata name contains Windows-illegal path characters (`:`, `*`, `?`, `<`, `>`, `|`, trailing dots/spaces) or path traversal segments (`..`), I want PhierDL to sanitize the subfolder name cleanly before creating it, so that folder creation never fails or escapes the destination directory.
23. As a PhierDL user receiving a `.torrent` **Handoff** from the **Browser Companion**, I want the same primary-file **Category** and dedicated-subfolder rules to apply automatically, so that browser-initiated torrents are organized identically to locally opened `.torrent` files.

## Implementation Decisions

- **Primary-file Category classifier (Engine categorization & torrent domain)**:
  - Introduce a pure, deterministic classification helper that selects the **Category** for a torrent **Transfer** from its file list: pick the largest *selected* file (falling back to the largest file overall if selection is empty/unfiltered) and classify its filename against the active **Category** extension rules (with standard fallback to **Other** when auto-categorization is enabled).
  - Preserve existing behavior for explicit user-selected **Category** or custom destination directory: if the user explicitly chose a destination folder, keep that base directory and do not override it with a **Category** subfolder.
  - When a torrent is classified from metadata (at enqueue time for `.torrent` files/probed transfers, or upon metadata resolution for unprobed `magnet:` links), persist the resolved `category_id` on the **Transfer** record and emit an update event so sidebar **Category** counts stay accurate in real time.

- **Dedicated output subfolder resolution (Engine transfer lifecycle & BitTorrent runtime)**:
  - Distinguish single-file torrents (`files.len() == 1`) from multi-file torrents (`files.len() > 1`) when computing the BitTorrent runtime `output_folder`:
    - **Single-file torrent**: pass the resolved base/**Category** directory directly as `output_folder`, and record `final_path` as `<output_dir>/<single_file_path>`.
    - **Multi-file torrent**: compute a dedicated sanitized subfolder `<output_dir>/<sanitized_torrent_name>` (applying the configured duplicate policy on initial creation when a non-empty colliding directory already exists for a fresh transfer, while reusing the persisted `destination_dir` / `final_path` verbatim on pause/resume or restart). Pass that dedicated subfolder as `output_folder` to the BitTorrent runtime so all torrent files and nested subdirectories (such as `Subs/`) stay strictly contained inside it.
  - Record `final_path` for multi-file torrents as that dedicated subfolder path (never the parent **Category** or root `Downloads\PhierDL` folder).

- **Deferred organization for unprobed `magnet:` Transfers**:
  - When a `magnet:` **Transfer** starts without prior metadata (file list unknown at enqueue time), never pass the bare root download directory directly as the BitTorrent `output_folder`. Instead, assign an isolated transfer subfolder derived from the sanitized `dn=` display name (or infohash fallback) inside the initial base/inferred **Category** directory.
  - Once peer metadata resolves:
    - Update `category_id` using the primary-file classifier if no explicit **Category** was set.
    - On completion, if auto-categorization is enabled, no custom destination directory was explicitly requested, and the resolved **Category** directory differs from the staging parent (or a single-file magnet was staged inside a temporary wrapper folder), cleanly move the completed file or dedicated torrent folder into the resolved **Category** directory (handling cross-directory move and duplicate collision safely) and update `destination_dir` and `final_path` in SQLite before transitioning to `Completed` / `Seeding`.
    - Ensure the BitTorrent session handle is cleanly detached/paused prior to any post-completion move so Windows file locks never block renaming/moving completed files.

- **Safe and reliable disk deletion (Engine removal & cancellation path)**:
  - Keep strict path safety when deleting files on removal with disk deletion: never remove the default download root or any **Category** directory itself.
  - When a torrent **Transfer** owns a dedicated subfolder strictly nested inside its base/**Category** directory, remove that dedicated subfolder cleanly after detaching any active BitTorrent session handle so Windows file handles are released before deletion.
  - When a legacy torrent **Transfer** (from earlier versions) has its recorded path equal to its base directory (flat layout), fall back to deleting each relative file path listed in the transfer's persisted torrent file manifest (validating each relative path stays strictly inside the base directory against traversal), then prune any now-empty torrent-owned subdirectories without ever removing the base directory or unrelated sibling files.
  - Apply the same handle-release-then-delete discipline when cancelling an active torrent transfer with partial-file deletion enabled, ensuring files are actually removed rather than silently left orphaned on Windows.

- **Frontend Add-Download preview parity (Desktop UI)**:
  - Update the torrent destination preview in the add-transfer dialog to mirror the engine's primary-file **Category** classification and multi-file `<Torrent Name>` subfolder path as soon as torrent metadata is probed (and recompute live if the user checks/unchecks files in the checklist).
  - Ensure `destination_dir` / `final_path` display in the Inspector shows the transfer's dedicated folder cleanly.

- **No schema migration required**:
  - Existing `category_id`, `destination_dir`, `final_path`, and `torrent_info_json` columns on the **Transfer** record already carry everything needed; no new SQLite migration is required.

## Testing Decisions

A good test verifies observable external behavior (resolved **Category**, exact on-disk folder structure, persisted **Transfer** fields, UI preview/sidebar counts, and safe deletion boundaries) through high-level public seams rather than asserting private helper internals.

- **Primary Engine Seam (Rust unit + integration tests in the download engine crate)**:
  - Pure unit tests on torrent primary-file **Category** classification and subfolder path resolution:
    - Multi-file movie torrent (`.mp4` + `.jpg` + `.txt` + `Subs/.srt`) classifies as **Video** and resolves to `<base>/Video/<sanitized_torrent_name>`.
    - Unchecking the `.mp4` and leaving only a `.txt` or `.pdf` selected reclassifies using the largest selected file.
    - Single-file `.mkv` torrent classifies as **Video** and resolves directly to `<base>/Video` without an extra wrapper folder.
    - Illegal Windows characters and `..` traversal in torrent names are sanitized cleanly.
    - Duplicate subfolder collision under `auto_rename` produces `<Torrent Name> (2)`.
    - Explicit custom destination folder is never overridden by auto-categorization, while still isolating multi-file torrents into `<Custom Folder>/<Torrent Name>`.
  - Integration tests on the engine lifecycle (following prior art in the engine's `batch_b` auto-categorization and duplicate-policy tests):
    - Enqueueing a multi-file `.torrent` persists `category_id = Some("video")` and a dedicated subfolder path, never placing files directly in the root download folder.
    - Resuming a paused multi-file torrent reuses the exact persisted subfolder without creating a `(2)` duplicate.
    - Removing a completed multi-file torrent with `delete_file = true` deletes only its dedicated subfolder and preserves sibling files and the **Category** directory.
    - Removing a legacy flat-layout multi-file torrent (where `final_path` equals the base directory) with `delete_file = true` deletes only the files listed in that torrent's manifest (plus empty subdirectories it created) while preserving unrelated sibling files and the root directory.
    - Cancelling or removing an active/paused multi-file torrent with disk deletion leaves zero orphaned torrent files on disk.
    - Post-metadata magnet organization moves a staged transfer cleanly into the resolved **Category** directory without Windows lock errors and updates `final_path` + `category_id`.

- **Secondary Frontend Seam (Vitest + Testing Library in the desktop App test suite)**:
  - Verify that probing a multi-file `.torrent` in the Add Download dialog updates the destination preview to reflect the primary-file **Category** and dedicated subfolder, and toggling file checkboxes updates the preview accordingly.
  - Verify sidebar **Category** counts include categorized multi-file torrent **Transfers** and Inspector displays the dedicated folder path.

## Out of Scope

- Retroactively scanning or moving previously downloaded loose files already sitting in the user's `Downloads\PhierDL` folder from older versions.
- Custom user-defined folder templates (such as per-tracker or year/quality regex renaming rules).
- Filtering out or auto-unchecking tracker `.txt`/`.jpg` promotional files by default (users can already uncheck them manually in the file checklist).
- Separate per-category UI tabs or a dedicated "Torrents" **Category** (torrents continue to integrate cleanly into existing content **Categories** like Video, Audio, Software, Archives, Other).

## Further Notes

- Real-world reproducer observed on `v1.2.0` with YTS multi-file movie torrents (`PAW Patrol The Dino Movie`, `Whalefall`) and a single-file Nyaa anime torrent (`[Judas] Beerus - S01E08.mkv`):
  - Single-file `.mkv` routed cleanly into `Video`, while both multi-file YTS movies spilled their `.mp4`, `.srt`, `.jpg`, `.txt`, and `Subs\` files flat into `Downloads\PhierDL\`.
  - Deleting `PAW Patrol` in PhierDL with "Also delete downloaded file(s) from disk" checked removed the UI row cleanly, yet left `PAW.Patrol.The.Dino.Movie.2026.1080p.BluRay.mp4` (1.7 GB), `YTS.GG - Official site.jpg`, and `YTSProxies.com.txt` on disk because `final_path` matched `destination_dir` (`Downloads\PhierDL`), causing the directory-safety guard to skip deletion with no per-file fallback.
- Note on Windows file locking: when moving a completed unprobed magnet transfer from a staging folder into its final **Category** directory, ensure `librqbit` releases open file handles first (and handle cross-drive fallback copy+remove if the user configured a **Category** folder on another drive).
