import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Download, Film, FolderOpen, Loader2, Music, X } from "lucide-react";

import { useModalFocusTrap } from "../hooks/useModalFocusTrap";
import { formatBytes } from "../lib/format";
import { parseHeaderLines } from "../lib/headers";
import { parseDuplicateError } from "../lib/ipc";
import { formatDuration, isLikelyMediaUrl } from "../lib/media";
import type {
  AddDownloadRequest,
  BrowserHandoffEvent,
  DuplicateConflict,
  DuplicatePolicy,
  MediaFormatPreset,
  MediaProbeResult,
  MediaToolKind,
  MediaToolsStatus,
  QueueRecord,
} from "../types/download";

interface AddDownloadDialogProps {
  defaultDir: string;
  defaultMaxConnections: number;
  autoCategorize: boolean;
  queues: QueueRecord[];
  initialQueueId?: string;
  initialUrl?: string;
  handoff?: BrowserHandoffEvent | null;
  onClose: () => void;
  onPickFolder: (defaultPath?: string | null) => Promise<string | null>;
  onProbeMedia: (
    url: string,
    headers?: Record<string, string>,
  ) => Promise<MediaProbeResult>;
  onInstallMediaTool: (tool: MediaToolKind) => Promise<MediaToolsStatus>;
  onSubmit: (request: AddDownloadRequest) => Promise<void>;
}

const LABEL_CLASS =
  "mb-1 block text-[13px] font-medium text-[var(--color-ink)]";
const INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";
const TEXTAREA_CLASS =
  "w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";

function sameUrlOrigin(a: string, b: string): boolean {
  try {
    return new URL(a.trim()).origin === new URL(b.trim()).origin;
  } catch {
    return false;
  }
}

function mergeHeadersCaseInsensitive(
  base: Record<string, string>,
  overrides: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = {};
  const keyByLower = new Map<string, string>();
  for (const [k, v] of Object.entries(base)) {
    const lower = k.toLowerCase();
    keyByLower.set(lower, k);
    merged[k] = v;
  }
  for (const [k, v] of Object.entries(overrides)) {
    const lower = k.toLowerCase();
    const prevKey = keyByLower.get(lower);
    if (prevKey && prevKey !== k) {
      delete merged[prevKey];
    }
    keyByLower.set(lower, k);
    merged[k] = v;
  }
  return merged;
}

function isMissingYtDlpError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("media tool missing") ||
    lower.includes("yt-dlp is not installed")
  );
}

export function AddDownloadDialog({
  defaultDir,
  defaultMaxConnections,
  autoCategorize,
  queues,
  initialQueueId,
  initialUrl,
  handoff,
  onClose,
  onPickFolder,
  onProbeMedia,
  onInstallMediaTool,
  onSubmit,
}: AddDownloadDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef);

  const isConfirmMode = Boolean(handoff);
  const resolvedInitialQueue =
    handoff?.queueId && queues.some((q) => q.id === handoff.queueId)
      ? handoff.queueId
      : (initialQueueId ?? "default");

  const [url, setUrl] = useState(handoff?.url ?? initialUrl ?? "");
  const [filename, setFilename] = useState(handoff?.filename ?? "");
  const [filenameEdited, setFilenameEdited] = useState(
    Boolean(handoff?.filename),
  );
  const [destinationDir, setDestinationDir] = useState("");
  const [queueId, setQueueId] = useState(resolvedInitialQueue);
  const [maxConnections, setMaxConnections] = useState(
    String(defaultMaxConnections || 8),
  );
  const [speedLimitKb, setSpeedLimitKb] = useState("");
  const [expectedChecksum, setExpectedChecksum] = useState(
    handoff?.expectedChecksum ?? "",
  );
  const [headersRaw, setHeadersRaw] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] =
    useState<DuplicateConflict | null>(null);

  // Media-site format picker state
  const [mediaModeOverride, setMediaModeOverride] = useState(false);
  const [probingMedia, setProbingMedia] = useState(false);
  const [mediaProbe, setMediaProbe] = useState<MediaProbeResult | null>(null);
  const [mediaProbeError, setMediaProbeError] = useState<string | null>(null);
  const [ytDlpMissing, setYtDlpMissing] = useState(false);
  const [installingYtDlp, setInstallingYtDlp] = useState(false);
  const [selectedPreset, setSelectedPreset] =
    useState<MediaFormatPreset>("best_mp4");
  const [mediaPlaylist, setMediaPlaylist] = useState(false);
  const probeSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const latestUrlRef = useRef(url);
  const formatRadioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      probeSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    latestUrlRef.current = url;
  }, [url]);

  const originMatchesHandoff = handoff
    ? sameUrlOrigin(url, handoff.url)
    : false;
  const attachedHeaderCount =
    handoff && originMatchesHandoff ? Object.keys(handoff.headers).length : 0;
  const handoffOriginChanged =
    Boolean(handoff && Object.keys(handoff.headers).length > 0) &&
    !originMatchesHandoff;

  const isMediaCandidate =
    mediaModeOverride ||
    Boolean(handoff?.isMedia && originMatchesHandoff) ||
    isLikelyMediaUrl(url);

  async function runProbe(targetUrl: string) {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    const seq = ++probeSeqRef.current;
    setProbingMedia(true);
    setMediaProbeError(null);
    setYtDlpMissing(false);
    try {
      const manualHeaders = parseHeaderLines(headersRaw);
      const effectiveHeaders =
        handoff && sameUrlOrigin(trimmed, handoff.url)
          ? mergeHeadersCaseInsensitive(handoff.headers, manualHeaders)
          : manualHeaders;
      const result = await onProbeMedia(trimmed, effectiveHeaders);
      if (seq !== probeSeqRef.current) return;
      setMediaProbe(result);
      setMediaPlaylist(false);
      const defaultOpt =
        result.formats.find((f) => f.preset === "best_mp4") ??
        result.formats[0];
      if (defaultOpt) {
        setSelectedPreset(defaultOpt.preset);
      }
      if (!filenameEdited && result.title) {
        setFilename(result.title);
      }
    } catch (err) {
      if (seq !== probeSeqRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      setMediaProbe(null);
      setMediaProbeError(msg);
      setYtDlpMissing(isMissingYtDlpError(msg));
    } finally {
      if (seq === probeSeqRef.current) {
        setProbingMedia(false);
      }
    }
  }

  useEffect(() => {
    probeSeqRef.current += 1;
    const trimmed = url.trim();
    if (!isMediaCandidate || !trimmed) {
      setProbingMedia(false);
      setMediaProbe(null);
      setMediaProbeError(null);
      setYtDlpMissing(false);
      return;
    }

    setMediaProbe(null);
    setMediaProbeError(null);
    setYtDlpMissing(false);
    const timer = setTimeout(() => {
      void runProbe(trimmed);
    }, 120);
    return () => {
      clearTimeout(timer);
      probeSeqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, isMediaCandidate]);

  async function handleInlineInstallYtDlp() {
    const startUrl = url;
    setInstallingYtDlp(true);
    setMediaProbeError(null);
    try {
      await onInstallMediaTool("yt_dlp");
      if (!mountedRef.current || latestUrlRef.current !== startUrl) return;
      setYtDlpMissing(false);
      await runProbe(startUrl);
    } catch (err) {
      if (!mountedRef.current) return;
      setMediaProbeError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) {
        setInstallingYtDlp(false);
      }
    }
  }

  function handleFormatKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (
      !mediaProbe ||
      (event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "ArrowRight" &&
        event.key !== "ArrowLeft")
    ) {
      return;
    }
    event.preventDefault();
    const delta =
      event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
    const nextIdx =
      (index + delta + mediaProbe.formats.length) % mediaProbe.formats.length;
    const nextOpt = mediaProbe.formats[nextIdx];
    if (nextOpt) {
      setSelectedPreset(nextOpt.preset);
      formatRadioRefs.current[nextIdx]?.focus();
    }
  }

  function buildRequest(
    duplicatePolicyOverride?: DuplicatePolicy,
  ): AddDownloadRequest {
    const manualHeaders = parseHeaderLines(headersRaw);
    const headers: Record<string, string> =
      handoff && originMatchesHandoff
        ? mergeHeadersCaseInsensitive(handoff.headers, manualHeaders)
        : manualHeaders;
    const parsedConn = Number.parseInt(maxConnections, 10);
    const parsedLimitKb = Number.parseInt(speedLimitKb, 10);

    const req: AddDownloadRequest = {
      url: url.trim(),
      filename: filename.trim()
        ? filename.trim()
        : mediaProbe?.title
          ? mediaProbe.title
          : null,
      destinationDir: destinationDir.trim() ? destinationDir.trim() : null,
      headers,
      maxConnections:
        Number.isFinite(parsedConn) && parsedConn >= 1 && parsedConn <= 16
          ? parsedConn
          : defaultMaxConnections || 8,
      speedLimitBps:
        Number.isFinite(parsedLimitKb) && parsedLimitKb > 0
          ? parsedLimitKb * 1024
          : null,
      expectedChecksum: expectedChecksum.trim()
        ? expectedChecksum.trim()
        : null,
      queueId,
    };

    if (isMediaCandidate) {
      const selectedOption = mediaProbe?.formats.find(
        (f) => f.preset === selectedPreset,
      );
      req.kind = "media";
      req.mediaFormat = selectedPreset;
      if (selectedOption) {
        req.mediaFormatLabel = selectedOption.label;
      }
      req.mediaPlaylist = mediaPlaylist;
    }

    if (duplicatePolicyOverride) {
      req.duplicatePolicy = duplicatePolicyOverride;
    }
    return req;
  }

  async function submitWithPolicy(override?: DuplicatePolicy) {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError("Enter a valid HTTP or HTTPS URL");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(buildRequest(override));
      setDuplicateConflict(null);
      onClose();
    } catch (err) {
      const conflict = parseDuplicateError(err);
      if (conflict) {
        setDuplicateConflict(conflict);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitWithPolicy();
  }

  async function handleBrowse() {
    const chosen = await onPickFolder(destinationDir || defaultDir);
    if (chosen) {
      setDestinationDir(chosen);
    }
  }

  const dialogTitle = isMediaCandidate
    ? "Download media"
    : isConfirmMode
      ? "Confirm download"
      : "New download";

  const transferOptionsFields = (
    <div className="min-w-0 space-y-3">
      {isMediaCandidate ? (
        <div>
          <label htmlFor="dl-filename" className={LABEL_CLASS}>
            Filename
          </label>
          <input
            id="dl-filename"
            type="text"
            value={filename}
            onChange={(e) => {
              setFilename(e.target.value);
              setFilenameEdited(true);
            }}
            placeholder="Auto-detected"
            className={INPUT_CLASS}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor="dl-filename" className={LABEL_CLASS}>
              Filename
            </label>
            <input
              id="dl-filename"
              type="text"
              autoFocus={isConfirmMode && !isMediaCandidate}
              value={filename}
              onChange={(e) => {
                setFilename(e.target.value);
                setFilenameEdited(true);
              }}
              placeholder="Auto-detected"
              className={INPUT_CLASS}
            />
          </div>

          <div className="min-w-0">
            <label htmlFor="dl-queue" className={LABEL_CLASS}>
              Queue
            </label>
            <select
              id="dl-queue"
              value={queueId}
              onChange={(e) => setQueueId(e.target.value)}
              className={INPUT_CLASS}
            >
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div>
        <label htmlFor="dl-dir" className={LABEL_CLASS}>
          Destination folder
        </label>
        <div className="flex items-center gap-2">
          <input
            id="dl-dir"
            type="text"
            value={destinationDir}
            onChange={(e) => setDestinationDir(e.target.value)}
            placeholder={
              autoCategorize
                ? `Auto (${defaultDir}/<Category>)`
                : defaultDir || "Default folder"
            }
            className={`font-mono-tabular ${INPUT_CLASS}`}
          />
          <button
            type="button"
            aria-label="Browse destination folder"
            onClick={() => void handleBrowse()}
            className="phier-press inline-flex h-9 shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
          >
            <FolderOpen size={16} strokeWidth={1.5} />
            <span>Browse</span>
          </button>
        </div>
      </div>

      {isMediaCandidate ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor="dl-queue" className={LABEL_CLASS}>
              Queue
            </label>
            <select
              id="dl-queue"
              value={queueId}
              onChange={(e) => setQueueId(e.target.value)}
              className={INPUT_CLASS}
            >
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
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
              className={`font-mono-tabular phier-no-spin ${INPUT_CLASS}`}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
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

          <div className="min-w-0">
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
              className={`font-mono-tabular phier-no-spin ${INPUT_CLASS}`}
            />
          </div>
        </div>
      )}

      <div
        className={
          isMediaCandidate ? "space-y-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"
        }
      >
        <div className="min-w-0">
          <label htmlFor="dl-checksum" className={LABEL_CLASS}>
            Expected checksum
          </label>
          <input
            id="dl-checksum"
            type="text"
            value={expectedChecksum}
            onChange={(e) => setExpectedChecksum(e.target.value)}
            placeholder="SHA-256, SHA-512, MD5, or SHA-1"
            className={`font-mono-tabular ${INPUT_CLASS}`}
          />
        </div>

        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <label
              htmlFor="dl-headers"
              className="block text-[13px] font-medium text-[var(--color-ink)]"
            >
              Custom headers
            </label>
            {attachedHeaderCount > 0 ? (
              <span className="font-mono-tabular text-[11px] text-[var(--color-mute)]">
                {attachedHeaderCount} browser{" "}
                {attachedHeaderCount === 1 ? "header" : "headers"} attached
              </span>
            ) : handoffOriginChanged ? (
              <span className="font-mono-tabular text-[11px] text-[var(--color-mute)]">
                Browser headers cleared (URL origin changed)
              </span>
            ) : null}
          </div>
          <textarea
            id="dl-headers"
            rows={2}
            value={headersRaw}
            onChange={(e) => setHeadersRaw(e.target.value)}
            placeholder="Authorization: Bearer token"
            className={`font-mono-tabular ${TEXTAREA_CLASS}`}
          />
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-download-title"
      className="phier-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
    >
      <div
        className={`phier-modal-enter flex max-h-[calc(100vh-32px)] w-full flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)] ${
          isMediaCandidate ? "max-w-3xl" : "max-w-2xl"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-hairline)] px-6 py-4">
          <div className="min-w-0">
            {isConfirmMode || isMediaCandidate ? (
              <p className="font-mono-tabular mb-0.5 truncate text-[12px] font-medium uppercase text-[var(--color-mute)]">
                {isMediaCandidate
                  ? isConfirmMode
                    ? "Browser handoff · Media"
                    : "Media format picker"
                  : "Browser handoff"}
                {!isMediaCandidate &&
                handoff &&
                handoff.fileSize !== null &&
                handoff.fileSize > 0
                  ? ` · ${formatBytes(handoff.fileSize)}`
                  : ""}
              </p>
            ) : null}
            <h2
              id="add-download-title"
              className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]"
            >
              {dialogTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="phier-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="dl-url"
                  className="block text-[13px] font-medium text-[var(--color-ink)]"
                >
                  URL
                </label>
                {!isMediaCandidate && url.trim().startsWith("http") ? (
                  <button
                    type="button"
                    onClick={() => setMediaModeOverride(true)}
                    className="shrink-0 text-[12px] font-medium text-[var(--color-mute)] transition-colors hover:text-[var(--color-ink)]"
                  >
                    Probe as media
                  </button>
                ) : null}
              </div>
              <input
                id="dl-url"
                type="url"
                autoFocus={!isConfirmMode && !isMediaCandidate}
                required
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setMediaModeOverride(false);
                }}
                placeholder="https://example.com/archive.tar.gz"
                className={INPUT_CLASS}
              />
            </div>

            {isMediaCandidate ? (
              <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
                <section
                  aria-label="Media formats"
                  className="phier-view-enter min-w-0 space-y-3 rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
                >
                  {probingMedia ? (
                    <div
                      role="status"
                      className="flex items-center gap-2 py-4 text-[14px] text-[var(--color-body)]"
                    >
                      <Loader2
                        size={16}
                        strokeWidth={1.5}
                        className="shrink-0 animate-spin text-[var(--color-mute)]"
                      />
                      <span>Probing available media formats...</span>
                    </div>
                  ) : ytDlpMissing ? (
                    <div role="alert" className="space-y-3">
                      <div>
                        <p className="text-[14px] font-medium text-[var(--color-ink)]">
                          yt-dlp is required for video-site downloads
                        </p>
                        <p className="mt-1 text-[12px] text-[var(--color-mute)]">
                          Install the managed yt-dlp binary into PhierDL&apos;s
                          local bin folder to pick formats and download this
                          video.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={installingYtDlp}
                        onClick={() => void handleInlineInstallYtDlp()}
                        className="phier-press inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                      >
                        <Download size={16} strokeWidth={1.5} />
                        <span>
                          {installingYtDlp
                            ? "Installing yt-dlp..."
                            : "Install yt-dlp"}
                        </span>
                      </button>
                      {mediaProbeError &&
                      !isMissingYtDlpError(mediaProbeError) ? (
                        <p className="text-[12px] text-[var(--color-error)]">
                          {mediaProbeError}
                        </p>
                      ) : null}
                    </div>
                  ) : mediaProbeError ? (
                    <div role="alert" className="space-y-2">
                      <p className="break-words text-[12px] text-[var(--color-error)]">
                        {mediaProbeError}
                      </p>
                      <button
                        type="button"
                        onClick={() => void runProbe(url)}
                        className="phier-press inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[12px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                      >
                        Retry probe
                      </button>
                    </div>
                  ) : mediaProbe ? (
                    <>
                      <div className="min-w-0 space-y-1">
                        <p
                          className="line-clamp-2 text-[14px] font-semibold text-[var(--color-ink)]"
                          title={mediaProbe.title}
                        >
                          {mediaProbe.title}
                        </p>
                        <p className="font-mono-tabular truncate text-[12px] text-[var(--color-mute)]">
                          {[
                            mediaProbe.uploader,
                            mediaProbe.durationSeconds !== null
                              ? formatDuration(mediaProbe.durationSeconds)
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>

                      <div
                        role="radiogroup"
                        aria-label="Media quality"
                        className="space-y-1"
                      >
                        {mediaProbe.formats.map((opt, idx) => {
                          const selected = selectedPreset === opt.preset;
                          return (
                            <button
                              key={opt.preset}
                              ref={(el) => {
                                formatRadioRefs.current[idx] = el;
                              }}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={selected ? 0 : -1}
                              onKeyDown={(e) => handleFormatKeyDown(e, idx)}
                              onClick={() => setSelectedPreset(opt.preset)}
                              className={`phier-press flex h-9 w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-3 text-left text-[13px] ${
                                selected
                                  ? "border-[var(--color-hairline)] border-l-2 border-l-[var(--color-accent)] bg-[var(--color-surface)] font-medium text-[var(--color-ink)]"
                                  : "border-transparent bg-transparent text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                {opt.audioOnly ? (
                                  <Music
                                    size={15}
                                    strokeWidth={1.5}
                                    className="shrink-0 text-[var(--color-mute)]"
                                  />
                                ) : (
                                  <Film
                                    size={15}
                                    strokeWidth={1.5}
                                    className="shrink-0 text-[var(--color-mute)]"
                                  />
                                )}
                                <span className="truncate">{opt.label}</span>
                              </span>
                              <span className="font-mono-tabular shrink-0 whitespace-nowrap text-[12px] text-[var(--color-mute)]">
                                {opt.filesizeApprox
                                  ? `~${formatBytes(opt.filesizeApprox)}`
                                  : opt.ext.toUpperCase()}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {mediaProbe.isPlaylist ? (
                        <label className="flex items-center gap-2 border-t border-[var(--color-hairline)] pt-3 text-[13px] text-[var(--color-ink)]">
                          <input
                            type="checkbox"
                            checked={mediaPlaylist}
                            onChange={(e) => setMediaPlaylist(e.target.checked)}
                          />
                          <span>
                            Download entire playlist
                            {mediaProbe.playlistCount
                              ? ` (${mediaProbe.playlistCount} items)`
                              : ""}
                          </span>
                        </label>
                      ) : null}
                    </>
                  ) : null}
                </section>

                {transferOptionsFields}
              </div>
            ) : (
              transferOptionsFields
            )}

            {duplicateConflict ? (
              <div
                role="alert"
                className="space-y-3 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3"
              >
                <div>
                  <p className="text-[14px] font-medium text-[var(--color-ink)]">
                    File already exists
                  </p>
                  <p className="font-mono-tabular mt-1 break-all text-[12px] text-[var(--color-body)]">
                    {duplicateConflict.path}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitWithPolicy("auto_rename")}
                    className="phier-press h-8 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
                  >
                    Auto-rename
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitWithPolicy("overwrite")}
                    className="phier-press h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[12px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    Overwrite existing
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicateConflict(null)}
                    className="phier-press h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[12px] font-medium text-[var(--color-body)] hover:bg-[var(--color-inset)]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}

            {error ? (
              <p role="alert" className="text-[12px] text-[var(--color-error)]">
                {error}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6 py-3">
            <button
              type="button"
              onClick={onClose}
              className="phier-press h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || ytDlpMissing || probingMedia}
              className="phier-press h-8 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? "Starting" : "Download"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
