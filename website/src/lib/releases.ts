import { SITE_CONFIG } from "@/config/site";

export interface ReleaseInfo {
  version: string;
  downloadUrl: string;
  assetName: string;
  companionZipUrl: string;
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

function findPreferredWindowsAsset(
  assets: readonly GitHubReleaseAsset[],
): { name: string; url: string } | null {
  const validExeAssets = assets.filter(
    (asset): asset is { name: string; browser_download_url: string } =>
      typeof asset.name === "string" &&
      asset.name.toLowerCase().endsWith(".exe") &&
      isSafeHttpsUrl(asset.browser_download_url),
  );

  // Prefer the signed NSIS installer (*-setup.exe) over any standalone/portable exe.
  const nsisInstaller = validExeAssets.find((asset) =>
    /setup\.exe$/i.test(asset.name),
  );
  const chosen = nsisInstaller ?? validExeAssets[0];
  return chosen ? { name: chosen.name, url: chosen.browser_download_url } : null;
}

function findCompanionZipUrl(
  assets: readonly GitHubReleaseAsset[],
  fallbackUrl: string,
): string {
  const companion = assets.find(
    (asset) =>
      typeof asset.name === "string" &&
      asset.name.toLowerCase().endsWith(".zip") &&
      /(companion|extension)/i.test(asset.name) &&
      isSafeHttpsUrl(asset.browser_download_url),
  );
  return companion && isSafeHttpsUrl(companion.browser_download_url)
    ? companion.browser_download_url
    : fallbackUrl;
}

export async function fetchLatestRelease(
  fetchImpl: FetchLike = fetch,
): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "PhierDL-Website",
  };
  const ghToken = process.env.GITHUB_RELEASES_TOKEN?.trim();
  if (ghToken) {
    headers.Authorization = `Bearer ${ghToken}`;
  }

  try {
    const response = await fetchImpl(SITE_CONFIG.github.releasesApiUrl, {
      headers,
      signal: controller.signal,
      next: { revalidate: 300 },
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
    const releasePageUrl = isSafeHttpsUrl(data.html_url)
      ? data.html_url
      : SITE_CONFIG.github.releasesUrl;
    const exeAsset = findPreferredWindowsAsset(assets);
    const companionZipUrl = findCompanionZipUrl(assets, releasePageUrl);

    return {
      version: data.tag_name.trim(),
      downloadUrl: exeAsset ? exeAsset.url : releasePageUrl,
      assetName: exeAsset ? exeAsset.name : SITE_CONFIG.fallbackRelease.assetName,
      companionZipUrl,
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
