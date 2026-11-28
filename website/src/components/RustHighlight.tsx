"use client";

import { useEffect, useId, useRef, useState } from "react";

const INITIAL_PEEK_DELAY_MS = 1800;
const PEEK_DURATION_MS = 2400;
const PEEK_CYCLE_MS = 7200;

function RustEmblemSvg({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Precision 12-tooth Rust gear ring */}
      <g fill="#ce422b">
        {Array.from({ length: 12 }).map((_, index) => (
          <rect
            key={index}
            x="14.5"
            y="1.5"
            width="3"
            height="4"
            rx="0.9"
            transform={`rotate(${index * 30} 16 16)`}
          />
        ))}
      </g>
      <circle
        cx="16"
        cy="16"
        r="11.2"
        stroke="#ce422b"
        strokeWidth="2.4"
        fill="#ffffff"
      />
      {/* Iconic 5-hole inner cog ring */}
      {[0, 72, 144, 216, 288].map((deg) => (
        <circle
          key={deg}
          cx="16"
          cy="7.5"
          r="1"
          fill="#ce422b"
          transform={`rotate(${deg} 16 16)`}
        />
      ))}
      {/* Crisp architectural R monogram */}
      <path
        d="M12.2 21V11.3h4.3c2.1 0 3.4 1.05 3.4 2.8 0 1.25-.68 2.15-1.85 2.52L20.3 21h-2.35l-1.95-3.95h-1.65V21H12.2Zm2.15-5.65h1.95c.92 0 1.45-.45 1.45-1.22 0-.78-.53-1.2-1.45-1.2h-1.95v2.42Z"
        fill="#171717"
      />
    </svg>
  );
}

export function RustHighlight() {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [peeking, setPeeking] = useState(false);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipId = useId();
  const open = hovered || pinned;
  const showEmblem = open || peeking;

  // Periodic subtle Rust icon peek (honors prefers-reduced-motion & tab visibility)
  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) return;

    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    let cycleTimer: ReturnType<typeof setInterval> | null = null;

    const triggerPeek = () => {
      if (document.visibilityState !== "visible") return;
      setPeeking(true);
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        setPeeking(false);
      }, PEEK_DURATION_MS);
    };

    const initialTimer = setTimeout(() => {
      triggerPeek();
      cycleTimer = setInterval(triggerPeek, PEEK_CYCLE_MS);
    }, INITIAL_PEEK_DELAY_MS);

    return () => {
      clearTimeout(initialTimer);
      if (hideTimer) clearTimeout(hideTimer);
      if (cycleTimer) clearInterval(cycleTimer);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHovered(false);
        setPinned(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setHovered(false);
        setPinned(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <span
      ref={containerRef}
      className="relative inline-block"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          setHovered(true);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") {
          setHovered(false);
        }
      }}
    >
      {/* Bare Rust language cogwheel icon (no box), emerging smoothly from the top-right shoulder */}
      <span
        aria-hidden="true"
        data-rust-emblem={showEmblem ? "visible" : "hidden"}
        className={`pointer-events-none absolute -right-10 top-1.5 z-20 inline-flex origin-bottom-left items-center justify-center transition-[opacity,transform,filter] motion-reduce:transition-none sm:-right-5 sm:-top-5 ${
          showEmblem
            ? "translate-y-0 rotate-0 scale-100 opacity-100 blur-0 duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            : "translate-y-1.5 -rotate-[16deg] scale-90 opacity-0 blur-[2px] duration-[260ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
        }`}
      >
        <RustEmblemSvg className="h-7 w-7 drop-shadow-[0_4px_10px_rgba(206,66,43,0.16)] sm:h-9 sm:w-9" />
      </span>

      <button
        type="button"
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onFocus={() => setHovered(true)}
        onBlur={() => {
          setHovered(false);
          setPinned(false);
        }}
        onClick={() => setPinned((prev) => !prev)}
        className={`relative inline cursor-pointer border-b-2 border-dashed bg-transparent p-0 font-semibold tracking-inherit text-inherit transition-colors duration-[320ms] ease-out ${
          open || peeking
            ? "border-[#ce422b]/70 text-[#ce422b]"
            : "border-black/20 text-[var(--color-ink)] hover:border-[#ce422b]/60 hover:text-[#ce422b]"
        }`}
      >
        Rust
      </button>

      {/* Anchored below the headline with top-center origin for smooth emergence */}
      <span
        id={tooltipId}
        role="tooltip"
        aria-hidden={!open}
        className={`pointer-events-none absolute left-1/2 top-full z-50 mt-3 w-[270px] -translate-x-1/2 origin-top rounded-[14px] border border-black/[0.08] bg-white p-3.5 text-left font-normal tracking-normal text-[var(--color-ink)] shadow-[var(--shadow-floating)] transition-[opacity,transform] motion-reduce:transition-none sm:w-[296px] ${
          open
            ? "translate-y-0 scale-100 opacity-100 duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            : "-translate-y-1 scale-[0.97] opacity-0 duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
        }`}
      >
        <span className="flex items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--color-ink)]">
            <RustEmblemSvg className="h-4 w-4" />
            <span>Rust Edition 2024</span>
          </span>
          <span className="font-mono-tabular rounded-full bg-[#fdf1ef] px-2 py-0.5 text-[11px] font-medium text-[#ce422b]">
            0 unsafe
          </span>
        </span>

        <span className="font-mono-tabular mt-2.5 block space-y-1.5 text-[11px] leading-[1.45] text-[var(--color-body)]">
          <span className="flex items-center justify-between gap-2">
            <span className="text-[var(--color-ink)]">
              #![forbid(unsafe_code)]
            </span>
            <span className="text-[var(--color-mute)]">enforced</span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className="text-[var(--color-ink)]">tokio + reqwest</span>
            <span className="text-[var(--color-mute)]">8-lane HTTP</span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className="text-[var(--color-ink)]">Tauri v2 + rusqlite</span>
            <span className="text-[var(--color-mute)]">no Electron</span>
          </span>
        </span>
      </span>
    </span>
  );
}
