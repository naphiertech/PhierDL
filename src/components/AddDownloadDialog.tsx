import { useState, type FormEvent } from "react";
import { X } from "lucide-react";

import type { AddDownloadRequest } from "../types/download";

interface AddDownloadDialogProps {
  defaultDir: string;
  onClose: () => void;
  onSubmit: (request: AddDownloadRequest) => Promise<void>;
}

function parseHeaders(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const idx = trimmed.indexOf(":");
    if (idx <= 0) {
      continue;
    }
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (key && value) {
      result[key] = value;
    }
  }
  return result;
}

export function AddDownloadDialog({
  defaultDir,
  onClose,
  onSubmit,
}: AddDownloadDialogProps) {
  const [url, setUrl] = useState("");
  const [filename, setFilename] = useState("");
  const [destinationDir, setDestinationDir] = useState(defaultDir);
  const [headersRaw, setHeadersRaw] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError("Enter a valid HTTP or HTTPS URL");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        url: trimmedUrl,
        filename: filename.trim() ? filename.trim() : null,
        destinationDir: destinationDir.trim() ? destinationDir.trim() : null,
        headers: parseHeaders(headersRaw),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-download-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4"
    >
      <div className="w-full max-w-lg rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)]">
        <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-5 py-4">
          <h2
            id="add-download-title"
            className="text-[15px] font-semibold tracking-[-0.28px] text-[var(--color-ink)]"
          >
            New download
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] transition-colors hover:bg-[var(--color-inset)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="dl-url"
              className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
            >
              URL
            </label>
            <input
              id="dl-url"
              type="url"
              autoFocus
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/archive.tar.gz"
              className="w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="dl-filename"
                className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
              >
                Filename
              </label>
              <input
                id="dl-filename"
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="Auto-detected"
                className="w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]"
              />
            </div>

            <div>
              <label
                htmlFor="dl-dir"
                className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
              >
                Destination folder
              </label>
              <input
                id="dl-dir"
                type="text"
                value={destinationDir}
                onChange={(e) => setDestinationDir(e.target.value)}
                className="w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="dl-headers"
              className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
            >
              Custom headers
            </label>
            <textarea
              id="dl-headers"
              rows={2}
              value={headersRaw}
              onChange={(e) => setHeadersRaw(e.target.value)}
              placeholder="Authorization: Bearer token"
              className="font-mono-tabular w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]"
            />
          </div>

          {error ? (
            <p role="alert" className="text-[13px] text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 rounded-[6px] bg-[var(--color-primary)] px-3.5 text-[13px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? "Starting" : "Download"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
