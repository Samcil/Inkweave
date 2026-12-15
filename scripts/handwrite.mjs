// Compose handwriting (text and maths) into pen strokes, for driving real
// note apps on a tablet (pen-inject.mjs) and comparing them with Inkweave.
//
// Glyphs come from the Hershey single-stroke fonts (public domain; packaged
// as hersheytext 2.0.0, MIT). Layout is a small TeX-like box model: every
// box has a width, a height above the baseline, a depth below it and its
// strokes, relative to its baseline origin. Units are px at size 1 = cap height.
import { createRequire } from "node:module";

const fonts = createRequire(import.meta.url)("hersheytext/hersheytext.json");

/** Seeded random numbers, so a run can be repeated exactly. */
export function rng(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// Glyph indices in the "mathlow" Hershey set (character code - 33).
const M = {
  "±": 0, "∓": 1, "×": 2, "·": 3, "≤": 5, "≥": 6, "+": 10, "−": 12, "/": 14,
  "∏": 25, "∑": 26, "<": 27, "=": 28, ">": 29, "≠": 30, "≡": 31,
  "∝": 61, "∞": 62, "°": 63, "∈": 71, "→": 72, "∂": 76, "∇": 77, "∫": 80, "÷": 87, "∴": 93, "~": 94, "∃": 85,
};
// Greek letters in the "greek" set, typed as Latin letters.
const G = { α: "a", β: "b", γ: "g", δ: "d", ε: "e", θ: "q", λ: "l", μ: "m", π: "p", σ: "s", φ: "f", ω: "w", Δ: "D", Σ: "S", Ω: "W" };

/** Parse a Hershey path ("M x,y L x,y x,y …") into polylines. */
function parse(d) {
  const lines = [];
  for (const part of d.split("M").slice(1)) {
    const nums = part.replace("L", " ").trim().split(/\s+/).map((p) => p.split(",").map(Number));
    lines.push(nums.map(([x, y]) => ({ x, y })));
  }
  return lines;
}

const CAP = 21; // Hershey cap height; the baseline is y = 22

function glyphBox(font, index, size) {
  const g = fonts[font].chars[index];
  const k = size / CAP;
  const strokes = parse(g.d).map((l) => l.map((p) => ({ x: p.x * k, y: (p.y - 22) * k })));
  let h = 0, d = 0;
  for (const l of strokes) for (const p of l) (h = Math.max(h, -p.y)), (d = Math.max(d, p.y));
  // `o` is half the advance: glyphs are drawn in 0..2o (as in src/core/compose.ts).
  return { w: 2 * Number(g.o) * k, h, d, strokes };
}

const empty = (w = 0) => ({ w, h: 0, d: 0, strokes: [] });

/** Place boxes side by side on one baseline. */
export function row(items, gap = 0) {
  const out = { w: 0, h: 0, d: 0, strokes: [] };
  items.forEach((b, i) => {
    if (i) out.w += gap;
    out.strokes.push(...b.strokes.map((l) => l.map((p) => ({ x: p.x + out.w, y: p.y }))));
    out.w += b.w;
    out.h = Math.max(out.h, b.h);
    out.d = Math.max(out.d, b.d);
  });
  return out;
}

function shift(b, dx, dy) {
  return { ...b, strokes: b.strokes.map((l) => l.map((p) => ({ x: p.x + dx, y: p.y + dy }))), h: b.h - dy, d: b.d + dy };
}

/** Text in a handwriting font, or a maths symbol / Greek letter. */
export function text(str, size, font = "scripts") {
  const items = [];
  for (const ch of str) {
    if (ch === " ") items.push(empty(size * 0.45));
    else if (ch in M) items.push(glyphBox("mathlow", M[ch], size));
    else if (ch in G) items.push(glyphBox("greek", G[ch].charCodeAt(0) - 33, size));
    else {
      const code = ch.charCodeAt(0);
      if (code < 33 || code > 126) throw new Error(`No glyph for ${ch}`);
      items.push(glyphBox(font, code - 33, size));
    }
  }
  return row(items);
}

/** Maths in an upright hand: letters from the sans set, symbols from the maths set. */
export const math = (str, size) => text(str, size, "futural");

export function sup(base, exp) {
  return row([base, shift(exp, 0, -base.h * 0.6)], 1);
}

export function sub(base, s) {
  return row([base, shift(s, 0, base.h * 0.35)], 1);
}

/** A fraction: the bar sits on the maths axis, about a third of the cap height up. */
export function frac(num, den, size) {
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

/** √ drawn in one stroke, as people write it, with the bar over the body. */
export function sqrt(body, size) {
  const top = -(body.h + size * 0.2);
  const bottom = body.d + size * 0.1;
  const tick = size * 0.55;
  const radical = [
    { x: 0, y: -size * 0.3 },
    { x: tick * 0.25, y: -size * 0.4 },
    { x: tick * 0.55, y: bottom },
    { x: tick, y: top },
    { x: tick + body.w + size * 0.15, y: top },
  ];
  const b = shift(body, tick + size * 0.08, 0);
  return { w: tick + body.w + size * 0.2, h: -top, d: bottom, strokes: [radical, ...b.strokes] };
}

/** A large operator (∑ ∏ ∫) with limits below and above, or beside for ∫. */
export function bigop(sym, size, lower, upper) {
  const op = glyphBox("mathlow", M[sym], size * (sym === "∫" ? 1.1 : 1.5));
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
  return { w, h: Math.max(...parts.map((p) => p.h)), d: Math.max(...parts.map((p) => p.d)), strokes: parts.flatMap((p) => p.strokes) };
}

/** Brackets drawn to fit their contents: ( ), [ ], | |. */
export function fence(body, size, kind = "(") {
  const top = -body.h - size * 0.1, bottom = body.d + size * 0.1, mid = (top + bottom) / 2;
  const bw = size * 0.3;
  const curve = (x0, bulge) => Array.from({ length: 9 }, (_, i) => {
    const t = i / 8, y = top + (bottom - top) * t;
    return { x: x0 + bulge * Math.sin(Math.PI * t), y };
  });
  let left, right;
  if (kind === "(") (left = curve(bw, -bw * 0.8)), (right = curve(0, bw * 0.8));
  else if (kind === "[") (left = [{ x: bw, y: top }, { x: 0, y: top }, { x: 0, y: bottom }, { x: bw, y: bottom }]), (right = [{ x: 0, y: top }, { x: bw, y: top }, { x: bw, y: bottom }, { x: 0, y: bottom }]);
  else (left = [{ x: bw / 2, y: top }, { x: bw / 2, y: bottom }]), (right = [{ x: bw / 2, y: top }, { x: bw / 2, y: bottom }]);
  void mid;
  const L = { w: bw, h: -top, d: bottom, strokes: [left] };
  const R = { w: bw, h: -top, d: bottom, strokes: [right] };
  return row([L, body, R], size * 0.12);
}

/** A matrix of boxes, centred in columns, in square brackets. */
export function matrix(cells, size) {
  const cols = cells[0].length;
  const colW = Array.from({ length: cols }, (_, c) => Math.max(...cells.map((r) => r[c].w)));
  const rowH = size * 1.6;
  const strokes = [];
  cells.forEach((r, i) => {
    let x = 0;
    r.forEach((b, c) => {
      strokes.push(...shift(b, x + (colW[c] - b.w) / 2, i * rowH).strokes);
      x += colW[c] + size * 0.9;
    });
  });
  const w = colW.reduce((a, b) => a + b, 0) + size * 0.9 * (cols - 1);
  const body = shift({ w, h: size, d: (cells.length - 1) * rowH + size * 0.2, strokes }, 0, -((cells.length - 1) * rowH) / 2 + size * 0.0);
  return fence(body, size, "[");
}

/**
 * Make strokes look written: resample to `step` px, add a little slant and
 * wobble, and give each point a pressure that rises and falls.
 */
export function humanise(strokes, { step = 4, slant = 0, wobble = 0.6, seed = 7 } = {}) {
  const r = rng(seed);
  return strokes.map((l) => {
    const pts = [];
    for (let i = 0; i < l.length; i++) {
      const a = l[i], b = l[i + 1];
      pts.push(a);
      if (!b) break;
      const n = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / step);
      for (let k = 1; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
    if (pts.length === 1) pts.push({ x: pts[0].x + 0.5, y: pts[0].y + 0.5 }); // a dot
    const jx = (r() - 0.5) * wobble, jy = (r() - 0.5) * wobble;
    const base = 0.32 + r() * 0.12;
    return pts.map((p, i) => ({
      x: p.x - p.y * slant + jx + (r() - 0.5) * wobble * 0.4,
      y: p.y + jy + (r() - 0.5) * wobble * 0.4,
      p: Math.min(0.9, base + 0.15 * Math.sin((Math.PI * (i + 1)) / (pts.length + 1))),
    }));
  });
}

/**
 * Lay out lines top to bottom; returns strokes in page px with each line's top.
 * `slant` leans letters right from each line's own baseline, as handwriting does.
 */
export function page(lines, { width, lineGap = 18, slant = 0.1 } = {}) {
  let y = 0;
  const out = [];
  const tops = [];
  for (const ln of lines) {
    const b = ln.box;
    y += (ln.space ?? 0) + b.h;
    const x = ln.indent ?? 0;
    if (width && x + b.w > width) throw new Error(`Line too wide (${Math.round(x + b.w)} > ${width})`);
    tops.push(y - b.h);
    out.push(...b.strokes.map((l) => l.map((p) => ({ x: p.x - p.y * slant + x, y: p.y + y }))));
    y += b.d + lineGap;
  }
  return { strokes: out, height: y, tops };
}
