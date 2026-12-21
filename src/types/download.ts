export type DownloadStatus =
  | "queued"
  | "probing"
  | "downloading"
  | "seeding"
  | "paused"
  | "needs_refresh"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

export type SegmentStatus =
  | "pending"
  | "active"
  | "paused"
  | "completed"
  | "failed";

export interface SegmentRecord {
  indexNum: number;
  startByte: number;
  endByte: number;
  currentByte: number;
  status: SegmentStatus;
  speedBps: number;
}

export type ChecksumAlgorithm = "sha256" | "sha512" | "md5" | "sha1";

export type ChecksumStatus =
  | "unverified"
  | "verifying"
  | "verified"
  | "mismatch";

export type DuplicatePolicy = "auto_rename" | "overwrite" | "prompt";

export type ThemeMode = "light" | "dark" | "system";

export type ChimeKind = "complete" | "attention";

export type DownloadKind = "http" | "media" | "torrent";

export interface TorrentFileEntry {
  index: number;
  path: string;
  length: number;
  downloadedBytes: number;
  selected: boolean;
}

export interface TorrentProbeResult {
  infoHash: string;
  name: string;
  totalBytes: number;
  isPrivate: boolean;
  trackers: string[];
  files: TorrentFileEntry[];
  torrentBytesB64?: string | null;
}

export interface TorrentInfo {
  infoHash: string;
  uploadSpeedBps: number;
  uploadedBytes: number;
  peersConnected: number;
  seedersConnected: number;
  peersSeen: number;
  shareRatio: number;
  isPrivate: boolean;
  files: TorrentFileEntry[];
}

export interface TorrentOpenEvent {
  url: string | null;
  torrentBytesB64: string | null;
  filename: string | null;
}

export type MediaFormatPreset =
  | "best_mp4"
  | "video_1080p"
  | "video_720p"
  | "video_480p"
  | "audio_mp3"
  | "audio_m4a";

export type MediaToolKind = "yt_dlp" | "ffmpeg" | "deno";

export type ToolSource = "managed" | "system" | "missing";

export interface MediaToolInfo {
  tool: MediaToolKind;
  installed: boolean;
  source: ToolSource;
  path: string | null;
  version: string | null;
  latestVersion?: string | null;
  updateAvailable?: boolean | null;
}

export interface MediaToolsStatus {
  managedBinDir: string;
  ytDlp: MediaToolInfo;
  ffmpeg: MediaToolInfo;
  deno?: MediaToolInfo;
}

export interface UpdateAvailableInfo {
  currentVersion: string;
  version: string;
  date: string | null;
  body: string | null;
}

export type UpdateProgressEvent =
  | {
      stage: "started";
      contentLength: number | null;
    }
  | {
      stage: "progress";
      downloadedBytes: number;
      contentLength: number | null;
    }
  | {
      stage: "installing";
    };

export interface MediaFormatOption {
  preset: MediaFormatPreset;
  label: string;
  resolution: string | null;
  ext: string;
  audioOnly: boolean;
  filesizeApprox: number | null;
}

export interface MediaProbeResult {
  url: string;
  title: string;
  uploader: string | null;
  durationSeconds: number | null;
  thumbnail: string | null;
  isPlaylist: boolean;
  playlistCount: number | null;
  formats: MediaFormatOption[];
}

export interface AppSettings {
  defaultDownloadDir: string;
  defaultMaxConnections: number;
  maxRetries: number;
  autoResumeOnStartup: boolean;
  autoCategorize: boolean;
  duplicatePolicy: DuplicatePolicy;
  themeMode: ThemeMode;
  accentColor: string;
  closeToTray: boolean;
  trayReleaseWebview?: boolean;
  launchOnStartup: boolean;
  notifyOnComplete: boolean;
  notifyOnFailure: boolean;
  notifyOnNeedsRefresh: boolean;
  notifyOnQueueComplete: boolean;
  notifyOnBrowserStart: boolean;
  notificationSoundsEnabled: boolean;
  autoStartBrowserDownloads: boolean;
  clipboardMonitorEnabled: boolean;
  loopbackPort: number;
  loopbackAuthToken: string;
  autoCheckUpdates?: boolean;
  torrentDhtEnabled?: boolean;
  torrentSeedOnComplete?: boolean;
  torrentMaxSeedRatioPercent?: number;
  torrentUploadLimitBps?: number;
  torrentListenPort?: number;
}

export interface ClipboardUrlEvent {
  url: string;
}

export interface NotificationClickEvent {
  downloadId: string | null;
  queueId: string | null;
}

export interface PendingUiEvents {
  handoffs: BrowserHandoffEvent[];
  notificationClicks: NotificationClickEvent[];
}

export interface BrowserHandoffEvent {
  url: string;
  filename: string | null;
  fileSize: number | null;
  mime: string | null;
  referer: string | null;
  headers: Record<string, string>;
  expectedChecksum: string | null;
  queueId: string | null;
  source: string;
  isMedia?: boolean;
  stagedFilePath?: string | null;
}

export interface QueueRecord {
  id: string;
  name: string;
  maxConcurrent: number;
  scheduleEnabled: boolean;
  scheduleStartTime: string | null;
  scheduleStopTime: string | null;
  scheduleDaysMask: number;
  isDefault: boolean;
  isPaused?: boolean;
  createdAt: string;
}

export interface CreateQueueRequest {
  name: string;
  maxConcurrent?: number | null;
  scheduleEnabled?: boolean;
  scheduleStartTime?: string | null;
  scheduleStopTime?: string | null;
  scheduleDaysMask?: number;
}

export interface UpdateQueueRequest {
  name?: string;
  maxConcurrent?: number;
  scheduleEnabled?: boolean;
  scheduleStartTime?: string | null;
  scheduleStopTime?: string | null;
  scheduleDaysMask?: number;
}

export interface CategoryRecord {
  id: string;
  name: string;
  extensions: string[];
  destinationDir: string | null;
  isBuiltin: boolean;
  sortOrder: number;
}

export interface UpdateCategoryRequest {
  extensions: string[];
  destinationDir: string | null;
}

export interface DownloadFilter {
  status?: string | null;
  queueId?: string | null;
  categoryId?: string | null;
  search?: string | null;
}

export interface GlobalSpeedLimit {
  enabled: boolean;
  limitBps: number;
}

export interface DownloadRecord {
  id: string;
  url: string;
  finalUrl: string | null;
  filename: string;
  destinationDir: string;
  tempPath: string | null;
  finalPath: string | null;
  totalBytes: number | null;
  totalBytesIsEstimate?: boolean;
  fragmentIndex?: number | null;
  fragmentCount?: number | null;
  downloadedBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  status: DownloadStatus;
  errorMessage: string | null;
  etag: string | null;
  lastModified: string | null;
  acceptsRanges: boolean;
  queueId: string;
  queuePosition: number;
  categoryId: string | null;
  maxConnections: number;
  speedLimitBps: number | null;
  headers: Record<string, string>;
  expectedChecksumAlgo: ChecksumAlgorithm | null;
  expectedChecksumHex: string | null;
  computedChecksumAlgo: ChecksumAlgorithm | null;
  computedChecksumHex: string | null;
  checksumStatus: ChecksumStatus;
  retryCount: number;
  segments: SegmentRecord[];
  fileMissing: boolean;
  kind?: DownloadKind;
  mediaFormat?: MediaFormatPreset | null;
  mediaFormatLabel?: string | null;
  mediaPlaylist?: boolean;
  torrentInfo?: TorrentInfo | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AddDownloadRequest {
  url: string;
  filename?: string | null;
  destinationDir?: string | null;
  headers?: Record<string, string>;
  maxConnections?: number | null;
  speedLimitBps?: number | null;
  expectedChecksum?: string | null;
  expectedChecksumAlgo?: ChecksumAlgorithm | null;
  queueId?: string | null;
  categoryId?: string | null;
  duplicatePolicy?: DuplicatePolicy | null;
  kind?: DownloadKind;
  mediaFormat?: MediaFormatPreset | null;
  mediaFormatLabel?: string | null;
  mediaPlaylist?: boolean;
  torrentBytesB64?: string | null;
  torrentSelectedFiles?: number[] | null;
}

export interface ImportStagedBlobRequest {
  sourcePath: string;
  url: string;
  filename: string;
  destinationDir?: string | null;
  queueId?: string | null;
  categoryId?: string | null;
  duplicatePolicy?: DuplicatePolicy | null;
  expectedChecksum?: string | null;
  expectedChecksumAlgo?: ChecksumAlgorithm | null;
}

export interface RefreshLinkRequest {
  url: string;
  headers?: Record<string, string>;
}

export interface DuplicateConflict {
  filename: string;
  path: string;
}

export type EngineEvent =
  | {
      type: "added";
      download: DownloadRecord;
    }
  | {
      type: "status_changed";
      id: string;
      status: DownloadStatus;
      errorMessage: string | null;
      download: DownloadRecord;
    }
  | {
      type: "progress";
      id: string;
      downloadedBytes: number;
      totalBytes: number | null;
      totalBytesIsEstimate?: boolean;
      fragmentIndex?: number | null;
      fragmentCount?: number | null;
      speedBps: number;
      etaSeconds: number | null;
      segments: SegmentRecord[];
      torrentInfo?: TorrentInfo | null;
    }
  | {
      type: "completed";
      download: DownloadRecord;
    }
  | {
      type: "updated";
      download: DownloadRecord;
    }
  | {
      type: "removed";
      id: string;
    }
  | {
      type: "global_speed_limit_changed";
      enabled: boolean;
      limitBps: number;
    }
  | {
      type: "queue_updated";
      queue: QueueRecord;
    }
  | {
      type: "queue_deleted";
      id: string;
    }
  | {
      type: "queue_completed";
      queueId: string;
      queueName: string;
    }
  | {
      type: "settings_updated";
      settings: AppSettings;
    }
  | {
      type: "categories_updated";
      categories: CategoryRecord[];
    };
