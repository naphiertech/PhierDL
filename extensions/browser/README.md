# PhierDL Browser Companion Extension (Manifest V3)

Hands off matching downloads from Chrome, Edge, Brave, and Firefox to the PhierDL desktop app over its authenticated `127.0.0.1` loopback HTTP bridge.

## Installation

### Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this `extensions/browser/` directory.

### Firefox (128+)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `extensions/browser/manifest.json`.

## Pairing with PhierDL
1. Open PhierDL → **Settings** → **Browser integration**.
2. Copy the **Pairing token** (and confirm the **Loopback port**, default `47832`).
3. Click the **PhierDL Companion** toolbar icon, paste the token, and click **Save**.
4. The status badge updates to `Online` when PhierDL is running.

## Fallback Behavior
- Browser downloads are only cancelled after PhierDL confirms acceptance (`201 Created`).
- If PhierDL is closed, unreachable, or rejects the handoff, the browser continues the download normally with zero interruption.
- Right-click any link and choose **Download with PhierDL** to send it directly regardless of extension/size filters.
