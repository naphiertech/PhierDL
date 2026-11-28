"use client";

import { useEffect, useRef } from "react";

// Ordered density ramp from airy punctuation to dense glyphs for ASCII-dithered mesh
const GLYPH_RAMP = " .·:-=+*#%@";
// Deterministic resting wave phase for the initial static composition and reduced-motion frame
const INITIAL_PHASE_SECONDS = 1.4;
// 60fps pacing threshold (~16ms)
const FRAME_INTERVAL_MS = 16;

// DESIGN.md hero mesh gradient stops: develop (blue/cyan) -> preview (violet/pink) -> ship (coral/amber)
const MESH_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0, 124, 240], // #007cf0
  [0, 223, 216], // #00dfd8
  [121, 40, 202], // #7928ca
  [255, 0, 128], // #ff0080
  [255, 77, 77], // #ff4d4d
  [249, 203, 40], // #f9cb28
];

function sampleMeshRgb(t: number): readonly [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (MESH_PALETTE.length - 1);
  const idx = Math.floor(scaled);
  const nextIdx = Math.min(MESH_PALETTE.length - 1, idx + 1);
  const frac = scaled - idx;
  const a = MESH_PALETTE[idx];
  const b = MESH_PALETTE[nextIdx];
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

function resolveCanvasMonoFont(element: HTMLElement): string {
  const fallback = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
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

    const cellW = 13;
    const cellH = 18;
    const monoFontFamily = resolveCanvasMonoFont(canvas);

    const resize = () => {
      const parent = canvas.parentElement;
      const rect = parent
        ? parent.getBoundingClientRect()
        : { width: 1200, height: 680 };
      width = Math.max(320, Math.floor(rect.width || 1200));
      height = Math.max(420, Math.floor(rect.height || 680));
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

          const waveA = Math.sin(nx * 5.2 + timeSec * 0.55 + Math.cos(ny * 3.1));
          const waveB = Math.cos(
            ny * 4.4 - timeSec * 0.42 + Math.sin(nx * 3.8 + timeSec * 0.25),
          );
          const waveC = Math.sin((nx + ny) * 4.0 - timeSec * 0.35);

          let intensity = (waveA * 0.42 + waveB * 0.38 + waveC * 0.2 + 1) * 0.5;

          if (pointerActive) {
            const dx = nx - pointerX;
            const dy = ny - pointerY;
            const dist = Math.hypot(dx, dy);
            if (dist < 0.26) {
              const ripple =
                Math.cos(dist * 26 - timeSec * 3.4) * (1 - dist / 0.26) * 0.24;
              intensity += ripple;
            }
          }

          const centerDx = (nx - 0.5) * 1.45;
          const centerDy = (ny - 0.27) * 2.1;
          const centerDist = Math.hypot(centerDx, centerDy);
          const headlineClearance = Math.min(
            1,
            Math.max(0.14, (centerDist - 0.16) / 0.46),
          );

          const effective = Math.max(
            0,
            Math.min(1, intensity * edgeFadeY * headlineClearance),
          );

          if (effective < 0.16) continue;

          const glyphIdx = Math.min(
            GLYPH_RAMP.length - 1,
            Math.floor(effective * (GLYPH_RAMP.length - 1)),
          );
          const glyph = GLYPH_RAMP[glyphIdx];
          if (glyph === " ") continue;

          const paletteT = (nx * 0.65 + ny * 0.25 + waveA * 0.12 + 1) % 1;
          const [mr, mg, mb] = sampleMeshRgb(paletteT);
          const rCol = Math.round(mr * 0.58 + 23 * 0.42);
          const gCol = Math.round(mg * 0.58 + 23 * 0.42);
          const bCol = Math.round(mb * 0.58 + 23 * 0.42);
          const alpha = (0.12 + effective * 0.34).toFixed(3);

          ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha})`;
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
      <div
        className="absolute inset-x-0 top-0 h-[520px] opacity-40"
        style={{
          background:
            "radial-gradient(48% 58% at 18% 18%, rgba(0, 124, 240, 0.18) 0%, transparent 72%), radial-gradient(44% 55% at 84% 16%, rgba(121, 40, 202, 0.16) 0%, transparent 72%), radial-gradient(40% 50% at 62% 38%, rgba(255, 0, 128, 0.10) 0%, transparent 70%), radial-gradient(38% 45% at 32% 42%, rgba(0, 223, 216, 0.14) 0%, transparent 72%)",
        }}
      />
      <canvas ref={canvasRef} className="font-mono-tabular block h-full w-full" />
      <div
        className="absolute inset-x-0 bottom-0 h-40"
        style={{
          background:
            "linear-gradient(to bottom, rgba(250, 250, 250, 0) 0%, #fafafa 100%)",
        }}
      />
    </div>
  );
}
