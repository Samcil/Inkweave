import type { Point, Stroke } from "./types";

// Stroke edits replace whole strokes. Cache extents by object identity so undo
// can reuse them and discarded strokes never stay alive just for hit testing.
export type Box = { left: number; right: number; top: number; bottom: number };
const boxes = new WeakMap<object, Box>();
export function extent(s: { readonly points: readonly Point[] }): Box {
  const cached = boxes.get(s);
  if (cached) return cached;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of s.points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const box = { left, right, top, bottom };
  boxes.set(s, box);
  return box;
}

export function bounds(strokes: readonly Stroke[], ids: readonly string[]) {
  const selected = new Set(ids);
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const stroke of strokes) {
    if (!selected.has(stroke.id)) continue;
    const box = extent(stroke);
    x = Math.min(x, box.left);
    y = Math.min(y, box.top);
    right = Math.max(right, box.right);
    bottom = Math.max(bottom, box.bottom);
  }
  return x === Infinity ? null : { x, y, w: right - x, h: bottom - y };
}

export function clamp(value: number, max: number) {
  return Math.max(0, Math.min(value, max));
}

export function distance(q: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = clamp(
    ((q.x - a.x) * x + (q.y - a.y) * y) / (x * x + y * y || 1),
    1,
  );
  return Math.hypot(q.x - a.x - x * t, q.y - a.y - y * t);
}

export function inside(q: Point, path: readonly Point[]) {
  let hit = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i],
      b = path[j];
    // Treat the boundary as part of the selection, including single dots.
    if (
      Math.min(a.x, b.x) <= q.x &&
      q.x <= Math.max(a.x, b.x) &&
      Math.min(a.y, b.y) <= q.y &&
      q.y <= Math.max(a.y, b.y) &&
      Math.abs(side(a, b, q)) < 1e-8
    )
      return true;
    if (
      a.y > q.y !== b.y > q.y &&
      q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x
    )
      hit = !hit;
  }
  return hit;
}

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// Stroke segments may cross the boundary even if neither sample is near it.
// For full containment a segment can also leave and re-enter a concave loop.
function matches(
  path: readonly Point[],
  points: readonly Point[],
  partial: boolean,
) {
  if (inside(points[0], path) === partial) return partial;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    if (!dx && !dy) continue;
    const cuts: number[] = [];
    for (let j = 0, k = path.length - 1; j < path.length; k = j++) {
      const c = path[k],
        d = path[j];
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.min(a.y, b.y) > Math.max(c.y, d.y)
      )
        continue;
      const ac = side(a, b, c),
        ad = side(a, b, d);
      if (ac * ad > 0) continue;
      const ca = side(c, d, a),
        cb = side(c, d, b);
      if (ca * cb > 0) continue;
      if (partial) return true;
      if (ca !== cb) cuts.push(ca / (ca - cb));
      else {
        // Collinear boundary. Include both ends of the shared span.
        for (const p of [c, d])
          cuts.push(clamp(dx ? (p.x - a.x) / dx : (p.y - a.y) / dy, 1));
      }
    }
    if (!cuts.length) continue;
    // Membership is constant between successive intersections. Sampling
    // those intervals handles vertex hits and boundary-following strokes.
    cuts.sort((l, r) => l - r);
    cuts.push(1);
    let from = 0;
    for (const to of cuts) {
      const t = (from + to) / 2;
      if (
        to > from &&
        !inside({ x: a.x + dx * t, y: a.y + dy * t, p: a.p }, path)
      )
        return false;
      from = to;
    }
  }
  return !partial;
}

export function rectanglePath(path: readonly Point[]): Point[] {
  if (!path.length) return [];
  const a = path[0],
    b = path[path.length - 1];
  return [a, { ...a, x: b.x }, b, { ...b, x: a.x }];
}

export function select(
  strokes: readonly Stroke[],
  path: readonly Point[],
  rectangle = false,
  partial = true,
) {
  const start = path[0];
  if (!start) return [];
  if (path.some((p) => Math.hypot(p.x - start.x, p.y - start.y) > 6)) {
    const outline = rectangle ? rectanglePath(path) : path;
    const loop = extent({ points: outline });
    return strokes
      .filter((s) => {
        const b = extent(s);
        if (
          b.right < loop.left ||
          b.left > loop.right ||
          b.bottom < loop.top ||
          b.top > loop.bottom
        )
          return false;
        const contained =
          b.left >= loop.left &&
          b.right <= loop.right &&
          b.top >= loop.top &&
          b.bottom <= loop.bottom;
        if (!partial && !contained) return false;
        if (rectangle && contained) return true;
        return matches(outline, s.points, partial);
      })
      .map((s) => s.id);
  }
  // For a tap, select the nearest stroke and break ties in favour of topmost ink.
  let best = Infinity,
    hit: string | undefined;
  for (const s of strokes) {
    const threshold = Math.max(10, s.style.width / 2);
    for (let i = 0; i < s.points.length; i++) {
      const d = distance(start, s.points[i - 1] ?? s.points[i], s.points[i]);
      if (d <= threshold && d <= best) {
        best = d;
        hit = s.id;
      }
    }
  }
  return hit ? [hit] : [];
}
