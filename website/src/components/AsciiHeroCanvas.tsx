"use client";

import { useEffect, useRef } from "react";

// Structured monochrome ASCII glyph ramp inspired by editorial matrix bands
const GLYPH_RAMP = " .·:-=+*#%@";
// Deterministic resting wave phase for the initial static composition and reduced-motion frame
const INITIAL_PHASE_SECONDS = 1.4;
// 60fps pacing threshold (~16ms)
const FRAME_INTERVAL_MS = 16;

function resolveCanvasMonoFont(element: HTMLElement): string {
  const fallback =
    '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  if (
    typeof window === "undefined" ||
    typeof window.getComputedStyle !== "function"
  ) {
    return fallback;
  }
  const computed = window.getComputedStyle(element).fontFamily;
  if (!computed || computed.includes("var(")) {
    return fallback;
  }
  return computed;
}

export function AsciiHeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let rafId: number | null = null;
    let pointerX = 0.5;
    let pointerY = 0.35;
    let targetPointerX = 0.5;
    let targetPointerY = 0.35;
    let pointerActive = false;

    const cellW = 12;
    const cellH = 16;
    const monoFontFamily = resolveCanvasMonoFont(canvas);

    const resize = () => {
      const parent = canvas.parentElement;
      const rect = parent
        ? parent.getBoundingClientRect()
        : { width: 1200, height: 760 };
      width = Math.max(320, Math.floor(rect.width || 1200));
      height = Math.max(460, Math.floor(rect.height || 760));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (timeSec: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.font = `500 11px ${monoFontFamily}`;
      ctx.textBaseline = "top";

      const cols = Math.ceil(width / cellW);
      const rows = Math.ceil(height / cellH);

      pointerX += (targetPointerX - pointerX) * 0.08;
      pointerY += (targetPointerY - pointerY) * 0.08;

      for (let r = 0; r < rows; r++) {
        const ny = r / Math.max(1, rows - 1);
        const edgeFadeY = Math.sin(ny * Math.PI);

        for (let c = 0; c < cols; c++) {
          const nx = c / Math.max(1, cols - 1);

          // Structured architectural wave bands across the hero stage
          const ridgeA = Math.sin(nx * 6.4 - timeSec * 0.48 + Math.cos(ny * 4.2));
          const ridgeB = Math.cos(
            ny * 5.2 + timeSec * 0.34 - Math.sin(nx * 3.6 + timeSec * 0.2),
          );
          const stream = Math.sin((nx * 1.4 - ny * 0.9) * 5.0 - timeSec * 0.42);

          let intensity =
            (ridgeA * 0.44 + ridgeB * 0.34 + stream * 0.22 + 1) * 0.5;
          let accentBoost = 0;

          if (pointerActive) {
            const dx = nx - pointerX;
            const dy = ny - pointerY;
            const dist = Math.hypot(dx, dy);
            if (dist < 0.22) {
              const falloff = 1 - dist / 0.22;
              const ripple = Math.cos(dist * 28 - timeSec * 3.6) * falloff;
              intensity += ripple * 0.28;
              accentBoost = Math.max(0, falloff);
            }
          }

          // Pure clean pocket behind the centered hero headline & primary CTA
          const centerDx = (nx - 0.5) * 1.38;
          const centerDy = (ny - 0.22) * 2.25;
          const centerDist = Math.hypot(centerDx, centerDy);
          const headlineClearance = Math.min(
            1,
            Math.max(0, (centerDist - 0.24) / 0.34),
          );

          const effective = Math.max(
            0,
            Math.min(1, intensity * edgeFadeY * headlineClearance),
          );

          if (effective < 0.2) continue;

          const glyphIdx = Math.min(
            GLYPH_RAMP.length - 1,
            Math.floor(effective * (GLYPH_RAMP.length - 1)),
          );
          const glyph = GLYPH_RAMP[glyphIdx];
          if (glyph === " ") continue;

          // Pure monochrome ink (#171717) with subtle Geist blue (#0070f3) pulse on pointer hover
          if (accentBoost > 0.15) {
            const rCol = Math.round(23 * (1 - accentBoost) + 0 * accentBoost);
            const gCol = Math.round(23 * (1 - accentBoost) + 112 * accentBoost);
            const bCol = Math.round(23 * (1 - accentBoost) + 243 * accentBoost);
            const alpha = (0.14 + effective * 0.32 + accentBoost * 0.14).toFixed(
              3,
            );
            ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha})`;
          } else {
            const alpha = (0.06 + effective * 0.22).toFixed(3);
            ctx.fillStyle = `rgba(23, 23, 23, ${alpha})`;
          }

          ctx.fillText(glyph, c * cellW, r * cellH);
        }
      }
    };

    resize();
    drawFrame(INITIAL_PHASE_SECONDS);

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      targetPointerX = (event.clientX - rect.left) / rect.width;
      targetPointerY = (event.clientY - rect.top) / rect.height;
      pointerActive = true;
    };

    const onPointerLeave = () => {
      pointerActive = false;
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        resize();
        if (reducedMotion) {
          drawFrame(INITIAL_PHASE_SECONDS);
        }
      });
      if (canvas.parentElement) {
        resizeObserver.observe(canvas.parentElement);
      }
    }

    if (!reducedMotion) {
      const startTime = performance.now();
      let lastTick = 0;

      const loop = (now: number) => {
        if (
          document.visibilityState === "visible" &&
          now - lastTick >= FRAME_INTERVAL_MS
        ) {
          lastTick = now;
          drawFrame((now - startTime) / 1000 + INITIAL_PHASE_SECONDS);
        }
        rafId = requestAnimationFrame(loop);
      };

      rafId = requestAnimationFrame(loop);
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerleave", onPointerLeave);
    }

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      resizeObserver?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="font-mono-tabular block h-full w-full" />
      <div
        className="absolute inset-x-0 bottom-0 h-32"
        style={{
          background:
            "linear-gradient(to bottom, rgba(255, 255, 255, 0) 0%, #ffffff 100%)",
        }}
      />
    </div>
  );
}
