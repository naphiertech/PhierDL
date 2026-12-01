import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import {
  validateBugReportFields,
  WINDOWS_VERSION_OPTIONS,
} from "@/lib/bug-report-options";

export { WINDOWS_VERSION_OPTIONS };

export const MIN_HUMAN_FILL_MS = 2_500;
export const MAX_TOKEN_AGE_MS = 2 * 60 * 60 * 1_000; // 2 hours
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1_000; // 15 minutes
export const RATE_LIMIT_MAX_REQUESTS = 2;

export interface BugReportInput {
  summary: string;
  appVersion: string;
  windowsVersion: string;
  description: string;
  errorText: string;
  website: string;
  formToken: string;
  turnstileToken?: string;
}

export interface ValidatedBugReport {
  summary: string;
  appVersion: string;
  windowsVersion: string;
  description: string;
  errorText: string;
  formToken: string;
  turnstileToken: string;
}

export type BugReportValidationResult =
  | { ok: true; data: ValidatedBugReport }
  | {
      ok: false;
      code: "validation" | "spam";
      message: string;
      fieldErrors: Partial<Record<keyof ValidatedBugReport, string>>;
    };

function sanitizeSingleLine(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
}

function sanitizeMultiline(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
}

export function validateBugReportPayload(
  raw: unknown,
): BugReportValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      code: "validation",
      message: "Invalid bug report payload.",
      fieldErrors: {},
    };
  }

  const record = raw as Record<string, unknown>;
  const honeypot = typeof record.website === "string" ? record.website.trim() : "";
  if (honeypot.length > 0) {
    return {
      ok: false,
      code: "spam",
      message: "Submission rejected by anti-spam protection.",
      fieldErrors: {},
    };
  }

  const summary = sanitizeSingleLine(record.summary);
  const appVersion = sanitizeSingleLine(record.appVersion);
  const windowsVersion = sanitizeSingleLine(record.windowsVersion);
  const description = sanitizeMultiline(record.description);
  const errorText = sanitizeMultiline(record.errorText);
  const formToken =
    typeof record.formToken === "string" ? record.formToken.trim() : "";
  const turnstileToken =
    typeof record.turnstileToken === "string"
      ? record.turnstileToken.trim()
      : "";

  const fieldErrors: Partial<Record<keyof ValidatedBugReport, string>> =
    validateBugReportFields({
      summary,
      appVersion,
      windowsVersion,
      description,
      errorText,
    });

  if (!formToken) {
    fieldErrors.formToken = "Form session expired. Please refresh and try again.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      code: "validation",
      message: "Please review the highlighted fields and try again.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      summary,
      appVersion,
      windowsVersion,
      description,
      errorText,
      formToken,
      turnstileToken,
    },
  };
}

function signTokenParts(issuedAtMs: number, nonce: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${issuedAtMs}.${nonce}`)
    .digest("hex");
}

export function createFormChallengeToken(
  secret: string,
  nowMs: number = Date.now(),
): string {
  const nonce = randomBytes(12).toString("hex");
  const sig = signTokenParts(nowMs, nonce, secret);
  return `${nowMs}.${nonce}.${sig}`;
}

export type TokenCheckResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "too_fast" | "expired" };

export function verifyFormChallengeToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): TokenCheckResult {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { ok: false, reason: "invalid" };
  }
  const [issuedRaw, nonce, sig] = parts;
  if (!issuedRaw || !nonce || !sig || !/^\d+$/.test(issuedRaw)) {
    return { ok: false, reason: "invalid" };
  }
  if (!/^[a-f0-9]{16,64}$/i.test(nonce) || !/^[a-f0-9]{64}$/i.test(sig)) {
    return { ok: false, reason: "invalid" };
  }

  const issuedAtMs = Number.parseInt(issuedRaw, 10);
  if (!Number.isSafeInteger(issuedAtMs)) {
    return { ok: false, reason: "invalid" };
  }

  const expectedHex = signTokenParts(issuedAtMs, nonce, secret);
  const actualBuf = Buffer.from(sig, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return { ok: false, reason: "invalid" };
  }

  const elapsed = nowMs - issuedAtMs;
  if (elapsed < MIN_HUMAN_FILL_MS) {
    return { ok: false, reason: "too_fast" };
  }
  if (elapsed > MAX_TOKEN_AGE_MS) {
    return { ok: false, reason: "expired" };
  }

  return { ok: true };
}

export function extractChallengeNonce(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const nonce = parts[1];
  return nonce && /^[a-f0-9]{16,64}$/i.test(nonce) ? nonce : null;
}

export function consumeChallengeNonce(
  store: Map<string, number>,
  nonce: string,
  nowMs: number = Date.now(),
  ttlMs: number = MAX_TOKEN_AGE_MS,
): boolean {
  const cutoff = nowMs - ttlMs;
  if (store.size > 1_000) {
    for (const [entryNonce, usedAt] of store.entries()) {
      if (usedAt <= cutoff) {
        store.delete(entryNonce);
      }
    }
  }

  const previousUse = store.get(nonce);
  if (previousUse !== undefined && previousUse > cutoff) {
    return false;
  }

  store.set(nonce, nowMs);
  return true;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkSlidingWindowRateLimit(
  store: Map<string, number[]>,
  key: string,
  nowMs: number = Date.now(),
  windowMs: number = RATE_LIMIT_WINDOW_MS,
  maxRequests: number = RATE_LIMIT_MAX_REQUESTS,
): RateLimitDecision {
  const cutoff = nowMs - windowMs;

  // Periodically prune stale entries so memory stays bounded.
  if (store.size > 500) {
    for (const [entryKey, timestamps] of store.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        store.delete(entryKey);
      } else {
        store.set(entryKey, fresh);
      }
    }
  }

  const existing = (store.get(key) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= maxRequests) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - nowMs) / 1_000),
    );
    store.set(key, existing);
    return { allowed: false, retryAfterSeconds };
  }

  existing.push(nowMs);
  store.set(key, existing);
  return { allowed: true, retryAfterSeconds: 0 };
}

function neutralizeCodeFences(input: string): string {
  return input.replace(/```/g, "`\u200b``");
}

export function formatGitHubIssueTitle(summary: string): string {
  return `[Bug] ${summary}`;
}

export function isTurnstilePayloadValid(
  payload: { success?: unknown; hostname?: unknown },
  expectedHostname: string | null,
): boolean {
  if (payload.success !== true) return false;
  if (!expectedHostname) return true;
  return (
    typeof payload.hostname === "string" &&
    payload.hostname.toLowerCase() === expectedHostname.toLowerCase()
  );
}

export function formatGitHubIssueBody(data: ValidatedBugReport): string {
  const lines = [
    "> Submitted anonymously via the public landing page form. Content is unverified user input.",
    "",
    "### Environment",
    `- **PhierDL version:** \`${data.appVersion.replace(/`/g, "")}\``,
    `- **Windows version:** ${data.windowsVersion}`,
    "- **Source:** Landing page bug report form",
    "",
    "### Problem Description",
    "```text",
    neutralizeCodeFences(data.description),
    "```",
  ];

  if (data.errorText.length > 0) {
    lines.push(
      "",
      "### Error Output / Logs",
      "```text",
      neutralizeCodeFences(data.errorText),
      "```",
    );
  }

  return lines.join("\n");
}
