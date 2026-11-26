export type DownloadStatus =
  | "queued"
  | "probing"
  | "downloading"
  | "paused"
  | "needs_refresh"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

export interface DownloadRecord {
  id: string;
  url: string;
  finalUrl: string | null;
  filename: string;
  destinationDir: string;
  tempPath: string | null;
  finalPath: string | null;
  totalBytes: number | null;
  downloadedBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  status: DownloadStatus;
  errorMessage: string | null;
  etag: string | null;
  lastModified: string | null;
  acceptsRanges: boolean;
  queueId: string;
  headers: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AddDownloadRequest {
  url: string;
  filename?: string | null;
  destinationDir?: string | null;
  headers?: Record<string, string>;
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
      speedBps: number;
      etaSeconds: number | null;
    }
  | {
      type: "completed";
      download: DownloadRecord;
    };
