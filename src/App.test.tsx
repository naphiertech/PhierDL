import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { DownloadRecord, EngineEvent } from "./types/download";

const mocks = vi.hoisted(() => ({
  listDownloads: vi.fn(),
  addDownload: vi.fn(),
  pauseDownload: vi.fn(),
  resumeDownload: vi.fn(),
  cancelDownload: vi.fn(),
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
  subscribeEngineEvents: vi.fn(),
  emit: null as ((event: EngineEvent) => void) | null,
}));

vi.mock("./lib/ipc", () => ({
  listDownloads: mocks.listDownloads,
  addDownload: mocks.addDownload,
  pauseDownload: mocks.pauseDownload,
  resumeDownload: mocks.resumeDownload,
  cancelDownload: mocks.cancelDownload,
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
  subscribeEngineEvents: mocks.subscribeEngineEvents,
}));

function makeRecord(overrides: Partial<DownloadRecord> = {}): DownloadRecord {
  return {
    id: "dl-1",
    url: "https://example.com/release.tar.gz",
    finalUrl: null,
    filename: "release.tar.gz",
    destinationDir: "C:/Downloads",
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
    createdAt: "2026-11-26T00:00:00Z",
    updatedAt: "2026-11-26T00:00:00Z",
    completedAt: null,
    ...overrides,
  };
}

describe("PhierDL App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.emit = null;
    mocks.listDownloads.mockResolvedValue([]);
    mocks.getDefaultDownloadDir.mockResolvedValue("C:/Downloads");
    mocks.getGlobalSpeedLimit.mockResolvedValue({
      enabled: false,
      limitBps: 0,
    });
    mocks.setGlobalSpeedLimit.mockImplementation(
      async (enabled: boolean, limitBps: number) => ({ enabled, limitBps }),
    );
    mocks.subscribeEngineEvents.mockImplementation(
      async (handler: (event: EngineEvent) => void) => {
        mocks.emit = handler;
        return () => {
          mocks.emit = null;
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
        destinationDir: "C:/Downloads",
        headers: {},
        maxConnections: 8,
        speedLimitBps: null,
        expectedChecksum: null,
      });
    });

    const main = screen.getByRole("main");
    expect(await within(main).findByText("release.tar.gz")).toBeInTheDocument();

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
          finalPath: "C:/Downloads/release.tar.gz",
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

    // Pause, resume, and cancel controls on active transfer.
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

    // Toggle global speed limit in toolbar.
    const limitInput = await screen.findByLabelText(/global speed limit in kb\/s/i);
    await user.clear(limitInput);
    await user.type(limitInput, "250");
    await user.click(
      screen.getByRole("button", { name: /toggle global speed limit/i }),
    );
    expect(mocks.setGlobalSpeedLimit).toHaveBeenCalledWith(true, 250 * 1024);

    // Open expired download in Inspector and refresh its URL.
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

    // Apply per-download speed limit in Inspector.
    const perDlInput = within(inspector).getByLabelText(
      /per-download speed limit/i,
    );
    await user.type(perDlInput, "500");
    await user.click(within(inspector).getByRole("button", { name: /^apply$/i }));
    expect(mocks.setDownloadSpeedLimit).toHaveBeenCalledWith(
      "dl-exp",
      500 * 1024,
    );

    // Switch to completed download and run on-demand checksum verification (Verified + Mismatch).
    await user.click(screen.getByText("ubuntu.iso"));
    const expectedInput = within(inspector).getByLabelText(/expected digest/i);
    await user.type(expectedInput, "a".repeat(64));
    await user.click(within(inspector).getByRole("button", { name: /^verify$/i }));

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
    await user.click(within(inspector).getByRole("button", { name: /^verify$/i }));
    expect(await within(inspector).findByText("Mismatch")).toBeInTheDocument();
  });
});
