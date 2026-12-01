"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Send,
} from "lucide-react";

import { SITE_CONFIG } from "@/config/site";
import { WINDOWS_VERSION_OPTIONS } from "@/lib/bug-report-options";
import type { ReleaseInfo } from "@/lib/releases";

interface BugReportSectionProps {
  release: ReleaseInfo;
}

interface SubmittedIssue {
  issueNumber: number | null;
  issueUrl: string;
}

type FieldErrors = Partial<
  Record<"summary" | "appVersion" | "windowsVersion" | "description" | "errorText", string>
>;

const INPUT_CLASS =
  "w-full min-w-0 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)] transition-colors focus:border-[var(--color-ink)] focus:bg-white focus:outline-none";

export function BugReportSection({ release }: BugReportSectionProps) {
  const baseId = useId();
  const [summary, setSummary] = useState("");
  const [appVersion, setAppVersion] = useState(release.version);
  const [windowsVersion, setWindowsVersion] = useState<string>(
    WINDOWS_VERSION_OPTIONS[0],
  );
  const [description, setDescription] = useState("");
  const [errorText, setErrorText] = useState("");
  const [website, setWebsite] = useState("");
  const [formToken, setFormToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedIssue | null>(null);

  const loadChallengeToken = useCallback(async () => {
    try {
      const response = await fetch("/api/bug-report", {
        method: "GET",
        cache: "no-store",
      });
      if (!response.ok) return;
      const payload = (await response.json()) as { token?: unknown };
      if (typeof payload.token === "string") {
        setFormToken(payload.token);
      }
    } catch {
      // Static preview or offline environment; handled gracefully on submit.
    }
  }, []);

  useEffect(() => {
    void loadChallengeToken();
  }, [loadChallengeToken]);

  function clearFieldError(field: keyof FieldErrors) {
    setSubmitError(null);
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: FieldErrors = {};
    const trimmedSummary = summary.trim();
    const trimmedVersion = appVersion.trim();
    const trimmedDescription = description.trim();
    const trimmedErrorText = errorText.trim();

    if (trimmedSummary.length < 6 || trimmedSummary.length > 120) {
      nextErrors.summary = "Enter a short summary between 6 and 120 characters.";
    }
    if (trimmedVersion.length < 1 || trimmedVersion.length > 32) {
      nextErrors.appVersion = "Enter your PhierDL version (e.g. v1.0.0).";
    }
    if (trimmedDescription.length < 15 || trimmedDescription.length > 3000) {
      nextErrors.description =
        "Describe what happened in 15 to 3,000 characters.";
    }
    if (trimmedErrorText.length > 4000) {
      nextErrors.errorText = "Error output must be 4,000 characters or fewer.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const response = await fetch("/api/bug-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: trimmedSummary,
          appVersion: trimmedVersion,
          windowsVersion,
          description: trimmedDescription,
          errorText: trimmedErrorText,
          website,
          formToken,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: unknown;
        message?: unknown;
        fieldErrors?: FieldErrors;
        issueNumber?: unknown;
        issueUrl?: unknown;
      };

      if (!response.ok || payload.ok !== true) {
        if (payload.fieldErrors && typeof payload.fieldErrors === "object") {
          setFieldErrors(payload.fieldErrors);
        }
        setSubmitError(
          typeof payload.message === "string"
            ? payload.message
            : "Unable to submit bug report right now. Please try again.",
        );
        if (response.status === 400) {
          void loadChallengeToken();
        }
        return;
      }

      setSubmitted({
        issueNumber:
          typeof payload.issueNumber === "number" ? payload.issueNumber : null,
        issueUrl:
          typeof payload.issueUrl === "string"
            ? payload.issueUrl
            : SITE_CONFIG.github.issuesUrl,
      });
      setSummary("");
      setDescription("");
      setErrorText("");
      void loadChallengeToken();
    } catch {
      setSubmitError(
        "Network error while submitting your report. You can also open an issue directly on GitHub.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="report-bug"
      aria-labelledby={`${baseId}-heading`}
      className="border-t border-[var(--color-hairline)] bg-white py-20 sm:py-28"
    >
      <div className="mx-auto grid max-w-[1000px] grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <h2
            id={`${baseId}-heading`}
            className="text-[32px] font-semibold leading-[1.1] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[38px]"
          >
            Report a bug.
          </h2>
          <p className="mt-3 text-[15px] leading-[1.55] text-[var(--color-body)]">
            Hit an issue on Windows? Send a structured report straight to the
            public tracker — no GitHub account required.
          </p>
          <p className="mt-4 text-[12px] leading-[1.55] text-[var(--color-mute)]">
            Reports become public GitHub Issues. Never paste passwords, cookies,
            or private pairing tokens.
          </p>
          <a
            href={SITE_CONFIG.github.issuesUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-ink)] underline-offset-4 hover:underline"
          >
            <span>Open GitHub Issues directly</span>
            <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
          </a>
        </div>

        <div className="lg:col-span-8">
          <div className="rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 shadow-[var(--shadow-whisper)] sm:p-7">
            {submitted ? (
              <div role="status" className="space-y-4 py-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    size={20}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="mt-0.5 shrink-0 text-[var(--color-ink)]"
                  />
                  <div>
                    <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
                      Bug report filed
                      {submitted.issueNumber ? ` (#${submitted.issueNumber})` : ""}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[1.55] text-[var(--color-body)]">
                      Thank you for helping improve PhierDL. You can track fixes
                      and follow-up questions on GitHub.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={submitted.issueUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="phier-press inline-flex h-10 items-center gap-2 rounded-full bg-[var(--color-primary)] px-5 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
                  >
                    <span>View GitHub Issue</span>
                    <ExternalLink
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSubmitted(null)}
                    className="phier-press inline-flex h-10 cursor-pointer items-center rounded-full border border-[var(--color-hairline)] bg-white px-5 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]"
                  >
                    Submit another report
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {/* Honeypot field hidden from human users */}
                <div aria-hidden="true" className="sr-only">
                  <label htmlFor={`${baseId}-website`}>Website</label>
                  <input
                    id={`${baseId}-website`}
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${baseId}-summary`}
                    className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
                  >
                    Short summary
                  </label>
                  <input
                    id={`${baseId}-summary`}
                    name="summary"
                    type="text"
                    required
                    maxLength={120}
                    placeholder="e.g. YouTube 1080p download stalls at 99% during muxing"
                    value={summary}
                    aria-invalid={Boolean(fieldErrors.summary)}
                    aria-describedby={
                      fieldErrors.summary ? `${baseId}-summary-err` : undefined
                    }
                    onChange={(e) => {
                      setSummary(e.target.value);
                      clearFieldError("summary");
                    }}
                    className={INPUT_CLASS}
                  />
                  {fieldErrors.summary ? (
                    <p
                      id={`${baseId}-summary-err`}
                      className="mt-1 text-[12px] text-[var(--color-error)]"
                    >
                      {fieldErrors.summary}
                    </p>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`${baseId}-version`}
                      className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
                    >
                      PhierDL version
                    </label>
                    <input
                      id={`${baseId}-version`}
                      name="appVersion"
                      type="text"
                      required
                      maxLength={32}
                      placeholder="v1.0.0"
                      value={appVersion}
                      aria-invalid={Boolean(fieldErrors.appVersion)}
                      aria-describedby={
                        fieldErrors.appVersion
                          ? `${baseId}-version-err`
                          : undefined
                      }
                      onChange={(e) => {
                        setAppVersion(e.target.value);
                        clearFieldError("appVersion");
                      }}
                      className={`font-mono-tabular ${INPUT_CLASS}`}
                    />
                    {fieldErrors.appVersion ? (
                      <p
                        id={`${baseId}-version-err`}
                        className="mt-1 text-[12px] text-[var(--color-error)]"
                      >
                        {fieldErrors.appVersion}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor={`${baseId}-windows`}
                      className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
                    >
                      Windows version
                    </label>
                    <select
                      id={`${baseId}-windows`}
                      name="windowsVersion"
                      value={windowsVersion}
                      onChange={(e) => {
                        setWindowsVersion(e.target.value);
                        clearFieldError("windowsVersion");
                      }}
                      className={INPUT_CLASS}
                    >
                      {WINDOWS_VERSION_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={`${baseId}-description`}
                    className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]"
                  >
                    What happened?
                  </label>
                  <textarea
                    id={`${baseId}-description`}
                    name="description"
                    required
                    rows={4}
                    maxLength={3000}
                    placeholder="Steps to reproduce, what you expected, and what actually happened..."
                    value={description}
                    aria-invalid={Boolean(fieldErrors.description)}
                    aria-describedby={
                      fieldErrors.description
                        ? `${baseId}-description-err`
                        : undefined
                    }
                    onChange={(e) => {
                      setDescription(e.target.value);
                      clearFieldError("description");
                    }}
                    className={`${INPUT_CLASS} resize-y`}
                  />
                  {fieldErrors.description ? (
                    <p
                      id={`${baseId}-description-err`}
                      className="mt-1 text-[12px] text-[var(--color-error)]"
                    >
                      {fieldErrors.description}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`${baseId}-error`}
                    className="mb-1.5 flex items-center justify-between text-[13px] font-medium text-[var(--color-ink)]"
                  >
                    <span>Error message or log output</span>
                    <span className="font-normal text-[var(--color-mute)]">
                      Optional
                    </span>
                  </label>
                  <textarea
                    id={`${baseId}-error`}
                    name="errorText"
                    rows={3}
                    maxLength={4000}
                    placeholder="Paste any error text shown in PhierDL (remove personal URLs or tokens)"
                    value={errorText}
                    aria-invalid={Boolean(fieldErrors.errorText)}
                    aria-describedby={
                      fieldErrors.errorText ? `${baseId}-error-err` : undefined
                    }
                    onChange={(e) => {
                      setErrorText(e.target.value);
                      clearFieldError("errorText");
                    }}
                    className={`font-mono-tabular ${INPUT_CLASS} resize-y text-[12px]`}
                  />
                  {fieldErrors.errorText ? (
                    <p
                      id={`${baseId}-error-err`}
                      className="mt-1 text-[12px] text-[var(--color-error)]"
                    >
                      {fieldErrors.errorText}
                    </p>
                  ) : null}
                </div>

                {submitError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[8px] border border-[var(--color-error)]/25 bg-[var(--color-error)]/[0.04] px-3.5 py-2.5 text-[13px] text-[var(--color-error)]"
                  >
                    <AlertCircle
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0"
                    />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                    Files directly to {SITE_CONFIG.github.owner}/
                    {SITE_CONFIG.github.repo}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="phier-press inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-6 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>{submitting ? "Submitting..." : "Submit Bug Report"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
