import { clamp, distance as deviation } from "./geometry";
import { evenSamples, sampleSpline, smoothest } from "./spline";
import { PAGE_HEIGHT as height, PAGE_WIDTH as width, type Point } from "./types";

export type Shape =
  "auto" | "line" | "arrow" | "ellipse" | "rectangle" | "triangle";

type Vec = { x: number; y: number };

function point(x: number, y: number): Point {
  return {
    x: clamp(x, width),
    y: clamp(y, height),
    p: 0.5,
  };
}

function distance(a: Vec, b: Vec) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** An ellipse centred on (cx, cy), turned by `angle`, closed. */
function oval(cx: number, cy: number, rx: number, ry: number, angle = 0) {
  // Keep chord error below half a page unit and include all four extrema.
  const count =
    4 * Math.max(4, Math.ceil((Math.PI / 4) * Math.sqrt(Math.max(rx, ry))));
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const points = Array.from({ length: count }, (_, i) => {
    const t = (i * 2 * Math.PI) / count;
    const u = rx * Math.cos(t),
      v = ry * Math.sin(t);
    return point(cx + u * c - v * s, cy + u * s + v * c);
  });
  return [...points, points[0]];
}

function ellipse(a: Point, b: Point) {
  return oval(
    (a.x + b.x) / 2,
    (a.y + b.y) / 2,
    Math.abs(b.x - a.x) / 2,
    Math.abs(b.y - a.y) / 2,
  );
}

/** A shaft from a to b with a head `head` units long (at most 0.3 of the shaft). */
function arrow(a: Point, b: Point, head = 22) {
  const scale = Math.min(0.3, head / distance(a, b));
  const dx = (a.x - b.x) * scale,
    dy = (a.y - b.y) * scale;
  const wing = (side: number) =>
    point(b.x + dx - side * dy, b.y + dy + side * dx);
  return [a, b, wing(0.48), b, wing(-0.48)];
}

// --- measuring a gesture ------------------------------------------------------

function lengthOf(path: readonly Vec[]) {
  let n = 0;
  for (let i = 1; i < path.length; i++) n += distance(path[i - 1], path[i]);
  return n;
}

/** `count` points evenly spaced along the path, both ends included. */
function resample(path: readonly Vec[], count: number): Vec[] {
  const total = lengthOf(path);
  const out: Vec[] = [{ x: path[0].x, y: path[0].y }];
  const step = total / (count - 1);
  let i = 1,
    walked = 0,
    from: Vec = path[0];
  for (let k = 1; k < count - 1; k++) {
    const target = k * step;
    for (;;) {
      const d = distance(from, path[i]);
      if (walked + d >= target || i === path.length - 1) {
        const t = d ? (target - walked) / d : 0;
        from = {
          x: from.x + (path[i].x - from.x) * t,
          y: from.y + (path[i].y - from.y) * t,
        };
        walked = target;
        break;
      }
      walked += d;
      from = path[i++];
    }
    out.push(from);
  }
  const end = path[path.length - 1];
  out.push({ x: end.x, y: end.y });
  return out;
}

/** The principal axis of a point cloud and the extent along it and across. */
function frame(points: readonly Vec[]) {
  let mx = 0,
    my = 0;
  for (const q of points) {
    mx += q.x;
    my += q.y;
  }
  mx /= points.length;
  my /= points.length;
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const q of points) {
    xx += (q.x - mx) ** 2;
    xy += (q.x - mx) * (q.y - my);
    yy += (q.y - my) ** 2;
  }
  return { mx, my, angle: Math.atan2(2 * xy, xx - yy) / 2 };
}

/** Extents of points in a frame turned by `angle` (u along, v across). */
function spans(points: readonly Vec[], angle: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  let u0 = Infinity,
    u1 = -Infinity,
    v0 = Infinity,
    v1 = -Infinity;
  for (const q of points) {
    const u = q.x * c + q.y * s,
      v = -q.x * s + q.y * c;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  // Centre back in page coordinates.
  const cu = (u0 + u1) / 2,
    cv = (v0 + v1) / 2;
  return {
    w: u1 - u0,
    h: v1 - v0,
    cx: cu * c - cv * s,
    cy: cu * s + cv * c,
  };
}

/** Within `tolerance` radians of a multiple of `period`: the offset, else 0. */
function nearAxis(angle: number, period: number, tolerance: number) {
  const off = angle - Math.round(angle / period) * period;
  return Math.abs(off) <= tolerance ? off : undefined;
}

// --- candidate fits -------------------------------------------------------------

/** Solve a small dense linear system by Gaussian elimination. */
function solve(m: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return undefined;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / m[col][col];
      for (let k = col; k < n; k++) m[r][k] -= f * m[col][k];
      b[r] -= f * b[col];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

/**
 * Least-squares ellipse aligned with the principal axes, and the RMS distance
 * of the loop from it. A gap in the loop does not bias the fit, unlike extents.
 */
function fitEllipse(loop: readonly Vec[], mx: number, my: number, angle: number, size: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const rows = loop.map((q) => {
    const x = q.x - mx,
      y = q.y - my;
    return [(x * c + y * s) / size, (-x * s + y * c) / size];
  });
  const m = [0, 1, 2, 3].map(() => [0, 0, 0, 0]),
    b = [0, 0, 0, 0];
  for (const [u, v] of rows) {
    const f = [u * u, v * v, u, v];
    for (let i = 0; i < 4; i++) {
      b[i] += f[i];
      for (let j = 0; j < 4; j++) m[i][j] += f[i] * f[j];
    }
  }
  const x = solve(m, b);
  if (!x || x[0] <= 0 || x[1] <= 0) return { error: Infinity, ratio: 0 };
  const [A, B, C, D] = x;
  const u0 = -C / (2 * A),
    v0 = -D / (2 * B);
  const k = 1 + A * u0 * u0 + B * v0 * v0;
  if (k <= 0) return { error: Infinity, ratio: 0 };
  const a = Math.sqrt(k / A),
    bb = Math.sqrt(k / B);
  let sum = 0;
  for (const [u, v] of rows) {
    const du = u - u0,
      dv = v - v0;
    const rho = Math.hypot(du / a, dv / bb);
    const d = rho ? (Math.abs(rho - 1) * Math.hypot(du, dv)) / rho : Math.min(a, bb);
    sum += d * d;
  }
  return {
    error: Math.sqrt(sum / rows.length),
    ratio: Math.min(a, bb) / Math.max(a, bb),
  };
}

/** cost[i][j]: squared distance of the samples between i and j from chord ij. */
function chordCosts(loop: readonly Vec[]): Float64Array[] {
  const n = loop.length;
  const cost: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const row = new Float64Array(n);
    for (let span = 2; span < n; span++) {
      const j = (i + span) % n;
      let sum = 0;
      for (let m = 1; m < span; m++) {
        const d = deviation(loop[(i + m) % n] as Point, loop[i] as Point, loop[j] as Point);
        sum += d * d;
      }
      row[j] = sum;
    }
    cost.push(row);
  }
  return cost;
}

/**
 * The best polygon with `k` corners on a closed loop: corners are chosen among
 * the samples by dynamic programming to minimise squared distance to the sides.
 */
function bestPolygon(cost: readonly Float64Array[], k: number): number[] {
  const n = cost.length;
  let best = Infinity,
    corners: number[] = [];
  // Rotations of the same polygon repeat; any one start per side is enough.
  for (let start = 0; start < Math.ceil(n / k) + 1; start++) {
    // f[c][j]: best cost of c sides from `start` to offset j.
    const f = Array.from({ length: k }, () => new Float64Array(n).fill(Infinity));
    const from = Array.from({ length: k }, () => new Int32Array(n).fill(-1));
    for (let j = 2; j < n; j++) f[1][j] = cost[start][(start + j) % n];
    for (let c = 2; c < k; c++)
      for (let j = 2 * c; j < n; j++)
        for (let i = 2 * (c - 1); i <= j - 2; i++) {
          const v = f[c - 1][i] + cost[(start + i) % n][(start + j) % n];
          if (v < f[c][j]) {
            f[c][j] = v;
            from[c][j] = i;
          }
        }
    for (let j = 2 * (k - 1); j <= n - 2; j++) {
      const v = f[k - 1][j] + cost[(start + j) % n][start];
      if (v < best) {
        best = v;
        const offsets = [j];
        for (let c = k - 1; c > 1; c--) offsets.push(from[c][offsets[offsets.length - 1]]);
        offsets.push(0);
        corners = offsets.reverse().map((o) => (start + o) % n);
      }
    }
  }
  return corners;
}

/**
 * Sharpen corners found on the stroke: fit a line to the middle of each side
 * and intersect neighbours, so rounded or overshot corners land where the
 * sides meet. Returns the vertices and the RMS distance of the loop from them.
 */
function sharpen(loop: readonly Vec[], corners: number[], size: number) {
  const n = loop.length,
    k = corners.length;
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const q of loop) {
    box.left = Math.min(box.left, q.x);
    box.right = Math.max(box.right, q.x);
    box.top = Math.min(box.top, q.y);
    box.bottom = Math.max(box.bottom, q.y);
  }
  const sides = corners.map((a, i) => {
    const b = corners[(i + 1) % k];
    const span = (b - a + n) % n;
    const trim = Math.floor(span * 0.2);
    const pts: Vec[] = [];
    for (let m = trim; m <= span - trim; m++) pts.push(loop[(a + m) % n]);
    const f = frame(pts);
    return { x: f.mx, y: f.my, dx: Math.cos(f.angle), dy: Math.sin(f.angle) };
  });
  const vertices = corners.map((index, i) => {
    const p = sides[(i + k - 1) % k],
      q = sides[i];
    const det = p.dx * q.dy - p.dy * q.dx;
    const fallback = loop[index];
    if (Math.abs(det) < 1e-9) return fallback;
    const t = ((q.x - p.x) * q.dy - (q.y - p.y) * q.dx) / det;
    const v = { x: p.x + p.dx * t, y: p.y + p.dy * t };
    // Nearly parallel neighbours can meet far outside the drawing: pull the
    // corner back towards the drawn one until it is near the ink.
    const margin = size * 0.25;
    let reach = 1;
    const limit = (from: number, to: number, lo: number, hi: number) => {
      if (to < lo) reach = Math.min(reach, (lo - from) / (to - from));
      if (to > hi) reach = Math.min(reach, (hi - from) / (to - from));
    };
    limit(fallback.x, v.x, box.left - margin, box.right + margin);
    limit(fallback.y, v.y, box.top - margin, box.bottom + margin);
    return {
      x: fallback.x + (v.x - fallback.x) * reach,
      y: fallback.y + (v.y - fallback.y) * reach,
    };
  });
  let sum = 0,
    worst = 0;
  for (let i = 0; i < k; i++) {
    const a = corners[i],
      span = (corners[(i + 1) % k] - a + n) % n;
    let side = 0;
    for (let m = 0; m <= span; m++) {
      const q = loop[(a + m) % n];
      let d = Infinity;
      for (let j = 0; j < k; j++)
        d = Math.min(d, deviation(q as Point, vertices[j] as Point, vertices[(j + 1) % k] as Point));
      if (m < span) sum += d * d;
      side += d * d;
    }
    worst = Math.max(worst, Math.sqrt(side / (span + 1)));
  }
  return { vertices, error: Math.sqrt(sum / n), worst };
}

/**
 * How far the sides bulge: the least-squares sagitta of each side about its
 * chord, as a share of the longest side so short sides are not penalised.
 */
function bowOf(loop: readonly Vec[], corners: number[], own = false) {
  const n = loop.length,
    k = corners.length;
  let most = 0,
    longest = 0;
  const sags: [number, number][] = [];
  for (let i = 0; i < k; i++) {
    const a = corners[i],
      span = (corners[(i + 1) % k] - a + n) % n;
    const p = loop[a],
      q = loop[(a + span) % n];
    const l = distance(p, q) || 1;
    longest = Math.max(longest, l);
    let num = 0,
      den = 0;
    for (let m = 1; m < span; m++) {
      const r = loop[(a + m) % n];
      const off = ((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / l;
      const t = m / span,
        basis = 4 * t * (1 - t);
      num += off * basis;
      den += basis * basis;
    }
    if (den) most = Math.max(most, Math.abs(num / den));
    if (den) sags.push([Math.abs(num / den), l]);
  }
  // `own`: the worst side against its own length, ignoring stubs.
  if (own) return Math.max(0, ...sags.filter(([, l]) => l > longest * 0.3).map(([sag, l]) => sag / l));
  return most / (longest || 1);
}

/** The sharpest turn over a short window of an evenly sampled closed loop. */
function sharpest(loop: readonly Vec[]) {
  const n = loop.length;
  let most = 0;
  for (let i = 0; i < n; i++) {
    const a = loop[(i + n - 2) % n],
      b = loop[i],
      c = loop[(i + 2) % n];
    const d =
      Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    most = Math.max(most, Math.abs(((d + 3 * Math.PI) % (2 * Math.PI)) - Math.PI));
  }
  return most;
}

/**
 * How much of a closed loop's turning happens at its `k` sharpest places
 * (directions measured over three samples, so jitter does not count). A
 * polygon turns at its corners; an oval turns everywhere. Measured on the
 * corpus: circles 0.66 median, octagons 0.78, rectangles 0.82.
 */
function peakiness(loop: readonly Vec[], k: number) {
  const n = loop.length;
  const dir = (i: number) => Math.atan2(loop[(i + 3) % n].y - loop[i % n].y, loop[(i + 3) % n].x - loop[i % n].x);
  const t = loop.map((_, i) => Math.abs(turnBetween(dir((i + n - 1) % n), dir(i))));
  const total = t.reduce((a, b) => a + b, 0) || 1;
  const used = new Uint8Array(n);
  let sum = 0;
  for (let m = 0; m < k; m++) {
    let best = -1,
      at = -1;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      let w = 0;
      for (let j = -2; j <= 2; j++) w += t[(i + j + n) % n];
      if (w > best) (best = w), (at = i);
    }
    if (at < 0) break;
    sum += best;
    for (let j = -4; j <= 4; j++) used[(at + j + n) % n] = 1;
  }
  return sum / total;
}

/** The sharpest turn of a clean ellipse with this axis ratio, sampled alike. */
function ellipseSharpest(ratio: number, count: number) {
  const dense = Array.from({ length: 721 }, (_, i) => {
    const t = (i * Math.PI) / 360;
    return { x: Math.cos(t), y: ratio * Math.sin(t) };
  });
  return sharpest(resample(dense, count + 1).slice(0, count));
}

function convex(v: readonly Vec[]) {
  let sign = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i],
      b = v[(i + 1) % v.length],
      c = v[(i + 2) % v.length];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
  }
  return true;
}

function anglesOf(v: readonly Vec[]) {
  return v.map((q, i) => {
    const a = v[(i + v.length - 1) % v.length],
      b = v[(i + 1) % v.length];
    const d =
      Math.atan2(a.y - q.y, a.x - q.x) - Math.atan2(b.y - q.y, b.x - q.x);
    return Math.abs(((d + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  });
}

// --- recognition -------------------------------------------------------------

const DEGREE = Math.PI / 180;

/** A nearly straight stroke becomes its two end points. */
function straight(path: Point[], length: number): Point[] | undefined {
  const start = path[0],
    end = path[path.length - 1];
  const gap = distance(start, end);
  if (gap < 20) return undefined;
  // Measure along a resampled copy so sensor jitter does not add length.
  const even = resample(path, 32);
  if (lengthOf(even) > gap * 1.15 || length > gap * 2) return undefined;
  let worst = 0,
    sum = 0;
  for (const q of even) {
    const d = deviation(q as Point, start, end);
    worst = Math.max(worst, d);
    sum += d * d;
  }
  if (worst > Math.max(2, gap * 0.065) || Math.sqrt(sum / even.length) > gap * 0.035)
    return undefined;
  return shapePoints("line", path);
}

/**
 * The part of the stroke that goes once round: winding about the centroid is
 * cut at a full turn. Returns undefined for open, retraced or knotted strokes.
 */
function closedLoop(path: Point[], length: number) {
  const dense = resample(path, 256);
  let cx = 0,
    cy = 0;
  for (const q of dense) {
    cx += q.x;
    cy += q.y;
  }
  cx /= dense.length;
  cy /= dense.length;
  let turned = 0,
    last = Math.atan2(dense[0].y - cy, dense[0].x - cx),
    cut = dense.length - 1;
  for (let i = 1; i < dense.length; i++) {
    const a = Math.atan2(dense[i].y - cy, dense[i].x - cx);
    let d = a - last;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    turned += d;
    last = a;
    if (Math.abs(turned) >= 2 * Math.PI) {
      cut = i;
      break;
    }
  }
  const kept = (length * cut) / (dense.length - 1);
  // An overshoot past the start is fine; a second lap is not.
  if (length - kept > kept * 0.2) return undefined;
  const ring = dense.slice(0, cut + 1);
  const gap = distance(ring[0], ring[ring.length - 1]);
  if (cut === dense.length - 1) {
    const a = Math.atan2(ring[0].y - cy, ring[0].x - cx);
    let d = a - last;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(turned + d) < 1.5 * Math.PI) return undefined;
  }
  return { ring, kept, gap };
}

/** Original samples drawn before the cut, for extents that match the ink. */
function within(path: Point[], kept: number) {
  const out = [path[0]];
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    walked += distance(path[i - 1], path[i]);
    if (walked > kept + 1e-6) break;
    out.push(path[i]);
  }
  return out;
}

// --- smooth open curves: graphs and waves ------------------------------------

/** Whether two segments ab and cd cross (touching ends do not count). */
function crosses(a: Vec, b: Vec, c: Vec, d: Vec) {
  const side = (p: Vec, q: Vec, r: Vec) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(c, d, a),
    d2 = side(c, d, b),
    d3 = side(a, b, c),
    d4 = side(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * A long open stroke that bends without corners or loops, such as a graph of
 * y = sin x or a cubic drawn over axes, redrawn as the smoothest cubic spline
 * that stays within a hair of the ink. Corners (zigzags, the cusps of cursive
 * m and n) and loops (cursive e and l) leave the stroke as drawn, and so does
 * anything shorter than three auto-fix minimums, so handwriting is safe. Even
 * a wrong guess only irons out the hand's tremor: the curve does not move.
 */
function smoothCurve(path: Point[], length: number, reach: number): Point[] | undefined {
  if (reach < AUTO_SHAPE_MIN * 3 || length < reach * 1.15) return undefined;
  // A graph is open: a stroke that comes back to its start is a loop, not a curve.
  if (distance(path[0], path[path.length - 1]) < reach * 0.15) return undefined;
  const n = 160;
  const even = evenSamples(path, n);
  // Corners: the pen turns more than 45 degrees within 2% of the stroke's length.
  const k = 3;
  for (let i = k; i < n - k; i++) {
    const a = Math.atan2(even[i].y - even[i - k].y, even[i].x - even[i - k].x),
      b = Math.atan2(even[i + k].y - even[i].y, even[i + k].x - even[i].x);
    if (Math.abs(turnBetween(a, b)) > 45 * DEGREE) return undefined;
  }
  // Loops: any two non-adjacent pieces of a coarser copy cross.
  const coarse = resample(path, 64);
  for (let i = 0; i < coarse.length - 1; i++)
    for (let j = i + 2; j < coarse.length - 1; j++)
      if (crosses(coarse[i], coarse[i + 1], coarse[j], coarse[j + 1])) return undefined;
  const fit = smoothest(even, Math.max(0.6, reach * 0.008));
  if (!fit || fit.worst > reach * 0.04) return undefined;
  const count = Math.max(24, Math.min(400, Math.round(length / 4)));
  return sampleSpline(fit.control, count).map((q) => ({ ...point(q.x, q.y), p: Math.min(1, Math.max(0, q.p)) }));
}

// --- open strokes with corners: stars and arrows; open curves: arcs -----------

/** Ramer–Douglas–Peucker: the corners that keep a polyline within `eps`. */
function simplify(points: readonly Vec[], eps: number): Vec[] {
  return simplifyAt(points, eps).map((i) => points[i]);
}

/** The same, as indices into `points`. */
function simplifyAt(points: readonly Vec[], eps: number): number[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = 0,
      at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = deviation(points[i] as Point, points[a] as Point, points[b] as Point);
      if (d > worst) (worst = d), (at = i);
    }
    if (worst > eps) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: number[] = [];
  keep.forEach((k, i) => k && out.push(i));
  return out;
}

/** The signed turn from angle a to angle b, in (-π, π]. */
function turnBetween(a: number, b: number) {
  const d = (b - a) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d <= -Math.PI ? d + 2 * Math.PI : d;
}

function centre(v: readonly Vec[]) {
  return { x: v.reduce((n, q) => n + q.x, 0) / v.length, y: v.reduce((n, q) => n + q.y, 0) / v.length };
}

const STAR_STEP = (4 * Math.PI) / 5;

/**
 * A five-pointed star drawn in one stroke: five straight strokes whose ends
 * lie on a circle, each tip two along from the last, ending where it began.
 */
function star(path: Point[], size: number): Point[] | undefined {
  // A star's corners turn 144 degrees; drop the shallow bends a shaky hand adds.
  let v = simplify(resample(path, 160), size * 0.04);
  for (let changed = true; changed && v.length > 2; ) {
    const kept = v.filter((q, i) => {
      if (i === 0 || i === v.length - 1) return true;
      const a = v[i - 1],
        b = v[i + 1];
      return Math.abs(turnBetween(Math.atan2(q.y - a.y, q.x - a.x), Math.atan2(b.y - q.y, b.x - q.x))) >= 70 * DEGREE;
    });
    changed = kept.length !== v.length;
    v = kept;
  }
  if (v.length !== 6 || distance(v[0], v[5]) > size * 0.15) return undefined;
  const tips = v.slice(0, 5);
  const c = centre(tips);
  const radii = tips.map((q) => distance(q, c));
  const r = radii.reduce((n, d) => n + d, 0) / 5;
  if (radii.some((d) => Math.abs(d - r) > r * 0.2)) return undefined;
  const at = (q: Vec) => Math.atan2(q.y - c.y, q.x - c.x);
  let sign = 0;
  for (let i = 0; i < 5; i++) {
    const d = turnBetween(at(tips[i]), at(tips[(i + 1) % 5]));
    if (Math.abs(Math.abs(d) - STAR_STEP) > 20 * DEGREE) return undefined;
    if (sign && Math.sign(d) !== sign) return undefined;
    sign = Math.sign(d);
  }
  // Point a tip straight up when one nearly is (tips are 72 degrees apart).
  let phase = at(tips[0]);
  const up = nearAxis(phase + Math.PI / 2, (2 * Math.PI) / 5, 8 * DEGREE);
  if (up !== undefined) phase -= up;
  const out = Array.from({ length: 5 }, (_, i) =>
    point(c.x + r * Math.cos(phase + sign * i * STAR_STEP), c.y + r * Math.sin(phase + sign * i * STAR_STEP)),
  );
  return [...out, out[0]];
}

/** Shaft, one barb, back to the tip, the other barb: an arrow in one stroke. */
function arrowShape(path: Point[], size: number): Point[] | undefined {
  const v = simplify(resample(path, 160), size * 0.035);
  if (v.length !== 5) return undefined;
  const [tail, tip, b1, back, b2] = v;
  const shaft = distance(tail, tip);
  const head = (distance(tip, b1) + distance(back, b2)) / 2;
  if (head > shaft * 0.6 || distance(tip, back) > head * 0.35) return undefined;
  const ux = (tail.x - tip.x) / shaft,
    uy = (tail.y - tip.y) / shaft;
  // Each barb: its angle from the shaft and which side of the shaft it is on.
  const barb = (b: Vec, from: Vec) => {
    const dx = b.x - from.x,
      dy = b.y - from.y,
      l = Math.hypot(dx, dy) || 1;
    const cos = Math.max(-1, Math.min(1, (dx * ux + dy * uy) / l));
    return { angle: Math.acos(cos), side: Math.sign(ux * dy - uy * dx) };
  };
  const one = barb(b1, tip),
    two = barb(b2, back);
  if (one.side === two.side) return undefined;
  if ([one, two].some((s) => s.angle < 10 * DEGREE || s.angle > 75 * DEGREE)) return undefined;
  const spread = (one.angle + two.angle) / 2;
  return arrow(point(tail.x, tail.y), point(tip.x, tip.y), head * Math.cos(spread));
}

/** An open curve of constant curvature, turning 30 to 300 degrees, becomes a circular arc. */
function arcShape(path: Point[], size: number): Point[] | undefined {
  const fit = fitArc(path, size);
  return fit && arcPoints(fit);
}

type ArcFit = { c: Vec; r: number; start: number; sweep: number };

/** A circular arc through the stroke, if it is one: centre, radius, start angle and signed sweep. */
function fitArc(path: readonly Vec[], size: number, slack = 1): ArcFit | undefined {
  const even = resample(path, 64);
  const m = centre(even);
  // Algebraic circle fit about the mean: u² + v² + Du + Ev + F = 0.
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
    B = [0, 0, 0];
  for (const q of even) {
    const u = q.x - m.x,
      w = q.y - m.y,
      row = [u, w, 1],
      z = -(u * u + w * w);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j];
      B[i] += row[i] * z;
    }
  }
  const s = solve(A, B);
  if (!s) return undefined;
  const c = { x: m.x - s[0] / 2, y: m.y - s[1] / 2 };
  const r2 = (s[0] * s[0] + s[1] * s[1]) / 4 - s[2];
  if (!(r2 > 0)) return undefined;
  const r = Math.sqrt(r2);
  if (r > size * 4) return undefined;
  let sum = 0,
    worst = 0;
  for (const q of even) {
    const d = Math.abs(distance(q, c) - r);
    sum += d * d;
    worst = Math.max(worst, d);
  }
  const scale = Math.min(r, size);
  if (Math.sqrt(sum / even.length) > scale * 0.025 * slack || worst > scale * 0.07 * slack) return undefined;
  // It must turn one way only, and neither barely nor nearly all the way round.
  const at = (q: Vec) => Math.atan2(q.y - c.y, q.x - c.x);
  let sweep = 0,
    sign = 0;
  for (let i = 1; i < even.length; i++) {
    const d = turnBetween(at(even[i - 1]), at(even[i]));
    if (Math.abs(d) > 2 * DEGREE) {
      if (sign && Math.sign(d) !== sign) return undefined;
      sign = Math.sign(d);
    }
    sweep += d;
  }
  if (Math.abs(sweep) < 30 * DEGREE || Math.abs(sweep) > 300 * DEGREE) return undefined;
  // The ink must be as long as the arc: a corner can hide in a loose fit.
  const drawn = lengthOf(even);
  if (Math.abs(Math.abs(sweep) * r - drawn) > drawn * 0.15) return undefined;
  return { c, r, start: at(even[0]), sweep };
}

/** Points along an arc every 4 degrees, both ends included. */
function arcPoints({ c, r, start, sweep }: ArcFit): Point[] {
  const count = Math.max(8, Math.ceil(Math.abs(sweep) / (4 * DEGREE))) + 1;
  return Array.from({ length: count }, (_, i) => {
    const a = start + (sweep * i) / (count - 1);
    return point(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
  });
}

/** The signed sweep from angle `from` to angle `to`, going the way `sign` says. */
function sweepTo(from: number, to: number, sign: number) {
  const d = turnBetween(from, to);
  return Math.sign(d) === Math.sign(sign) || d === 0 ? d : d + Math.sign(sign) * 2 * Math.PI;
}

// --- arrows with heads at either end, angles and parabolas ----------------------

type Head = { at: number; length: number };

/**
 * An arrowhead drawn at the end of `even`: on to the tip, out to a barb, back
 * to the tip, out to the other barb. `idx` are the stroke's corners (RDP).
 */
function headAtEnd(even: readonly Vec[], idx: readonly number[]): Head | undefined {
  const n = idx.length;
  if (n < 5) return undefined;
  const [T, B1, T2, B2] = idx.slice(n - 4).map((i) => even[i]);
  const head = (distance(T, B1) + distance(T2, B2)) / 2;
  if (distance(T, T2) > head * 0.35) return undefined;
  const at = idx[n - 4];
  if (lengthOf(even.slice(0, at + 1)) < head * 1.6) return undefined;
  // The shaft's direction into the tip, from a head's length back along it.
  let back = at,
    walked = 0;
  while (back > 0 && walked < head) walked += distance(even[back - 1], even[back--]);
  const from = even[back],
    l = distance(from, T) || 1;
  const ux = (from.x - T.x) / l,
    uy = (from.y - T.y) / l;
  const barb = (b: Vec, o: Vec) => {
    const dx = b.x - o.x,
      dy = b.y - o.y,
      d = Math.hypot(dx, dy) || 1;
    return { angle: Math.acos(Math.max(-1, Math.min(1, (dx * ux + dy * uy) / d))), side: Math.sign(ux * dy - uy * dx) };
  };
  const one = barb(B1, T),
    two = barb(B2, T2);
  if (one.side === two.side) return undefined;
  if ([one, two].some((b) => b.angle < 10 * DEGREE || b.angle > 75 * DEGREE)) return undefined;
  return { at, length: head * Math.cos((one.angle + two.angle) / 2) };
}

/** The two wings of a head at `tip`, pointing away from `from`, as arrow() draws them. */
function wings(tip: Point, from: Vec, length: number): [Point, Point] {
  const d = distance(from, tip) || 1;
  const dx = ((from.x - tip.x) / d) * length,
    dy = ((from.y - tip.y) / d) * length;
  return [point(tip.x + dx - 0.48 * dy, tip.y + dy + 0.48 * dx), point(tip.x + dx + 0.48 * dy, tip.y + dy - 0.48 * dx)];
}

function farthest(points: readonly Vec[], a: Vec, b: Vec) {
  let worst = 0;
  for (const q of points) worst = Math.max(worst, deviation(q as Point, a as Point, b as Point));
  return worst;
}

/** Heads at one end or both, on a straight or a circular shaft. */
function arrows(path: Point[], size: number): Point[] | undefined {
  const even = resample(path, 200);
  const idx = simplifyAt(even, size * 0.035);
  const end = headAtEnd(even, idx);
  const start = headAtEnd(even.slice().reverse(), idx.map((i) => even.length - 1 - i).reverse());
  if (!end && !start) return undefined;
  const from = start ? even.length - 1 - start.at : 0,
    to = end ? end.at : even.length - 1;
  if (to - from < 8) return undefined;
  const shaft = even.slice(from, to + 1);
  const a = shaft[0],
    b = shaft[shaft.length - 1],
    chord = distance(a, b);
  let body: Point[];
  if (lengthOf(shaft) < chord * 1.04 && farthest(shaft, a, b) < Math.max(2, chord * 0.04)) body = [point(a.x, a.y), point(b.x, b.y)];
  else {
    const fit = fitArc(shaft, size);
    if (!fit) return undefined;
    body = arcPoints(fit);
  }
  const cap = (h: number) => Math.min(h, lengthOf(body) * 0.3);
  const A = body[0],
    B = body[body.length - 1];
  if (body.length === 2 && end && !start) return arrow(A, B, cap(end.length));
  const out: Point[] = [];
  if (start) {
    const [w1, w2] = wings(A, body[1], cap(start.length));
    out.push(w1, A, w2);
  }
  out.push(...body);
  if (end) {
    const [w1, w2] = wings(B, body[body.length - 2], cap(end.length));
    out.push(w1, B, w2);
  }
  return out;
}

// --- arrows drawn in two strokes: a shaft, then a head ---------------------------

/** A V (or "<", ">"): its apex and arm ends, if the stroke is two straight arms of similar length. */
function veeOf(head: readonly Vec[]) {
  if (head.length < 3) return undefined;
  const box = spans(head, 0),
    size = Math.max(box.w, box.h);
  if (size < 6) return undefined;
  const even = resample(head, 64);
  const idx = simplifyAt(even, size * 0.1);
  if (idx.length !== 3) return undefined;
  const [A, V, B] = idx.map((i) => even[i]);
  for (const [i0, i1] of [[idx[0], idx[1]], [idx[1], idx[2]]])
    if (farthest(even.slice(i0, i1 + 1), even[i0], even[i1]) > Math.max(1.5, distance(even[i0], even[i1]) * 0.15)) return undefined;
  const la = distance(A, V),
    lb = distance(B, V);
  if (Math.min(la, lb) < Math.max(la, lb) * 0.4) return undefined;
  return { apex: V, ends: [A, B], arm: (la + lb) / 2 };
}

/**
 * A stroke as a shaft with the heads it already has: a one-stroke arrow
 * ([tail, tip, wing, tip, wing]), or a curve with [wing, tip, wing] at either
 * end, as `arrow` and `arrows` draw them; else the whole stroke is shaft.
 */
function arrowParts(s: Point[]): { body: Point[]; start?: [Point, Point]; end?: [Point, Point] } {
  const n = s.length;
  const same = (a: Vec, b: Vec) => a.x === b.x && a.y === b.y;
  if (n === 5 && same(s[1], s[3])) return { body: [s[0], s[1]], end: [s[2], s[4]] };
  const start = n >= 8 && same(s[1], s[3]) ? ([s[0], s[2]] as [Point, Point]) : undefined,
    end = n >= 8 && same(s[n - 4], s[n - 2]) ? ([s[n - 3], s[n - 1]] as [Point, Point]) : undefined;
  return { body: s.slice(start ? 3 : 0, end ? n - 3 : n), start, end };
}

/**
 * An arrow drawn in two strokes, a shaft and then a V at one end, as one clean
 * arrow drawn the way a one-stroke arrow is: a straight shaft gives [tail, tip,
 * wing, tip, wing], a curved one the curve followed by [wing, tip, wing] (or
 * led by them when the head is at its start). The V's apex must lie near an
 * end of the shaft (within a fifth of its length, or one and a half arm lengths
 * for a short one) and its arms must open back along the shaft, each 15° to
 * 75° off it, one either side, of similar length and no longer than 0.6 of the
 * shaft. The tip is the shaft's end; the head's size comes from the drawn arms.
 *
 * Either stroke may be raw or already auto-fixed: the shaft as a line, an arc
 * or any open curve (kept as it is, an arc refitted), the head as an angle. A
 * shaft that already has a head at its other end becomes a double arrow; a
 * head where one already is is refused. The order the strokes were drawn in
 * does not matter, but the shaft comes first here: a V is never taken for a
 * shaft with a line for a head, so a caller may simply try both orders.
 * Returns undefined when the head is not a V at an end of the shaft.
 */
export function mergeArrowHead(shaft: Point[], head: Point[]): Point[] | undefined {
  if (shaft.length < 2) return undefined;
  const vee = veeOf(head);
  if (!vee) return undefined;
  const parts = arrowParts(shaft);
  let body = parts.body;
  const length = lengthOf(body);
  if (length < 20) return undefined;
  // Tidy the shaft: straight, a circular arc, or (any other open curve) as it is.
  // A shaft that already has a head was tidied with it, so it stays as it is.
  if (distance(body[0], body[body.length - 1]) < length * 0.15) return undefined;
  if (body.length > 2 && !parts.start && !parts.end) {
    const box = spans(body, 0);
    const line = straight(body, length);
    const arc = line ? undefined : fitArc(body, Math.max(box.w, box.h));
    body = line ?? (arc ? arcPoints(arc) : body.slice());
  } else body = body.slice();
  const first = body[0],
    last = body[body.length - 1];
  const { apex, ends, arm } = vee;
  const atEnd = distance(apex, last) <= distance(apex, first);
  if (atEnd ? parts.end : parts.start) return undefined;
  const tip = atEnd ? last : first;
  const near = distance(apex, tip);
  if (arm > length * 0.6 || near > Math.min(length * 0.4, Math.max(length * 0.2, arm * 1.5))) return undefined;
  // The shaft's direction into the tip, from an arm's length back along it.
  const line = atEnd ? body : [...body].reverse();
  let i = line.length - 1,
    walked = 0;
  while (i > 0 && walked < Math.min(arm, length * 0.3)) walked += distance(line[i - 1], line[i--]);
  const from = line[i],
    l = distance(from, tip) || 1;
  const ux = (from.x - tip.x) / l,
    uy = (from.y - tip.y) / l;
  const barbs = ends.map((b) => {
    const dx = b.x - apex.x,
      dy = b.y - apex.y,
      d = Math.hypot(dx, dy) || 1;
    return { angle: Math.acos(Math.max(-1, Math.min(1, (dx * ux + dy * uy) / d))), side: Math.sign(ux * dy - uy * dx) };
  });
  const [one, two] = barbs;
  if (one.side === two.side) return undefined;
  if (barbs.some((b) => b.angle < 15 * DEGREE || b.angle > 75 * DEGREE) || Math.abs(one.angle - two.angle) > 35 * DEGREE) return undefined;
  const size = Math.min(length * 0.3, Math.max(6, arm * Math.cos((one.angle + two.angle) / 2)));
  // One head on a straight shaft: exactly what a one-stroke arrow becomes.
  if (body.length === 2 && !parts.start && !parts.end) return atEnd ? arrow(first, last, size) : arrow(last, first, size);
  const out: Point[] = [];
  const lead = atEnd ? parts.start : wings(first, body[1], size);
  if (lead) out.push(lead[0], first, lead[1]);
  out.push(...body);
  const tail = atEnd ? wings(last, body[body.length - 2], size) : parts.end;
  if (tail) out.push(tail[0], last, tail[1]);
  return out;
}

/** Two straight arms from a corner (axes, an angle): squared when nearly right, levelled when nearly level. */
function angleShape(path: Point[], size: number): Point[] | undefined {
  const even = resample(path, 120);
  const idx = simplifyAt(even, size * 0.03);
  if (idx.length !== 3) return undefined;
  const [A, V, B] = idx.map((i) => even[i]);
  const la = distance(A, V),
    lb = distance(B, V);
  if (Math.min(la, lb) < Math.max(la, lb) * 0.25) return undefined;
  for (const [i0, i1] of [[idx[0], idx[1]], [idx[1], idx[2]]]) {
    const s = even[i0],
      e = even[i1];
    if (farthest(even.slice(i0, i1 + 1), s, e) > Math.max(2, distance(s, e) * 0.045)) return undefined;
  }
  const ta = Math.atan2(A.y - V.y, A.x - V.x),
    tb = Math.atan2(B.y - V.y, B.x - V.x);
  const turn = turnBetween(ta, tb),
    open = Math.abs(turn);
  if (open < 20 * DEGREE || open > 160 * DEGREE) return undefined;
  let ua = ta,
    ub = tb;
  if (Math.abs(open - Math.PI / 2) < 10 * DEGREE) {
    const mid = ta + turn / 2,
      half = (Math.sign(turn) * Math.PI) / 4;
    ua = mid - half;
    ub = mid + half;
  }
  const offA = nearAxis(ua, Math.PI / 2, 6 * DEGREE),
    offB = nearAxis(ub, Math.PI / 2, 6 * DEGREE);
  const off = offA !== undefined && (offB === undefined || Math.abs(offA) <= Math.abs(offB)) ? offA : offB;
  if (off) (ua -= off), (ub -= off);
  return [point(V.x + la * Math.cos(ua), V.y + la * Math.sin(ua)), point(V.x, V.y), point(V.x + lb * Math.cos(ub), V.y + lb * Math.sin(ub))];
}

/**
 * A parabola as drawn for a graph: y = ax² + bx + c with its axis pointing
 * any way (upright for y = x², sideways for x = y²) and its vertex anywhere
 * between the ends, so uneven arms still count. The axis angle is searched;
 * an axis within 6° of upright or sideways is stood straight. A circle that
 * fits about as well wins instead (arcShape), so a shallow arc stays an arc.
 */
function graphParabola(path: Point[], size: number): Point[] | undefined {
  if (size < AUTO_SHAPE_MIN) return undefined;
  const even = resample(path, 64);
  const m = centre(even);
  type Fit = { angle: number; k: number[]; rms: number; worst: number; lo: number; hi: number };
  const fitAt = (angle: number): Fit | undefined => {
    const c = Math.cos(angle),
      sn = Math.sin(angle);
    const xs: number[] = [],
      ys: number[] = [];
    for (const q of even) {
      const u = q.x - m.x,
        v = q.y - m.y;
      xs.push(u * c + v * sn);
      ys.push(-u * sn + v * c);
    }
    // A graph: along the frame's x the stroke keeps going one way.
    const dir = Math.sign(xs[xs.length - 1] - xs[0]);
    if (!dir) return undefined;
    for (let i = 1; i < xs.length; i++) if ((xs[i] - xs[i - 1]) * dir < -size * 0.01) return undefined;
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
      B = [0, 0, 0];
    for (let i = 0; i < xs.length; i++) {
      const row = [1, xs[i], xs[i] * xs[i]];
      for (let r = 0; r < 3; r++) {
        for (let q = 0; q < 3; q++) A[r][q] += row[r] * row[q];
        B[r] += row[r] * ys[i];
      }
    }
    const k = solve(A, B);
    if (!k) return undefined;
    let sum = 0,
      worst = 0;
    for (let i = 0; i < xs.length; i++) {
      const d = Math.abs(k[0] + k[1] * xs[i] + k[2] * xs[i] * xs[i] - ys[i]);
      sum += d * d;
      worst = Math.max(worst, d);
    }
    return { angle, k, rms: Math.sqrt(sum / xs.length), worst, lo: xs[0], hi: xs[xs.length - 1] };
  };
  let best: Fit | undefined;
  const consider = (angle: number) => {
    const f = fitAt(angle);
    if (f && (!best || f.rms < best.rms)) best = f;
  };
  for (let d = -90; d < 90; d += 3) consider(d * DEGREE);
  if (!best) return undefined;
  const coarse: number = best.angle;
  for (let d = -3; d <= 3; d += 0.5) consider(coarse + d * DEGREE);
  const fit = best;
  if (fit.rms > size * 0.022 || fit.worst > size * 0.06) return undefined;
  const [, b1, a2] = fit.k;
  const span = Math.abs(fit.hi - fit.lo);
  if (span < size * 0.4 || Math.abs(a2) < 1e-9) return undefined;
  // It must really bend: the arms rise well clear of the vertex...
  const at = (x: number) => fit.k[0] + b1 * x + a2 * x * x;
  const vx = -b1 / (2 * a2);
  const lo = Math.min(fit.lo, fit.hi),
    hi = Math.max(fit.lo, fit.hi);
  // ...and the vertex lies between the ends, not off past one of them (that is
  // half a parabola, closer to an arc or a smooth curve).
  if (vx < lo + span * 0.08 || vx > hi - span * 0.08) return undefined;
  const rise = Math.min(Math.abs(at(lo) - at(vx)), Math.abs(at(hi) - at(vx)));
  if (rise < span * 0.12) return undefined;
  // A circle about as good means an arc: leave it to arcShape.
  if (circleRms(even) < fit.rms * 1.4) return undefined;
  // Stand a nearly upright (or sideways) parabola straight.
  const off = nearAxis(fit.angle, Math.PI / 2, 6 * DEGREE);
  const angle = off ? fit.angle - off : fit.angle;
  const k = off ? fitAt(angle)?.k ?? fit.k : fit.k;
  const c = Math.cos(angle),
    sn = Math.sin(angle);
  const n = 48;
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = fit.lo + ((fit.hi - fit.lo) * i) / n,
      y = k[0] + k[1] * x + k[2] * x * x;
    return point(m.x + x * c - y * sn, m.y + x * sn + y * c);
  });
}

// --- sine waves -----------------------------------------------------------------

type Wave = { w: number; k: number[]; rms: number };

/**
 * Least squares v ≈ k0 sin(wu) + k1 cos(wu) + k2, plus k3 u for a drifting
 * baseline when `tilt`, and the RMS misfit. `shape` swaps the sinusoid for
 * another periodic profile (a triangle wave to test for zigzags).
 */
function fitWave(us: readonly number[], vs: readonly number[], w: number, tilt: boolean, shape?: (t: number) => number): Wave | undefined {
  const n = tilt ? 4 : 3;
  const A = Array.from({ length: n }, () => new Array<number>(n).fill(0)),
    B = new Array<number>(n).fill(0);
  // Called a few thousand times a stroke: one row, reused.
  const row = [0, 0, 1, 0];
  let vv = 0;
  for (let i = 0; i < us.length; i++) {
    const t = w * us[i],
      v = vs[i];
    row[0] = shape ? shape(t) : Math.sin(t);
    row[1] = shape ? 0 : Math.cos(t);
    row[3] = us[i];
    vv += v * v;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) A[r][c] += row[r] * row[c];
      B[r] += row[r] * v;
    }
  }
  // A profile with no cosine part leaves that column empty: pin it to zero.
  if (shape) (A[1][1] = 1), (B[1] = 0);
  const b = B.slice();
  const k = solve(A, B);
  if (!k) return undefined;
  // At the least-squares optimum the misfit is v·v - k·b.
  let fitted = 0;
  for (let r = 0; r < n; r++) fitted += k[r] * b[r];
  return { w, k, rms: Math.sqrt(Math.max(0, vv - fitted) / us.length) };
}

/** The best wave over `span` from 1.2 to 10 half-waves: a coarse search, then a fine one round the best. */
function bestWave(us: readonly number[], vs: readonly number[], span: number, tilt: boolean): Wave | undefined {
  let best: Wave | undefined;
  const consider = (halves: number) => {
    const f = fitWave(us, vs, (Math.PI * halves) / span, tilt);
    if (f && (!best || f.rms < best.rms)) best = f;
  };
  for (let h = 1.2; h <= 10; h += 0.05) consider(h);
  if (!best) return undefined;
  const coarse = (best.w * span) / Math.PI;
  for (let d = -0.05; d <= 0.05; d += 0.005) consider(coarse + d);
  return best;
}

/** A triangle wave with the phase and period of sin t, from -1 to 1. */
const zigzag = (t: number) => (2 / Math.PI) * Math.asin(Math.sin(t));

/**
 * A wave drawn as a graph of y = sin x, one period or several, turned any way,
 * becomes a clean sinusoid over the same stretch of its axis. The stroke must
 * keep going one way along its axis (no loops), swing across it through two
 * turning points or more (so an arc, a U or a hump is not a wave), and fit a
 * sinusoid closely: the misfit under a fifth of the amplitude, and clearly
 * better than a zigzag with the same period fits (so a W or a row of teeth
 * keeps its corners). A drifting baseline is straightened, and a nearly level axis is
 * levelled. Shorter than two auto-fix minimums along its axis, or with swings
 * under half of one, it is left alone, so handwriting is safe.
 */
function sineShape(path: Point[]): Point[] | undefined {
  const even = resample(path, 96);
  const m = centre(even);
  const project = (angle: number) => {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    return { us: even.map((q) => (q.x - m.x) * c + (q.y - m.y) * s), vs: even.map((q) => -(q.x - m.x) * s + (q.y - m.y) * c) };
  };
  const start = even[0],
    end = even[even.length - 1];
  const chord = Math.atan2(end.y - start.y, end.x - start.x);
  const gap = distance(start, end);
  if (gap < AUTO_SHAPE_MIN * 2) return undefined;
  // A cheap first test: loops and scribbles double back a long way along the chord.
  let back = 0;
  for (let i = 1; i < even.length; i++)
    back += Math.max(0, -((even[i].x - even[i - 1].x) * (end.x - start.x) + (even[i].y - even[i - 1].y) * (end.y - start.y)) / gap);
  if (back > gap * 0.25) return undefined;
  // Where the axis lies: across the narrowest band holding the stroke, or along
  // the chord. (The principal axis is no guide: over a period or two the wave
  // leans it by as much as 25 degrees.) Each guess is corrected by a fit with a
  // sloping baseline (a hand's drift), levelled when nearly level, and the
  // better final fit wins.
  let narrow = 0,
    least = Infinity;
  for (let d = 0; d < 180; d += 1) {
    const h = spans(even, d * DEGREE).h;
    if (h < least) (least = h), (narrow = d * DEGREE);
  }
  type Found = { angle: number; fit: Wave; us: number[]; vs: number[] };
  let found: Found | undefined;
  for (const guess of [narrow, chord]) {
    // Point the axis the way the stroke was drawn.
    let angle = Math.cos(guess - chord) < 0 ? guess + Math.PI : guess;
    const first = project(angle);
    const tilted = bestWave(first.us, first.vs, first.us[first.us.length - 1] - first.us[0], true);
    if (!tilted || Math.abs(Math.atan(tilted.k[3])) > 20 * DEGREE) continue;
    angle += Math.atan(tilted.k[3]);
    const off = nearAxis(angle, Math.PI / 2, 6 * DEGREE);
    if (off) angle -= off;
    const { us, vs } = project(angle);
    const span = us[us.length - 1] - us[0];
    if (span < AUTO_SHAPE_MIN * 2) continue;
    // A graph: along its axis the stroke keeps going one way.
    if (us.some((u, i) => i > 0 && u < us[i - 1] - span * 0.012)) continue;
    const fit = bestWave(us, vs, span, false);
    if (fit && (!found || fit.rms < found.fit.rms)) found = { angle, fit, us, vs };
  }
  if (!found) return undefined;
  const { angle, fit, us, vs } = found;
  const u0 = us[0],
    u1 = us[us.length - 1];
  const [a, b, c] = fit.k,
    amp = Math.hypot(a, b),
    w = fit.w;
  if (amp < AUTO_SHAPE_MIN / 4 || amp < (u1 - u0) * 0.03 || fit.rms > amp * 0.2) return undefined;
  // No stretch of the ink far off the wave, however good the fit is overall.
  const wave = (u: number) => a * Math.sin(w * u) + b * Math.cos(w * u) + c;
  if (us.some((u, i) => Math.abs(wave(u) - vs[i]) > amp * 0.6)) return undefined;
  // Two turning points or more, each well inside the stroke and reached by the ink.
  const phase = Math.atan2(b, a),
    half = Math.PI / w;
  let turns = 0;
  for (let j = Math.ceil((w * u0 + phase - Math.PI / 2) / Math.PI); (Math.PI / 2 + j * Math.PI - phase) / w <= u1; j++) {
    const at = (Math.PI / 2 + j * Math.PI - phase) / w;
    if (at < u0 + half * 0.15 || at > u1 - half * 0.15) continue;
    const sign = j % 2 === 0 ? 1 : -1;
    let peak = -Infinity;
    for (let i = 0; i < us.length; i++) if (Math.abs(us[i] - at) < half * 0.25) peak = Math.max(peak, sign * (vs[i] - c));
    if (peak < amp * 0.5) return undefined;
    turns++;
  }
  if (turns < 2) return undefined;
  // Corners: against a sinusoid, a zigzag of the same period and phase misfits
  // a clean sine by 0.0074 A² more (squared RMS) and a clean zigzag by 0.0076 A²
  // less; the hand's noise adds to both alike. Ask for a quarter of the first:
  // on the corpus, sines show 0.0037 or more and zigzags 0.0004 or less.
  const teeth = fitWave(us.map((u) => u + phase / w), vs, w, false, zigzag);
  if (!teeth || teeth.rms ** 2 - fit.rms ** 2 < amp * amp * 0.002) return undefined;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const count = Math.max(33, Math.min(400, Math.ceil(((u1 - u0) / half) * 16) + 1));
  return Array.from({ length: count }, (_, i) => {
    const u = u0 + ((u1 - u0) * i) / (count - 1),
      v = wave(u);
    return point(m.x + u * cos - v * sin, m.y + u * sin + v * cos);
  });
}

/** RMS distance of points from their best (algebraic) circle; Infinity if none. */
function circleRms(even: readonly Vec[]): number {
  const m = centre(even);
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
    B = [0, 0, 0];
  for (const q of even) {
    const u = q.x - m.x,
      w = q.y - m.y,
      row = [u, w, 1],
      z = -(u * u + w * w);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j];
      B[i] += row[i] * z;
    }
  }
  const s = solve(A, B);
  if (!s) return Infinity;
  const c = { x: m.x - s[0] / 2, y: m.y - s[1] / 2 };
  const r2 = (s[0] * s[0] + s[1] * s[1]) / 4 - s[2];
  if (!(r2 > 0)) return Infinity;
  const r = Math.sqrt(r2);
  let sum = 0;
  for (const q of even) sum += (distance(q, c) - r) ** 2;
  return Math.sqrt(sum / even.length);
}

/** A U drawn in one stroke: a parabola whose axis stands square to the line joining its ends. */
function parabolaShape(path: Point[], size: number): Point[] | undefined {
  const even = resample(path, 64);
  const a = even[0],
    b = even[even.length - 1];
  const X = distance(a, b);
  if (X < size * 0.4) return undefined;
  let angle = Math.atan2(b.y - a.y, b.x - a.x);
  const local = (ang: number, o: Vec) => {
    const c = Math.cos(-ang),
      s = Math.sin(-ang);
    return even.map((q) => ({ x: (q.x - o.x) * c - (q.y - o.y) * s, y: (q.x - o.x) * s + (q.y - o.y) * c }));
  };
  // Along the chord the stroke must keep going one way.
  const q = local(angle, a);
  for (let i = 1; i < q.length; i++) if (q[i].x < q[i - 1].x - size * 0.01) return undefined;
  // y = k x (x - X): through both ends, vertex in the middle.
  let num = 0,
    den = 0;
  for (const v of q) {
    const g = v.x * (v.x - X);
    num += v.y * g;
    den += g * g;
  }
  const k = num / (den || 1);
  if ((Math.abs(k) * X * X) / 4 < X * 0.15) return undefined;
  let sum = 0,
    worst = 0;
  for (const v of q) {
    const d = Math.abs(k * v.x * (v.x - X) - v.y);
    sum += d * d;
    worst = Math.max(worst, d);
  }
  if (Math.sqrt(sum / q.length) > size * 0.015 || worst > size * 0.045) return undefined;
  // Stand a nearly upright U straight, turning it about the middle of its chord.
  const off = nearAxis(angle, Math.PI / 2, 6 * DEGREE);
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (off) angle -= off;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return Array.from({ length: 33 }, (_, i) => {
    const x = (X * i) / 32,
      y = k * x * (x - X),
      u = x - X / 2;
    return point(m.x + u * c - y * s, m.y + u * s + y * c);
  });
}

// --- closed shapes made of lines and arcs, rounded boxes, hearts ----------------

/** The corners of a closed loop: points where it turns more than 50 degrees over a short window. */
/** How far a closed loop turns at sample i, over four samples either side. */
function loopTurn(loop: readonly Vec[], i: number, k = 4) {
  const n = loop.length;
  const dir = (a: number, b: number) => Math.atan2(loop[b % n].y - loop[a % n].y, loop[b % n].x - loop[a % n].x);
  return Math.abs(turnBetween(dir(i + n - k, i), dir(i, i + k)));
}

function loopCorners(loop: readonly Vec[]) {
  const n = loop.length,
    k = 4;
  const turn = loop.map((_, i) => loopTurn(loop, i, k));
  const out: number[] = [];
  for (let i = 0; i < n; i++)
    if (turn[i] > 50 * DEGREE && turn[i] >= turn[(i + n - 1) % n] && turn[i] > turn[(i + 1) % n]) out.push(i);
  return out.filter((i, j) => j === 0 || i - out[j - 1] > k).filter((i, j, all) => j < all.length - 1 || all.length < 2 || i - all[0] < n - k);
}

/**
 * A closed shape of straight sides and one arc: a semicircle (or any circle
 * cut by a chord) or a sector. Anything else made of lines and arcs stays as drawn.
 */
function lineArcShape(ring: readonly Vec[], size: number): Point[] | undefined {
  const n = 120;
  const loop = resample(ring, n + 1).slice(0, n);
  const corners = loopCorners(loop);
  if (corners.length < 2 || corners.length > 3) return undefined;
  const pieces = corners.map((c, j) => {
    const d = corners[(j + 1) % corners.length];
    const pts: Vec[] = [];
    for (let i = c; ; i++) {
      pts.push(loop[i % n]);
      if (i % n === d) break;
    }
    return pts;
  });
  type Piece = { line: true } | { line: false; arc: ArcFit };
  const kinds: (Piece | undefined)[] = pieces.map((whole) => {
    // Judge each piece without its ends, where the hand rounds the corners.
    const p = whole.length > 12 ? whole.slice(3, -3) : whole;
    const s = p[0],
      e = p[p.length - 1],
      chord = distance(s, e);
    // A hand's wobble scales with the whole shape, not with one side.
    const bow = farthest(p, s, e);
    // A side of a closed shape is drawn faster than a lone arc: allow it half as much wobble again.
    const arc = fitArc(p, size, 1.5);
    if (arc && Math.abs(arc.sweep) >= 40 * DEGREE && bow > chord * 0.08) return { line: false, arc };
    return bow < Math.max(2, chord * 0.04, size * 0.03) ? { line: true } : undefined;
  });
  if (kinds.some((k) => !k)) return undefined;
  const arcs = kinds.filter((k) => k && !k.line).length;
  if (arcs !== 1) return undefined;
  const j = kinds.findIndex((k) => k && !k.line);
  const { arc } = kinds[j] as { arc: ArcFit };
  const P1 = loop[corners[j]],
    P2 = loop[corners[(j + 1) % corners.length]];
  const sign = Math.sign(arc.sweep);
  // Where a straight side meets the arc the pen turns about a right angle; a polygon's
  // corners turn less (a hexagon's 60 degrees), so its sides cannot pass for an arc.
  if ([corners[j], corners[(j + 1) % corners.length]].some((i) => loopTurn(loop, i) < 65 * DEGREE)) return undefined;
  if (corners.length === 2) {
    // A circle cut by a chord; through the centre it is a semicircle.
    const { c, r } = arc;
    if ([P1, P2].some((q) => Math.abs(distance(q, c) - r) > r * 0.15)) return undefined;
    let start = Math.atan2(P1.y - c.y, P1.x - c.x),
      sweep = sweepTo(start, Math.atan2(P2.y - c.y, P2.x - c.x), sign);
    if (deviation(c as Point, P1 as Point, P2 as Point) < r * 0.12) {
      let chord = Math.atan2(P2.y - P1.y, P2.x - P1.x);
      const off = nearAxis(chord, Math.PI / 2, 6 * DEGREE);
      if (off) chord -= off;
      start = chord + Math.PI;
      sweep = sign * Math.PI;
    }
    const pts = arcPoints({ c, r, start, sweep });
    return [...pts, pts[0]];
  }
  // A sector: its two straight sides meet at the arc's centre.
  const apex = loop[corners[(j + 2) % 3]];
  if (distance(apex, arc.c) > arc.r * 0.25) return undefined;
  // Both straight sides are radii, and the arc spans the angle between them.
  if ([P1, P2].some((q) => Math.abs(distance(q, apex) - arc.r) > arc.r * 0.2)) return undefined;
  const r = (distance(P1, apex) + distance(P2, apex)) / 2;
  let start = Math.atan2(P1.y - apex.y, P1.x - apex.x);
  const sweep = sweepTo(start, Math.atan2(P2.y - apex.y, P2.x - apex.x), sign);
  if (Math.abs(sweep) > Math.PI || Math.abs(Math.abs(arc.sweep) - Math.abs(sweep)) > 25 * DEGREE) return undefined;
  const off = nearAxis(start, Math.PI / 2, 6 * DEGREE) ?? nearAxis(start + sweep, Math.PI / 2, 6 * DEGREE);
  if (off) start -= off;
  const top = point(apex.x, apex.y);
  return [top, ...arcPoints({ c: apex, r, start, sweep }), top];
}

/** The side direction of a quadrilateral, averaged modulo 90 degrees, levelled when nearly level. */
function boxAngle(vertices: readonly Vec[]) {
  let x = 0,
    y = 0;
  for (let i = 0; i < 4; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % 4];
    const t = 4 * Math.atan2(b.y - a.y, b.x - a.x),
      l = distance(a, b);
    x += l * Math.cos(t);
    y += l * Math.sin(t);
  }
  const angle = Math.atan2(y, x) / 4;
  return nearAxis(angle, Math.PI / 2, 6 * DEGREE) !== undefined ? 0 : angle;
}

/**
 * A box with clearly rounded corners: the corner radius that best fits the
 * ink (signed distance to a rounded box) is a real share of the short side,
 * and the rounded box fits far better than a sharp one or an oval.
 */
function roundedBox(ink: readonly Vec[], loop: readonly Vec[], vertices: readonly Vec[], roundError: number, size: number): Point[] | undefined {
  const angle = boxAngle(vertices);
  const box = spans(ink, angle);
  const a = box.w / 2,
    b = box.h / 2,
    short = 2 * Math.min(a, b);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const local = loop.map((q) => {
    const dx = q.x - box.cx,
      dy = q.y - box.cy;
    return { u: dx * c + dy * s, v: -dx * s + dy * c };
  });
  const fit = (rho: number) => {
    let sum = 0,
      worst = 0;
    for (const { u, v } of local) {
      const qx = Math.abs(u) - (a - rho),
        qy = Math.abs(v) - (b - rho);
      const d = Math.abs(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rho);
      sum += d * d;
      worst = Math.max(worst, d);
    }
    return { rho, rms: Math.sqrt(sum / local.length), worst };
  };
  const sharp = fit(0);
  let best = sharp;
  for (let t = 0.025; t <= 0.5 + 1e-9; t += 0.025) {
    const f = fit(t * short);
    if (f.rms < best.rms) best = f;
  }
  // Corners as round as the box is short make an oval or a stadium: the ellipse fit owns those.
  if (best.rho < short * 0.15 || best.rho > short * 0.46 || best.rms > size * 0.04 || best.worst > size * 0.1) return undefined;
  // A near-square with corners this round is a wobbly circle more often than a box.
  if (Math.min(a, b) / Math.max(a, b) > 0.88 && best.rho > short * 0.38) return undefined;
  // Measured on the corpus: rounded corners fit at most 0.8 of the sharp box's error
  // (rectangles 0.86 and up), and beat the ellipse by 15% (circles never do).
  if (best.rms > sharp.rms * 0.8 || best.rms / size > roundError * 0.85) return undefined;
  const rho = best.rho;
  const at = (u: number, v: number) => point(box.cx + u * c - v * s, box.cy + u * s + v * c);
  const out: Point[] = [];
  const corner = (cu: number, cv: number, a0: number) => {
    for (let i = 0; i <= 6; i++) {
      const t = a0 + (i * Math.PI) / 12;
      out.push(at(cu + rho * Math.cos(t), cv + rho * Math.sin(t)));
    }
  };
  corner(a - rho, -b + rho, -Math.PI / 2);
  corner(a - rho, b - rho, 0);
  corner(-a + rho, b - rho, Math.PI / 2);
  corner(-a + rho, -b + rho, Math.PI);
  return [...out, out[0]];
}

/** The classic heart curve, evenly spaced, in a unit box (y down). */
const HEART: Vec[] = (() => {
  const raw = Array.from({ length: 400 }, (_, i) => {
    const t = (i / 400) * 2 * Math.PI;
    return { x: 16 * Math.sin(t) ** 3, y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) };
  });
  const even = resample([...raw, raw[0]], 65).slice(0, 64);
  const xs = even.map((q) => q.x),
    ys = even.map((q) => q.y);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    w = Math.max(...xs) - x0,
    h = Math.max(...ys) - y0;
  return even.map((q) => ({ x: (q.x - x0) / w, y: (q.y - y0) / h }));
})();

/** An upright heart: the loop, scaled to its box, lies close to the heart curve. */
function heartShape(ring: readonly Vec[]): Point[] | undefined {
  const pts = resample(ring, 65).slice(0, 64);
  if (convex(resample(ring, 25).slice(0, 24))) return undefined;
  const xs = pts.map((q) => q.x),
    ys = pts.map((q) => q.y);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    w = Math.max(...xs) - x0,
    h = Math.max(...ys) - y0;
  if (Math.min(w, h) < Math.max(w, h) * 0.6) return undefined;
  const unit = pts.map((q) => ({ x: (q.x - x0) / w, y: (q.y - y0) / h }));
  let best = Infinity,
    worstOfBest = Infinity;
  for (const dir of [1, -1])
    for (let shift = 0; shift < 64; shift++) {
      let sum = 0,
        worst = 0;
      for (let j = 0; j < 64; j++) {
        const d = distance(unit[(((shift + dir * j) % 64) + 64) % 64], HEART[j]);
        sum += d;
        worst = Math.max(worst, d);
      }
      if (sum / 64 < best) (best = sum / 64), (worstOfBest = worst);
    }
  if (best > 0.05 || worstOfBest > 0.14) return undefined;
  const out = HEART.map((q) => point(x0 + q.x * w, y0 + q.y * h));
  return [...out, out[0]];
}

// --- tidy polygons ------------------------------------------------------------

function sideAngles(v: readonly Vec[]) {
  return v.map((a, i) => {
    const b = v[(i + 1) % v.length];
    return Math.atan2(b.y - a.y, b.x - a.x);
  });
}

/**
 * Turn the vertices about their centre so that the direction nearest an axis
 * lies on it, when one is within `tolerance`.
 */
function level(v: Vec[], directions: number[], tolerance: number): Vec[] {
  let turn: number | undefined;
  for (const d of directions) {
    const off = nearAxis(d, Math.PI / 2, tolerance);
    if (off !== undefined && (turn === undefined || Math.abs(off) < Math.abs(turn))) turn = off;
  }
  if (!turn) return v;
  const m = centre(v),
    c = Math.cos(-turn),
    s = Math.sin(-turn);
  return v.map((q) => ({
    x: m.x + (q.x - m.x) * c - (q.y - m.y) * s,
    y: m.y + (q.x - m.x) * s + (q.y - m.y) * c,
  }));
}

function ring(v: readonly Vec[]): Point[] {
  const out = v.map((q) => point(q.x, q.y));
  return [...out, out[0]];
}

/**
 * A quadrilateral that is not a box. Opposite sides that nearly run together
 * are made parallel: both pairs give a parallelogram (a rhombus when its sides
 * nearly match), one pair a trapezoid (isosceles when its legs nearly match).
 */
function quadrilateral(vertices: Vec[]): Point[] | undefined {
  let v = vertices.map((q) => ({ x: q.x, y: q.y }));
  const dir = sideAngles(v);
  // How far each pair of opposite sides is from parallel. Measured on the
  // corpus: a drawn parallelogram keeps both pairs within about 17 degrees; a
  // trapezoid's legs differ by 24 or more.
  const off = [0, 1].map((i) => Math.abs(nearAxis(dir[i] - dir[i + 2], Math.PI, Math.PI) ?? Math.PI));
  const both = Math.max(...off) < 14 * DEGREE,
    one = !both && Math.min(...off) < 8 * DEGREE && Math.max(...off) > 20 * DEGREE;
  const parallel = (i: number) => both || (one && off[i] === Math.min(...off));
  const at = (i: number) => v[i % 4];
  const matched = (p: number, q: number) => Math.abs(p - q) < Math.max(p, q) * 0.2;
  if (both) {
    // A parallelogram's opposite sides match in length too.
    if (!matched(distance(v[0], v[1]), distance(v[2], v[3])) || !matched(distance(v[1], v[2]), distance(v[3], v[0])))
      return undefined;
    let a = { x: (v[1].x - v[0].x + v[2].x - v[3].x) / 2, y: (v[1].y - v[0].y + v[2].y - v[3].y) / 2 };
    let b = { x: (v[3].x - v[0].x + v[2].x - v[1].x) / 2, y: (v[3].y - v[0].y + v[2].y - v[1].y) / 2 };
    const la = Math.hypot(a.x, a.y),
      lb = Math.hypot(b.x, b.y);
    const rhombus = Math.abs(la - lb) < Math.max(la, lb) * 0.12;
    // Corners within 12 degrees of square: a skewed box, so square it up.
    const cross = a.x * b.y - a.y * b.x;
    if (Math.abs(Math.abs(Math.atan2(cross, a.x * b.x + a.y * b.y)) - Math.PI / 2) < 12 * DEGREE) {
      const s = (Math.sign(cross) || 1) * (lb / la);
      b = { x: -a.y * s, y: a.x * s };
    }
    if (rhombus) {
      const l = (la + lb) / 2;
      a = { x: (a.x * l) / la, y: (a.y * l) / la };
      b = { x: (b.x * l) / lb, y: (b.y * l) / lb };
    }
    const m = centre(v),
      o = { x: m.x - (a.x + b.x) / 2, y: m.y - (a.y + b.y) / 2 };
    v = [o, { x: o.x + a.x, y: o.y + a.y }, { x: o.x + a.x + b.x, y: o.y + a.y + b.y }, { x: o.x + b.x, y: o.y + b.y }];
    // A rhombus stands on a corner: level its diagonals, not its sides.
    const diagonals = [Math.atan2(v[2].y - v[0].y, v[2].x - v[0].x), Math.atan2(v[3].y - v[1].y, v[3].x - v[1].x)];
    v = level(v, rhombus ? diagonals : sideAngles(v), 6 * DEGREE);
  } else if (parallel(0) || parallel(1)) {
    const i = parallel(0) ? 0 : 1;
    // Sides i and i+2 run opposite ways; their difference is the shared direction.
    const A = { x: at(i + 1).x - at(i).x, y: at(i + 1).y - at(i).y },
      B = { x: at(i + 3).x - at(i + 2).x, y: at(i + 3).y - at(i + 2).y };
    const la = Math.hypot(A.x, A.y),
      lb = Math.hypot(B.x, B.y);
    const ul = Math.hypot(A.x - B.x, A.y - B.y),
      u = { x: (A.x - B.x) / ul, y: (A.y - B.y) / ul };
    const mA = { x: (at(i).x + at(i + 1).x) / 2, y: (at(i).y + at(i + 1).y) / 2 };
    let mB = { x: (at(i + 2).x + at(i + 3).x) / 2, y: (at(i + 2).y + at(i + 3).y) / 2 };
    // Only the even trapezoid is tidied, its legs matching: an uneven one is
    // too easily a lopsided box.
    const leg1 = distance(at(i + 1), at(i + 2)),
      leg2 = distance(at(i + 3), at(i));
    if (Math.abs(leg1 - leg2) > Math.max(leg1, leg2) * 0.15) return undefined;
    // And its parallel sides clearly differ, or it is a box drawn askew.
    if (Math.min(la, lb) > Math.max(la, lb) * 0.8) return undefined;
    // Centre one parallel side over the other.
    const slide = (mB.x - mA.x) * u.x + (mB.y - mA.y) * u.y;
    mB = { x: mB.x - u.x * slide, y: mB.y - u.y * slide };
    const out: Vec[] = [];
    out[i] = { x: mA.x - (u.x * la) / 2, y: mA.y - (u.y * la) / 2 };
    out[(i + 1) % 4] = { x: mA.x + (u.x * la) / 2, y: mA.y + (u.y * la) / 2 };
    out[(i + 2) % 4] = { x: mB.x + (u.x * lb) / 2, y: mB.y + (u.y * lb) / 2 };
    out[(i + 3) % 4] = { x: mB.x - (u.x * lb) / 2, y: mB.y - (u.y * lb) / 2 };
    v = level(out, sideAngles(out), 6 * DEGREE);
  } else return kiteOf(v); // No sides run together: a kite, or too irregular to tidy.
  return ring(v);
}

/**
 * A kite: two pairs of equal sides meeting on a diagonal, the other two
 * corners mirror images across it. Made exactly symmetric.
 */
function kiteOf(v: readonly Vec[]): Point[] | undefined {
  const eq = (p: number, q: number) => Math.abs(p - q) < Math.max(p, q) * 0.15;
  for (const i of [0, 1]) {
    const A = v[i],
      B = v[i + 1],
      C = v[i + 2],
      D = v[(i + 3) % 4];
    if (!eq(distance(A, B), distance(A, D)) || !eq(distance(C, B), distance(C, D))) continue;
    const len = distance(A, C),
      u = { x: (C.x - A.x) / len, y: (C.y - A.y) / len },
      nrm = { x: -u.y, y: u.x };
    const along = (q: Vec) => (q.x - A.x) * u.x + (q.y - A.y) * u.y,
      across = (q: Vec) => (q.x - A.x) * nrm.x + (q.y - A.y) * nrm.y;
    const hB = across(B),
      hD = across(D);
    if (Math.sign(hB) === Math.sign(hD)) continue;
    if (Math.abs(Math.abs(hB) - Math.abs(hD)) > Math.max(Math.abs(hB), Math.abs(hD)) * 0.2) continue;
    if (Math.abs(along(B) - along(D)) > len * 0.1) continue;
    const t = (along(B) + along(D)) / 2,
      h = ((Math.abs(hB) + Math.abs(hD)) / 2) * Math.sign(hB);
    const foot = { x: A.x + u.x * t, y: A.y + u.y * t };
    const out: Vec[] = [];
    out[i] = A;
    out[i + 2] = C;
    out[i + 1] = { x: foot.x + nrm.x * h, y: foot.y + nrm.y * h };
    out[(i + 3) % 4] = { x: foot.x - nrm.x * h, y: foot.y - nrm.y * h };
    return ring(level(out, [Math.atan2(C.y - A.y, C.x - A.x)], 6 * DEGREE));
  }
  return undefined;
}

/** Every side within `share` of the mean side, every angle within `angle` of a regular polygon's. */
function nearlyRegular(v: readonly Vec[], share: number, angle: number) {
  const k = v.length;
  const sides = v.map((q, i) => distance(q, v[(i + 1) % k]));
  const side = sides.reduce((n, l) => n + l, 0) / k;
  const ideal = Math.PI - (2 * Math.PI) / k;
  return sides.every((l) => Math.abs(l - side) < side * share) && anglesOf(v).every((a) => Math.abs(a - ideal) < angle);
}

/** Five or six corners: made regular when the sides and angles nearly are. */
function polygon(vertices: Vec[]): Point[] {
  const k = vertices.length;
  const m = centre(vertices);
  let v = vertices;
  if (nearlyRegular(v, 0.2, 15 * DEGREE)) {
    const r = vertices.reduce((n, q) => n + distance(q, m), 0) / k;
    const phase = Math.atan2(v[0].y - m.y, v[0].x - m.x);
    const sign = Math.sign(turnBetween(phase, Math.atan2(v[1].y - m.y, v[1].x - m.x))) || 1;
    v = Array.from({ length: k }, (_, i) => ({
      x: m.x + r * Math.cos(phase + (sign * i * 2 * Math.PI) / k),
      y: m.y + r * Math.sin(phase + (sign * i * 2 * Math.PI) / k),
    }));
  }
  return ring(level(v, sideAngles(v), 8 * DEGREE));
}

/**
 * Smallest shape auto-fix snaps, in page units (a page is 1000 wide, so about
 * 12 mm on A4). Handwritten letters, digits and signs are smaller, so an "o"
 * or a zero is never turned into a circle.
 */
export const AUTO_SHAPE_MIN = 60;

/** Samsung-style auto-fix: snap a shape at pen-up, without a hold, if it is shape-sized. */
export function autoShape(path: Point[]): Point[] {
  if (path.length < 2) return path;
  const box = spans(path, 0);
  return Math.max(box.w, box.h) < AUTO_SHAPE_MIN ? path : recognize(path);
}

/** Preserve handwriting unless a large, closed polygon is unmistakable. */
export function closedShape(path: Point[]): Point[] {
  return path.length < 4 ? path : recognize(path, true);
}

function recognize(path: Point[], pen = false): Point[] {
  if (path.length < 2) return path;
  const length = lengthOf(path);
  if (length === 0) return path;
  if (!pen) {
    const line = straight(path, length);
    if (line) return line;
    // Open strokes: a star winds round twice, so it is read before the loop test.
    const box = spans(path, 0),
      reach = Math.max(box.w, box.h);
    if (reach >= 20) {
      const open =
        star(path, reach) ??
        arrowShape(path, reach) ??
        arrows(path, reach) ??
        graphParabola(path, reach) ??
        arcShape(path, reach) ??
        angleShape(path, reach) ??
        parabolaShape(path, reach) ??
        sineShape(path);
      if (open) return open;
    }
  }
  // Not a shape after all: a long smooth curve is still tidied (an S turns far
  // enough round its middle to look closed, so the closed tests send it here too).
  const asDrawn = () => {
    if (pen) return path;
    const box = spans(path, 0);
    return smoothCurve(path, length, Math.max(box.w, box.h)) ?? path;
  };
  const closed = closedLoop(path, length);
  if (!closed) return asDrawn();
  const { ring, kept, gap } = closed;
  const loop = resample(ring, 48);
  const axes = frame(loop);
  const extent = spans(loop, axes.angle);
  const long = Math.max(extent.w, extent.h),
    short = Math.min(extent.w, extent.h);
  if (short < (pen ? 80 : 18) || short < long * 0.2) return asDrawn();
  if (pen ? gap > short * 0.1 : gap > (kept + gap) * 0.18) return asDrawn();
  const size = Math.sqrt(extent.w * extent.h);

  const round = fitEllipse(loop, axes.mx, axes.my, axes.angle, size);
  if (!pen) {
    // Shapes with a notch or with arcs and corners come first: a sector or a
    // semicircle fits a triangle fairly well, and a heart a triangle too.
    const special = heartShape(ring) ?? lineArcShape(ring, size);
    if (special) return special;
  }
  const costs = chordCosts(loop);
  const triCorners = bestPolygon(costs, 3);
  const tri = sharpen(loop, triCorners, size);
  const corners = bestPolygon(costs, 4);
  const quad = sharpen(loop, corners, size);
  const e3 = tri.error / size,
    e4 = quad.error / size;
  // Strict for the pen: handwriting must survive.
  const slack = pen ? 0.8 : 1;

  // A box: four nearly right angles and sides that do not bulge. Bulge,
  // worst-side error and skew are traded off so one sloppy side is forgiven
  // but a strongly bowed side or a skewed quadrilateral stays freehand.
  const offRight = anglesOf(quad.vertices).map((a) => Math.abs(a - Math.PI / 2));
  const skew = Math.max(...offRight);
  const bow = bowOf(loop, corners);
  const quadFits =
    convex(quad.vertices) &&
    e4 < 0.045 * slack &&
    round.error > e4 * 1.6;
  // Five and six corners, for polygons and to test four. A fifth corner barely
  // helps four straight sides (error ratio 0.68 or more for 95% of the corpus
  // boxes) but cuts a bowed side in two (median 0.56).
  const [five, six, seven, eight] = (pen ? [] : [5, 6, 7, 8]).map((k) => {
    const fit = sharpen(loop, bestPolygon(costs, k), size);
    return { fit, e: fit.error / size, even: k === 5 ? 0.22 : k === 6 ? 0.33 : 0.4 };
  });
  const straightSides = pen || five.e > e4 * 0.65;
  // A sloppy box is off square by a few degrees on average; a diamond,
  // parallelogram or trapezoid by more than ten (measured on the corpus).
  const boxLike =
    quadFits &&
    skew < 25 * DEGREE * slack &&
    bow / 0.17 + quad.worst / size / 0.08 + skew / (60 * DEGREE) < slack &&
    (pen || offRight.reduce((n, a) => n + a, 0) / 4 < 9 * DEGREE);
  // Not a box: only a clean fit, since a wrong snap is worse than none.
  const otherQuad =
    !pen &&
    quadFits &&
    !boxLike &&
    straightSides &&
    e4 < 0.028 &&
    // No side may sag: a box with one bowed side is not a trapezoid.
    bowOf(loop, corners, true) < 0.07 &&
    bow / 0.17 + quad.worst / size / 0.08 < 1 &&
    offRight.every((a) => a < 65 * DEGREE);
  const ink = within(path, kept);
  if (!pen) {
    const soft = roundedBox(ink, loop, quad.vertices, round.error, size);
    if (soft) return soft;
  }
  if (boxLike) return rectangle(ink, quad.vertices);
  const tidy = otherQuad ? quadrilateral(quad.vertices) : undefined;
  // A trapezoid with a short top fits a triangle too, but four corners fit far
  // better: under half the error (a drawn triangle is 0.6 or more on the corpus).
  const fourCorners = !pen && quadFits && offRight.every((a) => a < 65 * DEGREE) && e4 < e3 * 0.5;
  if (
    e3 < 0.05 * slack &&
    tri.worst / size < 0.08 * slack &&
    round.error > e3 * 2 &&
    !(tidy && e4 < e3 * 0.75) &&
    !fourCorners &&
    // Straight sides: a semicircle or a sector fits three corners too.
    (pen || bowOf(loop, triCorners, true) < 0.1)
  )
    return triangle(tri.vertices);
  if (tidy) return tidy;
  if (!pen) {
    // Five or six corners: nearly regular, with corners sharper than any oval's,
    // fitting far better than an oval does. A box with one bowed side fits five
    // corners too, but unevenly.
    const pick = six.e < five.e * 0.6 ? six : five;
    // Seven or eight corners: only clearly cornered, even ones far better fit than with fewer.
    const many = eight.e < seven.e * 0.6 ? eight : seven;
    if (
      many.e < pick.e * 0.6 &&
      convex(many.fit.vertices) &&
      many.e < 0.03 &&
      many.e < round.error * 0.6 &&
      nearlyRegular(many.fit.vertices, 0.2, 15 * DEGREE) &&
      peakiness(resample(ring, 97).slice(0, 96), many.fit.vertices.length) > 0.8
    )
      return polygon(many.fit.vertices);
    if (
      convex(pick.fit.vertices) &&
      pick.e < 0.035 &&
      // Four corners fit a true pentagon badly (0.036 or worse for 95% of the corpus).
      e4 > 0.034 &&
      pick.fit.worst / size < 0.07 &&
      pick.e < round.error * 0.7 &&
      nearlyRegular(pick.fit.vertices, pick.even, 22 * DEGREE) &&
      sharpest(loop) > ellipseSharpest(round.ratio, loop.length) + 30 * DEGREE
    )
      return polygon(pick.fit.vertices);
  }
  // An oval: fits better than the quadrilateral (thin ovals fit a rhombus
  // well, so allow more there) and has no corner sharper than its own ends.
  if (
    !pen &&
    round.error < 0.045 &&
    round.error < e4 * (skew > 30 * DEGREE ? 1.4 : 1) &&
    sharpest(loop) < ellipseSharpest(round.ratio, loop.length) + 45 * DEGREE
  )
    return roundShape(ink, round.ratio);
  return asDrawn();
}

function triangle(vertices: Vec[]): Point[] {
  let v = vertices.map((q) => ({ x: q.x, y: q.y }));
  // Square off a corner that was meant to be a right angle.
  const angles = anglesOf(v);
  const i = angles.reduce((m, a, j) => (Math.abs(a - Math.PI / 2) < Math.abs(angles[m] - Math.PI / 2) ? j : m), 0);
  if (Math.abs(angles[i] - Math.PI / 2) < 12 * DEGREE) {
    const c = v[i],
      a = v[(i + 2) % 3],
      b = v[(i + 1) % 3];
    const ta = Math.atan2(a.y - c.y, a.x - c.x),
      tb = Math.atan2(b.y - c.y, b.x - c.x);
    let d = tb - ta;
    d = ((d + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const mid = ta + d / 2,
      half = (Math.sign(d) * Math.PI) / 4;
    const la = distance(a, c),
      lb = distance(b, c);
    v[(i + 2) % 3] = { x: c.x + la * Math.cos(mid - half), y: c.y + la * Math.sin(mid - half) };
    v[(i + 1) % 3] = { x: c.x + lb * Math.cos(mid + half), y: c.y + lb * Math.sin(mid + half) };
  }
  // Level the side closest to horizontal or vertical if it is nearly so.
  return ring(level(v, sideAngles(v), 6 * DEGREE));
}

function rectangle(ink: Point[], vertices: Vec[]): Point[] {
  // Average the side directions modulo 90 degrees.
  let x = 0,
    y = 0;
  for (let i = 0; i < 4; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % 4];
    const t = 4 * Math.atan2(b.y - a.y, b.x - a.x),
      l = distance(a, b);
    x += l * Math.cos(t);
    y += l * Math.sin(t);
  }
  let angle = Math.atan2(y, x) / 4;
  if (nearAxis(angle, Math.PI / 2, 6 * DEGREE) !== undefined) angle = 0;
  const box = spans(ink, angle);
  let { w, h } = box;
  if (Math.abs(w - h) <= Math.max(w, h) * 0.12) w = h = (w + h) / 2;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const corner = (u: number, v: number) =>
    point(box.cx + u * c - v * s, box.cy + u * s + v * c);
  return [
    corner(-w / 2, -h / 2),
    corner(w / 2, -h / 2),
    corner(w / 2, h / 2),
    corner(-w / 2, h / 2),
    corner(-w / 2, -h / 2),
  ];
}

function roundShape(ink: Point[], ratio: number): Point[] {
  const flat = spans(ink, 0);
  if (ratio > 0.85) {
    // Fit a near-circular gesture inside its original extent.
    const r = Math.min(flat.w, flat.h) / 2;
    return oval(flat.cx, flat.cy, r, r);
  }
  const axes = frame(ink);
  const angle = nearAxis(axes.angle, Math.PI / 2, 6 * DEGREE) !== undefined ? 0 : axes.angle;
  if (angle === 0) return oval(flat.cx, flat.cy, flat.w / 2, flat.h / 2);
  const box = spans(ink, angle);
  return oval(box.cx, box.cy, box.w / 2, box.h / 2, angle);
}

/** Explicit shapes use the drag bounds. Recognition runs once at pen-up. */
export function shapePoints(shape: Shape, path: Point[]): Point[] {
  if (path.length === 0) return [];
  if (shape === "auto") return recognize(path);
  const a = point(path[0].x, path[0].y);
  const end = path[path.length - 1],
    b = point(end.x, end.y);
  if (distance(a, b) === 0) return [a];
  if (shape === "arrow") return arrow(a, b);
  if (a.x === b.x || a.y === b.y || shape === "line") return [a, b];
  if (shape === "ellipse") return ellipse(a, b);
  if (shape === "triangle") {
    const apex = point((a.x + b.x) / 2, a.y);
    return [apex, point(a.x, b.y), b, apex];
  }
  return [a, point(b.x, a.y), b, point(a.x, b.y), a];
}
