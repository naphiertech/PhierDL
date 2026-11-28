import { ArrowDownToLine, Github } from "lucide-react";

import { AsciiHeroCanvas } from "@/components/AsciiHeroCanvas";
import { LaptopPreview } from "@/components/LaptopPreview";
import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface HeroProps {
  release: ReleaseInfo;
}

export function Hero({ release }: HeroProps) {
  return (
    <section className="relative overflow-hidden border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] pb-20 pt-20 sm:pb-28 sm:pt-28">
      <AsciiHeroCanvas />

      <div className="relative z-10 mx-auto max-w-[1200px] px-4 text-center sm:px-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)]/90 px-3.5 py-1 shadow-[var(--shadow-whisper)] backdrop-blur-sm">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[var(--color-link)]"
          />
          <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-body)]">
            Open-Source Rust Download Manager · {release.version}
          </span>
        </div>

        <h1 className="mx-auto mt-6 max-w-[780px] text-[40px] font-semibold leading-[1.04] tracking-[-0.045em] text-[var(--color-ink)] sm:text-[56px] sm:leading-[1.02]">
          Downloads, engineered to the metal.
        </h1>

        <p className="mx-auto mt-5 max-w-[600px] text-[16px] leading-[1.55] text-[var(--color-body)] sm:text-[18px]">
          Multi-segment Rust transfers, a passive MV3 Stream Sniffer for HLS and
          DASH media, and a calm Geist monochrome interface—100% local, zero
          telemetry, and completely free.
        </p>

        {/* Marketing pill CTAs per DESIGN.md (rounded-full 100px pills) */}
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={release.downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-6 text-[16px] font-medium text-[var(--color-on-primary)] hover:opacity-90 sm:w-auto"
          >
            <ArrowDownToLine size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>Download for Windows</span>
          </a>

          <a
            href={SITE_CONFIG.github.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-6 text-[16px] font-medium text-[var(--color-ink)] shadow-[var(--shadow-whisper)] hover:bg-[var(--color-hairline-soft)] sm:w-auto"
          >
            <Github size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>View Source on GitHub</span>
          </a>
        </div>

        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] text-[var(--color-body)]">
          <span>{SITE_CONFIG.platforms.available}</span>
          <span aria-hidden="true" className="text-[var(--color-mute)]">·</span>
          <span>Free &amp; Open Source</span>
          <span aria-hidden="true" className="text-[var(--color-mute)]">·</span>
          <span>{SITE_CONFIG.platforms.planned}</span>
        </p>

        <LaptopPreview />
      </div>
    </section>
  );
}
