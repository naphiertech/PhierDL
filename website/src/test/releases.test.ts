import { describe, expect, it, vi } from "vitest";

import { SITE_CONFIG } from "@/config/site";
import {
  fetchLatestRelease,
  fetchReleaseVersions,
  mergeSortedVersions,
} from "@/lib/releases";

describe("fetchLatestRelease", () => {
  it("prefers Windows NSIS setup.exe and macOS universal.dmg installers and extracts companion zip URL", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: "v1.0.0",
          html_url: "https://github.com/naphiertech/PhierDL/releases/tag/v1.0.0",
          published_at: "2026-12-01T10:00:00Z",
          assets: [
            {
              name: "phierdl-browser-companion.zip",
              browser_download_url:
                "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/phierdl-browser-companion.zip",
            },
            {
              name: "phierdl-portable.exe",
              browser_download_url:
                "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/phierdl-portable.exe",
            },
            {
              name: "PhierDL_1.0.0_x64-setup.exe",
              browser_download_url:
                "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_x64-setup.exe",
            },
            {
              name: "PhierDL_1.0.0_aarch64.dmg",
              browser_download_url:
                "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_aarch64.dmg",
            },
            {
              name: "PhierDL_1.0.0_universal.dmg",
              browser_download_url:
                "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_universal.dmg",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const release = await fetchLatestRelease(mockFetch);

    expect(release).toEqual({
      version: "v1.0.0",
      downloadUrl:
        "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_x64-setup.exe",
      assetName: "PhierDL_1.0.0_x64-setup.exe",
      macDownloadUrl:
        "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_universal.dmg",
      macAssetName: "PhierDL_1.0.0_universal.dmg",
      companionZipUrl:
        "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/phierdl-browser-companion.zip",
      publishedAt: "2026-12-01T10:00:00Z",
      isFallback: false,
    });
  });

  it("falls back to the release html_url when no Windows .exe, macOS .dmg, or companion zip asset is attached", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: "v1.0.1",
          html_url: "https://github.com/naphiertech/PhierDL/releases/tag/v1.0.1",
          published_at: "2026-12-01T10:00:00Z",
          assets: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const release = await fetchLatestRelease(mockFetch);

    expect(release.version).toBe("v1.0.1");
    expect(release.downloadUrl).toBe(
      "https://github.com/naphiertech/PhierDL/releases/tag/v1.0.1",
    );
    expect(release.macDownloadUrl).toBe(
      "https://github.com/naphiertech/PhierDL/releases/tag/v1.0.1",
    );
    expect(release.companionZipUrl).toBe(
      "https://github.com/naphiertech/PhierDL/releases/tag/v1.0.1",
    );
    expect(release.isFallback).toBe(false);
  });

  it("returns the static fallback release when GitHub responds with an error status", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response("rate limited", { status: 403 }));

    const release = await fetchLatestRelease(mockFetch);

    expect(release).toEqual(SITE_CONFIG.fallbackRelease);
  });

  it("returns the static fallback release when the network request throws", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("offline"));

    const release = await fetchLatestRelease(mockFetch);

    expect(release).toEqual(SITE_CONFIG.fallbackRelease);
  });
});

describe("fetchReleaseVersions", () => {
  it("merges published GitHub release tags with fallbacks, skips drafts, and sorts SemVer descending", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          { tag_name: "v1.0.0", draft: false },
          { tag_name: "v1.3.0", draft: true },
          { tag_name: "v1.2.0", draft: false },
          { tag_name: "v1.1.0", draft: false },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const versions = await fetchReleaseVersions(mockFetch);

    expect(versions).toEqual(["v1.2.7", "v1.2.6", "v1.2.5", "v1.2.4", "v1.2.3", "v1.2.2", "v1.2.1", "v1.2.0", "v1.1.0", "v1.0.0"]);
    expect(mergeSortedVersions(["v1.0.0", "1.2.0", "v1.1.0"])).toEqual([
      "v1.2.0",
      "v1.1.0",
      "v1.0.0",
    ]);
  });

  it("returns sorted fallback versions when GitHub releases list fails", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response("rate limited", { status: 403 }));

    const versions = await fetchReleaseVersions(mockFetch);

    expect(versions).toEqual([...SITE_CONFIG.fallbackVersions]);
  });
});
