import { useEffect, useRef } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  Copy,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

import {
  computePercent,
  formatBytes,
  formatEta,
  formatSpeed,
} from "../lib/format";
import type { DownloadRecord, DownloadStatus } from "../types/download";

interface DownloadListProps {
  downloads: DownloadRecord[];
  selectedId: string | null;
  focusSelectedSeq?: number;
  canReorderQueue: boolean;
  onSelect: (id: string) => void;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onRetry: (id: string) => Promise<void>;
  onCancel: (id: string, deletePart: boolean) => Promise<void>;
  onRequestRemove: (item: DownloadRecord) => void;
  onOpenFile: (path: string) => Promise<void>;
  onRevealFile: (path: string) => Promise<void>;
  onCopyUrl: (url: string) => Promise<void>;
  onMovePriority?: (id: string, direction: "up" | "down") => Promise<void>;
  onOpenAddDialog: () => void;
}

const STATUS_LABELS: Record<DownloadStatus, string> = {
  queued: "Queued",
  probing: "Probing",
  downloading: "Downloading",
  paused: "Paused",
  needs_refresh: "Needs refresh",
  verifying: "Verifying",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

const ICON_BTN =
  "flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)] disabled:opacity-40";

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

export function DownloadList({
  downloads,
  selectedId,
  focusSelectedSeq = 0,
  canReorderQueue,
  onSelect,
  onPause,
  onResume,
  onRetry,
  onCancel,
  onRequestRemove,
  onOpenFile,
  onRevealFile,
  onCopyUrl,
  onMovePriority,
  onOpenAddDialog,
}: DownloadListProps) {
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  useEffect(() => {
    if (focusSelectedSeq === 0 || !selectedId) return;
    const el = rowRefs.current.get(selectedId);
    if (el) {
      el.focus();
      if (typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "nearest" });
      }
    }
  }, [focusSelectedSeq, selectedId]);

  if (downloads.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex w-full max-w-sm flex-col items-center rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-8 text-center">
          <span className="mb-3 flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-mute)]">
            <ArrowDownToLine size={16} strokeWidth={1.5} />
          </span>
          <p className="text-[14px] font-medium text-[var(--color-ink)]">
            No matching downloads
          </p>
          <p className="mt-1 text-[12px] text-[var(--color-mute)]">
            Add an HTTP or HTTPS link to start a transfer
          </p>
          <button
            type="button"
            onClick={onOpenAddDialog}
            className="mt-4 inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]"
          >
            Add download
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="phier-scroll flex-1 overflow-y-auto p-6">
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)]">
        <ul
          role="listbox"
          aria-label="Downloads"
          className="divide-y divide-[var(--color-hairline)]"
        >
          {downloads.map((item, idx) => {
            const pct =
              item.status === "completed"
                ? 100
                : computePercent(item.downloadedBytes, item.totalBytes);
            const sizeLabel =
              item.totalBytes !== null
                ? `${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
                : formatBytes(item.downloadedBytes);
            const isFailed = item.status === "failed";
            const isNeedsRefresh = item.status === "needs_refresh";
            const isCompleted = item.status === "completed";
            const isActiveTransfer =
              item.status === "downloading" ||
              item.status === "probing" ||
              item.status === "verifying" ||
              item.status === "queued";
            const isSelected = selectedId === item.id;
            const canPause =
              item.status === "downloading" ||
              item.status === "probing" ||
              item.status === "queued";
            const canResume = item.status === "paused";
            const canRetry = item.status === "failed";
            const canCancel =
              item.status !== "completed" && item.status !== "cancelled";

            return (
              <li
                key={item.id}
                ref={(node) => {
                  if (node) {
                    rowRefs.current.set(item.id, node);
                  } else {
                    rowRefs.current.delete(item.id);
                  }
                }}
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected || (selectedId === null && idx === 0) ? 0 : -1}
                onClick={() => onSelect(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) {
                    e.preventDefault();
                    onSelect(item.id);
                  }
                }}
                className={`cursor-pointer border-l-2 px-4 py-3 transition-colors ${
                  isSelected
                    ? "border-l-[var(--color-accent)] bg-[var(--color-canvas)]"
                    : "border-l-transparent hover:bg-[var(--color-canvas)]"
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[14px] font-medium text-[var(--color-ink)]">
                        {item.filename}
                      </p>
                      {item.checksumStatus === "verified" ? (
                        <span
                          title="Checksum verified"
                          aria-label="Checksum verified"
                          className="text-[var(--color-ink)]"
                        >
                          <ShieldCheck size={16} strokeWidth={1.5} />
                        </span>
                      ) : null}
                      {item.checksumStatus === "mismatch" ? (
                        <span
                          title="Checksum mismatch"
                          aria-label="Checksum mismatch"
                          className="text-[var(--color-error)]"
                        >
                          <ShieldAlert size={16} strokeWidth={1.5} />
                        </span>
                      ) : null}
                      {isCompleted && item.fileMissing ? (
                        <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2 text-[12px] text-[var(--color-error)]">
                          <AlertTriangle size={16} strokeWidth={1.5} />
                          <span>Missing file</span>
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 truncate text-[12px] text-[var(--color-mute)]">
                      {hostOf(item.finalUrl ?? item.url)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-4 text-right">
                    <span className="font-mono-tabular w-36 text-[12px] text-[var(--color-body)]">
                      {sizeLabel}
                    </span>
                    <span className="font-mono-tabular w-24 text-[12px] text-[var(--color-ink)]">
                      {item.status === "downloading"
                        ? formatSpeed(item.speedBps)
                        : "--"}
                    </span>
                    <span className="font-mono-tabular w-16 text-[12px] text-[var(--color-mute)]">
                      {item.status === "downloading"
                        ? formatEta(item.etaSeconds)
                        : "--"}
                    </span>
                    <span className="font-mono-tabular w-16 text-[12px] text-[var(--color-body)]">
                      {pct !== null ? `${pct.toFixed(1)}%` : "--"}
                    </span>
                    <span
                      className={`w-24 text-[12px] font-medium ${
                        isFailed || isNeedsRefresh
                          ? "text-[var(--color-error)]"
                          : isCompleted
                            ? "text-[var(--color-ink)]"
                            : "text-[var(--color-body)]"
                      }`}
                    >
                      {STATUS_LABELS[item.status]}
                    </span>

                    <div
                      className="flex items-center justify-end gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canReorderQueue && onMovePriority ? (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label={`Move ${item.filename} up`}
                            onClick={() => void onMovePriority(item.id, "up")}
                            className={ICON_BTN}
                          >
                            <ArrowUp size={16} strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === downloads.length - 1}
                            aria-label={`Move ${item.filename} down`}
                            onClick={() => void onMovePriority(item.id, "down")}
                            className={ICON_BTN}
                          >
                            <ArrowDown size={16} strokeWidth={1.5} />
                          </button>
                        </>
                      ) : null}

                      {canPause ? (
                        <button
                          type="button"
                          aria-label={`Pause ${item.filename}`}
                          onClick={() => void onPause(item.id)}
                          className={ICON_BTN}
                        >
                          <Pause size={16} strokeWidth={1.5} />
                        </button>
                      ) : null}
                      {canResume ? (
                        <button
                          type="button"
                          aria-label={`Resume ${item.filename}`}
                          onClick={() => void onResume(item.id)}
                          className={ICON_BTN}
                        >
                          <Play size={16} strokeWidth={1.5} />
                        </button>
                      ) : null}
                      {canRetry ? (
                        <button
                          type="button"
                          aria-label={`Retry ${item.filename}`}
                          onClick={() => void onRetry(item.id)}
                          className={ICON_BTN}
                        >
                          <RotateCw size={16} strokeWidth={1.5} />
                        </button>
                      ) : null}
                      {canCancel ? (
                        <button
                          type="button"
                          aria-label={`Cancel ${item.filename}`}
                          onClick={() => void onCancel(item.id, true)}
                          className={ICON_BTN}
                        >
                          <X size={16} strokeWidth={1.5} />
                        </button>
                      ) : null}

                      {isCompleted && item.finalPath && !item.fileMissing ? (
                        <>
                          <button
                            type="button"
                            aria-label={`Open ${item.filename}`}
                            onClick={() => void onOpenFile(item.finalPath!)}
                            className={ICON_BTN}
                          >
                            <ExternalLink size={16} strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Reveal ${item.filename}`}
                            onClick={() => void onRevealFile(item.finalPath!)}
                            className={ICON_BTN}
                          >
                            <FolderOpen size={16} strokeWidth={1.5} />
                          </button>
                        </>
                      ) : null}

                      {isCompleted ? (
                        <button
                          type="button"
                          aria-label={`Copy URL for ${item.filename}`}
                          onClick={() => void onCopyUrl(item.url)}
                          className={ICON_BTN}
                        >
                          <Copy size={16} strokeWidth={1.5} />
                        </button>
                      ) : null}

                      <button
                        type="button"
                        aria-label={`Remove ${item.filename}`}
                        onClick={() => onRequestRemove(item)}
                        className={ICON_BTN}
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </div>

                <div
                  role="progressbar"
                  aria-label={`${item.filename} progress`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct !== null ? Math.round(pct) : undefined}
                  className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--color-inset)]"
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-150"
                    style={{
                      width: `${pct ?? (item.status === "downloading" ? 100 : 0)}%`,
                      backgroundColor: isFailed
                        ? "var(--color-error)"
                        : isActiveTransfer
                          ? "var(--color-accent)"
                          : "var(--color-ink)",
                      opacity:
                        pct === null && item.status === "downloading"
                          ? 0.35
                          : 1,
                    }}
                  />
                </div>

                {(isFailed || isNeedsRefresh) && item.errorMessage ? (
                  <p className="mt-2 text-[12px] text-[var(--color-error)]">
                    {item.errorMessage}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
