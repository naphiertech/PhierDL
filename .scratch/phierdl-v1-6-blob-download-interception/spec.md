# PhierDL v1.6 — Browser `blob:` & `data:` Download Interception

Status: resolved

## Problem Statement

Web applications that decrypt or assemble files client-side in browser memory—including Facebook Messenger E2EE chat attachments (`.mp4`, `.docx`, `.xlsx`, `.pdf`), ChatGPT file exports (`.zip`, `.png`, `.md`), WhatsApp Web, and client-side PDF/CSV generators—trigger downloads through `blob:https://...` or `data:...` URLs. Because `shouldInterceptDownload` rejected non-HTTP(S) schemes and PhierDL's loopback bridge only accepted `http://` / `https://` URLs (which cannot fetch browser-RAM `blob:` URLs externally), those downloads bypassed PhierDL and opened the OS File Explorer Save-As prompt even when PhierDL was running.

## Solution

Capture `blob:` and `data:` downloads in the browser extension before Save-As opens and stream their bytes over PhierDL's authenticated `127.0.0.1` loopback bridge into PhierDL's categorized download library:

1. **Extension `blob:` / `data:` capture (`scripting` permission)**:
   - Allow non-HTML `blob:http(s)://...` and `data:...` downloads in `shouldInterceptDownload` while continuing to enforce `enabled`, `excludedDomains` (matching the inner `blob:` origin), `minSizeKb`, `extensions` allow-lists, and HTML filtering.
   - Inside `chrome.downloads.onDeterminingFilename` (and Firefox `onCreated`), read `blob:` payloads in the originating tab/frame via `chrome.scripting.executeScript` (capped safely at 128 MiB) or decode `data:` URIs directly, POST the raw bytes to `POST http://127.0.0.1:<port>/api/v1/downloads/blob` with Bearer authentication, and cancel/erase the browser download only after PhierDL confirms acceptance (`201`/`202`).
   - Fail open cleanly back to the browser (`suggest()`) if PhierDL is offline, the `blob:` URL was already revoked by the page, or the payload exceeds 128 MiB.
2. **Authenticated loopback blob staging & local-file import**:
   - Add `POST /api/v1/downloads/blob` (protected by the existing Bearer token middleware and capped at 128 MiB via `DefaultBodyLimit`) that writes uploaded bytes into a managed staging directory (`<temp>/phierdl-staged-blobs/`).
   - When confirmation is enabled (`!auto_start_browser_downloads` or `forceConfirm=true`), emit `phierdl://browser-handoff` with `stagedFilePath` and return `202 Accepted`; when auto-start is enabled, immediately call `DownloadEngine::import_local_file` and return `201 Created`.
   - `DownloadEngine::import_local_file` categorizes the file by extension into `Downloads\PhierDL\<Category>\`, honors duplicate policies (`auto_rename`, `overwrite`, `prompt`), supports optional checksum verification, handles cross-drive move/copy fallback, persists a `Completed` `DownloadRecord`, and broadcasts `Added` + `Completed` events (firing desktop notifications and chimes).
3. **Desktop Confirm Download dialog for staged blobs**:
   - Render a focused Confirm dialog for `stagedFilePath` handoffs (read-only source URL, file size badge, filename, queue, destination folder, optional checksum; omitting HTTP-only connection/speed/header fields).
   - **Save file** calls `import_staged_blob` (strictly validating that `sourcePath` lives inside the managed staging directory with no path traversal); **Cancel** or **Escape** calls `discard_staged_blob` to delete the temporary staged file immediately.

## Testing Decisions

- **Browser extension filter suite (`src/test/extensionFilter.test.ts`)**: Verify `shouldInterceptDownload` accepts Facebook Messenger `blob:https://www.facebook.com/...` `.mp4` and non-HTML `blob:`/`data:` downloads while still skipping HTML blobs, excluded `blob:` domains, and `file:` schemes.
- **Rust bridge contract suite (`src-tauri/tests/bridge_contract.rs`)**: Verify `POST /api/v1/downloads/blob` enforces Bearer auth and `blob:`/`data:` scheme validation, stages files in confirm mode (`202 Accepted`) with `validate_staged_blob_path` traversal rejection, imports staged blobs into `Video/` with temp cleanup, and auto-imports directly into `Documents/` (`201 Created`) when `auto_start_browser_downloads` is enabled.
- **Frontend App integration suite (`src/App.test.tsx`)**: Verify staged-blob browser handoff opens the focused Confirm dialog, **Save file** invokes `importStagedBlob`, and **Cancel** invokes `discardStagedBlob`.

## Out of Scope

- Monkey-patching `URL.revokeObjectURL` in webpage main worlds (avoids site breakage and page memory leaks; synchronously revoked blobs safely fail open to the browser).
- `blob:` payloads larger than 128 MiB (passed through to the browser to avoid tab OOM).
