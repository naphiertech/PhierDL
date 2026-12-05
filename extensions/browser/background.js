import {
  DEFAULT_CONFIG,
  buildStreamFilename,
  classifyMediaCandidate,
  extractBasename,
  extractBlobOrigin,
  isBlobOrDataUrl,
  isCanonicalMediaPage,
  isHttpUrl,
  isMagnetUrl,
  normalizeConfig,
  resolveCookieLookupUrls,
  shouldInterceptDownload,
  upsertDetectedStream,
} from "./filter.js";

const CONTEXT_MENU_ID = "phierdl-download-link";
const HEALTH_TIMEOUT_MS = 1200;
const HANDOFF_TIMEOUT_MS = 3500;
const BLOB_HANDOFF_TIMEOUT_MS = 30_000;
const MAX_BLOB_INTERCEPT_BYTES = 128 * 1024 * 1024;
const MAX_PENDING_REQUEST_HEADERS = 250;
const SESSION_STATE_KEY = "phierdl_tab_media_v1";
const inFlightDownloadIds = new Set();
const pendingRequestHeaders = new Map();
const tabStreams = new Map();
const tabPageUrl = new Map();

let hydratePromise = null;

function ensureHydrated() {
  if (!hydratePromise) {
    hydratePromise = (async () => {
      if (!chrome.storage?.session?.get) return;
      try {
        const stored = await chrome.storage.session.get(SESSION_STATE_KEY);
        const state = stored?.[SESSION_STATE_KEY];
        if (!state || typeof state !== "object") return;
        if (state.streams && typeof state.streams === "object") {
          for (const [k, list] of Object.entries(state.streams)) {
            const tabId = Number(k);
            if (Number.isInteger(tabId) && tabId >= 0 && Array.isArray(list) && !tabStreams.has(tabId)) {
              tabStreams.set(tabId, list);
            }
          }
        }
        if (state.pageUrls && typeof state.pageUrls === "object") {
          for (const [k, url] of Object.entries(state.pageUrls)) {
            const tabId = Number(k);
            if (Number.isInteger(tabId) && tabId >= 0 && typeof url === "string" && !tabPageUrl.has(tabId)) {
              tabPageUrl.set(tabId, url);
            }
          }
        }
      } catch {
        // Ignore session storage unavailability.
      }
    })();
  }
  return hydratePromise;
}

function persistTabState() {
  if (!chrome.storage?.session?.set) return;
  try {
    const streams = {};
    for (const [tabId, list] of tabStreams.entries()) {
      if (Array.isArray(list) && list.length > 0) {
        streams[String(tabId)] = list;
      }
    }
    const pageUrls = {};
    for (const [tabId, url] of tabPageUrl.entries()) {
      if (typeof url === "string" && url) {
        pageUrls[String(tabId)] = url;
      }
    }
    void chrome.storage.session.set({
      [SESSION_STATE_KEY]: { streams, pageUrls },
    });
  } catch {
    // Ignore transient storage errors.
  }
}

void ensureHydrated();

function updateTabBadge(tabId) {
  if (typeof tabId !== "number" || tabId < 0 || !chrome.action?.setBadgeText) {
    return;
  }
  const list = tabStreams.get(tabId) || [];
  const primaryCount = list.filter((item) => item.kind !== "subtitle").length;
  const count = primaryCount > 0 ? primaryCount : list.length;
  try {
    void chrome.action.setBadgeText({
      tabId,
      text: count > 0 ? String(count) : "",
    });
    if (count > 0 && chrome.action.setBadgeBackgroundColor) {
      void chrome.action.setBadgeBackgroundColor({ tabId, color: "#171717" });
    }
    if (count > 0 && chrome.action.setBadgeTextColor) {
      void chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
    }
  } catch {
    // Ignore badge updates for closed tabs.
  }
}

function clearTabStreams(tabId) {
  tabStreams.delete(tabId);
  updateTabBadge(tabId);
  persistTabState();
}

function readHeaderValue(headers, targetName) {
  if (!Array.isArray(headers)) return null;
  const lower = targetName.toLowerCase();
  for (const h of headers) {
    if (h && typeof h.name === "string" && h.name.toLowerCase() === lower) {
      return typeof h.value === "string" ? h.value.trim() : null;
    }
  }
  return null;
}

function sameTabDocument(prevUrl, nextUrl) {
  if (!prevUrl || !nextUrl) return false;
  try {
    const a = new URL(prevUrl);
    const b = new URL(nextUrl);
    return a.origin === b.origin && a.pathname === b.pathname && a.search === b.search;
  } catch {
    return prevUrl === nextUrl;
  }
}

async function getConfig() {
  const stored = await chrome.storage.local.get(DEFAULT_CONFIG);
  return normalizeConfig(stored);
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

async function readCookieHeader(url, incognito) {
  try {
    const lookupUrls = resolveCookieLookupUrls(url);
    if (lookupUrls.length === 0) return null;

    let storeId;
    if (incognito) {
      if (typeof chrome.cookies.getAllCookieStores !== "function") {
        return null;
      }
      const stores = await chrome.cookies.getAllCookieStores();
      const incogStore = stores.find(
        (s) => s.id && s.id !== "0" && s.id !== "firefox-default",
      );
      if (!incogStore) return null;
      storeId = incogStore.id;
    }

    const seen = new Map();
    for (const lookupUrl of lookupUrls) {
      const query = storeId ? { url: lookupUrl, storeId } : { url: lookupUrl };
      const cookies = await chrome.cookies.getAll(query);
      if (!cookies) continue;
      for (const cookie of cookies) {
        if (cookie?.name && !seen.has(cookie.name)) {
          seen.set(cookie.name, cookie.value);
        }
      }
    }

    if (seen.size === 0) return null;
    return Array.from(seen.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  } catch {
    return null;
  }
}

async function handoffToPhierDL({
  url,
  filename,
  fileSize,
  mime,
  referer,
  origin,
  source,
  incognito,
  forceConfirm,
  isMedia,
  config,
}) {
  const token = (config.token || "").trim();
  if (!token) return false;

  const online = await isPhierDLOnline(config.port);
  if (!online) return false;

  const cookies = await readCookieHeader(url, Boolean(incognito));
  const extraHeaders = {};
  if (typeof origin === "string" && origin.trim()) {
    extraHeaders.Origin = origin.trim();
  }

  const payload = {
    url,
    filename: filename || null,
    fileSize:
      typeof fileSize === "number" && fileSize >= 0 ? fileSize : null,
    mime: mime || null,
    cookies: cookies || null,
    referer: referer || null,
    userAgent: navigator.userAgent || null,
    headers: extraHeaders,
    queueId: config.queueId || "default",
    source: source || "intercept",
    forceConfirm: Boolean(forceConfirm),
  };
  if (typeof isMedia === "boolean") {
    payload.isMedia = isMedia;
  }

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
    return Boolean(
      data &&
        (data.accepted === true ||
          (typeof data.id === "string" && data.id.length > 0)),
    );
  } catch {
    return false;
  }
}

async function readBlobFromTabs(blobUrl, maxBytes) {
  if (!chrome.scripting?.executeScript || !chrome.tabs?.query) {
    return null;
  }
  const blobOrigin = extractBlobOrigin(blobUrl);
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return null;
  }

  const orderedIds = [];
  const pushUnique = (id) => {
    if (typeof id === "number" && id >= 0 && !orderedIds.includes(id)) {
      orderedIds.push(id);
    }
  };

  // Prioritize active tab matching blob origin, then other tabs matching blob origin,
  // then the currently active tab (covers cross-origin iframes).
  if (blobOrigin) {
    for (const tab of tabs) {
      if (tab.active && typeof tab.url === "string" && tab.url.startsWith(blobOrigin)) {
        pushUnique(tab.id);
      }
    }
    for (const tab of tabs) {
      if (typeof tab.url === "string" && tab.url.startsWith(blobOrigin)) {
        pushUnique(tab.id);
      }
    }
  }
  for (const tab of tabs) {
    if (tab.active && typeof tab.url === "string" && isHttpUrl(tab.url)) {
      pushUnique(tab.id);
    }
  }

  const readInPage = async (targetUrl, limit) => {
    try {
      const res = await fetch(targetUrl);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (blob.size > limit) return { tooLarge: true };
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(reader.error || new Error("read failed"));
        reader.readAsDataURL(blob);
      });
      const comma = dataUrl.indexOf(",");
      if (comma < 0) return null;
      return {
        base64: dataUrl.slice(comma + 1),
        size: blob.size,
        type: blob.type || "",
      };
    } catch {
      return null;
    }
  };

  for (const tabId of orderedIds) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: readInPage,
        args: [blobUrl, maxBytes],
      });
      if (!Array.isArray(results)) continue;
      for (const frame of results) {
        const value = frame?.result;
        if (!value || typeof value !== "object") continue;
        if (value.tooLarge) {
          return null;
        }
        if (typeof value.base64 === "string") {
          const decoded = await fetch(
            `data:application/octet-stream;base64,${value.base64}`,
          );
          const buffer = await decoded.arrayBuffer();
          return {
            buffer,
            size: typeof value.size === "number" ? value.size : buffer.byteLength,
            type: typeof value.type === "string" ? value.type : "",
          };
        }
      }
    } catch {
      // Tab may be restricted (chrome://) or closed; try next candidate.
    }
  }
  return null;
}

async function handoffBlobToPhierDL({
  url,
  filename,
  fileSize,
  mime,
  referer,
  source,
  config,
}) {
  const token = (config.token || "").trim();
  if (!token) return false;

  if (typeof fileSize === "number" && fileSize > MAX_BLOB_INTERCEPT_BYTES) {
    return false;
  }

  const online = await isPhierDLOnline(config.port);
  if (!online) return false;

  let payloadBuffer = null;
  let resolvedMime = mime || null;
  const trimmed = url.trim();
  const isData = trimmed.toLowerCase().startsWith("data:");

  try {
    if (isData) {
      const res = await fetch(trimmed);
      if (!res.ok) return false;
      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX_BLOB_INTERCEPT_BYTES) return false;
      payloadBuffer = buf;
      if (!resolvedMime) {
        resolvedMime = res.headers.get("content-type") || null;
      }
    } else {
      const captured = await readBlobFromTabs(trimmed, MAX_BLOB_INTERCEPT_BYTES);
      if (!captured || captured.buffer.byteLength > MAX_BLOB_INTERCEPT_BYTES) {
        return false;
      }
      payloadBuffer = captured.buffer;
      if (!resolvedMime && captured.type) {
        resolvedMime = captured.type;
      }
    }
  } catch {
    return false;
  }

  const displayUrl = isData
    ? trimmed.slice(0, Math.min(trimmed.indexOf(",") > 0 ? trimmed.indexOf(",") : 120, 180))
    : trimmed;

  const params = new URLSearchParams();
  params.set("url", displayUrl);
  if (filename) params.set("filename", filename);
  if (resolvedMime) params.set("mime", resolvedMime);
  if (referer) params.set("referer", referer);
  params.set("queueId", config.queueId || "default");
  params.set("source", source || "blob_intercept");

  try {
    const res = await fetchWithTimeout(
      `http://127.0.0.1:${config.port}/api/v1/downloads/blob?${params.toString()}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          Authorization: `Bearer ${token}`,
        },
        body: payloadBuffer,
      },
      BLOB_HANDOFF_TIMEOUT_MS,
    );
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(
      data &&
        (data.accepted === true ||
          (typeof data.id === "string" && data.id.length > 0)),
    );
  } catch {
    return false;
  }
}

function safeSuggest(suggest) {
  try {
    suggest();
  } catch {
    // Download may already have been cancelled or finalized.
  }
}

async function cancelAndEraseBrowserDownload(downloadId) {
  try {
    await chrome.downloads.cancel(downloadId);
  } catch {
    // Download may have already finished before cancel arrived.
  }
  try {
    await chrome.downloads.erase({ id: downloadId });
  } catch {
    // Ignore erase errors if the entry was already removed.
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: CONTEXT_MENU_ID,
        title: "Download with PhierDL",
        contexts: ["link", "image", "video", "audio", "page"],
      },
      () => {
        void chrome.runtime.lastError;
      },
    );
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId !== CONTEXT_MENU_ID) return;
    await ensureHydrated();
    const config = await getConfig();
    const pageUrl = info.pageUrl || tab?.url || "";

    // On non-canonical streaming pages (e.g., Miruro, Plyr/hls.js embeds), when the user
    // right-clicks the video or page (not an explicit hyperlink), prefer the top detected
    // media stream captured by our passive webRequest sniffer over the HTML page URL.
    if (
      !info.linkUrl &&
      typeof tab?.id === "number" &&
      tab.id >= 0 &&
      !isCanonicalMediaPage(pageUrl)
    ) {
      const streams = tabStreams.get(tab.id) || [];
      const primary = streams.find((s) => s.kind !== "subtitle");
      if (primary) {
        await handoffToPhierDL({
          url: primary.url,
          filename: buildStreamFilename(
            primary.title || tab?.title || "",
            primary.url,
            primary.ext,
          ),
          fileSize: primary.contentLength ?? null,
          mime: primary.mime ?? null,
          referer: primary.referer || pageUrl || null,
          origin: primary.origin || null,
          source: "sniffer",
          incognito: Boolean(tab?.incognito),
          forceConfirm: true,
          isMedia: primary.isMedia,
          config,
        });
        return;
      }
    }

    // Prefer linkUrl, then an HTTP(S) srcUrl (skipping blob: video src),
    // falling back to the active page/tab URL so right-clicking a YouTube/Facebook page works.
    const candidates = [info.linkUrl, info.srcUrl, info.pageUrl, tab?.url];
    const targetUrl = candidates.find((u) => isHttpUrl(u) || isMagnetUrl(u));
    if (!targetUrl) return;
    await handoffToPhierDL({
      url: targetUrl,
      filename: null,
      fileSize: null,
      mime: null,
      referer: pageUrl || null,
      origin: null,
      source: "context_menu",
      incognito: Boolean(tab?.incognito),
      forceConfirm: true,
      config,
    });
  } catch {
    // Never leave an unhandled rejection in the service worker.
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") {
    return false;
  }

  if (message.type === "phierdl-handoff-magnet") {
    void (async () => {
      try {
        const magnetUrl =
          typeof message.url === "string" ? message.url.trim() : "";
        if (!isMagnetUrl(magnetUrl)) {
          sendResponse({ ok: false, reason: "invalid_url" });
          return;
        }
        const config = await getConfig();
        if (!config.enabled || !(config.token || "").trim()) {
          sendResponse({ ok: false, reason: "disabled_or_unpaired" });
          return;
        }
        const referer =
          typeof message.referer === "string" && message.referer.trim()
            ? message.referer.trim()
            : _sender?.tab?.url || null;
        if (referer && isDomainExcluded(referer, config.excludedDomains)) {
          sendResponse({ ok: false, reason: "excluded_domain" });
          return;
        }
        const online = await isPhierDLOnline(config.port);
        if (!online) {
          sendResponse({ ok: false, reason: "offline" });
          return;
        }
        const accepted = await handoffToPhierDL({
          url: magnetUrl,
          filename: null,
          fileSize: null,
          mime: "application/x-bittorrent",
          referer,
          origin: null,
          source: "magnet_click",
          incognito: Boolean(_sender?.tab?.incognito),
          forceConfirm: true,
          config,
        });
        sendResponse({
          ok: accepted,
          reason: accepted ? "accepted" : "rejected",
        });
      } catch {
        sendResponse({ ok: false, reason: "error" });
      }
    })();
    return true;
  }

  if (message.type === "phierdl-get-tab-media") {
    const tabId = typeof message.tabId === "number" ? message.tabId : -1;
    void (async () => {
      await ensureHydrated();
      sendResponse({ streams: tabId >= 0 ? tabStreams.get(tabId) || [] : [] });
    })();
    return true;
  }

  if (message.type === "phierdl-handoff-stream") {
    void (async () => {
      try {
        const stream = message.stream;
        if (!stream || !isHttpUrl(stream.url)) {
          sendResponse({ ok: false, reason: "invalid_url" });
          return;
        }
        const config = await getConfig();
        if (!(config.token || "").trim()) {
          sendResponse({ ok: false, reason: "missing_token" });
          return;
        }
        const online = await isPhierDLOnline(config.port);
        if (!online) {
          sendResponse({ ok: false, reason: "offline" });
          return;
        }
        const accepted = await handoffToPhierDL({
          url: stream.url,
          filename: buildStreamFilename(
            stream.title || message.tabTitle || "",
            stream.url,
            stream.ext || "mp4",
          ),
          fileSize:
            typeof stream.contentLength === "number"
              ? stream.contentLength
              : null,
          mime: stream.mime || null,
          referer: stream.referer || message.pageUrl || null,
          origin: stream.origin || null,
          source: "sniffer",
          incognito: Boolean(message.incognito),
          forceConfirm: true,
          isMedia: Boolean(stream.isMedia),
          config,
        });
        sendResponse({
          ok: accepted,
          reason: accepted ? "accepted" : "rejected",
        });
      } catch {
        sendResponse({ ok: false, reason: "error" });
      }
    })();
    return true;
  }

  if (message.type !== "phierdl-handoff-tab") {
    return false;
  }
  void (async () => {
    try {
      const targetUrl = typeof message.url === "string" ? message.url : "";
      if (!isHttpUrl(targetUrl)) {
        sendResponse({ ok: false, reason: "invalid_url" });
        return;
      }
      const config = await getConfig();
      if (!(config.token || "").trim()) {
        sendResponse({ ok: false, reason: "missing_token" });
        return;
      }
      const online = await isPhierDLOnline(config.port);
      if (!online) {
        sendResponse({ ok: false, reason: "offline" });
        return;
      }
      const accepted = await handoffToPhierDL({
        url: targetUrl,
        filename: null,
        fileSize: null,
        mime: null,
        referer: targetUrl,
        origin: null,
        source: "popup",
        incognito: Boolean(message.incognito),
        forceConfirm: true,
        config,
      });
      sendResponse({
        ok: accepted,
        reason: accepted ? "accepted" : "rejected",
      });
    } catch {
      sendResponse({ ok: false, reason: "error" });
    }
  })();
  return true;
});

// Passive read-only media stream sniffer (HLS, DASH, progressive video/audio, subtitles).
if (chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    void (async () => {
      await ensureHydrated();
      tabPageUrl.delete(tabId);
      tabStreams.delete(tabId);
      persistTabState();
    })();
  });
}

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === "string") {
      const nextUrl = changeInfo.url;
      void (async () => {
        await ensureHydrated();
        const prev = tabPageUrl.get(tabId);
        if (prev && !sameTabDocument(prev, nextUrl)) {
          clearTabStreams(tabId);
        }
        tabPageUrl.set(tabId, nextUrl);
        persistTabState();
      })();
    }
  });
}

if (chrome.webRequest?.onBeforeSendHeaders) {
  const onBeforeSend = (details) => {
    if (details.tabId < 0 || !isHttpUrl(details.url)) return;
    const referer = readHeaderValue(details.requestHeaders, "referer");
    const origin = readHeaderValue(details.requestHeaders, "origin");
    if (!referer && !origin) return;
    if (pendingRequestHeaders.size >= MAX_PENDING_REQUEST_HEADERS) {
      const oldestKey = pendingRequestHeaders.keys().next().value;
      if (oldestKey !== undefined) pendingRequestHeaders.delete(oldestKey);
    }
    pendingRequestHeaders.set(details.requestId, { referer, origin });
  };
  try {
    chrome.webRequest.onBeforeSendHeaders.addListener(
      onBeforeSend,
      { urls: ["http://*/*", "https://*/*"] },
      ["requestHeaders", "extraHeaders"],
    );
  } catch {
    chrome.webRequest.onBeforeSendHeaders.addListener(
      onBeforeSend,
      { urls: ["http://*/*", "https://*/*"] },
      ["requestHeaders"],
    );
  }
}

if (chrome.webRequest?.onHeadersReceived) {
  chrome.webRequest.onHeadersReceived.addListener(
    (details) => {
      if (details.tabId < 0) return;
      if (details.type === "main_frame") {
        const navTabId = details.tabId;
        const navUrl = details.url;
        void (async () => {
          await ensureHydrated();
          const prev = tabPageUrl.get(navTabId);
          if (prev && !sameTabDocument(prev, navUrl)) {
            clearTabStreams(navTabId);
          }
          tabPageUrl.set(navTabId, navUrl);
          persistTabState();
        })();
        return;
      }
      if (details.statusCode !== 200 && details.statusCode !== 206) return;

      const mime = readHeaderValue(details.responseHeaders, "content-type");
      const rawLen = readHeaderValue(details.responseHeaders, "content-length");
      const contentLength = rawLen ? Number.parseInt(rawLen, 10) : null;

      const classified = classifyMediaCandidate({
        url: details.url,
        mime,
        contentLength: Number.isFinite(contentLength) ? contentLength : null,
      });
      if (!classified) return;

      const reqHdrs = pendingRequestHeaders.get(details.requestId) || {};
      const fallbackReferer =
        reqHdrs.referer || details.initiator || details.documentUrl || null;
      let fallbackOrigin = reqHdrs.origin || null;
      if (!fallbackOrigin && fallbackReferer) {
        try {
          fallbackOrigin = new URL(fallbackReferer).origin;
        } catch {
          fallbackOrigin = null;
        }
      }

      const tabId = details.tabId;
      void (async () => {
        await ensureHydrated();
        let tabTitle = "";
        let pageUrl = tabPageUrl.get(tabId) || "";
        try {
          const tab = await chrome.tabs.get(tabId);
          tabTitle = tab?.title || "";
          if (tab?.url) {
            pageUrl = tab.url;
            tabPageUrl.set(tabId, tab.url);
          }
        } catch {
          // Tab may have closed.
        }

        // Skip sniffing low-level CDN chunks on canonical yt-dlp sites (YouTube/Facebook/TikTok)
        // so the toolbar badge stays clean and native extractors handle them.
        if (isCanonicalMediaPage(pageUrl)) {
          return;
        }

        const nextList = upsertDetectedStream(tabStreams.get(tabId) || [], {
          ...classified,
          url: details.url,
          mime,
          contentLength: Number.isFinite(contentLength) ? contentLength : null,
          referer: fallbackReferer || pageUrl || null,
          origin: fallbackOrigin,
          title: tabTitle,
          seenAt: Date.now(),
        });
        tabStreams.set(tabId, nextList);
        updateTabBadge(tabId);
        persistTabState();
      })();
    },
    { urls: ["http://*/*", "https://*/*"] },
    ["responseHeaders"],
  );
}

if (chrome.webRequest?.onCompleted) {
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      pendingRequestHeaders.delete(details.requestId);
    },
    { urls: ["http://*/*", "https://*/*"] },
  );
}

if (chrome.webRequest?.onErrorOccurred) {
  chrome.webRequest.onErrorOccurred.addListener(
    (details) => {
      pendingRequestHeaders.delete(details.requestId);
    },
    { urls: ["http://*/*", "https://*/*"] },
  );
}

if (chrome.downloads.onDeterminingFilename) {
  // Chromium pre-Save-As interception: runs after server headers resolve filename/MIME
  // and before the browser opens its native File Explorer prompt.
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    if (inFlightDownloadIds.has(item.id)) {
      safeSuggest(suggest);
      return false;
    }
    inFlightDownloadIds.add(item.id);

    void (async () => {
      let intercepted = false;
      try {
        const config = await getConfig();
        if (!shouldInterceptDownload(item, config)) {
          return;
        }

        const url = item.finalUrl || item.url;
        const accepted = isBlobOrDataUrl(url)
          ? await handoffBlobToPhierDL({
              url,
              filename: extractBasename(item.filename),
              fileSize: item.fileSize,
              mime: item.mime,
              referer: item.referrer || null,
              source: "blob_intercept",
              config,
            })
          : await handoffToPhierDL({
              url,
              filename: extractBasename(item.filename),
              fileSize: item.fileSize,
              mime: item.mime,
              referer: item.referrer || null,
              source: "intercept",
              incognito: Boolean(item.incognito),
              config,
            });

        // Cancel browser download ONLY after PhierDL confirms acceptance (201/202).
        if (accepted) {
          intercepted = true;
          await cancelAndEraseBrowserDownload(item.id);
        }
      } catch {
        // Silent fallback: hand control cleanly back to the browser.
      } finally {
        inFlightDownloadIds.delete(item.id);
        if (!intercepted) {
          safeSuggest(suggest);
        }
      }
    })();

    // Return true to handle suggest() asynchronously.
    return true;
  });
} else {
  // Firefox fallback (onDeterminingFilename is Chromium-only).
  chrome.downloads.onCreated.addListener(async (item) => {
    try {
      const config = await getConfig();
      if (!shouldInterceptDownload(item, config)) {
        return;
      }

      const url = item.finalUrl || item.url;
      const accepted = isBlobOrDataUrl(url)
        ? await handoffBlobToPhierDL({
            url,
            filename: extractBasename(item.filename),
            fileSize: item.fileSize,
            mime: item.mime,
            referer: item.referrer || null,
            source: "blob_intercept",
            config,
          })
        : await handoffToPhierDL({
            url,
            filename: extractBasename(item.filename),
            fileSize: item.fileSize,
            mime: item.mime,
            referer: item.referrer || null,
            source: "intercept",
            incognito: Boolean(item.incognito),
            config,
          });

      if (accepted) {
        await cancelAndEraseBrowserDownload(item.id);
      }
    } catch {
      // Silent fallback: never interrupt browser downloads if handoff fails.
    }
  });
}
