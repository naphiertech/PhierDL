import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  AddDownloadRequest,
  ChecksumAlgorithm,
  DownloadRecord,
  EngineEvent,
  GlobalSpeedLimit,
  RefreshLinkRequest,
} from "../types/download";

export const ENGINE_EVENT_CHANNEL = "phierdl://event";

export async function listDownloads(): Promise<DownloadRecord[]> {
  return invoke<DownloadRecord[]>("list_downloads");
}

export async function addDownload(
  request: AddDownloadRequest,
): Promise<DownloadRecord> {
  return invoke<DownloadRecord>("add_download", { request });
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

export async function subscribeEngineEvents(
  handler: (event: EngineEvent) => void,
): Promise<UnlistenFn> {
  return listen<EngineEvent>(ENGINE_EVENT_CHANNEL, (event) => {
    handler(event.payload);
  });
}
