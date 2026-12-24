import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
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

type SettingsTab =
  | "general"
  | "appearance"
  | "desktop"
  | "browser"
  | "bittorrent"
  | "media"
  | "categories"
  | "updates";

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "desktop", label: "Desktop" },
  { id: "browser", label: "Browser" },
  { id: "bittorrent", label: "BitTorrent" },
  { id: "media", label: "Media Tools" },
  { id: "categories", label: "Categories" },
  { id: "updates", label: "Updates" },
];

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
  onCheckMediaToolsUpdates?: () => Promise<void>;
  onInstallMediaTool: (tool: MediaToolKind) => Promise<MediaToolsStatus>;
  onCheckForUpdates?: () => Promise<void>;
  onInstallUpdate?: () => Promise<void>;
  onSaveCategory: (id: string, req: UpdateCategoryRequest) => Promise<void>;
  onPickFolder: (defaultPath?: string | null) => Promise<string | null>;
  onRegisterTorrentAssociations?: () => Promise<void>;
  onNotify?: (message: string, tone?: "success" | "info" | "error") => void;
}

const IS_MACOS =
  typeof navigator !== "undefined" &&
  /mac/i.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`);

const INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";
const GHOST_BTN =
  "phier-press inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50";
const PRIMARY_BTN =
  "phier-press inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-[13px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50";
const THEME_MODES: ThemeMode[] = ["light", "dark", "system"];

function SettingRow({
  label,
  description,
  htmlFor,
  children,
}: {
  label: string;
  description?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
      <div className="min-w-0 sm:w-72 sm:shrink-0">
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            className="block text-[14px] font-medium text-[var(--color-ink)]"
          >
            {label}
          </label>
        ) : (
          <div className="text-[14px] font-medium text-[var(--color-ink)]">
            {label}
          </div>
        )}
        {description ? (
          <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--color-mute)]">
            {description}
          </p>
        ) : null}
      </div>
      <div className="min-w-0 flex-1 sm:max-w-lg">{children}</div>
    </div>
  );
}

function CheckboxRow({
  label,
  description,
  checked,
  disabled,
  onChange,
  trailing,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <label
        className={`flex min-w-0 flex-1 items-start gap-3 ${
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0"
        />
        <span className="min-w-0">
          <span className="block text-[14px] font-medium text-[var(--color-ink)]">
            {label}
          </span>
          {description ? (
            <span className="mt-0.5 block text-[12px] leading-relaxed text-[var(--color-mute)]">
              {description}
            </span>
          ) : null}
        </span>
      </label>
      {trailing ? <div className="shrink-0">{trailing}</div> : null}
    </div>
  );
}

export function SettingsView({
  settings,
  categories,
  mediaTools,
  appVersion = "1.2.7",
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
  onCheckMediaToolsUpdates,
  onInstallMediaTool,
  onCheckForUpdates,
  onInstallUpdate,
  onSaveCategory,
  onPickFolder,
  onRegisterTorrentAssociations,
  onNotify,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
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
  const [installingTool, setInstallingTool] = useState<
    MediaToolKind | "all" | null
  >(null);
  const [checkingToolsUpdates, setCheckingToolsUpdates] = useState(false);
  const checkedToolsOnceRef = useRef(false);
  const [confirmRestartInSettings, setConfirmRestartInSettings] =
    useState(false);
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

  // Automatically check upstream Media Tool versions once when the Media Tools tab opens.
  useEffect(() => {
    if (
      activeTab !== "media" ||
      checkedToolsOnceRef.current ||
      !onCheckMediaToolsUpdates
    ) {
      return;
    }
    checkedToolsOnceRef.current = true;
    setCheckingToolsUpdates(true);
    void onCheckMediaToolsUpdates()
      .catch(() => {
        // Silent background check: keep local status visible if offline.
      })
      .finally(() => {
        setCheckingToolsUpdates(false);
      });
  }, [activeTab, onCheckMediaToolsUpdates]);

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
        | "trayReleaseWebview"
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
      setTorrentError(
        "Upload limit must be 0 (unlimited) or a positive KB/s value",
      );
      return;
    }
    if (!Number.isFinite(port) || port < 0 || port > 65535) {
      setTorrentError(
        "Listen port must be 0 (automatic) or between 1 and 65535",
      );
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
      onNotify?.(
        "Registered PhierDL for magnet: links and .torrent files",
        "success",
      );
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
      if (onCheckMediaToolsUpdates) {
        try {
          await onCheckMediaToolsUpdates();
        } catch {
          // Local install succeeded even if follow-up check failed offline.
        }
      }
      const label =
        tool === "yt_dlp" ? "yt-dlp" : tool === "ffmpeg" ? "ffmpeg" : "deno";
      setToolsMessage(`${label} is up to date`);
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

  async function handleCheckToolsUpdates() {
    setToolsError(null);
    setToolsMessage(null);
    setCheckingToolsUpdates(true);
    try {
      if (onCheckMediaToolsUpdates) {
        await onCheckMediaToolsUpdates();
        setToolsMessage("Checked latest versions");
      } else {
        await onRefreshMediaTools();
      }
    } catch (err) {
      setToolsError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingToolsUpdates(false);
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
    <div className="phier-scroll flex-1 overflow-y-auto px-6 py-6 md:px-10">
      <div className="mx-auto max-w-4xl">
        {/* Clean flat header */}
        <header className="mb-5">
          <p className="text-[13px] text-[var(--color-mute)]">
            Manage transfer defaults, appearance, tray memory, integrations,
            media tools, and updates.
          </p>
        </header>

        {/* Horizontal underline tab bar (Untitled UI reference) */}
        <nav
          role="tablist"
          aria-label="Settings sections"
          className="mb-6 flex items-center gap-1 overflow-x-auto border-b border-[var(--color-hairline)]"
        >
          {SETTINGS_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 whitespace-nowrap px-3 pb-3 pt-1 text-[13px] font-medium transition ${
                  active
                    ? "text-[var(--color-ink)]"
                    : "text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                }`}
              >
                <span>{tab.label}</span>
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--color-accent)]"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* General tab */}
        {activeTab === "general" ? (
          <section aria-label="General" role="tabpanel">
            <form
              onSubmit={handleGeneralSubmit}
              className="divide-y divide-[var(--color-hairline)]"
            >
              <SettingRow
                label="Default download directory"
                description="Where new downloads are saved when no category override applies."
                htmlFor="settings-default-dir"
              >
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
                    className="phier-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    <FolderOpen size={15} strokeWidth={1.5} />
                    <span>Browse</span>
                  </button>
                </div>
              </SettingRow>

              <SettingRow
                label="Default max connections"
                description="Parallel byte-range segments per HTTP download (1–16)."
                htmlFor="settings-max-conn"
              >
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
                  className={`font-mono-tabular max-w-[140px] ${INPUT_CLASS}`}
                />
              </SettingRow>

              <SettingRow
                label="Retry attempts"
                description="Automatic retries on transient network errors (0–20)."
                htmlFor="settings-max-retries"
              >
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
                  className={`font-mono-tabular max-w-[140px] ${INPUT_CLASS}`}
                />
              </SettingRow>

              <SettingRow
                label="Duplicate filename policy"
                description="Choose how PhierDL handles collisions in the destination folder."
                htmlFor="settings-duplicate-policy"
              >
                <select
                  id="settings-duplicate-policy"
                  value={draft.duplicatePolicy}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      duplicatePolicy: e.target.value as DuplicatePolicy,
                    })
                  }
                  className={`max-w-xs ${INPUT_CLASS}`}
                >
                  <option value="auto_rename">
                    Auto-rename (file (1).ext)
                  </option>
                  <option value="overwrite">Overwrite existing file</option>
                  <option value="prompt">Prompt before downloading</option>
                </select>
              </SettingRow>

              <CheckboxRow
                label="Auto-resume interrupted downloads on startup"
                description="Automatically continue paused or interrupted transfers when PhierDL opens."
                checked={draft.autoResumeOnStartup}
                onChange={(checked) =>
                  setDraft({ ...draft, autoResumeOnStartup: checked })
                }
              />

              <CheckboxRow
                label="Automatically sort downloads into category subfolders"
                description="Route files into Video, Audio, Documents, Archives, Software, or Images."
                checked={draft.autoCategorize}
                onChange={(checked) =>
                  setDraft({ ...draft, autoCategorize: checked })
                }
              />

              <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                <div className="text-[12px]">
                  {generalError ? (
                    <span role="alert" className="text-[var(--color-error)]">
                      {generalError}
                    </span>
                  ) : saveMessage ? (
                    <span className="inline-flex items-center gap-1 text-[var(--color-mute)]">
                      <Check size={14} strokeWidth={1.5} />
                      <span>{saveMessage}</span>
                    </span>
                  ) : null}
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className={PRIMARY_BTN}
                >
                  Save preferences
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {/* Appearance tab */}
        {activeTab === "appearance" ? (
          <section
            aria-label="Appearance"
            role="tabpanel"
            className="divide-y divide-[var(--color-hairline)]"
          >
            <SettingRow
              label="Theme mode"
              description={
                IS_MACOS
                  ? "Switch between light, dark, or match your macOS appearance."
                  : "Switch between light, dark, or match your Windows theme."
              }
            >
              <div
                role="radiogroup"
                aria-label="Theme mode"
                className="inline-grid w-full max-w-xs grid-cols-3 gap-2"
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
                      className={`phier-press h-9 rounded-[var(--radius-sm)] border text-[13px] font-medium ${
                        selected
                          ? "border-[var(--color-accent)] bg-[var(--color-inset)] text-[var(--color-ink)]"
                          : "border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </SettingRow>

            <SettingRow
              label="Accent color"
              description="Applies strictly to active progress fills, selected indicators, and focus rings."
            >
              <div className="space-y-4">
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
                            ? "border-[var(--color-accent)] bg-[var(--color-inset)] text-[var(--color-ink)]"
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
                  className="flex flex-wrap items-end gap-2"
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
                    className="phier-press inline-flex h-9 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    Apply accent
                  </button>
                </form>

                {accentError ? (
                  <p
                    role="alert"
                    className="text-[12px] text-[var(--color-error)]"
                  >
                    {accentError}
                  </p>
                ) : null}
              </div>
            </SettingRow>
          </section>
        ) : null}

        {/* Desktop & Notifications tab */}
        {activeTab === "desktop" ? (
          <section
            aria-label="Desktop and notifications"
            role="tabpanel"
            className="space-y-6"
          >
            <div>
              <h2 className="mb-1 text-[13px] font-semibold text-[var(--color-ink)]">
                System tray, startup &amp; clipboard
              </h2>
              <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
                <CheckboxRow
                  label={
                    IS_MACOS
                      ? "Launch PhierDL on macOS login (starts in menu bar)"
                      : "Launch PhierDL on Windows startup (starts in system tray)"
                  }
                  checked={settings.launchOnStartup}
                  onChange={(checked) =>
                    void commitDesktopPatch({ launchOnStartup: checked })
                  }
                />

                <CheckboxRow
                  label={
                    IS_MACOS
                      ? "Keep running in menu bar when closing window"
                      : "Minimize to system tray when closing window"
                  }
                  checked={settings.closeToTray}
                  onChange={(checked) =>
                    void commitDesktopPatch({ closeToTray: checked })
                  }
                />

                <CheckboxRow
                  label={
                    IS_MACOS
                      ? "Release UI memory when closed to menu bar"
                      : "Release UI memory when minimized to tray"
                  }
                  description={
                    IS_MACOS
                      ? "Tears down WKWebView while idle and recreates the window on demand. Downloads, browser handoffs, and notifications stay active."
                      : "Tears down WebView2 while idle (~159 MB down to ~7 MB) and recreates the window on demand. Downloads, browser handoffs, and notifications stay active."
                  }
                  checked={settings.trayReleaseWebview ?? true}
                  disabled={!settings.closeToTray}
                  onChange={(checked) =>
                    void commitDesktopPatch({ trayReleaseWebview: checked })
                  }
                />

                <CheckboxRow
                  label="Monitor clipboard for downloadable URLs (quiet in-app banner)"
                  checked={settings.clipboardMonitorEnabled}
                  onChange={(checked) =>
                    void commitDesktopPatch({
                      clipboardMonitorEnabled: checked,
                    })
                  }
                />
              </div>
            </div>

            <div>
              <h2 className="mb-1 text-[13px] font-semibold text-[var(--color-ink)]">
                Native desktop notifications
              </h2>
              <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
                <CheckboxRow
                  label="Notify on download completion"
                  checked={settings.notifyOnComplete}
                  onChange={(checked) =>
                    void commitDesktopPatch({ notifyOnComplete: checked })
                  }
                />
                <CheckboxRow
                  label="Notify on download failure"
                  checked={settings.notifyOnFailure}
                  onChange={(checked) =>
                    void commitDesktopPatch({ notifyOnFailure: checked })
                  }
                />
                <CheckboxRow
                  label="Notify when a download link expires"
                  checked={settings.notifyOnNeedsRefresh}
                  onChange={(checked) =>
                    void commitDesktopPatch({ notifyOnNeedsRefresh: checked })
                  }
                />
                <CheckboxRow
                  label="Notify when a queue finishes all downloads"
                  checked={settings.notifyOnQueueComplete}
                  onChange={(checked) =>
                    void commitDesktopPatch({ notifyOnQueueComplete: checked })
                  }
                />
                <CheckboxRow
                  label="Notify when a browser download starts silently"
                  checked={settings.notifyOnBrowserStart}
                  onChange={(checked) =>
                    void commitDesktopPatch({ notifyOnBrowserStart: checked })
                  }
                />
                <CheckboxRow
                  label="Enable notification sounds"
                  checked={settings.notificationSoundsEnabled}
                  onChange={(checked) =>
                    void commitDesktopPatch({
                      notificationSoundsEnabled: checked,
                    })
                  }
                  trailing={
                    <button
                      type="button"
                      onClick={() => void handleTestSound()}
                      className={GHOST_BTN}
                    >
                      <Volume2 size={15} strokeWidth={1.5} />
                      <span>Test sound</span>
                    </button>
                  }
                />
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
          </section>
        ) : null}

        {/* Browser Integration tab */}
        {activeTab === "browser" ? (
          <section
            aria-label="Browser integration"
            role="tabpanel"
            className="divide-y divide-[var(--color-hairline)]"
          >
            <CheckboxRow
              label="Auto-start browser downloads silently"
              description={`Local HTTP bridge bound strictly to 127.0.0.1:${settings.loopbackPort} for the PhierDL Manifest V3 companion extension.`}
              checked={settings.autoStartBrowserDownloads}
              onChange={(checked) =>
                void commitBridgePatch({ autoStartBrowserDownloads: checked })
              }
            />

            <SettingRow
              label="Loopback port"
              description="Port on 127.0.0.1 used by PhierDL Companion (1024–65535)."
              htmlFor="settings-loopback-port"
            >
              <form
                onSubmit={handleSaveLoopbackPort}
                className="flex items-center gap-2"
              >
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
                  className={`font-mono-tabular max-w-[140px] ${INPUT_CLASS}`}
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="phier-press inline-flex h-9 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
                >
                  Save port
                </button>
              </form>
            </SettingRow>

            <SettingRow
              label="Pairing token"
              description="Paste into PhierDL Companion to authenticate browser handoffs."
              htmlFor="settings-pairing-token"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="settings-pairing-token"
                    type="text"
                    readOnly
                    value={settings.loopbackAuthToken}
                    className={`font-mono-tabular min-w-[180px] flex-1 ${INPUT_CLASS}`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyToken()}
                    className="phier-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]"
                  >
                    {tokenCopied ? (
                      <Check size={15} strokeWidth={1.5} />
                    ) : (
                      <Copy size={15} strokeWidth={1.5} />
                    )}
                    <span>{tokenCopied ? "Copied" : "Copy token"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleRegenerateToken()}
                    className="phier-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
                  >
                    <RefreshCw size={15} strokeWidth={1.5} />
                    <span>Regenerate</span>
                  </button>
                </div>
                {bridgeMessage ? (
                  <p className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                    <Check size={14} strokeWidth={1.5} />
                    <span>{bridgeMessage}</span>
                  </p>
                ) : null}
                {bridgeError ? (
                  <p
                    role="alert"
                    className="text-[12px] text-[var(--color-error)]"
                  >
                    {bridgeError}
                  </p>
                ) : null}
              </div>
            </SettingRow>
          </section>
        ) : null}

        {/* BitTorrent tab */}
        {activeTab === "bittorrent" ? (
          <div role="tabpanel">
            <section
              aria-label="Torrents"
              className="divide-y divide-[var(--color-hairline)]"
            >
            <CheckboxRow
              label="Enable DHT peer discovery (magnet links without trackers)"
              description="Pure-Rust BitTorrent engine (DHT, PEX, uTP, HTTP/UDP trackers)."
              checked={settings.torrentDhtEnabled ?? true}
              onChange={(checked) =>
                void commitTorrentPatch({ torrentDhtEnabled: checked })
              }
            />

            <CheckboxRow
              label="Continue seeding after download completes"
              checked={settings.torrentSeedOnComplete ?? false}
              onChange={(checked) =>
                void commitTorrentPatch({ torrentSeedOnComplete: checked })
              }
            />

            {settings.torrentSeedOnComplete ? (
              <SettingRow
                label="Stop seeding at share ratio"
                htmlFor="settings-torrent-ratio"
              >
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
                  className={`max-w-xs ${INPUT_CLASS}`}
                >
                  <option value="100">1.0× (recommended)</option>
                  <option value="200">2.0×</option>
                  <option value="500">5.0×</option>
                  <option value="0">Unlimited (manual stop)</option>
                </select>
              </SettingRow>
            ) : null}

            <SettingRow
              label="Upload limit & listen port"
              description="0 = unlimited upload / automatic ephemeral port."
              htmlFor="settings-torrent-upload"
            >
              <form
                onSubmit={handleSaveTorrentLimits}
                className="flex flex-wrap items-end gap-3"
              >
                <div className="w-36">
                  <label
                    htmlFor="settings-torrent-upload"
                    className="mb-1 block text-[12px] text-[var(--color-mute)]"
                  >
                    Upload (KB/s)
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
                <div className="w-36">
                  <label
                    htmlFor="settings-torrent-port"
                    className="mb-1 block text-[12px] text-[var(--color-mute)]"
                  >
                    Listen port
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
                  className="phier-press inline-flex h-9 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)] disabled:opacity-50"
                >
                  Save torrent limits
                </button>
              </form>
            </SettingRow>

            {onRegisterTorrentAssociations && !IS_MACOS ? (
              <SettingRow
                label="Windows file associations"
                description="Register PhierDL as a handler for magnet: links and .torrent files."
              >
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleRegisterTorrentAssociations()}
                    className={GHOST_BTN}
                  >
                    Register magnet: &amp; .torrent handler
                  </button>
                  {torrentMessage ? (
                    <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                      <Check size={14} strokeWidth={1.5} />
                      <span>{torrentMessage}</span>
                    </span>
                  ) : null}
                </div>
              </SettingRow>
            ) : null}

            {torrentError ? (
              <p
                role="alert"
                className="pt-4 text-[12px] text-[var(--color-error)]"
              >
                {torrentError}
              </p>
            ) : null}
            </section>
          </div>
        ) : null}

        {/* Media Tools tab */}
        {activeTab === "media" ? (
          <div role="tabpanel">
            <section aria-label="Media tools">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-[var(--color-ink)]">
                  Managed media tools
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--color-mute)]">
                  Checks PhierDL&apos;s managed bin folder first and reuses
                  system PATH tools automatically.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {toolsMessage ? (
                  <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-mute)]">
                    <Check size={14} strokeWidth={1.5} />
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
                    className={PRIMARY_BTN}
                  >
                    <Download size={14} strokeWidth={1.5} />
                    <span>
                      {installingTool === "all"
                        ? "Installing..."
                        : "Install all"}
                    </span>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={installingTool !== null || checkingToolsUpdates}
                  onClick={() => void handleCheckToolsUpdates()}
                  className={GHOST_BTN}
                >
                  <RefreshCw
                    size={14}
                    strokeWidth={1.5}
                    className={checkingToolsUpdates ? "animate-spin" : ""}
                  />
                  <span>
                    {checkingToolsUpdates ? "Checking..." : "Check updates"}
                  </span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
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
                const busy =
                  installingTool === kind || installingTool === "all";
                const hasUpdate = installed && info?.updateAvailable === true;
                const upToDate = installed && info?.updateAvailable === false;
                const sourceLabel =
                  info?.source === "managed"
                    ? "Managed"
                    : info?.source === "system"
                      ? "System PATH"
                      : "Missing";
                return (
                  <div
                    key={kind}
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular text-[14px] font-medium text-[var(--color-ink)]">
                          {label}
                        </span>
                        <span className="font-mono-tabular inline-flex h-5 items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-inset)] px-2 text-[11px] text-[var(--color-body)]">
                          {sourceLabel}
                        </span>
                        {info?.version ? (
                          <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                            {info.version}
                          </span>
                        ) : null}
                        {upToDate ? (
                          <span className="inline-flex h-5 items-center gap-1 rounded-full bg-emerald-500/12 px-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                            <Check size={12} strokeWidth={2} />
                            <span>Up to date</span>
                          </span>
                        ) : null}
                        {hasUpdate && info?.latestVersion ? (
                          <span className="inline-flex h-5 items-center rounded-full bg-amber-500/15 px-2 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            v{info.latestVersion} available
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

                    <div className="flex shrink-0 items-center gap-2">
                      {!installed ? (
                        <button
                          type="button"
                          disabled={installingTool !== null}
                          onClick={() => void handleInstallTool(kind)}
                          className={PRIMARY_BTN}
                        >
                          <Download size={14} strokeWidth={1.5} />
                          <span>
                            {busy
                              ? `Installing ${label}...`
                              : `Install ${label}`}
                          </span>
                        </button>
                      ) : hasUpdate && info?.latestVersion ? (
                        <button
                          type="button"
                          disabled={installingTool !== null}
                          onClick={() => void handleInstallTool(kind)}
                          className={PRIMARY_BTN}
                        >
                          <Download size={14} strokeWidth={1.5} />
                          <span>
                            {busy
                              ? `Updating ${label}...`
                              : `Update to ${info.latestVersion}`}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={installingTool !== null}
                          aria-label={`Reinstall ${label}`}
                          onClick={() => void handleInstallTool(kind)}
                          className={GHOST_BTN}
                        >
                          <RefreshCw
                            size={14}
                            strokeWidth={1.5}
                            className={busy ? "animate-spin" : ""}
                          />
                          <span>
                            {busy ? `Reinstalling ${label}...` : "Reinstall"}
                          </span>
                        </button>
                      )}
                    </div>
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
          </div>
        ) : null}

        {/* Categories tab */}
        {activeTab === "categories" ? (
          <section aria-label="Categories" role="tabpanel">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[12px] text-[var(--color-mute)]">
                Customize file-extension routing and optional destination
                folders.
              </p>
              {categoryError ? (
                <p
                  role="alert"
                  className="text-[12px] text-[var(--color-error)]"
                >
                  {categoryError}
                </p>
              ) : null}
            </div>

            <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
              {categories.map((cat) => {
                const edit = catEdits[cat.id] ?? {
                  extensions: cat.extensions.join(", "),
                  destinationDir: cat.destinationDir ?? "",
                };
                const isOther = cat.id === "other";
                return (
                  <div key={cat.id} className="space-y-3 py-4">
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
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                        <div className="flex gap-1.5">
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
                            <FolderOpen size={15} strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Updates tab */}
        {activeTab === "updates" ? (
          <section
            aria-label="App updates"
            role="tabpanel"
            className="divide-y divide-[var(--color-hairline)]"
          >
            <SettingRow
              label={`PhierDL v${appVersion}`}
              description="Signed releases are verified automatically against GitHub Releases before installing."
            >
              <div className="flex flex-wrap items-center gap-2">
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
                    <RefreshCw
                      size={14}
                      strokeWidth={1.5}
                      className={checkingUpdate ? "animate-spin" : ""}
                    />
                    <span>
                      {checkingUpdate ? "Checking..." : "Check for updates"}
                    </span>
                  </button>
                ) : null}

                {availableUpdate && onInstallUpdate ? (
                  confirmRestartInSettings ? (
                    <div className="flex flex-wrap items-center gap-2">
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
                        className={PRIMARY_BTN}
                      >
                        Confirm restart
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
                      className={PRIMARY_BTN}
                    >
                      <Download size={14} strokeWidth={1.5} />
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

              {updateCheckMessage ? (
                <p className="mt-2 text-[12px] text-[var(--color-mute)]">
                  {updateCheckMessage}
                </p>
              ) : null}

              {updateError ? (
                <p
                  role="alert"
                  className="mt-2 text-[12px] text-[var(--color-error)]"
                >
                  {updateError}
                </p>
              ) : null}
            </SettingRow>

            <CheckboxRow
              label="Check for updates automatically on startup"
              description="Also re-checks periodically in the background and when returning focus to PhierDL."
              checked={settings.autoCheckUpdates ?? true}
              onChange={(checked) =>
                void onSaveSettings({ ...settings, autoCheckUpdates: checked })
              }
            />
          </section>
        ) : null}
      </div>
    </div>
  );
}
