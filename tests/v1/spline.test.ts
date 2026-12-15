import * as assert from "node:assert/strict";
import { test } from "node:test";
import { evenSamples, fitSpline, sampleSpline, smoothest, type Sample } from "../../src/core/spline";

const wave = (n: number, noise = 0): Sample[] => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return { x: t * 400, y: 80 * Math.sin(2 * Math.PI * t) + noise * rand(), p: 0.5 };
  });
};

test("a spline fit starts and ends where the ink does", () => {
  const ink = wave(120, 3);
  const fit = fitSpline(ink, 8)!;
  const out = sampleSpline(fit.control, 50);
  assert.ok(Math.hypot(out[0].x - ink[0].x, out[0].y - ink[0].y) < 0.5);
  assert.ok(Math.hypot(out[49].x - ink[119].x, out[49].y - ink[119].y) < 0.5);
});

test("a clean curve is followed exactly; a noisy one is smoothed, not chased", () => {
  const clean = smoothest(wave(160), 0.5)!;
  assert.ok(clean.rms < 0.5 && clean.control.length <= 10, `clean: ${clean.control.length} points, rms ${clean.rms}`);
  const noisy = smoothest(wave(160, 4), 3)!;
  // Fewer control points than samples by far: the jitter cannot be followed.
  assert.ok(noisy.control.length <= 10, `noisy: ${noisy.control.length} control points`);
  const truth = wave(160);
  const out = sampleSpline(noisy.control, 160);
  const off = Math.max(...out.map((q, i) => Math.abs(q.y - truth[i].y)));
  assert.ok(off < 4, `smoothed curve strays ${off.toFixed(2)} from the true wave`);
});

test("pressure is carried through the fit", () => {
  const ink = wave(100).map((q, i) => ({ ...q, p: i / 99 }));
  const out = sampleSpline(fitSpline(ink, 6)!.control, 11);
  assert.ok(out[0].p < 0.05 && out[10].p > 0.95 && Math.abs(out[5].p - 0.5) < 0.05);
});

test("even samples keep both ends and space the rest evenly", () => {
  const ink: Sample[] = [{ x: 0, y: 0, p: 0 }, { x: 10, y: 0, p: 1 }, { x: 10, y: 30, p: 1 }];
  const even = evenSamples(ink, 5);
  assert.deepEqual(even[0], ink[0]);
  assert.deepEqual(even[4], ink[2]);
  assert.ok(Math.abs(even[1].x - 10) < 1e-9 && Math.abs(even[1].y) < 1e-9 && even[1].p === 1);
});
