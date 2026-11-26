import {
  ArrowDownToLine,
  Pause,
  Play,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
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
  onSelect: (id: string) => void;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onRetry: (id: string) => Promise<void>;
  onCancel: (id: string, deletePart: boolean) => Promise<void>;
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
  "flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]";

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
  onSelect,
  onPause,
  onResume,
  onRetry,
  onCancel,
  onOpenAddDialog,
}: DownloadListProps) {
  if (downloads.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex w-full max-w-sm flex-col items-center rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-8 text-center">
          <span className="mb-3 flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-mute)]">
            <ArrowDownToLine size={16} strokeWidth={1.5} />
          </span>
          <p className="text-[14px] font-medium text-[var(--color-ink)]">
            No downloads yet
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
    <div className="flex-1 overflow-y-auto p-6">
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)]">
        <ul className="divide-y divide-[var(--color-hairline)]">
          {downloads.map((item) => {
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
                onClick={() => onSelect(item.id)}
                className={`cursor-pointer px-4 py-3 transition-colors ${
                  isSelected
                    ? "bg-[var(--color-canvas)]"
                    : "hover:bg-[var(--color-canvas)]"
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
                          className="text-[var(--color-ink)]"
                        >
                          <ShieldCheck size={16} strokeWidth={1.5} />
                        </span>
                      ) : null}
                      {item.checksumStatus === "mismatch" ? (
                        <span
                          title="Checksum mismatch"
                          className="text-[var(--color-error)]"
                        >
                          <ShieldAlert size={16} strokeWidth={1.5} />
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
                          : item.status === "completed"
                            ? "text-[var(--color-ink)]"
                            : "text-[var(--color-body)]"
                      }`}
                    >
                      {STATUS_LABELS[item.status]}
                    </span>

                    <div
                      className="flex w-16 justify-end gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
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
                        : "var(--color-accent)",
                      opacity:
                        pct === null && item.status === "downloading" ? 0.35 : 1,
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
