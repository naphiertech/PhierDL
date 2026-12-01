"use client";

import { useState } from "react";
import { ArrowDownToLine, Menu, X } from "lucide-react";

import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface NavbarProps {
  release: ReleaseInfo;
}

const NAV_LINKS = [
  { href: "#engine", label: "Engine" },
  { href: "#companion", label: "Companion" },
  { href: "#compare", label: "Compare" },
  { href: "#faq", label: "FAQ" },
  { href: "#report-bug", label: "Report bug" },
] as const;

export function Navbar({ release }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--color-hairline)] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <a
          href="#"
          className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.3px] text-[var(--color-ink)]"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
          >
            <ArrowDownToLine size={15} strokeWidth={1.75} />
          </span>
          <span>{SITE_CONFIG.name}</span>
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 md:flex"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[14px] text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-4 md:flex">
          <a
            href={SITE_CONFIG.github.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[14px] text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
          >
            GitHub
          </a>
          <a
            href={release.downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="phier-press inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--color-primary)] px-3.5 text-[13px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
          >
            <span>Download</span>
          </a>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          className="phier-press inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)] md:hidden"
        >
          {mobileOpen ? (
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Menu size={16} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>

      {mobileOpen ? (
        <div className="border-t border-[var(--color-hairline)] bg-[var(--color-canvas)] px-4 py-4 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-[6px] px-3 py-2 text-[14px] text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-3 flex flex-col gap-2 border-t border-[var(--color-hairline)] pt-3">
            <a
              href={release.downloadUrl}
              target="_blank"
              rel="noreferrer"
              className="phier-press inline-flex h-10 items-center justify-center rounded-[6px] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)]"
            >
              Download ({release.version})
            </a>
            <a
              href={SITE_CONFIG.github.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="phier-press inline-flex h-10 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-[14px] font-medium text-[var(--color-ink)]"
            >
              GitHub
            </a>
          </div>
        </div>
      ) : null}
    </header>
  );
}
