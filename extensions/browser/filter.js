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

export function isMagnetUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  return lower.startsWith("magnet:?") && lower.includes("xt=urn:");
}

export function isBlobOrDataUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return false;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("blob:")) {
    return isHttpUrl(trimmed.slice(5));
  }
  return lower.startsWith("data:");
}

export function extractBlobOrigin(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith("blob:")) return null;
  try {
    const parsed = new URL(trimmed.slice(5));
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.origin
      : null;
  } catch {
    return null;
  }
}

const SERVICE_WORKER_VIRTUAL_DOWNLOAD_PREFIXES = [
  ["web.telegram.org", ["/k/d/", "/a/download/", "/z/download/", "/k/stream/"]],
  ["webk.telegram.org", ["/d/", "/stream/"]],
  ["webz.telegram.org", ["/download/", "/stream/"]],
];

/**
 * Returns `true` for client-decrypted Service Worker virtual download endpoints
 * (such as Telegram Web `/k/d/<id>`). These URLs do not exist as downloadable files on
 * the remote server and return redirects (`302`) outside the browser's Service Worker.
 */
export function isServiceWorkerVirtualDownloadUrl(rawUrl) {
  if (!isHttpUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    for (const [swHost, prefixes] of SERVICE_WORKER_VIRTUAL_DOWNLOAD_PREFIXES) {
      if (host === swHost && prefixes.some((prefix) => path.startsWith(prefix))) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function isDomainExcluded(rawUrl, excludedDomains) {
  if (!rawUrl || !Array.isArray(excludedDomains) || !excludedDomains.length) {
    return false;
  }
  try {
    const target = rawUrl.trim().toLowerCase().startsWith("blob:")
      ? rawUrl.trim().slice(5)
      : rawUrl;
    const host = new URL(target).hostname.toLowerCase();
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
      if (typeof rawUrl === "string" && rawUrl.trim().toLowerCase().startsWith("data:")) {
        return "";
      }
      try {
        const target =
          typeof rawUrl === "string" && rawUrl.trim().toLowerCase().startsWith("blob:")
            ? rawUrl.trim().slice(5)
            : rawUrl;
        const path = new URL(target).pathname;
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
  if (!url || (!isHttpUrl(url) && !isBlobOrDataUrl(url))) return false;

  const excluded = config.excludedDomains || [];
  if (
    isDomainExcluded(url, excluded) ||
    (item?.url && isDomainExcluded(item.url, excluded)) ||
    (item?.referrer && isDomainExcluded(item.referrer, excluded))
  ) {
    return false;
  }

  if (
    isServiceWorkerVirtualDownloadUrl(url) ||
    (item?.url && isServiceWorkerVirtualDownloadUrl(item.url))
  ) {
    return false;
  }

  const mime = normalizeMime(item?.mime);
  if (mime && IGNORED_MIME_TYPES.has(mime)) {
    return false;
  }

  const ext = extractExtension(item?.filename || "", url);
  const isTorrentDownload =
    ext === "torrent" || mime === "application/x-bittorrent";
  if (isTorrentDownload) {
    return true;
  }

  const minBytes = Math.max(0, Number(config.minSizeKb) || 0) * 1024;
  const knownSize = typeof item?.fileSize === "number" && item.fileSize >= 0;
  if (knownSize && minBytes > 0 && item.fileSize < minBytes) {
    return false;
  }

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

const CANONICAL_MEDIA_HOSTS = [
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

const SEGMENT_EXTENSIONS = new Set([
  "ts",
  "m4s",
  "m4f",
  "cmfv",
  "cmfa",
  "cmft",
  "f4f",
]);

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mkv", "m4v", "mov", "flv"]);
const AUDIO_EXTENSIONS = new Set(["m4a", "mp3", "ogg", "opus", "flac", "wav"]);
const SUBTITLE_EXTENSIONS = new Set(["vtt", "srt", "ass", "ssa"]);

const HLS_MIMES = new Set([
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
  "audio/mpegurl",
  "audio/x-mpegurl",
]);
const DASH_MIMES = new Set(["application/dash+xml"]);
const SUBTITLE_MIMES = new Set([
  "text/vtt",
  "application/x-subrip",
  "text/srt",
  "text/x-ssa",
]);
const SEGMENT_MIMES = new Set(["video/mp2t", "video/iso.segment", "audio/iso.segment"]);

const MIN_PROGRESSIVE_VIDEO_BYTES = 256 * 1024;
const MIN_PROGRESSIVE_AUDIO_BYTES = 128 * 1024;

export function isCanonicalMediaPage(rawUrl) {
  if (!isHttpUrl(rawUrl)) return false;
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    return CANONICAL_MEDIA_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

function isLocalLoopbackUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1";
  } catch {
    return true;
  }
}

function looksLikeMediaSegmentUrl(urlObj, ext) {
  if (ext && SEGMENT_EXTENSIONS.has(ext)) return true;
  const pathLower = urlObj.pathname.toLowerCase();
  const queryLower = urlObj.search.toLowerCase();
  if (
    /(?:^|[/_-])(?:seg|segment|chunk|frag|part|init)[_-]?\d*\./i.test(
      pathLower,
    ) ||
    pathLower.endsWith("/init.mp4") ||
    pathLower.endsWith("/init.m4s")
  ) {
    return true;
  }
  if (queryLower.includes("bytestart=") || queryLower.includes("range=")) {
    return true;
  }
  return false;
}

function looksLikeExplicitMasterPlaylist(urlObj) {
  const pathLower = urlObj.pathname.toLowerCase();
  const lastSeg = pathLower.slice(pathLower.lastIndexOf("/") + 1);
  return lastSeg.includes("master") || lastSeg.includes("manifest");
}

function isExplicitMasterUrl(rawUrl) {
  try {
    return looksLikeExplicitMasterPlaylist(new URL(rawUrl));
  } catch {
    return false;
  }
}

function getUrlDirectoryPrefix(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const slash = parsed.pathname.lastIndexOf("/");
    const dir = slash >= 0 ? parsed.pathname.slice(0, slash + 1) : "/";
    return `${parsed.origin}${dir}`;
  } catch {
    return null;
  }
}

function looksLikeVariantPlaylist(urlObj) {
  const pathLower = urlObj.pathname.toLowerCase();
  if (looksLikeExplicitMasterPlaylist(urlObj)) {
    return false;
  }
  return (
    /(?:chunklist|media[_-]?\d|variant|tracks-|prog_index|level[_-]?\d|stream[_-]?\d|index[_-]?[va]\d)/i.test(
      pathLower,
    ) ||
    /(?:^|[/._-])\d{3,4}p(?:$|[/._-])/i.test(pathLower) ||
    /[_/]\d{3,4}x\d{3,4}(?:$|[/._-])/i.test(pathLower) ||
    /(?:^|[/._-])(?:audio|sound|aac|ac3|eac3|opus|video|vid|avc|hevc|h264|h265|vp9|av1)(?:$|[/._-]|\d)/i.test(
      pathLower,
    )
  );
}

/**
 * Classifies a network response into a downloadable media stream or subtitle candidate,
 * returning `null` for HTML pages, individual HLS/DASH segments, loopback calls, and tiny assets.
 */
export function classifyMediaCandidate({ url, mime, contentLength }) {
  if (!isHttpUrl(url) || isLocalLoopbackUrl(url)) return null;

  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }

  const normalizedMime = normalizeMime(mime);
  if (
    normalizedMime &&
    (IGNORED_MIME_TYPES.has(normalizedMime) ||
      SEGMENT_MIMES.has(normalizedMime) ||
      normalizedMime.startsWith("image/") ||
      normalizedMime === "application/javascript" ||
      normalizedMime === "text/javascript" ||
      normalizedMime === "text/css" ||
      normalizedMime === "application/json")
  ) {
    return null;
  }

  const ext = extractExtension("", parsed.href);
  const size =
    typeof contentLength === "number" && Number.isFinite(contentLength) && contentLength > 0
      ? contentLength
      : null;

  if (ext === "m3u8" || HLS_MIMES.has(normalizedMime)) {
    return {
      kind: "hls",
      badge: "HLS",
      ext: "mp4",
      isMedia: true,
      isMaster: !looksLikeVariantPlaylist(parsed),
    };
  }

  if (ext === "mpd" || DASH_MIMES.has(normalizedMime)) {
    return {
      kind: "dash",
      badge: "DASH",
      ext: "mp4",
      isMedia: true,
      isMaster: true,
    };
  }

  if (SUBTITLE_EXTENSIONS.has(ext) || SUBTITLE_MIMES.has(normalizedMime)) {
    return {
      kind: "subtitle",
      badge: "SUB",
      ext: SUBTITLE_EXTENSIONS.has(ext) ? ext : "vtt",
      isMedia: false,
      isMaster: false,
    };
  }

  if (looksLikeMediaSegmentUrl(parsed, ext)) {
    return null;
  }

  if (
    VIDEO_EXTENSIONS.has(ext) ||
    (normalizedMime && normalizedMime.startsWith("video/"))
  ) {
    if (size !== null && size < MIN_PROGRESSIVE_VIDEO_BYTES) {
      return null;
    }
    const resolvedExt = VIDEO_EXTENSIONS.has(ext)
      ? ext
      : normalizedMime === "video/webm"
        ? "webm"
        : "mp4";
    return {
      kind: "video",
      badge: resolvedExt.toUpperCase(),
      ext: resolvedExt,
      isMedia: false,
      isMaster: false,
    };
  }

  if (
    AUDIO_EXTENSIONS.has(ext) ||
    (normalizedMime && normalizedMime.startsWith("audio/"))
  ) {
    if (size !== null && size < MIN_PROGRESSIVE_AUDIO_BYTES) {
      return null;
    }
    const resolvedExt = AUDIO_EXTENSIONS.has(ext)
      ? ext
      : normalizedMime === "audio/mpeg"
        ? "mp3"
        : "m4a";
    return {
      kind: "audio",
      badge: resolvedExt.toUpperCase(),
      ext: resolvedExt,
      isMedia: false,
      isMaster: false,
    };
  }

  return null;
}

function streamRankScore(item) {
  if (item.kind === "hls" || item.kind === "dash") {
    if (item.isMaster) {
      return isExplicitMasterUrl(item.url) ? 50 : 40;
    }
    return 30;
  }
  if (item.kind === "video") return 20;
  if (item.kind === "audio") return 10;
  return 0;
}

function collapseSubordinateHlsVariants(mediaList) {
  const masters = mediaList
    .filter((item) => item.kind === "hls" && item.isMaster)
    .map((item) => ({
      url: item.url,
      dirPrefix: getUrlDirectoryPrefix(item.url),
      explicit: isExplicitMasterUrl(item.url),
    }))
    .filter((m) => Boolean(m.dirPrefix));

  if (masters.length === 0) {
    return mediaList;
  }

  return mediaList.filter((item) => {
    if (item.kind !== "hls" || isExplicitMasterUrl(item.url)) {
      return true;
    }
    const itemDir = getUrlDirectoryPrefix(item.url);
    return !masters.some((m) => {
      if (m.url === item.url) return false;
      // Child subdirectory playlist (e.g. `.../1/1080p/playlist.m3u8` or `.../1/audio-en/playlist.m3u8`
      // beneath `.../1/master.m3u8`).
      if (item.url.startsWith(m.dirPrefix)) {
        const rel = item.url.slice(m.dirPrefix.length);
        if (rel.includes("/")) {
          return true;
        }
      }
      // Sibling non-master variant in the exact same directory as an explicit master playlist.
      if (m.explicit && itemDir === m.dirPrefix && !item.isMaster) {
        return true;
      }
      return false;
    });
  });
}

/**
 * Deduplicates and ranks per-tab detected media streams: master HLS/DASH playlists first
 * (collapsing subordinate video-only/audio-only child playlists beneath a captured master),
 * followed by variant manifests, progressive videos (largest first), audio, and subtitles.
 */
export function upsertDetectedStream(existingList, entry, maxMedia = 12, maxSubtitles = 8) {
  const list = Array.isArray(existingList) ? [...existingList] : [];
  const idx = list.findIndex((item) => item.url === entry.url);
  if (idx >= 0) {
    const prev = list[idx];
    list[idx] = {
      ...prev,
      ...entry,
      referer: entry.referer || prev.referer || null,
      origin: entry.origin || prev.origin || null,
      contentLength: entry.contentLength ?? prev.contentLength ?? null,
      title: entry.title || prev.title || "",
      seenAt: entry.seenAt ?? prev.seenAt ?? Date.now(),
    };
  } else {
    list.push({
      ...entry,
      seenAt: entry.seenAt ?? Date.now(),
    });
  }

  const sortedMedia = list
    .filter((item) => item.kind !== "subtitle")
    .sort((a, b) => {
      const scoreDiff = streamRankScore(b) - streamRankScore(a);
      if (scoreDiff !== 0) return scoreDiff;
      const aIsManifest = a.kind === "hls" || a.kind === "dash";
      const bIsManifest = b.kind === "hls" || b.kind === "dash";
      if (aIsManifest && bIsManifest) {
        // Master manifests are tiny (~500 B–3 KB) whereas leaf segment playlists are much larger;
        // prefer the smaller manifest on equal rank when both sizes are known.
        const aLen = a.contentLength || 0;
        const bLen = b.contentLength || 0;
        if (aLen > 0 && bLen > 0 && aLen !== bLen) {
          return aLen - bLen;
        }
      } else {
        const sizeDiff = (b.contentLength || 0) - (a.contentLength || 0);
        if (sizeDiff !== 0) return sizeDiff;
      }
      return (b.seenAt || 0) - (a.seenAt || 0);
    });

  const media = collapseSubordinateHlsVariants(sortedMedia).slice(0, maxMedia);

  const subtitles = list
    .filter((item) => item.kind === "subtitle")
    .sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0))
    .slice(0, maxSubtitles);

  return [...media, ...subtitles];
}

/**
 * Builds a clean, Windows-safe filename from a tab title (or fallback URL basename) and extension.
 */
export function buildStreamFilename(tabTitle, rawUrl, ext) {
  const cleanExt = String(ext || "mp4")
    .trim()
    .replace(/^\./, "")
    .toLowerCase() || "mp4";

  let rawStem = typeof tabTitle === "string" ? tabTitle.trim() : "";
  if (rawStem) {
    // Strip trailing player/site branding after common separators when a meaningful prefix exists.
    const trimmedBrand = rawStem.replace(/\s+[|•·]\s+[^|•·]{2,32}$/, "").trim();
    if (trimmedBrand.length >= 4) {
      rawStem = trimmedBrand;
    }
  }

  if (!rawStem) {
    try {
      const last = new URL(rawUrl).pathname.split("/").pop() || "";
      rawStem = last.replace(/\.[^.]+$/, "");
    } catch {
      rawStem = "";
    }
  }

  const sanitized = rawStem
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .slice(0, 100)
    .trim();

  const stem = sanitized || (cleanExt === "vtt" || cleanExt === "srt" || cleanExt === "ass" ? "subtitles" : "video");
  if (stem.toLowerCase().endsWith(`.${cleanExt}`)) {
    return stem;
  }
  return `${stem}.${cleanExt}`;
}
