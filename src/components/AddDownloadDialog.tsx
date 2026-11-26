import { useState, type FormEvent } from "react";
import { X } from "lucide-react";

import type { AddDownloadRequest } from "../types/download";

interface AddDownloadDialogProps {
  defaultDir: string;
  onClose: () => void;
  onSubmit: (request: AddDownloadRequest) => Promise<void>;
}

const LABEL_CLASS =
  "mb-1 block text-[14px] font-medium text-[var(--color-ink)]";
const INPUT_CLASS =
  "w-full rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";

export function parseHeaderLines(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const idx = trimmed.indexOf(":");
    if (idx <= 0) {
      throw new Error(`Invalid header line "${trimmed}". Use Key: Value format`);
    }
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (!key || !value) {
      throw new Error(`Invalid header line "${trimmed}". Use Key: Value format`);
    }
    result[key] = value;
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
  const [maxConnections, setMaxConnections] = useState("8");
  const [speedLimitKb, setSpeedLimitKb] = useState("");
  const [expectedChecksum, setExpectedChecksum] = useState("");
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
      const headers = parseHeaderLines(headersRaw);
      const parsedConn = Number.parseInt(maxConnections, 10);
      const parsedLimitKb = Number.parseInt(speedLimitKb, 10);

      await onSubmit({
        url: trimmedUrl,
        filename: filename.trim() ? filename.trim() : null,
        destinationDir: destinationDir.trim() ? destinationDir.trim() : null,
        headers,
        maxConnections:
          Number.isFinite(parsedConn) && parsedConn >= 1 && parsedConn <= 16
            ? parsedConn
            : 8,
        speedLimitBps:
          Number.isFinite(parsedLimitKb) && parsedLimitKb > 0
            ? parsedLimitKb * 1024
            : null,
        expectedChecksum: expectedChecksum.trim()
          ? expectedChecksum.trim()
          : null,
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
      <div className="w-full max-w-lg rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)]">
        <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-6 py-4">
          <h2
            id="add-download-title"
            className="text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]"
          >
            New download
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] transition-colors hover:bg-[var(--color-inset)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label htmlFor="dl-url" className={LABEL_CLASS}>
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
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="dl-filename" className={LABEL_CLASS}>
                Filename
              </label>
              <input
                id="dl-filename"
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="Auto-detected"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="dl-dir" className={LABEL_CLASS}>
                Destination folder
              </label>
              <input
                id="dl-dir"
                type="text"
                value={destinationDir}
                onChange={(e) => setDestinationDir(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="dl-connections" className={LABEL_CLASS}>
                Connections
              </label>
              <input
                id="dl-connections"
                type="number"
                min={1}
                max={16}
                value={maxConnections}
                onChange={(e) => setMaxConnections(e.target.value)}
                className={`font-mono-tabular ${INPUT_CLASS}`}
              />
            </div>

            <div>
              <label htmlFor="dl-speed-limit" className={LABEL_CLASS}>
                Speed limit (KB/s)
              </label>
              <input
                id="dl-speed-limit"
                type="number"
                min={0}
                value={speedLimitKb}
                onChange={(e) => setSpeedLimitKb(e.target.value)}
                placeholder="Unlimited"
                className={`font-mono-tabular ${INPUT_CLASS}`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="dl-checksum" className={LABEL_CLASS}>
              Expected checksum
            </label>
            <input
              id="dl-checksum"
              type="text"
              value={expectedChecksum}
              onChange={(e) => setExpectedChecksum(e.target.value)}
              placeholder="SHA-256, SHA-512, MD5, or SHA-1 digest"
              className={`font-mono-tabular ${INPUT_CLASS}`}
            />
          </div>

          <div>
            <label htmlFor="dl-headers" className={LABEL_CLASS}>
              Custom headers
            </label>
            <textarea
              id="dl-headers"
              rows={2}
              value={headersRaw}
              onChange={(e) => setHeadersRaw(e.target.value)}
              placeholder="Authorization: Bearer token"
              className={`font-mono-tabular ${INPUT_CLASS}`}
            />
          </div>

          {error ? (
            <p role="alert" className="text-[12px] text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? "Starting" : "Download"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
