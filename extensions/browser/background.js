const DEFAULT_CONFIG = {
  enabled: true,
  port: 47832,
  token: "",
  minSizeKb: 1024,
  extensions: [
    "zip",
    "tar",
    "gz",
    "tgz",
    "7z",
    "rar",
    "xz",
    "iso",
    "img",
    "exe",
    "msi",
    "dmg",
    "pkg",
    "deb",
    "rpm",
    "mp4",
    "mkv",
    "webm",
    "pdf",
    "bin",
  ],
  excludedDomains: [],
  queueId: "default",
};

const CONTEXT_MENU_ID = "phierdl-download-link";
const HEALTH_TIMEOUT_MS = 1200;
const HANDOFF_TIMEOUT_MS = 3500;

async function getConfig() {
  const stored = await chrome.storage.local.get(DEFAULT_CONFIG);
  return {
    ...DEFAULT_CONFIG,
    ...stored,
    port: Number(stored.port) >= 1024 ? Number(stored.port) : DEFAULT_CONFIG.port,
    minSizeKb: Math.max(0, Number(stored.minSizeKb) || 0),
    extensions: Array.isArray(stored.extensions)
      ? stored.extensions.map((e) => String(e).trim().replace(/^\./, "").toLowerCase()).filter(Boolean)
      : DEFAULT_CONFIG.extensions,
    excludedDomains: Array.isArray(stored.excludedDomains)
      ? stored.excludedDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean)
      : [],
  };
}

function isHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isDomainExcluded(rawUrl, excludedDomains) {
  if (!excludedDomains.length) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return excludedDomains.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

function extractExtension(filename, rawUrl) {
  const candidate = filename && filename.trim() ? filename.trim() : (() => {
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

function extractBasename(path) {
  if (!path) return null;
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  const name = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  return name.trim() || null;
}

function shouldInterceptDownload(item, config) {
  if (!config.enabled) return false;
  const url = item.finalUrl || item.url;
  if (!url || !isHttpUrl(url)) return false;
  if (isDomainExcluded(url, config.excludedDomains)) return false;

  const minBytes = config.minSizeKb * 1024;
  const knownSize = typeof item.fileSize === "number" && item.fileSize >= 0;
  if (knownSize && minBytes > 0 && item.fileSize < minBytes) {
    return false;
  }

  if (config.extensions.length > 0) {
    const ext = extractExtension(extractBasename(item.filename) || "", url);
    if (!ext || !config.extensions.includes(ext)) {
      return false;
    }
  }

  return true;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function isPhierDLOnline(port) {
  try {
    const res = await fetchWithTimeout(
      `http://127.0.0.1:${port}/health`,
      { method: "GET" },
      HEALTH_TIMEOUT_MS,
    );
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && data.ok);
  } catch {
    return false;
  }
}

async function readCookieHeader(url) {
  try {
    const cookies = await chrome.cookies.getAll({ url });
    if (!cookies || cookies.length === 0) return null;
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch {
    return null;
  }
}

async function handoffToPhierDL({ url, filename, referer, config }) {
  const token = (config.token || "").trim();
  if (!token) return false;

  const online = await isPhierDLOnline(config.port);
  if (!online) return false;

  const cookies = await readCookieHeader(url);
  const payload = {
    url,
    filename: filename || null,
    cookies: cookies || null,
    referer: referer || null,
    userAgent: navigator.userAgent || null,
    queueId: config.queueId || "default",
  };

  try {
    const res = await fetchWithTimeout(
      `http://127.0.0.1:${config.port}/api/v1/downloads`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
      HANDOFF_TIMEOUT_MS,
    );
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && typeof data.id === "string" && data.id.length > 0);
  } catch {
    return false;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: CONTEXT_MENU_ID,
        title: "Download with PhierDL",
        contexts: ["link", "image", "video", "audio"],
      },
      () => {
        void chrome.runtime.lastError;
      },
    );
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const targetUrl = info.linkUrl || info.srcUrl;
    if (info.menuItemId !== CONTEXT_MENU_ID || !targetUrl) return;
    if (!isHttpUrl(targetUrl)) return;
    const config = await getConfig();
    await handoffToPhierDL({
      url: targetUrl,
      filename: null,
      referer: info.pageUrl || tab?.url || null,
      config,
    });
  } catch {
    // Never leave an unhandled rejection in the service worker.
  }
});

chrome.downloads.onCreated.addListener(async (item) => {
  try {
    const config = await getConfig();
    if (!shouldInterceptDownload(item, config)) {
      return;
    }

    const url = item.finalUrl || item.url;
    const accepted = await handoffToPhierDL({
      url,
      filename: extractBasename(item.filename),
      referer: item.referrer || null,
      config,
    });

    // Cancel browser download ONLY after PhierDL confirms acceptance.
    if (accepted) {
      try {
        await chrome.downloads.cancel(item.id);
        await chrome.downloads.erase({ id: item.id });
      } catch {
        // Download may have already finished before cancel arrived.
      }
    }
  } catch {
    // Silent fallback: never interrupt browser downloads if handoff fails.
  }
});
