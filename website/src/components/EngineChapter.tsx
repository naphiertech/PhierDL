"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Eye, Image as ImageIcon } from "lucide-react";

import {
  AudioLiveView,
  LocalLiveView,
  SnifferLiveView,
  SpeedLiveView,
} from "@/components/engine-showcase/EngineLiveViews";

const SPOTLIGHT_INTERVAL_MS = 4600;
const TELEMETRY_TICK_MS = 1100;

interface FeatureTile {
  id: "speed" | "sniffer" | "audio" | "local";
  title: string;
  caption: string;
  image: string;
  alt: string;
  renderLive: (tick: number) => ReactNode;
}

const FEATURE_TILES: readonly FeatureTile[] = [
  {
    id: "speed",
    title: "Parallel Rust Engine",
    caption: "Eight byte-range connections saturate your link.",
    image: "/images/feature-speed.jpg",
    alt: "Monochrome 3D illustration of eight parallel obsidian and frosted glass data rails converging into a silver collector block",
    renderLive: (tick) => <SpeedLiveView tick={tick} />,
  },
  {
    id: "sniffer",
    title: "Universal Stream Sniffer",
    caption: "Catches HLS, DASH, MP4, and subtitles automatically.",
    image: "/images/feature-sniffer.jpg",
    alt: "Monochrome 3D illustration of frosted glass orbital rings capturing floating media frames around an obsidian optical lens",
    renderLive: () => <SnifferLiveView />,
  },
  {
    id: "audio",
    title: "Demuxed Audio Preserved",
    caption: "Auto-upgrades HLS playlists so video keeps sound.",
    image: "/images/feature-audio.jpg",
    alt: "Monochrome 3D illustration of a film ribbon and acoustic wave merging cleanly inside a frosted crystal prism",
    renderLive: (tick) => <AudioLiveView tick={tick} />,
  },
  {
    id: "local",
    title: "100% Local & Private",
    caption: "Local SQLite queues, Loopback Bridge, zero telemetry.",
    image: "/images/feature-local.jpg",
    alt: "Monochrome 3D illustration of a matte black vault cube and silver storage discs resting in a frosted glass tray",
    renderLive: () => <LocalLiveView />,
  },
] as const;

export function EngineChapter() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [autoIndex, setAutoIndex] = useState<number>(0);
  const [hoveredId, setHoveredId] = useState<FeatureTile["id"] | null>(null);
  const [focusedId, setFocusedId] = useState<FeatureTile["id"] | null>(null);
  const [pinnedMap, setPinnedMap] = useState<
    Partial<Record<FeatureTile["id"], boolean>>
  >({});
  const [tick, setTick] = useState(0);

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
        setInView(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.25 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Scroll-triggered choreographed spotlight pauses when hovered OR keyboard-focused
  useEffect(() => {
    if (!inView || reducedMotion || hoveredId !== null || focusedId !== null) {
      return;
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setAutoIndex((prev) => (prev + 1) % FEATURE_TILES.length);
      }
    }, SPOTLIGHT_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [inView, reducedMotion, hoveredId, focusedId]);

  useEffect(() => {
    if (!inView || reducedMotion) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setTick((prev) => prev + 1);
      }
    }, TELEMETRY_TICK_MS);

    return () => window.clearInterval(timer);
  }, [inView, reducedMotion]);

  const isTileLive = (tile: FeatureTile, index: number): boolean => {
    const pinned = pinnedMap[tile.id];
    if (typeof pinned === "boolean") {
      return pinned;
    }
    if (hoveredId === tile.id || focusedId === tile.id) {
      return true;
    }
    if (inView && !reducedMotion && hoveredId === null && focusedId === null) {
      return autoIndex === index;
    }
    return false;
  };

  const toggleTileView = (tile: FeatureTile, index: number) => {
    const currentlyLive = isTileLive(tile, index);
    setPinnedMap((prev) => ({
      ...prev,
      [tile.id]: !currentlyLive,
    }));
  };

  return (
    <section
      ref={sectionRef}
      id="engine"
      className="bg-white pb-24 pt-16 sm:pb-32 sm:pt-20"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="max-w-[560px]">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
            Built for speed. Simple by default.
          </h2>
          <p className="mt-3 text-[16px] leading-[1.55] text-[var(--color-body)]">
            Hover the artwork or click Live view to inspect the real PhierDL
            app.
          </p>
        </div>

        {/* 2x2 showcase: 3D studio renders smoothly cross-fade into real-time PhierDL UI views */}
        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {FEATURE_TILES.map((tile, index) => {
            const showLive = isTileLive(tile, index);

            return (
              <article
                key={tile.id}
                className="overflow-hidden rounded-[20px] border border-black/[0.06] bg-[#f4f4f4]"
              >
                {/* Visual stage: min-h-[308px] on mobile prevents live card clipping; 16/10 on sm+ */}
                <div
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") {
                      setHoveredId(tile.id);
                      setPinnedMap((prev) => {
                        if (prev[tile.id] === false) {
                          const next = { ...prev };
                          delete next[tile.id];
                          return next;
                        }
                        return prev;
                      });
                    }
                  }}
                  onPointerLeave={(event) => {
                    if (event.pointerType === "mouse") {
                      setHoveredId((current) =>
                        current === tile.id ? null : current,
                      );
                    }
                  }}
                  className="relative min-h-[308px] w-full overflow-hidden bg-[#f4f4f4] sm:aspect-[16/10] sm:min-h-0"
                >
                  {/* Layer 1: Bespoke monochrome 3D sculpture */}
                  <img
                    src={tile.image}
                    alt={tile.alt}
                    loading="lazy"
                    aria-hidden={showLive}
                    className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                      showLive
                        ? "pointer-events-none scale-[1.03] opacity-0"
                        : "scale-100 opacity-100"
                    }`}
                  />

                  {/* Layer 2: Real-time PhierDL desktop app view */}
                  <div
                    aria-hidden={!showLive}
                    inert={!showLive}
                    onFocus={() => setFocusedId(tile.id)}
                    onBlur={(event) => {
                      if (
                        !event.currentTarget.contains(
                          event.relatedTarget as Node,
                        )
                      ) {
                        setFocusedId((current) =>
                          current === tile.id ? null : current,
                        );
                      }
                    }}
                    className={`absolute inset-0 transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                      showLive
                        ? "pointer-events-auto scale-100 opacity-100"
                        : "pointer-events-none scale-[0.96] opacity-0"
                    }`}
                  >
                    {tile.renderLive(tick)}
                  </div>
                </div>

                {/* Caption strip with crisp Live view / Artwork toggle */}
                <div className="flex items-center justify-between gap-3 border-t border-black/[0.05] bg-white px-5 py-4 sm:px-6 sm:py-5">
                  <div className="min-w-0">
                    <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--color-ink)] sm:text-[18px]">
                      {tile.title}
                    </h3>
                    <p className="mt-1 text-[13px] text-[var(--color-body)] sm:text-[14px]">
                      {tile.caption}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleTileView(tile, index)}
                    aria-pressed={showLive}
                    aria-label={
                      showLive
                        ? `Show artwork for ${tile.title}`
                        : `Show live app view for ${tile.title}`
                    }
                    className={`phier-press inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                      showLive
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-black/[0.08] bg-[#fafafa] text-[var(--color-ink)] hover:bg-[#f2f2f2]"
                    }`}
                  >
                    {showLive ? (
                      <>
                        <ImageIcon
                          size={12}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Artwork</span>
                      </>
                    ) : (
                      <>
                        <Eye size={12} strokeWidth={1.75} aria-hidden="true" />
                        <span>Live view</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
