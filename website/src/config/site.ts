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
  tagline: "Fast, local-first Rust download manager & universal stream companion.",
  description:
    "Multi-segment HTTP transfers, universal HLS/DASH Stream Sniffer with demuxed audio preservation, and a crisp Geist monochrome interface. 100% free and open source.",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "https://phierdl.vercel.app",
  github: {
    owner: "naphiertech",
    repo: "PhierDL",
    repoUrl: REPO_URL,
    releasesUrl: RELEASES_URL,
    releasesApiUrl:
      "https://api.github.com/repos/naphiertech/PhierDL/releases/latest",
    extensionSourceUrl: `${REPO_URL}/tree/main/extensions/browser`,
    issuesUrl: `${REPO_URL}/issues`,
  },
  fallbackRelease: {
    version: "v1.5",
    downloadUrl: RELEASES_URL,
    assetName: "phierdl-desktop.exe",
    publishedAt: null as string | null,
    isFallback: true,
  },
  platforms: {
    available: "Windows 10/11 (x64) · Standalone .exe",
    planned: "macOS & Linux builds planned",
  },
  creator: {
    name: "Naphier",
    handle: "naphiertech",
    websiteUrl: CREATOR_WEBSITE_URL,
    githubUrl: GITHUB_BASE,
    sponsorsUrl: SPONSORS_URL,
    supportNote:
      "PhierDL is built and maintained independently with zero telemetry, zero ads, and zero paywalls. If it saves you time, consider supporting future Windows, macOS, and Linux releases.",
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
