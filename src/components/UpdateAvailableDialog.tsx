import { useEffect, useRef } from "react";
import { ArrowDownToLine, X } from "lucide-react";

import { useModalFocusTrap } from "../hooks/useModalFocusTrap";
import type { UpdateAvailableInfo, UpdateProgressEvent } from "../types/download";

interface UpdateAvailableDialogProps {
  update: UpdateAvailableInfo;
  installing: boolean;
  progress: UpdateProgressEvent | null;
  error: string | null;
  activeDownloadCount: number;
  confirmRestart: boolean;
  onRequestRestart: () => void;
  onConfirmRestart: () => void;
  onCancelConfirmRestart: () => void;
  onLater: () => void;
}

function formatProgressLabel(progress: UpdateProgressEvent | null): string {
  if (!progress) return "Downloading update...";
  if (progress.stage === "installing") return "Installing update...";
  if (
    progress.stage === "progress" &&
    progress.contentLength &&
    progress.contentLength > 0
  ) {
    const pct = Math.min(
      100,
      Math.round((progress.downloadedBytes / progress.contentLength) * 100),
    );
    return `Downloading update... ${pct}%`;
  }
  return "Downloading update...";
}

export function UpdateAvailableDialog({
  update,
  installing,
  progress,
  error,
  activeDownloadCount,
  confirmRestart,
  onRequestRestart,
  onConfirmRestart,
  onCancelConfirmRestart,
  onLater,
}: UpdateAvailableDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !installing) {
        onLater();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [installing, onLater]);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-dialog-title"
      className="phier-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
    >
      <div className="phier-modal-enter w-full max-w-md rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] px-6 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-inset)] text-[var(--color-ink)]">
              <ArrowDownToLine size={16} strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2
                id="update-dialog-title"
                className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]"
              >
                PhierDL v{update.version} available
              </h2>
              <p className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                Installed: v{update.currentVersion}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={installing}
            onClick={onLater}
            aria-label="Remind me later"
            className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)] disabled:opacity-50"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {update.body ? (
            <div className="space-y-1.5">
              <div className="text-[12px] font-medium uppercase tracking-[0.04em] text-[var(--color-mute)]">
                What&apos;s new
              </div>
              <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--color-body)]">
                {update.body}
              </div>
            </div>
          ) : (
            <p className="text-[14px] text-[var(--color-body)]">
              A new signed Windows release of PhierDL is ready to install.
              PhierDL will restart automatically once installation completes.
            </p>
          )}

          {installing ? (
            <div className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2.5 text-[13px] text-[var(--color-body)]">
              <span className="font-mono-tabular">
                {formatProgressLabel(progress)}
              </span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2 text-[13px] text-[var(--color-error)]"
            >
              {error}
            </div>
          ) : null}

          {confirmRestart ? (
            <div className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2.5 text-[13px] text-[var(--color-body)]">
              {activeDownloadCount} active{" "}
              {activeDownloadCount === 1 ? "download" : "downloads"} in
              progress. Restart now to install v{update.version}?
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--color-hairline)] px-6 py-4">
          {confirmRestart ? (
            <>
              <button
                type="button"
                disabled={installing}
                onClick={onCancelConfirmRestart}
                className="phier-press h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={installing}
                onClick={onConfirmRestart}
                className="phier-press inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-[13px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
              >
                <ArrowDownToLine size={14} strokeWidth={1.5} />
                <span>Confirm restart</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={installing}
                onClick={onLater}
                className="phier-press h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
              >
                Later
              </button>
              <button
                type="button"
                disabled={installing}
                onClick={onRequestRestart}
                className="phier-press inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-[13px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
              >
                <ArrowDownToLine size={14} strokeWidth={1.5} />
                <span>
                  {installing ? "Updating..." : "Update & Restart"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
