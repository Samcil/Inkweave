import { test } from "node:test";
import * as assert from "node:assert/strict";
import { shapePoints } from "../../src/core/shapes";
import type { Point } from "../../src/core/types";

// A deterministic corpus of hand-drawn shapes. Each sample imitates a sloppy
// pen: low-frequency wobble (2-6% of the shape's size, the square root of its
// bounding area, so thin shapes are not drowned), uneven sample spacing,
// rounded or overshot corners, a gap or overlap where the loop closes, any
// rotation, sizes from 40 to 600 page units, either direction, any start.
// Rates are asserted per class, never per sample.

type V = { x: number; y: number };

function prng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const u = (a: number, b: number) => a + (b - a) * next();
  const gauss = () => {
    const a = Math.max(next(), 1e-12);
    return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * next());
  };
  const chance = (p: number) => next() < p;
  return { next, u, gauss, chance };
}
type Rng = ReturnType<typeof prng>;

const logSize = (r: Rng, a = 40, b = 600) => Math.exp(r.u(Math.log(a), Math.log(b)));

// --- outlines (dense polylines centred on the origin) -------------------------

function densify(points: V[], closed: boolean, step: number): V[] {
  const out: V[] = [];
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++)
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  if (!closed) out.push(points[points.length - 1]);
  return out;
}

/** A polygon whose corners are sharp, rounded, or overshot and pulled back. */
function polygonOutline(r: Rng, verts: V[], size: number): V[] {
  const out: V[] = [];
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const prev = verts[(i + n - 1) % n],
      v = verts[i],
      next = verts[(i + 1) % n];
    const lin = Math.hypot(v.x - prev.x, v.y - prev.y),
      lout = Math.hypot(next.x - v.x, next.y - v.y);
    const din = { x: (v.x - prev.x) / lin, y: (v.y - prev.y) / lin },
      dout = { x: (next.x - v.x) / lout, y: (next.y - v.y) / lout };
    const style = r.next();
    if (style < 0.4) out.push(v);
    else if (style < 0.8) {
      const rad = r.u(0.03, 0.12) * Math.min(lin, lout);
      const a = { x: v.x - din.x * rad, y: v.y - din.y * rad },
        b = { x: v.x + dout.x * rad, y: v.y + dout.y * rad };
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        out.push({
          x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * v.x + t * t * b.x,
          y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * v.y + t * t * b.y,
        });
      }
    } else {
      const o = r.u(0.02, 0.08) * size;
      out.push({ x: v.x + din.x * o, y: v.y + din.y * o }, v);
    }
  }
  return densify(out, true, size / 150);
}

function ellipseOutline(rx: number, ry: number): V[] {
  return Array.from({ length: 360 }, (_, i) => {
    const a = (i * Math.PI) / 180;
    return { x: rx * Math.cos(a), y: ry * Math.sin(a) };
  });
}

// --- the pen ----------------------------------------------------------------

function wobble(r: Rng, amplitude: number, fmin: number, fmax: number) {
  const parts = Array.from({ length: 3 }, () => ({
    fx: r.u(fmin, fmax),
    fy: r.u(fmin, fmax),
    px: r.u(0, 2 * Math.PI),
    py: r.u(0, 2 * Math.PI),
    w: r.u(0.3, 1),
  }));
  const total = parts.reduce((n, p) => n + p.w, 0);
  return (t: number): V => {
    let x = 0,
      y = 0;
    for (const p of parts) {
      x += (p.w / total) * Math.sin(2 * Math.PI * p.fx * t + p.px);
      y += (p.w / total) * Math.sin(2 * Math.PI * p.fy * t + p.py);
    }
    return { x: x * amplitude, y: y * amplitude };
  };
}

/** Uneven sample positions in [0, 1]: the hand speeds up and slows down. */
function timing(r: Rng, n: number): number[] {
  const steps = Array.from({ length: n - 1 }, () => Math.exp(r.u(-0.8, 0.8)));
  const total = steps.reduce((a, b) => a + b, 0);
  const out = [0];
  let acc = 0;
  for (const s of steps) out.push((acc += s) / total);
  return out;
}

function place(r: Rng, points: V[], angle: number): Point[] {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const turned = points.map((q) => ({ x: q.x * c - q.y * s, y: q.x * s + q.y * c }));
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const q of turned) {
    left = Math.min(left, q.x);
    right = Math.max(right, q.x);
    top = Math.min(top, q.y);
    bottom = Math.max(bottom, q.y);
  }
  const dx = r.u(10 - left, 990 - right),
    dy = r.u(10 - top, 1404 - bottom);
  return turned.map((q) => ({ x: q.x + dx, y: q.y + dy, p: 0.5 }));
}

/** Trace a closed outline with a gap or overlap, wobble and uneven speed. */
function drawClosed(r: Rng, outline: V[], size: number, angle: number, aspect = 1): Point[] {
  const n = outline.length;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const a = outline[i],
      b = outline[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const perimeter = cum[n];
  const at = (s: number): V => {
    s = ((s % perimeter) + perimeter) % perimeter;
    let lo = 0,
      hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = outline[lo],
      b = outline[(lo + 1) % n];
    const t = (s - cum[lo]) / (cum[lo + 1] - cum[lo] || 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  const start = r.u(0, perimeter),
    dir = r.chance(0.5) ? 1 : -1;
  const span = r.chance(0.7) ? 1 - r.u(0, 0.15) : 1 + r.u(0, 0.08);
  const wob = wobble(r, r.u(0.02, 0.06) * size * Math.sqrt(aspect), 2, 6);
  const count = Math.round(r.u(40, 160));
  const points = timing(r, count).map((t) => {
    const q = at(start + dir * span * perimeter * t),
      w = wob(t * span);
    return {
      x: q.x + w.x + r.gauss() * size * 0.004,
      y: q.y + w.y + r.gauss() * size * 0.004,
    };
  });
  return place(r, points, angle);
}

/** Trace an open centre-line with a smooth wobble across it. */
function drawOpen(r: Rng, curve: (t: number) => V, size: number, angle: number, noise: number): Point[] {
  const wob = wobble(r, noise * size, 0.5, 2);
  const count = Math.round(r.u(25, 140));
  const ts = timing(r, count);
  const forward = r.chance(0.5);
  const points = ts.map((t0) => {
    const t = forward ? t0 : 1 - t0;
    const q = curve(t),
      w = wob(t);
    return {
      x: q.x + w.x + r.gauss() * size * 0.003,
      y: q.y + w.y + r.gauss() * size * 0.003,
    };
  });
  return place(r, points, angle);
}

// --- classes --------------------------------------------------------------------

const anyAngle = (r: Rng) => r.u(0, 2 * Math.PI);
const nearLevel = (r: Rng) => (r.chance(0.5) ? r.u(-0.06, 0.06) : anyAngle(r));

function triangle(r: Rng, kind: string): Point[] {
  const size = logSize(r);
  let verts: V[];
  if (kind === "equilateral") verts = [0, 1, 2].map((i) => ({ x: Math.cos((i * 2 * Math.PI) / 3), y: Math.sin((i * 2 * Math.PI) / 3) }));
  else if (kind === "isosceles") {
    const h = r.u(0.6, 1.6);
    verts = [{ x: 0, y: -h }, { x: 0.5, y: 0 }, { x: -0.5, y: 0 }];
  } else if (kind === "right") {
    const w = r.u(0.5, 1.5);
    verts = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: 0, y: -1 }];
  } else {
    // Scalene: every angle at least 25 degrees.
    for (;;) {
      verts = [0, 1, 2].map((i) => {
        const a = (i * 2 * Math.PI) / 3 + r.u(-0.6, 0.6);
        return { x: Math.cos(a), y: Math.sin(a) };
      });
      if (angles(verts).every((a) => a > 25)) break;
    }
  }
  const scale = size / extentOf(verts);
  verts = verts.map((q) => ({ x: q.x * scale, y: q.y * scale }));
  return drawClosed(r, polygonOutline(r, verts, size), size, nearLevel(r));
}

function rectangle(r: Rng, square: boolean): Point[] {
  const size = logSize(r);
  const aspect = square ? 1 : r.u(0.4, 0.72);
  const w = size,
    h = size * aspect;
  const verts = [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
  return drawClosed(r, polygonOutline(r, verts, size), size, nearLevel(r), aspect);
}

function oval(r: Rng, circle: boolean): Point[] {
  const size = logSize(r);
  const rx = size / 2,
    ry = circle ? rx : rx * r.u(0.35, 0.7);
  return drawClosed(r, ellipseOutline(rx, ry), size, circle ? 0 : nearLevel(r), ry / rx);
}

function line(r: Rng): Point[] {
  const size = logSize(r);
  const bow = r.u(-0.025, 0.025) * size;
  return drawOpen(r, (t) => ({ x: (t - 0.5) * size, y: bow * 4 * t * (1 - t) }), size, anyAngle(r), r.u(0.005, 0.02));
}

/** Convex quadrilaterals that are not boxes: their corners are clearly not square. */
function quad(r: Rng, kind: "rhombus" | "parallelogram" | "trapezoid"): Point[] {
  const size = logSize(r, 60, 600);
  let verts: V[];
  if (kind === "rhombus") {
    const w = r.u(0.5, 0.78);
    verts = [{ x: 0, y: -1 }, { x: w, y: 0 }, { x: 0, y: 1 }, { x: -w, y: 0 }];
  } else if (kind === "parallelogram") {
    const h = r.u(0.45, 0.75),
      s = h * r.u(0.3, 0.6);
    verts = [{ x: -0.5 + s, y: -h / 2 }, { x: 0.5 + s, y: -h / 2 }, { x: 0.5 - s, y: h / 2 }, { x: -0.5 - s, y: h / 2 }];
  } else {
    const h = r.u(0.45, 0.8),
      top = r.u(0.35, 0.65);
    verts = [{ x: -top / 2, y: -h / 2 }, { x: top / 2, y: -h / 2 }, { x: 0.5, y: h / 2 }, { x: -0.5, y: h / 2 }];
  }
  const scale = size / extentOf(verts);
  verts = verts.map((q) => ({ x: q.x * scale, y: q.y * scale }));
  return drawClosed(r, polygonOutline(r, verts, size), size, nearLevel(r));
}

function regular(r: Rng, sides: number): Point[] {
  const size = logSize(r, 60, 600);
  const turn = r.u(0, 2 * Math.PI);
  const verts = Array.from({ length: sides }, (_, i) => ({
    x: (size / 2) * Math.cos(turn + (i * 2 * Math.PI) / sides),
    y: (size / 2) * Math.sin(turn + (i * 2 * Math.PI) / sides),
  }));
  return drawClosed(r, polygonOutline(r, verts, size), size, 0);
}

/** Follow a polyline at constant speed: t in [0, 1] to a point on it. */
function along(points: V[], size: number) {
  const dense = densify(points, false, size / 200);
  return (t: number) => dense[Math.min(dense.length - 1, Math.round(t * (dense.length - 1)))];
}

/** A five-pointed star in one stroke: each tip joined to the one two along. */
function star(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const turn = r.u(0, 2 * Math.PI);
  const tips = Array.from({ length: 6 }, (_, i) => ({
    x: (size / 2) * Math.cos(turn + (i * 4 * Math.PI) / 5),
    y: (size / 2) * Math.sin(turn + (i * 4 * Math.PI) / 5),
  }));
  return drawOpen(r, along(tips, size), size, 0, r.u(0.005, 0.015));
}

/** Shaft, then one barb, back to the tip, and the other barb. */
function arrowStroke(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const head = size * r.u(0.15, 0.3),
    spread = r.u(0.35, 0.8);
  const tip = { x: size / 2, y: 0 };
  const barb = (side: number) => ({ x: tip.x - head * Math.cos(spread), y: side * head * Math.sin(spread) });
  // Drawn from the tail: drawOpen may reverse it, so keep the order fixed here.
  const path = along([{ x: -size / 2, y: 0 }, tip, barb(1), tip, barb(-1)], size);
  const wob = wobble(r, r.u(0.003, 0.01) * size, 0.5, 2);
  const points = timing(r, Math.round(r.u(40, 160))).map((t) => {
    const q = path(t),
      w = wob(t);
    return { x: q.x + w.x + r.gauss() * size * 0.002, y: q.y + w.y + r.gauss() * size * 0.002 };
  });
  return place(r, points, anyAngle(r));
}

function arc(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const sweep = r.u(60, 240) * (Math.PI / 180);
  return drawOpen(r, (t) => {
    const a = -sweep / 2 + sweep * t;
    return { x: (size / 2) * Math.cos(a), y: (size / 2) * Math.sin(a) };
  }, size, anyAngle(r), r.u(0.005, 0.015));
}

/** Shaft with a head at each end, both drawn in the one stroke. */
function doubleArrow(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const head = size * r.u(0.12, 0.25),
    spread = r.u(0.35, 0.8);
  const A = { x: -size / 2, y: 0 },
    B = { x: size / 2, y: 0 };
  const barb = (tip: V, out: number, side: number) => ({ x: tip.x - out * head * Math.cos(spread), y: side * head * Math.sin(spread) });
  const s1 = r.chance(0.5) ? 1 : -1,
    s2 = r.chance(0.5) ? 1 : -1;
  const path = along([barb(A, -1, s1), A, barb(A, -1, -s1), A, B, barb(B, 1, s2), B, barb(B, 1, -s2)], size);
  const wob = wobble(r, r.u(0.003, 0.01) * size, 0.5, 2);
  const points = timing(r, Math.round(r.u(60, 180))).map((t) => {
    const q = path(t),
      w = wob(t);
    return { x: q.x + w.x + r.gauss() * size * 0.002, y: q.y + w.y + r.gauss() * size * 0.002 };
  });
  return place(r, points, anyAngle(r));
}

/** An arc that ends in an arrowhead. */
function curvedArrow(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const rad = size / 2,
    sweep = r.u(70, 200) * (Math.PI / 180);
  const arcPts = Array.from({ length: 41 }, (_, i) => {
    const a = Math.PI + (sweep * i) / 40;
    return { x: rad * Math.cos(a), y: rad * Math.sin(a) };
  });
  const tip = arcPts[40],
    end = Math.PI + sweep;
  const ang = Math.atan2(Math.cos(end), -Math.sin(end)); // direction of travel at the tip
  const head = size * r.u(0.15, 0.25),
    spread = r.u(0.4, 0.75);
  const barb = (side: number) => ({ x: tip.x - head * Math.cos(ang + side * spread), y: tip.y - head * Math.sin(ang + side * spread) });
  const side = r.chance(0.5) ? 1 : -1;
  const path = along([...arcPts, barb(side), tip, barb(-side)], size);
  const wob = wobble(r, r.u(0.003, 0.01) * size, 0.5, 2);
  const points = timing(r, Math.round(r.u(60, 180))).map((t) => {
    const q = path(t),
      w = wob(t);
    return { x: q.x + w.x + r.gauss() * size * 0.002, y: q.y + w.y + r.gauss() * size * 0.002 };
  });
  return place(r, points, anyAngle(r));
}

/** Two straight arms from a corner: axes, a right angle, an angle to mark. */
function angleArms(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const theta = (r.chance(0.5) ? 90 : r.u(45, 135)) * (Math.PI / 180);
  const a = size,
    b = size * r.u(0.5, 1.3);
  return drawOpen(r, along([{ x: a, y: 0 }, { x: 0, y: 0 }, { x: b * Math.cos(theta), y: -b * Math.sin(theta) }], size), size, nearLevel(r), r.u(0.004, 0.012));
}

/**
 * A graph of y = k x² as drawn over axes: the arms rarely end level (x runs
 * from -a to b), the axis stays upright (the page's, give or take a hand's
 * tilt), and the hand shakes more than on a deliberate U.
 */
function graphParabola(r: Rng): Point[] {
  const size = logSize(r, 120, 600);
  const left = r.u(0.35, 1),
    right = r.u(0.35, 1);
  const k = r.u(0.5, 1.6);
  const up = r.chance(0.85) ? 1 : -1;
  return drawOpen(r, (t) => {
    const x = -left + (left + right) * t;
    return { x: (x * size) / 2, y: -up * k * x * x * (size / 2) };
  }, size, nearLevel(r), r.u(0.006, 0.02));
}

function parabola(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const k = r.u(0.4, 1.4);
  return drawOpen(r, (t) => {
    const x = 2 * t - 1;
    return { x: (x * size) / 2, y: k * x * x * (size / 2) };
  }, size, nearLevel(r), r.u(0.004, 0.012));
}

/** A circle cut by a chord: a semicircle or a D. */
function semicircle(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const sweep = r.u(150, 210) * (Math.PI / 180),
    rad = size / 2;
  const arcPts = Array.from({ length: 61 }, (_, i) => {
    const a = -Math.PI / 2 - sweep / 2 + (sweep * i) / 60;
    return { x: rad * Math.cos(a), y: rad * Math.sin(a) };
  });
  return drawClosed(r, densify(arcPts, true, size / 150), size, nearLevel(r));
}

/** A pie slice: two radii and the arc between them. */
function sector(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const sweep = r.u(45, 130) * (Math.PI / 180),
    rad = size;
  const arcPts = Array.from({ length: 41 }, (_, i) => {
    const a = -sweep * (i / 40);
    return { x: rad * Math.cos(a), y: rad * Math.sin(a) };
  });
  return drawClosed(r, densify([{ x: 0, y: 0 }, ...arcPts], true, size / 150), size, nearLevel(r));
}

function roundedBox(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const aspect = r.u(0.45, 1),
    w = size / 2,
    h = (size * aspect) / 2,
    c = r.u(0.2, 0.4) * h * 2;
  const corner = (cx: number, cy: number, a0: number) =>
    Array.from({ length: 9 }, (_, i) => ({ x: cx + c * Math.cos(a0 + (i * Math.PI) / 16), y: cy + c * Math.sin(a0 + (i * Math.PI) / 16) }));
  const outline = [...corner(w - c, -h + c, -Math.PI / 2), ...corner(w - c, h - c, 0), ...corner(-w + c, h - c, Math.PI / 2), ...corner(-w + c, -h + c, Math.PI)];
  return drawClosed(r, densify(outline, true, size / 150), size, nearLevel(r), aspect);
}

function kite(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const w = r.u(0.4, 0.7),
    t = r.u(0.25, 0.5);
  let verts: V[] = [{ x: 0, y: -1 }, { x: w, y: -t }, { x: 0, y: 1 }, { x: -w, y: -t }];
  const scale = size / extentOf(verts);
  verts = verts.map((q) => ({ x: q.x * scale, y: q.y * scale }));
  return drawClosed(r, polygonOutline(r, verts, size), size, r.u(-0.1, 0.1));
}

function heart(r: Rng): Point[] {
  const size = logSize(r, 60, 600);
  const aspect = r.u(0.85, 1.15);
  const outline = Array.from({ length: 240 }, (_, i) => {
    const t = (i / 240) * 2 * Math.PI;
    return { x: ((16 * Math.sin(t) ** 3) / 34) * size * aspect, y: (-(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 34) * size };
  });
  return drawClosed(r, outline, size, r.u(-0.12, 0.12));
}

// Negatives: these must stay as written.

/** Cursive letters with loops: a prolate trochoid gives "e" and "l" loops. */
function cursive(r: Rng, letter: "e" | "l" | "ee" | "le"): Point[] {
  const size = logSize(r, 30, 140);
  const loops = letter.length;
  const tall = letter === "l" ? r.u(2, 3) : letter === "le" ? r.u(1.5, 2.5) : r.u(0.8, 1.3);
  const d = r.u(1.4, 2.2);
  const t0 = -Math.PI * r.u(0.6, 1),
    t1 = Math.PI * (2 * loops - 1) * r.u(1, 1.1);
  const curve = (u: number) => {
    const t = t0 + (t1 - t0) * u;
    return { x: t - d * Math.sin(t), y: -tall * d * Math.cos(t) };
  };
  const scale = size / (tall * 2 * d);
  return drawOpen(r, (u) => {
    const q = curve(u);
    return { x: q.x * scale, y: q.y * scale };
  }, size, r.u(-0.3, 0.3), r.u(0.01, 0.03));
}

function cursiveM(r: Rng): Point[] {
  const size = logSize(r, 30, 140);
  const humps = r.chance(0.5) ? 3 : 2;
  return drawOpen(r, (t) => ({ x: t * size, y: -(Math.abs(Math.sin(t * humps * Math.PI)) ** 0.7) * size * 0.5 }), size, r.u(-0.3, 0.3), 0.02);
}

function zigzag(r: Rng): Point[] {
  const size = logSize(r);
  const teeth = Math.round(r.u(3, 8)),
    amp = r.u(0.15, 0.4) * size;
  const verts = Array.from({ length: teeth + 1 }, (_, i) => ({ x: (i / teeth - 0.5) * size, y: i % 2 ? amp : 0 }));
  const dense = densify(verts, false, size / 200);
  return drawOpen(r, (t) => dense[Math.min(dense.length - 1, Math.round(t * (dense.length - 1)))], size, anyAngle(r), 0.01);
}

function spiral(r: Rng): Point[] {
  const size = logSize(r);
  const turns = r.u(1.4, 3),
    inner = r.u(0.05, 0.4);
  return drawOpen(r, (t) => {
    const a = t * turns * 2 * Math.PI,
      rad = (size / 2) * (1 - (1 - inner) * t);
    return { x: rad * Math.cos(a), y: rad * Math.sin(a) };
  }, size, anyAngle(r), 0.02);
}

function sCurve(r: Rng): Point[] {
  const size = logSize(r);
  const amp = r.u(0.12, 0.3) * size,
    waves = r.u(0.8, 1.5);
  return drawOpen(r, (t) => ({ x: (t - 0.5) * size, y: amp * Math.sin(2 * Math.PI * waves * t) }), size, anyAngle(r), 0.02);
}

/** An irregular quadrilateral with one strongly bowed side. */
function blob(r: Rng): Point[] {
  const size = logSize(r);
  const verts = [0, 1, 2, 3].map((i) => {
    const a = (i * Math.PI) / 2 + r.u(-0.45, 0.45),
      rad = (size / 2) * r.u(0.75, 1.1);
    return { x: rad * Math.cos(a), y: rad * Math.sin(a) };
  });
  const k = Math.floor(r.next() * 4);
  const a = verts[k],
    b = verts[(k + 1) % 4];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const sag = r.u(0.2, 0.35) * len * (r.chance(0.7) ? 1 : -1);
  const nx = (b.y - a.y) / len,
    ny = -(b.x - a.x) / len;
  const arc: V[] = [];
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    arc.push({ x: a.x + (b.x - a.x) * t + nx * sag * 4 * t * (1 - t), y: a.y + (b.y - a.y) * t + ny * sag * 4 * t * (1 - t) });
  }
  const outline = densify([...verts.slice(0, k + 1), ...arc, ...verts.slice(k + 1)], true, size / 150);
  return drawClosed(r, outline, size, anyAngle(r));
}

function scribble(r: Rng): Point[] {
  const size = logSize(r);
  const parts = Array.from({ length: 3 }, () => ({ f: r.u(0.5, 3), p: r.u(0, 7), g: r.u(0.5, 3), q: r.u(0, 7) }));
  return drawOpen(r, (t) => ({
    x: (parts.reduce((n, c) => n + Math.sin(2 * Math.PI * c.f * t + c.p), 0) * size) / 6,
    y: (parts.reduce((n, c) => n + Math.sin(2 * Math.PI * c.g * t + c.q), 0) * size) / 6,
  }), size, 0, 0.01);
}

function figureEight(r: Rng): Point[] {
  const size = logSize(r);
  return drawOpen(r, (t) => {
    const a = t * 2 * Math.PI * r.u(0.97, 1);
    return { x: (size / 2) * Math.sin(a), y: (size / 4) * Math.sin(2 * a) };
  }, size, anyAngle(r), 0.02);
}

/**
 * A sine wave drawn as a graph (0.12): one to four periods, any way round, an
 * amplitude that swells and fades and a baseline that drifts as the hand goes.
 */
function sineWave(r: Rng): Point[] {
  const size = logSize(r, 150, 600);
  const periods = r.u(1, 4),
    wavelength = size / periods;
  const amp = Math.min(size * 0.3, wavelength * r.u(0.18, 0.35));
  // Over about one period, start near a zero crossing so both turning points are drawn.
  const phase = periods < 1.5 ? r.u(-0.5, 0.5) + (r.chance(0.5) ? 0 : Math.PI) : r.u(0, 2 * Math.PI);
  const swell = r.u(0, 0.15),
    slow = r.u(0, 2 * Math.PI),
    drift = r.u(-0.05, 0.05) * size;
  return drawOpen(r, (t) => ({
    x: (t - 0.5) * size,
    y: amp * (1 + swell * Math.sin(2 * Math.PI * 0.7 * t + slow)) * Math.sin(2 * Math.PI * periods * t + phase) + drift * t,
  }), size, anyAngle(r), r.u(0.004, 0.012));
}

// --- reading the result ----------------------------------------------------

function extentOf(points: V[]) {
  const xs = points.map((q) => q.x),
    ys = points.map((q) => q.y);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function angles(v: V[]): number[] {
  return v.map((q, i) => {
    const a = v[(i + v.length - 1) % v.length],
      b = v[(i + 1) % v.length];
    const d = Math.atan2(a.y - q.y, a.x - q.x) - Math.atan2(b.y - q.y, b.x - q.x);
    const deg = Math.abs((((d * 180) / Math.PI + 540) % 360) - 180);
    return deg;
  });
}

/** Every point at one distance from the circle through the ends and middle. */
function onCircle(p: V[]): boolean {
  const a = p[0], b = p[p.length >> 1], c = p[p.length - 1];
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return false;
  const sq = (q: V) => q.x * q.x + q.y * q.y;
  const ux = (sq(a) * (b.y - c.y) + sq(b) * (c.y - a.y) + sq(c) * (a.y - b.y)) / d,
    uy = (sq(a) * (c.x - b.x) + sq(b) * (a.x - c.x) + sq(c) * (b.x - a.x)) / d;
  const radii = p.map((q) => Math.hypot(q.x - ux, q.y - uy));
  return Math.max(...radii) - Math.min(...radii) < 0.01 * radii[0];
}

const same = (a: V, b: V) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** Exactly on y = ax² + bx + c in the frame of the chord from first to last point. */
/** On a parabola whose axis may point any way: a quadratic in some turned frame. */
function onParabola(p: V[]): boolean {
  const a = p[0], b = p[p.length - 1];
  const chord = Math.atan2(b.y - a.y, b.x - a.x);
  // Coarse sweep for the frame with the smallest misfit, then a fine one round it.
  let best = chord,
    least = Infinity;
  for (let k = 0; k < 360; k++) {
    const ang = chord + (k * Math.PI) / 360,
      e = quadraticIn(p, ang);
    if (e < least) (least = e), (best = ang);
  }
  for (let k = -50; k <= 50; k++) {
    const ang = best + (k * Math.PI) / 36000,
      e = quadraticIn(p, ang);
    if (e < least) least = e;
  }
  return least < 0.002;
}

/** Worst misfit (as a share of the chord) of a quadratic in the frame turned by `ang`. */
function quadraticIn(p: V[], ang: number): number {
  const a = p[0], b = p[p.length - 1];
  const c = Math.cos(-ang), s = Math.sin(-ang);
  const q = p.map((v) => ({ x: (v.x - a.x) * c - (v.y - a.y) * s, y: (v.x - a.x) * s + (v.y - a.y) * c }));
  const S = [0, 0, 0, 0, 0], T = [0, 0, 0];
  for (const v of q) {
    for (let k = 0; k < 5; k++) S[k] += v.x ** k;
    for (let k = 0; k < 3; k++) T[k] += v.y * v.x ** k;
  }
  // Normal equations, solved by Cramer's rule.
  const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-12) return Infinity;
  const coef = [0, 1, 2].map((j) => det(M.map((row, i) => row.map((v, k) => (k === j ? T[i] : v)))) / D);
  const size = Math.hypot(b.x - a.x, b.y - a.y);
  return Math.max(...q.map((v) => Math.abs(coef[0] + coef[1] * v.x + coef[2] * v.x * v.x - v.y))) / size;
}

/**
 * A sinusoid sampled evenly along its axis: every second difference points
 * square to the axis and is proportional (and opposite) to the point's offset
 * from the midline.
 */
function onSine(p: V[]): boolean {
  if (p.length < 24) return false;
  const d2 = p.slice(1, -1).map((b, i) => ({ x: p[i].x - 2 * b.x + p[i + 2].x, y: p[i].y - 2 * b.y + p[i + 2].y }));
  const big = d2.reduce((m, d) => (Math.hypot(d.x, d.y) > Math.hypot(m.x, m.y) ? d : m));
  const l = Math.hypot(big.x, big.y);
  if (l < 1e-6) return false;
  const n = { x: big.x / l, y: big.y / l };
  if (d2.some((d) => Math.abs(d.x * n.y - d.y * n.x) > l * 1e-6)) return false;
  const v = p.slice(1, -1).map((b) => b.x * n.x + b.y * n.y),
    w = d2.map((d) => d.x * n.x + d.y * n.y);
  const mv = v.reduce((a, b) => a + b, 0) / v.length,
    mw = w.reduce((a, b) => a + b, 0) / w.length;
  let vv = 0,
    vw = 0;
  for (let i = 0; i < v.length; i++) (vv += (v[i] - mv) ** 2), (vw += (v[i] - mv) * (w[i] - mw));
  const slope = vw / vv;
  return slope < -1e-6 && v.every((x, i) => Math.abs(mw + slope * (x - mv) - w[i]) <= l * 1e-6);
}

/** Turns one way all round (tiny turns ignored). */
function convexRing(ring: V[]): boolean {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const scale = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);
    if (Math.abs(cross) < scale * 1e-3) continue;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

function kindOf(input: Point[], out: Point[]): string {
  if (out === input) return "freehand";
  if (out.length === 2) return "line";
  if (out.length === 5 && same(out[1], out[3])) return "arrow";
  const n = out.length;
  if (!same(out[0], out[n - 1])) {
    if (n === 3) return "angle";
    if (n === 8 && same(out[1], out[3]) && same(out[4], out[6])) return "double arrow";
    const tail = n >= 9 && same(out[n - 4], out[n - 2]),
      lead = n >= 9 && same(out[1], out[3]);
    if (tail || lead) {
      const body = out.slice(lead ? 3 : 0, tail ? n - 3 : n);
      return body.length >= 8 && onCircle(body) ? "curved arrow" : "other";
    }
    if (onSine(out)) return "sine";
    if (n >= 8 && onCircle(out)) return "arc";
    if (n >= 8 && onParabola(out)) return "parabola";
    // A redrawn open curve: many points, ends where the ink ended.
    const near = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
    return n >= 24 && near(out[0], input[0]) && near(out[n - 1], input[input.length - 1]) ? "smoothed" : "other";
  }
  if (out.length < 4 || !same(out[0], out[out.length - 1])) return "other";
  const ring = out.slice(0, -1);
  if (ring.length === 3) return angles(ring).some((a) => Math.abs(a - 90) < 0.5) ? "right triangle" : "triangle";
  if (ring.length === 4) {
    const sides = ring.map((q, i) => Math.hypot(ring[(i + 1) % 4].x - q.x, ring[(i + 1) % 4].y - q.y));
    if (!angles(ring).every((a) => Math.abs(a - 90) < 0.5)) {
      const parallel = (i: number) => {
        const d = Math.atan2(ring[(i + 1) % 4].y - ring[i].y, ring[(i + 1) % 4].x - ring[i].x) -
          Math.atan2(ring[(i + 3) % 4].y - ring[(i + 2) % 4].y, ring[(i + 3) % 4].x - ring[(i + 2) % 4].x);
        return Math.abs(Math.sin(d)) < 0.01;
      };
      const pairs = [parallel(0), parallel(1)].filter(Boolean).length;
      const even = Math.max(...sides) - Math.min(...sides) < 0.01 * Math.max(...sides);
      const eq = (a: number, b: number) => Math.abs(a - b) < 0.005 * Math.max(a, b);
      const kiteSides = (eq(sides[0], sides[1]) && eq(sides[2], sides[3])) || (eq(sides[1], sides[2]) && eq(sides[3], sides[0]));
      return pairs === 2 ? (even ? "rhombus" : "parallelogram") : pairs === 1 ? "trapezoid" : kiteSides ? "kite" : "quadrilateral";
    }
    return Math.abs(sides[0] - sides[1]) < 1e-6 * sides[0] ? "square" : "rectangle";
  }
  if (ring.length === 5 || ring.length === 6) {
    const cx = ring.reduce((n, q) => n + q.x, 0) / ring.length,
      cy = ring.reduce((n, q) => n + q.y, 0) / ring.length;
    const step = (i: number) => {
      const a = Math.atan2(ring[(i + 1) % ring.length].y - cy, ring[(i + 1) % ring.length].x - cx) - Math.atan2(ring[i].y - cy, ring[i].x - cx);
      return Math.abs((((a * 180) / Math.PI + 540) % 360) - 180);
    };
    if (ring.length === 5 && ring.every((_, i) => Math.abs(step(i) - 144) < 2)) return "star";
    return ring.length === 5 ? "pentagon" : "hexagon";
  }
  if (ring.length === 7 || ring.length === 8) {
    const sides = ring.map((q, i) => Math.hypot(ring[(i + 1) % ring.length].x - q.x, ring[(i + 1) % ring.length].y - q.y));
    if (Math.max(...sides) - Math.min(...sides) < 0.01 * Math.max(...sides)) return ring.length === 7 ? "heptagon" : "octagon";
  }
  if (ring.length >= 8 && !convexRing(ring)) return "heart";
  if (ring.length === 28) {
    // Four quarter circles of seven points each, joined by straight sides.
    const quarters = [0, 7, 14, 21].map((i) => ring.slice(i, i + 7));
    // Each quarter turns exactly 90 degrees: its chord is radius times root 2, where the
    // radius is the circle through its ends and middle. A circle cut into 28 points fails this.
    const radius = (g: V[]) => {
      const [a, m, b] = [g[0], g[3], g[6]];
      const ab = Math.hypot(b.x - a.x, b.y - a.y),
        am = Math.hypot(m.x - a.x, m.y - a.y),
        mb = Math.hypot(b.x - m.x, b.y - m.y);
      const area2 = Math.abs((m.x - a.x) * (b.y - a.y) - (m.y - a.y) * (b.x - a.x));
      return { r: (ab * am * mb) / (2 * area2), chord: ab };
    };
    const rs = quarters.map(radius);
    const quarterTurns = rs.every(({ r, chord }) => Math.abs(chord - r * Math.SQRT2) < 1e-6 * r);
    const radii = rs.map(({ r }) => r);
    if (quarters.every(onCircle) && quarterTurns && Math.max(...radii) - Math.min(...radii) < 1e-6 * Math.max(...radii)) return "rounded box";
  }
  if (ring.length >= 9) {
    // Straight sides stand out as segments far longer than the curved runs.
    const seg = ring.map((q, i) => Math.hypot(ring[(i + 1) % ring.length].x - q.x, ring[(i + 1) % ring.length].y - q.y));
    const median = [...seg].sort((a, b) => a - b)[seg.length >> 1];
    const long = seg.filter((l) => l > median * 4).length;
    if (long === 1) return "semicircle";
    if (long === 2) return "sector";
    if (long === 4) return "rounded box";
  }
  if (ring.length >= 8) {
    const cx = ring.reduce((n, q) => n + q.x, 0) / ring.length,
      cy = ring.reduce((n, q) => n + q.y, 0) / ring.length;
    const radii = ring.map((q) => Math.hypot(q.x - cx, q.y - cy));
    return Math.max(...radii) - Math.min(...radii) < 1e-6 * Math.max(...radii) ? "circle" : "ellipse";
  }
  return "other";
}

type Case = { name: string; make: (r: Rng) => Point[]; accept: string[] };
const triangles = ["triangle", "right triangle"];
const positives: Case[] = [
  { name: "line", make: line, accept: ["line"] },
  { name: "ellipse", make: (r) => oval(r, false), accept: ["ellipse"] },
  { name: "circle", make: (r) => oval(r, true), accept: ["circle"] },
  { name: "rectangle", make: (r) => rectangle(r, false), accept: ["rectangle"] },
  { name: "square", make: (r) => rectangle(r, true), accept: ["square"] },
  { name: "triangle, equilateral", make: (r) => triangle(r, "equilateral"), accept: triangles },
  { name: "triangle, isosceles", make: (r) => triangle(r, "isosceles"), accept: triangles },
  { name: "triangle, right-angled", make: (r) => triangle(r, "right"), accept: ["right triangle"] },
  { name: "triangle, scalene", make: (r) => triangle(r, "scalene"), accept: triangles },
];
/**
 * Shapes the recogniser learned later. Floors sit a little under the rates
 * measured when it did (diamond 52%, parallelogram 36%, trapezoid 44%,
 * pentagon 89%, hexagon 85%, star 99%, arrow and arc 100%).
 * Precision matters more than recall here: a shape left freehand can be drawn
 * again, but a wrong snap changes the ink. `floor` is the least share that
 * must snap right; at most 6% of any class may snap to the wrong kind.
 */
const more: (Case & { floor: number })[] = [
  { name: "diamond", floor: 0.45, make: (r) => quad(r, "rhombus"), accept: ["rhombus", "parallelogram"] },
  { name: "parallelogram", floor: 0.3, make: (r) => quad(r, "parallelogram"), accept: ["parallelogram", "rhombus"] },
  { name: "trapezoid", floor: 0.35, make: (r) => quad(r, "trapezoid"), accept: ["trapezoid"] },
  { name: "pentagon", floor: 0.8, make: (r) => regular(r, 5), accept: ["pentagon"] },
  { name: "hexagon", floor: 0.75, make: (r) => regular(r, 6), accept: ["hexagon"] },
  { name: "star", floor: 0.95, make: star, accept: ["star"] },
  { name: "arrow", floor: 0.95, make: arrowStroke, accept: ["arrow"] },
  { name: "arc", floor: 0.95, make: arc, accept: ["arc"] },
];
/** Shapes added with 0.10: floors sit a little under the measured rates. */
// Floors sit just under the measured rates (seed 2468): they guard against
// regressions, not targets. Precision comes first, so a shape the detectors are
// unsure of stays freehand rather than snapping to something else.
const evenMore: (Case & { floor: number; tolerate?: string[] })[] = [
  { name: "double arrow", floor: 0.95, make: doubleArrow, accept: ["double arrow"] },
  { name: "curved arrow", floor: 0.95, make: curvedArrow, accept: ["curved arrow"] },
  { name: "angle", floor: 0.95, make: angleArms, accept: ["angle"] },
  { name: "parabola", floor: 0.95, make: parabola, accept: ["parabola", "arc"] },
  { name: "semicircle", floor: 0.3, make: semicircle, accept: ["semicircle"] },
  // A narrow slice (45 degrees) has an arc only 8% of its radius off straight:
  // a triangle is a near miss (Samsung Notes snaps sectors to triangles too).
  { name: "sector", floor: 0.3, make: sector, accept: ["sector"], tolerate: ["triangle"] },
  // The corpus draws rectangles with rounded corners too, and near-square boxes
  // with round corners are circles to the eye (Samsung Notes snaps them to an
  // ellipse): sharp boxes and ovals are tolerated, other kinds are wrong.
  { name: "rounded box", floor: 0.6, make: roundedBox, accept: ["rounded box"], tolerate: ["rectangle", "square", "circle", "ellipse"] },
  // An even octagon is too like a circle to tell apart reliably (Samsung Notes
  // snaps it to a circle too): an oval is tolerated, any other kind is wrong.
  // The floor only proves octagons are ever found; the wrong-snap cap is the guard.
  { name: "octagon", floor: 0.03, make: (r) => regular(r, 8), accept: ["octagon"], tolerate: ["circle", "ellipse"] },
  { name: "kite", floor: 0.3, make: kite, accept: ["kite", "rhombus"] },
  { name: "heart", floor: 0.35, make: heart, accept: ["heart"] },
  // Graphs of y = x² as really drawn (0.11): appended last, so the cases above keep their seeds.
  { name: "parabola, uneven arms", floor: 0.9, make: graphParabola, accept: ["parabola", "arc"], tolerate: ["smoothed"] },
  // Sine waves (0.12), appended last for the same reason. One drawn small or
  // flat stays freehand or smoothed, like handwriting (86.5% measured, none wrong).
  { name: "sine wave", floor: 0.8, make: sineWave, accept: ["sine"], tolerate: ["smoothed"] },
];
const negatives: Case[] = [
  { name: "cursive e", make: (r) => cursive(r, "e"), accept: ["freehand"] },
  { name: "cursive l", make: (r) => cursive(r, "l"), accept: ["freehand"] },
  { name: "cursive ee / le", make: (r) => cursive(r, r.chance(0.5) ? "ee" : "le"), accept: ["freehand"] },
  { name: "cursive m", make: cursiveM, accept: ["freehand"] },
  { name: "zigzag", make: zigzag, accept: ["freehand"] },
  // Long smooth curves are redrawn as a spline that stays on the ink (auto-fix
  // smooths graphs); that is not a snap to another shape, so it counts as kept.
  { name: "spiral", make: spiral, accept: ["freehand", "smoothed"] },
  // An S is a sine wave of 0.8 to 1.5 periods: since 0.12 most snap to one, which is right.
  { name: "S-curve", make: sCurve, accept: ["freehand", "smoothed", "sine"] },
  { name: "bowed quadrilateral", make: blob, accept: ["freehand"] },
  { name: "scribble", make: scribble, accept: ["freehand"] },
  { name: "figure eight", make: figureEight, accept: ["freehand"] },
];

const SAMPLES = 200;

function measure(cases: Case[], seed: number) {
  return cases.map((c, n) => {
    const r = prng(seed + n * 7919);
    const seen: Record<string, number> = {};
    let ok = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const input = c.make(r);
      const kind = kindOf(input, shapePoints("auto", input));
      seen[kind] = (seen[kind] ?? 0) + 1;
      if (c.accept.includes(kind)) ok++;
    }
    return { name: c.name, rate: ok / SAMPLES, seen };
  });
}

function report(title: string, rows: ReturnType<typeof measure>) {
  const lines = rows.map((r) => {
    const seen = Object.entries(r.seen).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
    return `  ${r.name.padEnd(24)} ${(r.rate * 100).toFixed(1).padStart(5)}%   ${seen}`;
  });
  console.log(`${title}\n${lines.join("\n")}`);
}

const mean = (rows: { rate: number }[]) => rows.reduce((n, r) => n + r.rate, 0) / rows.length;

test("sloppy shapes are recognised as what they are (corpus)", () => {
  const rows = measure(positives, 1234);
  report("positives: share recognised as the right kind", rows);
  assert.ok(mean(rows) >= 0.95, `mean ${mean(rows)}`);
  for (const row of rows) assert.ok(row.rate >= 0.9, `${row.name}: ${row.rate}`);
});

test("diamonds, parallelograms, trapezoids, polygons, stars, arrows and arcs snap right or not at all (corpus)", () => {
  const rows = measure(more, 4321);
  report("more shapes: share recognised as the right kind", rows);
  more.forEach((c, i) => {
    const row = rows[i];
    const wrong = SAMPLES * (1 - row.rate) - (row.seen.freehand ?? 0);
    assert.ok(row.rate >= c.floor, `${row.name}: ${row.rate} < ${c.floor}`);
    assert.ok(wrong <= SAMPLES * 0.06, `${row.name}: ${wrong} wrong snaps`);
  });
});

test("arrows both ways, curved arrows, angles, parabolas, semicircles, sectors, rounded boxes, octagons, kites and hearts (corpus)", () => {
  const rows = measure(evenMore, 2468);
  report("even more shapes: share recognised as the right kind", rows);
  evenMore.forEach((c, i) => {
    const row = rows[i];
    const tolerated = (c.tolerate ?? []).reduce((n, k) => n + (row.seen[k] ?? 0), 0);
    const wrong = SAMPLES * (1 - row.rate) - (row.seen.freehand ?? 0) - tolerated;
    assert.ok(row.rate >= c.floor, `${row.name}: ${row.rate} < ${c.floor}`);
    assert.ok(wrong <= SAMPLES * 0.06, `${row.name}: ${wrong} wrong snaps`);
  });
});

test("scribbles and handwriting stay freehand (corpus)", () => {
  const rows = measure(negatives, 98765);
  report("negatives: share left freehand", rows);
  assert.ok(1 - mean(rows) <= 0.05, `false positives ${1 - mean(rows)}`);
  for (const row of rows) assert.ok(row.rate >= 0.9, `${row.name}: ${row.rate}`);
});

test("smoothed curves and snapped waves stay on the ink and lose the hand's tremor (corpus)", () => {
  const r = prng(4242);
  let smoothed = 0,
    waves = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const input = sCurve(r);
    const out = shapePoints("auto", input);
    const kind = kindOf(input, out);
    if (kind !== "smoothed" && kind !== "sine") continue;
    if (kind === "smoothed") smoothed++;
    else waves++;
    const reach = extentOf(input);
    // Every redrawn point lies within 4% of the curve's size of the ink. A wave
    // snapped to a sinusoid gives up the hand's slow wobble too: within 10%.
    const off = Math.max(...out.map((q) => Math.min(...input.slice(1).map((b, j) => segmentDistance(q, input[j], b)))));
    const limit = kind === "smoothed" ? 0.04 : 0.1;
    assert.ok(off <= reach * limit, `sample ${i} (${kind}): ${off.toFixed(1)} off the ink (size ${reach.toFixed(0)})`);
    // And it bends less from point to point than the hand did.
    assert.ok(wiggle(out) < wiggle(input), `sample ${i} (${kind}): not smoother`);
  }
  // Since 0.12 most S-curves big enough to tidy snap to a sine wave (83 of 200
  // on this seed) and fewer are smoothed (13; 44 before).
  assert.ok(smoothed >= 10, `only ${smoothed} S-curves smoothed`);
  assert.ok(waves >= 70, `only ${waves} S-curves snapped to a sine wave`);
});

function segmentDistance(q: V, a: V, b: V) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l)) : 0;
  return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
}

/** Mean squared change of direction between evenly spaced samples. */
function wiggle(p: V[]) {
  const even = evenly(p, 80);
  let sum = 0;
  for (let i = 2; i < even.length; i++) {
    const a = Math.atan2(even[i - 1].y - even[i - 2].y, even[i - 1].x - even[i - 2].x),
      b = Math.atan2(even[i].y - even[i - 1].y, even[i].x - even[i - 1].x);
    const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    sum += d * d;
  }
  return sum / (even.length - 2);
}

function evenly(p: V[], count: number): V[] {
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  const total = cum[cum.length - 1];
  const out: V[] = [];
  let j = 1;
  for (let k = 0; k < count; k++) {
    const target = (total * k) / (count - 1);
    while (j < p.length - 1 && cum[j] < target) j++;
    const t = cum[j] > cum[j - 1] ? Math.min(1, (target - cum[j - 1]) / (cum[j] - cum[j - 1])) : 0;
    out.push({ x: p[j - 1].x + (p[j].x - p[j - 1].x) * t, y: p[j - 1].y + (p[j].y - p[j - 1].y) * t });
  }
  return out;
}
