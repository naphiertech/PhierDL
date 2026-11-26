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
  downloadedBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  status: DownloadStatus;
  errorMessage: string | null;
  etag: string | null;
  lastModified: string | null;
  acceptsRanges: boolean;
  queueId: string;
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
}

export interface RefreshLinkRequest {
  url: string;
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
      segments: SegmentRecord[];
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
      type: "global_speed_limit_changed";
      enabled: boolean;
      limitBps: number;
    };
