import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { DownloadRecord, EngineEvent } from "./types/download";

const mocks = vi.hoisted(() => ({
  listDownloads: vi.fn(),
  addDownload: vi.fn(),
  getDefaultDownloadDir: vi.fn(),
  subscribeEngineEvents: vi.fn(),
  emit: null as ((event: EngineEvent) => void) | null,
}));

vi.mock("./lib/ipc", () => ({
  listDownloads: mocks.listDownloads,
  addDownload: mocks.addDownload,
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
    totalBytes: 1024 * 1024,
    downloadedBytes: 0,
    speedBps: 0,
    etaSeconds: null,
    status: "queued",
    errorMessage: null,
    etag: null,
    lastModified: null,
    acceptsRanges: false,
    queueId: "default",
    headers: {},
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
    mocks.subscribeEngineEvents.mockImplementation(
      async (handler: (event: EngineEvent) => void) => {
        mocks.emit = handler;
        return () => {
          mocks.emit = null;
        };
      },
    );
  });

  it("lets a user add a download and renders live progress until completion", async () => {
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
      });
    });

    expect(await screen.findByText("release.tar.gz")).toBeInTheDocument();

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
        downloadedBytes: 512 * 1024,
        totalBytes: 1024 * 1024,
        speedBps: 256 * 1024,
        etaSeconds: 2,
      });
    });

    expect(await screen.findByText("50.0%")).toBeInTheDocument();
    expect(screen.getAllByText("256.0 KB/s").length).toBeGreaterThanOrEqual(1);

    act(() => {
      mocks.emit?.({
        type: "completed",
        download: makeRecord({
          status: "completed",
          downloadedBytes: 1024 * 1024,
          totalBytes: 1024 * 1024,
          speedBps: 0,
          etaSeconds: 0,
          finalPath: "C:/Downloads/release.tar.gz",
          completedAt: "2026-11-26T00:00:05Z",
        }),
      });
    });

    const main = screen.getByRole("main");
    expect(await within(main).findByText("100.0%")).toBeInTheDocument();
    expect(within(main).getByText("Completed")).toBeInTheDocument();
  });

  it("filters downloads by status in the sidebar", async () => {
    const user = userEvent.setup();
    mocks.listDownloads.mockResolvedValue([
      makeRecord({ id: "a", filename: "done.zip", status: "completed" }),
      makeRecord({
        id: "b",
        filename: "broken.iso",
        status: "failed",
        errorMessage: "server returned HTTP 404",
      }),
    ]);

    render(<App />);

    expect(await screen.findByText("done.zip")).toBeInTheDocument();
    expect(screen.getByText("broken.iso")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^failed/i }));

    expect(screen.queryByText("done.zip")).not.toBeInTheDocument();
    expect(screen.getByText("broken.iso")).toBeInTheDocument();
    expect(screen.getByText(/HTTP 404/i)).toBeInTheDocument();
  });
});
