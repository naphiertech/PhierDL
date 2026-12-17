export interface ExtensionConfig {
  enabled: boolean;
  port: number;
  token: string;
  minSizeKb: number;
  extensions: string[];
  excludedDomains: string[];
  queueId: string;
}

export interface BrowserDownloadItemLike {
  url?: string;
  finalUrl?: string;
  filename?: string;
  mime?: string;
  fileSize?: number;
  referrer?: string;
}

export declare const DEFAULT_CONFIG: ExtensionConfig;
export declare function normalizeConfig(
  stored?: Partial<ExtensionConfig> | null,
): ExtensionConfig;
export declare function isHttpUrl(raw: unknown): boolean;
export declare function isMagnetUrl(raw: unknown): boolean;
export declare function isBlobOrDataUrl(raw: unknown): boolean;
export declare function isServiceWorkerVirtualDownloadUrl(rawUrl: unknown): boolean;
export declare function extractBlobOrigin(raw: unknown): string | null;
export declare function isDomainExcluded(
  rawUrl: string,
  excludedDomains: string[],
): boolean;
export declare function extractBasename(path: unknown): string | null;
export declare function extractExtension(
  filename: string,
  rawUrl: string,
): string;
export declare function resolveCookieLookupUrls(rawUrl: unknown): string[];
export declare function normalizeMime(rawMime: unknown): string;
export interface MediaCandidateClassification {
  kind: "hls" | "dash" | "video" | "audio" | "subtitle";
  badge: string;
  ext: string;
  isMedia: boolean;
  isMaster: boolean;
}

export interface DetectedStreamEntry extends MediaCandidateClassification {
  url: string;
  referer?: string | null;
  origin?: string | null;
  mime?: string | null;
  contentLength?: number | null;
  title?: string;
  seenAt?: number;
}

export declare function shouldInterceptDownload(
  item: BrowserDownloadItemLike,
  config: ExtensionConfig,
): boolean;
export declare function isCanonicalMediaPage(rawUrl: unknown): boolean;
export declare function classifyMediaCandidate(input: {
  url: string;
  mime?: string | null;
  contentLength?: number | null;
}): MediaCandidateClassification | null;
export declare function upsertDetectedStream(
  existingList: DetectedStreamEntry[],
  entry: DetectedStreamEntry,
  maxMedia?: number,
  maxSubtitles?: number,
): DetectedStreamEntry[];
export declare function buildStreamFilename(
  tabTitle: string | null | undefined,
  rawUrl: string,
  ext: string,
): string;
