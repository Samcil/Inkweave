// Colour arithmetic for the custom colour picker: hue, saturation and value
// (the square-and-strip model Samsung Notes and most paint apps use) to and
// from the #rrggbb text stored in notebooks. No DOM.

/** Hue 0–360, saturation and value 0–1. */
export type Hsv = { h: number; s: number; v: number };

const HEX = /^#?([0-9a-f]{6})$/i;
const SHORT = /^#?([0-9a-f]{3})$/i;

/** "#rrggbb" in lower case from what a person types ("F80", "#ff8800"); undefined if it isn't a colour. */
export function normaliseHex(text: string): string | undefined {
  const t = text.trim();
  const long = HEX.exec(t);
  if (long) return `#${long[1].toLowerCase()}`;
  const short = SHORT.exec(t);
  if (short) return `#${[...short[1].toLowerCase()].map((c) => c + c).join("")}`;
  return undefined;
}

export function hexToHsv(hex: string): Hsv {
  const n = normaliseHex(hex) ?? "#000000";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(1, Math.max(0, s)),
    val = Math.min(1, Math.max(0, v));
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  const [r, g, b] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((k) => Math.round((k + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}
