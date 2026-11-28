import { DEFAULT_CONFIG, isHttpUrl, normalizeConfig } from "./filter.js";

const statusBadge = document.getElementById("status-badge");
const statusText = document.getElementById("status-text");
const refreshBtn = document.getElementById("refresh-btn");
const setupCallout = document.getElementById("setup-callout");
const calloutText = document.getElementById("callout-text");
const settingsDrawer = document.getElementById("settings-drawer");
const form = document.getElementById("config-form");
const enabledEl = document.getElementById("enabled");
const portEl = document.getElementById("port");
const minSizeEl = document.getElementById("min-size-kb");
const tokenEl = document.getElementById("token");
const toggleTokenBtn = document.getElementById("toggle-token-btn");
const extensionsEl = document.getElementById("extensions");
const clearExtBtn = document.getElementById("clear-ext-btn");
const excludedEl = document.getElementById("excluded-domains");
const feedbackEl = document.getElementById("feedback");
const sendTabBtn = document.getElementById("send-tab-btn");
const sendTabLabel = document.getElementById("send-tab-label");
const tabHostEl = document.getElementById("tab-host");
const detectedSection = document.getElementById("detected-section");
const detectedCountEl = document.getElementById("detected-count");
const detectedListEl = document.getElementById("detected-list");

let activeTabInfo = null;
let detectedStreams = [];
let bridgeOnline = false;

function formatStreamSize(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

function streamSubtitle(stream) {
  let host = "";
  try {
    host = new URL(stream.url).host;
  } catch {
    host = stream.url;
  }
  const isManifest = stream.kind === "hls" || stream.kind === "dash";
  const size = isManifest ? null : formatStreamSize(stream.contentLength);
  const parts = [];
  if (isManifest) {
    parts.push(stream.isMaster ? "Master playlist" : "Stream variant");
  }
  if (size) parts.push(size);
  if (host) parts.push(host);
  return parts.join(" · ");
}

function renderDetectedStreams() {
  const hasToken = tokenEl.value.trim().length > 0;
  const canSend = Boolean(activeTabInfo && bridgeOnline && hasToken);

  detectedListEl.replaceChildren();
  if (!detectedStreams.length) {
    detectedSection.hidden = true;
    return;
  }

  detectedSection.hidden = false;
  detectedCountEl.textContent = String(detectedStreams.length);

  const primary = detectedStreams.filter((s) => s.kind !== "subtitle");
  const subtitles = detectedStreams.filter((s) => s.kind === "subtitle");

  const appendRow = (stream) => {
    const row = document.createElement("div");
    row.className = "stream-row";

    const meta = document.createElement("div");
    meta.className = "stream-meta";

    const top = document.createElement("div");
    top.className = "stream-top";

    const pill = document.createElement("span");
    pill.className = "stream-pill mono";
    pill.textContent = stream.badge || "MEDIA";

    const name = document.createElement("span");
    name.className = "stream-name";
    let fallbackName = stream.title || activeTabInfo?.title || "";
    if (!fallbackName) {
      try {
        fallbackName = new URL(stream.url).pathname.split("/").pop() || stream.url;
      } catch {
        fallbackName = stream.url;
      }
    }
    name.textContent = fallbackName;
    name.title = stream.url;

    top.append(pill, name);

    const sub = document.createElement("span");
    sub.className = "stream-sub mono";
    sub.textContent = streamSubtitle(stream);

    meta.append(top, sub);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "stream-dl-btn";
    btn.textContent = "Download";
    btn.disabled = !canSend;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Sending...";
      try {
        const res = await chrome.runtime.sendMessage({
          type: "phierdl-handoff-stream",
          stream,
          tabTitle: activeTabInfo?.title || "",
          pageUrl: activeTabInfo?.url || "",
          incognito: Boolean(activeTabInfo?.incognito),
        });
        btn.textContent = res && res.ok ? "Sent" : "Failed";
      } catch {
        btn.textContent = "Failed";
      }
      setTimeout(() => {
        btn.textContent = "Download";
        btn.disabled = !(bridgeOnline && tokenEl.value.trim().length > 0);
      }, 1800);
    });

    row.append(meta, btn);
    detectedListEl.append(row);
  };

  primary.forEach(appendRow);
  if (subtitles.length > 0) {
    if (primary.length > 0) {
      const subLabel = document.createElement("p");
      subLabel.className = "detected-sub-label";
      subLabel.textContent = "Subtitles";
      detectedListEl.append(subLabel);
    }
    subtitles.forEach(appendRow);
  }
}

function updateClearExtVisibility() {
  clearExtBtn.hidden = extensionsEl.value.trim().length === 0;
}

function updateCallout() {
  const hasToken = tokenEl.value.trim().length > 0;
  if (!bridgeOnline) {
    calloutText.textContent =
      "PhierDL desktop app is offline. Open PhierDL to enable browser handoff.";
    setupCallout.hidden = false;
  } else if (!hasToken) {
    calloutText.textContent =
      "Pairing token required. Copy it from PhierDL → Settings → Browser integration.";
    setupCallout.hidden = false;
  } else {
    setupCallout.hidden = true;
  }
  sendTabBtn.disabled = !activeTabInfo || !bridgeOnline || !hasToken;
  renderDetectedStreams();
}

async function checkBridge(port) {
  statusBadge.dataset.state = "checking";
  statusText.textContent = "Checking";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: controller.signal,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok) {
        bridgeOnline = true;
        statusBadge.dataset.state = "online";
        statusText.textContent = `Connected · v${data.version || "0.1"}`;
        updateCallout();
        return true;
      }
    }
  } catch {
    // Offline fallback
  } finally {
    clearTimeout(timer);
  }
  bridgeOnline = false;
  statusBadge.dataset.state = "offline";
  statusText.textContent = "Offline";
  updateCallout();
  return false;
}

async function inspectActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (tab && isHttpUrl(tab.url)) {
      activeTabInfo = {
        id: tab.id,
        url: tab.url,
        title: tab.title || "",
        incognito: Boolean(tab.incognito),
      };
      const host = new URL(tab.url).host;
      tabHostEl.textContent = host;
      tabHostEl.title = tab.url;
      if (typeof tab.id === "number" && tab.id >= 0) {
        try {
          const mediaRes = await chrome.runtime.sendMessage({
            type: "phierdl-get-tab-media",
            tabId: tab.id,
          });
          detectedStreams = Array.isArray(mediaRes?.streams)
            ? mediaRes.streams
            : [];
        } catch {
          detectedStreams = [];
        }
      }
    } else {
      activeTabInfo = null;
      detectedStreams = [];
      tabHostEl.textContent = "Open an http(s) page to send to PhierDL";
      tabHostEl.title = "";
    }
  } catch {
    activeTabInfo = null;
    tabHostEl.textContent = "Tab inspection unavailable";
  }
  updateCallout();
}

function readFormConfig() {
  const port = Math.max(
    1024,
    Math.min(65535, Number.parseInt(portEl.value, 10) || DEFAULT_CONFIG.port),
  );
  const minSizeKb = Math.max(0, Number.parseInt(minSizeEl.value, 10) || 0);
  const extensions = extensionsEl.value
    .split(",")
    .map((s) => s.trim().replace(/^\./, "").toLowerCase())
    .filter(Boolean);
  const excludedDomains = excludedEl.value
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return {
    enabled: enabledEl.checked,
    port,
    minSizeKb,
    token: tokenEl.value.trim(),
    extensions,
    excludedDomains,
  };
}

async function load() {
  try {
    const stored = await chrome.storage.local.get(DEFAULT_CONFIG);
    const config = normalizeConfig(stored);
    enabledEl.checked = config.enabled;
    portEl.value = String(config.port);
    minSizeEl.value = String(config.minSizeKb);
    tokenEl.value = config.token;
    extensionsEl.value = config.extensions.join(", ");
    excludedEl.value = config.excludedDomains.join(", ");
    updateClearExtVisibility();

    const [online] = await Promise.all([
      checkBridge(config.port),
      inspectActiveTab(),
    ]);

    // Auto-open Connection & Filters only when setup/troubleshooting is needed.
    settingsDrawer.open = !online || !config.token.trim();
  } catch {
    feedbackEl.textContent = "Failed to load settings";
  }
}

enabledEl.addEventListener("change", async () => {
  try {
    await chrome.storage.local.set({ enabled: enabledEl.checked });
    feedbackEl.textContent = enabledEl.checked
      ? "Interception enabled"
      : "Interception paused";
  } catch {
    feedbackEl.textContent = "Failed to update toggle";
  }
});

toggleTokenBtn.addEventListener("click", () => {
  const reveal = tokenEl.type === "password";
  tokenEl.type = reveal ? "text" : "password";
  toggleTokenBtn.setAttribute(
    "aria-label",
    reveal ? "Hide pairing token" : "Show pairing token",
  );
  toggleTokenBtn.title = reveal ? "Hide pairing token" : "Show pairing token";
});

extensionsEl.addEventListener("input", updateClearExtVisibility);

clearExtBtn.addEventListener("click", async () => {
  extensionsEl.value = "";
  updateClearExtVisibility();
  try {
    await chrome.storage.local.set({ extensions: [] });
    feedbackEl.textContent = "Catching all file types";
  } catch {
    feedbackEl.textContent = "Failed to clear filter";
  }
});

refreshBtn.addEventListener("click", async () => {
  const port = Math.max(
    1024,
    Math.min(65535, Number.parseInt(portEl.value, 10) || DEFAULT_CONFIG.port),
  );
  await checkBridge(port);
});

sendTabBtn.addEventListener("click", async () => {
  if (!activeTabInfo) return;
  sendTabBtn.disabled = true;
  sendTabLabel.textContent = "Sending...";
  try {
    const res = await chrome.runtime.sendMessage({
      type: "phierdl-handoff-tab",
      url: activeTabInfo.url,
      title: activeTabInfo.title,
      incognito: activeTabInfo.incognito,
    });
    if (res && res.ok) {
      sendTabLabel.textContent = "Sent to PhierDL";
      setTimeout(() => {
        sendTabLabel.textContent = "Download current tab";
        updateCallout();
      }, 1800);
      return;
    }
    const reason = res?.reason;
    sendTabLabel.textContent =
      reason === "missing_token"
        ? "Missing pairing token"
        : reason === "offline"
          ? "PhierDL is offline"
          : "Handoff failed";
    setTimeout(() => {
      sendTabLabel.textContent = "Download current tab";
      updateCallout();
    }, 2000);
  } catch {
    sendTabLabel.textContent = "Handoff failed";
    setTimeout(() => {
      sendTabLabel.textContent = "Download current tab";
      updateCallout();
    }, 2000);
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const next = readFormConfig();
    await chrome.storage.local.set(next);
    feedbackEl.textContent = "Saved";
    const online = await checkBridge(next.port);
    if (online && next.token) {
      setTimeout(() => {
        feedbackEl.textContent = "";
      }, 2000);
    }
  } catch {
    feedbackEl.textContent = "Failed to save";
  }
});

void load();
