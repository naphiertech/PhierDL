import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  AddDownloadRequest,
  DownloadRecord,
  EngineEvent,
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
