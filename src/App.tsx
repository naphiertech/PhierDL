import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { ArrowDownToLine, Clipboard, Pause, Play, Plus, X } from "lucide-react";

import { AddDownloadDialog } from "./components/AddDownloadDialog";
import { DownloadList } from "./components/DownloadList";
import { InspectorDrawer } from "./components/InspectorDrawer";
import {
  ListFilterBar,
  type KindFilter,
  type SortOption,
} from "./components/ListFilterBar";
import { QueueDialog } from "./components/QueueDialog";
import { RemoveDialog } from "./components/RemoveDialog";
import { SettingsView } from "./components/SettingsView";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import {
  Sidebar,
  type ActiveNav,
  type StatusFilter,
} from "./components/Sidebar";
import {
  ToastViewport,
  type ToastItem,
  type ToastTone,
} from "./components/ToastViewport";
import { Toolbar } from "./components/Toolbar";
import { UpdateAvailableDialog } from "./components/UpdateAvailableDialog";
import { computePercent } from "./lib/format";

const UPDATE_POLL_INTERVAL_MS = 30 * 60 * 1000;
const UPDATE_FOCUS_THROTTLE_MS = 10 * 60 * 1000;
import {
  addDownload,
  cancelDownload,
  checkForUpdate,
  checkMediaToolsUpdates,
  createQueue,
  deleteQueue,
  discardStagedBlob,
  getAppVersion,
  getDefaultDownloadDir,
  getGlobalSpeedLimit,
  getMediaToolsStatus,
  getSettings,
  importStagedBlob,
  installMediaTool,
  installUpdate,
  listCategories,
  listDownloads,
  listQueues,
  moveDownloadToQueue,
  openFile,
  parseDuplicateError,
  pauseAll,
  pauseDownload,
  pauseQueue,
  pickFolder,
  pickTorrentFile,
  probeMediaUrl,
  probeTorrent,
  queryDownloads,
  readLocalTorrentFile,
  refreshDownloadLink,
  regenerateLoopbackToken,
  registerTorrentAssociations,
  removeDownload,
  reorderQueue,
  restartDownload,
  resumeAll,
  resumeDownload,
  retryDownload,
  revealInFileManager,
  setDownloadSpeedLimit,
  setGlobalSpeedLimit,
  startQueue,
  stopSeeding,
  subscribeBrowserHandoffs,
  subscribeClipboardUrls,
  subscribeEngineEvents,
  subscribeNotificationClicks,
  subscribeTorrentOpens,
  subscribeUpdateProgress,
  takePendingTorrentOpens,
  takePendingUiEvents,
  testNotificationSound,
  updateCategory,
  updateQueue,
  updateSettings,
  updateTorrentFiles,
  verifyDownloadChecksum,
} from "./lib/ipc";
import { isLikelyMediaUrl } from "./lib/media";
import { applyThemeAndAccent } from "./lib/theme";
import { isTorrentInput, readDroppedTorrentFile } from "./lib/torrent";
import type {
  AddDownloadRequest,
  AppSettings,
  BrowserHandoffEvent,
  CategoryRecord,
  ChecksumAlgorithm,
  CreateQueueRequest,
  DownloadRecord,
  EngineEvent,
  GlobalSpeedLimit,
  ImportStagedBlobRequest,
  MediaToolKind,
  MediaToolsStatus,
  QueueRecord,
  RefreshLinkRequest,
  TorrentOpenEvent,
  UpdateAvailableInfo,
  UpdateCategoryRequest,
  UpdateProgressEvent,
  UpdateQueueRequest,
} from "./types/download";

const DEFAULT_SETTINGS: AppSettings = {
  defaultDownloadDir: "",
  defaultMaxConnections: 1,
  maxRetries: 4,
  autoResumeOnStartup: false,
  autoCategorize: true,
  duplicatePolicy: "auto_rename",
  themeMode: "light",
  accentColor: "monochrome",
  closeToTray: true,
  trayReleaseWebview: true,
  launchOnStartup: false,
  notifyOnComplete: true,
  notifyOnFailure: true,
  notifyOnNeedsRefresh: true,
  notifyOnQueueComplete: true,
  notifyOnBrowserStart: true,
  notificationSoundsEnabled: true,
  autoStartBrowserDownloads: false,
  clipboardMonitorEnabled: false,
  loopbackPort: 47832,
  loopbackAuthToken: "",
  autoCheckUpdates: true,
  torrentDhtEnabled: true,
  torrentSeedOnComplete: false,
  torrentMaxSeedRatioPercent: 100,
  torrentUploadLimitBps: 0,
  torrentListenPort: 0,
};

const DEFAULT_QUEUE: QueueRecord = {
  id: "default",
  name: "Default",
  maxConcurrent: 3,
  scheduleEnabled: false,
  scheduleStartTime: null,
  scheduleStopTime: null,
  scheduleDaysMask: 0,
  isDefault: true,
  createdAt: "1970-01-01T00:00:00Z",
};

function isActiveStatus(status: DownloadRecord["status"]): boolean {
  return (
    status === "probing" ||
    status === "downloading" ||
    status === "seeding" ||
    status === "verifying"
  );
}

const STATUS_PREDICATES: Record<
  StatusFilter,
  (item: DownloadRecord) => boolean
> = {
  all: () => true,
  active: (item) => isActiveStatus(item.status),
  queued: (item) => item.status === "queued",
  completed: (item) => item.status === "completed",
  failed: (item) =>
    item.status === "failed" || item.status === "needs_refresh",
};

const STATUS_TITLES: Record<StatusFilter, string> = {
  all: "All downloads",
  active: "Active downloads",
  queued: "Queued downloads",
  completed: "Completed downloads",
  failed: "Failed downloads",
};

function upsertDownload(
  prev: DownloadRecord[],
  record: DownloadRecord,
): DownloadRecord[] {
  const exists = prev.some((d) => d.id === record.id);
  if (!exists) {
    return [record, ...prev];
  }
  return prev.map((d) => (d.id === record.id ? record : d));
}

function upsertQueue(prev: QueueRecord[], queue: QueueRecord): QueueRecord[] {
  const exists = prev.some((q) => q.id === queue.id);
  if (!exists) {
    return [...prev, queue];
  }
  return prev.map((q) => (q.id === queue.id ? queue : q));
}

function applyDownloadEvent(
  prev: DownloadRecord[],
  event: EngineEvent,
): DownloadRecord[] {
  switch (event.type) {
    case "added":
    case "completed":
    case "updated":
    case "status_changed":
      return upsertDownload(prev, event.download);
    case "removed":
      return prev.filter((d) => d.id !== event.id);
    case "progress":
      return prev.map((d) =>
        d.id === event.id
          ? {
              ...d,
              downloadedBytes: event.downloadedBytes,
              totalBytes: event.totalBytes,
              totalBytesIsEstimate: Boolean(event.totalBytesIsEstimate),
              fragmentIndex: event.fragmentIndex ?? null,
              fragmentCount: event.fragmentCount ?? null,
              speedBps: event.speedBps,
              etaSeconds: event.etaSeconds,
              segments: event.segments,
              torrentInfo:
                event.torrentInfo !== undefined
                  ? event.torrentInfo
                  : (d.torrentInfo ?? null),
            }
          : d,
      );
    default:
      return prev;
  }
}

const VALID_SORT_OPTIONS = new Set<SortOption>([
  "default",
  "name",
  "size",
  "speed",
  "progress",
]);

function extractHttpUrl(raw: string): string | null {
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (isTorrentInput(trimmed)) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch {
      // Ignore non-URL lines.
    }
  }
  return null;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A" ||
    target.isContentEditable
  ) {
    return true;
  }
  const role = target.getAttribute("role");
  return role === "button" || role === "radio" || role === "checkbox";
}

export default function App() {
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [queriedIds, setQueriedIds] = useState<string[] | null>(null);
  const [queues, setQueues] = useState<QueueRecord[]>([DEFAULT_QUEUE]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [mediaTools, setMediaTools] = useState<MediaToolsStatus | null>(null);
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [availableUpdate, setAvailableUpdate] =
    useState<UpdateAvailableInfo | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] =
    useState<UpdateProgressEvent | null>(null);
  const [updateCheckMessage, setUpdateCheckMessage] = useState<string | null>(
    null,
  );
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [confirmUpdateRestart, setConfirmUpdateRestart] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const startupUpdateCheckedRef = useRef(false);
  const promptedUpdateVersionRef = useRef<string | null>(null);
  const lastUpdateCheckAtRef = useRef<number>(0);
  const backgroundCheckInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const [globalLimit, setGlobalLimit] = useState<GlobalSpeedLimit>({
    enabled: false,
    limitBps: 0,
  });

  const [activeNav, setActiveNav] = useState<ActiveNav>({
    kind: "status",
    status: "all",
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("phierdl.sidebarCollapsed") === "true";
    } catch {
      return false;
    }
  });
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [secondaryStatus, setSecondaryStatus] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortOption>(() => {
    try {
      const stored = window.localStorage.getItem("phierdl.sortKey");
      if (stored && VALID_SORT_OPTIONS.has(stored as SortOption)) {
        return stored as SortOption;
      }
    } catch {
      // Ignore storage errors in restricted environments.
    }
    return "default";
  });
  const [clearingCompleted, setClearingCompleted] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dragUrlActive, setDragUrlActive] = useState(false);
  const dragDepthRef = useRef(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusSelectedSeq, setFocusSelectedSeq] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [addInitialUrl, setAddInitialUrl] = useState<string | undefined>(
    undefined,
  );
  const [addInitialTorrent, setAddInitialTorrent] =
    useState<TorrentOpenEvent | null>(null);
  const [handoffQueue, setHandoffQueue] = useState<
    Array<{ payload: BrowserHandoffEvent; seq: number }>
  >([]);
  const handoffSeqRef = useRef(0);
  const [queueDialogState, setQueueDialogState] = useState<{
    open: boolean;
    queue: QueueRecord | null;
  }>({ open: false, queue: null });
  const [removeTargets, setRemoveTargets] = useState<DownloadRecord[] | null>(
    null,
  );
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const lastCheckedIdRef = useRef<string | null>(null);
  const [clipboardUrl, setClipboardUrl] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [highlightSeq, setHighlightSeq] = useState(0);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = "success") => {
      const id = ++toastSeqRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2600);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const seenClipboardUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runAutoUpdateCheck = useCallback(async (force: boolean) => {
    if (!(settingsRef.current.autoCheckUpdates ?? true)) return;
    if (backgroundCheckInFlightRef.current) return;
    const now = Date.now();
    if (
      !force &&
      lastUpdateCheckAtRef.current > 0 &&
      now - lastUpdateCheckAtRef.current < UPDATE_FOCUS_THROTTLE_MS
    ) {
      return;
    }

    backgroundCheckInFlightRef.current = true;
    lastUpdateCheckAtRef.current = now;
    try {
      const found = await checkForUpdate();
      if (!mountedRef.current) return;
      if (found) {
        setAvailableUpdate(found);
        setUpdateBannerDismissed(false);
        if (promptedUpdateVersionRef.current !== found.version) {
          promptedUpdateVersionRef.current = found.version;
          setConfirmUpdateRestart(false);
          setUpdateModalOpen(true);
        }
      }
    } catch {
      // Silent background check: ignore offline/unsigned errors.
    } finally {
      backgroundCheckInFlightRef.current = false;
    }
  }, []);

  // Initial load and engine event subscription.
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    let unlistenClipboard: (() => void) | null = null;
    let unlistenHandoff: (() => void) | null = null;
    let unlistenTorrentOpen: (() => void) | null = null;
    let unlistenNotification: (() => void) | null = null;

    const handleNotificationClick = (payload: {
      downloadId: string | null;
      queueId: string | null;
    }) => {
      if (!active) return;
      if (payload.downloadId) {
        setSearchQuery("");
        setKindFilter("all");
        setSecondaryStatus("all");
        setActiveNav({ kind: "status", status: "all" });
        setSelectedId(payload.downloadId);
        setHighlightedId(payload.downloadId);
        setHighlightSeq((n) => n + 1);
        if (highlightTimerRef.current) {
          clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = setTimeout(() => {
          setHighlightedId(null);
          highlightTimerRef.current = null;
        }, 1500);
        return;
      }
      if (payload.queueId) {
        setSearchQuery("");
        setKindFilter("all");
        setSecondaryStatus("all");
        setActiveNav({ kind: "queue", queueId: payload.queueId });
      }
    };

    void subscribeNotificationClicks(handleNotificationClick)
      .then((fn) => {
        if (active) {
          unlistenNotification = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});

    const enqueueBrowserHandoff = (
      payload: Parameters<
        Parameters<typeof subscribeBrowserHandoffs>[0]
      >[0],
    ) => {
      if (!active) return;
      const nextSeq = ++handoffSeqRef.current;
      setAddInitialUrl(undefined);
      setAddInitialTorrent(null);
      setHandoffQueue((prev) => [...prev, { payload, seq: nextSeq }]);
      setAddOpen(true);
    };

    void subscribeBrowserHandoffs(enqueueBrowserHandoff)
      .then((fn) => {
        if (active) {
          unlistenHandoff = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});

    void takePendingUiEvents()
      .then((pending) => {
        if (!active || !pending) return;
        if (Array.isArray(pending.handoffs)) {
          for (const handoff of pending.handoffs) {
            enqueueBrowserHandoff(handoff);
          }
        }
        if (Array.isArray(pending.notificationClicks)) {
          const lastClick =
            pending.notificationClicks[pending.notificationClicks.length - 1];
          if (lastClick) {
            handleNotificationClick(lastClick);
          }
        }
      })
      .catch(() => {});

    const openIncomingTorrent = (payload: TorrentOpenEvent) => {
      if (!active) return;
      setAddInitialUrl(payload.url ?? undefined);
      setAddInitialTorrent(payload);
      setAddOpen(true);
    };

    void subscribeTorrentOpens(openIncomingTorrent)
      .then((fn) => {
        if (active) {
          unlistenTorrentOpen = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});

    void takePendingTorrentOpens()
      .then((pending) => {
        if (!active || !Array.isArray(pending) || pending.length === 0) return;
        const first = pending[0];
        if (first) {
          openIncomingTorrent(first);
        }
      })
      .catch(() => {});

    void subscribeClipboardUrls((event) => {
      if (!active) return;
      const candidate = event.url.trim();
      if (!candidate || seenClipboardUrlsRef.current.has(candidate)) {
        return;
      }
      seenClipboardUrlsRef.current.add(candidate);
      setClipboardUrl(candidate);
    })
      .then((fn) => {
        if (active) {
          unlistenClipboard = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});

    void subscribeEngineEvents((event) => {
      if (!active) return;
      if (event.type === "global_speed_limit_changed") {
        setGlobalLimit({ enabled: event.enabled, limitBps: event.limitBps });
        return;
      }
      if (event.type === "queue_updated") {
        setQueues((prev) => upsertQueue(prev, event.queue));
        return;
      }
      if (event.type === "queue_deleted") {
        setQueues((prev) => prev.filter((q) => q.id !== event.id));
        setDownloads((prev) =>
          prev.map((d) =>
            d.queueId === event.id ? { ...d, queueId: "default" } : d,
          ),
        );
        setActiveNav((prev) =>
          prev.kind === "queue" && prev.queueId === event.id
            ? { kind: "status", status: "all" }
            : prev,
        );
        return;
      }
      if (event.type === "settings_updated") {
        setSettings(event.settings);
        return;
      }
      if (event.type === "categories_updated") {
        setCategories(event.categories);
        return;
      }
      if (event.type === "removed") {
        setSelectedId((curr) => (curr === event.id ? null : curr));
      }
      setDownloads((prev) => applyDownloadEvent(prev, event));
    })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});

    void listDownloads()
      .then((items) => {
        if (!active) return;
        setDownloads((prev) => {
          if (prev.length === 0) return items;
          const liveById = new Map(prev.map((d) => [d.id, d]));
          const merged = items.map((d) => liveById.get(d.id) ?? d);
          for (const live of prev) {
            if (!items.some((d) => d.id === live.id)) {
              merged.unshift(live);
            }
          }
          return merged;
        });
      })
      .catch(() => {});

    void listQueues()
      .then((items) => {
        if (active && items && items.length > 0) setQueues(items);
      })
      .catch(() => {});

    void listCategories()
      .then((items) => {
        if (active && items) setCategories(items);
      })
      .catch(() => {});

    let unlistenUpdateProgress: (() => void) | undefined;
    void subscribeUpdateProgress((event) => {
      if (active) setUpdateProgress(event);
    })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlistenUpdateProgress = fn;
        }
      })
      .catch(() => {});

    void getAppVersion()
      .then((version) => {
        if (active && version) setAppVersion(version);
      })
      .catch(() => {});

    void getSettings()
      .then((loaded) => {
        if (active && loaded) {
          settingsRef.current = loaded;
          setSettings(loaded);
          if (
            (loaded.autoCheckUpdates ?? true) &&
            !startupUpdateCheckedRef.current
          ) {
            startupUpdateCheckedRef.current = true;
            void runAutoUpdateCheck(true);
          }
        } else {
          void getDefaultDownloadDir()
            .then((dir) => {
              if (active) {
                setSettings((prev) => ({ ...prev, defaultDownloadDir: dir }));
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    void getGlobalSpeedLimit()
      .then((limit) => {
        if (active) setGlobalLimit(limit);
      })
      .catch(() => {});

    void getMediaToolsStatus()
      .then((status) => {
        if (active) setMediaTools(status);
      })
      .catch(() => {});

    return () => {
      active = false;
      unlisten?.();
      unlistenClipboard?.();
      unlistenHandoff?.();
      unlistenTorrentOpen?.();
      unlistenNotification?.();
      unlistenUpdateProgress?.();
    };
  }, [runAutoUpdateCheck]);

  // Periodically check for updates in the background and when returning focus to PhierDL.
  useEffect(() => {
    if (!(settings.autoCheckUpdates ?? true)) return;

    const intervalId = window.setInterval(() => {
      void runAutoUpdateCheck(true);
    }, UPDATE_POLL_INTERVAL_MS);

    const handleFocusOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      void runAutoUpdateCheck(false);
    };

    window.addEventListener("focus", handleFocusOrVisible);
    document.addEventListener("visibilitychange", handleFocusOrVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocusOrVisible);
      document.removeEventListener("visibilitychange", handleFocusOrVisible);
    };
  }, [settings.autoCheckUpdates, runAutoUpdateCheck]);

  // Apply theme & accent live + listen to OS color scheme when themeMode === "system".
  useEffect(() => {
    applyThemeAndAccent(settings.themeMode, settings.accentColor);
    if (
      settings.themeMode !== "system" ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      applyThemeAndAccent("system", settings.accentColor);
    };
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [settings.themeMode, settings.accentColor]);

  // Tracks filter-relevant mutations (status, queue, category, filename) without firing on byte-progress ticks.
  const filterRevision = useMemo(
    () =>
      downloads
        .map(
          (d) =>
            `${d.id}:${d.status}:${d.queueId}:${d.categoryId ?? ""}:${d.filename}`,
        )
        .join("|"),
    [downloads],
  );

  // Query SQLite history whenever non-default filters or search are active.
  useEffect(() => {
    if (activeNav.kind === "settings") return;
    const trimmedSearch = searchQuery.trim();
    const isFiltered =
      trimmedSearch.length > 0 ||
      activeNav.kind === "queue" ||
      activeNav.kind === "category" ||
      (activeNav.kind === "status" && activeNav.status !== "all");

    setQueriedIds(null);
    if (!isFiltered) {
      return;
    }

    let cancelled = false;
    void queryDownloads({
      status: activeNav.kind === "status" ? activeNav.status : null,
      queueId: activeNav.kind === "queue" ? activeNav.queueId : null,
      categoryId: activeNav.kind === "category" ? activeNav.categoryId : null,
      search: trimmedSearch ? trimmedSearch : null,
    })
      .then((res) => {
        if (cancelled || !Array.isArray(res)) return;
        setQueriedIds(res.map((d) => d.id));
        const missingMap = new Map(res.map((d) => [d.id, d.fileMissing]));
        setDownloads((prev) => {
          let changed = false;
          const next = prev.map((d) => {
            const refreshedMissing = missingMap.get(d.id);
            if (
              refreshedMissing !== undefined &&
              refreshedMissing !== d.fileMissing
            ) {
              changed = true;
              return { ...d, fileMissing: refreshedMissing };
            }
            return d;
          });
          return changed ? next : prev;
        });
      })
      .catch(() => {
        if (!cancelled) setQueriedIds(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeNav, searchQuery, filterRevision]);

  const statusCounts = useMemo<Record<StatusFilter, number>>(
    () => ({
      all: downloads.length,
      active: downloads.filter(STATUS_PREDICATES.active).length,
      queued: downloads.filter(STATUS_PREDICATES.queued).length,
      completed: downloads.filter(STATUS_PREDICATES.completed).length,
      failed: downloads.filter(STATUS_PREDICATES.failed).length,
    }),
    [downloads],
  );

  const queueCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const q of queues) map[q.id] = 0;
    for (const d of downloads) {
      map[d.queueId] = (map[d.queueId] ?? 0) + 1;
    }
    return map;
  }, [downloads, queues]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of categories) map[c.id] = 0;
    for (const d of downloads) {
      if (d.categoryId) {
        map[d.categoryId] = (map[d.categoryId] ?? 0) + 1;
      }
    }
    return map;
  }, [downloads, categories]);

  const aggregateSpeedBps = useMemo(() => {
    let total = 0;
    for (const item of downloads) {
      if (item.status === "downloading") {
        total += item.speedBps;
      }
    }
    return total;
  }, [downloads]);

  const handleSortKeyChange = useCallback((next: SortOption) => {
    setSortKey(next);
    try {
      window.localStorage.setItem("phierdl.sortKey", next);
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }, []);

  const handleSelectNav = useCallback((next: ActiveNav) => {
    setActiveNav(next);
    setSecondaryStatus("all");
  }, []);

  const filteredDownloads = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    const applySecondaryStatus =
      (activeNav.kind === "queue" || activeNav.kind === "category") &&
      secondaryStatus !== "all";

    const byLocalFilter = downloads.filter((item) => {
      if (activeNav.kind === "status") {
        if (!STATUS_PREDICATES[activeNav.status](item)) return false;
      } else if (activeNav.kind === "queue") {
        if (item.queueId !== activeNav.queueId) return false;
      } else if (activeNav.kind === "category") {
        if (item.categoryId !== activeNav.categoryId) return false;
      }
      if (applySecondaryStatus && !STATUS_PREDICATES[secondaryStatus](item)) {
        return false;
      }
      if (kindFilter !== "all") {
        const itemKind = item.kind ?? "http";
        if (itemKind !== kindFilter) return false;
      }
      if (trimmed) {
        const hay =
          `${item.filename} ${item.url} ${item.finalUrl ?? ""}`.toLowerCase();
        if (!hay.includes(trimmed)) return false;
      }
      return true;
    });

    const result =
      queriedIds !== null
        ? byLocalFilter.filter((d) => queriedIds.includes(d.id))
        : byLocalFilter;

    if (sortKey === "default") {
      if (activeNav.kind === "queue") {
        return [...result].sort((a, b) => a.queuePosition - b.queuePosition);
      }
      return result;
    }

    return [...result].sort((a, b) => {
      if (sortKey === "name") {
        return a.filename.localeCompare(b.filename, undefined, {
          sensitivity: "base",
        });
      }
      if (sortKey === "size") {
        const sizeA = a.totalBytes ?? a.downloadedBytes;
        const sizeB = b.totalBytes ?? b.downloadedBytes;
        return sizeB - sizeA;
      }
      if (sortKey === "speed") {
        const speedA = a.status === "downloading" ? a.speedBps : -1;
        const speedB = b.status === "downloading" ? b.speedBps : -1;
        return speedB - speedA;
      }
      const pctA =
        a.status === "completed"
          ? 100
          : (computePercent(a.downloadedBytes, a.totalBytes) ?? -1);
      const pctB =
        b.status === "completed"
          ? 100
          : (computePercent(b.downloadedBytes, b.totalBytes) ?? -1);
      return pctB - pctA;
    });
  }, [
    downloads,
    activeNav,
    searchQuery,
    queriedIds,
    kindFilter,
    secondaryStatus,
    sortKey,
  ]);

  const selectedDownload = useMemo(
    () => downloads.find((d) => d.id === selectedId) ?? null,
    [downloads, selectedId],
  );

  // Prune checked IDs whenever visible downloads change so hidden rows cannot be deleted.
  useEffect(() => {
    const visibleSet = new Set(filteredDownloads.map((d) => d.id));
    setCheckedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (visibleSet.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (lastCheckedIdRef.current && !visibleSet.has(lastCheckedIdRef.current)) {
      lastCheckedIdRef.current = null;
    }
  }, [filteredDownloads]);

  const checkedDownloads = useMemo(
    () => filteredDownloads.filter((d) => checkedIds.has(d.id)),
    [filteredDownloads, checkedIds],
  );

  const allVisibleChecked =
    filteredDownloads.length > 0 &&
    checkedDownloads.length === filteredDownloads.length;
  const someVisibleChecked =
    checkedDownloads.length > 0 &&
    checkedDownloads.length < filteredDownloads.length;

  const handleToggleCheck = useCallback(
    (id: string, shiftKey: boolean) => {
      const anchorId = lastCheckedIdRef.current;
      lastCheckedIdRef.current = id;
      setCheckedIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && anchorId) {
          const anchorIdx = filteredDownloads.findIndex(
            (d) => d.id === anchorId,
          );
          const targetIdx = filteredDownloads.findIndex((d) => d.id === id);
          if (anchorIdx >= 0 && targetIdx >= 0) {
            const start = Math.min(anchorIdx, targetIdx);
            const end = Math.max(anchorIdx, targetIdx);
            for (let i = start; i <= end; i += 1) {
              const row = filteredDownloads[i];
              if (row) next.add(row.id);
            }
            return next;
          }
        }
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      });
    },
    [filteredDownloads],
  );

  const handleToggleSelectAll = useCallback(() => {
    if (allVisibleChecked) {
      setCheckedIds(new Set());
      lastCheckedIdRef.current = null;
      return;
    }
    setCheckedIds(new Set(filteredDownloads.map((d) => d.id)));
  }, [allVisibleChecked, filteredDownloads]);

  const handleClearSelection = useCallback(() => {
    setCheckedIds(new Set());
    lastCheckedIdRef.current = null;
  }, []);

  const activeQueue = useMemo(
    () =>
      activeNav.kind === "queue"
        ? (queues.find((q) => q.id === activeNav.queueId) ?? null)
        : null,
    [activeNav, queues],
  );

  const pausedQueueIds = useMemo(
    () => new Set(queues.filter((q) => q.isPaused).map((q) => q.id)),
    [queues],
  );

  const pausedQueueBanners = useMemo(() => {
    const queuedCountByQueue = new Map<string, number>();
    for (const d of downloads) {
      if (d.status === "queued") {
        queuedCountByQueue.set(
          d.queueId,
          (queuedCountByQueue.get(d.queueId) ?? 0) + 1,
        );
      }
    }
    return queues
      .filter((q) => {
        if (!q.isPaused) return false;
        if (activeNav.kind === "queue") {
          return q.id === activeNav.queueId;
        }
        return (queuedCountByQueue.get(q.id) ?? 0) > 0;
      })
      .map((q) => ({
        queue: q,
        waitingCount: queuedCountByQueue.get(q.id) ?? 0,
      }));
  }, [queues, downloads, activeNav]);

  const viewTitle = useMemo(() => {
    if (activeNav.kind === "settings") return "Settings";
    if (activeNav.kind === "queue") {
      return activeQueue ? `${activeQueue.name} queue` : "Queue";
    }
    if (activeNav.kind === "category") {
      const cat = categories.find((c) => c.id === activeNav.categoryId);
      return cat ? cat.name : "Category";
    }
    return STATUS_TITLES[activeNav.status];
  }, [activeNav, activeQueue, categories]);

  const handlePause = useCallback(async (id: string) => {
    try {
      const updated = await pauseDownload(id);
      setDownloads((prev) => upsertDownload(prev, updated));
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleResume = useCallback(async (id: string) => {
    try {
      const updated = await resumeDownload(id);
      setDownloads((prev) => upsertDownload(prev, updated));
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("phierdl.sidebarCollapsed", String(next));
      } catch {
        // Ignore storage errors in restricted environments.
      }
      return next;
    });
  }, []);

  // Global keyboard shortcuts (Ticket 06 + v1.2 Ctrl+B / ?).
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const modalOpen =
        addOpen ||
        queueDialogState.open ||
        removeTargets !== null ||
        shortcutsOpen;

      if (event.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (removeTargets) {
          setRemoveTargets(null);
          return;
        }
        if (queueDialogState.open) {
          setQueueDialogState({ open: false, queue: null });
          return;
        }
        if (addOpen) {
          const activeStaged = handoffQueue[0]?.payload.stagedFilePath;
          if (activeStaged) {
            void discardStagedBlob(activeStaged).catch(() => {});
          }
          setAddInitialUrl(undefined);
          setHandoffQueue((prev) => {
            if (prev.length > 1) {
              return prev.slice(1);
            }
            setAddOpen(false);
            return [];
          });
          return;
        }
        if (checkedDownloads.length > 0) {
          handleClearSelection();
          return;
        }
        if (selectedId) {
          setSelectedId(null);
          return;
        }
        if (activeNav.kind === "settings") {
          setActiveNav({ kind: "status", status: "all" });
        }
        return;
      }

      if (modalOpen) {
        if (
          shortcutsOpen &&
          event.key === "?" &&
          !isInteractiveTarget(event.target)
        ) {
          event.preventDefault();
          setShortcutsOpen(false);
        }
        return;
      }

      if (mod && key === "n") {
        event.preventDefault();
        setAddOpen(true);
        return;
      }

      if (mod && key === "b") {
        event.preventDefault();
        handleToggleSidebar();
        return;
      }

      if (mod && key === "f") {
        event.preventDefault();
        if (activeNav.kind === "settings") {
          setActiveNav({ kind: "status", status: "all" });
          requestAnimationFrame(() => searchInputRef.current?.focus());
        } else {
          searchInputRef.current?.focus();
        }
        return;
      }

      if (event.key === "?" && !isInteractiveTarget(event.target)) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (activeNav.kind === "settings" || isInteractiveTarget(event.target)) {
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (filteredDownloads.length === 0) return;
        event.preventDefault();
        const currIdx = filteredDownloads.findIndex((d) => d.id === selectedId);
        let nextIdx: number;
        if (event.key === "ArrowDown") {
          nextIdx =
            currIdx < 0
              ? 0
              : Math.min(filteredDownloads.length - 1, currIdx + 1);
        } else {
          nextIdx =
            currIdx < 0
              ? filteredDownloads.length - 1
              : Math.max(0, currIdx - 1);
        }
        const nextItem = filteredDownloads[nextIdx];
        if (nextItem) {
          setSelectedId(nextItem.id);
          setFocusSelectedSeq((n) => n + 1);
        }
        return;
      }

      if (event.key === " " && selectedDownload) {
        event.preventDefault();
        if (
          selectedDownload.status === "downloading" ||
          selectedDownload.status === "seeding" ||
          selectedDownload.status === "probing" ||
          selectedDownload.status === "queued"
        ) {
          void handlePause(selectedDownload.id);
        } else if (selectedDownload.status === "paused") {
          void handleResume(selectedDownload.id);
        }
        return;
      }

      if (event.key === "Delete") {
        if (checkedDownloads.length > 0) {
          event.preventDefault();
          setRemoveTargets(checkedDownloads);
          return;
        }
        if (selectedDownload) {
          event.preventDefault();
          setRemoveTargets([selectedDownload]);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeNav,
    addOpen,
    checkedDownloads,
    filteredDownloads,
    handleClearSelection,
    handlePause,
    handleResume,
    handleToggleSidebar,
    queueDialogState.open,
    removeTargets,
    selectedDownload,
    selectedId,
    shortcutsOpen,
  ]);

  // Global Ctrl+V URL quick-paste (opens pre-filled Add Download modal when not typing in a field).
  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      if (
        addOpen ||
        queueDialogState.open ||
        removeTargets !== null ||
        shortcutsOpen ||
        isInteractiveTarget(event.target)
      ) {
        return;
      }
      const raw = event.clipboardData?.getData("text/plain") ?? "";
      const url = extractHttpUrl(raw);
      if (!url) return;
      event.preventDefault();
      setAddInitialUrl(url);
      setAddOpen(true);
    }

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [addOpen, queueDialogState.open, removeTargets, shortcutsOpen]);

  async function handleAddDownload(request: AddDownloadRequest) {
    const created = await addDownload(request);
    setDownloads((prev) => upsertDownload(prev, created));
    setSelectedId(created.id);
  }

  async function handleImportStagedBlob(request: ImportStagedBlobRequest) {
    const created = await importStagedBlob(request);
    setDownloads((prev) => upsertDownload(prev, created));
    setSelectedId(created.id);
  }

  async function handleCancel(id: string, deletePart: boolean) {
    try {
      const updated = await cancelDownload(id, deletePart);
      setDownloads((prev) => upsertDownload(prev, updated));
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleStopSeeding(id: string) {
    try {
      const updated = await stopSeeding(id);
      setDownloads((prev) => upsertDownload(prev, updated));
      pushToast("Seeding stopped", "success");
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleUpdateTorrentFiles(
    id: string,
    selectedIndices: number[],
  ) {
    try {
      const updated = await updateTorrentFiles(id, selectedIndices);
      setDownloads((prev) => upsertDownload(prev, updated));
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRemoveMany(ids: string[], deleteFile: boolean) {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      const targetId = ids[0]!;
      await removeDownload(targetId, deleteFile);
      setDownloads((prev) => prev.filter((d) => d.id !== targetId));
      setSelectedId((curr) => (curr === targetId ? null : curr));
      setCheckedIds((prev) => {
        if (!prev.has(targetId)) return prev;
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      pushToast(
        deleteFile ? "Download and file removed" : "Download removed",
        "success",
      );
      return;
    }

    const results = await Promise.allSettled(
      ids.map((id) => removeDownload(id, deleteFile)),
    );
    const removedIds = new Set<string>();
    let firstError: unknown = null;
    results.forEach((res, idx) => {
      const id = ids[idx];
      if (res.status === "fulfilled" && id) {
        removedIds.add(id);
      } else if (res.status === "rejected" && firstError === null) {
        firstError = res.reason;
      }
    });

    if (removedIds.size > 0) {
      setDownloads((prev) => prev.filter((d) => !removedIds.has(d.id)));
      setSelectedId((curr) => (curr && removedIds.has(curr) ? null : curr));
      setCheckedIds((prev) => {
        const next = new Set(prev);
        for (const id of removedIds) next.delete(id);
        return next;
      });
      if (firstError === null) {
        pushToast(`Removed ${removedIds.size} downloads`, "success");
      }
    }

    if (firstError !== null) {
      throw firstError instanceof Error
        ? firstError
        : new Error(String(firstError));
    }
  }

  async function handleClearCompleted() {
    const completedIds = downloads
      .filter((d) => d.status === "completed")
      .map((d) => d.id);
    if (completedIds.length === 0) return;
    setClearingCompleted(true);
    try {
      const results = await Promise.allSettled(
        completedIds.map((id) => removeDownload(id, false)),
      );
      const removedIds = new Set<string>();
      let firstError: string | null = null;
      results.forEach((res, idx) => {
        const id = completedIds[idx];
        if (res.status === "fulfilled" && id) {
          removedIds.add(id);
        } else if (res.status === "rejected" && !firstError) {
          firstError =
            res.reason instanceof Error
              ? res.reason.message
              : String(res.reason);
        }
      });
      if (removedIds.size > 0) {
        setDownloads((prev) => prev.filter((d) => !removedIds.has(d.id)));
        setSelectedId((curr) => (curr && removedIds.has(curr) ? null : curr));
        pushToast(
          `Cleared ${removedIds.size} completed ${removedIds.size === 1 ? "download" : "downloads"}`,
          "success",
        );
      }
      setActionError(firstError);
    } finally {
      setClearingCompleted(false);
    }
  }

  async function handleRetry(id: string) {
    try {
      const updated = await retryDownload(id);
      setDownloads((prev) => upsertDownload(prev, updated));
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRestart(id: string) {
    try {
      const updated = await restartDownload(id);
      setDownloads((prev) => upsertDownload(prev, updated));
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRefreshLink(id: string, req: RefreshLinkRequest) {
    const updated = await refreshDownloadLink(id, req);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleSetDownloadSpeedLimit(
    id: string,
    limitBps: number | null,
  ) {
    const updated = await setDownloadSpeedLimit(id, limitBps);
    setDownloads((prev) => upsertDownload(prev, updated));
    pushToast(
      limitBps && limitBps > 0
        ? `Speed limit set to ${Math.round(limitBps / 1024)} KB/s`
        : "Speed limit cleared",
      "success",
    );
  }

  async function handleMoveToQueue(id: string, queueId: string) {
    const updated = await moveDownloadToQueue(id, queueId);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleMovePriority(id: string, direction: "up" | "down") {
    if (activeNav.kind !== "queue") return;
    const queueId = activeNav.queueId;
    // Operate on the full queue ordering so active search filters never collide positions.
    const fullQueueIds = downloads
      .filter((d) => d.queueId === queueId)
      .sort((a, b) => a.queuePosition - b.queuePosition)
      .map((d) => d.id);
    const visibleIds = filteredDownloads.map((d) => d.id);
    const visIdx = visibleIds.indexOf(id);
    if (visIdx < 0) return;
    const neighborId = visibleIds[direction === "up" ? visIdx - 1 : visIdx + 1];
    if (!neighborId) return;

    const fullIdx = fullQueueIds.indexOf(id);
    const neighborFullIdx = fullQueueIds.indexOf(neighborId);
    if (fullIdx < 0 || neighborFullIdx < 0) return;

    const nextOrder = [...fullQueueIds];
    nextOrder[fullIdx] = neighborId;
    nextOrder[neighborFullIdx] = id;

    await reorderQueue(queueId, nextOrder);
    setDownloads((prev) =>
      prev.map((d) => {
        const pos = nextOrder.indexOf(d.id);
        return pos >= 0 ? { ...d, queuePosition: pos } : d;
      }),
    );
  }

  async function handleVerifyChecksum(
    id: string,
    algo: ChecksumAlgorithm | null,
    expectedHex: string | null,
  ) {
    const updated = await verifyDownloadChecksum(id, algo, expectedHex);
    setDownloads((prev) => upsertDownload(prev, updated));
    if (updated.checksumStatus === "verified") {
      pushToast("Checksum verified", "success");
    } else if (updated.checksumStatus === "mismatch") {
      pushToast("Checksum mismatch", "error");
    } else if (updated.computedChecksumHex) {
      pushToast("Checksum computed", "info");
    }
  }

  async function handleUpdateGlobalLimit(enabled: boolean, limitBps: number) {
    const updated = await setGlobalSpeedLimit(enabled, limitBps);
    setGlobalLimit(updated);
    pushToast(
      updated.enabled && updated.limitBps > 0
        ? `Global limit: ${Math.round(updated.limitBps / 1024)} KB/s`
        : "Global speed limit unlimited",
      "info",
    );
  }

  async function handleSaveSettings(next: AppSettings) {
    const saved = await updateSettings(next);
    settingsRef.current = saved;
    setSettings(saved);
  }

  async function handleRegenerateToken() {
    const saved = await regenerateLoopbackToken();
    setSettings(saved);
    pushToast("Pairing token regenerated", "success");
  }

  async function handleRefreshMediaTools() {
    const status = await getMediaToolsStatus();
    setMediaTools(status);
  }

  async function handleCheckMediaToolsUpdates() {
    const status = await checkMediaToolsUpdates();
    setMediaTools(status);
  }

  async function handleInstallMediaTool(
    tool: MediaToolKind,
  ): Promise<MediaToolsStatus> {
    const status = await installMediaTool(tool);
    setMediaTools(status);
    const label =
      tool === "yt_dlp" ? "yt-dlp" : tool === "ffmpeg" ? "ffmpeg" : "deno";
    pushToast(`${label} installed`, "success");
    return status;
  }

  async function handleCheckForUpdates() {
    setCheckingUpdate(true);
    setUpdateError(null);
    setUpdateCheckMessage(null);
    lastUpdateCheckAtRef.current = Date.now();
    try {
      const found = await checkForUpdate();
      if (found) {
        setAvailableUpdate(found);
        setUpdateBannerDismissed(false);
        promptedUpdateVersionRef.current = found.version;
        setUpdateCheckMessage(`Update v${found.version} available`);
        pushToast(`PhierDL v${found.version} is available`, "info");
      } else {
        setAvailableUpdate(null);
        setUpdateCheckMessage(`You're up to date (v${appVersion})`);
      }
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleInstallUpdate() {
    setInstallingUpdate(true);
    setUpdateError(null);
    setConfirmUpdateRestart(false);
    setUpdateProgress({ stage: "started", contentLength: null });
    try {
      await installUpdate();
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : String(err));
      setUpdateProgress(null);
      setInstallingUpdate(false);
    }
  }

  async function handleAcceptClipboardUrl() {
    if (!clipboardUrl) return;
    const urlToAdd = clipboardUrl;
    setClipboardUrl(null);
    if (isLikelyMediaUrl(urlToAdd) || isTorrentInput(urlToAdd)) {
      setAddInitialTorrent(null);
      setAddInitialUrl(urlToAdd);
      setAddOpen(true);
      return;
    }
    try {
      await handleAddDownload({
        url: urlToAdd,
        queueId: activeNav.kind === "queue" ? activeNav.queueId : "default",
      });
      setActionError(null);
    } catch (err) {
      if (parseDuplicateError(err)) {
        setAddInitialUrl(urlToAdd);
        setAddOpen(true);
      } else {
        setActionError(err instanceof Error ? err.message : String(err));
      }
    }
  }

  async function handleSaveCategory(id: string, req: UpdateCategoryRequest) {
    const updated = await updateCategory(id, req);
    setCategories((prev) => prev.map((c) => (c.id === id ? updated : c)));
    pushToast(`${updated.name} category saved`, "success");
  }

  async function handleCreateQueue(req: CreateQueueRequest) {
    const created = await createQueue(req);
    setQueues((prev) => upsertQueue(prev, created));
    setActiveNav({ kind: "queue", queueId: created.id });
    pushToast(`Queue "${created.name}" created`, "success");
  }

  async function handleUpdateQueue(id: string, req: UpdateQueueRequest) {
    const updated = await updateQueue(id, req);
    setQueues((prev) => upsertQueue(prev, updated));
    pushToast(`Queue "${updated.name}" updated`, "success");
  }

  async function handleDeleteQueue(id: string) {
    await deleteQueue(id);
    setQueues((prev) => prev.filter((q) => q.id !== id));
    setDownloads((prev) =>
      prev.map((d) => (d.queueId === id ? { ...d, queueId: "default" } : d)),
    );
    if (activeNav.kind === "queue" && activeNav.queueId === id) {
      setActiveNav({ kind: "status", status: "all" });
    }
    pushToast("Queue deleted", "success");
  }

  async function handleOpenFile(path: string) {
    try {
      if (path.trim().toLowerCase().endsWith(".torrent")) {
        const payload = await readLocalTorrentFile(path);
        setAddInitialUrl(undefined);
        setAddInitialTorrent(payload);
        setAddOpen(true);
        setActionError(null);
        return;
      }
      await openFile(path);
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      void listDownloads()
        .then(setDownloads)
        .catch(() => {});
    }
  }

  async function handleRevealFile(path: string) {
    try {
      await revealInFileManager(path);
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      void listDownloads()
        .then(setDownloads)
        .catch(() => {});
    }
  }

  async function handleCopyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      pushToast("URL copied to clipboard", "success");
    } catch {
      // Clipboard API unavailable in headless test env.
    }
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (
      addOpen ||
      queueDialogState.open ||
      removeTargets !== null ||
      shortcutsOpen
    ) {
      return;
    }
    const types = Array.from(event.dataTransfer?.types ?? []);
    if (
      !types.includes("text/uri-list") &&
      !types.includes("text/plain") &&
      !types.includes("Files")
    ) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragUrlActive(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!dragUrlActive) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  }

  function handleDragLeave() {
    if (dragDepthRef.current > 0) {
      dragDepthRef.current -= 1;
    }
    if (dragDepthRef.current === 0) {
      setDragUrlActive(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    dragDepthRef.current = 0;
    setDragUrlActive(false);
    if (
      addOpen ||
      queueDialogState.open ||
      removeTargets !== null ||
      shortcutsOpen
    ) {
      return;
    }
    const droppedFiles = Array.from(event.dataTransfer?.files ?? []);
    const torrentFile = droppedFiles.find((file) =>
      file.name.toLowerCase().endsWith(".torrent"),
    );
    if (torrentFile) {
      event.preventDefault();
      void readDroppedTorrentFile(torrentFile)
        .then((payload) => {
          setAddInitialUrl(undefined);
          setAddInitialTorrent(payload);
          setAddOpen(true);
        })
        .catch((err) => {
          setActionError(err instanceof Error ? err.message : String(err));
        });
      return;
    }
    const uriList = event.dataTransfer?.getData("text/uri-list") ?? "";
    const plain = event.dataTransfer?.getData("text/plain") ?? "";
    const url = extractHttpUrl(uriList) ?? extractHttpUrl(plain);
    if (!url) return;
    event.preventDefault();
    setAddInitialTorrent(null);
    setAddInitialUrl(url);
    setAddOpen(true);
  }

  const navViewKey = useMemo(() => {
    if (activeNav.kind === "status") return `status:${activeNav.status}`;
    if (activeNav.kind === "queue") return `queue:${activeNav.queueId}`;
    if (activeNav.kind === "category") return `category:${activeNav.categoryId}`;
    return "settings";
  }, [activeNav]);

  const showFilterBar =
    activeNav.kind !== "settings" &&
    (downloads.length > 0 ||
      kindFilter !== "all" ||
      secondaryStatus !== "all");

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-full w-full overflow-hidden bg-[var(--color-canvas)] text-[var(--color-ink)]"
    >
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        statusCounts={statusCounts}
        queues={queues}
        queueCounts={queueCounts}
        categories={categories}
        categoryCounts={categoryCounts}
        aggregateSpeedBps={aggregateSpeedBps}
        activeCount={statusCounts.active}
        onOpenCreateQueue={() =>
          setQueueDialogState({ open: true, queue: null })
        }
        onOpenEditQueue={(queue) => setQueueDialogState({ open: true, queue })}
        onStartQueue={startQueue}
        onPauseQueue={pauseQueue}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {activeNav.kind === "settings" ? (
          <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6">
            <h1 className="text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
              Settings
            </h1>
          </header>
        ) : (
          <Toolbar
            title={viewTitle}
            activeQueue={activeQueue}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchInputRef={searchInputRef}
            globalLimit={globalLimit}
            onUpdateGlobalLimit={handleUpdateGlobalLimit}
            onPauseAll={pauseAll}
            onResumeAll={resumeAll}
            onStartQueue={startQueue}
            onPauseQueue={pauseQueue}
            onOpenAddDialog={() => {
              setAddInitialUrl(undefined);
              setAddInitialTorrent(null);
              setAddOpen(true);
            }}
          />
        )}
        {showFilterBar ? (
          <ListFilterBar
            kindFilter={kindFilter}
            onKindFilterChange={setKindFilter}
            showStatusFilter={
              activeNav.kind === "queue" || activeNav.kind === "category"
            }
            secondaryStatus={secondaryStatus}
            onSecondaryStatusChange={setSecondaryStatus}
            sortKey={sortKey}
            onSortKeyChange={handleSortKeyChange}
            isQueueView={activeNav.kind === "queue"}
            completedCount={statusCounts.completed}
            clearingCompleted={clearingCompleted}
            onClearCompleted={handleClearCompleted}
            visibleCount={filteredDownloads.length}
            checkedCount={checkedDownloads.length}
            allVisibleChecked={allVisibleChecked}
            someVisibleChecked={someVisibleChecked}
            onToggleSelectAll={handleToggleSelectAll}
            onClearSelection={handleClearSelection}
            onRequestBulkRemove={() => {
              if (checkedDownloads.length > 0) {
                setRemoveTargets(checkedDownloads);
              }
            }}
          />
        ) : null}
        {availableUpdate && !updateBannerDismissed ? (
          <div
            role="status"
            aria-label="Application update available"
            className="phier-banner-enter flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-2"
          >
            <div className="flex min-w-0 items-center gap-2 text-[12px]">
              <ArrowDownToLine
                size={16}
                strokeWidth={1.5}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-ink)]"
              />
              <span className="shrink-0 font-medium text-[var(--color-ink)]">
                PhierDL v{availableUpdate.version} available
              </span>
              {installingUpdate && updateProgress ? (
                <span className="font-mono-tabular text-[var(--color-body)]">
                  {updateProgress.stage === "installing"
                    ? "Installing update..."
                    : updateProgress.stage === "progress" &&
                        updateProgress.contentLength &&
                        updateProgress.contentLength > 0
                      ? `Downloading ${Math.min(
                          100,
                          Math.round(
                            (updateProgress.downloadedBytes /
                              updateProgress.contentLength) *
                              100,
                          ),
                        )}%`
                      : "Downloading update..."}
                </span>
              ) : updateError ? (
                <span className="truncate text-[var(--color-error)]">
                  {updateError}
                </span>
              ) : (
                <span className="truncate text-[var(--color-body)]">
                  Current version v{availableUpdate.currentVersion}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {confirmUpdateRestart ? (
                <>
                  <span className="text-[12px] text-[var(--color-body)]">
                    {statusCounts.active} active{" "}
                    {statusCounts.active === 1 ? "download" : "downloads"}.
                    Restart now?
                  </span>
                  <button
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => void handleInstallUpdate()}
                    className="phier-press inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2.5 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                  >
                    <span>Confirm restart</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmUpdateRestart(false)}
                    className="phier-press inline-flex h-7 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[12px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => {
                      if (statusCounts.active > 0) {
                        setConfirmUpdateRestart(true);
                      } else {
                        void handleInstallUpdate();
                      }
                    }}
                    className="phier-press inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2.5 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                  >
                    <ArrowDownToLine size={14} strokeWidth={1.5} />
                    <span>
                      {installingUpdate ? "Updating..." : "Update & Restart"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={installingUpdate}
                    aria-label="Dismiss update notification"
                    onClick={() => setUpdateBannerDismissed(true)}
                    className="phier-press flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)] disabled:opacity-50"
                  >
                    <X size={16} strokeWidth={1.5} />
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}
        {clipboardUrl ? (
          <div
            role="status"
            aria-label="Clipboard URL detected"
            className="phier-banner-enter flex items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-2"
          >
            <div className="flex min-w-0 items-center gap-2 text-[12px]">
              <Clipboard
                size={16}
                strokeWidth={1.5}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-mute)]"
              />
              <span className="shrink-0 font-medium text-[var(--color-ink)]">
                Clipboard URL
              </span>
              <span className="font-mono-tabular truncate text-[var(--color-body)]">
                {clipboardUrl}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleAcceptClipboardUrl()}
                className="phier-press inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
              >
                <Plus size={16} strokeWidth={1.5} />
                <span>Add download</span>
              </button>
              <button
                type="button"
                aria-label="Dismiss clipboard URL"
                onClick={() => setClipboardUrl(null)}
                className="phier-press flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        ) : null}
        <div
          key={navViewKey}
          className="phier-view-enter flex min-h-0 flex-1 flex-col"
        >
          {activeNav.kind === "settings" ? (
            <SettingsView
              settings={settings}
              categories={categories}
              mediaTools={mediaTools}
              appVersion={appVersion}
              availableUpdate={availableUpdate}
              checkingUpdate={checkingUpdate}
              installingUpdate={installingUpdate}
              updateProgress={updateProgress}
              updateCheckMessage={updateCheckMessage}
              updateError={updateError}
              activeDownloadCount={statusCounts.active}
              onSaveSettings={handleSaveSettings}
              onRegenerateToken={handleRegenerateToken}
              onTestSound={testNotificationSound}
              onRefreshMediaTools={handleRefreshMediaTools}
              onCheckMediaToolsUpdates={handleCheckMediaToolsUpdates}
              onInstallMediaTool={handleInstallMediaTool}
              onCheckForUpdates={handleCheckForUpdates}
              onInstallUpdate={handleInstallUpdate}
              onSaveCategory={handleSaveCategory}
              onPickFolder={pickFolder}
              onRegisterTorrentAssociations={registerTorrentAssociations}
              onNotify={pushToast}
            />
          ) : (
            <>
              {pausedQueueBanners.map(({ queue, waitingCount }) => (
                <div
                  key={queue.id}
                  role="status"
                  aria-label={`${queue.name} queue paused`}
                  className="phier-banner-enter flex items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2 text-[12px]">
                    <Pause
                      size={15}
                      strokeWidth={1.5}
                      aria-hidden="true"
                      className="shrink-0 text-[var(--color-mute)]"
                    />
                    <span className="truncate text-[var(--color-ink)]">
                      <span className="font-medium">{queue.name}</span> queue is
                      paused
                      {waitingCount > 0
                        ? ` — ${waitingCount} ${waitingCount === 1 ? "download" : "downloads"} waiting`
                        : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void startQueue(queue.id)}
                    className="phier-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2.5 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
                  >
                    <Play size={14} strokeWidth={1.5} />
                    <span>Resume queue</span>
                  </button>
                </div>
              ))}
              {actionError ? (
                <div
                  role="alert"
                  className="phier-banner-enter flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-2 text-[12px] text-[var(--color-error)]"
                >
                  <span className="min-w-0 break-words">{actionError}</span>
                  <button
                    type="button"
                    onClick={() => setActionError(null)}
                    className="shrink-0 text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
              <DownloadList
                downloads={filteredDownloads}
                selectedId={selectedId}
                checkedIds={checkedIds}
                highlightedId={highlightedId}
                highlightSeq={highlightSeq}
                focusSelectedSeq={focusSelectedSeq}
                pausedQueueIds={pausedQueueIds}
                canReorderQueue={
                  activeNav.kind === "queue" && sortKey === "default"
                }
                onSelect={(id) =>
                  setSelectedId((prev) => (prev === id ? null : id))
                }
                onToggleCheck={handleToggleCheck}
                onPause={handlePause}
                onResume={handleResume}
                onStopSeeding={handleStopSeeding}
                onRetry={handleRetry}
                onCancel={handleCancel}
                onRequestRemove={(item) => setRemoveTargets([item])}
                onOpenFile={handleOpenFile}
                onRevealFile={handleRevealFile}
                onCopyUrl={handleCopyUrl}
                onMovePriority={handleMovePriority}
                onOpenAddDialog={() => {
                  setAddInitialUrl(undefined);
                  setAddInitialTorrent(null);
                  setAddOpen(true);
                }}
              />
            </>
          )}
        </div>
      </main>

      {selectedDownload && activeNav.kind !== "settings" ? (
        <InspectorDrawer
          download={selectedDownload}
          queues={queues}
          onClose={() => setSelectedId(null)}
          onPause={handlePause}
          onResume={handleResume}
          onStopSeeding={handleStopSeeding}
          onUpdateTorrentFiles={handleUpdateTorrentFiles}
          onCancel={handleCancel}
          onRetry={handleRetry}
          onRestart={handleRestart}
          onRefreshLink={handleRefreshLink}
          onSetSpeedLimit={handleSetDownloadSpeedLimit}
          onMoveToQueue={handleMoveToQueue}
          onVerifyChecksum={handleVerifyChecksum}
          onOpenFile={handleOpenFile}
          onRevealFile={handleRevealFile}
          onCopyUrl={handleCopyUrl}
          onRequestRemove={(item) => setRemoveTargets([item])}
        />
      ) : null}

      {addOpen || handoffQueue.length > 0 ? (
        <AddDownloadDialog
          key={
            handoffQueue[0]
              ? `handoff-${handoffQueue[0].seq}`
              : addInitialTorrent
                ? `torrent-${addInitialTorrent.url ?? addInitialTorrent.filename ?? "file"}`
                : `new-${addInitialUrl ?? ""}`
          }
          defaultDir={settings.defaultDownloadDir}
          defaultMaxConnections={settings.defaultMaxConnections}
          autoCategorize={settings.autoCategorize}
          categories={categories}
          queues={queues}
          initialQueueId={
            activeNav.kind === "queue" ? activeNav.queueId : "default"
          }
          {...(addInitialUrl ? { initialUrl: addInitialUrl } : {})}
          {...(addInitialTorrent ? { initialTorrent: addInitialTorrent } : {})}
          {...(handoffQueue[0] ? { handoff: handoffQueue[0].payload } : {})}
          onClose={() => {
            setAddInitialUrl(undefined);
            setAddInitialTorrent(null);
            setHandoffQueue((prev) => {
              if (prev.length > 1) {
                return prev.slice(1);
              }
              setAddOpen(false);
              return [];
            });
          }}
          onPickFolder={pickFolder}
          onPickTorrentFile={pickTorrentFile}
          onProbeMedia={probeMediaUrl}
          onProbeTorrent={probeTorrent}
          onInstallMediaTool={handleInstallMediaTool}
          onSubmit={handleAddDownload}
          onImportStagedBlob={handleImportStagedBlob}
          onDiscardStagedBlob={discardStagedBlob}
        />
      ) : null}

      {queueDialogState.open ? (
        <QueueDialog
          queue={queueDialogState.queue}
          onClose={() => setQueueDialogState({ open: false, queue: null })}
          onCreate={handleCreateQueue}
          onUpdate={handleUpdateQueue}
          onDelete={handleDeleteQueue}
        />
      ) : null}

      {removeTargets && removeTargets.length > 0 ? (
        <RemoveDialog
          downloads={removeTargets}
          onClose={() => setRemoveTargets(null)}
          onConfirm={handleRemoveMany}
        />
      ) : null}

      {shortcutsOpen ? (
        <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />
      ) : null}

      {updateModalOpen && availableUpdate ? (
        <UpdateAvailableDialog
          update={availableUpdate}
          installing={installingUpdate}
          progress={updateProgress}
          error={updateError}
          activeDownloadCount={statusCounts.active}
          confirmRestart={confirmUpdateRestart}
          onRequestRestart={() => {
            if (statusCounts.active > 0) {
              setConfirmUpdateRestart(true);
            } else {
              void handleInstallUpdate();
            }
          }}
          onConfirmRestart={() => void handleInstallUpdate()}
          onCancelConfirmRestart={() => setConfirmUpdateRestart(false)}
          onLater={() => {
            setConfirmUpdateRestart(false);
            setUpdateModalOpen(false);
          }}
        />
      ) : null}

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />

      {dragUrlActive ? (
        <div
          aria-hidden="true"
          className="phier-backdrop-enter pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/25 p-6 backdrop-blur-[1px]"
        >
          <div className="flex flex-col items-center gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--color-accent)] bg-[var(--color-surface)] px-8 py-6 shadow-[var(--shadow-floating)]">
            <ArrowDownToLine
              size={24}
              strokeWidth={1.5}
              className="text-[var(--color-ink)]"
            />
            <p className="text-[14px] font-semibold text-[var(--color-ink)]">
              Drop URL, magnet, or .torrent file
            </p>
            <p className="text-[12px] text-[var(--color-mute)]">
              Release to open pre-filled download dialog
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
