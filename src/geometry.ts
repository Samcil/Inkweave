import type { Point, Stroke } from "./model";

// Stroke edits replace whole strokes. Cache extents by object identity so undo
// can reuse them and discarded strokes never stay alive just for hit testing.
type Box = { left: number; right: number; top: number; bottom: number };
const boxes = new WeakMap<Stroke, Box>();
export function extent(s: Stroke) {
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

export function bounds(strokes: Stroke[], ids: string[]) {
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

function inside(q: Point, path: Point[]) {
  let hit = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i],
      b = path[j];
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

// Include sparse straight lines whose endpoints are outside the loop.
function overlaps(path: Point[], points: Point[]) {
  if (inside(points[0], path)) return true;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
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
      if (
        side(a, b, c) * side(a, b, d) <= 0 &&
        side(c, d, a) * side(c, d, b) <= 0
      )
        return true;
    }
  }
  return false;
}

export function select(strokes: Stroke[], path: Point[]) {
  const start = path[0];
  if (!start) return [];
  if (path.some((p) => Math.hypot(p.x - start.x, p.y - start.y) > 6)) {
    const loop = extent({ id: "", points: path });
    return strokes
      .filter((s) => {
        const b = extent(s);
        return (
          b.right >= loop.left &&
          b.left <= loop.right &&
          b.bottom >= loop.top &&
          b.top <= loop.bottom &&
          overlaps(path, s.points)
        );
      })
      .map((s) => s.id);
  }
  // For a tap, select the nearest stroke and break ties in favour of topmost ink.
  let best = Infinity,
    hit: string | undefined;
  for (const s of strokes) {
    const threshold = Math.max(10, (s.style?.size ?? 0) / 2);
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
