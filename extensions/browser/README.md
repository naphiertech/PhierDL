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
3. Click the **PhierDL Companion** toolbar icon, open **Connection & Filters** (auto-expanded when offline or unpaired), paste the token, and click **Save settings**.
4. The status badge updates to `Connected · v0.1` when PhierDL is running.

## Features & Fallback Behavior
- Toggle **Intercept downloads** in the popup to pause or resume pre-Save-As capture immediately.
- Click **Download current tab** in the popup (or right-click any link/video/page and choose **Download with PhierDL**) to hand off the active page or media URL directly with session cookies (short links such as `fb.watch`, `youtu.be`, `redd.it`, and `vm.tiktok.com` automatically attach their parent platform's cookies).
- Browser downloads are only cancelled after PhierDL confirms acceptance (`201 Created` or `202 Accepted`).
- If PhierDL is closed, unreachable, or rejects the handoff, the browser continues the download normally with zero interruption.
