import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  RefreshCw,
  Volume2,
} from "lucide-react";

import {
  ACCENT_PRESETS,
  resolveThemeMode,
  validateAccentContrast,
} from "../lib/theme";
import type {
  AppSettings,
  CategoryRecord,
  ChimeKind,
  DuplicatePolicy,
  MediaToolKind,
  MediaToolsStatus,
  ThemeMode,
  UpdateAvailableInfo,
  UpdateCategoryRequest,
  UpdateProgressEvent,
} from "../types/download";

interface SettingsViewProps {
  settings: AppSettings;
  categories: CategoryRecord[];
  mediaTools: MediaToolsStatus | null;
  appVersion?: string;
  availableUpdate?: UpdateAvailableInfo | null;
  checkingUpdate?: boolean;
  installingUpdate?: boolean;
  updateProgress?: UpdateProgressEvent | null;
  updateCheckMessage?: string | null;
  updateError?: string | null;
  activeDownloadCount?: number;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRegenerateToken: () => Promise<void>;
  onTestSound: (kind?: ChimeKind) => Promise<void>;
  onRefreshMediaTools: () => Promise<void>;
  onInstallMediaTool: (tool: MediaToolKind) => Promise<MediaToolsStatus>;
  onCheckForUpdates?: () => Promise<void>;
  onInstallUpdate?: () => Promise<void>;
  onSaveCategory: (id: string, req: UpdateCategoryRequest) => Promise<void>;
  onPickFolder: (defaultPath?: string | null) => Promise<string | null>;
  onRegisterTorrentAssociations?: () => Promise<void>;
  onNotify?: (message: string, tone?: "success" | "info" | "error") => void;
}

const INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";
const GHOST_BTN =
  "phier-press inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]";
const THEME_MODES: ThemeMode[] = ["light", "dark", "system"];

export function SettingsView({
  settings,
  categories,
  mediaTools,
  appVersion = "1.2.1",
  availableUpdate = null,
  checkingUpdate = false,
  installingUpdate = false,
  updateProgress = null,
  updateCheckMessage = null,
  updateError = null,
  activeDownloadCount = 0,
  onSaveSettings,
  onRegenerateToken,
  onTestSound,
  onRefreshMediaTools,
  onInstallMediaTool,
  onCheckForUpdates,
  onInstallUpdate,
  onSaveCategory,
  onPickFolder,
  onRegisterTorrentAssociations,
  onNotify,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [customHex, setCustomHex] = useState(
    settings.accentColor.startsWith("#") ? settings.accentColor : "",
  );
  const [portInput, setPortInput] = useState(String(settings.loopbackPort));
  const [torrentUploadKb, setTorrentUploadKb] = useState(() =>
    settings.torrentUploadLimitBps
      ? String(Math.round(settings.torrentUploadLimitBps / 1024))
      : "0",
  );
  const [torrentPortInput, setTorrentPortInput] = useState(
    String(settings.torrentListenPort ?? 0),
  );
  const [torrentError, setTorrentError] = useState<string | null>(null);
  const [torrentMessage, setTorrentMessage] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [accentError, setAccentError] = useState<string | null>(null);
  const [desktopError, setDesktopError] = useState<string | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [bridgeMessage, setBridgeMessage] = useState<string | null>(null);
  const [installingTool, setInstallingTool] = useState<MediaToolKind | "all" | null>(
    null,
  );
  const [confirmRestartInSettings, setConfirmRestartInSettings] = useState(false);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [toolsMessage, setToolsMessage] = useState<string | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [savedCategoryId, setSavedCategoryId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const themeRadioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [catEdits, setCatEdits] = useState<
    Record<string, { extensions: string; destinationDir: string }>
  >({});

  useEffect(() => {
    setDraft(settings);
    setPortInput(String(settings.loopbackPort));
    setTorrentUploadKb(
      settings.torrentUploadLimitBps
        ? String(Math.round(settings.torrentUploadLimitBps / 1024))
        : "0",
    );
    setTorrentPortInput(String(settings.torrentListenPort ?? 0));
    if (settings.accentColor.startsWith("#")) {
      setCustomHex(settings.accentColor);
    }
  }, [settings]);

  useEffect(() => {
    const next: Record<string, { extensions: string; destinationDir: string }> =
      {};
    for (const c of categories) {
      next[c.id] = {
        extensions: c.extensions.join(", "),
        destinationDir: c.destinationDir ?? "",
      };
    }
    setCatEdits(next);
  }, [categories]);

  const resolvedTheme = resolveThemeMode(settings.themeMode);

  async function commitGeneralSettings(next: AppSettings) {
    setSaving(true);
    setSaveMessage(null);
    setGeneralError(null);
    try {
      await onSaveSettings(next);
      setDraft(next);
      setSaveMessage("Saved");
      onNotify?.("Preferences saved", "success");
    } catch (err) {
      setGeneralError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function commitAppearancePatch(
    patch: Partial<Pick<AppSettings, "themeMode" | "accentColor">>,
  ) {
    setSaving(true);
    setAccentError(null);
    const next = { ...settings, ...patch };
    try {
      await onSaveSettings(next);
    } catch (err) {
      setAccentError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function commitDesktopPatch(
    patch: Partial<
      Pick<
        AppSettings,
        | "closeToTray"
        | "launchOnStartup"
        | "notifyOnComplete"
        | "notifyOnFailure"
        | "notifyOnNeedsRefresh"
        | "notifyOnQueueComplete"
        | "notifyOnBrowserStart"
        | "notificationSoundsEnabled"
        | "clipboardMonitorEnabled"
      >
    >,
  ) {
    setSaving(true);
    setDesktopError(null);
    const next = { ...settings, ...patch };
    setDraft(next);
    try {
      await onSaveSettings(next);
    } catch (err) {
      setDraft(settings);
      setDesktopError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function commitBridgePatch(
    patch: Partial<Pick<AppSettings, "autoStartBrowserDownloads">>,
  ) {
    setSaving(true);
    setBridgeError(null);
    setBridgeMessage(null);
    const next = { ...settings, ...patch };
    setDraft(next);
    try {
      await onSaveSettings(next);
    } catch (err) {
      setDraft(settings);
      setBridgeError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function commitTorrentPatch(
    patch: Partial<
      Pick<
        AppSettings,
        | "torrentDhtEnabled"
        | "torrentSeedOnComplete"
        | "torrentMaxSeedRatioPercent"
        | "torrentUploadLimitBps"
        | "torrentListenPort"
      >
    >,
  ) {
    setSaving(true);
    setTorrentError(null);
    setTorrentMessage(null);
    const next = { ...settings, ...patch };
    setDraft(next);
    try {
      await onSaveSettings(next);
      setTorrentMessage("Saved");
    } catch (err) {
      setDraft(settings);
      setTorrentError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveTorrentLimits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kb = Number.parseInt(torrentUploadKb, 10);
    const port = Number.parseInt(torrentPortInput, 10);
    if (!Number.isFinite(kb) || kb < 0) {
      setTorrentError("Upload limit must be 0 (unlimited) or a positive KB/s value");
      return;
    }
    if (!Number.isFinite(port) || port < 0 || port > 65535) {
      setTorrentError("Listen port must be 0 (automatic) or between 1 and 65535");
      return;
    }
    await commitTorrentPatch({
      torrentUploadLimitBps: kb * 1024,
      torrentListenPort: port,
    });
    onNotify?.("Torrent settings saved", "success");
  }

  async function handleRegisterTorrentAssociations() {
    if (!onRegisterTorrentAssociations) return;
    setSaving(true);
    setTorrentError(null);
    setTorrentMessage(null);
    try {
      await onRegisterTorrentAssociations();
      setTorrentMessage("Registered magnet: & .torrent");
      onNotify?.("Registered PhierDL for magnet: links and .torrent files", "success");
    } catch (err) {
      setTorrentError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestSound() {
    setDesktopError(null);
    try {
      await onTestSound("complete");
    } catch (err) {
      setDesktopError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleInstallTool(tool: MediaToolKind) {
    setInstallingTool(tool);
    setToolsError(null);
    setToolsMessage(null);
    try {
      await onInstallMediaTool(tool);
      const label =
        tool === "yt_dlp" ? "yt-dlp" : tool === "ffmpeg" ? "ffmpeg" : "deno";
      setToolsMessage(`${label} ready`);
    } catch (err) {
      setToolsError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingTool(null);
    }
  }

  async function handleInstallAllMissingTools() {
    const missing: MediaToolKind[] = [];
    if (!mediaTools?.ytDlp.installed) missing.push("yt_dlp");
    if (!mediaTools?.ffmpeg.installed) missing.push("ffmpeg");
    if (!mediaTools?.deno?.installed) missing.push("deno");
    if (missing.length === 0) return;

    setInstallingTool("all");
    setToolsError(null);
    setToolsMessage(null);
    try {
      for (const tool of missing) {
        await onInstallMediaTool(tool);
      }
      setToolsMessage("All media tools ready");
    } catch (err) {
      setToolsError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingTool(null);
    }
  }

  async function handleRefreshTools() {
    setToolsError(null);
    setToolsMessage(null);
    try {
      await onRefreshMediaTools();
    } catch (err) {
      setToolsError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSaveLoopbackPort(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number.parseInt(portInput, 10);
    if (!Number.isFinite(parsed) || parsed < 1024 || parsed > 65535) {
      setBridgeError("Port must be between 1024 and 65535");
      return;
    }
    setSaving(true);
    setBridgeError(null);
    setBridgeMessage(null);
    try {
      await onSaveSettings({ ...settings, loopbackPort: parsed });
      setBridgeMessage("Saved");
      onNotify?.("Loopback port saved", "success");
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyToken() {
    if (!settings.loopbackAuthToken) return;
    try {
      await navigator.clipboard.writeText(settings.loopbackAuthToken);
      setTokenCopied(true);
      onNotify?.("Pairing token copied", "success");
    } catch {
      setTokenCopied(false);
    }
  }

  async function handleRegenerateToken() {
    setSaving(true);
    setBridgeError(null);
    setBridgeMessage(null);
    setTokenCopied(false);
    try {
      await onRegenerateToken();
      setBridgeMessage("Token regenerated");
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleGeneralSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await commitGeneralSettings({
      ...draft,
      defaultMaxConnections: Math.max(
        1,
        Math.min(16, draft.defaultMaxConnections),
      ),
      maxRetries: Math.max(0, Math.min(20, draft.maxRetries)),
    });
  }

  async function handleBrowseDefaultDir() {
    const chosen = await onPickFolder(draft.defaultDownloadDir);
    if (chosen) {
      const next = { ...draft, defaultDownloadDir: chosen };
      setDraft(next);
      await commitGeneralSettings(next);
    }
  }

  async function handleSelectTheme(mode: ThemeMode) {
    await commitAppearancePatch({ themeMode: mode });
  }

  function handleThemeKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp"
    ) {
      return;
    }
    event.preventDefault();
    const delta =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const nextIdx = (index + delta + THEME_MODES.length) % THEME_MODES.length;
    const nextMode = THEME_MODES[nextIdx];
    if (nextMode) {
      themeRadioRefs.current[nextIdx]?.focus();
      void handleSelectTheme(nextMode);
    }
  }

  async function handleSelectPresetAccent(value: string) {
    setAccentError(null);
    if (value.startsWith("#")) {
      setCustomHex(value);
    }
    await commitAppearancePatch({ accentColor: value });
  }

  async function handleApplyCustomHex(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = customHex.trim();
    const validation = validateAccentContrast(trimmed, resolvedTheme);
    if (!validation.valid) {
      setAccentError(validation.error);
      return;
    }
    setAccentError(null);
    await commitAppearancePatch({ accentColor: trimmed.toLowerCase() });
  }

  async function handleSaveCategory(catId: string) {
    const edit = catEdits[catId];
    if (!edit) return;
    setCategoryError(null);
    setSavedCategoryId(null);
    const extensions =
      catId === "other"
        ? []
        : edit.extensions
            .split(",")
            .map((s) => s.trim().replace(/^\./, "").toLowerCase())
            .filter(Boolean);
    try {
      await onSaveCategory(catId, {
        extensions,
        destinationDir: edit.destinationDir.trim()
          ? edit.destinationDir.trim()
          : null,
      });
      setSavedCategoryId(catId);
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleBrowseCategoryDir(catId: string) {
    const edit = catEdits[catId];
    const chosen = await onPickFolder(
      edit?.destinationDir || draft.defaultDownloadDir,
    );
    if (chosen) {
      setCatEdits((prev) => ({
        ...prev,
        [catId]: {
          extensions: prev[catId]?.extensions ?? "",
          destinationDir: chosen,
        },
      }));
    }
  }

  return (
    <div className="phier-scroll @container flex-1 overflow-y-auto p-4 @[640px]:p-6">
      <div className="mx-auto max-w-6xl space-y-4 @[640px]:space-y-5">
        {/* Row 1: General | Appearance */}
        <div className="grid grid-cols-1 items-stretch gap-4 @[900px]:grid-cols-2 @[640px]:gap-5">
          {/* General & Transfers */}
          <section className="flex flex-col rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                General
              </h2>
              {saveMessage ? (
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                  <Check size={16} strokeWidth={1.5} />
                  <span>{saveMessage}</span>
                </span>
              ) : null}
            </div>

            <form
              onSubmit={handleGeneralSubmit}
              className="flex flex-1 flex-col space-y-4"
            >
              <div>
                <label
                  htmlFor="settings-default-dir"
                  className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                >
                  Default download directory
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="settings-default-dir"
                    type="text"
                    value={draft.defaultDownloadDir}
                    onChange={(e) =>
                      setDraft({ ...draft, defaultDownloadDir: e.target.value })
                    }
                    className={`font-mono-tabular ${INPUT_CLASS}`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowseDefaultDir()}
                    className="phier-press inline-flex h-9 shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    <FolderOpen size={16} strokeWidth={1.5} />
                    <span>Browse</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="settings-max-conn"
                    className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                  >
                    Default max connections (1–16)
                  </label>
                  <input
                    id="settings-max-conn"
                    type="number"
                    min={1}
                    max={16}
                    value={draft.defaultMaxConnections}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        defaultMaxConnections:
                          Number.parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className={`font-mono-tabular ${INPUT_CLASS}`}
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="settings-max-retries"
                    className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                  >
                    Retry attempts on transient errors
                  </label>
                  <input
                    id="settings-max-retries"
                    type="number"
                    min={0}
                    max={20}
                    value={draft.maxRetries}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        maxRetries: Number.parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className={`font-mono-tabular ${INPUT_CLASS}`}
                  />
                </div>
              </div>

              <div className="space-y-2 pt-0.5">
                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={draft.autoResumeOnStartup}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        autoResumeOnStartup: e.target.checked,
                      })
                    }
                  />
                  <span>Auto-resume interrupted downloads on startup</span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={draft.autoCategorize}
                    onChange={(e) =>
                      setDraft({ ...draft, autoCategorize: e.target.checked })
                    }
                  />
                  <span>
                    Automatically sort downloads into category subfolders
                  </span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="settings-duplicate-policy"
                  className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                >
                  Duplicate filename policy
                </label>
                <select
                  id="settings-duplicate-policy"
                  value={draft.duplicatePolicy}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      duplicatePolicy: e.target.value as DuplicatePolicy,
                    })
                  }
                  className={INPUT_CLASS}
                >
                  <option value="auto_rename">
                    Auto-rename (file (1).ext)
                  </option>
                  <option value="overwrite">Overwrite existing file</option>
                  <option value="prompt">Prompt before downloading</option>
                </select>
              </div>

              {generalError ? (
                <p
                  role="alert"
                  className="text-[12px] text-[var(--color-error)]"
                >
                  {generalError}
                </p>
              ) : null}

              <div className="mt-auto flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="phier-press h-8 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                >
                  Save preferences
                </button>
              </div>
            </form>
          </section>

          {/* Appearance: Theme & Accent */}
          <section className="flex flex-col rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
            <h2 className="font-mono-tabular mb-4 text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Appearance
            </h2>

            <div className="space-y-5">
              <div>
                <p className="mb-2 text-[14px] font-medium text-[var(--color-ink)]">
                  Theme mode
                </p>
                <div
                  role="radiogroup"
                  aria-label="Theme mode"
                  className="grid grid-cols-3 gap-2"
                >
                  {THEME_MODES.map((mode, idx) => {
                    const selected = settings.themeMode === mode;
                    const label =
                      mode === "light"
                        ? "Light"
                        : mode === "dark"
                          ? "Dark"
                          : "System";
                    return (
                      <button
                        key={mode}
                        ref={(el) => {
                          themeRadioRefs.current[idx] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onKeyDown={(e) => handleThemeKeyDown(e, idx)}
                        onClick={() => void handleSelectTheme(mode)}
                        className={`phier-press h-9 rounded-[var(--radius-sm)] border text-[14px] font-medium ${
                          selected
                            ? "border-[var(--color-accent)] bg-[var(--color-canvas)] text-[var(--color-ink)]"
                            : "border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-1 text-[14px] font-medium text-[var(--color-ink)]">
                  Accent color
                </p>
                <p className="mb-3 text-[12px] text-[var(--color-mute)]">
                  Applies strictly to active progress fills, selected indicators,
                  and focus rings.
                </p>

                <div className="flex flex-wrap gap-2">
                  {ACCENT_PRESETS.map((preset) => {
                    const isSelected =
                      settings.accentColor.toLowerCase() ===
                      preset.value.toLowerCase();
                    const swatchColor =
                      resolvedTheme === "dark"
                        ? preset.darkHex
                        : preset.lightHex;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          void handleSelectPresetAccent(preset.value)
                        }
                        className={`phier-press inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border px-3 text-[12px] font-medium ${
                          isSelected
                            ? "border-[var(--color-accent)] bg-[var(--color-canvas)] text-[var(--color-ink)]"
                            : "border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 rounded-full border border-[var(--color-hairline)]"
                          style={{ backgroundColor: swatchColor }}
                        />
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={handleApplyCustomHex}
                  className="mt-4 flex flex-wrap items-end gap-2"
                >
                  <div className="w-48">
                    <label
                      htmlFor="custom-accent-hex"
                      className="mb-1 block text-[12px] text-[var(--color-mute)]"
                    >
                      Custom hex (min 4.5:1 contrast)
                    </label>
                    <input
                      id="custom-accent-hex"
                      type="text"
                      value={customHex}
                      onChange={(e) => {
                        setCustomHex(e.target.value);
                        setAccentError(null);
                      }}
                      placeholder="#0070f3"
                      className={`font-mono-tabular ${INPUT_CLASS}`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="phier-press inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    Apply accent
                  </button>
                </form>

                {accentError ? (
                  <p
                    role="alert"
                    className="mt-2 text-[12px] text-[var(--color-error)]"
                  >
                    {accentError}
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        </div>

        {/* Row 2: Desktop & Notifications | Browser Integration */}
        <div className="grid grid-cols-1 items-stretch gap-4 @[900px]:grid-cols-2 @[640px]:gap-5">
          {/* Desktop Tray, Notifications & Clipboard */}
          <section className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
            <h2 className="font-mono-tabular mb-4 text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Desktop & Notifications
            </h2>

            <div className="space-y-4">
              <div className="space-y-2">
                <p className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                  System tray, startup & clipboard
                </p>
                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.launchOnStartup}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        launchOnStartup: e.target.checked,
                      })
                    }
                  />
                  <span>
                    Launch PhierDL on Windows startup (starts in system tray)
                  </span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.closeToTray}
                    onChange={(e) =>
                      void commitDesktopPatch({ closeToTray: e.target.checked })
                    }
                  />
                  <span>Minimize to system tray when closing window</span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.clipboardMonitorEnabled}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        clipboardMonitorEnabled: e.target.checked,
                      })
                    }
                  />
                  <span>
                    Monitor clipboard for downloadable URLs (quiet in-app banner)
                  </span>
                </label>
              </div>

              <div className="space-y-2 border-t border-[var(--color-hairline)] pt-4">
                <p className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                  Native desktop notifications
                </p>
                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.notifyOnComplete}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        notifyOnComplete: e.target.checked,
                      })
                    }
                  />
                  <span>Notify on download completion</span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.notifyOnFailure}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        notifyOnFailure: e.target.checked,
                      })
                    }
                  />
                  <span>Notify on download failure</span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.notifyOnNeedsRefresh}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        notifyOnNeedsRefresh: e.target.checked,
                      })
                    }
                  />
                  <span>Notify when a download link expires</span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.notifyOnQueueComplete}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        notifyOnQueueComplete: e.target.checked,
                      })
                    }
                  />
                  <span>Notify when a queue finishes all downloads</span>
                </label>

                <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={settings.notifyOnBrowserStart}
                    onChange={(e) =>
                      void commitDesktopPatch({
                        notifyOnBrowserStart: e.target.checked,
                      })
                    }
                  />
                  <span>Notify when a browser download starts silently</span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                    <input
                      type="checkbox"
                      checked={settings.notificationSoundsEnabled}
                      onChange={(e) =>
                        void commitDesktopPatch({
                          notificationSoundsEnabled: e.target.checked,
                        })
                      }
                    />
                    <span>Enable notification sounds</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleTestSound()}
                    className={GHOST_BTN}
                  >
                    <Volume2 size={16} strokeWidth={1.5} />
                    <span>Test sound</span>
                  </button>
                </div>
              </div>

              {desktopError ? (
                <p
                  role="alert"
                  className="text-[12px] text-[var(--color-error)]"
                >
                  {desktopError}
                </p>
              ) : null}
            </div>
          </section>

          {/* Browser Integration (127.0.0.1 loopback bridge) */}
          <section className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                Browser integration
              </h2>
              {bridgeMessage ? (
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                  <Check size={16} strokeWidth={1.5} />
                  <span>{bridgeMessage}</span>
                </span>
              ) : null}
            </div>

            <div className="space-y-4">
              <p className="text-[12px] text-[var(--color-mute)]">
                Local HTTP bridge bound strictly to{" "}
                <span className="font-mono-tabular text-[var(--color-ink)]">
                  127.0.0.1:{settings.loopbackPort}
                </span>{" "}
                for the PhierDL Manifest V3 companion extension.
              </p>

              <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                <input
                  type="checkbox"
                  checked={settings.autoStartBrowserDownloads}
                  onChange={(e) =>
                    void commitBridgePatch({
                      autoStartBrowserDownloads: e.target.checked,
                    })
                  }
                />
                <span>Auto-start browser downloads silently</span>
              </label>

              <form
                onSubmit={handleSaveLoopbackPort}
                className="flex flex-wrap items-end gap-2"
              >
                <div className="w-40">
                  <label
                    htmlFor="settings-loopback-port"
                    className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                  >
                    Loopback port
                  </label>
                  <input
                    id="settings-loopback-port"
                    type="number"
                    min={1024}
                    max={65535}
                    value={portInput}
                    onChange={(e) => {
                      setPortInput(e.target.value);
                      setBridgeError(null);
                    }}
                    className={`font-mono-tabular ${INPUT_CLASS}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="phier-press inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
                >
                  Save port
                </button>
              </form>

              <div>
                <label
                  htmlFor="settings-pairing-token"
                  className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                >
                  Pairing token
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="settings-pairing-token"
                    type="text"
                    readOnly
                    value={settings.loopbackAuthToken}
                    className={`font-mono-tabular min-w-[180px] flex-1 ${INPUT_CLASS}`}
                  />
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyToken()}
                      className="phier-press inline-flex h-9 shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                    >
                      {tokenCopied ? (
                        <Check size={16} strokeWidth={1.5} />
                      ) : (
                        <Copy size={16} strokeWidth={1.5} />
                      )}
                      <span>{tokenCopied ? "Copied" : "Copy token"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleRegenerateToken()}
                      className="phier-press inline-flex h-9 shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
                    >
                      <RefreshCw size={16} strokeWidth={1.5} />
                      <span>Regenerate</span>
                    </button>
                  </div>
                </div>
              </div>

              {bridgeError ? (
                <p
                  role="alert"
                  className="text-[12px] text-[var(--color-error)]"
                >
                  {bridgeError}
                </p>
              ) : null}
            </div>
          </section>
        </div>

        {/* Row 3: Media tools (full-width 3-up tiles) */}
        <section
          aria-label="Media tools"
          className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                Media tools
              </h2>
              <p className="mt-1 text-[12px] text-[var(--color-mute)]">
                Used for YouTube and video-site downloads. PhierDL checks its
                managed bin folder first and automatically reuses system PATH
                tools when available.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {toolsMessage ? (
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                  <Check size={16} strokeWidth={1.5} />
                  <span>{toolsMessage}</span>
                </span>
              ) : null}
              {!mediaTools?.ytDlp.installed ||
              !mediaTools?.ffmpeg.installed ||
              !mediaTools?.deno?.installed ? (
                <button
                  type="button"
                  disabled={installingTool !== null}
                  onClick={() => void handleInstallAllMissingTools()}
                  className="phier-press inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                >
                  <Download size={16} strokeWidth={1.5} />
                  <span>
                    {installingTool === "all" ? "Installing..." : "Install all"}
                  </span>
                </button>
              ) : null}
              <button
                type="button"
                disabled={installingTool !== null}
                onClick={() => void handleRefreshTools()}
                className={GHOST_BTN}
              >
                <RefreshCw size={16} strokeWidth={1.5} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 @[860px]:grid-cols-3">
            {(
              [
                {
                  kind: "yt_dlp" as const,
                  label: "yt-dlp",
                  info: mediaTools?.ytDlp ?? null,
                  desc: "Stream probing and video/audio downloads",
                },
                {
                  kind: "ffmpeg" as const,
                  label: "ffmpeg",
                  info: mediaTools?.ffmpeg ?? null,
                  desc: "Video/audio MP4 muxing and MP3/M4A extraction",
                },
                {
                  kind: "deno" as const,
                  label: "deno",
                  info: mediaTools?.deno ?? null,
                  desc: "JavaScript runtime for YouTube stream extraction",
                },
              ] as const
            ).map(({ kind, label, info, desc }) => {
              const installed = Boolean(info?.installed);
              const busy = installingTool === kind || installingTool === "all";
              const sourceLabel =
                info?.source === "managed"
                  ? "Managed"
                  : info?.source === "system"
                    ? "System PATH"
                    : "Missing";
              return (
                <div
                  key={kind}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5 sm:flex-nowrap"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-[14px] font-medium text-[var(--color-ink)]">
                        {label}
                      </span>
                      <span className="font-mono-tabular inline-flex h-6 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-body)]">
                        {sourceLabel}
                      </span>
                      {info?.version ? (
                        <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                          {info.version}
                        </span>
                      ) : null}
                    </div>
                    <p
                      className="mt-1 truncate text-[12px] text-[var(--color-mute)]"
                      title={info?.path ?? desc}
                    >
                      {info?.path ?? desc}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={installingTool !== null}
                    onClick={() => void handleInstallTool(kind)}
                    className={
                      installed
                        ? GHOST_BTN
                        : "phier-press inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                    }
                  >
                    <Download size={16} strokeWidth={1.5} />
                    <span>
                      {busy
                        ? installed
                          ? `Updating ${label}...`
                          : `Installing ${label}...`
                        : installed
                          ? `Update ${label}`
                          : `Install ${label}`}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          {toolsError ? (
            <p
              role="alert"
              className="mt-3 text-[12px] text-[var(--color-error)]"
            >
              {toolsError}
            </p>
          ) : null}
        </section>

        {/* App Updates */}
        <section
          aria-label="App updates"
          className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                  App updates
                </h2>
                <span className="font-mono-tabular inline-flex h-5 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2 text-[12px] text-[var(--color-body)]">
                  v{appVersion}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[var(--color-mute)]">
                Signed releases are verified automatically against GitHub
                Releases before installing.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {onCheckForUpdates ? (
                <button
                  type="button"
                  disabled={checkingUpdate || installingUpdate}
                  onClick={() => {
                    setConfirmRestartInSettings(false);
                    void onCheckForUpdates();
                  }}
                  className={GHOST_BTN}
                >
                  <RefreshCw size={16} strokeWidth={1.5} />
                  <span>
                    {checkingUpdate ? "Checking..." : "Check for updates"}
                  </span>
                </button>
              ) : null}

              {availableUpdate && onInstallUpdate ? (
                confirmRestartInSettings ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] text-[var(--color-body)]">
                      {activeDownloadCount} active{" "}
                      {activeDownloadCount === 1 ? "download" : "downloads"}.
                      Restart now?
                    </span>
                    <button
                      type="button"
                      disabled={installingUpdate}
                      onClick={() => {
                        setConfirmRestartInSettings(false);
                        void onInstallUpdate();
                      }}
                      className="phier-press inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[13px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                    >
                      <span>Confirm restart</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRestartInSettings(false)}
                      className={GHOST_BTN}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => {
                      if (activeDownloadCount > 0) {
                        setConfirmRestartInSettings(true);
                      } else {
                        void onInstallUpdate();
                      }
                    }}
                    className="phier-press inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
                  >
                    <Download size={16} strokeWidth={1.5} />
                    <span>
                      {installingUpdate
                        ? updateProgress?.stage === "installing"
                          ? "Installing..."
                          : "Downloading..."
                        : `Update to v${availableUpdate.version}`}
                    </span>
                  </button>
                )
              ) : null}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-hairline)] pt-3">
            <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
              <input
                type="checkbox"
                checked={settings.autoCheckUpdates ?? true}
                onChange={(e) =>
                  void onSaveSettings({
                    ...settings,
                    autoCheckUpdates: e.target.checked,
                  })
                }
              />
              <span>Check for updates automatically on startup</span>
            </label>

            {updateCheckMessage ? (
              <span className="text-[12px] text-[var(--color-mute)]">
                {updateCheckMessage}
              </span>
            ) : null}
          </div>

          {updateError ? (
            <p
              role="alert"
              className="mt-2 text-[12px] text-[var(--color-error)]"
            >
              {updateError}
            </p>
          ) : null}
        </section>

        {/* Row 4b: BitTorrent settings */}
        <section
          aria-label="Torrents"
          className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                Torrents
              </h2>
              <p className="mt-1 text-[12px] text-[var(--color-mute)]">
                Pure-Rust BitTorrent engine (DHT, PEX, uTP, HTTP/UDP trackers).
                Lazy-initialized only when torrents are added.
              </p>
            </div>
            {torrentMessage ? (
              <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                <Check size={16} strokeWidth={1.5} />
                <span>{torrentMessage}</span>
              </span>
            ) : null}
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                <input
                  type="checkbox"
                  checked={settings.torrentDhtEnabled ?? true}
                  onChange={(e) =>
                    void commitTorrentPatch({
                      torrentDhtEnabled: e.target.checked,
                    })
                  }
                />
                <span>Enable DHT peer discovery (magnet links without trackers)</span>
              </label>

              <label className="flex items-center gap-2 text-[14px] text-[var(--color-ink)]">
                <input
                  type="checkbox"
                  checked={settings.torrentSeedOnComplete ?? false}
                  onChange={(e) =>
                    void commitTorrentPatch({
                      torrentSeedOnComplete: e.target.checked,
                    })
                  }
                />
                <span>Continue seeding after download completes</span>
              </label>
            </div>

            {settings.torrentSeedOnComplete ? (
              <div className="max-w-xs">
                <label
                  htmlFor="settings-torrent-ratio"
                  className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                >
                  Stop seeding at share ratio
                </label>
                <select
                  id="settings-torrent-ratio"
                  value={String(settings.torrentMaxSeedRatioPercent ?? 100)}
                  onChange={(e) =>
                    void commitTorrentPatch({
                      torrentMaxSeedRatioPercent: Number.parseInt(
                        e.target.value,
                        10,
                      ),
                    })
                  }
                  className={INPUT_CLASS}
                >
                  <option value="100">1.0× (recommended)</option>
                  <option value="200">2.0×</option>
                  <option value="500">5.0×</option>
                  <option value="0">Unlimited (manual stop)</option>
                </select>
              </div>
            ) : null}

            <form
              onSubmit={handleSaveTorrentLimits}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="w-44">
                <label
                  htmlFor="settings-torrent-upload"
                  className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                >
                  Upload limit (KB/s, 0 = off)
                </label>
                <input
                  id="settings-torrent-upload"
                  type="number"
                  min={0}
                  value={torrentUploadKb}
                  onChange={(e) => {
                    setTorrentUploadKb(e.target.value);
                    setTorrentError(null);
                  }}
                  className={`font-mono-tabular ${INPUT_CLASS}`}
                />
              </div>

              <div className="w-44">
                <label
                  htmlFor="settings-torrent-port"
                  className="mb-1 block text-[14px] font-medium text-[var(--color-ink)]"
                >
                  Listen port (0 = auto)
                </label>
                <input
                  id="settings-torrent-port"
                  type="number"
                  min={0}
                  max={65535}
                  value={torrentPortInput}
                  onChange={(e) => {
                    setTorrentPortInput(e.target.value);
                    setTorrentError(null);
                  }}
                  className={`font-mono-tabular ${INPUT_CLASS}`}
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="phier-press inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
              >
                Save torrent limits
              </button>

              {onRegisterTorrentAssociations ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRegisterTorrentAssociations()}
                  className="phier-press inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
                >
                  Register magnet: &amp; .torrent handler
                </button>
              ) : null}
            </form>

            {torrentError ? (
              <p
                role="alert"
                className="text-[12px] text-[var(--color-error)]"
              >
                {torrentError}
              </p>
            ) : null}
          </div>
        </section>

        {/* Row 4: Categories (full-width responsive 2-column grid) */}
        <section className="rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Categories
            </h2>
            {categoryError ? (
              <p role="alert" className="text-[12px] text-[var(--color-error)]">
                {categoryError}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-3 @[760px]:grid-cols-2">
            {categories.map((cat) => {
              const edit = catEdits[cat.id] ?? {
                extensions: cat.extensions.join(", "),
                destinationDir: cat.destinationDir ?? "",
              };
              const isOther = cat.id === "other";
              return (
                <div
                  key={cat.id}
                  className="space-y-2.5 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[14px] font-medium text-[var(--color-ink)]">
                        {cat.name}
                      </span>
                      {savedCategoryId === cat.id ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-[var(--color-mute)]">
                          <Check size={14} strokeWidth={1.5} />
                          <span>Saved</span>
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSaveCategory(cat.id)}
                      className={GHOST_BTN}
                    >
                      Save {cat.name}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label
                        htmlFor={`cat-ext-${cat.id}`}
                        className="mb-1 block text-[12px] text-[var(--color-mute)]"
                      >
                        Extensions
                      </label>
                      <input
                        id={`cat-ext-${cat.id}`}
                        type="text"
                        disabled={isOther}
                        value={isOther ? "" : edit.extensions}
                        onChange={(e) => {
                          const value = e.target.value;
                          setCatEdits((prev) => ({
                            ...prev,
                            [cat.id]: {
                              extensions: value,
                              destinationDir:
                                prev[cat.id]?.destinationDir ?? "",
                            },
                          }));
                        }}
                        placeholder={
                          isOther
                            ? "Fallback for unmatched extensions"
                            : "pdf, txt, md"
                        }
                        className={`font-mono-tabular ${INPUT_CLASS} disabled:opacity-60`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label
                        htmlFor={`cat-dir-${cat.id}`}
                        className="mb-1 block text-[12px] text-[var(--color-mute)]"
                      >
                        Custom folder (optional)
                      </label>
                      <div className="flex gap-1">
                        <input
                          id={`cat-dir-${cat.id}`}
                          type="text"
                          value={edit.destinationDir}
                          onChange={(e) => {
                            const value = e.target.value;
                            setCatEdits((prev) => ({
                              ...prev,
                              [cat.id]: {
                                extensions: prev[cat.id]?.extensions ?? "",
                                destinationDir: value,
                              },
                            }));
                          }}
                          placeholder={`${draft.defaultDownloadDir}/${cat.name}`}
                          className={`font-mono-tabular ${INPUT_CLASS}`}
                        />
                        <button
                          type="button"
                          aria-label={`Browse folder for ${cat.name}`}
                          onClick={() => void handleBrowseCategoryDir(cat.id)}
                          className="phier-press flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
                        >
                          <FolderOpen size={16} strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
