export const DEFAULT_CONFIG = {
  enabled: true,
  port: 47832,
  token: "",
  minSizeKb: 0,
  extensions: [],
  excludedDomains: [],
  queueId: "default",
};

const IGNORED_MIME_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "multipart/related",
]);

const IGNORED_HTML_EXTENSIONS = new Set(["html", "htm", "xhtml", "mhtml"]);

export function normalizeConfig(stored) {
  const merged = { ...DEFAULT_CONFIG, ...(stored || {}) };
  return {
    ...merged,
    enabled: Boolean(merged.enabled),
    port:
      Number(merged.port) >= 1024 && Number(merged.port) <= 65535
        ? Number(merged.port)
        : DEFAULT_CONFIG.port,
    token: typeof merged.token === "string" ? merged.token.trim() : "",
    minSizeKb: Math.max(0, Number(merged.minSizeKb) || 0),
    extensions: Array.isArray(merged.extensions)
      ? merged.extensions
          .map((e) => String(e).trim().replace(/^\./, "").toLowerCase())
          .filter(Boolean)
      : [],
    excludedDomains: Array.isArray(merged.excludedDomains)
      ? merged.excludedDomains
          .map((d) => String(d).trim().toLowerCase())
          .filter(Boolean)
      : [],
    queueId:
      typeof merged.queueId === "string" && merged.queueId.trim()
        ? merged.queueId.trim()
        : "default",
  };
}

export function isHttpUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isDomainExcluded(rawUrl, excludedDomains) {
  if (!rawUrl || !Array.isArray(excludedDomains) || !excludedDomains.length) {
    return false;
  }
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return excludedDomains.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

export function extractBasename(path) {
  if (typeof path !== "string" || !path.trim()) return null;
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  const name = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  return name.trim() || null;
}

export function extractExtension(filename, rawUrl) {
  const baseFromName = extractBasename(filename);
  const candidate =
    baseFromName ||
    (() => {
      try {
        const path = new URL(rawUrl).pathname;
        return path.slice(path.lastIndexOf("/") + 1);
      } catch {
        return "";
      }
    })();

  const dotIdx = candidate.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === candidate.length - 1) return "";
  return candidate.slice(dotIdx + 1).toLowerCase();
}

const SHORT_LINK_COOKIE_PARENTS = [
  ["fb.watch", "https://www.facebook.com/"],
  ["fb.gg", "https://www.facebook.com/"],
  ["youtu.be", "https://www.youtube.com/"],
  ["redd.it", "https://www.reddit.com/"],
  ["vm.tiktok.com", "https://www.tiktok.com/"],
  ["vt.tiktok.com", "https://www.tiktok.com/"],
  ["b23.tv", "https://www.bilibili.com/"],
  ["pin.it", "https://www.pinterest.com/"],
  ["dai.ly", "https://www.dailymotion.com/"],
];

/**
 * Returns the ordered list of URLs to query in `chrome.cookies.getAll` for a handoff target.
 * Known short-link hosts include their parent platform origin so logged-in session cookies
 * are attached before redirects resolve.
 */
export function resolveCookieLookupUrls(rawUrl) {
  if (!isHttpUrl(rawUrl)) return [];
  const trimmed = rawUrl.trim();
  const urls = [trimmed];
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    for (const [shortHost, parentUrl] of SHORT_LINK_COOKIE_PARENTS) {
      if (host === shortHost || host.endsWith(`.${shortHost}`)) {
        if (!urls.includes(parentUrl)) {
          urls.push(parentUrl);
        }
        break;
      }
    }
  } catch {
    // Ignore malformed URLs after initial check.
  }
  return urls;
}

export function normalizeMime(rawMime) {
  if (typeof rawMime !== "string") return "";
  const semi = rawMime.indexOf(";");
  const base = semi >= 0 ? rawMime.slice(0, semi) : rawMime;
  return base.trim().toLowerCase();
}

/**
 * Pure interception predicate shared by Chromium `downloads.onDeterminingFilename`,
 * Firefox `downloads.onCreated`, and automated unit tests.
 */
export function shouldInterceptDownload(item, config) {
  if (!config || !config.enabled) return false;
  const url = item?.finalUrl || item?.url;
  if (!url || !isHttpUrl(url)) return false;

  const excluded = config.excludedDomains || [];
  if (
    isDomainExcluded(url, excluded) ||
    (item?.url && isDomainExcluded(item.url, excluded)) ||
    (item?.referrer && isDomainExcluded(item.referrer, excluded))
  ) {
    return false;
  }

  const mime = normalizeMime(item?.mime);
  if (mime && IGNORED_MIME_TYPES.has(mime)) {
    return false;
  }

  const minBytes = Math.max(0, Number(config.minSizeKb) || 0) * 1024;
  const knownSize = typeof item?.fileSize === "number" && item.fileSize >= 0;
  if (knownSize && minBytes > 0 && item.fileSize < minBytes) {
    return false;
  }

  const ext = extractExtension(item?.filename || "", url);
  const allowList = Array.isArray(config.extensions) ? config.extensions : [];

  if (allowList.length > 0) {
    if (!ext || !allowList.includes(ext)) {
      return false;
    }
    return true;
  }

  // Catch-all default mode: intercept all real file downloads (including extensionless
  // CDN/MediaFire/Drive URLs), while skipping saved HTML webpages.
  if (ext && IGNORED_HTML_EXTENSIONS.has(ext)) {
    return false;
  }

  return true;
}
