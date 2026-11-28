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
export declare function shouldInterceptDownload(
  item: BrowserDownloadItemLike,
  config: ExtensionConfig,
): boolean;
