import { useEffect, useRef, type ReactNode } from "react";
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
  checkedIds: ReadonlySet<string>;
  highlightedId?: string | null;
  highlightSeq?: number;
  focusSelectedSeq?: number;
  pausedQueueIds?: ReadonlySet<string>;
  canReorderQueue: boolean;
  onSelect: (id: string) => void;
  onToggleCheck: (id: string, shiftKey: boolean) => void;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onStopSeeding?: (id: string) => Promise<void>;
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
  seeding: "Seeding",
  paused: "Paused",
  needs_refresh: "Needs refresh",
  verifying: "Verifying",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

const ICON_BTN =
  "phier-press flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)] disabled:opacity-40";

function ActionIconButton({
  label,
  ariaLabel,
  alignRight = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  ariaLabel: string;
  alignRight?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`${ICON_BTN} group relative`}
    >
      {children}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-full z-30 mb-1.5 whitespace-nowrap rounded-[4px] bg-[var(--color-primary)] px-2 py-1 text-[11px] font-medium leading-none text-[var(--color-on-primary)] opacity-0 shadow-[var(--shadow-floating)] transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100 group-disabled:opacity-0 ${
          alignRight ? "right-0" : "left-1/2 -translate-x-1/2"
        }`}
      >
        {label}
      </span>
    </button>
  );
}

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
  checkedIds,
  highlightedId = null,
  highlightSeq = 0,
  focusSelectedSeq = 0,
  pausedQueueIds,
  canReorderQueue,
  onSelect,
  onToggleCheck,
  onPause,
  onResume,
  onStopSeeding,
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

  useEffect(() => {
    if (highlightSeq === 0 || !highlightedId) return;
    const el = rowRefs.current.get(highlightedId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [highlightSeq, highlightedId]);

  if (downloads.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="phier-view-enter flex w-full max-w-sm flex-col items-center rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-6 py-8 text-center">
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
            className="phier-press mt-4 inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
          >
            Add download
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="phier-scroll @container flex-1 overflow-y-auto p-3 @[600px]:p-6">
      <div className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)]">
        <ul
          role="listbox"
          aria-label="Downloads"
          className="divide-y divide-[var(--color-hairline)]"
        >
          {downloads.map((item, idx) => {
            const pct =
              item.status === "completed" || item.status === "seeding"
                ? 100
                : item.fragmentCount &&
                    item.fragmentCount > 0 &&
                    item.fragmentIndex != null
                  ? Math.min(
                      100,
                      Math.max(0, (item.fragmentIndex / item.fragmentCount) * 100),
                    )
                  : computePercent(item.downloadedBytes, item.totalBytes);
            const totalPrefix =
              item.totalBytesIsEstimate && item.status !== "completed"
                ? "~"
                : "";
            const sizeLabel =
              item.totalBytes !== null
                ? `${formatBytes(item.downloadedBytes)} / ${totalPrefix}${formatBytes(item.totalBytes)}`
                : formatBytes(item.downloadedBytes);
            const isFailed = item.status === "failed";
            const isNeedsRefresh = item.status === "needs_refresh";
            const isCompleted = item.status === "completed";
            const isActiveTransfer =
              item.status === "downloading" ||
              item.status === "seeding" ||
              item.status === "probing" ||
              item.status === "verifying" ||
              item.status === "queued";
            const isSelected = selectedId === item.id;
            const isChecked = checkedIds.has(item.id);
            const isHighlighted = highlightedId === item.id;
            const canPause =
              item.status === "downloading" ||
              item.status === "seeding" ||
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
                data-highlighted={isHighlighted ? "true" : undefined}
                tabIndex={isSelected || (selectedId === null && idx === 0) ? 0 : -1}
                onClick={() => onSelect(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) {
                    e.preventDefault();
                    onSelect(item.id);
                  }
                }}
                className={`cursor-pointer border-l-2 px-3 py-3 transition-colors first:rounded-t-[var(--radius-md)] last:rounded-b-[var(--radius-md)] @[600px]:px-4 ${
                  isHighlighted
                    ? "phier-row-highlight border-l-[var(--color-accent)] bg-[var(--color-canvas)]"
                    : isSelected
                      ? "border-l-[var(--color-accent)] bg-[var(--color-canvas)]"
                      : isChecked
                        ? "border-l-[var(--color-ink)] bg-[var(--color-canvas)]"
                        : "border-l-transparent hover:bg-[var(--color-canvas)]"
                }`}
              >
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 @[780px]:grid-cols-[auto_minmax(200px,1fr)_auto_auto] @[780px]:items-center @[780px]:gap-x-4">
                  <div
                    className="col-start-1 row-start-1 flex pt-0.5 @[780px]:pt-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      aria-label={`Select ${item.filename}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCheck(item.id, e.shiftKey);
                      }}
                      onChange={() => {}}
                      className="h-4 w-4 cursor-pointer rounded-[4px] accent-[var(--color-accent)]"
                    />
                  </div>

                  <div className="col-start-2 row-start-1 min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <p
                        className="min-w-0 truncate text-[14px] font-medium text-[var(--color-ink)]"
                        title={item.filename}
                      >
                        {item.filename}
                      </p>
                      {item.kind === "torrent" ? (
                        <span className="font-mono-tabular shrink-0 rounded-[4px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--color-mute)]">
                          Torrent
                        </span>
                      ) : null}
                      {item.checksumStatus === "verified" ? (
                        <span
                          title="Checksum verified"
                          aria-label="Checksum verified"
                          className="shrink-0 text-[var(--color-ink)]"
                        >
                          <ShieldCheck size={16} strokeWidth={1.5} />
                        </span>
                      ) : null}
                      {item.checksumStatus === "mismatch" ? (
                        <span
                          title="Checksum mismatch"
                          aria-label="Checksum mismatch"
                          className="shrink-0 text-[var(--color-error)]"
                        >
                          <ShieldAlert size={16} strokeWidth={1.5} />
                        </span>
                      ) : null}
                      {isCompleted && item.fileMissing ? (
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2 text-[12px] text-[var(--color-error)]">
                          <AlertTriangle size={14} strokeWidth={1.5} />
                          <span>Missing file</span>
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-[var(--color-mute)]">
                      {item.kind === "torrent" && item.torrentInfo
                        ? `${item.torrentInfo.peersConnected} peers (${item.torrentInfo.seedersConnected} seeds) · ↑ ${formatSpeed(item.torrentInfo.uploadSpeedBps)} · ${item.torrentInfo.shareRatio.toFixed(2)}×`
                        : hostOf(item.finalUrl ?? item.url)}
                    </p>
                  </div>

                  <div className="col-span-2 col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-left @[780px]:col-span-1 @[780px]:col-start-3 @[780px]:flex-nowrap @[780px]:gap-4 @[780px]:text-right">
                    <span className="font-mono-tabular whitespace-nowrap text-[12px] text-[var(--color-body)] @[780px]:w-36">
                      {sizeLabel}
                    </span>
                    <span className="font-mono-tabular whitespace-nowrap text-[12px] text-[var(--color-ink)] @[780px]:w-20">
                      {item.status === "downloading"
                        ? formatSpeed(item.speedBps)
                        : item.status === "seeding" && item.torrentInfo
                          ? `↑ ${formatSpeed(item.torrentInfo.uploadSpeedBps)}`
                          : "--"}
                    </span>
                    <span className="font-mono-tabular whitespace-nowrap text-[12px] text-[var(--color-mute)] @[780px]:w-14">
                      {item.status === "downloading"
                        ? formatEta(item.etaSeconds)
                        : "--"}
                    </span>
                    <span className="font-mono-tabular whitespace-nowrap text-[12px] text-[var(--color-body)] @[780px]:w-14">
                      {pct !== null ? `${pct.toFixed(1)}%` : "--"}
                    </span>
                    <span
                      className={`whitespace-nowrap text-[12px] font-medium @[780px]:w-24 ${
                        isFailed || isNeedsRefresh
                          ? "text-[var(--color-error)]"
                          : isCompleted
                            ? "text-[var(--color-ink)]"
                            : "text-[var(--color-body)]"
                      }`}
                    >
                      {item.status === "queued" &&
                      pausedQueueIds?.has(item.queueId)
                        ? "Queue paused"
                        : STATUS_LABELS[item.status]}
                    </span>
                  </div>

                  <div
                    className="col-start-3 row-start-1 flex shrink-0 items-center justify-end gap-1 @[780px]:col-start-4"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canReorderQueue && onMovePriority ? (
                      <>
                        <ActionIconButton
                          label="Move up"
                          disabled={idx === 0}
                          ariaLabel={`Move ${item.filename} up`}
                          onClick={() => void onMovePriority(item.id, "up")}
                        >
                          <ArrowUp size={16} strokeWidth={1.5} />
                        </ActionIconButton>
                        <ActionIconButton
                          label="Move down"
                          disabled={idx === downloads.length - 1}
                          ariaLabel={`Move ${item.filename} down`}
                          onClick={() => void onMovePriority(item.id, "down")}
                        >
                          <ArrowDown size={16} strokeWidth={1.5} />
                        </ActionIconButton>
                      </>
                    ) : null}

                    {item.status === "seeding" && onStopSeeding ? (
                      <button
                        type="button"
                        aria-label={`Stop seeding ${item.filename}`}
                        title="Stop seeding and mark completed"
                        onClick={() => void onStopSeeding(item.id)}
                        className="phier-press inline-flex h-7 shrink-0 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[11px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                      >
                        Stop seeding
                      </button>
                    ) : null}

                    {canPause ? (
                      <ActionIconButton
                        label="Pause"
                        ariaLabel={`Pause ${item.filename}`}
                        onClick={() => void onPause(item.id)}
                      >
                        <Pause size={16} strokeWidth={1.5} />
                      </ActionIconButton>
                    ) : null}
                    {canResume ? (
                      <ActionIconButton
                        label="Resume"
                        ariaLabel={`Resume ${item.filename}`}
                        onClick={() => void onResume(item.id)}
                      >
                        <Play size={16} strokeWidth={1.5} />
                      </ActionIconButton>
                    ) : null}
                    {canRetry ? (
                      <ActionIconButton
                        label="Retry"
                        ariaLabel={`Retry ${item.filename}`}
                        onClick={() => void onRetry(item.id)}
                      >
                        <RotateCw size={16} strokeWidth={1.5} />
                      </ActionIconButton>
                    ) : null}
                    {canCancel ? (
                      <ActionIconButton
                        label="Cancel"
                        ariaLabel={`Cancel ${item.filename}`}
                        onClick={() => void onCancel(item.id, true)}
                      >
                        <X size={16} strokeWidth={1.5} />
                      </ActionIconButton>
                    ) : null}

                    {isCompleted && item.finalPath && !item.fileMissing ? (
                      <>
                        <ActionIconButton
                          label="Open file"
                          ariaLabel={`Open ${item.filename}`}
                          onClick={() => void onOpenFile(item.finalPath!)}
                        >
                          <ExternalLink size={16} strokeWidth={1.5} />
                        </ActionIconButton>
                        <ActionIconButton
                          label="Show in folder"
                          ariaLabel={`Reveal ${item.filename}`}
                          onClick={() => void onRevealFile(item.finalPath!)}
                        >
                          <FolderOpen size={16} strokeWidth={1.5} />
                        </ActionIconButton>
                      </>
                    ) : null}

                    {isCompleted ? (
                      <ActionIconButton
                        label="Copy URL"
                        ariaLabel={`Copy URL for ${item.filename}`}
                        onClick={() => void onCopyUrl(item.url)}
                      >
                        <Copy size={16} strokeWidth={1.5} />
                      </ActionIconButton>
                    ) : null}

                    <ActionIconButton
                      label="Remove"
                      alignRight
                      ariaLabel={`Remove ${item.filename}`}
                      onClick={() => onRequestRemove(item)}
                    >
                      <Trash2 size={16} strokeWidth={1.5} />
                    </ActionIconButton>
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
