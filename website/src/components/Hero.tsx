import { ArrowDownToLine, ArrowRight } from "lucide-react";

import { AsciiHeroCanvas } from "@/components/AsciiHeroCanvas";
import { LaptopPreview } from "@/components/laptop-preview";
import { RustHighlight } from "@/components/RustHighlight";
import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface HeroProps {
  release: ReleaseInfo;
}

export function Hero({ release }: HeroProps) {
  return (
    <section className="relative overflow-hidden bg-white pb-14 pt-20 sm:pb-20 sm:pt-28">
      <AsciiHeroCanvas />

      <div className="relative z-10 mx-auto max-w-[1200px] px-4 text-center sm:px-6">
        <h1 className="mx-auto max-w-[820px] text-[44px] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--color-ink)] sm:text-[64px] lg:text-[72px]">
          Downloads, built in <RustHighlight />.
        </h1>

        <p className="mx-auto mt-5 max-w-[540px] text-[17px] leading-[1.5] text-[var(--color-body)] sm:text-[18px]">
          Fast multi-segment HTTP transfers, native BitTorrent &amp; magnet
          links, and a universal stream sniffer. Free, open source, and 100%
          local.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap">
          <a
            href={release.downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-6 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 sm:w-auto"
          >
            <ArrowDownToLine size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Download for Windows</span>
          </a>

          <a
            href={release.macDownloadUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--color-hairline)] bg-white px-6 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[#fafafa] sm:w-auto"
          >
            <ArrowDownToLine size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Download for macOS</span>
          </a>

          <a
            href={SITE_CONFIG.github.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-[#f2f2f2] px-6 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[#e8e8e8] sm:w-auto"
          >
            <span>View on GitHub</span>
            <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
          </a>
        </div>

        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--color-mute)]">
          <span>{SITE_CONFIG.platforms.available}</span>
          <span aria-hidden="true">·</span>
          <span>{release.version}</span>
          <span aria-hidden="true">·</span>
          <span>{SITE_CONFIG.platforms.planned}</span>
        </p>

        <LaptopPreview />
      </div>
    </section>
  );
}
