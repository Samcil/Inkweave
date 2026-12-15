// Stroke appearance. Pure: the same polygons feed the canvas (Path2D) and
// the SVG previews, so on-screen ink and exported ink always match.
// A stroke outlines to a list of closed polygons: one for solid ink, one per
// dash or dot otherwise.
import { getStroke, type StrokeOptions } from "perfect-freehand";
import { isHighlighter, isMark, type Pen, type Sample, type Stroke, type Style } from "./types";

export const HIGHLIGHTER_OPACITY = 0.35;
const PENCIL_OPACITY = 0.9;

export type Polys = number[][][];
type Shape = Pick<Style, "pen" | "width" | "dash">;

/** Fill opacity of a style: explicit, or the pen's default. */
export function strokeOpacity(s: Pick<Style, "pen" | "opacity"> & Partial<Style>): number {
  if (s.opacity !== undefined) return s.opacity;
  return isMark(s.pen) ? HIGHLIGHTER_OPACITY : s.pen === "pencil" ? PENCIL_OPACITY : 1;
}

/** Painted beneath ink (highlighters, fills), so writing stays crisp on top. */
export function beneath(s: Pick<Style, "pen"> & Partial<Style>): boolean {
  return isMark(s.pen);
}

// The chisel highlighter's nib: a broad edge tilted CHISEL_ANGLE from the
// line of writing, so horizontal swipes paint the full width and vertical
// ones about two thirds of it, with slanted ends.
const CHISEL_ANGLE = Math.PI / 3;
const chiselHair = (width: number) => width * 0.08;
const chiselHalf = (width: number) => (width - 2 * chiselHair(width)) / Math.sin(CHISEL_ANGLE) / 2;

/** How far paint reaches past the end points of a horizontal stroke. */
export function capReach(s: Pick<Style, "pen" | "width">): number {
  return s.pen === "chisel" ? chiselHalf(s.width) * Math.cos(CHISEL_ANGLE) : s.width / 2;
}

function options(pen: Exclude<Pen, "calligraphy" | "chisel" | "fill">, width: number, last: boolean): StrokeOptions {
  const base = { smoothing: 0.5, streamline: 0.35, simulatePressure: false, last };
  switch (pen) {
    case "fountain":
      return { ...base, size: width * 1.5, thinning: 0.6 };
    case "ballpoint":
      return { ...base, size: width, thinning: 0.12 };
    case "pencil":
      return { ...base, size: width * 1.1, thinning: 0.35, smoothing: 0.4 };
    case "marker":
      return { ...base, size: width * 1.4, thinning: 0, start: { cap: true }, end: { cap: true } };
    case "highlighter":
      return { ...base, size: width, thinning: 0, smoothing: 0.6, streamline: 0.5 };
  }
}

type Nib = {
  /** Half the nib's length at sample pressure p. */
  half: (p: number) => number;
  /** Thickness across the direction of travel: real nibs never vanish. */
  hair: number;
  /** Unit vector along the nib. */
  nx: number;
  ny: number;
  /**
   * Add the hairline on the side the nib already leans, so it widens the
   * band (a felt block). Without it the hairline is fixed to the direction of
   * travel, as calligraphy was tuned.
   */
  block?: boolean;
};

/**
 * A broad nib swept along the path: offsetting every sample by the nib
 * vector (plus a hairline across the travel) gives the broad-pen shape.
 */
function broadNib(nib: Nib, points: readonly Sample[]): number[][] {
  if (points.length === 1) points = [points[0], { ...points[0], x: points[0].x + 0.1 }];
  // Smooth the middle; keep both ends where the pen touched down and lifted.
  const smooth = points.map((q, i) => {
    if (i === 0 || i === points.length - 1) return q;
    const a = points[i - 1], b = points[i + 1];
    return { x: (a.x + 2 * q.x + b.x) / 4, y: (a.y + 2 * q.y + b.y) / 4, p: q.p };
  });
  const left: number[][] = [], right: number[][] = [];
  smooth.forEach((q, i) => {
    const a = smooth[Math.max(0, i - 1)], b = smooth[Math.min(smooth.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const h = nib.half(q.p);
    const px = -dy / len, py = dx / len;
    const side = nib.block && nib.nx * px + nib.ny * py < 0 ? -1 : 1;
    const ox = nib.nx * h + px * nib.hair * side, oy = nib.ny * h + py * nib.hair * side;
    left.push([q.x + ox, q.y + oy]);
    right.push([q.x - ox, q.y - oy]);
  });
  return [...left, ...right.reverse()];
}

/** A calligraphy nib held at 45 degrees: thick across the nib, hairline along it. */
const calligraphyNib = (width: number): Nib => ({
  half: (p) => (width * (0.55 + 0.45 * p)) / 2,
  hair: Math.max(0.35, width * 0.07),
  nx: Math.SQRT1_2,
  ny: -Math.SQRT1_2,
});

/** The chisel highlighter: even pressure, steeper nib, a wider hairline. */
const chiselNib = (width: number): Nib => ({
  half: () => chiselHalf(width),
  hair: chiselHair(width),
  nx: Math.cos(CHISEL_ANGLE),
  ny: -Math.sin(CHISEL_ANGLE),
  block: true,
});

function one(shape: Shape, points: readonly Sample[], last: boolean): number[][] {
  if (shape.pen === "calligraphy") return broadNib(calligraphyNib(shape.width), points);
  if (shape.pen === "chisel") return broadNib(chiselNib(shape.width), points);
  if (shape.pen === "fill") return points.map((q) => [q.x, q.y]);
  return getStroke(points.map((q) => [q.x, q.y, q.p]), options(shape.pen, shape.width, last));
}

/** Split samples into runs of `on` length separated by `off`, by arc length. */
function runs(points: readonly Sample[], on: number, off: number): Sample[][] {
  const out: Sample[][] = [];
  let current: Sample[] = [points[0]];
  let drawing = true, left = on;
  for (let i = 1; i < points.length; i++) {
    let a = points[i - 1];
    const b = points[i];
    let seg = Math.hypot(b.x - a.x, b.y - a.y);
    while (seg > left) {
      const t = left / seg;
      const cut = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: a.p + (b.p - a.p) * t, t: a.t + (b.t - a.t) * t };
      if (drawing) {
        current.push(cut);
        out.push(current);
      } else current = [cut];
      drawing = !drawing;
      seg -= left;
      left = drawing ? on : off;
      a = cut;
    }
    left -= seg;
    if (drawing) current.push(b);
  }
  if (drawing && current.length > 1) out.push(current);
  return out;
}

function circle(x: number, y: number, r: number): number[][] {
  return Array.from({ length: 12 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 6), y + r * Math.sin((i * Math.PI) / 6)]);
}

/** Outline polygons of a stroke in page units. `last` marks a finished stroke. */
export function outline(shape: Shape, points: readonly Sample[], last = true): Polys {
  if (!points.length) return [];
  // A fill's points are its region's outline already (holes bridged in).
  if (shape.pen === "fill") return points.length > 2 ? [points.map((q) => [q.x, q.y])] : [];
  const w = Math.max(0.5, shape.width);
  if (shape.dash === "dotted") {
    const gap = Math.max(3, w * 2.4);
    return runs(points, 0.001, gap).map((r) => circle(r[0].x, r[0].y, Math.max(0.6, w * 0.6)));
  }
  if (shape.dash === "dashed") {
    return runs(points, Math.max(4, w * 4), Math.max(3, w * 3)).map((r) => one(shape, r, true)).filter((p) => p.length > 2);
  }
  return [one(shape, points, last)];
}

const cache = new WeakMap<Stroke, Polys>();
export function strokeOutline(s: Stroke): Polys {
  let polys = cache.get(s);
  if (!polys) {
    polys = outline(s.style, s.points);
    cache.set(s, polys);
  }
  return polys;
}

const r = (n: number) => Math.round(n * 100) / 100;
/** Smooth closed SVG path through outline polygons (quadratic midpoints), one subpath each. */
export function svgPath(polys: Polys): string {
  let d = "";
  for (const poly of polys) {
    if (poly.length < 2) continue;
    d += `M${r(poly[0][0])} ${r(poly[0][1])}Q`;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      d += `${r(x0)} ${r(y0)} ${r((x0 + x1) / 2)} ${r((y0 + y1) / 2)} `;
    }
    d = d.trimEnd() + "Z";
  }
  return d;
}

/** Trace the same smooth path onto a canvas context or Path2D. */
export function tracePath(
  ctx: { moveTo(x: number, y: number): void; quadraticCurveTo(a: number, b: number, c: number, d: number): void; closePath(): void },
  polys: Polys,
) {
  for (const poly of polys) {
    if (poly.length < 2) continue;
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    }
    ctx.closePath();
  }
}
