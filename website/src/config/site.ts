export type SupportLinkIcon = "heart" | "globe" | "github";

export interface SupportLink {
  id: string;
  label: string;
  href: string;
  icon: SupportLinkIcon;
  primary?: boolean;
}

const GITHUB_BASE = "https://github.com/naphiertech";
const REPO_URL = `${GITHUB_BASE}/PhierDL`;
const RELEASES_URL = `${REPO_URL}/releases/latest`;
const CREATOR_WEBSITE_URL = "https://www.naphierawalie.tech/";
const SPONSORS_URL = "https://github.com/sponsors/naphiertech";

export const SITE_CONFIG = {
  name: "PhierDL",
  tagline:
    "Fast, local-first Rust download manager with native BitTorrent & universal stream companion.",
  description:
    "Multi-segment HTTP transfers, native BitTorrent & magnet links (pure-Rust librqbit), universal HLS/DASH Stream Sniffer with demuxed audio preservation, and a crisp Geist monochrome interface. 100% free and open source.",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "https://phierdl.vercel.app",
  github: {
    owner: "naphiertech",
    repo: "PhierDL",
    repoUrl: REPO_URL,
    releasesUrl: RELEASES_URL,
    releasesApiUrl:
      "https://api.github.com/repos/naphiertech/PhierDL/releases/latest",
    releasesListApiUrl:
      "https://api.github.com/repos/naphiertech/PhierDL/releases?per_page=20",
    extensionSourceUrl: `${REPO_URL}/tree/main/extensions/browser`,
    issuesUrl: `${REPO_URL}/issues`,
  },
  fallbackVersions: ["v1.2.7", "v1.2.6", "v1.2.5", "v1.2.4", "v1.2.3", "v1.2.2", "v1.2.1", "v1.2.0", "v1.1.0", "v1.0.0"] as readonly string[],
  fallbackRelease: {
    version: "v1.2.7",
    downloadUrl: RELEASES_URL,
    assetName: "PhierDL_1.2.7_x64-setup.exe",
    macDownloadUrl: RELEASES_URL,
    macAssetName: "PhierDL_1.2.7_universal.dmg",
    companionZipUrl: RELEASES_URL,
    publishedAt: null as string | null,
    isFallback: true,
  },
  platforms: {
    available: "Windows 10/11 (x64) · macOS 11+ (Apple Silicon & Intel)",
    planned: "Linux builds planned",
  },
  creator: {
    name: "Naphier",
    handle: "naphiertech",
    websiteUrl: CREATOR_WEBSITE_URL,
    githubUrl: GITHUB_BASE,
    sponsorsUrl: SPONSORS_URL,
    supportLinks: [
      {
        id: "github-sponsors",
        label: "Sponsor on GitHub",
        href: SPONSORS_URL,
        icon: "heart",
        primary: true,
      },
      {
        id: "creator-site",
        label: "naphierawalie.tech",
        href: CREATOR_WEBSITE_URL,
        icon: "globe",
      },
      {
        id: "github-profile",
        label: "@naphiertech",
        href: GITHUB_BASE,
        icon: "github",
      },
    ] satisfies SupportLink[],
  },
} as const;
