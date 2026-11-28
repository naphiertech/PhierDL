import { describe, expect, it } from "vitest";

import {
  DEFAULT_CONFIG,
  normalizeConfig,
  resolveCookieLookupUrls,
  shouldInterceptDownload,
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

  it("skips HTML webpages, blob:, and data: URLs in default catch-all mode", () => {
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
    ).toBe(false);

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
    ).toBe(false);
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
});
