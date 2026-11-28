"use client";

import { useEffect, useId, useRef, useState } from "react";

export function RustHighlight() {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipId = useId();
  const open = hovered || pinned;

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
        className={`relative inline cursor-pointer border-b-2 border-dashed bg-transparent p-0 font-semibold tracking-inherit text-inherit transition-colors duration-200 ${
          open
            ? "border-[#ce422b]/70 text-[#ce422b]"
            : "border-black/20 text-[var(--color-ink)] hover:border-[#ce422b]/60 hover:text-[#ce422b]"
        }`}
      >
        Rust
      </button>

      {/* Anchored below the headline so it never collides with the sticky header */}
      <span
        id={tooltipId}
        role="tooltip"
        aria-hidden={!open}
        className={`pointer-events-none absolute left-1/2 top-full z-50 mt-3 w-[270px] -translate-x-1/2 rounded-[14px] border border-black/[0.08] bg-white p-3.5 text-left font-normal tracking-normal text-[var(--color-ink)] shadow-[var(--shadow-floating)] transition-all duration-200 ease-[var(--ease-out-smooth)] motion-reduce:transition-none sm:w-[296px] ${
          open ? "translate-y-0 opacity-100" : "-translate-y-1.5 opacity-0"
        }`}
      >
        <span className="flex items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--color-ink)]">
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="#ce422b"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="4.2" />
              <path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3" />
            </svg>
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
