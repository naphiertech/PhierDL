// PhierDL Companion content script: intercepts left-clicks on magnet: links
// and hands them directly to PhierDL over the background service worker.
// Falls back cleanly to the browser/OS handler if PhierDL is offline or disabled.
(() => {
  const STORAGE_KEY = "phierdlConfig";
  let interceptionEnabled = true;
  let bypassUntil = 0;

  function syncEnabled(raw) {
    if (raw && typeof raw.enabled === "boolean") {
      interceptionEnabled = raw.enabled;
    } else {
      interceptionEnabled = true;
    }
  }

  try {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      syncEnabled(result && result[STORAGE_KEY]);
    });
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" && changes[STORAGE_KEY]) {
        syncEnabled(changes[STORAGE_KEY].newValue);
      }
    });
  } catch {
    // Ignore restricted extension storage environments.
  }

  function isValidMagnetHref(href) {
    if (typeof href !== "string") return false;
    const lower = href.trim().toLowerCase();
    return lower.startsWith("magnet:?") && lower.includes("xt=urn:");
  }

  document.addEventListener(
    "click",
    (event) => {
      if (
        !interceptionEnabled ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        Date.now() < bypassUntil
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!anchor) return;

      const href = anchor.getAttribute("href") || "";
      if (!isValidMagnetHref(href)) return;

      event.preventDefault();
      event.stopPropagation();

      const magnetUrl = href.trim();
      try {
        chrome.runtime.sendMessage(
          {
            type: "phierdl-handoff-magnet",
            url: magnetUrl,
            referer: window.location.href,
          },
          (response) => {
            if (chrome.runtime.lastError || !response || !response.ok) {
              // PhierDL is offline, unpaired, or domain is excluded — fall back to OS handler.
              bypassUntil = Date.now() + 1500;
              window.location.href = magnetUrl;
            }
          },
        );
      } catch {
        bypassUntil = Date.now() + 1500;
        window.location.href = magnetUrl;
      }
    },
    true,
  );
})();
