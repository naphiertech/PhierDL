import { useRef, useState } from "react";
import { X } from "lucide-react";

import { useModalFocusTrap } from "../hooks/useModalFocusTrap";
import type { DownloadRecord } from "../types/download";

interface RemoveDialogProps {
  downloads: DownloadRecord[];
  onClose: () => void;
  onConfirm: (ids: string[], deleteFile: boolean) => Promise<void>;
}

function isActiveForCancel(status: DownloadRecord["status"]): boolean {
  return (
    status === "downloading" ||
    status === "probing" ||
    status === "verifying" ||
    status === "queued"
  );
}

export function RemoveDialog({
  downloads,
  onClose,
  onConfirm,
}: RemoveDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef);

  const [deleteFile, setDeleteFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const single = downloads.length === 1 ? downloads[0] : null;
  const diskFileCount = downloads.filter(
    (d) => d.status === "completed" && Boolean(d.finalPath) && !d.fileMissing,
  ).length;
  const activeCount = downloads.filter((d) => isActiveForCancel(d.status)).length;
  const canDeleteDiskFile = diskFileCount > 0;

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(
        downloads.map((d) => d.id),
        canDeleteDiskFile && deleteFile,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="remove-dialog-title"
      className="phier-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
    >
      <div className="phier-modal-enter w-full max-w-sm rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] px-6 py-4">
          <h2
            id="remove-dialog-title"
            className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]"
          >
            {single
              ? "Remove download"
              : `Remove ${downloads.length} downloads`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close remove dialog"
            className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {single ? (
            <p className="break-words text-[14px] text-[var(--color-body)]">
              Remove{" "}
              <span className="font-medium text-[var(--color-ink)]">
                {single.filename}
              </span>{" "}
              from history.
            </p>
          ) : (
            <p className="break-words text-[14px] text-[var(--color-body)]">
              Remove{" "}
              <span className="font-medium text-[var(--color-ink)]">
                {downloads.length} selected downloads
              </span>{" "}
              from history.
            </p>
          )}

          {!single && activeCount > 0 ? (
            <p className="rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2 text-[12px] text-[var(--color-body)]">
              Includes{" "}
              <span className="font-medium text-[var(--color-ink)]">
                {activeCount} active{" "}
                {activeCount === 1 ? "transfer" : "transfers"}
              </span>{" "}
              that will be cancelled and cleaned up.
            </p>
          ) : null}

          {canDeleteDiskFile ? (
            <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
              <input
                type="checkbox"
                checked={deleteFile}
                onChange={(e) => setDeleteFile(e.target.checked)}
              />
              <span>
                {single
                  ? "Also delete file from disk"
                  : `Also delete ${diskFileCount} ${diskFileCount === 1 ? "file" : "files"} from disk`}
              </span>
            </label>
          ) : null}

          {error ? (
            <p role="alert" className="text-[12px] text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className="phier-press h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirm()}
              className="phier-press h-8 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
            >
              {single ? "Remove" : `Remove ${downloads.length}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
