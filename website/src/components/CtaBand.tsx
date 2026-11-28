import { ArrowDownToLine, Github } from "lucide-react";

import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface CtaBandProps {
  release: ReleaseInfo;
}

export function CtaBand({ release }: CtaBandProps) {
  return (
    <section className="bg-[var(--color-canvas)] py-24 sm:py-28">
      <div className="mx-auto max-w-[820px] px-4 text-center sm:px-6">
        <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
          Ready When You Are · {release.version}
        </p>
        <h2 className="mt-3 text-[36px] font-semibold leading-[1.08] tracking-[-1.6px] text-[var(--color-ink)] sm:text-[48px]">
          Own your downloads.
        </h2>
        <p className="mx-auto mt-4 max-w-[520px] text-[16px] leading-[1.55] text-[var(--color-body)]">
          Download the standalone Windows executable directly from GitHub
          Releases, or inspect and build the Rust workspace yourself.
        </p>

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
            <span>Star on GitHub</span>
          </a>
        </div>

        <p className="mt-4 text-[12px] text-[var(--color-body)]">
          {SITE_CONFIG.platforms.available} · {SITE_CONFIG.platforms.planned}
        </p>
      </div>
    </section>
  );
}
