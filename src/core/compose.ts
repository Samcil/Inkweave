// Compose handwriting (text and maths) into pen strokes. Pure: no DOM, no
// Node. The Hershey single-stroke fonts (public domain; packaged as the
// `hersheytext` npm module) are passed in, so core does not depend on how
// they are loaded.
//
// Layout is a small TeX-like box model: every box has a width, a height above
// the baseline, a depth below it and its strokes, relative to its baseline
// origin. Units are page units, with `size` = cap height.
//
// scripts/handwrite.mjs is the original of this module, kept as plain
// JavaScript for the tablet scripts that run without a TypeScript loader.
import { makeStroke } from "./notebook";
import type { Sample, Stroke, Style } from "./types";

export type Pt = { x: number; y: number };
export type Box = { w: number; h: number; d: number; strokes: Pt[][] };
export type HersheyFont = { chars: readonly { d: string; o: number | string }[] };
/** The fonts this module uses, by their hersheytext names. */
export type HersheyFonts = Record<"scripts" | "futural" | "mathlow" | "greek", HersheyFont>;

/** Seeded random numbers, so a run can be repeated exactly. */
export function rng(seed = 7): () => number {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** A stable seed from text, so writing the same thing twice looks the same. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Glyph indices in the "mathlow" Hershey set (character code - 33).
const MATH: Record<string, number> = {
  "±": 0, "∓": 1, "×": 2, "·": 3, "≤": 5, "≥": 6, "+": 10, "−": 12, "/": 14,
  "∏": 25, "∑": 26, "<": 27, "=": 28, ">": 29, "≠": 30, "≡": 31,
  "∝": 61, "∞": 62, "°": 63, "∈": 71, "→": 72, "∂": 76, "∇": 77, "∫": 80, "∃": 85, "÷": 87, "∴": 93, "~": 94,
};
// Greek letters in the "greek" set, typed as Latin letters.
const GREEK: Record<string, string> = {
  α: "a", β: "b", γ: "g", δ: "d", ε: "e", ζ: "z", η: "h", θ: "q", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n",
  ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", τ: "t", υ: "u", φ: "f", χ: "c", ψ: "y", ω: "w",
  Γ: "G", Δ: "D", Θ: "Q", Λ: "L", Ξ: "X", Π: "P", Σ: "S", Υ: "U", Φ: "F", Ψ: "Y", Ω: "W",
};
/** Characters with a glyph in the maths or Greek sets. */
export const SYMBOLS: ReadonlySet<string> = new Set([...Object.keys(MATH), ...Object.keys(GREEK)]);

const CAP = 21; // Hershey cap height; the baseline is y = 22

function parseGlyph(d: string): Pt[][] {
  const lines: Pt[][] = [];
  for (const part of d.split("M").slice(1)) {
    const nums = part.replace("L", " ").trim().split(/\s+/).map((p) => p.split(",").map(Number));
    lines.push(nums.map(([x, y]) => ({ x, y })));
  }
  return lines;
}

export const empty = (w = 0): Box => ({ w, h: 0, d: 0, strokes: [] });

/** Place boxes side by side on one baseline. */
export function row(items: readonly Box[], gap = 0): Box {
  const out: Box = { w: 0, h: 0, d: 0, strokes: [] };
  items.forEach((b, i) => {
    if (i) out.w += gap;
    out.strokes.push(...b.strokes.map((l) => l.map((p) => ({ x: p.x + out.w, y: p.y }))));
    out.w += b.w;
    out.h = Math.max(out.h, b.h);
    out.d = Math.max(out.d, b.d);
  });
  return out;
}

/** Move a box's ink; positive dy moves it down (below the baseline). */
export function shift(b: Box, dx: number, dy: number): Box {
  return { ...b, strokes: b.strokes.map((l) => l.map((p) => ({ x: p.x + dx, y: p.y + dy }))), h: b.h - dy, d: b.d + dy };
}

/** A superscript and/or subscript beside a base, at the same x. */
export function scripts(base: Box, sup?: Box, sub?: Box): Box {
  const parts = [base];
  let w = base.w;
  const x = base.w + 1;
  if (sup) {
    const s = shift(sup, x, -Math.max(base.h * 0.6, sup.d + base.h * 0.35));
    parts.push(s);
    w = Math.max(w, x + sup.w);
  }
  if (sub) {
    const s = shift(sub, x, Math.max(base.d, base.h * 0.35) + sub.h * 0.2);
    parts.push(s);
    w = Math.max(w, x + sub.w);
  }
  return stack(parts, w);
}

export const sup = (base: Box, exp: Box) => scripts(base, exp);
export const sub = (base: Box, s: Box) => scripts(base, undefined, s);

/** Overlay already-positioned boxes into one of width w. */
function stack(parts: readonly Box[], w: number): Box {
  return {
    w,
    h: Math.max(...parts.map((p) => p.h)),
    d: Math.max(...parts.map((p) => p.d)),
    strokes: parts.flatMap((p) => p.strokes),
  };
}

/** A box with `lower` centred underneath (as in lim with h→0 below it). */
export function under(b: Box, lower: Box, size: number): Box {
  const w = Math.max(b.w, lower.w);
  const top = shift(b, (w - b.w) / 2, 0);
  const lo = shift(lower, (w - lower.w) / 2, b.d + lower.h + size * 0.15);
  return stack([top, lo], w);
}

/** A fraction: the bar sits on the maths axis, about a third of the cap height up. */
export function frac(num: Box, den: Box, size: number): Box {
  const w = Math.max(num.w, den.w) + size * 0.3;
  const axis = -size * 0.4;
  const gap = size * 0.25;
  const n = shift(num, (w - num.w) / 2, axis - gap - num.d);
  const dn = shift(den, (w - den.w) / 2, axis + gap + den.h);
  return {
    w,
    h: -(axis - gap - num.d - num.h),
    d: axis + gap + den.h + den.d,
    strokes: [...n.strokes, [{ x: 0, y: axis }, { x: w, y: axis }], ...dn.strokes],
  };
}

/** √ drawn in one stroke, as people write it, with the bar over the body. An index sits in the crook. */
export function sqrt(body: Box, size: number, index?: Box): Box {
  const top = -(body.h + size * 0.2);
  const bottom = body.d + size * 0.1;
  const tick = size * 0.55;
  const lead = index ? Math.max(0, index.w - tick * 0.3) : 0;
  const radical = [
    { x: lead, y: -size * 0.3 },
    { x: lead + tick * 0.25, y: -size * 0.4 },
    { x: lead + tick * 0.55, y: bottom },
    { x: lead + tick, y: top },
    { x: lead + tick + body.w + size * 0.15, y: top },
  ];
  const b = shift(body, lead + tick + size * 0.08, 0);
  const parts: Box[] = [{ w: 0, h: -top, d: bottom, strokes: [radical] }, b];
  if (index) parts.push(shift(index, 0, -size * 0.45 - index.d));
  return stack(parts, lead + tick + body.w + size * 0.2);
}

/** Brackets drawn to fit their contents: ( ), [ ], | |, { }. Either side may be left out. */
export function fence(body: Box, size: number, left: string = "(", right: string = closing(left)): Box {
  const top = -body.h - size * 0.1,
    bottom = body.d + size * 0.1;
  const bw = size * 0.3;
  const side = (kind: string, open: boolean): Box | undefined => {
    if (!kind || kind === ".") return undefined;
    const s = open ? 1 : -1;
    const x0 = open ? bw : 0;
    const x1 = open ? 0 : bw;
    let line: Pt[];
    if (kind === "(" || kind === ")") {
      line = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8;
        return { x: x0 - s * bw * 0.8 * Math.sin(Math.PI * t), y: top + (bottom - top) * t };
      });
    } else if (kind === "[" || kind === "]") {
      line = [{ x: x0, y: top }, { x: x1, y: top }, { x: x1, y: bottom }, { x: x0, y: bottom }];
    } else if (kind === "{" || kind === "}") {
      const mid = (top + bottom) / 2;
      const m = (x0 + x1) / 2;
      line = [{ x: x0, y: top }, { x: m, y: top + (mid - top) * 0.15 }, { x: m, y: mid - (mid - top) * 0.2 }, { x: x1, y: mid },
        { x: m, y: mid + (bottom - mid) * 0.2 }, { x: m, y: bottom - (bottom - mid) * 0.15 }, { x: x0, y: bottom }];
    } else line = [{ x: bw / 2, y: top }, { x: bw / 2, y: bottom }];
    return { w: bw, h: -top, d: bottom, strokes: [line] };
  };
  const parts = [side(left, true), body, side(right, false)].filter((b): b is Box => !!b);
  return row(parts, size * 0.12);
}

function closing(open: string): string {
  return ({ "(": ")", "[": "]", "{": "}", "|": "|" } as Record<string, string>)[open] ?? open;
}

/** A matrix of boxes, centred in columns, in square brackets. */
export function matrix(cells: readonly (readonly Box[])[], size: number, brackets = "["): Box {
  const cols = Math.max(...cells.map((r) => r.length));
  const colW = Array.from({ length: cols }, (_, c) => Math.max(0, ...cells.map((r) => r[c]?.w ?? 0)));
  const rowH = size * 1.6;
  const strokes: Pt[][] = [];
  cells.forEach((r, i) => {
    let x = 0;
    r.forEach((b, c) => {
      strokes.push(...shift(b, x + (colW[c] - b.w) / 2, i * rowH).strokes);
      x += colW[c] + size * 0.9;
    });
  });
  const w = colW.reduce((a, b) => a + b, 0) + size * 0.9 * (cols - 1);
  const body = shift({ w, h: size, d: (cells.length - 1) * rowH + size * 0.2, strokes }, 0, -((cells.length - 1) * rowH) / 2);
  return brackets ? fence(body, size, brackets) : body;
}

/** Lines laid top to bottom: the box's baseline is the first line's, its origin at the left. */
export function lines(boxes: readonly Box[], size: number, lineGap = size * 0.7): Box {
  if (!boxes.length) return empty();
  let y = 0;
  const strokes: Pt[][] = [];
  let w = 0;
  boxes.forEach((b, i) => {
    if (i) y += boxes[i - 1].d + lineGap + b.h;
    strokes.push(...shift(b, 0, y).strokes);
    w = Math.max(w, b.w);
  });
  const last = boxes[boxes.length - 1];
  return { w, h: boxes[0].h, d: y + last.d, strokes };
}

export type Composer = ReturnType<typeof composer>;

/** Glyph-backed boxes for a set of Hershey fonts. */
export function composer(fonts: HersheyFonts) {
  function glyph(font: keyof HersheyFonts, index: number, size: number): Box {
    const g = fonts[font].chars[index];
    const k = size / CAP;
    const strokes = parseGlyph(g.d).map((l) => l.map((p) => ({ x: p.x * k, y: (p.y - 22) * k })));
    let h = 0,
      d = 0;
    for (const l of strokes) for (const p of l) (h = Math.max(h, -p.y)), (d = Math.max(d, p.y));
    // `o` is half the advance: glyphs are drawn in 0..2o.
    return { w: 2 * Number(g.o) * k, h, d, strokes };
  }

  /** True when `ch` can be written as it is. */
  function has(ch: string, font: keyof HersheyFonts = "scripts"): boolean {
    if (ch === " " || ch in MATH || ch in GREEK) return true;
    const i = ch.charCodeAt(0) - 33;
    return ch.length === 1 && i >= 0 && i < fonts[font].chars.length;
  }

  /**
   * Text in a handwriting font, or a maths symbol / Greek letter. Accents are
   * dropped (é → e) and anything else without a glyph is written as "?".
   */
  function text(str: string, size: number, font: keyof HersheyFonts = "scripts"): Box {
    const items: Box[] = [];
    for (const raw of str) {
      let ch = raw;
      if (!has(ch, font)) ch = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      if (ch === "−" && font === "scripts") ch = "-";
      if (ch === " ") items.push(empty(size * 0.45));
      else if (ch in MATH) items.push(glyph("mathlow", MATH[ch], size));
      else if (ch in GREEK) items.push(glyph("greek", GREEK[ch].charCodeAt(0) - 33, size));
      else items.push(glyph(font, (has(ch, font) ? ch : "?").charCodeAt(0) - 33, size));
    }
    return row(items);
  }

  /** Characters `text` cannot write exactly (it substitutes them). */
  function missing(str: string, font: keyof HersheyFonts = "scripts"): string[] {
    const out = new Set<string>();
    for (const ch of str)
      if (!has(ch, font) && !has(ch.normalize("NFD").replace(/[̀-ͯ]/g, ""), font)) out.add(ch);
    return [...out];
  }

  /** Maths in an upright hand: letters from the sans set, symbols from the maths set. */
  const math = (str: string, size: number) => text(str, size, "futural");

  /** A large operator (∑ ∏ ∫) with limits below and above, or beside for ∫. */
  function bigop(sym: "∑" | "∏" | "∫", size: number, lower?: Box, upper?: Box): Box {
    const op = glyph("mathlow", MATH[sym], size * (sym === "∫" ? 1.1 : 1.5));
    const opb = shift(op, 0, sym === "∫" ? size * 0.25 : size * 0.15);
    if (sym === "∫") {
      const lo = lower ? shift(lower, opb.w * 0.55, opb.d) : empty();
      const up = upper ? shift(upper, opb.w * 0.95, -opb.h + upper.h * 0.6) : empty();
      const w = Math.max(opb.w, opb.w * 0.55 + lo.w, opb.w * 0.95 + up.w) + size * 0.1;
      return { w, h: Math.max(opb.h, up.h), d: Math.max(opb.d, lo.d), strokes: [...opb.strokes, ...lo.strokes, ...up.strokes] };
    }
    const w = Math.max(opb.w, lower?.w ?? 0, upper?.w ?? 0);
    const parts = [shift(opb, (w - opb.w) / 2, 0)];
    if (lower) parts.push(shift(lower, (w - lower.w) / 2, opb.d + lower.h + size * 0.15));
    if (upper) parts.push(shift(upper, (w - upper.w) / 2, -opb.h - upper.d - size * 0.15));
    return stack(parts, w);
  }

  /** Words wrapped greedily to `width` (if given); "\n" starts a new line. */
  function paragraph(str: string, size: number, width?: number): Box {
    const out: Box[] = [];
    const space = size * 0.45;
    for (const para of str.split(/\r?\n/)) {
      let line: Box[] = [];
      let w = 0;
      for (const word of para.split(/ +/)) {
        const b = text(word, size);
        if (line.length && width !== undefined && w + space + b.w > width) {
          out.push(row(line, space));
          (line = []), (w = 0);
        }
        w += (line.length ? space : 0) + b.w;
        line.push(b);
      }
      out.push(row(line, space));
    }
    return lines(out, size, size * 0.75);
  }

  return { glyph, has, text, missing, math, bigop, paragraph };
}

/** Resample polylines to points at most `step` apart. */
export function resample(poly: readonly Pt[], step = 4): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[i + 1];
    out.push(a);
    if (!b) break;
    const n = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / step);
    for (let k = 1; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

export type WriteOptions = {
  /** Top-left of the box's first line, in page units. */
  x: number;
  y: number;
  style: Style;
  /** Lean letters right from each point's baseline, as handwriting does. */
  slant?: number;
  /** Hand tremor in page units. 0 gives clean geometric strokes. */
  wobble?: number;
  seed?: number;
  /** Wall-clock time of the first stroke. */
  t0?: number;
};

/** Writing speed in page units per ms (about 50 mm/s on an A4 page). */
const SPEED = 0.24;
const PEN_LIFT_MS = 120;

/**
 * Turn a box into strokes at (x, y): resampled, slanted, with a little
 * wobble, pressure that rises and falls, and sample times at writing speed.
 * Returns the strokes and the box's page-unit bounds.
 */
export function writeBox(box: Box, o: WriteOptions): { strokes: Stroke[]; bounds: { x: number; y: number; w: number; h: number } } {
  const r = rng(o.seed ?? 7);
  const slant = o.slant ?? 0;
  const wobble = o.wobble ?? 0.6;
  const strokes: Stroke[] = [];
  let t0 = o.t0 ?? Date.now();
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const line of box.strokes) {
    const pts = resample(line);
    if (!pts.length) continue;
    if (pts.length === 1) pts.push({ x: pts[0].x + 0.5, y: pts[0].y + 0.5 }); // a dot
    const jx = (r() - 0.5) * wobble,
      jy = (r() - 0.5) * wobble;
    const base = 0.32 + r() * 0.12;
    let t = 0;
    const samples: Sample[] = pts.map((p, i) => {
      if (i) t += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) / SPEED;
      const x = o.x + p.x - p.y * slant + jx + (r() - 0.5) * wobble * 0.4;
      const y = o.y + box.h + p.y + jy + (r() - 0.5) * wobble * 0.4;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      return { x, y, p: Math.min(0.9, base + 0.15 * Math.sin((Math.PI * (i + 1)) / (pts.length + 1))), t };
    });
    strokes.push(makeStroke(o.style, samples, Math.round(t0)));
    t0 += t + PEN_LIFT_MS;
  }
  const bounds = strokes.length
    ? { x: left, y: top, w: right - left, h: bottom - top }
    : { x: o.x, y: o.y, w: 0, h: 0 };
  return { strokes, bounds };
}
