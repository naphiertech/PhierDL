import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type {
  AppSettings,
  BrowserHandoffEvent,
  CategoryRecord,
  ClipboardUrlEvent,
  DownloadRecord,
  EngineEvent,
  MediaToolsStatus,
  NotificationClickEvent,
  QueueRecord,
  TorrentOpenEvent,
  UpdateProgressEvent,
} from "./types/download";

const mocks = vi.hoisted(() => ({
  getAppVersion: vi.fn(),
  checkForUpdate: vi.fn(),
  installUpdate: vi.fn(),
  subscribeUpdateProgress: vi.fn(),
  listDownloads: vi.fn(),
  queryDownloads: vi.fn(),
  addDownload: vi.fn(),
  importStagedBlob: vi.fn(),
  discardStagedBlob: vi.fn(),
  pauseDownload: vi.fn(),
  resumeDownload: vi.fn(),
  cancelDownload: vi.fn(),
  removeDownload: vi.fn(),
  retryDownload: vi.fn(),
  restartDownload: vi.fn(),
  refreshDownloadLink: vi.fn(),
  pauseAll: vi.fn(),
  resumeAll: vi.fn(),
  getGlobalSpeedLimit: vi.fn(),
  setGlobalSpeedLimit: vi.fn(),
  setDownloadSpeedLimit: vi.fn(),
  verifyDownloadChecksum: vi.fn(),
  getDefaultDownloadDir: vi.fn(),
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  regenerateLoopbackToken: vi.fn(),
  testNotificationSound: vi.fn(),
  getMediaToolsStatus: vi.fn(),
  checkMediaToolsUpdates: vi.fn(),
  installMediaTool: vi.fn(),
  probeMediaUrl: vi.fn(),
  probeTorrent: vi.fn(),
  updateTorrentFiles: vi.fn(),
  stopSeeding: vi.fn(),
  pickTorrentFile: vi.fn(),
  readLocalTorrentFile: vi.fn(),
  takePendingTorrentOpens: vi.fn(),
  takePendingUiEvents: vi.fn(),
  registerTorrentAssociations: vi.fn(),
  listQueues: vi.fn(),
  createQueue: vi.fn(),
  updateQueue: vi.fn(),
  deleteQueue: vi.fn(),
  moveDownloadToQueue: vi.fn(),
  reorderQueue: vi.fn(),
  startQueue: vi.fn(),
  pauseQueue: vi.fn(),
  listCategories: vi.fn(),
  updateCategory: vi.fn(),
  pickFolder: vi.fn(),
  openFile: vi.fn(),
  revealInFileManager: vi.fn(),
  subscribeEngineEvents: vi.fn(),
  subscribeClipboardUrls: vi.fn(),
  subscribeBrowserHandoffs: vi.fn(),
  subscribeTorrentOpens: vi.fn(),
  subscribeNotificationClicks: vi.fn(),
  emit: null as ((event: EngineEvent) => void) | null,
  emitClipboard: null as ((event: ClipboardUrlEvent) => void) | null,
  emitHandoff: null as ((event: BrowserHandoffEvent) => void) | null,
  emitTorrentOpen: null as ((event: TorrentOpenEvent) => void) | null,
  emitNotificationClick: null as
    | ((event: NotificationClickEvent) => void)
    | null,
  emitUpdateProgress: null as ((event: UpdateProgressEvent) => void) | null,
}));

vi.mock("./lib/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/ipc")>();
  return {
    ...actual,
    getAppVersion: mocks.getAppVersion,
    checkForUpdate: mocks.checkForUpdate,
    installUpdate: mocks.installUpdate,
    subscribeUpdateProgress: mocks.subscribeUpdateProgress,
    listDownloads: mocks.listDownloads,
    queryDownloads: mocks.queryDownloads,
    addDownload: mocks.addDownload,
    importStagedBlob: mocks.importStagedBlob,
    discardStagedBlob: mocks.discardStagedBlob,
    pauseDownload: mocks.pauseDownload,
    resumeDownload: mocks.resumeDownload,
    cancelDownload: mocks.cancelDownload,
    removeDownload: mocks.removeDownload,
    retryDownload: mocks.retryDownload,
    restartDownload: mocks.restartDownload,
    refreshDownloadLink: mocks.refreshDownloadLink,
    pauseAll: mocks.pauseAll,
    resumeAll: mocks.resumeAll,
    getGlobalSpeedLimit: mocks.getGlobalSpeedLimit,
    setGlobalSpeedLimit: mocks.setGlobalSpeedLimit,
    setDownloadSpeedLimit: mocks.setDownloadSpeedLimit,
    verifyDownloadChecksum: mocks.verifyDownloadChecksum,
    getDefaultDownloadDir: mocks.getDefaultDownloadDir,
    getSettings: mocks.getSettings,
    updateSettings: mocks.updateSettings,
    regenerateLoopbackToken: mocks.regenerateLoopbackToken,
    testNotificationSound: mocks.testNotificationSound,
    getMediaToolsStatus: mocks.getMediaToolsStatus,
    checkMediaToolsUpdates: mocks.checkMediaToolsUpdates,
    installMediaTool: mocks.installMediaTool,
    probeMediaUrl: mocks.probeMediaUrl,
    probeTorrent: mocks.probeTorrent,
    updateTorrentFiles: mocks.updateTorrentFiles,
    stopSeeding: mocks.stopSeeding,
    pickTorrentFile: mocks.pickTorrentFile,
    readLocalTorrentFile: mocks.readLocalTorrentFile,
    takePendingTorrentOpens: mocks.takePendingTorrentOpens,
    takePendingUiEvents: mocks.takePendingUiEvents,
    registerTorrentAssociations: mocks.registerTorrentAssociations,
    listQueues: mocks.listQueues,
    createQueue: mocks.createQueue,
    updateQueue: mocks.updateQueue,
    deleteQueue: mocks.deleteQueue,
    moveDownloadToQueue: mocks.moveDownloadToQueue,
    reorderQueue: mocks.reorderQueue,
    startQueue: mocks.startQueue,
    pauseQueue: mocks.pauseQueue,
    listCategories: mocks.listCategories,
    updateCategory: mocks.updateCategory,
    pickFolder: mocks.pickFolder,
    openFile: mocks.openFile,
    revealInFileManager: mocks.revealInFileManager,
    subscribeEngineEvents: mocks.subscribeEngineEvents,
    subscribeClipboardUrls: mocks.subscribeClipboardUrls,
    subscribeBrowserHandoffs: mocks.subscribeBrowserHandoffs,
    subscribeTorrentOpens: mocks.subscribeTorrentOpens,
    subscribeNotificationClicks: mocks.subscribeNotificationClicks,
  };
});

const DEFAULT_SETTINGS: AppSettings = {
  defaultDownloadDir: "C:/Downloads",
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
  loopbackAuthToken: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  torrentDhtEnabled: true,
  torrentSeedOnComplete: false,
  torrentMaxSeedRatioPercent: 100,
  torrentUploadLimitBps: 0,
  torrentListenPort: 0,
};

const DEFAULT_QUEUES: QueueRecord[] = [
  {
    id: "default",
    name: "Default",
    maxConcurrent: 3,
    scheduleEnabled: false,
    scheduleStartTime: null,
    scheduleStopTime: null,
    scheduleDaysMask: 0,
    isDefault: true,
    createdAt: "1970-01-01T00:00:00Z",
  },
];

const DEFAULT_CATEGORIES: CategoryRecord[] = [
  {
    id: "documents",
    name: "Documents",
    extensions: ["pdf", "txt"],
    destinationDir: null,
    isBuiltin: true,
    sortOrder: 1,
  },
  {
    id: "archives",
    name: "Archives",
    extensions: ["zip", "gz"],
    destinationDir: null,
    isBuiltin: true,
    sortOrder: 2,
  },
  {
    id: "video",
    name: "Video",
    extensions: ["mp4", "mkv"],
    destinationDir: null,
    isBuiltin: true,
    sortOrder: 3,
  },
];

function makeRecord(overrides: Partial<DownloadRecord> = {}): DownloadRecord {
  return {
    id: "dl-1",
    url: "https://example.com/release.tar.gz",
    finalUrl: null,
    filename: "release.tar.gz",
    destinationDir: "C:/Downloads/Archives",
    tempPath: null,
    finalPath: null,
    totalBytes: 4 * 1024 * 1024,
    downloadedBytes: 0,
    speedBps: 0,
    etaSeconds: null,
    status: "queued",
    errorMessage: null,
    etag: null,
    lastModified: null,
    acceptsRanges: true,
    queueId: "default",
    queuePosition: 0,
    categoryId: "archives",
    maxConnections: 8,
    speedLimitBps: null,
    headers: {},
    expectedChecksumAlgo: null,
    expectedChecksumHex: null,
    computedChecksumAlgo: null,
    computedChecksumHex: null,
    checksumStatus: "unverified",
    retryCount: 0,
    segments: [],
    fileMissing: false,
    createdAt: "2026-11-26T00:00:00Z",
    updatedAt: "2026-11-26T00:00:00Z",
    completedAt: null,
    ...overrides,
  };
}

describe("PhierDL App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof window.localStorage?.clear === "function") {
      window.localStorage.clear();
    }
    document.documentElement.dataset.theme = "light";
    document.documentElement.style.removeProperty("--color-accent");
    mocks.emit = null;
    mocks.emitClipboard = null;
    mocks.emitHandoff = null;
    mocks.emitTorrentOpen = null;
    mocks.emitNotificationClick = null;
    mocks.emitUpdateProgress = null;
    mocks.getAppVersion.mockResolvedValue("1.0.0");
    mocks.checkForUpdate.mockResolvedValue(null);
    mocks.installUpdate.mockResolvedValue(undefined);
    mocks.subscribeUpdateProgress.mockImplementation(
      async (cb: (event: UpdateProgressEvent) => void) => {
        mocks.emitUpdateProgress = cb;
        return () => {
          mocks.emitUpdateProgress = null;
        };
      },
    );
    mocks.listDownloads.mockResolvedValue([]);
    mocks.queryDownloads.mockResolvedValue(undefined);
    mocks.getDefaultDownloadDir.mockResolvedValue("C:/Downloads");
    mocks.getSettings.mockResolvedValue({ ...DEFAULT_SETTINGS });
    mocks.updateSettings.mockImplementation(async (s: AppSettings) => s);
    mocks.regenerateLoopbackToken.mockResolvedValue({
      ...DEFAULT_SETTINGS,
      loopbackAuthToken:
        "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
    });
    mocks.testNotificationSound.mockResolvedValue(undefined);
    mocks.takePendingUiEvents.mockResolvedValue({
      handoffs: [],
      notificationClicks: [],
    });
    let currentMediaTools: MediaToolsStatus = {
      managedBinDir: "C:/Users/Test/AppData/Local/PhierDL/bin",
      ytDlp: {
        tool: "yt_dlp",
        installed: false,
        source: "missing",
        path: null,
        version: null,
      },
      ffmpeg: {
        tool: "ffmpeg",
        installed: true,
        source: "system",
        path: "C:/WinGet/ffmpeg.exe",
        version: "9.0.2",
      },
      deno: {
        tool: "deno",
        installed: false,
        source: "missing",
        path: null,
        version: null,
      },
    };
    mocks.getMediaToolsStatus.mockImplementation(async () => currentMediaTools);
    mocks.checkMediaToolsUpdates.mockImplementation(async () => currentMediaTools);
    mocks.installMediaTool.mockImplementation(async () => {
      currentMediaTools = {
        managedBinDir: "C:/Users/Test/AppData/Local/PhierDL/bin",
        ytDlp: {
          tool: "yt_dlp",
          installed: true,
          source: "managed",
          path: "C:/Users/Test/AppData/Local/PhierDL/bin/yt-dlp.exe",
          version: "2026.11.27",
        },
        ffmpeg: {
          tool: "ffmpeg",
          installed: true,
          source: "system",
          path: "C:/WinGet/ffmpeg.exe",
          version: "9.0.2",
        },
        deno: {
          tool: "deno",
          installed: true,
          source: "managed",
          path: "C:/Users/Test/AppData/Local/PhierDL/bin/deno.exe",
          version: "2.3.1",
        },
      };
      return currentMediaTools;
    });
    mocks.probeMediaUrl.mockResolvedValue({
      url: "https://www.youtube.com/watch?v=demo123&list=PLxyz",
      title: "Building PhierDL in Rust",
      uploader: "NaphierTech",
      durationSeconds: 185,
      thumbnail: null,
      isPlaylist: true,
      playlistCount: 4,
      formats: [
        {
          preset: "best_mp4",
          label: "Best Video (MP4)",
          resolution: "Best",
          ext: "mp4",
          audioOnly: false,
          filesizeApprox: 24 * 1024 * 1024,
        },
        {
          preset: "video_720p",
          label: "720p (MP4)",
          resolution: "720p",
          ext: "mp4",
          audioOnly: false,
          filesizeApprox: 12 * 1024 * 1024,
        },
        {
          preset: "audio_mp3",
          label: "Audio Only (MP3)",
          resolution: null,
          ext: "mp3",
          audioOnly: true,
          filesizeApprox: 3 * 1024 * 1024,
        },
      ],
    });
    mocks.listQueues.mockResolvedValue([...DEFAULT_QUEUES]);
    mocks.listCategories.mockResolvedValue([...DEFAULT_CATEGORIES]);
    mocks.takePendingTorrentOpens.mockResolvedValue([]);
    mocks.registerTorrentAssociations.mockResolvedValue(undefined);
    mocks.pickTorrentFile.mockResolvedValue(null);
    mocks.probeTorrent.mockResolvedValue({
      infoHash: "0123456789abcdef0123456789abcdef01234567",
      name: "ubuntu-24.04.iso",
      totalBytes: 2048,
      isPrivate: false,
      trackers: ["udp://tracker.opentrackr.org:1337"],
      files: [
        {
          index: 0,
          path: "ubuntu-24.04.iso",
          length: 1536,
          downloadedBytes: 0,
          selected: true,
        },
        {
          index: 1,
          path: "SHA256SUMS",
          length: 512,
          downloadedBytes: 0,
          selected: true,
        },
      ],
      torrentBytesB64: "ZDE6YQ==",
    });
    mocks.subscribeTorrentOpens.mockImplementation(
      async (handler: (event: TorrentOpenEvent) => void) => {
        mocks.emitTorrentOpen = handler;
        return () => {
          mocks.emitTorrentOpen = null;
        };
      },
    );
    mocks.getGlobalSpeedLimit.mockResolvedValue({
      enabled: false,
      limitBps: 0,
    });
    mocks.setGlobalSpeedLimit.mockImplementation(
      async (enabled: boolean, limitBps: number) => ({ enabled, limitBps }),
    );
    mocks.startQueue.mockResolvedValue(undefined);
    mocks.pauseQueue.mockResolvedValue(undefined);
    mocks.removeDownload.mockResolvedValue(undefined);
    mocks.openFile.mockResolvedValue(undefined);
    mocks.revealInFileManager.mockResolvedValue(undefined);
    mocks.subscribeEngineEvents.mockImplementation(
      async (handler: (event: EngineEvent) => void) => {
        mocks.emit = handler;
        return () => {
          mocks.emit = null;
        };
      },
    );
    mocks.subscribeClipboardUrls.mockImplementation(
      async (handler: (event: ClipboardUrlEvent) => void) => {
        mocks.emitClipboard = handler;
        return () => {
          mocks.emitClipboard = null;
        };
      },
    );
    mocks.subscribeBrowserHandoffs.mockImplementation(
      async (handler: (event: BrowserHandoffEvent) => void) => {
        mocks.emitHandoff = handler;
        return () => {
          mocks.emitHandoff = null;
        };
      },
    );
    mocks.subscribeNotificationClicks.mockImplementation(
      async (handler: (event: NotificationClickEvent) => void) => {
        mocks.emitNotificationClick = handler;
        return () => {
          mocks.emitNotificationClick = null;
        };
      },
    );
  });

  it("adds a download, renders live multi-segment Inspector progress, and completes", async () => {
    const user = userEvent.setup();
    const initial = makeRecord();
    mocks.addDownload.mockResolvedValue(initial);

    render(<App />);

    await waitFor(() => {
      expect(mocks.listDownloads).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("button", { name: /new download/i }));
    await user.type(
      screen.getByLabelText(/url/i),
      "https://example.com/release.tar.gz",
    );
    await user.type(screen.getByLabelText(/filename/i), "release.tar.gz");
    await user.click(screen.getByRole("button", { name: /^download$/i }));

    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenCalledWith({
        url: "https://example.com/release.tar.gz",
        filename: "release.tar.gz",
        destinationDir: null,
        headers: {},
        maxConnections: 1,
        speedLimitBps: null,
        expectedChecksum: null,
        queueId: "default",
      });
    });

    const main = screen.getByRole("main");
    expect(
      await within(main).findByText("release.tar.gz"),
    ).toBeInTheDocument();

    act(() => {
      mocks.emit?.({
        type: "status_changed",
        id: "dl-1",
        status: "downloading",
        errorMessage: null,
        download: makeRecord({ status: "downloading" }),
      });
      mocks.emit?.({
        type: "progress",
        id: "dl-1",
        downloadedBytes: 2 * 1024 * 1024,
        totalBytes: 4 * 1024 * 1024,
        speedBps: 512 * 1024,
        etaSeconds: 4,
        segments: [
          {
            indexNum: 0,
            startByte: 0,
            endByte: 2 * 1024 * 1024 - 1,
            currentByte: 1024 * 1024,
            status: "active",
            speedBps: 256 * 1024,
          },
          {
            indexNum: 1,
            startByte: 2 * 1024 * 1024,
            endByte: 4 * 1024 * 1024 - 1,
            currentByte: 3 * 1024 * 1024,
            status: "active",
            speedBps: 256 * 1024,
          },
        ],
      });
    });

    expect(await within(main).findByText("50.0%")).toBeInTheDocument();
    expect(screen.getByTestId("segment-cell-0")).toBeInTheDocument();
    expect(screen.getByTestId("segment-cell-1")).toBeInTheDocument();

    act(() => {
      mocks.emit?.({
        type: "completed",
        download: makeRecord({
          status: "completed",
          downloadedBytes: 4 * 1024 * 1024,
          totalBytes: 4 * 1024 * 1024,
          finalPath: "C:/Downloads/Archives/release.tar.gz",
          completedAt: "2026-11-26T00:00:05Z",
        }),
      });
    });

    expect(await within(main).findByText("100.0%")).toBeInTheDocument();
    expect(within(main).getByText("Completed")).toBeInTheDocument();
  });

  it("supports pause/resume, live speed limits, expired-link refresh, and checksum verification", async () => {
    const user = userEvent.setup();
    const activeItem = makeRecord({
      id: "dl-act",
      filename: "active.bin",
      status: "downloading",
      downloadedBytes: 512 * 1024,
      speedBps: 100 * 1024,
    });
    const expired = makeRecord({
      id: "dl-exp",
      filename: "signed.iso",
      status: "needs_refresh",
      downloadedBytes: 1024 * 1024,
      errorMessage: "download link expired (HTTP 403)",
    });
    const completed = makeRecord({
      id: "dl-done",
      filename: "ubuntu.iso",
      status: "completed",
      downloadedBytes: 4 * 1024 * 1024,
      finalPath: "C:/Downloads/ubuntu.iso",
    });

    mocks.listDownloads.mockResolvedValue([activeItem, expired, completed]);
    mocks.pauseDownload.mockResolvedValue({ ...activeItem, status: "paused" });
    mocks.resumeDownload.mockResolvedValue({
      ...activeItem,
      status: "downloading",
    });
    mocks.cancelDownload.mockResolvedValue({
      ...activeItem,
      status: "cancelled",
    });
    mocks.refreshDownloadLink.mockResolvedValue({
      ...expired,
      url: "https://example.com/fresh-signed.iso",
      status: "queued",
      errorMessage: null,
    });
    mocks.setDownloadSpeedLimit.mockResolvedValue({
      ...expired,
      speedLimitBps: 500 * 1024,
    });
    mocks.verifyDownloadChecksum
      .mockResolvedValueOnce({
        ...completed,
        computedChecksumAlgo: "sha256",
        computedChecksumHex: "a".repeat(64),
        expectedChecksumAlgo: "sha256",
        expectedChecksumHex: "a".repeat(64),
        checksumStatus: "verified",
      })
      .mockResolvedValueOnce({
        ...completed,
        computedChecksumAlgo: "sha256",
        computedChecksumHex: "a".repeat(64),
        expectedChecksumAlgo: "sha256",
        expectedChecksumHex: "b".repeat(64),
        checksumStatus: "mismatch",
      });

    render(<App />);

    await user.click(
      await screen.findByRole("button", { name: /pause active\.bin/i }),
    );
    expect(mocks.pauseDownload).toHaveBeenCalledWith("dl-act");
    await user.click(
      await screen.findByRole("button", { name: /resume active\.bin/i }),
    );
    expect(mocks.resumeDownload).toHaveBeenCalledWith("dl-act");
    await user.click(
      await screen.findByRole("button", { name: /cancel active\.bin/i }),
    );
    expect(mocks.cancelDownload).toHaveBeenCalledWith("dl-act", true);

    const limitInput = await screen.findByLabelText(
      /global speed limit in kb\/s/i,
    );
    expect(
      screen.getByRole("button", { name: /toggle global speed limit/i }),
    ).toHaveTextContent("Unlimited");
    await user.clear(limitInput);
    await user.type(limitInput, "250");
    await user.click(
      screen.getByRole("button", { name: /toggle global speed limit/i }),
    );
    expect(mocks.setGlobalSpeedLimit).toHaveBeenCalledWith(true, 250 * 1024);
    expect(
      await screen.findByRole("button", {
        name: /set speed limit to unlimited/i,
      }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /set speed limit to unlimited/i }),
    );
    expect(mocks.setGlobalSpeedLimit).toHaveBeenLastCalledWith(
      false,
      250 * 1024,
    );

    await user.click(screen.getByText("signed.iso"));
    const inspector = screen.getByLabelText("Download inspector");
    const newUrlInput = within(inspector).getByLabelText(/new url/i);
    await user.clear(newUrlInput);
    await user.type(newUrlInput, "https://example.com/fresh-signed.iso");
    await user.click(
      within(inspector).getByRole("button", { name: /refresh and resume/i }),
    );
    expect(mocks.refreshDownloadLink).toHaveBeenCalledWith("dl-exp", {
      url: "https://example.com/fresh-signed.iso",
      headers: {},
    });

    const perDlInput = within(inspector).getByLabelText(
      /per-download speed limit/i,
    );
    await user.type(perDlInput, "500");
    await user.click(within(inspector).getByRole("button", { name: /^apply$/i }));
    expect(mocks.setDownloadSpeedLimit).toHaveBeenCalledWith(
      "dl-exp",
      500 * 1024,
    );

    await user.click(screen.getByText("ubuntu.iso"));
    const expectedInput = within(inspector).getByLabelText(/expected digest/i);
    await user.type(expectedInput, "a".repeat(64));
    await user.click(
      within(inspector).getByRole("button", { name: /^verify$/i }),
    );

    await waitFor(() => {
      expect(mocks.verifyDownloadChecksum).toHaveBeenCalledWith(
        "dl-done",
        null,
        "a".repeat(64),
      );
    });
    expect(await within(inspector).findByText("Verified")).toBeInTheDocument();

    await user.clear(expectedInput);
    await user.type(expectedInput, "b".repeat(64));
    await user.click(
      within(inspector).getByRole("button", { name: /^verify$/i }),
    );
    expect(await within(inspector).findByText("Mismatch")).toBeInTheDocument();
  });

  it("creates a named queue, switches sidebar queue views, and runs start/pause queue actions", async () => {
    const user = userEvent.setup();
    const overnightQueue: QueueRecord = {
      id: "q-overnight",
      name: "Overnight",
      maxConcurrent: 2,
      scheduleEnabled: true,
      scheduleStartTime: "02:00",
      scheduleStopTime: "06:00",
      scheduleDaysMask: 0,
      isDefault: false,
      createdAt: "2026-11-26T00:00:00Z",
    };
    mocks.createQueue.mockResolvedValue(overnightQueue);
    const dlInOvernight = makeRecord({
      id: "dl-night",
      filename: "backup.tar.gz",
      queueId: "q-overnight",
    });
    mocks.listDownloads.mockResolvedValue([dlInOvernight]);
    mocks.queryDownloads.mockResolvedValue([dlInOvernight]);

    render(<App />);

    await user.click(await screen.findByRole("button", { name: /new queue/i }));
    await user.type(screen.getByLabelText(/queue name/i), "Overnight");
    const concInput = screen.getByLabelText(/max concurrent/i);
    await user.clear(concInput);
    await user.type(concInput, "2");
    await user.click(screen.getByLabelText(/enable recurring schedule/i));
    await user.click(screen.getByRole("button", { name: /create queue/i }));

    await waitFor(() => {
      expect(mocks.createQueue).toHaveBeenCalledWith({
        name: "Overnight",
        maxConcurrent: 2,
        scheduleEnabled: true,
        scheduleStartTime: "02:00",
        scheduleStopTime: "06:00",
        scheduleDaysMask: 0,
      });
    });

    expect(
      await screen.findByRole("heading", { name: /overnight queue/i }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /start queue overnight/i }),
    );
    expect(mocks.startQueue).toHaveBeenCalledWith("q-overnight");

    await user.click(
      screen.getByRole("button", { name: /pause queue overnight/i }),
    );
    expect(mocks.pauseQueue).toHaveBeenCalledWith("q-overnight");

    // Switch sidebar queue view to Default and back to Overnight.
    await user.click(screen.getByRole("button", { name: /^default/i }));
    expect(
      await screen.findByRole("heading", { name: /default queue/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^overnight/i }));
    expect(
      await screen.findByRole("heading", { name: /overnight queue/i }),
    ).toBeInTheDocument();
  });

  it("switches themes, validates custom accent contrast >= 4.5:1, and persists settings via IPC", async () => {
    const user = userEvent.setup();
    mocks.pickFolder.mockResolvedValue("D:/PhierDownloads");

    render(<App />);

    await user.click(await screen.findByRole("button", { name: /^settings$/i }));
    expect(
      await screen.findByRole("heading", { name: /^settings$/i }),
    ).toBeInTheDocument();

    // Pick folder via native folder dialog and persist from General tab.
    const browseButtons = screen.getAllByRole("button", { name: /^browse$/i });
    await user.click(browseButtons[0]!);
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ defaultDownloadDir: "D:/PhierDownloads" }),
      );
    });

    // Switch to Appearance tab, then Dark mode via click, ArrowRight to System and confirm DOM focus follows.
    await user.click(screen.getByRole("tab", { name: /^appearance$/i }));
    const darkRadio = screen.getByRole("radio", { name: /^dark$/i });
    const systemRadio = screen.getByRole("radio", { name: /^system$/i });
    await user.click(darkRadio);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ themeMode: "dark" }),
      );
    });
    darkRadio.focus();
    await user.keyboard("{ArrowRight}");
    expect(systemRadio).toHaveFocus();
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ themeMode: "system" }),
      );
    });
    await user.click(darkRadio);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
    });

    // Reject low-contrast custom hex in dark mode (#1a1a1a on #141414 fails 4.5:1).
    const hexInput = screen.getByLabelText(/custom hex/i);
    await user.type(hexInput, "#1a1a1a");
    await user.click(screen.getByRole("button", { name: /apply accent/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/4\.5:1/i);

    // Apply a valid high-contrast custom hex in dark mode (#60a5fa passes 4.5:1 on #141414).
    await user.clear(hexInput);
    await user.type(hexInput, "#60a5fa");
    await user.click(screen.getByRole("button", { name: /apply accent/i }));
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ accentColor: "#60a5fa" }),
      );
    });

    // Apply Vercel Blue preset.
    await user.click(screen.getByRole("button", { name: /vercel blue/i }));
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ accentColor: "#0070f3" }),
      );
    });
  });

  it("supports keyboard shortcuts (Ctrl+N, Escape, ArrowDown, Space, Ctrl+F, Delete)", async () => {
    const user = userEvent.setup();
    const item = makeRecord({
      id: "dl-kbd",
      filename: "keyboard.zip",
      status: "downloading",
    });
    mocks.listDownloads.mockResolvedValue([item]);
    mocks.pauseDownload.mockResolvedValue({ ...item, status: "paused" });

    render(<App />);
    expect(await screen.findByText("keyboard.zip")).toBeInTheDocument();

    // Ctrl+N opens New Download modal, Escape closes it.
    await user.keyboard("{Control>}n{/Control}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // ArrowDown selects the first item, Space pauses it.
    await user.keyboard("{ArrowDown}");
    expect(screen.getByLabelText("Download inspector")).toBeInTheDocument();
    await user.keyboard(" ");
    await waitFor(() => {
      expect(mocks.pauseDownload).toHaveBeenCalledWith("dl-kbd");
    });

    // Delete opens Remove confirmation dialog.
    await user.keyboard("{Delete}");
    expect(
      screen.getByRole("heading", { name: /remove download/i }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    // Space on a focused button must NOT hijack pause/resume of the selected download.
    mocks.pauseDownload.mockClear();
    const newDlBtn = screen.getByRole("button", { name: /new download/i });
    newDlBtn.focus();
    await user.keyboard(" ");
    expect(mocks.pauseDownload).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");

    // Ctrl+F focuses the search input.
    await user.keyboard("{Control>}f{/Control}");
    expect(screen.getByLabelText(/search downloads/i)).toHaveFocus();
  });

  it("filters by search and category, handles duplicate prompt, and triggers completed-item actions", async () => {
    const user = userEvent.setup();
    const docDone = makeRecord({
      id: "dl-doc",
      filename: "manual.pdf",
      url: "https://docs.example.com/manual.pdf",
      categoryId: "documents",
      status: "completed",
      finalPath: "C:/Downloads/Documents/manual.pdf",
      fileMissing: false,
    });
    const missingVid = makeRecord({
      id: "dl-vid",
      filename: "deleted.mp4",
      url: "https://media.example.com/deleted.mp4",
      categoryId: "video",
      status: "completed",
      finalPath: "C:/Downloads/Video/deleted.mp4",
      fileMissing: true,
    });

    mocks.listDownloads.mockResolvedValue([docDone, missingVid]);
    mocks.queryDownloads.mockImplementation(async (filter) => {
      return [docDone, missingVid].filter((d) => {
        if (filter.categoryId && d.categoryId !== filter.categoryId)
          return false;
        if (filter.search) {
          const q = filter.search.toLowerCase();
          if (
            !d.filename.toLowerCase().includes(q) &&
            !d.url.toLowerCase().includes(q)
          )
            return false;
        }
        return true;
      });
    });

    render(<App />);
    const main = screen.getByRole("main");
    expect(await within(main).findByText("manual.pdf")).toBeInTheDocument();
    expect(within(main).getByText("Missing file")).toBeInTheDocument();

    // Missing file hides Open/Reveal buttons.
    expect(
      screen.queryByRole("button", { name: /open deleted\.mp4/i }),
    ).not.toBeInTheDocument();

    // Completed existing file triggers Open, Reveal, and Remove with delete-from-disk toggle.
    await user.click(
      screen.getByRole("button", { name: /open manual\.pdf/i }),
    );
    expect(mocks.openFile).toHaveBeenCalledWith(
      "C:/Downloads/Documents/manual.pdf",
    );
    await user.click(
      screen.getByRole("button", { name: /reveal manual\.pdf/i }),
    );
    expect(mocks.revealInFileManager).toHaveBeenCalledWith(
      "C:/Downloads/Documents/manual.pdf",
    );

    // Category filter in sidebar.
    await user.click(screen.getByRole("button", { name: /documents/i }));
    await waitFor(() => {
      expect(within(main).queryByText("deleted.mp4")).not.toBeInTheDocument();
      expect(within(main).getByText("manual.pdf")).toBeInTheDocument();
    });

    // Search input matches URL/filename.
    await user.click(screen.getByRole("button", { name: /^all/i }));
    await user.type(screen.getByLabelText(/search downloads/i), "deleted");
    await waitFor(() => {
      expect(within(main).queryByText("manual.pdf")).not.toBeInTheDocument();
      expect(within(main).getByText("deleted.mp4")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /clear search/i }));

    // Duplicate prompt handling in AddDownloadDialog.
    mocks.addDownload
      .mockRejectedValueOnce(
        new Error("duplicate_file:manual.pdf:C:/Downloads/Documents/manual.pdf"),
      )
      .mockResolvedValueOnce(
        makeRecord({ id: "dl-renamed", filename: "manual (1).pdf" }),
      );

    await user.click(screen.getByRole("button", { name: /new download/i }));
    const addDialog = screen.getByRole("dialog");
    await user.type(
      within(addDialog).getByLabelText(/^url$/i),
      "https://docs.example.com/manual.pdf",
    );
    await user.click(
      within(addDialog).getByRole("button", { name: /^download$/i }),
    );

    expect(await screen.findByText(/file already exists/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /auto-rename/i }));
    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenLastCalledWith(
        expect.objectContaining({ duplicatePolicy: "auto_rename" }),
      );
    });

    // Remove with delete-from-disk checked.
    await user.click(
      screen.getByRole("button", { name: /remove manual\.pdf/i }),
    );
    const removeDialog = screen.getByRole("dialog");
    await user.click(
      within(removeDialog).getByLabelText(/also delete file from disk/i),
    );
    await user.click(
      within(removeDialog).getByRole("button", { name: /^remove$/i }),
    );
    await waitFor(() => {
      expect(mocks.removeDownload).toHaveBeenCalledWith("dl-doc", true);
    });
  });

  it("displays quiet clipboard URL banner, deduplicates repeated reads, supports dismiss and one-click add", async () => {
    const user = userEvent.setup();
    mocks.addDownload.mockResolvedValue(
      makeRecord({
        id: "dl-clip",
        filename: "sdk.tar.gz",
        url: "https://cdn.example.com/sdk.tar.gz",
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(mocks.subscribeClipboardUrls).toHaveBeenCalledTimes(1);
    });

    // Emit first URL -> banner appears without opening a modal.
    act(() => {
      mocks.emitClipboard?.({ url: "https://cdn.example.com/first.zip" });
    });
    const banner = await screen.findByRole("status", {
      name: /clipboard url detected/i,
    });
    expect(banner).toHaveTextContent("https://cdn.example.com/first.zip");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Dismiss and re-emit same URL -> deduplicated, banner stays hidden.
    await user.click(
      within(banner).getByRole("button", { name: /dismiss clipboard url/i }),
    );
    expect(
      screen.queryByRole("status", { name: /clipboard url detected/i }),
    ).not.toBeInTheDocument();

    act(() => {
      mocks.emitClipboard?.({ url: "https://cdn.example.com/first.zip" });
    });
    expect(
      screen.queryByRole("status", { name: /clipboard url detected/i }),
    ).not.toBeInTheDocument();

    // Emit a new URL -> click one-click Add download.
    act(() => {
      mocks.emitClipboard?.({ url: "https://cdn.example.com/sdk.tar.gz" });
    });
    const secondBanner = await screen.findByRole("status", {
      name: /clipboard url detected/i,
    });
    await user.click(
      within(secondBanner).getByRole("button", { name: /add download/i }),
    );

    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenCalledWith({
        url: "https://cdn.example.com/sdk.tar.gz",
        queueId: "default",
      });
    });
    expect(
      screen.queryByRole("status", { name: /clipboard url detected/i }),
    ).not.toBeInTheDocument();
  });

  it("persists tray, notification, clipboard, loopback port settings, and regenerates pairing token", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: /^settings$/i }));
    await user.click(screen.getByRole("tab", { name: /^desktop$/i }));

    // Toggle Windows startup auto-launch on.
    const autostartCheckbox = screen.getByLabelText(
      /launch phierdl on windows startup/i,
    );
    expect(autostartCheckbox).not.toBeChecked();
    await user.click(autostartCheckbox);
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ launchOnStartup: true }),
      );
    });

    // Toggle low-RAM WebView teardown in tray off.
    const releaseCheckbox = screen.getByLabelText(
      /release ui memory when minimized to tray/i,
    );
    expect(releaseCheckbox).toBeChecked();
    await user.click(releaseCheckbox);
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ trayReleaseWebview: false }),
      );
    });

    // Toggle close-to-tray off.
    await user.click(
      screen.getByLabelText(/minimize to system tray when closing window/i),
    );
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ closeToTray: false }),
      );
    });

    // Toggle clipboard monitor on.
    await user.click(
      screen.getByLabelText(/monitor clipboard for downloadable urls/i),
    );
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ clipboardMonitorEnabled: true }),
      );
    });

    // Toggle download failure notifications off.
    await user.click(screen.getByLabelText(/notify on download failure/i));
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ notifyOnFailure: false }),
      );
    });

    // Switch to Browser tab for loopback port and pairing token.
    await user.click(screen.getByRole("tab", { name: /^browser$/i }));

    // Update loopback port.
    const portInput = screen.getByLabelText(/loopback port/i);
    await user.clear(portInput);
    await user.type(portInput, "48900");
    await user.click(screen.getByRole("button", { name: /save port/i }));
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ loopbackPort: 48900 }),
      );
    });

    // Pairing token displays and regenerates via IPC.
    const tokenInput = screen.getByLabelText(/pairing token/i);
    expect(tokenInput).toHaveValue(DEFAULT_SETTINGS.loopbackAuthToken);
    await user.click(screen.getByRole("button", { name: /regenerate/i }));
    await waitFor(() => {
      expect(mocks.regenerateLoopbackToken).toHaveBeenCalledTimes(1);
      expect(tokenInput).toHaveValue(
        "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
      );
    });
  });

  it("traps Tab focus inside modal dialogs and restores focus when closed", async () => {
    const user = userEvent.setup();
    render(<App />);

    const newDlBtn = await screen.findByRole("button", {
      name: /new download/i,
    });
    newDlBtn.focus();
    await user.click(newDlBtn);

    const dialog = screen.getByRole("dialog");
    const closeBtn = within(dialog).getByRole("button", {
      name: /close dialog/i,
    });
    const submitBtn = within(dialog).getByRole("button", {
      name: /^download$/i,
    });

    // Tab from last focusable wraps to first; Shift+Tab from first wraps to last.
    submitBtn.focus();
    await user.tab();
    expect(closeBtn).toHaveFocus();

    await user.tab({ shift: true });
    expect(submitBtn).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(newDlBtn).toHaveFocus();
  });

  it("persists notification sounds toggle, triggers Test sound, and toggles silent browser auto-start", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: /^settings$/i }));
    await user.click(screen.getByRole("tab", { name: /^desktop$/i }));

    // Toggle notification sounds off.
    await user.click(screen.getByLabelText(/enable notification sounds/i));
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ notificationSoundsEnabled: false }),
      );
    });

    // Click Test sound -> invokes IPC.
    await user.click(screen.getByRole("button", { name: /test sound/i }));
    expect(mocks.testNotificationSound).toHaveBeenCalledWith("complete");

    // Switch to Browser tab for silent browser auto-start toggle.
    await user.click(screen.getByRole("tab", { name: /^browser$/i }));

    // Toggle silent browser auto-start on.
    await user.click(
      screen.getByLabelText(/auto-start browser downloads silently/i),
    );
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ autoStartBrowserDownloads: true }),
      );
    });

    // Switch back to Desktop tab for silent browser start notification toggle.
    await user.click(screen.getByRole("tab", { name: /^desktop$/i }));

    // Toggle silent browser start desktop notification off.
    await user.click(
      screen.getByLabelText(/notify when a browser download starts silently/i),
    );
    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ notifyOnBrowserStart: false }),
      );
    });
  });

  it("opens pre-filled Confirm Download dialog on browser handoff, discards on Cancel, and submits with preserved headers on Download", async () => {
    const user = userEvent.setup();
    mocks.addDownload.mockResolvedValue(
      makeRecord({
        id: "dl-mf",
        filename: "modpack.7z",
        url: "https://download123.mediafire.com/abc/token",
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(mocks.subscribeBrowserHandoffs).toHaveBeenCalledTimes(1);
    });

    const handoff: BrowserHandoffEvent = {
      url: "https://download123.mediafire.com/abc/token",
      filename: "modpack.7z",
      fileSize: 12 * 1024 * 1024,
      mime: "application/x-7z-compressed",
      referer: "https://www.mediafire.com/file/abc",
      headers: {
        Cookie: "mf=session123",
        Referer: "https://www.mediafire.com/file/abc",
      },
      expectedChecksum: null,
      queueId: "default",
      source: "intercept",
    };

    // First handoff: verify pre-filled Confirm modal, then Cancel cleanly discards.
    act(() => {
      mocks.emitHandoff?.(handoff);
    });
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /confirm download/i }),
    ).toBeInTheDocument();
    const summary = within(dialog).getByRole("region", {
      name: /file summary/i,
    });
    expect(within(summary).getByText(/12\.0 MB/i)).toBeInTheDocument();
    expect(
      within(summary).getByText("download123.mediafire.com"),
    ).toBeInTheDocument();
    const singleRadio = within(summary).getByRole("radio", {
      name: /single \(1 connection\)/i,
    });
    const fastRadio = within(summary).getByRole("radio", {
      name: /fast \(8 connections\)/i,
    });
    expect(singleRadio).toHaveAttribute("aria-checked", "true");
    expect(fastRadio).toHaveAttribute("aria-checked", "false");
    expect(within(dialog).getByLabelText(/^url$/i)).toHaveValue(handoff.url);
    expect(within(dialog).getByLabelText(/filename/i)).toHaveValue(
      "modpack.7z",
    );
    expect(
      within(dialog).getByText(/2 browser headers attached/i),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.addDownload).not.toHaveBeenCalled();

    // Second handoff: queue two rapid handoffs FIFO, verify first defaults to Single (1 connection)
    // with preserved headers, then second switches to Fast (8 connections) and strips cookies on origin change.
    const secondHandoff: BrowserHandoffEvent = {
      ...handoff,
      url: "https://download123.mediafire.com/xyz/second",
      filename: "second.zip",
    };
    act(() => {
      mocks.emitHandoff?.(handoff);
      mocks.emitHandoff?.(secondHandoff);
    });
    const secondDialog = await screen.findByRole("dialog");
    expect(within(secondDialog).getByLabelText(/filename/i)).toHaveValue(
      "modpack.7z",
    );
    await user.click(
      within(secondDialog).getByRole("button", { name: /^download$/i }),
    );
    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenCalledWith(
        expect.objectContaining({
          url: handoff.url,
          filename: "modpack.7z",
          maxConnections: 1,
          headers: {
            Cookie: "mf=session123",
            Referer: "https://www.mediafire.com/file/abc",
          },
          queueId: "default",
        }),
      );
    });

    // Queued second handoff automatically appears next; select Fast (8) and change URL origin.
    const queuedDialog = await screen.findByRole("dialog");
    expect(within(queuedDialog).getByLabelText(/filename/i)).toHaveValue(
      "second.zip",
    );
    await user.click(
      within(queuedDialog).getByRole("radio", {
        name: /fast \(8 connections\)/i,
      }),
    );
    const urlInput = within(queuedDialog).getByLabelText(/^url$/i);
    await user.clear(urlInput);
    await user.type(urlInput, "https://other-host.example/file.zip");
    expect(
      within(queuedDialog).getByText(/browser headers cleared/i),
    ).toBeInTheDocument();
    await user.click(
      within(queuedDialog).getByRole("button", { name: /^download$/i }),
    );
    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenLastCalledWith(
        expect.objectContaining({
          url: "https://other-host.example/file.zip",
          filename: "second.zip",
          maxConnections: 8,
          headers: {},
        }),
      );
    });
  });

  it("displays Settings Media tools status and installs/updates yt-dlp and ffmpeg", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: /^settings$/i }));
    await user.click(screen.getByRole("tab", { name: /^media tools$/i }));
    const mediaSection = screen.getByRole("region", { name: /media tools/i });
    expect(
      within(mediaSection).getAllByText("Missing").length,
    ).toBeGreaterThanOrEqual(1);
    expect(within(mediaSection).getByText("System PATH")).toBeInTheDocument();
    expect(within(mediaSection).getByText("9.0.2")).toBeInTheDocument();

    await user.click(
      within(mediaSection).getByRole("button", { name: /install yt-dlp/i }),
    );
    await waitFor(() => {
      expect(mocks.installMediaTool).toHaveBeenCalledWith("yt_dlp");
      expect(
        within(mediaSection).getAllByText("Managed").length,
      ).toBeGreaterThanOrEqual(1);
      expect(within(mediaSection).getByText("2026.11.27")).toBeInTheDocument();
    });

    await user.click(
      within(mediaSection).getByRole("button", { name: /reinstall ffmpeg/i }),
    );
    expect(mocks.installMediaTool).toHaveBeenCalledWith("ffmpeg");

    // Failed install/reinstall surfaces inline alert inside Media tools section.
    mocks.installMediaTool.mockRejectedValueOnce(
      new Error("download failed with HTTP 503"),
    );
    await user.click(
      within(mediaSection).getByRole("button", { name: /reinstall yt-dlp/i }),
    );
    expect(await within(mediaSection).findByRole("alert")).toHaveTextContent(
      /503/i,
    );
  });

  it("probes YouTube handoffs, offers inline Install yt-dlp when missing, submits format selection, and renders single-bar media Inspector", async () => {
    const user = userEvent.setup();
    const ytUrl = "https://www.youtube.com/watch?v=demo123&list=PLxyz";

    // First probe fails with missing yt-dlp; second succeeds after inline install.
    mocks.probeMediaUrl
      .mockRejectedValueOnce(
        new Error("media tool missing: yt-dlp is not installed."),
      )
      .mockResolvedValueOnce({
        url: ytUrl,
        title: "Building PhierDL in Rust",
        uploader: "NaphierTech",
        durationSeconds: 185,
        thumbnail: null,
        isPlaylist: true,
        playlistCount: 4,
        formats: [
          {
            preset: "best_mp4",
            label: "Best Video (MP4)",
            resolution: "Best",
            ext: "mp4",
            audioOnly: false,
            filesizeApprox: 24 * 1024 * 1024,
          },
          {
            preset: "video_720p",
            label: "720p (MP4)",
            resolution: "720p",
            ext: "mp4",
            audioOnly: false,
            filesizeApprox: 12 * 1024 * 1024,
          },
          {
            preset: "audio_mp3",
            label: "Audio Only (MP3)",
            resolution: null,
            ext: "mp3",
            audioOnly: true,
            filesizeApprox: 3 * 1024 * 1024,
          },
        ],
      });

    mocks.addDownload.mockResolvedValue(
      makeRecord({
        id: "dl-yt",
        url: ytUrl,
        filename: "Building PhierDL in Rust.mp3",
        categoryId: "audio",
        status: "downloading",
        downloadedBytes: 1024 * 1024,
        totalBytes: 3 * 1024 * 1024,
        speedBps: 256 * 1024,
        kind: "media",
        mediaFormat: "audio_mp3",
        mediaFormatLabel: "Audio Only (MP3)",
        mediaPlaylist: true,
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(mocks.subscribeBrowserHandoffs).toHaveBeenCalledTimes(1);
    });

    act(() => {
      mocks.emitHandoff?.({
        url: ytUrl,
        filename: null,
        fileSize: null,
        mime: null,
        referer: ytUrl,
        headers: { Cookie: "VISITOR=1" },
        expectedChecksum: null,
        queueId: "default",
        source: "context_menu",
        isMedia: true,
      });
    });

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /download media/i }),
    ).toBeInTheDocument();

    // Inline Install yt-dlp prompt appears on missing tool, installs, and re-probes.
    const installBtn = await within(dialog).findByRole("button", {
      name: /install yt-dlp/i,
    });
    await user.click(installBtn);

    await waitFor(() => {
      expect(mocks.installMediaTool).toHaveBeenCalledWith("yt_dlp");
      expect(
        within(dialog).getByText("Building PhierDL in Rust"),
      ).toBeInTheDocument();
    });
    expect(within(dialog).getByText(/3:05/)).toBeInTheDocument();

    // Best Video (MP4) is selected by default; ArrowDown moves focus and selection, then select Audio Only (MP3).
    const bestRadio = within(dialog).getByRole("radio", {
      name: /best video \(mp4\)/i,
    });
    const radio720 = within(dialog).getByRole("radio", {
      name: /720p \(mp4\)/i,
    });
    expect(bestRadio).toHaveAttribute("aria-checked", "true");
    bestRadio.focus();
    await user.keyboard("{ArrowDown}");
    expect(radio720).toHaveFocus();
    expect(radio720).toHaveAttribute("aria-checked", "true");

    await user.click(
      within(dialog).getByRole("radio", { name: /audio only \(mp3\)/i }),
    );
    await user.click(within(dialog).getByLabelText(/download entire playlist/i));

    await user.click(
      within(dialog).getByRole("button", { name: /^download$/i }),
    );

    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenCalledWith(
        expect.objectContaining({
          url: ytUrl,
          kind: "media",
          mediaFormat: "audio_mp3",
          mediaFormatLabel: "Audio Only (MP3)",
          mediaPlaylist: true,
          headers: { Cookie: "VISITOR=1" },
        }),
      );
    });

    // Inspector shows single-bar Media transfer + format label instead of HTTP chunk grid.
    const inspector = await screen.findByLabelText("Download inspector");
    expect(within(inspector).getByText(/media transfer/i)).toBeInTheDocument();
    expect(
      within(inspector).getByText(/audio only \(mp3\) · playlist/i),
    ).toBeInTheDocument();
    expect(
      within(inspector).getByTestId("media-progress-bar"),
    ).toBeInTheDocument();
    expect(
      within(inspector).queryByTestId("segment-progress-bar"),
    ).not.toBeInTheDocument();
  });

  it("renders semantic category icons and toggles collapsible sidebar with localStorage persistence", async () => {
    const user = userEvent.setup();
    mocks.listCategories.mockResolvedValue([
      ...DEFAULT_CATEGORIES,
      {
        id: "audio",
        name: "Audio",
        extensions: ["mp3"],
        destinationDir: null,
        isBuiltin: true,
        sortOrder: 4,
      },
      {
        id: "software",
        name: "Software",
        extensions: ["exe"],
        destinationDir: null,
        isBuiltin: true,
        sortOrder: 5,
      },
      {
        id: "images",
        name: "Images",
        extensions: ["png"],
        destinationDir: null,
        isBuiltin: true,
        sortOrder: 6,
      },
      {
        id: "other",
        name: "Other",
        extensions: [],
        destinationDir: null,
        isBuiltin: true,
        sortOrder: 7,
      },
    ]);

    render(<App />);

    const videoBtn = await screen.findByRole("button", { name: /video/i });
    const videoIcon = videoBtn.querySelector('[data-category-icon="video"]');
    expect(videoIcon).toBeInTheDocument();
    expect(videoIcon?.getAttribute("class")).toContain("lucide-film");
    expect(videoIcon?.getAttribute("class")).not.toContain("lucide-folder");

    const docsIcon = screen
      .getByRole("button", { name: /documents/i })
      .querySelector('[data-category-icon="documents"]');
    expect(docsIcon?.getAttribute("class")).toContain("lucide-file-text");

    const audioIcon = screen
      .getByRole("button", { name: /audio/i })
      .querySelector('[data-category-icon="audio"]');
    expect(audioIcon?.getAttribute("class")).toContain("lucide-music");

    const collapseBtn = screen.getByRole("button", {
      name: /collapse sidebar/i,
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    await user.click(collapseBtn);

    const expandBtn = screen.getByRole("button", { name: /expand sidebar/i });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    expect(expandBtn.closest("aside")).toHaveAttribute(
      "data-collapsed",
      "true",
    );

    // Nav buttons remain accessible by name in collapsed icon-rail mode.
    await user.click(screen.getByRole("button", { name: /^video$/i }));
    expect(
      await screen.findByRole("heading", { name: /^video$/i }),
    ).toBeInTheDocument();

    await user.click(expandBtn);
    expect(
      screen.getByRole("button", { name: /collapse sidebar/i }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("button", { name: /collapse sidebar/i }).closest("aside"),
    ).toHaveAttribute("data-collapsed", "false");
  });

  it("supports sort/quick-filters, inline Clear completed confirmation, Ctrl+B, shortcuts modal, and URL paste", async () => {
    const user = userEvent.setup();
    const smallDirect = makeRecord({
      id: "dl-a",
      filename: "zebra.zip",
      kind: "http",
      status: "completed",
      totalBytes: 1024,
      downloadedBytes: 1024,
      categoryId: "archives",
    });
    const bigMedia = makeRecord({
      id: "dl-b",
      filename: "alpha.mp4",
      kind: "media",
      status: "downloading",
      totalBytes: 50 * 1024 * 1024,
      downloadedBytes: 10 * 1024 * 1024,
      speedBps: 2 * 1024 * 1024,
      categoryId: "video",
    });
    mocks.listDownloads.mockResolvedValue([smallDirect, bigMedia]);

    render(<App />);
    const main = screen.getByRole("main");
    expect(await within(main).findByText("zebra.zip")).toBeInTheDocument();
    expect(within(main).getByText("alpha.mp4")).toBeInTheDocument();

    // Kind quick-filter (Media only -> hides Direct, Reset restores).
    await user.click(screen.getByRole("radio", { name: /^media$/i }));
    expect(within(main).queryByText("zebra.zip")).not.toBeInTheDocument();
    expect(within(main).getByText("alpha.mp4")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^reset$/i }));
    expect(within(main).getByText("zebra.zip")).toBeInTheDocument();

    // Sort by Name (A-Z) places alpha.mp4 before zebra.zip.
    await user.selectOptions(
      screen.getByLabelText(/sort downloads/i),
      "name",
    );
    const list = within(main).getByRole("listbox", { name: /^downloads$/i });
    const options = within(list).getAllByRole("option");
    expect(options[0]).toHaveTextContent("alpha.mp4");
    expect(options[1]).toHaveTextContent("zebra.zip");

    // Two-step inline Clear completed removes completed item from history without deleting disk file.
    const clearBtn = screen.getByRole("button", { name: /clear completed/i });
    await user.click(clearBtn);
    expect(mocks.removeDownload).not.toHaveBeenCalled();
    const confirmBtn = screen.getByRole("button", {
      name: /confirm clear \(1\)/i,
    });
    await user.click(confirmBtn);
    await waitFor(() => {
      expect(mocks.removeDownload).toHaveBeenCalledWith("dl-a", false);
      expect(within(main).queryByText("zebra.zip")).not.toBeInTheDocument();
    });

    // Ctrl+B toggles sidebar collapsed state.
    await user.keyboard("{Control>}b{/Control}");
    expect(
      screen.getByRole("button", { name: /expand sidebar/i }),
    ).toBeInTheDocument();
    await user.keyboard("{Control>}b{/Control}");
    expect(
      screen.getByRole("button", { name: /collapse sidebar/i }),
    ).toBeInTheDocument();

    // '?' opens Keyboard shortcuts dialog; Escape closes it.
    await user.keyboard("?");
    expect(
      screen.getByRole("heading", { name: /keyboard shortcuts/i }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("heading", { name: /keyboard shortcuts/i }),
    ).not.toBeInTheDocument();

    // Global paste ignores plain text, opens pre-filled AddDownloadDialog for valid HTTPS URL.
    fireEvent.paste(window, {
      clipboardData: { getData: () => "not a url" },
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.paste(window, {
      clipboardData: {
        getData: () => "https://cdn.example.com/archive.tar.gz",
      },
    });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/^url$/i)).toHaveValue(
      "https://cdn.example.com/archive.tar.gz",
    );
  });

  it("supports multi-select checkboxes, Shift+click range, Select all, Escape clear, view pruning, and bulk delete", async () => {
    const user = userEvent.setup();
    const doneVideo = makeRecord({
      id: "dl-1",
      filename: "reel-1080p.mp4",
      kind: "media",
      status: "completed",
      finalPath: "C:/Downloads/PhierDL/Video/reel-1080p.mp4",
      fileMissing: false,
      categoryId: "video",
    });
    const failedVideo = makeRecord({
      id: "dl-2",
      filename: "broken-clip.mp4",
      kind: "media",
      status: "failed",
      errorMessage: "media tool error",
      categoryId: "video",
    });
    const activeArchive = makeRecord({
      id: "dl-3",
      filename: "sdk-bundle.zip",
      kind: "http",
      status: "downloading",
      categoryId: "archives",
    });
    mocks.listDownloads.mockResolvedValue([
      doneVideo,
      failedVideo,
      activeArchive,
    ]);

    render(<App />);
    const main = screen.getByRole("main");
    expect(await within(main).findByText("reel-1080p.mp4")).toBeInTheDocument();

    // Checking a row selects it for bulk actions without opening the Inspector.
    const cb1 = screen.getByRole("checkbox", { name: /select reel-1080p\.mp4/i });
    const cb3 = screen.getByRole("checkbox", { name: /select sdk-bundle\.zip/i });
    await user.click(cb1);
    expect(screen.queryByLabelText("Download inspector")).not.toBeInTheDocument();
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    // Shift+click on the 3rd row selects the contiguous range (all 3 rows).
    fireEvent.click(cb3, { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();

    // Clear button deselects all; Select all re-selects; Escape clears selection.
    await user.click(screen.getByRole("button", { name: /^clear$/i }));
    expect(screen.queryByText(/selected/i)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("checkbox", { name: /select all visible downloads/i }),
    );
    expect(screen.getByText("3 selected")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByText(/selected/i)).not.toBeInTheDocument();

    // Check 1 completed (with disk file) + 1 active transfer, then press Delete to open bulk RemoveDialog.
    await user.click(
      screen.getByRole("checkbox", { name: /select reel-1080p\.mp4/i }),
    );
    await user.click(
      screen.getByRole("checkbox", { name: /select sdk-bundle\.zip/i }),
    );
    expect(screen.getByText("2 selected")).toBeInTheDocument();

    // Move focus off the checkbox input so global Delete shortcut triggers bulk removal.
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard("{Delete}");

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /remove 2 downloads/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/1 active transfer/i),
    ).toBeInTheDocument();
    const deleteDiskCheckbox = within(dialog).getByRole("checkbox", {
      name: /also delete 1 file from disk/i,
    });
    expect(deleteDiskCheckbox).not.toBeChecked();
    await user.click(deleteDiskCheckbox);
    await user.click(within(dialog).getByRole("button", { name: /remove 2/i }));

    await waitFor(() => {
      expect(mocks.removeDownload).toHaveBeenCalledWith("dl-1", true);
      expect(mocks.removeDownload).toHaveBeenCalledWith("dl-3", true);
      expect(within(main).queryByText("reel-1080p.mp4")).not.toBeInTheDocument();
      expect(within(main).queryByText("sdk-bundle.zip")).not.toBeInTheDocument();
    });
    expect(within(main).getByText("broken-clip.mp4")).toBeInTheDocument();

    // Selecting remaining failed item and switching to Completed view prunes hidden selection.
    await user.click(
      screen.getByRole("checkbox", { name: /select broken-clip\.mp4/i }),
    );
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^completed/i }));
    await waitFor(() => {
      expect(screen.queryByText(/1 selected/i)).not.toBeInTheDocument();
    });
  });

  it("shows Geist action toasts on Copy URL and focuses/highlights rows on desktop notification clicks", async () => {
    const user = userEvent.setup();
    const completedClip = makeRecord({
      id: "dl-toast-1",
      filename: "reel-finish.mp4",
      kind: "media",
      status: "completed",
      finalPath: "C:/Downloads/PhierDL/Video/reel-finish.mp4",
      fileMissing: false,
      categoryId: "video",
    });
    const overnightQueue: QueueRecord = {
      id: "q-overnight",
      name: "Overnight",
      maxConcurrent: 2,
      scheduleEnabled: false,
      scheduleStartTime: null,
      scheduleStopTime: null,
      scheduleDaysMask: 0,
      isDefault: false,
      createdAt: "2026-11-28T00:00:00Z",
    };
    mocks.listDownloads.mockResolvedValue([completedClip]);
    mocks.listQueues.mockResolvedValue([...DEFAULT_QUEUES, overnightQueue]);

    render(<App />);
    const main = screen.getByRole("main");
    expect(await within(main).findByText("reel-finish.mp4")).toBeInTheDocument();

    // Clicking Copy URL shows a quiet toast and supports manual dismissal.
    await user.click(
      screen.getByRole("button", { name: /copy url for reel-finish\.mp4/i }),
    );
    const toastRegion = await screen.findByRole("region", {
      name: /notifications/i,
    });
    expect(
      within(toastRegion).getByText(/url copied to clipboard/i),
    ).toBeInTheDocument();
    await user.click(
      within(toastRegion).getByRole("button", {
        name: /dismiss notification/i,
      }),
    );
    expect(
      screen.queryByText(/url copied to clipboard/i),
    ).not.toBeInTheDocument();

    // Navigate away into Settings, then simulate clicking a Windows "Download complete" notification.
    await user.click(screen.getByRole("button", { name: /^settings$/i }));
    expect(
      await screen.findByRole("heading", { name: /^settings$/i }),
    ).toBeInTheDocument();

    act(() => {
      mocks.emitNotificationClick?.({
        downloadId: "dl-toast-1",
        queueId: null,
      });
    });

    // Leaves Settings, opens Inspector for the download, and applies highlight animation to its row.
    const inspector = await screen.findByLabelText("Download inspector");
    expect(within(inspector).getByText("reel-finish.mp4")).toBeInTheDocument();
    const list = within(main).getByRole("listbox", { name: /^downloads$/i });
    const row = within(list).getByRole("option");
    expect(row).toHaveAttribute("data-highlighted", "true");
    expect(row.className).toContain("phier-row-highlight");

    // Clicking a "Queue completed" desktop notification switches directly to that queue view.
    act(() => {
      mocks.emitNotificationClick?.({
        downloadId: null,
        queueId: "q-overnight",
      });
    });
    expect(
      await screen.findByRole("heading", { name: /overnight queue/i }),
    ).toBeInTheDocument();
  });

  it("labels HLS estimated totals with ~ and computes progress from exact fragments until completion", async () => {
    const hlsTransfer = makeRecord({
      id: "dl-hls-1",
      filename: "episode-04.mp4",
      url: "https://cdn.example.net/ep4/master.m3u8",
      kind: "media",
      status: "downloading",
      totalBytes: null,
      downloadedBytes: 0,
      categoryId: "video",
    });
    mocks.listDownloads.mockResolvedValue([hlsTransfer]);

    render(<App />);
    const main = screen.getByRole("main");
    expect(await within(main).findByText("episode-04.mp4")).toBeInTheDocument();

    // Emit HLS estimated progress: 16.4 MB downloaded, ~166.2 MB rolling estimate, exact fragment 40/100 (40.0%).
    act(() => {
      mocks.emit?.({
        type: "progress",
        id: "dl-hls-1",
        downloadedBytes: Math.round(16.4 * 1024 * 1024),
        totalBytes: Math.round(166.2 * 1024 * 1024),
        totalBytesIsEstimate: true,
        fragmentIndex: 40,
        fragmentCount: 100,
        speedBps: Math.round(1.8 * 1024 * 1024),
        etaSeconds: 77,
        segments: [],
      });
    });

    expect(
      await within(main).findByText("16.4 MB / ~166.2 MB"),
    ).toBeInTheDocument();
    expect(within(main).getByText("40.0%")).toBeInTheDocument();

    // On completion, real disk size replaces the estimate without `~`.
    act(() => {
      mocks.emit?.({
        type: "completed",
        download: {
          ...hlsTransfer,
          status: "completed",
          downloadedBytes: Math.round(232.7 * 1024 * 1024),
          totalBytes: Math.round(232.7 * 1024 * 1024),
          finalPath: "C:/Downloads/PhierDL/Video/episode-04.mp4",
          completedAt: "2026-11-28T15:10:00Z",
        },
      });
    });

    expect(
      await within(main).findByText("232.7 MB / 232.7 MB"),
    ).toBeInTheDocument();
    expect(within(main).queryByText(/~/)).not.toBeInTheDocument();
  });

  it("handles staged blob browser handoffs with Save file import and Cancel temp discard", async () => {
    const user = userEvent.setup();
    mocks.discardStagedBlob.mockResolvedValue(undefined);
    mocks.importStagedBlob.mockResolvedValue(
      makeRecord({
        id: "dl-blob-1",
        filename: "messenger-clip.mp4",
        url: "blob:https://www.facebook.com/c9253f1b-7343-4de0-a397-9efe16137c56",
        status: "completed",
        totalBytes: 1_484_376,
        downloadedBytes: 1_484_376,
        finalPath: "C:/Downloads/PhierDL/Video/messenger-clip.mp4",
        categoryId: "video",
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(mocks.subscribeBrowserHandoffs).toHaveBeenCalledTimes(1);
    });

    const blobHandoff: BrowserHandoffEvent = {
      url: "blob:https://www.facebook.com/c9253f1b-7343-4de0-a397-9efe16137c56",
      filename: "messenger-clip.mp4",
      fileSize: 1_484_376,
      mime: "video/mp4",
      referer: "https://www.facebook.com/",
      headers: {},
      expectedChecksum: null,
      queueId: "default",
      source: "blob_intercept",
      isMedia: false,
      stagedFilePath: "C:/Temp/phierdl-staged-blobs/phierdl-blob-1.tmp",
    };

    // 1. Cancel discards the staged temp file.
    act(() => {
      mocks.emitHandoff?.(blobHandoff);
    });
    const firstDialog = await screen.findByRole("dialog");
    const blobSummary = within(firstDialog).getByRole("region", {
      name: /file summary/i,
    });
    expect(
      within(blobSummary).getByText(/captured from browser · instant local save/i),
    ).toBeInTheDocument();
    expect(
      within(blobSummary).queryByRole("radiogroup", {
        name: /download connections/i,
      }),
    ).not.toBeInTheDocument();
    expect(
      within(firstDialog).getByRole("button", { name: /^save file$/i }),
    ).toBeInTheDocument();
    await user.click(
      within(firstDialog).getByRole("button", { name: /^cancel$/i }),
    );
    expect(mocks.discardStagedBlob).toHaveBeenCalledWith(
      "C:/Temp/phierdl-staged-blobs/phierdl-blob-1.tmp",
    );

    // 2. Save file invokes importStagedBlob and adds completed record.
    act(() => {
      mocks.emitHandoff?.(blobHandoff);
    });
    const secondDialog = await screen.findByRole("dialog");
    await user.click(
      within(secondDialog).getByRole("button", { name: /^save file$/i }),
    );
    await waitFor(() => {
      expect(mocks.importStagedBlob).toHaveBeenCalledWith(
        expect.objectContaining({
          sourcePath: "C:/Temp/phierdl-staged-blobs/phierdl-blob-1.tmp",
          filename: "messenger-clip.mp4",
          url: blobHandoff.url,
        }),
      );
    });
    const main = screen.getByRole("main");
    expect(await within(main).findByText("messenger-clip.mp4")).toBeInTheDocument();
  });

  it("shows paused queue badge, Queue paused row state, and one-click Resume queue banner when a paused queue holds queued downloads", async () => {
    const user = userEvent.setup();
    mocks.listQueues.mockResolvedValue([
      { ...DEFAULT_QUEUES[0]!, isPaused: true },
    ]);
    mocks.listDownloads.mockResolvedValue([
      makeRecord({
        id: "dl-stuck-1",
        filename: "PROFESSIONAL HEISTS in GTA 6.mp4",
        url: "https://www.youtube.com/watch?v=Pn-yZOVXRKI",
        status: "queued",
        queueId: "default",
        kind: "media",
        totalBytes: null,
        downloadedBytes: 0,
      }),
    ]);

    render(<App />);
    const banner = await screen.findByRole("status", {
      name: /default queue paused/i,
    });
    expect(banner).toHaveTextContent(/default queue is paused/i);
    expect(banner).toHaveTextContent(/1 download waiting/i);
    expect(screen.getByText("Queue paused")).toBeInTheDocument();

    const sidebar = screen.getByRole("navigation", {
      name: /download navigation/i,
    });
    expect(within(sidebar).getByText("Paused")).toBeInTheDocument();

    await user.click(
      within(banner).getByRole("button", { name: /resume queue/i }),
    );
    expect(mocks.startQueue).toHaveBeenCalledWith("default");

    act(() => {
      mocks.emit?.({
        type: "queue_updated",
        queue: { ...DEFAULT_QUEUES[0]!, isPaused: false },
      });
    });
    expect(
      screen.queryByRole("status", { name: /default queue paused/i }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByText("Queued"),
    ).toBeInTheDocument();
  });

  it("shows in-app update banner on startup and guards restart while downloads are active", async () => {
    const user = userEvent.setup();
    mocks.checkForUpdate.mockResolvedValue({
      currentVersion: "1.0.0",
      version: "1.1.0",
      date: "2026-12-02T00:00:00Z",
      body: "Bug fixes and faster stream probing.",
    });
    mocks.listDownloads.mockResolvedValue([
      makeRecord({
        id: "active-1",
        filename: "archive.tar.gz",
        status: "downloading",
        downloadedBytes: 512,
        totalBytes: 2048,
      }),
    ]);

    render(<App />);
    const banner = await screen.findByRole("status", {
      name: /application update available/i,
    });
    expect(banner).toHaveTextContent(/PhierDL v1\.1\.0 available/i);

    await user.click(
      within(banner).getByRole("button", { name: /update & restart/i }),
    );
    expect(mocks.installUpdate).not.toHaveBeenCalled();
    expect(banner).toHaveTextContent(/1 active download\. restart now\?/i);

    await user.click(
      within(banner).getByRole("button", { name: /confirm restart/i }),
    );
    expect(mocks.installUpdate).toHaveBeenCalledTimes(1);
  });

  it("installs missing managed deno runtime alongside yt-dlp via Install all in Settings", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /^settings$/i }));
    await user.click(screen.getByRole("tab", { name: /^media tools$/i }));
    const mediaSection = await screen.findByRole("region", {
      name: /media tools/i,
    });
    expect(within(mediaSection).getByText("deno")).toBeInTheDocument();

    await user.click(
      within(mediaSection).getByRole("button", { name: /install all/i }),
    );
    await waitFor(() => {
      expect(mocks.installMediaTool).toHaveBeenCalledWith("yt_dlp");
      expect(mocks.installMediaTool).toHaveBeenCalledWith("deno");
    });
  });

  it("supports picking a .torrent file with per-file selection, Torrent kind filter, and Stop seeding", async () => {
    const user = userEvent.setup();
    const seedingTorrent = makeRecord({
      id: "tor-1",
      kind: "torrent",
      url: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
      filename: "ubuntu-24.04.iso",
      status: "seeding",
      downloadedBytes: 1536,
      totalBytes: 1536,
      torrentInfo: {
        infoHash: "0123456789abcdef0123456789abcdef01234567",
        uploadedBytes: 768,
        uploadSpeedBps: 51200,
        peersConnected: 4,
        seedersConnected: 2,
        peersSeen: 10,
        shareRatio: 0.5,
        isPrivate: false,
        files: [
          {
            index: 0,
            path: "ubuntu-24.04.iso",
            length: 1536,
            downloadedBytes: 1536,
            selected: true,
          },
          {
            index: 1,
            path: "SHA256SUMS",
            length: 512,
            downloadedBytes: 0,
            selected: false,
          },
        ],
      },
    });
    const httpItem = makeRecord({
      id: "http-1",
      kind: "http",
      filename: "notes.pdf",
      status: "completed",
    });
    mocks.listDownloads.mockResolvedValue([seedingTorrent, httpItem]);
    mocks.pickTorrentFile.mockResolvedValue({
      url: null,
      torrentBytesB64: "ZDE6YQ==",
      filename: "ubuntu-24.04.torrent",
    });
    mocks.addDownload.mockResolvedValue(
      makeRecord({
        id: "tor-2",
        kind: "torrent",
        filename: "ubuntu-24.04.iso",
        status: "queued",
      }),
    );
    mocks.stopSeeding.mockResolvedValue({
      ...seedingTorrent,
      status: "completed",
    });

    render(<App />);

    // Filter to Torrent kind only.
    const torrentPill = await screen.findByRole("radio", {
      name: /^torrent$/i,
    });
    await user.click(torrentPill);
    expect(screen.getByText("ubuntu-24.04.iso")).toBeInTheDocument();
    expect(screen.queryByText("notes.pdf")).not.toBeInTheDocument();

    // Stop seeding directly from the row action.
    await user.click(
      screen.getByRole("button", { name: /stop seeding ubuntu-24\.04\.iso/i }),
    );
    expect(mocks.stopSeeding).toHaveBeenCalledWith("tor-1");

    // Open Add Download dialog, pick a local .torrent file, deselect second file, and submit.
    await user.click(screen.getByRole("button", { name: /new download/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /open \.torrent file/i }),
    );
    const secondFileCheckbox = await within(dialog).findByRole("checkbox", {
      name: /sha256sums/i,
    });
    await user.click(secondFileCheckbox);
    await user.click(
      within(dialog).getByRole("button", { name: /^download$/i }),
    );

    await waitFor(() => {
      expect(mocks.addDownload).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "torrent",
          torrentBytesB64: "ZDE6YQ==",
          torrentSelectedFiles: [0],
        }),
      );
    });
  });

  it("saves Torrents settings and registers magnet/.torrent associations", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /^settings$/i }));
    await user.click(screen.getByRole("tab", { name: /^bittorrent$/i }));
    const torrentsSection = await screen.findByRole("region", {
      name: /torrents/i,
    });
    const seedCheckbox = within(torrentsSection).getByRole("checkbox", {
      name: /continue seeding after download completes/i,
    });
    expect(seedCheckbox).not.toBeChecked();
    await user.click(seedCheckbox);

    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          torrentSeedOnComplete: true,
        }),
      );
    });

    await user.click(
      within(torrentsSection).getByRole("button", {
        name: /register magnet: & \.torrent handler/i,
      }),
    );
    expect(mocks.registerTorrentAssociations).toHaveBeenCalledTimes(1);
  });

  it("treats extensionless .torrent browser handoffs as torrents with browser headers and hides Probe as media", async () => {
    mocks.probeTorrent.mockResolvedValue({
      infoHash: "0615c439f33d1156f7bd129f18887678f09128a5",
      name: "Demo Movie (2026) [1080p]",
      totalBytes: 1_750_000_000,
      isPrivate: false,
      trackers: ["udp://tracker.opentrackr.org:1337"],
      files: [
        {
          index: 0,
          path: "Demo.Movie.2026.1080p.mp4",
          length: 1_750_000_000,
          downloadedBytes: 0,
          selected: true,
        },
      ],
      torrentBytesB64: "ZDE6YQ==",
    });

    render(<App />);
    await waitFor(() => expect(mocks.emitHandoff).not.toBeNull());

    act(() => {
      mocks.emitHandoff?.({
        url: "https://yts.pw/torrent/download/0615C439F33D1156F7BD129F18887678F09128A5",
        filename: "Demo Movie (2026) [1080p].torrent",
        fileSize: null,
        mime: "application/octet-stream",
        referer: "https://yts.pw/movies/demo-2026",
        headers: {
          Referer: "https://yts.pw/movies/demo-2026",
          Cookie: "cf=ok",
        },
        expectedChecksum: null,
        queueId: "default",
        source: "browser",
      });
    });

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /add torrent/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /probe as media/i }),
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(mocks.probeTorrent).toHaveBeenCalledWith(
        "https://yts.pw/torrent/download/0615C439F33D1156F7BD129F18887678F09128A5",
        null,
        {
          Referer: "https://yts.pw/movies/demo-2026",
          Cookie: "cf=ok",
        },
      );
    });
    expect(
      await within(dialog).findByText("Demo.Movie.2026.1080p.mp4"),
    ).toBeInTheDocument();
  });

  it("previews primary-file Category and dedicated subfolder for multi-file torrents and updates live on checkbox toggle", async () => {
    const user = userEvent.setup();
    mocks.pickTorrentFile.mockResolvedValue({
      url: null,
      torrentBytesB64: "ZDE6YQ==",
      filename: "PAW.Patrol.2026.torrent",
    });
    mocks.probeTorrent.mockResolvedValue({
      infoHash: "0615c439f33d1156f7bd129f18887678f09128a5",
      name: "PAW Patrol The Dino Movie (2026)",
      totalBytes: 1_700_038_848,
      isPrivate: false,
      trackers: ["udp://tracker.opentrackr.org:1337"],
      files: [
        {
          index: 0,
          path: "YTSProxies.com.txt",
          length: 848,
          downloadedBytes: 0,
          selected: true,
        },
        {
          index: 1,
          path: "PAW.Patrol.2026.1080p.mp4",
          length: 1_700_000_000,
          downloadedBytes: 0,
          selected: true,
        },
      ],
      torrentBytesB64: "ZDE6YQ==",
    });

    render(<App />);
    await user.click(screen.getByRole("button", { name: /new download/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /open \.torrent file/i }),
    );

    const preview = await within(dialog).findByTestId("torrent-save-preview");
    expect(preview).toHaveTextContent(
      "Save to C:/Downloads/Video/PAW Patrol The Dino Movie (2026)",
    );

    // Unchecking the .mp4 leaves only the .txt selected -> preview switches to Documents.
    const videoCheckbox = within(dialog).getByRole("checkbox", {
      name: /paw\.patrol\.2026\.1080p\.mp4/i,
    });
    await user.click(videoCheckbox);
    expect(preview).toHaveTextContent(
      "Save to C:/Downloads/Documents/PAW Patrol The Dino Movie (2026)",
    );
  });

  it("opens the proactive update dialog on startup and lets the user defer via Later or install", async () => {
    const user = userEvent.setup();
    mocks.checkForUpdate.mockResolvedValue({
      currentVersion: "1.2.2",
      version: "1.2.3",
      date: "2026-12-06T00:00:00Z",
      body: "Proactive update popup and focus polling.",
    });

    render(<App />);
    const dialog = await screen.findByRole("dialog", {
      name: /phierdl v1\.2\.3 available/i,
    });
    expect(dialog).toHaveTextContent(/Installed: v1\.2\.2/i);
    expect(dialog).toHaveTextContent(/Proactive update popup/i);

    await user.click(within(dialog).getByRole("button", { name: /^later$/i }));
    expect(
      screen.queryByRole("dialog", { name: /phierdl v1\.2\.3 available/i }),
    ).not.toBeInTheDocument();

    // Top banner stays visible after dismissing the modal.
    expect(
      screen.getByRole("status", { name: /application update available/i }),
    ).toBeInTheDocument();
  });

  it("re-checks for updates on window focus after throttle window and pops up the dialog", async () => {
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    mocks.checkForUpdate.mockResolvedValueOnce(null).mockResolvedValueOnce({
      currentVersion: "1.2.2",
      version: "1.2.3",
      date: "2026-12-06T00:00:00Z",
      body: "Released while app stayed open.",
    });

    try {
      render(<App />);
      await waitFor(() => {
        expect(mocks.checkForUpdate).toHaveBeenCalledTimes(1);
      });

      // Immediate focus (< 10 min) is throttled and does not re-check.
      now += 2 * 60 * 1000;
      window.dispatchEvent(new Event("focus"));
      expect(mocks.checkForUpdate).toHaveBeenCalledTimes(1);

      // Focus after >= 10 min re-checks and opens the Update Available popup automatically.
      now += 9 * 60 * 1000;
      window.dispatchEvent(new Event("focus"));

      const dialog = await screen.findByRole("dialog", {
        name: /phierdl v1\.2\.3 available/i,
      });
      expect(mocks.checkForUpdate).toHaveBeenCalledTimes(2);
      expect(dialog).toHaveTextContent(/Released while app stayed open\./i);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("shows Up to date badges instead of Update buttons when media tools match upstream, and surfaces real updates", async () => {
    const user = userEvent.setup();
    mocks.checkMediaToolsUpdates.mockResolvedValue({
      managedBinDir: "C:/Users/Test/AppData/Local/PhierDL/bin",
      ytDlp: {
        tool: "yt_dlp",
        installed: true,
        source: "managed",
        path: "C:/Users/Test/AppData/Local/PhierDL/bin/yt-dlp.exe",
        version: "2026.12.12",
        latestVersion: "2026.12.20",
        updateAvailable: true,
      },
      ffmpeg: {
        tool: "ffmpeg",
        installed: true,
        source: "managed",
        path: "C:/Users/Test/AppData/Local/PhierDL/bin/ffmpeg.exe",
        version: "9.1-essentials_build-www.gyan.dev",
        latestVersion: "9.1",
        updateAvailable: false,
      },
      deno: {
        tool: "deno",
        installed: true,
        source: "managed",
        path: "C:/Users/Test/AppData/Local/PhierDL/bin/deno.exe",
        version: "2.9.9",
        latestVersion: "2.9.9",
        updateAvailable: false,
      },
    });

    render(<App />);
    await user.click(await screen.findByRole("button", { name: /^settings$/i }));
    await user.click(screen.getByRole("tab", { name: /^media tools$/i }));

    const mediaSection = await screen.findByRole("region", {
      name: /media tools/i,
    });
    await waitFor(() => {
      expect(mocks.checkMediaToolsUpdates).toHaveBeenCalledTimes(1);
    });

    expect(within(mediaSection).getAllByText(/up to date/i)).toHaveLength(2);
    expect(
      within(mediaSection).getByRole("button", { name: /update to 2026\.12\.20/i }),
    ).toBeInTheDocument();
    expect(
      within(mediaSection).queryByRole("button", { name: /update ffmpeg/i }),
    ).not.toBeInTheDocument();
    expect(
      within(mediaSection).queryByRole("button", { name: /update deno/i }),
    ).not.toBeInTheDocument();
  });
});
