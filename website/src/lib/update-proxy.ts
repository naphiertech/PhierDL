import { createHash } from "node:crypto";

export const UPSTREAM_LATEST_JSON_URL =
  "https://github.com/naphiertech/PhierDL/releases/latest/download/latest.json";

const ALLOWED_TARGETS = new Set(["windows", "darwin", "linux"]);
const ALLOWED_ARCHES = new Set(["x86_64", "aarch64", "i686"]);
const VERSION_RE = /^[1-9]?\d\.\d{1,3}\.\d{1,3}(?:-[0-9A-Za-z.-]{1,16})?$/;

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface UpdateCheckParams {
  version: string;
  target: string;
  arch: string;
}

/**
 * Validates incoming Tauri auto-updater query parameters (`?v=...&target=...&arch=...`)
 * against strict SemVer and platform allow-lists to prevent arbitrary metric injection.
 */
export function parseUpdateCheckParams(
  searchParams: URLSearchParams,
): UpdateCheckParams | null {
  const rawVersion = searchParams.get("v")?.trim() ?? "";
  const version = rawVersion.startsWith("v") || rawVersion.startsWith("V")
    ? rawVersion.slice(1)
    : rawVersion;
  const target = (searchParams.get("target")?.trim() ?? "").toLowerCase();
  const arch = (searchParams.get("arch")?.trim() ?? "").toLowerCase();

  if (
    !VERSION_RE.test(version) ||
    !ALLOWED_TARGETS.has(target) ||
    !ALLOWED_ARCHES.has(arch)
  ) {
    return null;
  }

  return { version, target, arch };
}

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

const COUNTRY_CODE_RE = /^[A-Z]{2}$/;

/**
 * Reads Vercel's edge country header (`x-vercel-ip-country`) as an uppercase ISO-3166-1
 * alpha-2 code, falling back to `"XX"` when unavailable or malformed.
 */
export function extractClientCountry(headers: Headers): string {
  const raw = headers.get("x-vercel-ip-country")?.trim().toUpperCase() ?? "";
  return COUNTRY_CODE_RE.test(raw) ? raw : "XX";
}

/**
 * Computes a one-way daily-salted SHA-256 hash so approximate unique daily device counts
 * can be aggregated without storing raw IPs or enabling cross-day tracking.
 */
export function computeDailyDeviceHash(
  dayUtc: string,
  clientIp: string,
  salt: string,
): string {
  return createHash("sha256")
    .update(`${dayUtc}:${salt}:${clientIp}`)
    .digest("hex");
}

export async function recordUpdateCheckInSupabase(options: {
  dayUtc: string;
  version: string;
  target: string;
  arch: string;
  deviceHash: string;
  country?: string;
  supabaseUrl?: string | undefined;
  serviceRoleKey?: string | undefined;
  fetchImpl?: FetchLike;
}): Promise<boolean> {
  const baseUrl = options.supabaseUrl?.trim().replace(/\/+$/, "");
  const key = options.serviceRoleKey?.trim();
  if (!baseUrl || !key) {
    return false;
  }

  const rawCountry = options.country?.trim().toUpperCase() ?? "";
  const country = COUNTRY_CODE_RE.test(rawCountry) ? rawCountry : "XX";

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  const postRpc = (payload: Record<string, string>) =>
    fetchImpl(`${baseUrl}/rest/v1/rpc/record_update_check`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

  const basePayload = {
    p_day: options.dayUtc,
    p_version: options.version,
    p_target: options.target,
    p_arch: options.arch,
    p_device_hash: options.deviceHash,
  };

  try {
    const response = await postRpc({
      ...basePayload,
      p_country: country,
    });
    if (response.ok) {
      return true;
    }
    // Fall back once if the database still uses the pre-0002 5-argument RPC signature.
    if (response.status === 404) {
      const fallbackResponse = await postRpc(basePayload);
      return fallbackResponse.ok;
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchUpstreamLatestJson(
  fetchImpl: FetchLike = fetch,
  githubToken?: string,
): Promise<{ status: number; body: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "PhierDL-Update-Proxy",
  };
  const token = githubToken?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetchImpl(UPSTREAM_LATEST_JSON_URL, {
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      return null;
    }
    const body = await response.text();
    if (!body.trim()) {
      return null;
    }
    return { status: response.status, body };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
