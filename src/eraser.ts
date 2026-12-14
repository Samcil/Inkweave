import type { Point, Stroke } from "./model";
import { clamp, extent } from "./geometry";

type Interval = [number, number];

function lerp(a: Point, b: Point, t: number): Point {
  if (t === 0) return a;
  if (t === 1) return b;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    p: clamp(a.p + (b.p - a.p) * t, 1),
  };
}

// Restrict t to the portion where low <= start + t * delta <= high.
function clip(
  range: Interval,
  start: number,
  delta: number,
  low: number,
  high: number,
) {
  if (!delta) return start >= low && start <= high;
  const a = (low - start) / delta,
    b = (high - start) / delta;
  range[0] = Math.max(range[0], Math.min(a, b));
  range[1] = Math.min(range[1], Math.max(a, b));
  return range[0] < range[1];
}

function sweep(a: Point, b: Point, r: number) {
  const x = b.x - a.x,
    y = b.y - a.y,
    length = Math.hypot(x, y);
  return {
    a,
    b,
    x: x / length || 0,
    y: y / length || 0,
    length,
    left: Math.min(a.x, b.x) - r,
    right: Math.max(a.x, b.x) + r,
    top: Math.min(a.y, b.y) - r,
    bottom: Math.max(a.y, b.y) + r,
  };
}

// Each eraser segment sweeps a capsule. Clip against its central rectangle
// and end caps in parameter space, so even fast, sparsely sampled gestures work.
function cuts(
  a: Point,
  b: Point,
  sweeps: ReturnType<typeof sweep>[],
  r: number,
) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len2 = dx * dx + dy * dy;
  const left = Math.min(a.x, b.x),
    right = Math.max(a.x, b.x),
    top = Math.min(a.y, b.y),
    bottom = Math.max(a.y, b.y);
  const ranges: Interval[] = [];
  function cap(q: Point) {
    const x = q.x - a.x,
      y = q.y - a.y;
    if (!len2) {
      if (x * x + y * y <= r * r) ranges.push([0, 1]);
      return;
    }
    const t = (x * dx + y * dy) / len2;
    const cross = x * dy - y * dx;
    const h2 = r * r * len2 - cross * cross;
    if (h2 <= 0) return;
    const dt = Math.sqrt(h2) / len2;
    const from = Math.max(0, t - dt),
      to = Math.min(1, t + dt);
    if (to > from) ranges.push([from, to]);
  }
  for (const s of sweeps) {
    if (right < s.left || left > s.right || bottom < s.top || top > s.bottom)
      continue;
    cap(s.a);
    if (!s.length) continue;
    cap(s.b);
    const u = a.x - s.a.x,
      v = a.y - s.a.y,
      range: Interval = [0, 1];
    if (
      clip(range, u * s.x + v * s.y, dx * s.x + dy * s.y, 0, s.length) &&
      clip(range, u * s.y - v * s.x, dx * s.y - dy * s.x, -r, r)
    )
      ranges.push(range);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

export function erase(
  strokes: Stroke[],
  path: Point[],
  radius: number,
  whole: boolean,
  highlightsOnly: boolean,
  newId: () => string,
) {
  if (!path.length || !Number.isFinite(radius) || radius <= 0) return strokes;
  const byRadius = new Map<number, ReturnType<typeof sweep>[]>();
  function sweepsFor(radius: number) {
    const cached = byRadius.get(radius);
    if (cached) return cached;
    const sweeps =
      path.length === 1
        ? [sweep(path[0], path[0], radius)]
        : path.slice(1).map((q, i) => sweep(path[i], q, radius));
    byRadius.set(radius, sweeps);
    return sweeps;
  }
  let changed = false;
  const result = strokes.flatMap((s) => {
    if (highlightsOnly && s.style?.kind !== "highlighter") return s;
    // Round highlighter caps extend past each cut. Account for their
    // radius so a narrow eraser can still open a gap in a wide mark.
    const r = radius + (s.style?.kind === "highlighter" ? s.style.size / 2 : 0);
    const box = extent(s);
    const sweeps = sweepsFor(r).filter(
      (c) =>
        box.left <= c.right &&
        box.right >= c.left &&
        box.top <= c.bottom &&
        box.bottom >= c.top,
    );
    if (!sweeps.length) return s;
    const pieces: Stroke[] = [];
    let current: Point[] = [];
    const flush = () => {
      if (current.length) pieces.push({ ...s, id: newId(), points: current });
      current = [];
    };
    let touched = false;
    for (let i = s.points.length === 1 ? 0 : 1; i < s.points.length; i++) {
      const a = s.points[i - 1] ?? s.points[i],
        b = s.points[i];
      let t = 0;
      for (const [start, end] of cuts(a, b, sweeps, r)) {
        changed = touched = true;
        if (whole) return [];
        if (start > t) {
          if (!current.length) current.push(lerp(a, b, t));
          current.push(lerp(a, b, start));
        }
        flush();
        t = Math.max(t, end);
        if (t === 1) break;
      }
      if (t < 1) {
        if (!current.length) current.push(lerp(a, b, t));
        current.push(b);
      }
    }
    if (!touched) return s;
    flush();
    return pieces;
  });
  return changed ? result : strokes;
}
