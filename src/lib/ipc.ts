import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  AddDownloadRequest,
  AppSettings,
  BrowserHandoffEvent,
  CategoryRecord,
  ChecksumAlgorithm,
  ChimeKind,
  ClipboardUrlEvent,
  CreateQueueRequest,
  DownloadFilter,
  DownloadRecord,
  DuplicateConflict,
  EngineEvent,
  GlobalSpeedLimit,
  ImportStagedBlobRequest,
  MediaProbeResult,
  MediaToolKind,
  MediaToolsStatus,
  NotificationClickEvent,
  PendingUiEvents,
  QueueRecord,
  RefreshLinkRequest,
  TorrentOpenEvent,
  TorrentProbeResult,
  UpdateAvailableInfo,
  UpdateCategoryRequest,
  UpdateProgressEvent,
  UpdateQueueRequest,
} from "../types/download";

export const ENGINE_EVENT_CHANNEL = "phierdl://event";
export const CLIPBOARD_URL_CHANNEL = "phierdl://clipboard-url";
export const BROWSER_HANDOFF_CHANNEL = "phierdl://browser-handoff";
export const NOTIFICATION_CLICK_CHANNEL = "phierdl://notification-click";
export const UPDATE_PROGRESS_CHANNEL = "phierdl://update-progress";
export const TORRENT_OPEN_CHANNEL = "phierdl://torrent-open";

export function parseDuplicateError(err: unknown): DuplicateConflict | null {
  const msg = err instanceof Error ? err.message : String(err);
  const prefix = "duplicate_file:";
  if (!msg.startsWith(prefix)) return null;
  const rest = msg.slice(prefix.length);
  const colonIdx = rest.indexOf(":");
  if (colonIdx <= 0) return null;
  return {
    filename: rest.slice(0, colonIdx),
    path: rest.slice(colonIdx + 1),
  };
}

export async function getAppVersion(): Promise<string> {
  return invoke<string>("get_app_version");
}

export async function checkForUpdate(): Promise<UpdateAvailableInfo | null> {
  return invoke<UpdateAvailableInfo | null>("check_for_update");
}

export async function installUpdate(): Promise<void> {
  return invoke<void>("install_update");
}

export async function subscribeUpdateProgress(
  handler: (event: UpdateProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<UpdateProgressEvent>(UPDATE_PROGRESS_CHANNEL, (event) => {
    handler(event.payload);
  });
}

export async function listDownloads(): Promise<DownloadRecord[]> {
  return invoke<DownloadRecord[]>("list_downloads");
}

export async function queryDownloads(
  filter: DownloadFilter,
): Promise<DownloadRecord[]> {
  return invoke<DownloadRecord[]>("query_downloads", { filter });
}

export async function addDownload(
  request: AddDownloadRequest,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("add_download", { request });
}

export async function importStagedBlob(
  request: ImportStagedBlobRequest,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("import_staged_blob", { request });
}

export async function discardStagedBlob(path: string): Promise<void> {
  return invoke<void>("discard_staged_blob", { path });
}

export async function pauseDownload(id: string): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("pause_download", { id });
}

export async function resumeDownload(id: string): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("resume_download", { id });
}

export async function cancelDownload(
  id: string,
  deletePart: boolean,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("cancel_download", { id, deletePart });
}

export async function removeDownload(
  id: string,
  deleteFile: boolean,
): Promise<void> {
  return invoke<void>("remove_download", { id, deleteFile });
}

export async function retryDownload(id: string): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("retry_download", { id });
}

export async function restartDownload(id: string): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("restart_download", { id });
}

export async function refreshDownloadLink(
  id: string,
  request: RefreshLinkRequest,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("refresh_download_link", { id, request });
}

export async function pauseAll(): Promise<void> {
  return invoke<void>("pause_all");
}

export async function resumeAll(): Promise<void> {
  return invoke<void>("resume_all");
}

export async function getGlobalSpeedLimit(): Promise<GlobalSpeedLimit> {
  return invoke<GlobalSpeedLimit>("get_global_speed_limit");
}

export async function setGlobalSpeedLimit(
  enabled: boolean,
  limitBps: number,
): Promise<GlobalSpeedLimit> {
  return invoke<GlobalSpeedLimit>("set_global_speed_limit", {
    enabled,
    limitBps,
  });
}

export async function setDownloadSpeedLimit(
  id: string,
  limitBps: number | null,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("set_download_speed_limit", { id, limitBps });
}

export async function verifyDownloadChecksum(
  id: string,
  algorithm: ChecksumAlgorithm | null,
  expectedHex: string | null,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("verify_download_checksum", {
    id,
    algorithm,
    expectedHex,
  });
}

export async function getDefaultDownloadDir(): Promise<string> {
  return invoke<string>("get_default_download_dir");
}

export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function updateSettings(
  settings: AppSettings,
): Promise<AppSettings> {
  return invoke<AppSettings>("update_settings", { settings });
}

export async function regenerateLoopbackToken(): Promise<AppSettings> {
  return invoke<AppSettings>("regenerate_loopback_token");
}

export async function testNotificationSound(kind?: ChimeKind): Promise<void> {
  return invoke<void>("test_notification_sound", {
    kind: kind ?? "complete",
  });
}

export async function getMediaToolsStatus(): Promise<MediaToolsStatus> {
  return invoke<MediaToolsStatus>("get_media_tools_status");
}

export async function checkMediaToolsUpdates(): Promise<MediaToolsStatus> {
  return invoke<MediaToolsStatus>("check_media_tools_updates");
}

export async function takePendingUiEvents(): Promise<PendingUiEvents> {
  return invoke<PendingUiEvents>("take_pending_ui_events");
}

export async function installMediaTool(
  tool: MediaToolKind,
): Promise<MediaToolsStatus> {
  return invoke<MediaToolsStatus>("install_media_tool", { tool });
}

export async function probeMediaUrl(
  url: string,
  headers?: Record<string, string>,
): Promise<MediaProbeResult> {
  return invoke<MediaProbeResult>("probe_media_url", {
    url,
    headers: headers ?? null,
  });
}

export async function probeTorrent(
  url?: string | null,
  torrentBytesB64?: string | null,
  headers?: Record<string, string> | null,
): Promise<TorrentProbeResult> {
  return invoke<TorrentProbeResult>("probe_torrent", {
    url: url ?? null,
    torrentBytesB64: torrentBytesB64 ?? null,
    headers: headers ?? null,
  });
}

export async function updateTorrentFiles(
  id: string,
  selectedIndices: number[],
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("update_torrent_files", {
    id,
    selectedIndices,
  });
}

export async function stopSeeding(id: string): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("stop_seeding", { id });
}

export async function pickTorrentFile(): Promise<TorrentOpenEvent | null> {
  return invoke<TorrentOpenEvent | null>("pick_torrent_file");
}

export async function readLocalTorrentFile(
  path: string,
): Promise<TorrentOpenEvent> {
  return invoke<TorrentOpenEvent>("read_local_torrent_file", { path });
}

export async function takePendingTorrentOpens(): Promise<TorrentOpenEvent[]> {
  return invoke<TorrentOpenEvent[]>("take_pending_torrent_opens");
}

export async function registerTorrentAssociations(): Promise<void> {
  return invoke<void>("register_torrent_associations");
}

export async function listQueues(): Promise<QueueRecord[]> {
  return invoke<QueueRecord[]>("list_queues");
}

export async function createQueue(
  request: CreateQueueRequest,
): Promise<QueueRecord> {
  return invoke<QueueRecord>("create_queue", { request });
}

export async function updateQueue(
  id: string,
  request: UpdateQueueRequest,
): Promise<QueueRecord> {
  return invoke<QueueRecord>("update_queue", { id, request });
}

export async function deleteQueue(id: string): Promise<void> {
  return invoke<void>("delete_queue", { id });
}

export async function moveDownloadToQueue(
  id: string,
  queueId: string,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("move_download_to_queue", { id, queueId });
}

export async function reorderQueue(
  queueId: string,
  orderedIds: string[],
): Promise<void> {
  return invoke<void>("reorder_queue", { queueId, orderedIds });
}

export async function startQueue(queueId: string): Promise<void> {
  return invoke<void>("start_queue", { queueId });
}

export async function pauseQueue(queueId: string): Promise<void> {
  return invoke<void>("pause_queue", { queueId });
}

export async function listCategories(): Promise<CategoryRecord[]> {
  return invoke<CategoryRecord[]>("list_categories");
}

export async function updateCategory(
  id: string,
  request: UpdateCategoryRequest,
): Promise<CategoryRecord> {
  return invoke<CategoryRecord>("update_category", { id, request });
}

export async function pickFolder(
  defaultPath?: string | null,
): Promise<string | null> {
  return invoke<string | null>("pick_folder", {
    defaultPath: defaultPath ?? null,
  });
}

export async function openFile(path: string): Promise<void> {
  return invoke<void>("open_file", { path });
}

export async function revealInFileManager(path: string): Promise<void> {
  return invoke<void>("reveal_in_file_manager", { path });
}

export async function subscribeEngineEvents(
  handler: (event: EngineEvent) => void,
): Promise<UnlistenFn> {
  return listen<EngineEvent>(ENGINE_EVENT_CHANNEL, (event) => {
    handler(event.payload);
  });
}

export async function subscribeClipboardUrls(
  handler: (event: ClipboardUrlEvent) => void,
): Promise<UnlistenFn> {
  return listen<ClipboardUrlEvent>(CLIPBOARD_URL_CHANNEL, (event) => {
    handler(event.payload);
  });
}

export async function subscribeBrowserHandoffs(
  handler: (event: BrowserHandoffEvent) => void,
): Promise<UnlistenFn> {
  return listen<BrowserHandoffEvent>(BROWSER_HANDOFF_CHANNEL, (event) => {
    handler(event.payload);
  });
}

export async function subscribeNotificationClicks(
  handler: (event: NotificationClickEvent) => void,
): Promise<UnlistenFn> {
  return listen<NotificationClickEvent>(NOTIFICATION_CLICK_CHANNEL, (event) => {
    handler(event.payload);
  });
}

export async function subscribeTorrentOpens(
  handler: (event: TorrentOpenEvent) => void,
): Promise<UnlistenFn> {
  return listen<TorrentOpenEvent>(TORRENT_OPEN_CHANNEL, (event) => {
    handler(event.payload);
  });
}
