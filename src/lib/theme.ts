import type { ThemeMode } from "../types/download";

export type ResolvedTheme = "light" | "dark";

export interface AccentPreset {
  id: string;
  label: string;
  value: string;
  lightHex: string;
  darkHex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: "monochrome",
    label: "Monochrome Ink",
    value: "monochrome",
    lightHex: "#171717",
    darkHex: "#ededed",
  },
  {
    id: "vercel-blue",
    label: "Vercel Blue",
    value: "#0070f3",
    lightHex: "#0070f3",
    darkHex: "#3b9eff",
  },
  {
    id: "slate",
    label: "Slate",
    value: "#475569",
    lightHex: "#475569",
    darkHex: "#94a3b8",
  },
  {
    id: "emerald",
    label: "Emerald",
    value: "#047857",
    lightHex: "#047857",
    darkHex: "#34d399",
  },
  {
    id: "amber",
    label: "Amber",
    value: "#b45309",
    lightHex: "#b45309",
    darkHex: "#fbbf24",
  },
  {
    id: "crimson",
    label: "Crimson",
    value: "#dc2626",
    lightHex: "#dc2626",
    darkHex: "#f87171",
  },
];

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MIN_CONTRAST_RATIO = 4.5;

export function resolveThemeMode(mode: ThemeMode): ResolvedTheme {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function srgbChannelToLinear(channel255: number): number {
  const s = channel255 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface AccentValidation {
  valid: boolean;
  ratio: number;
  error: string | null;
}

/**
 * Validates that a custom accent hex is well-formed and achieves at least 4.5:1
 * WCAG contrast against the active theme surface.
 */
export function validateAccentContrast(
  accent: string,
  resolvedTheme: ResolvedTheme,
): AccentValidation {
  const trimmed = accent.trim();
  if (trimmed.toLowerCase() === "monochrome") {
    const surface = resolvedTheme === "dark" ? "#141414" : "#ffffff";
    const ink = resolvedTheme === "dark" ? "#ededed" : "#171717";
    return { valid: true, ratio: contrastRatio(ink, surface), error: null };
  }
  if (!HEX_PATTERN.test(trimmed)) {
    return {
      valid: false,
      ratio: 1,
      error: "Enter a 6-digit hex color such as #0070f3",
    };
  }
  const surface = resolvedTheme === "dark" ? "#141414" : "#ffffff";
  const ratio = contrastRatio(trimmed, surface);
  if (ratio < MIN_CONTRAST_RATIO) {
    return {
      valid: false,
      ratio,
      error: `Contrast ratio ${ratio.toFixed(2)}:1 is below the 4.5:1 minimum for ${resolvedTheme} mode`,
    };
  }
  return { valid: true, ratio, error: null };
}

export function resolveAccentHex(
  accent: string,
  resolvedTheme: ResolvedTheme,
): string {
  const trimmed = accent.trim().toLowerCase();
  if (trimmed === "monochrome") {
    return resolvedTheme === "dark" ? "#ededed" : "#171717";
  }
  const preset = ACCENT_PRESETS.find((p) => p.value.toLowerCase() === trimmed);
  if (preset) {
    return resolvedTheme === "dark" ? preset.darkHex : preset.lightHex;
  }
  if (HEX_PATTERN.test(trimmed)) {
    const check = validateAccentContrast(trimmed, resolvedTheme);
    if (check.valid) {
      return trimmed;
    }
  }
  return resolvedTheme === "dark" ? "#ededed" : "#171717";
}

export function applyThemeAndAccent(
  mode: ThemeMode,
  accentColor: string,
): ResolvedTheme {
  const resolved = resolveThemeMode(mode);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
    const hex = resolveAccentHex(accentColor, resolved);
    if (accentColor.trim().toLowerCase() === "monochrome") {
      document.documentElement.style.removeProperty("--color-accent");
    } else {
      document.documentElement.style.setProperty("--color-accent", hex);
    }
  }
  try {
    localStorage.setItem("phierdl_theme_mode", mode);
    if (accentColor.trim().toLowerCase() === "monochrome") {
      localStorage.removeItem("phierdl_accent_color");
    } else {
      localStorage.setItem("phierdl_accent_color", accentColor.trim().toLowerCase());
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return resolved;
}
