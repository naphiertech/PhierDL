import { describe, expect, it } from "vitest";

import {
  checkSlidingWindowRateLimit,
  consumeChallengeNonce,
  createFormChallengeToken,
  extractChallengeNonce,
  formatGitHubIssueBody,
  formatGitHubIssueTitle,
  isTurnstilePayloadValid,
  MAX_TOKEN_AGE_MS,
  MIN_HUMAN_FILL_MS,
  RATE_LIMIT_MAX_REQUESTS,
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

    expect(body).toContain("Submitted anonymously via the public landing page form");
    expect(body).toContain("`v1.0.0`");
    expect(body).toContain("Windows 11 (24H2 / 23H2)");
    expect(body).toContain("### Problem Description\n```text\n");
    expect(body).not.toContain("```injected```");
    expect(body).not.toContain("```breakout```");
  });

  it("validates Turnstile siteverify responses including production hostname pinning", () => {
    expect(
      isTurnstilePayloadValid(
        { success: true, hostname: "phierdl.vercel.app" },
        "phierdl.vercel.app",
      ),
    ).toBe(true);

    // Rejects tokens solved on localhost when production hostname is required.
    expect(
      isTurnstilePayloadValid(
        { success: true, hostname: "localhost" },
        "phierdl.vercel.app",
      ),
    ).toBe(false);

    expect(
      isTurnstilePayloadValid({ success: false, hostname: "phierdl.vercel.app" }, "phierdl.vercel.app"),
    ).toBe(false);

    // Local dev (expectedHostname = null) still accepts localhost.
    expect(
      isTurnstilePayloadValid({ success: true, hostname: "localhost" }, null),
    ).toBe(true);
  });

  it("rejects keyboard-mash gibberish, invalid versions, and unlisted Windows versions", () => {
    const mash = validateBugReportPayload({
      summary: "dasdasasdasdsadasddasdasasdasdsadasddasdasasdasdsadasd",
      appVersion: "dasdasasdasdsadasddasdasasdasdsa",
      windowsVersion: "CustomFakeOS",
      description:
        "dasdasasdasdsadasddasdasasdasdsadasddasdasasdasdsadasddasdasasdasdsadasd",
      errorText: "",
      website: "",
      formToken: "1700000000000.abcdef1234567890.sig",
    });

    expect(mash.ok).toBe(false);
    if (mash.ok) return;
    expect(mash.code).toBe("validation");
    expect(mash.fieldErrors.summary).toBeDefined();
    expect(mash.fieldErrors.appVersion).toBeDefined();
    expect(mash.fieldErrors.windowsVersion).toBeDefined();
    expect(mash.fieldErrors.description).toBeDefined();

    // Spaced home-row mashing is also caught by unique-letter & dominance checks.
    const spacedMash = validateBugReportPayload({
      summary: "dasd asda sdas dasd",
      appVersion: "v1.0.0",
      windowsVersion: "Windows 11 (24H2 / 23H2)",
      description: "dasd asda sdas dasd asda sdas dasd asda sdas dasd asda",
      errorText: "",
      website: "",
      formToken: "1700000000000.abcdef1234567890.sig",
    });
    expect(spacedMash.ok).toBe(false);
    if (spacedMash.ok) return;
    expect(spacedMash.fieldErrors.summary).toBeDefined();
    expect(spacedMash.fieldErrors.description).toBeDefined();

    // Repeated single-word spam and description duplicating summary are rejected.
    const repeatWords = validateBugReportPayload({
      summary: "Crash when saving file",
      appVersion: "v1.0.0",
      windowsVersion: "Windows 11 (24H2 / 23H2)",
      description:
        "test test test test test test test test test test test test test",
      errorText: "",
      website: "",
      formToken: "1700000000000.abcdef1234567890.sig",
    });
    expect(repeatWords.ok).toBe(false);
    if (repeatWords.ok) return;
    expect(repeatWords.fieldErrors.description).toBeDefined();

    const duplicateSummary = validateBugReportPayload({
      summary: "Crash when saving file",
      appVersion: "1.0.1-rc.1",
      windowsVersion: "Windows 10 (64-bit)",
      description: "Crash when saving file",
      errorText: "",
      website: "",
      formToken: "1700000000000.abcdef1234567890.sig",
    });
    expect(duplicateSummary.ok).toBe(false);
    if (duplicateSummary.ok) return;
    expect(duplicateSummary.fieldErrors.description).toMatch(/repeating/i);
  });

  it("allows legitimate reports containing long URLs or Windows paths", () => {
    const result = validateBugReportPayload({
      summary: "Download fails on long YouTube URL",
      appVersion: "v1.0.1-beta.2",
      windowsVersion: "Windows 11 (24H2 / 23H2)",
      description:
        "Pasted https://example.com/very/long/path/with/many/segments/and/query?token=abcdef1234567890 into PhierDL and saving to C:\\Users\\Example\\Downloads\\PhierDL\\Output failed.",
      errorText: "",
      website: "",
      formToken: "1700000000000.abcdef1234567890.sig",
    });

    expect(result.ok).toBe(true);
  });

  it("prevents replaying a consumed challenge nonce within its TTL and enforces strict default rate limit", () => {
    expect(RATE_LIMIT_MAX_REQUESTS).toBe(2);

    const token = createFormChallengeToken(SECRET, 1_700_000_000_000);
    const nonce = extractChallengeNonce(token);
    expect(nonce).not.toBeNull();

    const store = new Map<string, number>();
    expect(consumeChallengeNonce(store, nonce!, 1_700_000_005_000)).toBe(true);
    expect(consumeChallengeNonce(store, nonce!, 1_700_000_006_000)).toBe(false);
    expect(
      consumeChallengeNonce(
        store,
        nonce!,
        1_700_000_005_000 + MAX_TOKEN_AGE_MS + 1,
      ),
    ).toBe(true);
  });
});
