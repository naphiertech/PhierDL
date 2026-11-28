import {
  ArrowDownToLine,
  ArrowUpRight,
  Github,
  Globe,
  Heart,
} from "lucide-react";

import { SITE_CONFIG, type SupportLinkIcon } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface FooterProps {
  release: ReleaseInfo;
}

const SUPPORT_ICONS: Record<SupportLinkIcon, typeof Heart> = {
  heart: Heart,
  globe: Globe,
  github: Github,
};

export function Footer({ release }: FooterProps) {
  return (
    <div className="bg-[#0c0c0d] text-[#ededed]">
      {/* Closing CTA band */}
      <section className="mx-auto max-w-[820px] px-4 py-24 text-center sm:px-6 sm:py-32">
        <h2 className="text-[40px] font-semibold leading-[1.04] tracking-[-0.045em] text-[#ededed] sm:text-[56px]">
          Own your downloads.
        </h2>
        <p className="mx-auto mt-5 max-w-[480px] text-[17px] leading-[1.55] text-[#a1a1a1]">
          Grab the standalone Windows binary from GitHub Releases or build the
          Rust workspace yourself.
        </p>

        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={release.downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#ededed] px-7 text-[15px] font-medium text-[#0c0c0d] hover:opacity-90 sm:w-auto"
          >
            <ArrowDownToLine size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>Download for Windows</span>
          </a>

          <a
            href={SITE_CONFIG.github.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-transparent px-7 text-[15px] font-medium text-[#ededed] hover:bg-white/5 sm:w-auto"
          >
            <Github size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>Star on GitHub</span>
          </a>
        </div>

        <p className="mt-5 text-[13px] text-[#8f8f8f]">
          {SITE_CONFIG.platforms.available} · {release.version} ·{" "}
          {SITE_CONFIG.platforms.planned}
        </p>
      </section>

      {/* Open Editorial Footer with full-width "Support the Creator" row */}
      <footer className="border-t border-white/10">
        <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-[540px]">
              <p className="text-[16px] font-semibold tracking-[-0.02em] text-[#ededed]">
                Support the Creator
              </p>
              <p className="mt-1.5 text-[14px] leading-[1.55] text-[#a1a1a1]">
                Built independently by{" "}
                <span className="text-[#ededed]">{SITE_CONFIG.creator.name}</span>{" "}
                (@{SITE_CONFIG.creator.handle}). Zero telemetry, zero ads, and
                zero paywalls.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {SITE_CONFIG.creator.supportLinks.map((link) => {
                const Icon = SUPPORT_ICONS[link.icon];
                const isPrimary = Boolean(link.primary);

                return (
                  <a
                    key={link.id}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className={`phier-press group inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-[13px] font-medium ${
                      isPrimary
                        ? "border-[#ededed] bg-[#ededed] text-[#0c0c0d] hover:opacity-90"
                        : "border-white/15 bg-white/[0.03] text-[#ededed] hover:bg-white/10"
                    }`}
                  >
                    <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{link.label}</span>
                    <ArrowUpRight
                      size={13}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="opacity-70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </a>
                );
              })}
            </div>
          </div>

          <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-8 text-[13px] text-[#8f8f8f] sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5 text-[#ededed]">
              <span
                aria-hidden="true"
                className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[#ededed] text-[#0c0c0d]"
              >
                <ArrowDownToLine size={13} strokeWidth={1.75} />
              </span>
              <span className="font-semibold tracking-[-0.25px]">
                {SITE_CONFIG.name}
              </span>
              <span className="text-[#8f8f8f]">
                · © {new Date().getFullYear()} {SITE_CONFIG.creator.name}
              </span>
            </div>

            <nav
              aria-label="Footer links"
              className="flex flex-wrap items-center gap-x-6 gap-y-2"
            >
              <a href="#engine" className="hover:text-[#ededed]">
                Engine
              </a>
              <a href="#companion" className="hover:text-[#ededed]">
                Companion
              </a>
              <a href="#compare" className="hover:text-[#ededed]">
                Compare
              </a>
              <a
                href={SITE_CONFIG.github.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#ededed]"
              >
                Source
              </a>
              <a
                href={SITE_CONFIG.github.issuesUrl}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#ededed]"
              >
                Issues
              </a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
