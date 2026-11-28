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
    <footer className="border-t border-[var(--color-hairline)] bg-[var(--color-canvas)] py-16">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Brand + Product/Project columns */}
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-3 lg:col-span-6">
            <div className="sm:col-span-1">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                >
                  <ArrowDownToLine size={13} strokeWidth={1.75} />
                </span>
                <span className="text-[15px] font-semibold tracking-[-0.3px] text-[var(--color-ink)]">
                  {SITE_CONFIG.name}
                </span>
              </div>
              <p className="mt-3 text-[13px] leading-[1.55] text-[var(--color-body)]">
                Local-first Rust download manager &amp; universal MV3 stream
                companion.
              </p>
              <p className="mt-3 text-[12px] text-[var(--color-mute)]">
                Latest: {release.version}
              </p>
            </div>

            <div>
              <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                Product
              </p>
              <ul className="mt-3 space-y-2 text-[14px] text-[var(--color-body)]">
                <li>
                  <a href="#features" className="hover:text-[var(--color-ink)]">
                    Features
                  </a>
                </li>
                <li>
                  <a href="#companion" className="hover:text-[var(--color-ink)]">
                    Browser Companion
                  </a>
                </li>
                <li>
                  <a href="#compare" className="hover:text-[var(--color-ink)]">
                    Compare
                  </a>
                </li>
                <li>
                  <a href="#install" className="hover:text-[var(--color-ink)]">
                    Extension Setup
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                Resources
              </p>
              <ul className="mt-3 space-y-2 text-[14px] text-[var(--color-body)]">
                <li>
                  <a
                    href={release.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--color-ink)]"
                  >
                    Windows Release
                  </a>
                </li>
                <li>
                  <a
                    href={SITE_CONFIG.github.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--color-ink)]"
                  >
                    Source Code
                  </a>
                </li>
                <li>
                  <a
                    href={SITE_CONFIG.github.extensionSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--color-ink)]"
                  >
                    MV3 Extension
                  </a>
                </li>
                <li>
                  <a
                    href={SITE_CONFIG.github.issuesUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--color-ink)]"
                  >
                    Report an Issue
                  </a>
                </li>
              </ul>
            </div>
          </div>

          {/* Dedicated Geist "Support the Creator" Card */}
          <div className="lg:col-span-6">
            <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 shadow-[var(--shadow-whisper)]">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)]"
                >
                  <Heart size={14} strokeWidth={1.75} />
                </span>
                <div>
                  <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                    Support the Creator
                  </p>
                  <p className="mt-0.5 text-[14px] font-semibold tracking-[-0.24px] text-[var(--color-ink)]">
                    Built independently by {SITE_CONFIG.creator.name} (
                    <span className="font-normal text-[var(--color-body)]">
                      @{SITE_CONFIG.creator.handle}
                    </span>
                    )
                  </p>
                </div>
              </div>

              <p className="mt-3 text-[13px] leading-[1.55] text-[var(--color-body)]">
                {SITE_CONFIG.creator.supportNote}
              </p>

              {/* Flex-wrap layout prevents label truncation at all desktop & mobile widths */}
              <div className="mt-4 flex flex-wrap gap-2">
                {SITE_CONFIG.creator.supportLinks.map((link) => {
                  const Icon = SUPPORT_ICONS[link.icon];
                  const isPrimary = Boolean(link.primary);

                  return (
                    <a
                      key={link.id}
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className={`phier-press group inline-flex items-center justify-between gap-2 whitespace-nowrap rounded-[6px] border px-3.5 py-2 text-[13px] font-medium ${
                        isPrimary
                          ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:opacity-90"
                          : "border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Icon
                          size={14}
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="shrink-0"
                        />
                        <span>{link.label}</span>
                      </span>
                      <ArrowUpRight
                        size={13}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="shrink-0 opacity-70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                      />
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-[var(--color-hairline)] pt-6 text-[12px] text-[var(--color-body)] sm:flex-row sm:items-center">
          <p>
            © {new Date().getFullYear()} {SITE_CONFIG.name} · Crafted by{" "}
            <a
              href={SITE_CONFIG.creator.websiteUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--color-ink)] underline-offset-4 hover:underline"
            >
              {SITE_CONFIG.creator.name}
            </a>
            . Open source, local-first, non-DRM scope.
          </p>
          <p className="text-[var(--color-mute)]">
            Rust · Tauri v2 · Geist Monochrome
          </p>
        </div>
      </div>
    </footer>
  );
}
