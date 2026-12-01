import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import { SITE_CONFIG } from "@/config/site";
import {
  checkSlidingWindowRateLimit,
  createFormChallengeToken,
  formatGitHubIssueBody,
  formatGitHubIssueTitle,
  MIN_HUMAN_FILL_MS,
  validateBugReportPayload,
  verifyFormChallengeToken,
} from "@/lib/bug-report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 20_000;
const rateLimitStore = new Map<string, number[]>();

function resolveSigningSecret(): string | null {
  const explicit = process.env.BUG_REPORT_SIGNING_SECRET?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  const ghToken = process.env.GITHUB_BUG_REPORT_TOKEN?.trim();
  if (ghToken) {
    return createHash("sha256")
      .update(`phierdl-bug-report-signing:${ghToken}`)
      .digest("hex");
  }
  if (process.env.NODE_ENV !== "production") {
    return "phierdl-dev-only-bug-report-signing-secret";
  }
  return null;
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

async function verifyTurnstileIfConfigured(
  token: string,
  ip: string,
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (!token) return false;

  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", token);
  if (ip !== "unknown") {
    form.set("remoteip", ip);
  }

  try {
    const resp = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      },
    );
    if (!resp.ok) return false;
    const payload = (await resp.json()) as { success?: unknown };
    return payload.success === true;
  } catch {
    return false;
  }
}

export async function GET() {
  const secret = resolveSigningSecret();
  if (!secret) {
    return NextResponse.json(
      {
        ok: false,
        message: "Bug reporting is temporarily unavailable.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const token = createFormChallengeToken(secret);
  return NextResponse.json(
    {
      ok: true,
      token,
      minFillMs: MIN_HUMAN_FILL_MS,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const secret = resolveSigningSecret();
  const githubToken = process.env.GITHUB_BUG_REPORT_TOKEN?.trim();
  if (!secret || !githubToken) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Bug reporting is not configured on this deployment yet. Please file an issue directly on GitHub.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const length = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, message: "Bug report payload is too large." },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Could not read request body." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, message: "Bug report payload is too large." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { ok: false, message: "Request body must be valid JSON." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const validated = validateBugReportPayload(parsedBody);
  if (!validated.ok) {
    return NextResponse.json(
      {
        ok: false,
        message: validated.message,
        fieldErrors: validated.fieldErrors,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const tokenCheck = verifyFormChallengeToken(validated.data.formToken, secret);
  if (!tokenCheck.ok) {
    const message =
      tokenCheck.reason === "too_fast"
        ? "Please take a moment to review your report before submitting."
        : tokenCheck.reason === "expired"
          ? "Your form session expired. Please refresh and submit again."
          : "Form verification failed. Please reload the page and try again.";
    return NextResponse.json(
      { ok: false, message },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const clientIp = getClientIp(request);
  const turnstileOk = await verifyTurnstileIfConfigured(
    validated.data.turnstileToken,
    clientIp,
  );
  if (!turnstileOk) {
    return NextResponse.json(
      { ok: false, message: "Bot verification failed. Please try again." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rateLimit = checkSlidingWindowRateLimit(rateLimitStore, clientIp);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Too many bug reports submitted recently. Please wait a few minutes before trying again.",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      },
    );
  }

  const issuesApiUrl = `https://api.github.com/repos/${SITE_CONFIG.github.owner}/${SITE_CONFIG.github.repo}/issues`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const ghResponse = await fetch(issuesApiUrl, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${githubToken}`,
        "Content-Type": "application/json",
        "User-Agent": "PhierDL-Website",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        title: formatGitHubIssueTitle(validated.data.summary),
        body: formatGitHubIssueBody(validated.data),
        labels: ["bug", "needs-triage", "user-report"],
      }),
      signal: controller.signal,
    });

    if (!ghResponse.ok) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Unable to file the report with GitHub right now. You can open an issue directly on GitHub instead.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const created = (await ghResponse.json()) as {
      number?: unknown;
      html_url?: unknown;
    };
    const issueNumber =
      typeof created.number === "number" ? created.number : null;
    const issueUrl =
      typeof created.html_url === "string" &&
      created.html_url.startsWith("https://github.com/")
        ? created.html_url
        : SITE_CONFIG.github.issuesUrl;

    return NextResponse.json(
      {
        ok: true,
        issueNumber,
        issueUrl,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Timed out contacting GitHub. Please try again or open an issue directly on GitHub.",
      },
      { status: 504, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
