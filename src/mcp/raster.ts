// A small software rasteriser for notebook pages. Pure (no DOM, no Node):
// it fills the same perfect-freehand outlines the canvas and SVG previews
// use, so a rendered page looks like the app. Polygons are filled with the
// nonzero rule; each pixel row takes SUB sub-scanlines and exact horizontal
// span coverage, which anti-aliases enough to read handwriting.
import { beneath, strokeOpacity, strokeOutline, type Polys } from "../core/outline";
import { isMath, type Page } from "../core/types";
import { paperArt, type Seg } from "../core/paper";

export type Image = { width: number; height: number; /** RGB, row-major. */ data: Uint8ClampedArray };
export type Area = { x: number; y: number; w: number; h: number };
type Rgb = [number, number, number];

const SUB = 5;
const PAPER: Rgb = [0xff, 0xff, 0xfd];
const INK: Rgb = [0x1e, 0x1e, 0x1e];
const TINTS: Record<string, Rgb> = {
  cream: [0xfb, 0xf5, 0xe6],
  mint: [0xec, 0xf7, 0xef],
  sky: [0xeb, 0xf3, 0xfb],
  rose: [0xfb, 0xee, 0xf1],
  slate: [0xec, 0xee, 0xf1],
};
const PATTERN_ALPHA = 0.16;
const STEP = 40; // paper pattern spacing, as the renderer draws it

function hex(c: string): Rgb {
  return c === "auto" ? INK : [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

/** Fill polygons (pixel coordinates, nonzero winding) with a colour at `alpha`. */
export function fill(img: Image, polys: readonly (readonly (readonly number[])[])[], rgb: Rgb, alpha: number) {
  type Edge = { x0: number; y0: number; x1: number; y1: number; dir: number };
  const edges: Edge[] = [];
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      minX = Math.min(minX, ax);
      maxX = Math.max(maxX, ax);
      minY = Math.min(minY, ay);
      maxY = Math.max(maxY, ay);
      if (ay === by || !Number.isFinite(ax + ay + bx + by)) continue;
      edges.push(ay < by ? { x0: ax, y0: ay, x1: bx, y1: by, dir: 1 } : { x0: bx, y0: by, x1: ax, y1: ay, dir: -1 });
    }
  }
  const x0 = Math.max(0, Math.floor(minX)),
    x1 = Math.min(img.width, Math.ceil(maxX) + 1);
  const y0 = Math.max(0, Math.floor(minY)),
    y1 = Math.min(img.height, Math.ceil(maxY) + 1);
  if (!edges.length || x0 >= x1 || y0 >= y1) return;
  const w = x1 - x0;
  const cov = new Float32Array(w);
  const xs: { x: number; dir: number }[] = [];
  const weight = 1 / SUB;
  const add = (a: number, b: number) => {
    a = Math.max(a, x0);
    b = Math.min(b, x1);
    if (b <= a) return;
    const ia = Math.floor(a),
      ib = Math.floor(b);
    if (ia === ib) {
      cov[ia - x0] += (b - a) * weight;
      return;
    }
    cov[ia - x0] += (ia + 1 - a) * weight;
    for (let i = ia + 1; i < ib; i++) cov[i - x0] += weight;
    if (ib < x1) cov[ib - x0] += (b - ib) * weight;
  };
  for (let py = y0; py < y1; py++) {
    cov.fill(0);
    let any = false;
    for (let k = 0; k < SUB; k++) {
      const sy = py + (k + 0.5) / SUB;
      xs.length = 0;
      for (const e of edges)
        if (sy >= e.y0 && sy < e.y1) xs.push({ x: e.x0 + ((sy - e.y0) * (e.x1 - e.x0)) / (e.y1 - e.y0), dir: e.dir });
      if (xs.length < 2) continue;
      xs.sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let i = 0; i < xs.length - 1; i++) {
        winding += xs[i].dir;
        if (winding !== 0) {
          add(xs[i].x, xs[i + 1].x);
          any = true;
        }
      }
    }
    if (!any) continue;
    const rowStart = (py * img.width + x0) * 3;
    for (let i = 0; i < w; i++) {
      const c = cov[i];
      if (c <= 0) continue;
      const a = Math.min(1, c) * alpha;
      const o = rowStart + i * 3;
      img.data[o] += (rgb[0] - img.data[o]) * a;
      img.data[o + 1] += (rgb[1] - img.data[o + 1]) * a;
      img.data[o + 2] += (rgb[2] - img.data[o + 2]) * a;
    }
  }
}

const rect = (x: number, y: number, w: number, h: number) => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
/** A line as a thin four-sided polygon. */
const bar = ([x0, y0, x1, y1]: Seg, width: number) => {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (-(y1 - y0) / len) * (width / 2),
    ny = ((x1 - x0) / len) * (width / 2);
  return [[[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]]];
};
const disc = (x: number, y: number, r: number) => [Array.from({ length: 12 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 6), y + r * Math.sin((i * Math.PI) / 6)])];

/**
 * Render a page (or an `area` of it, in page units) at `scale` pixels per
 * page unit. Pictures are drawn as labelled placeholder boxes.
 */
export function rasterize(page: Page, scale = 1, area: Area = { x: 0, y: 0, w: page.width, h: page.height }): Image {
  const width = Math.max(1, Math.round(area.w * scale)),
    height = Math.max(1, Math.round(area.h * scale));
  const img: Image = { width, height, data: new Uint8ClampedArray(width * height * 3) };
  const own = /^#[0-9a-f]{6}$/.test(page.tint ?? "") ? parseInt(page.tint!.slice(1), 16) : undefined;
  const bg: Rgb = own !== undefined ? [(own >> 16) & 255, (own >> 8) & 255, own & 255] : page.tint ? TINTS[page.tint] ?? PAPER : PAPER;
  for (let i = 0; i < img.data.length; i += 3) img.data.set(bg, i);
  // Page units to pixels.
  const X = (x: number) => (x - area.x) * scale,
    Y = (y: number) => (y - area.y) * scale;
  const map = (polys: Polys | number[][][]) => polys.map((poly) => poly.map(([x, y]) => [X(x), Y(y)]));
  const line = Math.max(0.6, 1 / scale);
  // The same pattern the editor draws (paper.ts). Crossing lines overlap, so
  // each family is filled on its own: within a family no pieces overlap.
  const art = paperArt(page.paper, page.width, page.height);
  if (art.dots.length) fill(img, map(art.dots.flatMap(([x, y]) => disc(x, y, 1.3))), [0, 0, 0], PATTERN_ALPHA);
  const across = (segs: readonly Seg[], width: number) => segs.filter(([, y0, , y1]) => y0 === y1).flatMap((s) => bar(s, width));
  const others = (segs: readonly Seg[], width: number) => segs.filter(([, y0, , y1]) => y0 !== y1).flatMap((s) => bar(s, width));
  for (const [segs, width, alpha] of [[art.lines, line, PATTERN_ALPHA], [art.strong, 2 * line, PATTERN_ALPHA * 1.6]] as const) {
    const a = across(segs, width),
      b = others(segs, width);
    if (a.length) fill(img, map(a), [0, 0, 0], alpha);
    if (b.length) fill(img, map(b), [0, 0, 0], alpha);
  }
  if (art.margin.length) fill(img, map(art.margin.flatMap((s) => bar(s, line))), [220, 80, 80], 0.35);
  for (const p of page.items ?? []) {
    const edge = Math.max(1.5, 1.5 / scale);
    fill(img, map(rect(p.x, p.y, p.w, p.h)), [0, 0, 0], 0.05);
    const frame = [...rect(p.x, p.y, p.w, edge), ...rect(p.x, p.y + p.h - edge, p.w, edge), ...rect(p.x, p.y, edge, p.h), ...rect(p.x + p.w - edge, p.y, edge, p.h)];
    fill(img, map(frame), [0, 0, 0], 0.35);
    const diag = (ax: number, ay: number, bx: number, by: number) => {
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const nx = (-(by - ay) / len) * (edge / 2),
        ny = ((bx - ax) / len) * (edge / 2);
      return [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
    };
    // Maths has no picture to miss: a plain frame (read_notebook gives its LaTeX).
    if (isMath(p)) continue;
    fill(img, map([diag(p.x, p.y, p.x + p.w, p.y + p.h)]), [0, 0, 0], 0.2);
    fill(img, map([diag(p.x + p.w, p.y, p.x, p.y + p.h)]), [0, 0, 0], 0.2);
  }
  const visible = (polys: Polys) =>
    polys.some((poly) => poly.some(([x, y]) => x >= area.x - 50 && x <= area.x + area.w + 50 && y >= area.y - 50 && y <= area.y + area.h + 50));
  const ordered = [...page.strokes.filter((s) => beneath(s.style)), ...page.strokes.filter((s) => !beneath(s.style))];
  for (const s of ordered) {
    const polys = strokeOutline(s);
    if (visible(polys)) fill(img, map(polys), hex(s.style.color), strokeOpacity(s.style));
  }
  return img;
}
