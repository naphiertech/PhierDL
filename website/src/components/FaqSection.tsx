"use client";

import { useId, useState } from "react";
import { ExternalLink, Plus } from "lucide-react";

import { SITE_CONFIG } from "@/config/site";

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: "smartscreen",
    question: "Why do Windows SmartScreen or macOS Gatekeeper warn on first launch?",
    answer:
      "PhierDL ships as a free, independently built open-source desktop app without paid Windows or Apple Developer code-signing certificates yet. On Windows, choose More info → Run anyway. On macOS, drag PhierDL.app into Applications and run `xattr -cr /Applications/PhierDL.app` in Terminal once before opening. Every release publishes SHA256SUMS.txt and full source on GitHub.",
  },
  {
    id: "bittorrent",
    question: "Does PhierDL support BitTorrent and magnet links?",
    answer:
      "Yes. PhierDL includes a lazy-initialized, pure-Rust BitTorrent engine (librqbit) with DHT, PEX, uTP, per-file selection, Windows .torrent/magnet: associations, and instant left-click handoff from the Browser Companion. Seeding stops automatically when a download finishes by default (opt-in with share-ratio caps in Settings → Torrents).",
  },
  {
    id: "media-tools",
    question: "Do I need to install yt-dlp or ffmpeg manually?",
    answer:
      "No. Multi-segment HTTP transfers work out of the box, and PhierDL includes one-click inline installation and updates for yt-dlp, ffmpeg, and deno directly inside Settings → Media tools.",
  },
  {
    id: "supported-sites",
    question: "Which video sites and streams are supported?",
    answer:
      "PhierDL handles major media sites via yt-dlp plus any unencrypted HLS (.m3u8), DASH (.mpd), progressive MP4/WebM, or subtitle track detected by the Browser Companion. Encrypted DRM services (Widevine, PlayReady, FairPlay) are never bypassed.",
  },
  {
    id: "extension-safety",
    question: "Why load the Browser Companion unpacked, and is it safe?",
    answer:
      "Loading extensions/browser/ unpacked lets you inspect the exact Manifest V3 source before enabling it. It talks exclusively to 127.0.0.1 over the Loopback Bridge using your local Pairing Token with zero telemetry.",
  },
  {
    id: "platforms",
    question: "Which platforms are supported?",
    answer:
      "Windows 10/11 (x64 .exe) and macOS 11+ (Universal Apple Silicon & Intel .dmg) are available now with built-in signed auto-updates. Linux builds are planned next.",
  },
] as const;

export function FaqSection() {
  const [openId, setOpenId] = useState<string | null>(null);
  const baseId = useId();

  return (
    <section
      id="faq"
      aria-labelledby={`${baseId}-heading`}
      className="border-t border-[var(--color-hairline)] bg-[#fafafa] py-20 sm:py-28"
    >
      <div className="mx-auto grid max-w-[1000px] grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <h2
            id={`${baseId}-heading`}
            className="text-[32px] font-semibold leading-[1.1] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[38px]"
          >
            Questions, answered.
          </h2>
          <p className="mt-3 text-[15px] leading-[1.55] text-[var(--color-body)]">
            Key details before you download.
          </p>
          <a
            href={SITE_CONFIG.github.issuesUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-ink)] underline-offset-4 hover:underline"
          >
            <span>Ask on GitHub Issues</span>
            <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
          </a>
        </div>

        <div className="divide-y divide-[var(--color-hairline)] border-y border-[var(--color-hairline)] lg:col-span-8">
          {FAQ_ITEMS.map((item) => {
            const isOpen = openId === item.id;
            const buttonId = `${baseId}-btn-${item.id}`;
            const panelId = `${baseId}-panel-${item.id}`;

            return (
              <div key={item.id}>
                <h3 className="m-0">
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() =>
                      setOpenId((current) =>
                        current === item.id ? null : item.id,
                      )
                    }
                    className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left text-[15px] font-medium text-[var(--color-ink)] transition-colors hover:opacity-80"
                  >
                    <span>{item.question}</span>
                    <Plus
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className={`shrink-0 text-[var(--color-mute)] transition-transform duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                        isOpen ? "rotate-45 text-[var(--color-ink)]" : "rotate-0"
                      }`}
                    />
                  </button>
                </h3>

                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  aria-hidden={!isOpen}
                  className={`grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                    isOpen
                      ? "grid-rows-[1fr] opacity-100"
                      : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="pb-5 pr-8 text-[14px] leading-[1.6] text-[var(--color-body)]">
                      {item.answer}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
