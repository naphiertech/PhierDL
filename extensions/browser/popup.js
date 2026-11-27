import { DEFAULT_CONFIG, normalizeConfig } from "./filter.js";

const statusBadge = document.getElementById("status-badge");
const form = document.getElementById("config-form");
const enabledEl = document.getElementById("enabled");
const portEl = document.getElementById("port");
const minSizeEl = document.getElementById("min-size-kb");
const tokenEl = document.getElementById("token");
const extensionsEl = document.getElementById("extensions");
const excludedEl = document.getElementById("excluded-domains");
const feedbackEl = document.getElementById("feedback");

async function checkBridge(port) {
  statusBadge.textContent = "Checking";
  statusBadge.dataset.online = "false";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: controller.signal,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok) {
        statusBadge.textContent = `Online · v${data.version || "0.1"}`;
        statusBadge.dataset.online = "true";
        return;
      }
    }
  } catch {
    // Offline fallback
  } finally {
    clearTimeout(timer);
  }
  statusBadge.textContent = "Offline";
  statusBadge.dataset.online = "false";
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
    await checkBridge(config.port);
  } catch {
    feedbackEl.textContent = "Failed to load settings";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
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

    await chrome.storage.local.set({
      enabled: enabledEl.checked,
      port,
      minSizeKb,
      token: tokenEl.value.trim(),
      extensions,
      excludedDomains,
    });

    feedbackEl.textContent = "Saved";
    await checkBridge(port);
  } catch {
    feedbackEl.textContent = "Failed to save";
  }
});

void load();
