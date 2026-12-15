// Fill a closed area: tap inside a shape (or inside one part of a shape that
// other strokes split) and get its outline as a polygon, as Notability's
// fill does. Pure: no DOM.
//
// How: the ink near the tap is stamped onto a grid, thickened a little so the
// small gaps of hand-drawn shapes still close, and flooded from the tap. A
// flood that escapes off the page means the area isn't closed. The region's
// border is traced along cell edges, simplified, smoothed, and any islands
// inside it (the hole of a ring) are kept out with a zero-width cut, so a
// nonzero fill leaves them clear.
import { isHighlighter, type Page, type Point, type Stroke } from "./types";

/** The polygon a fill takes when it's a stroke (pen "fill"), or undefined if the tap isn't in a closed area. */
export function fillRegion(page: Page, at: Point, opts: { gap?: number } = {}): Point[] | undefined {
  const gap = opts.gap ?? 6;
  const walls = page.strokes.filter((s) => !isHighlighter(s.style.pen) && s.style.pen !== "fill");
  if (!walls.length) return undefined;
  if (at.x < 0 || at.y < 0 || at.x > page.width || at.y > page.height) return undefined;
  // Small search first (most shapes are small); widen while the flood reaches the window's edge.
  for (const size of [480, 1100, Infinity]) {
    const box = Number.isFinite(size) ? clipBox({ x: at.x - size / 2, y: at.y - size / 2, w: size, h: size }, page) : { x: 0, y: 0, w: page.width, h: page.height };
    const whole = box.x === 0 && box.y === 0 && box.w === page.width && box.h === page.height;
    const cell = Math.max(1.5, Math.max(box.w, box.h) / 420);
    const grid = new Grid(box, cell);
    for (const s of walls) grid.stamp(s);
    grid.thicken(Math.max(1, Math.round(gap / 2 / cell)));
    const start = grid.cellAt(at);
    if (start < 0 || grid.wall[start]) return undefined;
    const flood = grid.flood(start);
    if (!flood) {
      // Reached this window's edge: open to the page if the window is the page.
      if (whole) return undefined;
      continue;
    }
    // Grow back over the thickening so the fill meets the ink.
    const region = grid.grow(flood, Math.max(1, Math.round(gap / 2 / cell)) + 1);
    return grid.outline(region);
  }
  return undefined;
}

function clipBox(b: { x: number; y: number; w: number; h: number }, page: Page) {
  const x0 = Math.max(0, b.x),
    y0 = Math.max(0, b.y),
    x1 = Math.min(page.width, b.x + b.w),
    y1 = Math.min(page.height, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

class Grid {
  readonly w: number;
  readonly h: number;
  readonly wall: Uint8Array;

  constructor(
    private box: { x: number; y: number; w: number; h: number },
    private cell: number,
  ) {
    this.w = Math.max(1, Math.ceil(box.w / cell));
    this.h = Math.max(1, Math.ceil(box.h / cell));
    this.wall = new Uint8Array(this.w * this.h);
  }

  cellAt(p: { x: number; y: number }) {
    const i = Math.floor((p.x - this.box.x) / this.cell),
      j = Math.floor((p.y - this.box.y) / this.cell);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }

  /** Mark every cell the stroke's ink covers: along each segment, as wide as the nib. */
  stamp(s: Stroke) {
    const r = Math.max(s.style.width / 2, this.cell * 0.5);
    const pts = s.points;
    const reach = r + this.cell;
    const minX = this.box.x - reach,
      maxX = this.box.x + this.box.w + reach,
      minY = this.box.y - reach,
      maxY = this.box.y + this.box.h + reach;
    const dot = (x: number, y: number) => {
      if (x < minX || x > maxX || y < minY || y > maxY) return;
      const i0 = Math.floor((x - r - this.box.x) / this.cell),
        i1 = Math.floor((x + r - this.box.x) / this.cell),
        j0 = Math.floor((y - r - this.box.y) / this.cell),
        j1 = Math.floor((y + r - this.box.y) / this.cell);
      for (let j = Math.max(0, j0); j <= Math.min(this.h - 1, j1); j++)
        for (let i = Math.max(0, i0); i <= Math.min(this.w - 1, i1); i++) {
          const cx = this.box.x + (i + 0.5) * this.cell,
            cy = this.box.y + (j + 0.5) * this.cell;
          if ((cx - x) ** 2 + (cy - y) ** 2 <= (r + this.cell * 0.71) ** 2) this.wall[j * this.w + i] = 1;
        }
    };
    if (pts.length === 1) return dot(pts[0].x, pts[0].y);
    const step = this.cell / 2;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1],
        b = pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let t = 0; t <= n; t++) dot(a.x + ((b.x - a.x) * t) / n, a.y + ((b.y - a.y) * t) / n);
    }
  }

  /** Grow the walls by `n` cells (a square brush), closing gaps up to about 2n cells. */
  thicken(n: number) {
    const grown = dilate(this.wall, this.w, this.h, n);
    this.wall.set(grown);
  }

  /** Flood from a cell through open cells; undefined if it reaches the grid's edge. */
  flood(start: number): Uint8Array | undefined {
    const { w, h, wall } = this;
    const seen = new Uint8Array(w * h);
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const i = c % w,
        j = (c - i) / w;
      if (i === 0 || j === 0 || i === w - 1 || j === h - 1) return undefined;
      for (const n of [c - 1, c + 1, c - w, c + w])
        if (!seen[n] && !wall[n]) {
          seen[n] = 1;
          stack.push(n);
        }
    }
    return seen;
  }

  grow(region: Uint8Array, n: number) {
    return dilate(region, this.w, this.h, n);
  }

  /** The region's border as one polygon in page units, holes joined in by cuts. */
  outline(region: Uint8Array): Point[] | undefined {
    const loops = traceLoops(region, this.w, this.h).map((loop) =>
      smooth(simplify(loop, 0.75)).map(([i, j]) => ({ x: this.box.x + i * this.cell, y: this.box.y + j * this.cell, p: 0.5 })),
    );
    const real = loops.filter((l) => l.length >= 3);
    if (!real.length) return undefined;
    real.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
    let outer = real[0];
    for (const hole of real.slice(1)) outer = bridge(outer, hole);
    return outer;
  }
}

/** Separable square dilation: any set cell within `n` cells (both axes) sets this one. */
function dilate(src: Uint8Array, w: number, h: number, n: number): Uint8Array {
  const row = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    let last = -Infinity;
    for (let i = 0; i < w; i++) {
      if (src[j * w + i]) last = i;
      if (i - last <= n) row[j * w + i] = 1;
    }
    last = Infinity;
    for (let i = w - 1; i >= 0; i--) {
      if (src[j * w + i]) last = i;
      if (last - i <= n) row[j * w + i] = 1;
    }
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w; i++) {
    let last = -Infinity;
    for (let j = 0; j < h; j++) {
      if (row[j * w + i]) last = j;
      if (j - last <= n) out[j * w + i] = 1;
    }
    last = Infinity;
    for (let j = h - 1; j >= 0; j--) {
      if (row[j * w + i]) last = j;
      if (last - j <= n) out[j * w + i] = 1;
    }
  }
  return out;
}

type V = [number, number];

/**
 * Closed loops along the cell edges between region and outside, with the
 * region on the right (y down): outer borders run clockwise on screen,
 * borders of holes the other way.
 */
function traceLoops(region: Uint8Array, w: number, h: number): V[][] {
  const inR = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && region[j * w + i] === 1;
  // Outgoing edges per corner vertex: key -> list of directions.
  const out = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (w + 1) + x;
  const DIRS: V[] = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // E S W N
  const add = (x: number, y: number, d: number) => {
    const k = key(x, y);
    const list = out.get(k);
    if (list) list.push(d);
    else out.set(k, [d]);
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (!inR(i, j)) continue;
      if (!inR(i, j - 1)) add(i, j, 0); // top edge, going east
      if (!inR(i + 1, j)) add(i + 1, j, 1); // right edge, going south
      if (!inR(i, j + 1)) add(i + 1, j + 1, 2); // bottom edge, going west
      if (!inR(i - 1, j)) add(i, j + 1, 3); // left edge, going north
    }
  const loops: V[][] = [];
  for (const [startKey, dirs] of out) {
    while (dirs.length) {
      const loop: V[] = [];
      let x = startKey % (w + 1),
        y = (startKey - x) / (w + 1);
      let d = dirs.pop()!;
      const sx = x,
        sy = y;
      for (let guard = 0; guard < 4 * w * h + 8; guard++) {
        loop.push([x, y]);
        x += DIRS[d][0];
        y += DIRS[d][1];
        if (x === sx && y === sy) break;
        const here = out.get(key(x, y));
        if (!here || !here.length) break;
        // Prefer turning right, then straight, then left: keeps diagonal neighbours apart.
        const pick = [(d + 1) % 4, d, (d + 3) % 4].find((c) => here.includes(c));
        if (pick === undefined) break;
        here.splice(here.indexOf(pick), 1);
        d = pick;
      }
      if (loop.length >= 4) loops.push(dropStraight(loop));
    }
  }
  return loops;
}

/** Keep only the corners of an axis-aligned loop. */
function dropStraight(loop: V[]): V[] {
  return loop.filter((p, i) => {
    const a = loop[(i + loop.length - 1) % loop.length],
      b = loop[(i + 1) % loop.length];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
}

/** Ramer–Douglas–Peucker on a closed loop, tolerance in cells. */
function simplify(loop: V[], tol: number): V[] {
  if (loop.length < 8) return loop;
  // Split at the two farthest-apart points and simplify each half.
  let far = 0,
    best = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2;
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const a = rdp(loop.slice(0, far + 1), tol),
    b = rdp([...loop.slice(far), loop[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function rdp(pts: V[], tol: number): V[] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0],
    [bx, by] = pts[pts.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let idx = 0,
    max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
    if (d > max) {
      max = d;
      idx = i;
    }
  }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  return [...rdp(pts.slice(0, idx + 1), tol).slice(0, -1), ...rdp(pts.slice(idx), tol)];
}

/** One round of Chaikin corner cutting: the staircase becomes a smooth curve. */
function smooth(loop: V[]): V[] {
  if (loop.length < 3) return loop;
  const out: V[] = [];
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i],
      [bx, by] = loop[(i + 1) % loop.length];
    // Cut each corner by a quarter of the edge, but never more than ~1.5 cells:
    // long straight sides (a box) keep their corners and only lose the stair-step.
    const t = Math.min(0.25, 1.5 / Math.max(1e-9, Math.hypot(bx - ax, by - ay)));
    out.push([ax + (bx - ax) * t, ay + (by - ay) * t], [bx + (ax - bx) * t, by + (ay - by) * t]);
  }
  return out;
}

function area(poly: readonly Point[]) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i],
      q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Join a hole into the outer loop at their closest points (a zero-width cut). */
function bridge(outer: Point[], hole: Point[]): Point[] {
  let oi = 0,
    hi = 0,
    best = Infinity;
  for (let i = 0; i < outer.length; i++)
    for (let j = 0; j < hole.length; j++) {
      const d = (outer[i].x - hole[j].x) ** 2 + (outer[i].y - hole[j].y) ** 2;
      if (d < best) {
        best = d;
        oi = i;
        hi = j;
      }
    }
  const ring = [...hole.slice(hi), ...hole.slice(0, hi), hole[hi]];
  return [...outer.slice(0, oi + 1), ...ring, ...outer.slice(oi)];
}
