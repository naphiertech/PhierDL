"use client";

import { useState } from "react";
import {
  ArrowDownToLine,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Puzzle,
} from "lucide-react";

import { SITE_CONFIG } from "@/config/site";

const DETECTED_STREAMS = [
  {
    id: "master",
    badge: "HLS",
    title: "Episode 04 — Master Playlist (1080p + AAC)",
    meta: "cdn.example-stream.net · Referer + Origin captured",
  },
  {
    id: "mp4",
    badge: "MP4",
    title: "trailer-60fps-direct.mp4",
    meta: "media.example.org · 84.2 MB",
  },
  {
    id: "sub",
    badge: "SUB",
    title: "episode-04-en.vtt",
    meta: "External subtitle track",
  },
] as const;

export function CompanionSection() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [handedOffId, setHandedOffId] = useState<string | null>(null);

  const copyCommand = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      // Clipboard API unavailable in restricted/non-HTTPS contexts
    }
  };

  return (
    <section
      id="companion"
      className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] py-24 sm:py-32"
    >
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 items-start gap-12 px-4 sm:px-6 lg:grid-cols-12">
        {/* Left: Authentic PhierDL Browser Companion MV3 popup preview */}
        <div className="lg:col-span-5">
          <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
            Manifest V3 Extension
          </p>
          <h2 className="mt-3 text-[32px] font-semibold leading-[1.15] tracking-[-1.28px] text-[var(--color-ink)]">
            PhierDL Browser Companion
          </h2>
          <p className="mt-3 text-[15px] leading-[1.6] text-[var(--color-body)]">
            One lightweight extension for Chrome, Edge, Brave, and Firefox.
            Intercepts downloads pre-Save-As, passively sniffs playing video
            streams, and completes Handoff cleanly over the Loopback Bridge.
          </p>

          {/* MV3 Popup Replica Card */}
          <div className="mt-7 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-4 shadow-[var(--shadow-floating)]">
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] pb-3">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                >
                  <ArrowDownToLine size={13} strokeWidth={1.75} />
                </span>
                <span className="text-[14px] font-medium text-[var(--color-ink)]">
                  PhierDL Companion
                </span>
              </div>
              <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2.5 py-0.5 text-[12px] text-[var(--color-body)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-link)]" />
                Connected · v0.1
              </span>
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between">
                <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                  Detected media on this tab
                </p>
                <span className="text-[12px] text-[var(--color-body)]">
                  3 streams
                </span>
              </div>

              <ul className="mt-2 space-y-2">
                {DETECTED_STREAMS.map((stream) => {
                  const sent = handedOffId === stream.id;
                  return (
                    <li
                      key={stream.id}
                      className="flex items-center justify-between gap-2.5 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-tabular rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--color-ink)]">
                            {stream.badge}
                          </span>
                          <span className="truncate text-[13px] font-medium text-[var(--color-ink)]">
                            {stream.title}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[12px] text-[var(--color-body)]">
                          {stream.meta}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setHandedOffId(stream.id)}
                        className="phier-press shrink-0 rounded-[6px] bg-[var(--color-primary)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
                      >
                        {sent ? "Sent" : "Download"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <p className="mt-3 border-t border-[var(--color-hairline)] pt-2.5 text-[12px] text-[var(--color-body)]">
              Non-DRM streams only — Widevine, PlayReady, and FairPlay are never
              bypassed.
            </p>
          </div>
        </div>

        {/* Right: 3-step unpacked installation & Pairing Token walkthrough */}
        <div id="install" className="scroll-mt-20 lg:col-span-7">
          <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-5">
              <div>
                <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                  60-Second Setup
                </p>
                <h3 className="mt-1 text-[20px] font-semibold tracking-[-0.4px] text-[var(--color-ink)]">
                  Install &amp; pair the Browser Companion
                </h3>
              </div>
              <a
                href={SITE_CONFIG.github.extensionSourceUrl}
                target="_blank"
                rel="noreferrer"
                className="phier-press inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-[13px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]"
              >
                <Puzzle size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Extension source</span>
                <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>

            <ol className="mt-6 space-y-6">
              <li className="flex gap-4">
                <span className="font-mono-tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[12px] font-medium text-[var(--color-ink)]">
                  01
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="text-[15px] font-semibold text-[var(--color-ink)]">
                    Open your browser&apos;s extensions page
                  </h4>
                  <p className="mt-1 text-[14px] leading-[1.55] text-[var(--color-body)]">
                    Enable <strong>Developer mode</strong> in Chrome, Edge, or
                    Brave, click <strong>Load unpacked</strong>, and select the{" "}
                    <code className="font-mono-tabular text-[13px]">
                      extensions/browser/
                    </code>{" "}
                    folder.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    {[
                      { key: "chrome", label: "Chromium", url: "chrome://extensions" },
                      {
                        key: "firefox",
                        label: "Firefox 128+",
                        url: "about:debugging#/runtime/this-firefox",
                      },
                    ].map((item) => (
                      <div
                        key={item.key}
                        className="flex flex-1 items-center justify-between gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <span className="font-mono-tabular block text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                            {item.label}
                          </span>
                          <code className="font-mono-tabular block truncate text-[13px] text-[var(--color-ink)]">
                            {item.url}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyCommand(item.key, item.url)}
                          aria-label={`Copy ${item.label} extensions URL`}
                          className="phier-press flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-body)] hover:text-[var(--color-ink)]"
                        >
                          {copiedKey === item.key ? (
                            <Check size={13} strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </li>

              <li className="flex gap-4">
                <span className="font-mono-tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[12px] font-medium text-[var(--color-ink)]">
                  02
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="text-[15px] font-semibold text-[var(--color-ink)]">
                    Copy your local Pairing Token
                  </h4>
                  <p className="mt-1 text-[14px] leading-[1.55] text-[var(--color-body)]">
                    In PhierDL desktop, open{" "}
                    <strong>Settings → Browser integration</strong>, copy the{" "}
                    <strong>Pairing Token</strong> (default Loopback Bridge
                    port <code className="font-mono-tabular text-[13px]">47832</code>),
                    paste it into the Browser Companion popup, and save.
                  </p>
                  <div className="mt-2.5 inline-flex items-center gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-1.5 text-[12px] text-[var(--color-body)]">
                    <KeyRound size={13} strokeWidth={1.75} aria-hidden="true" />
                    <code className="font-mono-tabular text-[13px]">
                      127.0.0.1:47832 · Bearer Pairing Token
                    </code>
                  </div>
                </div>
              </li>

              <li className="flex gap-4">
                <span className="font-mono-tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[12px] font-medium text-[var(--color-ink)]">
                  03
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="text-[15px] font-semibold text-[var(--color-ink)]">
                    Right-click any video or download normally
                  </h4>
                  <p className="mt-1 text-[14px] leading-[1.55] text-[var(--color-body)]">
                    Major media sites hand off canonical URLs cleanly to{" "}
                    <code className="font-mono-tabular text-[13px]">yt-dlp</code>
                    , while embedded players surface detected HLS, DASH, MP4,
                    and subtitle tracks directly in the toolbar badge. If
                    PhierDL is closed, your browser falls back seamlessly.
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
