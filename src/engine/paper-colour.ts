// The colour a page is painted and the colour "auto" ink takes on it. Named
// paper colours come from the theme (a light and a dark shade each). Any
// other colour is the person's own: shown as chosen in a light theme, dimmed
// towards the dark paper in a dark one. Auto ink keeps its contrast: light on
// a dark page, dark on a pale one.
import type { NamedTint, Tint } from "../core/types";

export type PaperTheme = { paper: string; ink: string; tints: Record<NamedTint, string> };

function rgb(hex: string): [number, number, number] | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return undefined;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Relative luminance (WCAG), 0 black to 1 white; undefined for colours we cannot read. */
export function luminance(colour: string): number | undefined {
  const c = rgb(colour);
  if (!c) return undefined;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const hex = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

export function pageColours(theme: PaperTheme, tint: Tint | undefined): { paper: string; ink: string } {
  if (!tint) return { paper: theme.paper, ink: theme.ink };
  if (!tint.startsWith("#")) return { paper: theme.tints[tint as NamedTint] ?? theme.paper, ink: theme.ink };
  const own = rgb(tint), base = rgb(theme.paper);
  const darkTheme = (luminance(theme.paper) ?? 1) < 0.3;
  // In a dark theme the chosen colour tints the dark paper instead of lighting the room.
  const paper = darkTheme && own && base ? hex(own.map((v, i) => base[i] + (v - base[i]) * 0.22)) : tint;
  const pale = (luminance(paper) ?? 1) > 0.18;
  const inkPale = (luminance(theme.ink) ?? 0) > 0.18;
  const ink = pale === inkPale ? (pale ? "#1e1e1e" : "#f1f3f5") : theme.ink;
  return { paper, ink };
}
