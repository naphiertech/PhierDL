"use client";

import { useState } from "react";
import { ArrowDownToLine, Check, Copy, ExternalLink } from "lucide-react";

import { SITE_CONFIG } from "@/config/site";

const DETECTED_STREAMS = [
  {
    id: "master",
    badge: "HLS",
    title: "Episode 04 — Master Playlist (1080p + AAC)",
    meta: "cdn.example-stream.net · Referer and Origin captured",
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
      // Clipboard API unavailable in restricted contexts
    }
  };

  return (
    <section
      id="companion"
      className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] py-28 sm:py-36"
    >
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-16 px-4 sm:px-6 lg:grid-cols-12">
        {/* Left: Concise copy + unboxed 3-step install list */}
        <div className="lg:col-span-6">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
            PhierDL Browser Companion
          </h2>
          <p className="mt-4 max-w-[500px] text-[17px] leading-[1.55] text-[var(--color-body)]">
            One Manifest V3 extension for Chrome, Edge, Brave, and Firefox.
            Detects playing HLS, DASH, MP4, and subtitle streams cleanly.
          </p>

          <ol className="mt-10 space-y-6 text-[15px] leading-[1.55] text-[var(--color-body)]">
            <li>
              <p className="font-medium text-[var(--color-ink)]">
                Load unpacked from extensions/browser/
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {[
                  { key: "chrome", label: "Chromium", url: "chrome://extensions" },
                  {
                    key: "firefox",
                    label: "Firefox",
                    url: "about:debugging#/runtime/this-firefox",
                  },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => void copyCommand(item.key, item.url)}
                    aria-label={`Copy ${item.label} extensions URL`}
                    className="phier-press inline-flex cursor-pointer items-center gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 py-1.5 text-left hover:bg-[var(--color-hairline-soft)]"
                  >
                    <code className="font-mono-tabular text-[13px] text-[var(--color-ink)]">
                      {item.url}
                    </code>
                    {copiedKey === item.key ? (
                      <Check
                        size={13}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="text-[var(--color-link)]"
                      />
                    ) : (
                      <Copy
                        size={13}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="text-[var(--color-mute)]"
                      />
                    )}
                  </button>
                ))}
              </div>
            </li>

            <li>
              <p className="font-medium text-[var(--color-ink)]">
                Paste your local Pairing Token
              </p>
              <p className="mt-1 text-[14px]">
                Copy it from Settings → Browser integration (loopback port{" "}
                <code className="font-mono-tabular text-[13px] text-[var(--color-ink)]">
                  47832
                </code>
                ).
              </p>
            </li>

            <li>
              <p className="font-medium text-[var(--color-ink)]">
                Right-click any video or click the badge
              </p>
              <p className="mt-1 text-[14px]">
                Major sites hand off directly to{" "}
                <code className="font-mono-tabular text-[13px] text-[var(--color-ink)]">
                  yt-dlp
                </code>
                ; if PhierDL is closed, your browser falls back seamlessly.
              </p>
            </li>
          </ol>

          <div className="mt-8">
            <a
              href={SITE_CONFIG.github.extensionSourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-ink)] underline-offset-4 hover:underline"
            >
              <span>Browse extension source on GitHub</span>
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Right: Authentic MV3 Stream Sniffer popup */}
        <div className="lg:col-span-6">
          <div
            data-ui="phierdl-companion"
            className="mx-auto max-w-[460px] rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5 shadow-[var(--shadow-floating)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] pb-3.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                >
                  <ArrowDownToLine size={13} strokeWidth={1.75} />
                </span>
                <span className="text-[14px] font-semibold text-[var(--color-ink)]">
                  PhierDL Companion
                </span>
              </div>
              <span className="font-mono-tabular inline-flex items-center gap-1.5 text-[12px] text-[var(--color-body)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-link)]" />
                Connected · v0.1
              </span>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-[12px] text-[var(--color-mute)]">
                <span>Detected media on this tab</span>
                <span className="font-mono-tabular">3 streams</span>
              </div>

              <ul className="mt-2.5 space-y-2">
                {DETECTED_STREAMS.map((stream) => {
                  const sent = handedOffId === stream.id;
                  return (
                    <li
                      key={stream.id}
                      className="flex items-center justify-between gap-3 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-ink)]">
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
                        className="phier-press shrink-0 cursor-pointer rounded-[6px] bg-[var(--color-primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
                      >
                        {sent ? "Sent" : "Download"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <p className="mt-4 border-t border-[var(--color-hairline)] pt-3 text-[12px] text-[var(--color-body)]">
              Non-DRM streams only. Widevine, PlayReady, and FairPlay are never
              bypassed.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
