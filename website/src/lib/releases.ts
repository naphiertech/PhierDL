import { SITE_CONFIG } from "@/config/site";

export interface ReleaseInfo {
  version: string;
  downloadUrl: string;
  assetName: string;
  publishedAt: string | null;
  isFallback: boolean;
}

interface GitHubReleaseAsset {
  name?: unknown;
  browser_download_url?: unknown;
}

interface GitHubReleasePayload {
  tag_name?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit & { next?: { revalidate?: number } },
) => Promise<Response>;

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function fetchLatestRelease(
  fetchImpl: FetchLike = fetch,
): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const response = await fetchImpl(SITE_CONFIG.github.releasesApiUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "PhierDL-Website",
      },
      signal: controller.signal,
      next: { revalidate: 3600 },
    });

    if (!response.ok) {
      return { ...SITE_CONFIG.fallbackRelease };
    }

    const data = (await response.json()) as GitHubReleasePayload;
    if (typeof data.tag_name !== "string" || !data.tag_name.trim()) {
      return { ...SITE_CONFIG.fallbackRelease };
    }

    const assets = Array.isArray(data.assets)
      ? (data.assets as GitHubReleaseAsset[])
      : [];
    const exeAsset = assets.find(
      (asset) =>
        typeof asset.name === "string" &&
        asset.name.toLowerCase().endsWith(".exe") &&
        isSafeHttpsUrl(asset.browser_download_url),
    );

    const downloadUrl =
      exeAsset && isSafeHttpsUrl(exeAsset.browser_download_url)
        ? exeAsset.browser_download_url
        : isSafeHttpsUrl(data.html_url)
          ? data.html_url
          : SITE_CONFIG.github.releasesUrl;

    return {
      version: data.tag_name.trim(),
      downloadUrl,
      assetName:
        exeAsset && typeof exeAsset.name === "string"
          ? exeAsset.name
          : SITE_CONFIG.fallbackRelease.assetName,
      publishedAt:
        typeof data.published_at === "string" ? data.published_at : null,
      isFallback: false,
    };
  } catch {
    return { ...SITE_CONFIG.fallbackRelease };
  } finally {
    clearTimeout(timeout);
  }
}
