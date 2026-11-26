import { ArrowDownToLine } from "lucide-react";

import {
  computePercent,
  formatBytes,
  formatEta,
  formatSpeed,
} from "../lib/format";
import type { DownloadRecord, DownloadStatus } from "../types/download";

interface DownloadListProps {
  downloads: DownloadRecord[];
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

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

export function DownloadList({
  downloads,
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

            return (
              <li key={item.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium text-[var(--color-ink)]">
                      {item.filename}
                    </p>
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
                        isFailed
                          ? "text-[var(--color-error)]"
                          : item.status === "completed"
                            ? "text-[var(--color-ink)]"
                            : "text-[var(--color-body)]"
                      }`}
                    >
                      {STATUS_LABELS[item.status]}
                    </span>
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
                      opacity: pct === null && item.status === "downloading" ? 0.35 : 1,
                    }}
                  />
                </div>

                {isFailed && item.errorMessage ? (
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
