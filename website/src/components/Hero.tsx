import { ArrowDownToLine, Github } from "lucide-react";

import { AsciiHeroCanvas } from "@/components/AsciiHeroCanvas";
import { LaptopPreview } from "@/components/laptop-preview";
import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface HeroProps {
  release: ReleaseInfo;
}

export function Hero({ release }: HeroProps) {
  return (
    <section className="relative overflow-hidden bg-[var(--color-canvas)] pb-24 pt-20 sm:pb-32 sm:pt-28">
      <AsciiHeroCanvas />

      <div className="relative z-10 mx-auto max-w-[1200px] px-4 text-center sm:px-6">
        <h1 className="mx-auto max-w-[820px] text-[44px] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--color-ink)] sm:text-[64px] lg:text-[72px]">
          Downloads, built in Rust.
        </h1>

        <p className="mx-auto mt-6 max-w-[540px] text-[17px] leading-[1.55] text-[var(--color-body)] sm:text-[19px]">
          Multi-segment HTTP speed and a universal MV3 stream sniffer. Free,
          open source, and 100% local.
        </p>

        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={release.downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-7 text-[15px] font-medium text-[var(--color-on-primary)] hover:opacity-90 sm:w-auto"
          >
            <ArrowDownToLine size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>Download for Windows</span>
          </a>

          <a
            href={SITE_CONFIG.github.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-7 text-[15px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)] sm:w-auto"
          >
            <Github size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>View on GitHub</span>
          </a>
        </div>

        <p className="mt-5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[13px] text-[var(--color-body)]">
          <span>{SITE_CONFIG.platforms.available}</span>
          <span aria-hidden="true" className="text-[var(--color-mute)]">
            ·
          </span>
          <span>{release.version}</span>
          <span aria-hidden="true" className="text-[var(--color-mute)]">
            ·
          </span>
          <span>{SITE_CONFIG.platforms.planned}</span>
        </p>

        <LaptopPreview />
      </div>
    </section>
  );
}
