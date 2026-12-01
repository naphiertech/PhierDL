import { describe, expect, it } from "vitest";

import {
  checkSlidingWindowRateLimit,
  createFormChallengeToken,
  formatGitHubIssueBody,
  formatGitHubIssueTitle,
  MAX_TOKEN_AGE_MS,
  MIN_HUMAN_FILL_MS,
  validateBugReportPayload,
  verifyFormChallengeToken,
} from "@/lib/bug-report";

describe("bug-report library", () => {
  const SECRET = "test-signing-secret-with-plenty-of-entropy-123456";

  it("validates a well-formed bug report payload and sanitizes whitespace", () => {
    const result = validateBugReportPayload({
      summary: "  YouTube 1080p fails when muxing audio\r\n",
      appVersion: " v1.0.0 ",
      windowsVersion: "Windows 11 (24H2 / 23H2)",
      description: "Clicked download on a 1080p stream and ffmpeg exited with code 1.",
      errorText: "ffmpeg exited with status 1\r\npermission denied",
      website: "",
      formToken: "1700000000000.abcdef1234567890.sig",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.summary).toBe("YouTube 1080p fails when muxing audio");
    expect(result.data.appVersion).toBe("v1.0.0");
    expect(result.data.errorText).toBe("ffmpeg exited with status 1\npermission denied");
  });

  it("rejects submissions when the honeypot field is filled", () => {
    const result = validateBugReportPayload({
      summary: "Valid summary text",
      appVersion: "v1.0.0",
      windowsVersion: "Windows 11 (24H2 / 23H2)",
      description: "Long enough description for a valid report.",
      errorText: "",
      website: "https://spam.example",
      formToken: "tok",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("spam");
  });

  it("verifies signed challenge tokens and enforces minimum human fill time and expiration", () => {
    const issuedAt = 1_700_000_000_000;
    const token = createFormChallengeToken(SECRET, issuedAt);

    expect(
      verifyFormChallengeToken(token, SECRET, issuedAt + MIN_HUMAN_FILL_MS - 1),
    ).toEqual({ ok: false, reason: "too_fast" });

    expect(
      verifyFormChallengeToken(token, SECRET, issuedAt + MIN_HUMAN_FILL_MS + 500),
    ).toEqual({ ok: true });

    expect(
      verifyFormChallengeToken(token, SECRET, issuedAt + MAX_TOKEN_AGE_MS + 1),
    ).toEqual({ ok: false, reason: "expired" });

    expect(
      verifyFormChallengeToken(token, "wrong-secret-key-000000", issuedAt + 5_000),
    ).toEqual({ ok: false, reason: "invalid" });
  });

  it("enforces sliding-window per-IP rate limiting", () => {
    const store = new Map<string, number[]>();
    const start = 1_700_000_000_000;

    for (let i = 0; i < 3; i++) {
      expect(
        checkSlidingWindowRateLimit(store, "203.0.113.10", start + i * 1000, 60_000, 3)
          .allowed,
      ).toBe(true);
    }

    const blocked = checkSlidingWindowRateLimit(
      store,
      "203.0.113.10",
      start + 5_000,
      60_000,
      3,
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Different IP is unaffected.
    expect(
      checkSlidingWindowRateLimit(store, "203.0.113.11", start + 5_000, 60_000, 3)
        .allowed,
    ).toBe(true);
  });

  it("formats GitHub issue markdown and neutralizes triple backticks in user input", () => {
    const title = formatGitHubIssueTitle("Crash on pause");
    expect(title).toBe("[Bug] Crash on pause");

    const body = formatGitHubIssueBody({
      summary: "Crash on pause",
      appVersion: "v1.0.0",
      windowsVersion: "Windows 11 (24H2 / 23H2)",
      description: "Steps to reproduce with ```injected``` block.",
      errorText: "panic ```breakout```",
      formToken: "tok",
      turnstileToken: "",
    });

    expect(body).toContain("`v1.0.0`");
    expect(body).toContain("Windows 11 (24H2 / 23H2)");
    expect(body).not.toContain("```injected```");
    expect(body).not.toContain("```breakout```");
  });
});
