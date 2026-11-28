import {
  DEFAULT_CONFIG,
  extractBasename,
  isHttpUrl,
  normalizeConfig,
  resolveCookieLookupUrls,
  shouldInterceptDownload,
} from "./filter.js";

const CONTEXT_MENU_ID = "phierdl-download-link";
const HEALTH_TIMEOUT_MS = 1200;
const HANDOFF_TIMEOUT_MS = 3500;
const inFlightDownloadIds = new Set();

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
  source,
  incognito,
  config,
}) {
  const token = (config.token || "").trim();
  if (!token) return false;

  const online = await isPhierDLOnline(config.port);
  if (!online) return false;

  const cookies = await readCookieHeader(url, Boolean(incognito));
  const payload = {
    url,
    filename: filename || null,
    fileSize:
      typeof fileSize === "number" && fileSize >= 0 ? fileSize : null,
    mime: mime || null,
    cookies: cookies || null,
    referer: referer || null,
    userAgent: navigator.userAgent || null,
    queueId: config.queueId || "default",
    source: source || "intercept",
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
    // Prefer linkUrl, then an HTTP(S) srcUrl (skipping YouTube blob: video src),
    // falling back to the active page/tab URL so right-clicking a YouTube video or watch page works.
    const candidates = [info.linkUrl, info.srcUrl, info.pageUrl, tab?.url];
    const targetUrl = candidates.find((u) => isHttpUrl(u));
    if (!targetUrl) return;
    const config = await getConfig();
    await handoffToPhierDL({
      url: targetUrl,
      filename: null,
      fileSize: null,
      mime: null,
      referer: info.pageUrl || tab?.url || null,
      source: "context_menu",
      incognito: Boolean(tab?.incognito),
      config,
    });
  } catch {
    // Never leave an unhandled rejection in the service worker.
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "phierdl-handoff-tab") {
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
        source: "popup",
        incognito: Boolean(message.incognito),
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
        const accepted = await handoffToPhierDL({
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
      const accepted = await handoffToPhierDL({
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
