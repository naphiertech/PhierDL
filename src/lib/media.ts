const MEDIA_SITE_HOSTS = [
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "twitch.tv",
  "tiktok.com",
  "dailymotion.com",
  "dai.ly",
  "soundcloud.com",
  "x.com",
  "twitter.com",
  "instagram.com",
  "threads.net",
  "threads.com",
  "reddit.com",
  "redd.it",
  "bilibili.com",
  "b23.tv",
  "rumble.com",
  "bandcamp.com",
  "facebook.com",
  "fb.watch",
  "fb.gg",
  "streamable.com",
  "kick.com",
  "pinterest.com",
  "pin.it",
  "linkedin.com",
  "loom.com",
  "odysee.com",
];

const NON_MEDIA_EXTENSIONS = new Set([
  "zip",
  "7z",
  "rar",
  "tar",
  "gz",
  "tgz",
  "xz",
  "bz2",
  "iso",
  "img",
  "exe",
  "msi",
  "dmg",
  "pkg",
  "deb",
  "rpm",
  "apk",
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "csv",
  "txt",
  "bin",
]);

export function isLikelyMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    const hostMatch = MEDIA_SITE_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
    if (!hostMatch) return false;

    const lastSegment = parsed.pathname.split("/").pop() ?? "";
    const dotIdx = lastSegment.lastIndexOf(".");
    if (dotIdx > 0 && dotIdx < lastSegment.length - 1) {
      const ext = lastSegment.slice(dotIdx + 1).toLowerCase();
      if (NON_MEDIA_EXTENSIONS.has(ext)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "--:--";
  }
  const whole = Math.round(seconds);
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
