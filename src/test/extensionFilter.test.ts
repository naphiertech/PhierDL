import { describe, expect, it } from "vitest";

import {
  DEFAULT_CONFIG,
  buildStreamFilename,
  classifyMediaCandidate,
  extractBlobOrigin,
  isBlobOrDataUrl,
  isCanonicalMediaPage,
  isMagnetUrl,
  isServiceWorkerVirtualDownloadUrl,
  normalizeConfig,
  resolveCookieLookupUrls,
  shouldInterceptDownload,
  upsertDetectedStream,
} from "../../extensions/browser/filter.js";

describe("Browser extension interception filter", () => {
  it("intercepts extensionless MediaFire and Google Drive downloads once filename/MIME resolves", () => {
    const config = normalizeConfig(DEFAULT_CONFIG);

    // MediaFire CDN redirect URL without extension in URL, filename from Content-Disposition.
    expect(
      shouldInterceptDownload(
        {
          url: "https://download1482.mediafire.com/abcdef123456/xyz987",
          filename: "my-modpack.7z",
          mime: "application/x-7z-compressed",
          fileSize: 25 * 1024 * 1024,
        },
        config,
      ),
    ).toBe(true);

    // Google Drive usercontent download with extensionless URL and generic octet-stream MIME.
    expect(
      shouldInterceptDownload(
        {
          url: "https://drive.usercontent.google.com/download?id=1abc&export=download",
          filename: "dataset-dump",
          mime: "application/octet-stream",
          fileSize: -1,
        },
        config,
      ),
    ).toBe(true);
  });

  it("skips HTML webpages and unsupported schemes while intercepting non-HTML blob: and data: attachments", () => {
    const config = normalizeConfig(DEFAULT_CONFIG);

    expect(
      shouldInterceptDownload(
        {
          url: "https://example.com/article",
          filename: "article.html",
          mime: "text/html; charset=utf-8",
          fileSize: 45_000,
        },
        config,
      ),
    ).toBe(false);

    expect(
      shouldInterceptDownload(
        {
          url: "https://example.com/page.htm",
          filename: "page.htm",
          mime: "",
          fileSize: 12_000,
        },
        config,
      ),
    ).toBe(false);

    // Facebook Messenger E2EE chat video/document blob downloads ARE intercepted.
    expect(
      shouldInterceptDownload(
        {
          url: "blob:https://www.facebook.com/c9253f1b-7343-4de0-a397-9efe16137c56",
          filename: "c9253f1b-7343-4de0-a397-9efe16137c56.mp4",
          mime: "video/mp4",
          fileSize: 1_484_376,
        },
        config,
      ),
    ).toBe(true);

    expect(
      shouldInterceptDownload(
        {
          url: "blob:https://app.example.com/550e8400-e29b-41d4-a716-446655440000",
          filename: "export.csv",
          mime: "text/csv",
          fileSize: 4096,
        },
        config,
      ),
    ).toBe(true);

    expect(
      shouldInterceptDownload(
        {
          url: "data:application/octet-stream;base64,AAAA",
          filename: "inline.bin",
          mime: "application/octet-stream",
          fileSize: 3,
        },
        config,
      ),
    ).toBe(true);

    // HTML blob exports and excluded blob origins remain skipped.
    expect(
      shouldInterceptDownload(
        {
          url: "blob:https://github.com/e18b7fb5-c488-4264-9222-5891d26d92ed",
          filename: "dashboard.html",
          mime: "text/html",
          fileSize: 12_074,
        },
        config,
      ),
    ).toBe(false);

    expect(
      shouldInterceptDownload(
        {
          url: "blob:https://internal.corp/550e8400-e29b-41d4-a716-446655440000",
          filename: "report.pdf",
          mime: "application/pdf",
          fileSize: 10_000,
        },
        normalizeConfig({ ...DEFAULT_CONFIG, excludedDomains: ["internal.corp"] }),
      ),
    ).toBe(false);

    expect(
      shouldInterceptDownload(
        {
          url: "file:///C:/Users/demo/archive.zip",
          filename: "archive.zip",
          mime: "application/zip",
          fileSize: 1000,
        },
        config,
      ),
    ).toBe(false);

    expect(
      isBlobOrDataUrl("blob:https://www.facebook.com/c9253f1b-7343-4de0-a397-9efe16137c56"),
    ).toBe(true);
    expect(isBlobOrDataUrl("data:application/pdf;base64,JVBERi0=")).toBe(true);
    expect(isBlobOrDataUrl("blob:null/123")).toBe(false);
    expect(
      extractBlobOrigin("blob:https://www.facebook.com/c9253f1b-7343-4de0-a397-9efe16137c56"),
    ).toBe("https://www.facebook.com");
  });

  it("honors enabled flag, minSizeKb, optional extensions allow-list, and excludedDomains", () => {
    const base = normalizeConfig({
      ...DEFAULT_CONFIG,
      minSizeKb: 500,
      extensions: ["zip", "iso"],
      excludedDomains: ["internal.corp", "localhost"],
    });

    expect(
      shouldInterceptDownload(
        {
          url: "https://cdn.example.com/release.zip",
          filename: "release.zip",
          mime: "application/zip",
          fileSize: 1024 * 1024,
        },
        { ...base, enabled: false },
      ),
    ).toBe(false);

    // Below minSizeKb when fileSize is known -> skip.
    expect(
      shouldInterceptDownload(
        {
          url: "https://cdn.example.com/tiny.zip",
          filename: "tiny.zip",
          mime: "application/zip",
          fileSize: 100 * 1024,
        },
        base,
      ),
    ).toBe(false);

    // Unknown fileSize (-1) still passes size check.
    expect(
      shouldInterceptDownload(
        {
          url: "https://cdn.example.com/stream.iso",
          filename: "stream.iso",
          mime: "application/octet-stream",
          fileSize: -1,
        },
        base,
      ),
    ).toBe(true);

    // Extension not in allow-list -> skip.
    expect(
      shouldInterceptDownload(
        {
          url: "https://cdn.example.com/video.mp4",
          filename: "video.mp4",
          mime: "video/mp4",
          fileSize: 10 * 1024 * 1024,
        },
        base,
      ),
    ).toBe(false);

    // Excluded domain (subdomain match or referrer match) -> skip.
    expect(
      shouldInterceptDownload(
        {
          url: "https://files.internal.corp/build.zip",
          filename: "build.zip",
          mime: "application/zip",
          fileSize: 2 * 1024 * 1024,
        },
        base,
      ),
    ).toBe(false);

    expect(
      shouldInterceptDownload(
        {
          url: "https://cdn.storage.example/dl/123",
          filename: "build.zip",
          mime: "application/zip",
          fileSize: 2 * 1024 * 1024,
          referrer: "https://portal.internal.corp/downloads",
        },
        base,
      ),
    ).toBe(false);

    // Excluded original URL that redirects to a different CDN host without referrer -> still skip.
    expect(
      shouldInterceptDownload(
        {
          url: "https://downloads.internal.corp/redirect/build",
          finalUrl: "https://cdn.storage.example/dl/build.zip",
          filename: "build.zip",
          mime: "application/zip",
          fileSize: 2 * 1024 * 1024,
        },
        base,
      ),
    ).toBe(false);
  });

  it("resolves parent platform cookie lookup URLs for known short links", () => {
    expect(resolveCookieLookupUrls("https://fb.watch/abc123/")).toEqual([
      "https://fb.watch/abc123/",
      "https://www.facebook.com/",
    ]);
    expect(resolveCookieLookupUrls("https://fb.gg/v/reel42/")).toEqual([
      "https://fb.gg/v/reel42/",
      "https://www.facebook.com/",
    ]);
    expect(resolveCookieLookupUrls("https://youtu.be/dQw4w9WgXcQ")).toEqual([
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/",
    ]);
    expect(resolveCookieLookupUrls("https://redd.it/xyz789")).toEqual([
      "https://redd.it/xyz789",
      "https://www.reddit.com/",
    ]);
    expect(resolveCookieLookupUrls("https://vm.tiktok.com/ZM123/")).toEqual([
      "https://vm.tiktok.com/ZM123/",
      "https://www.tiktok.com/",
    ]);
    expect(resolveCookieLookupUrls("https://vt.tiktok.com/ZS456/")).toEqual([
      "https://vt.tiktok.com/ZS456/",
      "https://www.tiktok.com/",
    ]);
    expect(resolveCookieLookupUrls("https://www.facebook.com/reel/123")).toEqual([
      "https://www.facebook.com/reel/123",
    ]);
    expect(resolveCookieLookupUrls("blob:https://www.facebook.com/123")).toEqual([]);
  });

  it("classifies HLS/DASH manifests, progressive videos, and subtitles while ignoring segments and tiny assets", () => {
    // Master HLS manifest on arbitrary streaming CDN (Miruro-style).
    expect(
      classifyMediaCandidate({
        url: "https://cdn-stream.example.net/ep4/master.m3u8?token=abc",
        mime: "application/vnd.apple.mpegurl",
        contentLength: 1420,
      }),
    ).toEqual({
      kind: "hls",
      badge: "HLS",
      ext: "mp4",
      isMedia: true,
      isMaster: true,
    });

    // Variant HLS sub-playlist is classified as non-master.
    expect(
      classifyMediaCandidate({
        url: "https://cdn-stream.example.net/ep4/1080p/index.m3u8",
        mime: "application/x-mpegurl",
        contentLength: 8500,
      }),
    ).toEqual({
      kind: "hls",
      badge: "HLS",
      ext: "mp4",
      isMedia: true,
      isMaster: false,
    });

    // DASH manifest.
    expect(
      classifyMediaCandidate({
        url: "https://video.example.org/stream/manifest.mpd",
        mime: "application/dash+xml",
        contentLength: 3200,
      }),
    ).toEqual({
      kind: "dash",
      badge: "DASH",
      ext: "mp4",
      isMedia: true,
      isMaster: true,
    });

    // Progressive MP4 above 256 KB threshold -> accepted; tiny 20 KB clip -> ignored.
    expect(
      classifyMediaCandidate({
        url: "https://cdn.example.org/watch/episode04.mp4",
        mime: "video/mp4",
        contentLength: 18 * 1024 * 1024,
      }),
    ).toEqual({
      kind: "video",
      badge: "MP4",
      ext: "mp4",
      isMedia: false,
      isMaster: false,
    });
    expect(
      classifyMediaCandidate({
        url: "https://cdn.example.org/ads/ping.mp4",
        mime: "video/mp4",
        contentLength: 20 * 1024,
      }),
    ).toBeNull();

    // External subtitles (.vtt / .ass) detected.
    expect(
      classifyMediaCandidate({
        url: "https://subs.example.net/ep4/en-US.vtt",
        mime: "text/vtt; charset=utf-8",
        contentLength: 24_000,
      }),
    ).toEqual({
      kind: "subtitle",
      badge: "SUB",
      ext: "vtt",
      isMedia: false,
      isMaster: false,
    });

    // Individual HLS/DASH chunk segments and HTML pages must be ignored.
    expect(
      classifyMediaCandidate({
        url: "https://cdn-stream.example.net/ep4/seg-001.ts",
        mime: "video/mp2t",
        contentLength: 1_200_000,
      }),
    ).toBeNull();
    expect(
      classifyMediaCandidate({
        url: "https://cdn-stream.example.net/ep4/chunk_42.m4s",
        mime: "video/iso.segment",
        contentLength: 900_000,
      }),
    ).toBeNull();
    expect(
      classifyMediaCandidate({
        url: "https://www.miruro.tv/watch/abc/dogul-wang?ep=4",
        mime: "text/html; charset=utf-8",
        contentLength: 35_600,
      }),
    ).toBeNull();
  });

  it("ranks master playlists above variants and subtitles, builds clean filenames, and preserves canonical sites", () => {
    let list = upsertDetectedStream([], {
      url: "https://subs.example.net/ep4/en.vtt",
      kind: "subtitle",
      badge: "SUB",
      ext: "vtt",
      isMedia: false,
      isMaster: false,
      seenAt: 100,
    });
    list = upsertDetectedStream(list, {
      url: "https://cdn.example.net/ep4/720p/index.m3u8",
      kind: "hls",
      badge: "HLS",
      ext: "mp4",
      isMedia: true,
      isMaster: false,
      seenAt: 200,
    });
    list = upsertDetectedStream(list, {
      url: "https://cdn.example.net/ep4/master.m3u8",
      kind: "hls",
      badge: "HLS",
      ext: "mp4",
      isMedia: true,
      isMaster: true,
      seenAt: 150,
    });
    // Duplicate URL updates metadata without duplicating rows.
    list = upsertDetectedStream(list, {
      url: "https://cdn.example.net/ep4/master.m3u8",
      kind: "hls",
      badge: "HLS",
      ext: "mp4",
      isMedia: true,
      isMaster: true,
      referer: "https://www.miruro.tv/",
      seenAt: 250,
    });

    expect(list).toHaveLength(2);
    expect(list[0]?.url).toBe("https://cdn.example.net/ep4/master.m3u8");
    expect(list[0]?.referer).toBe("https://www.miruro.tv/");
    expect(list[1]?.kind).toBe("subtitle");

    expect(
      buildStreamFilename(
        "Episode 4: One Who Stole the Future | Miruro",
        "https://cdn.example.net/master.m3u8",
        "mp4",
      ),
    ).toBe("Episode 4 One Who Stole the Future.mp4");

    expect(isCanonicalMediaPage("https://www.youtube.com/watch?v=abc")).toBe(true);
    expect(isCanonicalMediaPage("https://www.facebook.com/reel/123")).toBe(true);
    expect(isCanonicalMediaPage("https://www.miruro.tv/watch/abc/ep-4")).toBe(false);
  });

  it("prevents demuxed HLS video-only/audio-only child playlists from beating or cluttering their master playlist", () => {
    const masterUrl = "https://lightspeed.st/hls/1722da23/1/master.m3u8";
    const videoVariantUrl = "https://lightspeed.st/hls/1722da23/1/1080p/playlist.m3u8";
    const audioVariantUrl = "https://lightspeed.st/hls/1722da23/1/audio-en/playlist.m3u8";
    const otherStreamUrl = "https://cdn-backup.example.net/trailer/master.m3u8";

    const masterCls = classifyMediaCandidate({
      url: masterUrl,
      mime: "application/vnd.apple.mpegurl",
      contentLength: 747,
    });
    const videoCls = classifyMediaCandidate({
      url: videoVariantUrl,
      mime: "application/vnd.apple.mpegurl",
      contentLength: 20517,
    });
    const audioCls = classifyMediaCandidate({
      url: audioVariantUrl,
      mime: "application/vnd.apple.mpegurl",
      contentLength: 20489,
    });

    const otherCls = classifyMediaCandidate({
      url: otherStreamUrl,
      mime: "application/vnd.apple.mpegurl",
      contentLength: 920,
    });

    if (!masterCls || !videoCls || !audioCls || !otherCls) {
      throw new Error("expected all HLS candidates to classify cleanly");
    }

    expect(masterCls.isMaster).toBe(true);
    expect(videoCls.isMaster).toBe(false);
    expect(audioCls.isMaster).toBe(false);

    // Master + both demuxed child playlists arrive -> master stays #1, children collapse.
    let list = upsertDetectedStream([], {
      ...masterCls,
      url: masterUrl,
      contentLength: 747,
      seenAt: 1000,
    });
    list = upsertDetectedStream(list, {
      ...videoCls,
      url: videoVariantUrl,
      contentLength: 20517,
      seenAt: 1100,
    });
    list = upsertDetectedStream(list, {
      ...audioCls,
      url: audioVariantUrl,
      contentLength: 20489,
      seenAt: 1200,
    });

    expect(list).toHaveLength(1);
    expect(list[0]?.url).toBe(masterUrl);

    // Independent HLS master on another path/host is NOT collapsed.
    list = upsertDetectedStream(list, {
      ...otherCls,
      url: otherStreamUrl,
      contentLength: 920,
      seenAt: 1300,
    });
    expect(list).toHaveLength(2);
    // Smaller manifest (747 B master) ranks ahead of larger manifest (920 B) on tie.
    expect(list[0]?.url).toBe(masterUrl);

    // If only a variant was seen (no master yet), it stays available instead of being dropped.
    const variantOnly = upsertDetectedStream([], {
      ...videoCls,
      url: videoVariantUrl,
      contentLength: 20517,
      seenAt: 1100,
    });
    expect(variantOnly).toHaveLength(1);
    expect(variantOnly[0]?.url).toBe(videoVariantUrl);
  });

  it("recognizes magnet: URIs and intercepts tiny .torrent downloads regardless of minSizeKb", () => {
    expect(
      isMagnetUrl(
        "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu",
      ),
    ).toBe(true);
    expect(isMagnetUrl("https://example.com/file.torrent")).toBe(false);
    expect(isMagnetUrl("magnet:?dn=NoHash")).toBe(false);

    const strictConfig = normalizeConfig({
      ...DEFAULT_CONFIG,
      minSizeKb: 500,
    });

    // Small 18 KB .torrent file bypasses minSizeKb.
    expect(
      shouldInterceptDownload(
        {
          url: "https://releases.ubuntu.com/ubuntu-24.04.torrent",
          filename: "ubuntu-24.04.torrent",
          mime: "application/x-bittorrent",
          fileSize: 18 * 1024,
        },
        strictConfig,
      ),
    ).toBe(true);

    // Extensionless URL with BitTorrent MIME also bypasses minSizeKb.
    expect(
      shouldInterceptDownload(
        {
          url: "https://tracker.example.org/download?id=991",
          filename: "release-meta",
          mime: "application/x-bittorrent",
          fileSize: 12 * 1024,
        },
        strictConfig,
      ),
    ).toBe(true);
  });

  it("bypasses browser Service Worker virtual download URLs such as Telegram Web", () => {
    const config = normalizeConfig(DEFAULT_CONFIG);

    const swUrls = [
      {
        url: "https://web.telegram.org/k/d/402617229",
        filename: "fatiePort.zip",
        mime: "application/zip",
        fileSize: 1024 * 1024,
      },
      {
        url: "https://web.telegram.org/a/download/12345",
        filename: "pack.torrent",
        mime: "application/x-bittorrent",
        fileSize: 24 * 1024,
      },
      {
        url: "https://web.telegram.org/z/download/999",
        filename: "video.mp4",
        mime: "video/mp4",
        fileSize: 5 * 1024 * 1024,
      },
      {
        url: "https://webk.telegram.org/d/42",
        filename: "archive.7z",
        mime: "application/x-7z-compressed",
        fileSize: 512 * 1024,
      },
    ];

    for (const entry of swUrls) {
      expect(isServiceWorkerVirtualDownloadUrl(entry.url)).toBe(true);
      expect(shouldInterceptDownload(entry, config)).toBe(false);
    }

    // Real Telegram binary downloads are not virtual Service Worker endpoints and remain intercepted.
    expect(
      isServiceWorkerVirtualDownloadUrl("https://telegram.org/dl/desktop/win64"),
    ).toBe(false);
    expect(
      shouldInterceptDownload(
        {
          url: "https://telegram.org/dl/desktop/win64",
          filename: "tsetup-x64.exe",
          mime: "application/octet-stream",
          fileSize: 45 * 1024 * 1024,
        },
        config,
      ),
    ).toBe(true);
  });
});
