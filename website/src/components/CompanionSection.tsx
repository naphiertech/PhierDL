"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Puzzle,
  Radio,
} from "lucide-react";

import { CompanionStage } from "@/components/companion-tutorial/CompanionStage";
import {
  computePlaybackState,
  SCENE_DURATION_MS,
  TOTAL_DURATION_MS,
  TUTORIAL_STEPS,
} from "@/components/companion-tutorial/timeline";
import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

interface CompanionSectionProps {
  release: ReleaseInfo;
}

const STEP_ICONS = [Puzzle, KeyRound, Radio] as const;

export function CompanionSection({ release }: CompanionSectionProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [inView, setInView] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      setReducedMotion(
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    }
  }, []);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInView(visible);
      },
      { threshold: 0.3 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const isPlaying = inView && !userPaused && !reducedMotion;

  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const delta = Math.min(100, Math.max(0, now - lastNow));
      lastNow = now;
      if (document.visibilityState === "visible") {
        setElapsedMs((prev) => (prev + delta) % TOTAL_DURATION_MS);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const playback = computePlaybackState(elapsedMs, reducedMotion);

  const handleSelectScene = (index: 0 | 1 | 2) => {
    setElapsedMs(index * SCENE_DURATION_MS + (reducedMotion ? 0 : 10));
  };

  const handleTogglePlay = () => {
    if (reducedMotion) {
      setElapsedMs(
        ((playback.sceneIndex + 1) % TUTORIAL_STEPS.length) * SCENE_DURATION_MS,
      );
      return;
    }
    setUserPaused((prev) => !prev);
  };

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
    <section
      ref={sectionRef}
      id="companion"
      className="bg-[#fafafa] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="mx-auto max-w-[540px] text-center">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
            PhierDL Browser Companion
          </h2>
          <p className="mt-3 text-[16px] leading-[1.55] text-[var(--color-body)]">
            Scroll-triggered walkthrough for Chrome, Edge, Brave, and Firefox.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left: Scroll-triggered 3-scene real-UI walkthrough */}
          <div className="lg:col-span-8">
            <CompanionStage
              playback={playback}
              isPlaying={isPlaying}
              reducedMotion={reducedMotion}
              onTogglePlay={handleTogglePlay}
              onSelectScene={handleSelectScene}
            />
          </div>

          {/* Right: Synced clickable chapters + copyable extension URLs */}
          <div className="space-y-4 lg:col-span-4">
            {TUTORIAL_STEPS.map((step) => {
              const Icon = STEP_ICONS[step.index];
              const isActive = playback.sceneIndex === step.index;

              return (
                <div
                  key={step.id}
                  className={`rounded-[14px] border p-4 transition-colors duration-200 ${
                    isActive
                      ? "border-black/[0.10] bg-white shadow-[var(--shadow-whisper)]"
                      : "border-transparent bg-transparent hover:bg-black/[0.02]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectScene(step.index)}
                    aria-pressed={isActive}
                    className="flex w-full cursor-pointer items-start gap-3.5 text-left"
                  >
                    <Icon
                      size={18}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className={`mt-0.5 shrink-0 transition-colors ${
                        isActive
                          ? "text-[var(--color-ink)]"
                          : "text-[var(--color-mute)]"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <h3
                        className={`text-[15px] font-semibold transition-colors ${
                          isActive
                            ? "text-[var(--color-ink)]"
                            : "text-[var(--color-body)]"
                        }`}
                      >
                        {step.title}
                      </h3>
                      <p className="mt-1 text-[14px] text-[var(--color-body)]">
                        {step.caption}
                      </p>
                    </div>
                  </button>

                  {step.id === "load" ? (
                    <div className="mt-3 flex flex-col items-start gap-1.5 pl-7">
                      {[
                        {
                          key: "chrome",
                          label: "Chromium",
                          url: "chrome://extensions",
                        },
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
                          className="phier-press inline-flex max-w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--color-hairline)] bg-[#fafafa] px-2.5 py-1 text-[11px] hover:bg-[var(--color-hairline-soft)]"
                        >
                          <code className="font-mono-tabular truncate text-[var(--color-ink)]">
                            {item.url}
                          </code>
                          {copiedKey === item.key ? (
                            <Check
                              size={11}
                              strokeWidth={2}
                              aria-hidden="true"
                              className="shrink-0 text-[var(--color-link)]"
                            />
                          ) : (
                            <Copy
                              size={11}
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className="shrink-0 text-[var(--color-mute)]"
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}

            <div className="flex flex-col items-start gap-2.5 pl-4 pt-2">
              <a
                href={release.companionZipUrl}
                target="_blank"
                rel="noreferrer"
                className="phier-press inline-flex h-9 items-center gap-2 rounded-full bg-[var(--color-primary)] px-4 text-[13px] font-medium text-[var(--color-on-primary)] hover:opacity-90"
              >
                <ArrowDownToLine
                  size={14}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Download Companion (.zip)</span>
              </a>
              <a
                href={SITE_CONFIG.github.extensionSourceUrl}
                target="_blank"
                rel="noreferrer"
                className="ml-3.5 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-ink)] underline-offset-4 hover:underline"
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
