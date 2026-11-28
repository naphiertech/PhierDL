import { useRef, useState } from "react";
import { X } from "lucide-react";

import { useModalFocusTrap } from "../hooks/useModalFocusTrap";
import type { DownloadRecord } from "../types/download";

interface RemoveDialogProps {
  download: DownloadRecord;
  onClose: () => void;
  onConfirm: (id: string, deleteFile: boolean) => Promise<void>;
}

export function RemoveDialog({
  download,
  onClose,
  onConfirm,
}: RemoveDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef);

  const [deleteFile, setDeleteFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canDeleteDiskFile =
    download.status === "completed" &&
    Boolean(download.finalPath) &&
    !download.fileMissing;

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(download.id, canDeleteDiskFile && deleteFile);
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
            Remove download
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
          <p className="break-words text-[14px] text-[var(--color-body)]">
            Remove{" "}
            <span className="font-medium text-[var(--color-ink)]">
              {download.filename}
            </span>{" "}
            from history.
          </p>

          {canDeleteDiskFile ? (
            <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
              <input
                type="checkbox"
                checked={deleteFile}
                onChange={(e) => setDeleteFile(e.target.checked)}
              />
              <span>Also delete file from disk</span>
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
              Remove
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
