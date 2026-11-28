# PhierDL

A local-first desktop download manager and browser companion for multi-segment HTTP transfers and non-DRM media streams.

## Language

**Transfer**:
A single download task tracked by PhierDL, covering either a direct multi-segment HTTP file or a media stream.
_Avoid_: Job, item, task

**Queue**:
A named concurrency and scheduling group that controls how many transfers run at once and when they start or pause.
_Avoid_: Batch, playlist, bucket

**Category**:
A file-type classification (such as Video, Audio, Documents, Archives, Software, Images, or Other) that routes completed transfers into dedicated folders.
_Avoid_: Tag, label, folder rule

**Browser Companion**:
The companion browser extension that intercepts browser downloads and detects playable media streams on the active tab.
_Avoid_: Plugin, scraper, add-on (when referring to the product by name)

**Stream Sniffer**:
The passive network observer inside the Browser Companion that identifies unencrypted HLS, DASH, progressive video/audio streams, and external subtitles on any tab.
_Avoid_: Ripper, grabber, interceptor

**Handoff**:
The act of transferring a download URL—along with its request headers, cookies, and suggested filename—from the Browser Companion to the desktop app.
_Avoid_: Push, forward, dispatch

**Loopback Bridge**:
The local-only HTTP interface on the user's machine through which the Browser Companion authenticates and submits handoffs to PhierDL.
_Avoid_: Local server, daemon, API backend

**Pairing Token**:
The user-managed secret shared between PhierDL and the Browser Companion to authorize handoffs over the Loopback Bridge.
_Avoid_: API key, session token, password
