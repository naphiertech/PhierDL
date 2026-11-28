"use client";

import { useState } from "react";
import {
  ArrowDownToLine,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Puzzle,
  Radio,
} from "lucide-react";

import { SITE_CONFIG } from "@/config/site";

const DETECTED_STREAMS = [
  {
    id: "master",
    badge: "HLS",
    title: "Episode 04 — Master Playlist (1080p + AAC)",
    meta: "cdn.example-stream.net · Referer captured",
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
    meta: "Subtitle track",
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
    <section id="companion" className="bg-[#fafafa] py-24 sm:py-32">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="mx-auto max-w-[540px] text-center">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
            PhierDL Browser Companion
          </h2>
          <p className="mt-3 text-[16px] leading-[1.55] text-[var(--color-body)]">
            One Manifest V3 extension for Chrome, Edge, Brave, and Firefox.
          </p>
        </div>

        {/* Scribblit-inspired visual left panel + ultra-short 3-point right stack */}
        <div className="mt-14 grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-7">
            <div className="rounded-[24px] border border-black/[0.05] bg-[#f0f0f0] p-4 sm:p-8">
              <div
                data-ui="phierdl-companion"
                className="mx-auto max-w-[440px] rounded-[16px] border border-black/[0.06] bg-white p-5 shadow-[var(--shadow-floating)]"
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

                <ul className="mt-3.5 space-y-2">
                  {DETECTED_STREAMS.map((stream) => {
                    const sent = handedOffId === stream.id;
                    return (
                      <li
                        key={stream.id}
                        className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--color-hairline)] bg-[#fafafa] p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-tabular rounded-[6px] border border-[var(--color-hairline)] bg-white px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-ink)]">
                              {stream.badge}
                            </span>
                            <span className="truncate text-[13px] font-medium text-[var(--color-ink)]">
                              {stream.title}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[12px] text-[var(--color-mute)]">
                            {stream.meta}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHandedOffId(stream.id)}
                          className="phier-press shrink-0 cursor-pointer rounded-full bg-[var(--color-primary)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
                        >
                          {sent ? "Sent" : "Download"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>

          <div className="space-y-7 lg:col-span-5">
            <div className="flex gap-3.5">
              <Puzzle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--color-ink)]"
              />
              <div>
                <h3 className="text-[16px] font-semibold text-[var(--color-ink)]">
                  Load unpacked
                </h3>
                <p className="mt-1 text-[14px] text-[var(--color-body)]">
                  Select <code className="font-mono-tabular text-[13px]">extensions/browser/</code> in your browser.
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
                      className="phier-press inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-hairline)] bg-white px-3 py-1 text-[12px] hover:bg-[var(--color-hairline-soft)]"
                    >
                      <code className="font-mono-tabular text-[var(--color-ink)]">
                        {item.url}
                      </code>
                      {copiedKey === item.key ? (
                        <Check
                          size={12}
                          strokeWidth={2}
                          aria-hidden="true"
                          className="text-[var(--color-link)]"
                        />
                      ) : (
                        <Copy
                          size={12}
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="text-[var(--color-mute)]"
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-3.5">
              <KeyRound
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--color-ink)]"
              />
              <div>
                <h3 className="text-[16px] font-semibold text-[var(--color-ink)]">
                  Pair locally
                </h3>
                <p className="mt-1 text-[14px] text-[var(--color-body)]">
                  Paste your Pairing Token over loopback port{" "}
                  <code className="font-mono-tabular text-[13px]">47832</code>.
                </p>
              </div>
            </div>

            <div className="flex gap-3.5">
              <Radio
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--color-ink)]"
              />
              <div>
                <h3 className="text-[16px] font-semibold text-[var(--color-ink)]">
                  One-click handoff
                </h3>
                <p className="mt-1 text-[14px] text-[var(--color-body)]">
                  Captures non-DRM streams cleanly. Falls back to browser when
                  closed.
                </p>
              </div>
            </div>

            <div className="pt-1">
              <a
                href={SITE_CONFIG.github.extensionSourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-ink)] underline-offset-4 hover:underline"
              >
                <span>Extension source on GitHub</span>
                <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
