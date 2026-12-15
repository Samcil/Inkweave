/**
 * Least-squares cubic B-splines: smooth a hand-drawn curve (a graph, a wave)
 * without moving it. Pure maths, no DOM.
 *
 * Why a least-squares B-spline rather than a Catmull-Rom or Bezier through the
 * samples: an interpolating spline passes through every sample, so it keeps the
 * hand's jitter. A B-spline with few control points cannot follow the jitter,
 * and least squares places those points so the curve stays as close to the ink
 * as it can. Fewer control points means smoother; the fit picks the fewest that
 * still follow the ink.
 */

export type Sample = { x: number; y: number; p: number };

/** Clamped, uniform knots for `count` control points of a cubic. */
function knots(count: number): number[] {
  const inner = count - 3;
  return [0, 0, 0, ...Array.from({ length: inner + 1 }, (_, i) => i / inner), 1, 1, 1];
}

/** The `count` basis weights at t in [0, 1] (Cox-de Boor; at most four are non-zero). */
function basis(knot: readonly number[], count: number, t: number): number[] {
  const w = new Array<number>(count + 3).fill(0);
  // The span holding t; t = 1 belongs to the last non-empty span.
  let span = 3;
  while (span < count - 1 && t >= knot[span + 1]) span++;
  w[span] = 1;
  for (let d = 1; d <= 3; d++) {
    for (let i = span - d; i <= span; i++) {
      const left = knot[i + d] - knot[i],
        right = knot[i + d + 1] - knot[i + 1];
      const a = left > 0 ? ((t - knot[i]) / left) * w[i] : 0;
      const b = right > 0 ? ((knot[i + d + 1] - t) / right) * w[i + 1] : 0;
      w[i] = a + b;
    }
  }
  return w.slice(0, count);
}

/** Solve a small symmetric positive system by Gaussian elimination; undefined if singular. */
function solve(a: number[][], b: number[][]): number[][] | undefined {
  const n = a.length;
  const m = a.map((row, i) => [...row, ...b[i]]);
  const cols = m[0].length;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    if (Math.abs(m[pivot][c]) < 1e-12) return undefined;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k < cols; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row.slice(n).map((v) => v / m[i][i]));
}

export type SplineFit = { control: Sample[]; rms: number; worst: number };

/**
 * Fit `count` control points to samples spaced evenly along the ink (so the
 * parameter is arc length). Both ends are weighted heavily so the curve starts
 * and ends where the pen did.
 */
export function fitSpline(samples: readonly Sample[], count: number): SplineFit | undefined {
  const n = samples.length;
  if (count < 4 || n < count) return undefined;
  const knot = knots(count);
  const ata = Array.from({ length: count }, () => new Array<number>(count).fill(0));
  const atb = Array.from({ length: count }, () => [0, 0, 0]);
  const rows = samples.map((_, i) => basis(knot, count, i / (n - 1)));
  rows.forEach((row, i) => {
    const weight = i === 0 || i === n - 1 ? 1000 : 1,
      q = samples[i];
    for (let a = 0; a < count; a++) {
      if (!row[a]) continue;
      for (let b = 0; b < count; b++) ata[a][b] += weight * row[a] * row[b];
      atb[a][0] += weight * row[a] * q.x;
      atb[a][1] += weight * row[a] * q.y;
      atb[a][2] += weight * row[a] * q.p;
    }
  });
  const solved = solve(ata, atb);
  if (!solved) return undefined;
  const control = solved.map(([x, y, p]) => ({ x, y, p }));
  let sum = 0,
    worst = 0;
  rows.forEach((row, i) => {
    const at = mix(control, row);
    const d = Math.hypot(at.x - samples[i].x, at.y - samples[i].y);
    sum += d * d;
    worst = Math.max(worst, d);
  });
  return { control, rms: Math.sqrt(sum / n), worst };
}

function mix(control: readonly Sample[], w: readonly number[]): Sample {
  let x = 0,
    y = 0,
    p = 0;
  for (let i = 0; i < control.length; i++) {
    if (!w[i]) continue;
    x += w[i] * control[i].x;
    y += w[i] * control[i].y;
    p += w[i] * control[i].p;
  }
  return { x, y, p };
}

/** `count` points along a fitted spline, both ends included. */
export function sampleSpline(control: readonly Sample[], count: number): Sample[] {
  const knot = knots(control.length);
  return Array.from({ length: count }, (_, i) => mix(control, basis(knot, control.length, i / (count - 1))));
}

/**
 * The smoothest spline that still follows the ink: the fewest control points
 * (from 4 up to `most`) whose fit is within `tolerance` RMS, or undefined if
 * even `most` control points cannot follow it that closely.
 */
export function smoothest(samples: readonly Sample[], tolerance: number, most = 24): SplineFit | undefined {
  for (let count = 4; count <= Math.min(most, samples.length); count++) {
    const fit = fitSpline(samples, count);
    if (fit && fit.rms <= tolerance) return fit;
  }
  return undefined;
}

/** `count` samples spaced evenly along the ink, pressure carried along; both ends kept. */
export function evenSamples(points: readonly Sample[], count: number): Sample[] {
  const cum = [0];
  for (let i = 1; i < points.length; i++)
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = cum[cum.length - 1];
  const out: Sample[] = [];
  let j = 1;
  for (let k = 0; k < count; k++) {
    const s = (total * k) / (count - 1);
    while (j < points.length - 1 && cum[j] < s) j++;
    const a = points[j - 1],
      b = points[j],
      span = cum[j] - cum[j - 1];
    const t = span > 0 ? Math.min(1, Math.max(0, (s - cum[j - 1]) / span)) : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: a.p + (b.p - a.p) * t });
  }
  return out;
}
