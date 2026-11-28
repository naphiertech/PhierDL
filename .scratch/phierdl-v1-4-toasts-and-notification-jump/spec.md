# PhierDL v1.4 — In-App Action Toasts & Clickable Desktop Notifications

Status: resolved

## Problem Statement

1. **Silent in-app actions lack confirmation**: Clicking actions like **Copy URL**, **Copy pairing token**, **Apply** speed limit, **Save category**, **Create/Delete queue**, or **Remove downloads** provides little or no immediate visual confirmation, leaving users unsure whether the action succeeded.
2. **Desktop notifications are non-interactive**: Clicking a Windows desktop notification for a completed, failed, expired, or queue-completed download dismisses the toast without focusing PhierDL, navigating to the item, highlighting which row finished, or offering quick folder access.

## Solution

1. **Zero-dependency Geist in-app toast stack**: Add a lightweight monochrome toast viewport anchored at the bottom-right corner (`max 3` stacked, auto-dismissing after ~2.6s with manual dismiss button and `aria-live="polite"`) strictly for quiet user-triggered actions (**Copy URL**, **Copy pairing token**, **Token regenerated**, **Settings / Category saved**, **Queue created / updated / deleted**, **Removed / Cleared downloads**, **Speed limit applied**, **Checksum verified / mismatch**, **Media tool installed**). Background transfer events remain on native Windows desktop notifications so they never double-fire.
2. **Interactive Windows desktop notifications with row jump & highlight animation**:
   - Wire `tauri-winrt-notification` `.on_activated(...)` on Windows notifications so clicking the notification body restores and focuses the PhierDL window and emits a navigation event (`phierdl://notification-click`) containing the target `downloadId` or `queueId`.
   - Add an **Open folder** action button on `"Download complete"` Windows notifications that opens File Explorer directly to the completed file (falling back to focusing the download inside PhierDL if the file is no longer on disk).
   - On receiving a notification click for a download, the frontend leaves Settings and clears conflicting filters/search so the row is visible, selects the download (opening the Inspector), scrolls it into view, and plays a restrained Geist highlight pulse animation (`~1.4s`, respecting `prefers-reduced-motion`). On a `"Queue completed"` click, the frontend switches directly to that queue view.

## User Stories

1. As a user clicking **Copy URL** on a download row or in the Inspector, I want a brief bottom-right toast confirming `"URL copied to clipboard"`, so that I know the link was copied without guessing.
2. As a user copying or regenerating the browser pairing token in Settings, I want an immediate toast confirmation, so that I know my clipboard or token state updated.
3. As a user saving preferences, saving category rules, applying a speed limit, creating/updating/deleting a queue, verifying a checksum, installing a media tool, or removing downloads, I want a quiet toast confirming the outcome without disrupting my workflow.
4. As a user triggering multiple quick actions in a row, I want the toast stack to cap at 3 visible notifications and auto-dismiss cleanly (with a close button for immediate dismissal), so that toasts never pile up or block controls.
5. As a user clicking a Windows `"Download complete"`, `"Download failed"`, or `"Download link expired"` desktop notification while in another app, I want PhierDL to come to the foreground, navigate to the download (even if I was in Settings or a different filter), open its Inspector, scroll it into view, and briefly highlight the row with a crisp accent pulse animation so my eye lands on it immediately.
6. As a user seeing a Windows `"Download complete"` desktop notification, I want an **Open folder** button right on the notification so I can jump straight to the downloaded file in File Explorer in one click.
7. As a user clicking a Windows `"Queue completed"` desktop notification, I want PhierDL to come to the foreground and switch directly to that queue's sidebar view.
8. As a user with OS reduced-motion enabled (`prefers-reduced-motion: reduce`), I want both toast entrance and row highlight animations to collapse cleanly while keeping full focus and selection behavior.

## Implementation Decisions

- **Desktop notification activation**: Extend the desktop shell's notification dispatcher to carry structured target metadata (download ID + optional reveal path, or queue ID). On Windows, attach an activation callback via the existing WinRT toast crate and add an `"Open folder"` button (`"reveal"` action) when a completed download has a final file path. Activating `"reveal"` opens the item in File Explorer when present on disk; activating the toast body (or falling back if the file is missing) restores/focuses the main window on the UI thread and emits a `phierdl://notification-click` payload to the frontend.
- **Frontend notification subscription**: Add a typed `NotificationClickEvent` payload and `subscribeNotificationClicks` listener in the frontend IPC bridge matching the existing clipboard and browser-handoff event pattern.
- **Row highlight animation**: Add a dedicated CSS keyframe animation using the existing accent hairline and inset surface tokens (collapsing under the existing `prefers-reduced-motion` rule) plus `highlightedId` / `highlightSeq` props on the download list that scroll the target row into view and apply the highlight class for ~1.5s.
- **In-app toast component & state**: Add a self-contained Geist monochrome `ToastViewport` component (`role="region"`, individual toasts using `role="status"` so validation `role="alert"` semantics stay isolated) driven by a small timer-managed queue in the root App shell (`max 3`, `2.6s` default duration, clean unmount timer teardown). Wire quiet action feedback across App handlers and Settings callbacks without duplicating engine completion/failure notifications.

## Testing Decisions

- **Seam 1 — Rust desktop unit tests** (`cargo test --workspace`): Verify notification target extraction and click payload serialization for completed downloads (including reveal path), failed/needs-refresh downloads, and queue completion events.
- **Seam 2 — Frontend React App integration suite** (`pnpm test`):
  - Verify clicking **Copy URL** (and removing/verifying actions) renders a Geist toast in the toast viewport and supports manual dismissal.
  - Verify receiving a `phierdl://notification-click` event while on Settings or filtered views restores the download list, selects the target download (opening Inspector), and sets the row's highlight state (`data-highlighted="true"`), and verify queue-click events switch directly to the target queue view.

## Out of Scope

- Replacing native Windows desktop notifications with in-app popups for background completion events.
- Persistent notification history log or notification center drawer inside PhierDL.
- Third-party toast libraries (e.g., `sonner`, `react-hot-toast`).
- MSI / NSIS installer packaging.

## Further Notes

- WinRT toast activation callbacks remain active while PhierDL is running (including minimized to the system tray); cold-launch activation after PhierDL has fully exited would require COM activator registration and is outside this scope.
