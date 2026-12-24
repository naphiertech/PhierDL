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
    <div className="bg-white text-[var(--color-ink)]">
      {/* Scribblit-style serene monochrome visual CTA banner */}
      <section className="mx-auto max-w-[1200px] px-4 pb-20 pt-8 sm:px-6 sm:pb-24">
        <div className="relative overflow-hidden rounded-[24px] border border-black/[0.06] bg-[#f4f4f4] px-6 pb-28 pt-20 text-center sm:px-12 sm:pb-32 sm:pt-24">
          <img
            src="/images/cta-backdrop.jpg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom opacity-90"
          />

          <div className="relative z-10 mx-auto max-w-[540px]">
            <h2 className="text-[36px] font-semibold leading-[1.06] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
              Own your downloads.
            </h2>
            <p className="mt-3 text-[16px] text-[var(--color-body)]">
              Windows (.exe) and macOS Universal (.dmg) installers with
              automatic updates. Free and open source.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap">
              <a
                href={release.downloadUrl}
                target="_blank"
                rel="noreferrer"
                className="phier-press inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-6 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 sm:w-auto"
              >
                <ArrowDownToLine
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Download for Windows</span>
              </a>

              <a
                href={release.macDownloadUrl}
                target="_blank"
                rel="noreferrer"
                className="phier-press inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-black/[0.08] bg-white px-6 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[#fafafa] sm:w-auto"
              >
                <ArrowDownToLine
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Download for macOS</span>
              </a>

              <a
                href={SITE_CONFIG.github.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="phier-press inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-black/[0.08] bg-white px-6 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[#fafafa] sm:w-auto"
              >
                <Github size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Star on GitHub</span>
              </a>
            </div>

            <p className="mt-4 text-[12px] text-[var(--color-body)]">
              {SITE_CONFIG.platforms.available} · {release.version} ·{" "}
              {SITE_CONFIG.platforms.planned}
            </p>
          </div>
        </div>
      </section>

      {/* Airy light monochrome editorial footer with "Support the Creator" */}
      <footer className="border-t border-[var(--color-hairline)] bg-white">
        <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-[500px]">
              <p className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
                Support the Creator
              </p>
              <p className="mt-1 text-[14px] text-[var(--color-body)]">
                Built independently by{" "}
                <span className="font-medium text-[var(--color-ink)]">
                  {SITE_CONFIG.creator.name}
                </span>{" "}
                (@{SITE_CONFIG.creator.handle}). Zero ads, zero paywalls.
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
                        ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:opacity-90"
                        : "border-[var(--color-hairline)] bg-[#fafafa] text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]"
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

          <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-[var(--color-hairline)] pt-8 text-[13px] text-[var(--color-mute)] sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5 text-[var(--color-ink)]">
              <span
                aria-hidden="true"
                className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
              >
                <ArrowDownToLine size={13} strokeWidth={1.75} />
              </span>
              <span className="font-semibold tracking-[-0.25px]">
                {SITE_CONFIG.name}
              </span>
              <span className="text-[var(--color-mute)]">
                · © {new Date().getFullYear()} {SITE_CONFIG.creator.name}
              </span>
            </div>

            <nav
              aria-label="Footer links"
              className="flex flex-wrap items-center gap-x-6 gap-y-2"
            >
              <a href="#engine" className="hover:text-[var(--color-ink)]">
                Features
              </a>
              <a href="#companion" className="hover:text-[var(--color-ink)]">
                Companion
              </a>
              <a href="#compare" className="hover:text-[var(--color-ink)]">
                Compare
              </a>
              <a href="#faq" className="hover:text-[var(--color-ink)]">
                FAQ
              </a>
              <a href="#report-bug" className="hover:text-[var(--color-ink)]">
                Report bug
              </a>
              <a
                href={SITE_CONFIG.github.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[var(--color-ink)]"
              >
                Source
              </a>
              <a
                href={SITE_CONFIG.github.issuesUrl}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[var(--color-ink)]"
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
