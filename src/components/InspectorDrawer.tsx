import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

import { formatBytes, formatSpeed } from "../lib/format";
import { parseHeaderLines } from "../lib/headers";
import type {
  ChecksumAlgorithm,
  DownloadRecord,
  QueueRecord,
  RefreshLinkRequest,
} from "../types/download";

interface InspectorDrawerProps {
  download: DownloadRecord;
  queues: QueueRecord[];
  onClose: () => void;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onStopSeeding?: (id: string) => Promise<void>;
  onUpdateTorrentFiles?: (id: string, selectedIndices: number[]) => Promise<void>;
  onCancel: (id: string, deletePart: boolean) => Promise<void>;
  onRetry: (id: string) => Promise<void>;
  onRestart: (id: string) => Promise<void>;
  onRefreshLink: (id: string, req: RefreshLinkRequest) => Promise<void>;
  onSetSpeedLimit: (id: string, limitBps: number | null) => Promise<void>;
  onMoveToQueue: (id: string, queueId: string) => Promise<void>;
  onVerifyChecksum: (
    id: string,
    algo: ChecksumAlgorithm | null,
    expectedHex: string | null,
  ) => Promise<void>;
  onOpenFile: (path: string) => Promise<void>;
  onRevealFile: (path: string) => Promise<void>;
  onCopyUrl: (url: string) => Promise<void>;
  onRequestRemove: (item: DownloadRecord) => void;
}

const INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";
const TEXTAREA_CLASS =
  "w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";
const GHOST_BTN =
  "phier-press inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]";

export function InspectorDrawer({
  download,
  queues,
  onClose,
  onPause,
  onResume,
  onStopSeeding,
  onUpdateTorrentFiles,
  onCancel,
  onRetry,
  onRestart,
  onRefreshLink,
  onSetSpeedLimit,
  onMoveToQueue,
  onVerifyChecksum,
  onOpenFile,
  onRevealFile,
  onCopyUrl,
  onRequestRemove,
}: InspectorDrawerProps) {
  const [deletePartOnCancel, setDeletePartOnCancel] = useState(true);
  const [speedCapKb, setSpeedCapKb] = useState(() =>
    download.speedLimitBps
      ? String(Math.round(download.speedLimitBps / 1024))
      : "",
  );
  const [refreshUrl, setRefreshUrl] = useState(download.url);
  const [refreshHeaders, setRefreshHeaders] = useState("");
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const [checksumAlgo, setChecksumAlgo] = useState<ChecksumAlgorithm | "auto">(
    "auto",
  );
  const [expectedHash, setExpectedHash] = useState(
    download.expectedChecksumHex ?? "",
  );
  const [checksumError, setChecksumError] = useState<string | null>(null);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRefreshUrl(download.url);
    setRefreshHeaders("");
    setRefreshError(null);
    setChecksumAlgo("auto");
    setChecksumError(null);
    setCopiedDigest(false);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [download.id]);

  useEffect(() => {
    setSpeedCapKb(
      download.speedLimitBps
        ? String(Math.round(download.speedLimitBps / 1024))
        : "",
    );
  }, [download.id, download.speedLimitBps]);

  useEffect(() => {
    setExpectedHash(download.expectedChecksumHex ?? "");
  }, [download.id, download.expectedChecksumHex]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const sortedSegments = [...download.segments].sort(
    (a, b) => a.startByte - b.startByte,
  );
  const totalBytes = download.totalBytes ?? 0;

  async function handleSpeedSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kb = Number.parseInt(speedCapKb, 10);
    await onSetSpeedLimit(
      download.id,
      Number.isFinite(kb) && kb > 0 ? kb * 1024 : null,
    );
  }

  async function handleRefreshSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRefreshError(null);
    try {
      const headers = parseHeaderLines(refreshHeaders);
      await onRefreshLink(download.id, {
        url: refreshUrl.trim(),
        headers,
      });
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleChecksumSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecksumError(null);
    const trimmed = expectedHash.trim();
    const resolvedAlgo: ChecksumAlgorithm | null =
      checksumAlgo === "auto"
        ? trimmed
          ? null
          : (download.computedChecksumAlgo ?? "sha256")
        : checksumAlgo;
    try {
      await onVerifyChecksum(
        download.id,
        resolvedAlgo,
        trimmed ? trimmed : null,
      );
    } catch (err) {
      setChecksumError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCopyDigest() {
    if (!download.computedChecksumHex) return;
    try {
      await navigator.clipboard.writeText(download.computedChecksumHex);
      setCopiedDigest(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedDigest(false);
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      // Clipboard API unavailable in headless test env.
    }
  }

  const isActiveTransfer =
    download.status === "downloading" ||
    download.status === "seeding" ||
    download.status === "probing" ||
    download.status === "verifying" ||
    download.status === "queued";

  const canPause =
    download.status === "downloading" ||
    download.status === "seeding" ||
    download.status === "probing" ||
    download.status === "queued";

  async function handleToggleTorrentFile(fileIndex: number) {
    if (!onUpdateTorrentFiles || !download.torrentInfo) return;
    const files = download.torrentInfo.files;
    const nextIndices = files
      .filter((f) => (f.index === fileIndex ? !f.selected : f.selected))
      .map((f) => f.index);
    if (nextIndices.length === 0) return;
    await onUpdateTorrentFiles(download.id, nextIndices);
  }

  return (
    <aside
      aria-label="Download inspector"
      className="phier-drawer-enter flex w-80 shrink-0 flex-col border-l border-[var(--color-hairline)] bg-[var(--color-surface)] xl:w-96"
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-hairline)] px-4">
        <div className="min-w-0">
          <p className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
            Inspector
          </p>
          <p
            className="truncate text-[14px] font-medium text-[var(--color-ink)]"
            title={download.filename}
          >
            {download.filename}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>

      <div
        key={download.id}
        className="phier-scroll phier-view-enter flex-1 space-y-6 overflow-y-auto p-4"
      >
        {download.status === "failed" && download.errorMessage ? (
          <section
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
          >
            <p className="text-[14px] font-medium text-[var(--color-error)]">
              Transfer failed
            </p>
            <p className="mt-1 text-[12px] text-[var(--color-body)]">
              {download.errorMessage}
            </p>
          </section>
        ) : null}

        {download.status === "completed" && download.fileMissing ? (
          <section
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
          >
            <p className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--color-error)]">
              <AlertTriangle size={16} strokeWidth={1.5} />
              <span>File missing on disk</span>
            </p>
            <p className="mt-1 text-[12px] text-[var(--color-body)]">
              This file was moved or deleted externally. You can restart the
              download or remove it from history.
            </p>
          </section>
        ) : null}

        {/* Signature visual anchor: hairline-segmented live chunk progress bar (HTTP) or single-bar media transfer */}
        {download.kind === "torrent" ? (
          <section aria-label="Torrent swarm" className="space-y-4">
            <div>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 className="font-mono-tabular shrink-0 text-[12px] font-medium uppercase text-[var(--color-mute)]">
                  BitTorrent
                </h2>
                <span className="font-mono-tabular truncate text-[12px] text-[var(--color-body)]">
                  {download.torrentInfo?.isPrivate ? "Private" : "DHT · PEX"}
                </span>
              </div>

              <div
                data-testid="torrent-progress-bar"
                className="h-2 w-full overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-inset)]"
              >
                <div
                  className="h-full transition-[width] duration-150"
                  style={{
                    width:
                      download.status === "completed" ||
                      download.status === "seeding"
                        ? "100%"
                        : totalBytes > 0
                          ? `${Math.min(100, (download.downloadedBytes / totalBytes) * 100)}%`
                          : "0%",
                    backgroundColor: isActiveTransfer
                      ? "var(--color-accent)"
                      : "var(--color-ink)",
                  }}
                />
              </div>

              <div className="font-mono-tabular mt-2 flex items-center justify-between gap-2 text-[12px] text-[var(--color-mute)]">
                <span className="truncate">
                  {formatBytes(download.downloadedBytes)}
                  {totalBytes > 0 ? ` / ${formatBytes(totalBytes)}` : ""}
                </span>
                <span className="shrink-0">
                  {download.status === "downloading"
                    ? `↓ ${formatSpeed(download.speedBps)}`
                    : download.status === "seeding" && download.torrentInfo
                      ? `↑ ${formatSpeed(download.torrentInfo.uploadSpeedBps)}`
                      : download.status}
                </span>
              </div>
            </div>

            {download.torrentInfo ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2.5">
                  <p className="font-mono-tabular text-[10px] uppercase text-[var(--color-mute)]">
                    Peers / Seeds
                  </p>
                  <p className="font-mono-tabular mt-0.5 text-[13px] font-medium text-[var(--color-ink)]">
                    {download.torrentInfo.peersConnected} ({download.torrentInfo.seedersConnected} seeds)
                  </p>
                </div>
                <div className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2.5">
                  <p className="font-mono-tabular text-[10px] uppercase text-[var(--color-mute)]">
                    Uploaded · Ratio
                  </p>
                  <p className="font-mono-tabular mt-0.5 text-[13px] font-medium text-[var(--color-ink)]">
                    {formatBytes(download.torrentInfo.uploadedBytes)} ·{" "}
                    {download.torrentInfo.shareRatio.toFixed(2)}×
                  </p>
                </div>
              </div>
            ) : null}

            {download.status === "seeding" && onStopSeeding ? (
              <button
                type="button"
                onClick={() => void onStopSeeding(download.id)}
                className={GHOST_BTN}
              >
                Stop seeding
              </button>
            ) : null}

            {download.torrentInfo && download.torrentInfo.files.length > 0 ? (
              <div>
                <div className="mb-2 flex items-baseline justify-between">
                  <h3 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                    Torrent files ({download.torrentInfo.files.filter((f) => f.selected).length}/{download.torrentInfo.files.length})
                  </h3>
                </div>
                <ul className="phier-scroll max-h-56 divide-y divide-[var(--color-hairline)] overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)]">
                  {download.torrentInfo.files.map((file) => {
                    const selectedCount =
                      download.torrentInfo?.files.filter((f) => f.selected)
                        .length ?? 0;
                    const disableUncheck = file.selected && selectedCount <= 1;
                    return (
                      <li
                        key={file.index}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[12px]"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={file.selected}
                            disabled={disableUncheck || !onUpdateTorrentFiles}
                            onChange={() =>
                              void handleToggleTorrentFile(file.index)
                            }
                            className="h-3.5 w-3.5 shrink-0 accent-[var(--color-accent)]"
                          />
                          <span
                            className="truncate text-[var(--color-ink)]"
                            title={file.path}
                          >
                            {file.path}
                          </span>
                        </label>
                        <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--color-mute)]">
                          {formatBytes(file.downloadedBytes)} /{" "}
                          {formatBytes(file.length)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </section>
        ) : download.kind === "media" ? (
          <section aria-label="Media transfer">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="font-mono-tabular shrink-0 text-[12px] font-medium uppercase text-[var(--color-mute)]">
                Media transfer
              </h2>
              <span className="font-mono-tabular truncate text-[12px] text-[var(--color-body)]">
                {download.mediaFormatLabel ?? "Best Video (MP4)"}
                {download.mediaPlaylist ? " · Playlist" : ""}
              </span>
            </div>

            <div
              data-testid="media-progress-bar"
              className="h-2 w-full overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-inset)]"
            >
              <div
                className="h-full transition-[width] duration-150"
                style={{
                  width:
                    download.status === "completed"
                      ? "100%"
                      : download.fragmentCount &&
                          download.fragmentCount > 0 &&
                          download.fragmentIndex != null
                        ? `${Math.min(100, Math.max(0, (download.fragmentIndex / download.fragmentCount) * 100))}%`
                        : totalBytes > 0
                          ? `${Math.min(100, (download.downloadedBytes / totalBytes) * 100)}%`
                          : "0%",
                  backgroundColor: isActiveTransfer
                    ? "var(--color-accent)"
                    : "var(--color-ink)",
                }}
              />
            </div>

            <div className="font-mono-tabular mt-2 flex items-center justify-between gap-2 text-[12px] text-[var(--color-mute)]">
              <span className="truncate">
                {formatBytes(download.downloadedBytes)}
                {totalBytes > 0
                  ? ` / ${download.totalBytesIsEstimate && download.status !== "completed" ? "~" : ""}${formatBytes(totalBytes)}`
                  : ""}
                {download.status !== "completed" &&
                download.fragmentCount &&
                download.fragmentCount > 0 &&
                download.fragmentIndex != null
                  ? ` · seg ${download.fragmentIndex}/${download.fragmentCount}`
                  : ""}
              </span>
              <span className="shrink-0">
                {download.status === "downloading"
                  ? formatSpeed(download.speedBps)
                  : download.status}
              </span>
            </div>
          </section>
        ) : (
          <section aria-label="Segments">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                Segments
              </h2>
              <span className="text-[12px] text-[var(--color-body)]">
                {sortedSegments.length > 0
                  ? `${sortedSegments.length} chunks`
                  : "Single stream"}
              </span>
            </div>

            <div
              data-testid="segment-progress-bar"
              className="flex h-3 w-full gap-px overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-hairline)] p-px"
            >
              {sortedSegments.length > 0 && totalBytes > 0 ? (
                sortedSegments.map((seg) => {
                  const segSize = Math.max(1, seg.endByte - seg.startByte + 1);
                  const segDone = Math.max(
                    0,
                    Math.min(segSize, seg.currentByte - seg.startByte),
                  );
                  const fillPct = (segDone / segSize) * 100;
                  const widthPct = (segSize / totalBytes) * 100;

                  return (
                    <div
                      key={seg.indexNum}
                      data-testid={`segment-cell-${seg.indexNum}`}
                      style={{ width: `${widthPct}%` }}
                      className="h-full overflow-hidden bg-[var(--color-inset)]"
                    >
                      <div
                        className="h-full transition-[width] duration-150"
                        style={{
                          width: `${fillPct}%`,
                          backgroundColor:
                            seg.status === "failed"
                              ? "var(--color-error)"
                              : isActiveTransfer
                                ? "var(--color-accent)"
                                : "var(--color-ink)",
                        }}
                      />
                    </div>
                  );
                })
              ) : (
                <div className="h-full w-full bg-[var(--color-inset)]">
                  <div
                    className="h-full transition-[width] duration-150"
                    style={{
                      width:
                        download.status === "completed"
                          ? "100%"
                          : totalBytes > 0
                            ? `${Math.min(100, (download.downloadedBytes / totalBytes) * 100)}%`
                            : "0%",
                      backgroundColor: isActiveTransfer
                        ? "var(--color-accent)"
                        : "var(--color-ink)",
                    }}
                  />
                </div>
              )}
            </div>

            {sortedSegments.length > 0 ? (
              <div className="phier-scroll mt-3 overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--color-hairline)]">
                <table className="font-mono-tabular w-full whitespace-nowrap text-left text-[12px]">
                  <thead className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-mute)]">
                    <tr>
                      <th className="px-2 py-1 font-medium">#</th>
                      <th className="px-2 py-1 font-medium">Range</th>
                      <th className="px-2 py-1 text-right font-medium">Speed</th>
                      <th className="px-2 py-1 text-right font-medium">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-hairline)]">
                    {sortedSegments.map((seg) => (
                      <tr key={seg.indexNum}>
                        <td className="px-2 py-1 text-[var(--color-mute)]">
                          {seg.indexNum}
                        </td>
                        <td className="px-2 py-1 text-[var(--color-body)]">
                          {formatBytes(seg.startByte)}–
                          {formatBytes(seg.endByte + 1)}
                        </td>
                        <td className="px-2 py-1 text-right text-[var(--color-ink)]">
                          {seg.status === "active"
                            ? formatSpeed(seg.speedBps)
                            : "--"}
                        </td>
                        <td className="px-2 py-1 text-right text-[var(--color-mute)]">
                          {seg.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        )}

        {/* Expired-link refresh flow */}
        {download.status === "needs_refresh" ? (
          <section
            aria-label="Refresh expired link"
            className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
          >
            <h2 className="text-[14px] font-medium text-[var(--color-error)]">
              Link expired — refresh to resume
            </h2>
            <p className="mt-1 text-[12px] text-[var(--color-body)]">
              Existing bytes ({formatBytes(download.downloadedBytes)}) are
              preserved. Paste a fresh URL or headers below.
            </p>
            <form onSubmit={handleRefreshSubmit} className="mt-3 space-y-3">
              <div>
                <label
                  htmlFor="refresh-url"
                  className="mb-1 block text-[12px] font-medium text-[var(--color-ink)]"
                >
                  New URL
                </label>
                <input
                  id="refresh-url"
                  type="url"
                  required
                  value={refreshUrl}
                  onChange={(e) => setRefreshUrl(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="refresh-headers"
                  className="mb-1 block text-[12px] font-medium text-[var(--color-ink)]"
                >
                  Updated headers (optional)
                </label>
                <textarea
                  id="refresh-headers"
                  rows={2}
                  value={refreshHeaders}
                  onChange={(e) => setRefreshHeaders(e.target.value)}
                  placeholder="Authorization: Bearer ..."
                  className={`font-mono-tabular ${TEXTAREA_CLASS}`}
                />
              </div>
              {refreshError ? (
                <p
                  role="alert"
                  className="text-[12px] text-[var(--color-error)]"
                >
                  {refreshError}
                </p>
              ) : null}
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
              >
                <RefreshCw size={16} strokeWidth={1.5} />
                <span>Refresh and resume</span>
              </button>
            </form>
          </section>
        ) : null}

        {/* Transfer controls */}
        <section aria-label="Transfer controls" className="space-y-3">
          <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
            Controls
          </h2>
          <div className="flex flex-wrap gap-2">
            {canPause ? (
              <button
                type="button"
                onClick={() => void onPause(download.id)}
                className={GHOST_BTN}
              >
                <Pause size={16} strokeWidth={1.5} />
                <span>Pause</span>
              </button>
            ) : null}
            {download.status === "paused" ? (
              <button
                type="button"
                onClick={() => void onResume(download.id)}
                className={GHOST_BTN}
              >
                <Play size={16} strokeWidth={1.5} />
                <span>Resume</span>
              </button>
            ) : null}
            {download.status === "failed" ? (
              <button
                type="button"
                onClick={() => void onRetry(download.id)}
                className={GHOST_BTN}
              >
                <RotateCw size={16} strokeWidth={1.5} />
                <span>Retry</span>
              </button>
            ) : null}
            {download.status === "completed" &&
            download.finalPath &&
            !download.fileMissing ? (
              <>
                <button
                  type="button"
                  onClick={() => void onOpenFile(download.finalPath!)}
                  className={GHOST_BTN}
                >
                  <ExternalLink size={16} strokeWidth={1.5} />
                  <span>Open file</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onRevealFile(download.finalPath!)}
                  className={GHOST_BTN}
                >
                  <FolderOpen size={16} strokeWidth={1.5} />
                  <span>Reveal</span>
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={() => void onCopyUrl(download.url)}
              className={GHOST_BTN}
            >
              <Copy size={16} strokeWidth={1.5} />
              <span>Copy URL</span>
            </button>
            <button
              type="button"
              onClick={() => void onRestart(download.id)}
              className={GHOST_BTN}
            >
              <RefreshCw size={16} strokeWidth={1.5} />
              <span>Restart</span>
            </button>
            {download.status !== "completed" &&
            download.status !== "cancelled" ? (
              <button
                type="button"
                onClick={() => void onCancel(download.id, deletePartOnCancel)}
                className={GHOST_BTN}
              >
                <X size={16} strokeWidth={1.5} />
                <span>Cancel</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onRequestRemove(download)}
              className={GHOST_BTN}
            >
              <Trash2 size={16} strokeWidth={1.5} />
              <span>Remove</span>
            </button>
          </div>

          {download.status !== "completed" &&
          download.status !== "cancelled" ? (
            <label className="flex items-center gap-2 text-[12px] text-[var(--color-body)]">
              <input
                type="checkbox"
                checked={deletePartOnCancel}
                onChange={(e) => setDeletePartOnCancel(e.target.checked)}
              />
              <span>Delete partial file on cancel</span>
            </label>
          ) : null}

          <div>
            <label
              htmlFor="inspector-queue"
              className="mb-1 block text-[12px] text-[var(--color-mute)]"
            >
              Queue
            </label>
            <select
              id="inspector-queue"
              value={download.queueId}
              onChange={(e) =>
                void onMoveToQueue(download.id, e.target.value)
              }
              className={INPUT_CLASS}
            >
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSpeedSubmit} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="inspector-speed-cap"
                className="mb-1 block text-[12px] text-[var(--color-mute)]"
              >
                Per-download speed limit (KB/s)
              </label>
              <input
                id="inspector-speed-cap"
                type="number"
                min={0}
                value={speedCapKb}
                onChange={(e) => setSpeedCapKb(e.target.value)}
                placeholder="Unlimited"
                className={`font-mono-tabular phier-no-spin ${INPUT_CLASS}`}
              />
            </div>
            <button
              type="submit"
              className="phier-press inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
            >
              Apply
            </button>
          </form>
        </section>

        {/* Streaming integrity verifier */}
        <section aria-label="Integrity verification" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Integrity
            </h2>
            <span
              className={`inline-flex items-center gap-1 text-[12px] font-medium ${
                download.checksumStatus === "mismatch"
                  ? "text-[var(--color-error)]"
                  : download.checksumStatus === "verified"
                    ? "text-[var(--color-ink)]"
                    : "text-[var(--color-mute)]"
              }`}
            >
              {download.checksumStatus === "verified" ? (
                <ShieldCheck size={16} strokeWidth={1.5} />
              ) : null}
              {download.checksumStatus === "mismatch" ? (
                <ShieldAlert size={16} strokeWidth={1.5} />
              ) : null}
              <span>
                {download.checksumStatus === "verified"
                  ? "Verified"
                  : download.checksumStatus === "mismatch"
                    ? "Mismatch"
                    : download.checksumStatus === "verifying"
                      ? "Verifying"
                      : "Unverified"}
              </span>
            </span>
          </div>

          {download.computedChecksumHex ? (
            <div className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                  {download.computedChecksumAlgo?.toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyDigest()}
                  aria-label="Copy computed digest"
                  className="inline-flex items-center gap-1 text-[12px] text-[var(--color-body)] hover:text-[var(--color-ink)]"
                >
                  {copiedDigest ? (
                    <Check size={16} strokeWidth={1.5} />
                  ) : (
                    <Copy size={16} strokeWidth={1.5} />
                  )}
                  <span>{copiedDigest ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <p className="font-mono-tabular mt-1 break-all text-[12px] text-[var(--color-ink)]">
                {download.computedChecksumHex}
              </p>
            </div>
          ) : null}

          {download.status === "completed" && !download.fileMissing ? (
            <form onSubmit={handleChecksumSubmit} className="space-y-2">
              <div className="flex gap-2">
                <select
                  aria-label="Checksum algorithm"
                  value={checksumAlgo}
                  onChange={(e) =>
                    setChecksumAlgo(
                      e.target.value as ChecksumAlgorithm | "auto",
                    )
                  }
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[14px] text-[var(--color-ink)]"
                >
                  <option value="auto">Auto</option>
                  <option value="sha256">SHA-256</option>
                  <option value="sha512">SHA-512</option>
                  <option value="md5">MD5</option>
                  <option value="sha1">SHA-1</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]"
                >
                  Verify
                </button>
              </div>
              <input
                type="text"
                aria-label="Expected digest"
                value={expectedHash}
                onChange={(e) => setExpectedHash(e.target.value)}
                placeholder="Optional expected digest"
                className={`font-mono-tabular ${INPUT_CLASS}`}
              />
              {checksumError ? (
                <p
                  role="alert"
                  className="text-[12px] text-[var(--color-error)]"
                >
                  {checksumError}
                </p>
              ) : null}
            </form>
          ) : null}
        </section>

        {/* Metadata */}
        <section aria-label="Details" className="space-y-2">
          <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
            Details
          </h2>
          <dl className="space-y-2 text-[12px]">
            <div>
              <dt className="text-[var(--color-mute)]">Source URL</dt>
              <dd className="font-mono-tabular mt-1 break-all text-[var(--color-body)]">
                {download.finalUrl ?? download.url}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-mute)]">Saved path</dt>
              <dd className="font-mono-tabular mt-1 break-all text-[var(--color-body)]">
                {download.finalPath ?? download.destinationDir}
              </dd>
            </div>
            {download.kind === "torrent" ? (
              <div className="flex justify-between">
                <dt className="text-[var(--color-mute)]">Transfer engine</dt>
                <dd className="font-mono-tabular text-[var(--color-ink)]">
                  BitTorrent (librqbit)
                </dd>
              </div>
            ) : download.kind === "media" ? (
              <div className="flex justify-between">
                <dt className="text-[var(--color-mute)]">Transfer engine</dt>
                <dd className="font-mono-tabular text-[var(--color-ink)]">
                  yt-dlp
                </dd>
              </div>
            ) : (
              <div className="flex justify-between">
                <dt className="text-[var(--color-mute)]">Range support</dt>
                <dd className="text-[var(--color-ink)]">
                  {download.acceptsRanges ? "Yes" : "No"}
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>
    </aside>
  );
}
