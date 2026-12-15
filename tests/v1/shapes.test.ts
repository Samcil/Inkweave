import { test } from "node:test";
import * as assert from "node:assert/strict";
import { PAGE_HEIGHT as height, PAGE_WIDTH as width } from "../../src/core/types";
import { autoShape, closedShape, mergeArrowHead, shapePoints, type Shape } from "../../src/core/shapes";

const q = (x: number, y: number) => ({ x, y, p: 0.5 });
const modes: Shape[] = [
  "line",
  "rectangle",
  "triangle",
  "ellipse",
  "arrow",
  "auto",
];

test("explicit tools use drag endpoints and close polygons", () => {
  const path = [q(120, 70), q(700, 250), q(20, 10)];
  assert.deepEqual(shapePoints("line", path), [path[0], path[2]]);
  assert.deepEqual(shapePoints("rectangle", path), [
    q(120, 70),
    q(20, 70),
    q(20, 10),
    q(120, 10),
    q(120, 70),
  ]);
  assert.deepEqual(shapePoints("triangle", path), [
    q(70, 70),
    q(120, 10),
    q(20, 10),
    q(70, 70),
  ]);
  const ellipse = shapePoints("ellipse", path);
  assert.deepEqual(ellipse[0], ellipse[ellipse.length - 1]);
  for (const p of ellipse)
    assert.ok(
      Math.abs(Math.hypot((p.x - 70) / 50, (p.y - 40) / 30) - 1) < 1e-9,
    );
});

test("empty gestures, single taps and zero-area drags are well-defined", () => {
  for (const mode of modes) {
    assert.deepEqual(shapePoints(mode, []), []);
    assert.deepEqual(shapePoints(mode, [q(20, 10)]), [q(20, 10)]);
  }
  const path = [q(25, 25), q(25, 75)];
  assert.deepEqual(shapePoints("ellipse", path), path);
});

test("arrowheads and reversed drags stay on the page", () => {
  for (const mode of modes) {
    for (const path of [
      [q(10, 0), q(0, 0)],
      [q(width, height - 3), q(width, height)],
      [q(width, 0), q(0, height)],
    ]) {
      const points = shapePoints(mode, path);
      for (const p of points)
        assert.ok(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height);
      if (mode === "arrow") assert.deepEqual(points[1], path[1]);
    }
  }
});

test("snap noisy lines, hand-drawn rectangles begun mid-edge, triangles and ovals", () => {
  const line = [q(15, 10), q(33, 11), q(40, 9), q(100, 10)];
  assert.deepEqual(shapePoints("auto", line), [line[0], line[3]]);
  const rect = [
    q(50, 10),
    q(100, 11),
    q(100, 49),
    q(99, 90),
    q(0, 88),
    q(0, 10),
    q(48, 11),
  ];
  assert.deepEqual(
    shapePoints("auto", rect),
    shapePoints("rectangle", [q(0, 10), q(100, 90)]),
  );
  const triangle = [
    q(25, 10),
    q(51, 51),
    q(77, 90),
    q(50, 89),
    q(5, 90),
    q(24, 11),
  ];
  const result = shapePoints("auto", triangle);
  assert.equal(result.length, 4);
  assert.deepEqual(result[0], result[3]);
  const oval = Array.from({ length: 60 }, (_, i) => {
    const a = (i * Math.PI) / 30;
    return q(160 + 90 * Math.cos(a) + Math.sin(i), 85 + 40 * Math.sin(a));
  });
  const ellipse = shapePoints("auto", oval);
  assert.notEqual(ellipse, oval);
  assert.deepEqual(ellipse[0], ellipse[ellipse.length - 1]);
});

test("recognition preserves uncertain gestures and original pressures", () => {
  const box = shapePoints("rectangle", [q(50, 50), q(150, 150)]);
  for (const path of [
    [q(10, 10), q(17, 12), q(12, 17), q(10, 10)],
    [q(10, 10), q(80, 10), q(80, 60), q(10, 60)],
    [q(10, 10), q(100, 100), q(10, 100), q(100, 10), q(10, 10)],
    [...box, ...box],
    [{ x: 50, y: 70, p: 0.23 }, q(90, 75), q(95, 90), q(190, 90)],
  ])
    assert.equal(shapePoints("auto", path), path);
});

test("snap a nearly circular gesture without extending beyond the page", () => {
  const ring = Array.from({ length: 49 }, (_, i) => {
    const a = (i * Math.PI) / 24;
    return q(50 + 50 * Math.cos(a), 52 + 52 * Math.sin(a));
  });
  const circle = shapePoints("auto", ring);
  for (const p of circle)
    assert.ok(Math.abs(Math.hypot(p.x - 50, p.y - 52) - 50) < 1e-9);
  const retraced = [...ring, ...ring, ...ring.reverse()];
  assert.equal(shapePoints("auto", retraced), retraced);
});

// A short hook at the apex and a bowed base should not add corners.
const tall = [
  q(106, 78),
  q(94, 95),
  q(74, 142),
  q(57, 195),
  q(38, 252),
  q(44, 246),
  q(62, 241),
  q(91, 239),
  q(116, 239),
  q(130, 235),
  q(136, 230),
  q(130, 201),
  q(127, 164),
  q(126, 99),
  q(125, 84),
  q(118, 85),
  q(119, 78),
  q(111, 80),
];
const wide = [
  q(1063, 70),
  q(1016, 148),
  q(974, 220),
  q(986, 205),
  q(1000, 202),
  q(1023, 204),
  q(1053, 212),
  q(1076, 216),
  q(1102, 216),
  q(1120, 212),
  q(1125, 204),
  q(1116, 182),
  q(1094, 147),
  q(1082, 122),
  q(1079, 95),
  q(1069, 90),
  q(1072, 84),
  q(1063, 74),
];

test("recover hand-drawn triangles despite wavy bases and hooked ends in either direction", () => {
  for (const gesture of [tall, wide]) {
    for (const path of [gesture, [...gesture].reverse()]) {
      const result = shapePoints("auto", path);
      assert.equal(result.length, 4);
      assert.deepEqual(result[0], result[3]);
    }
  }
});

test("the pen recognises large triangles and boxes but preserves text and open or curved gestures", () => {
  const box = shapePoints("rectangle", [q(40, 45), q(210, 240)]);
  assert.equal(closedShape(tall).length, 4);
  assert.deepEqual(closedShape(box), box);
  assert.notEqual(closedShape(box), box);
  const small = tall.map(({ x, y }) => q(x / 3, y / 3));
  const asWritten = [
    [],
    [q(8, 4)],
    small,
    [q(50, 50), q(130, 50), q(230, 50)],
    [q(100, 50), q(170, 250), q(10, 250), q(76, 85)],
    [
      q(60, 50),
      q(130, 110),
      q(130, 180),
      q(70, 220),
      q(35, 174),
      q(40, 80),
      q(60, 50),
    ],
    shapePoints("ellipse", [q(100, 30), q(210, 280)]),
    [q(80, 100), q(94, 112), q(130, 180), q(189, 210), q(202, 152), q(76, 80)],
    [...box, ...box],
  ];
  for (const path of asWritten) assert.equal(closedShape(path), path);
});

test("auto-fix snaps a shape at pen-up but leaves letter-sized strokes as written", () => {
  // A loop drawn a little past its start, as hands do.
  const loop = (r: number) => Array.from({ length: 40 }, (_, i) => q(500 + r * Math.cos((i * 2 * Math.PI) / 36), 500 + r * Math.sin((i * 2 * Math.PI) / 36)));
  const o = loop(14); // an "o" or a zero in handwriting, 6 mm across
  assert.equal(autoShape(o), o);
  const circle = loop(80);
  assert.notEqual(autoShape(circle), circle);
  assert.deepEqual(autoShape(circle), shapePoints("auto", circle));
  const minus = [q(100, 100), q(115, 100.5), q(130, 101)]; // a minus sign
  assert.equal(autoShape(minus), minus);
  const rule = [q(100, 300), q(250, 301), q(400, 300.5)]; // a long line
  assert.equal(autoShape(rule).length, 2);
});

// --- sine waves and two-stroke arrows ------------------------------------------

type V = { x: number; y: number };

/** A seeded generator, so every jittered stroke is the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const u = (a: number, b: number) => a + (b - a) * next();
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(next(), 1e-12))) * Math.cos(2 * Math.PI * next());
  return { next, u, gauss };
}

const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (a: V, b: V) => dist(a, b) < 1e-9;

/** Lay points given in their own frame (u along, v across) on the page, turned by `angle` about (500, 700). */
function lay(points: V[], angle: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return points.map(({ x, y }) => q(500 + x * c - y * s, 700 + x * s + y * c));
}

/** A polyline through `corners`, a sample every `step` units, with the hand's jitter. */
function drawn(corners: V[], seed: number, step = 6, jitter = 1.2) {
  const r = rng(seed);
  const out: V[] = [];
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i],
      b = corners[i + 1],
      n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  out.push(corners[corners.length - 1]);
  return out.map(({ x, y }, i) => (i === 0 || i === out.length - 1 ? q(x, y) : q(x + r.gauss() * jitter, y + r.gauss() * jitter)));
}

/**
 * A sine wave as a hand draws it: uneven speed, an amplitude that swells and
 * fades by `wobble`, a baseline that drifts by `drift`, and jitter.
 */
function handSine(seed: number, periods: number, angle: number, o: { span?: number; amp?: number; drift?: number; wobble?: number } = {}) {
  const { span = 420, amp = 60, drift = 0, wobble = 0.12 } = o;
  const r = rng(seed);
  // One period starts near a zero crossing, so both turning points are inside it.
  const phase = periods <= 1 ? r.u(-0.5, 0.5) + (r.next() < 0.5 ? 0 : Math.PI) : r.u(0, 2 * Math.PI);
  const slow = r.u(0, 2 * Math.PI);
  const n = Math.round(36 * periods + 30);
  const points = Array.from({ length: n }, (_, i) => {
    const t = Math.min(1, Math.max(0, (i + (i && i < n - 1 ? r.u(-0.3, 0.3) : 0)) / (n - 1)));
    const a = amp * (1 + wobble * Math.sin(2 * Math.PI * 0.7 * t + slow));
    return { x: (t - 0.5) * span + r.gauss(), y: a * Math.sin(2 * Math.PI * periods * t + phase) + drift * (t - 0.5) + r.gauss() };
  });
  return lay(points, angle);
}

/**
 * The amplitude of a sinusoid sampled evenly along its axis, or undefined if
 * `p` is not one: every second difference then points square to the axis and
 * is proportional to the point's offset from the midline (and opposite to it).
 */
function sineAmplitude(p: V[]): number | undefined {
  if (p.length < 24 || same(p[0], p[p.length - 1])) return undefined;
  const d2 = p.slice(1, -1).map((b, i) => ({ x: p[i].x - 2 * b.x + p[i + 2].x, y: p[i].y - 2 * b.y + p[i + 2].y }));
  const big = d2.reduce((m, d) => (Math.hypot(d.x, d.y) > Math.hypot(m.x, m.y) ? d : m));
  const l = Math.hypot(big.x, big.y);
  if (l < 1e-6) return undefined;
  const n = { x: big.x / l, y: big.y / l };
  if (d2.some((d) => Math.abs(d.x * n.y - d.y * n.x) > l * 1e-6)) return undefined;
  const v = p.slice(1, -1).map((b) => b.x * n.x + b.y * n.y),
    w = d2.map((d) => d.x * n.x + d.y * n.y);
  const mv = v.reduce((a, b) => a + b, 0) / v.length,
    mw = w.reduce((a, b) => a + b, 0) / w.length;
  let vv = 0,
    vw = 0;
  for (let i = 0; i < v.length; i++) (vv += (v[i] - mv) ** 2), (vw += (v[i] - mv) * (w[i] - mw));
  const slope = vw / vv;
  if (!(slope < -1e-6)) return undefined;
  if (v.some((x, i) => Math.abs(mw + slope * (x - mv) - w[i]) > l * 1e-6)) return undefined;
  const all = p.map((b) => b.x * n.x + b.y * n.y);
  return (Math.max(...all) - Math.min(...all)) / 2;
}

test("hand-drawn sine waves of one to four periods, any way round, snap to a clean sinusoid", () => {
  const cases = [
    { periods: 1, angle: 0, span: 300, amp: 70 },
    { periods: 1.5, angle: 0.5, span: 360, amp: 60 },
    { periods: 2, angle: 0, span: 420, amp: 55 },
    { periods: 2, angle: Math.PI / 2, span: 420, amp: 55 },
    { periods: 2.5, angle: -1.2, span: 480, amp: 50 },
    { periods: 3, angle: 2.0, span: 540, amp: 45, drift: 30 },
    { periods: 4, angle: 0.03, span: 640, amp: 40 },
    { periods: 3, angle: Math.PI, span: 500, amp: 60, wobble: 0.2 },
  ];
  cases.forEach((c, i) => {
    for (const seed of [11, 12, 13]) {
      const ink = handSine(seed * 100 + i, c.periods, c.angle, c);
      const out = autoShape(ink);
      const label = `${c.periods} periods at ${c.angle.toFixed(2)} (seed ${seed})`;
      const amp = sineAmplitude(out);
      assert.ok(amp !== undefined, `${label}: not a sinusoid (${out === ink ? "left freehand" : `${out.length} points`})`);
      // Sampled densely enough to look smooth.
      assert.ok(out.length >= 24 * c.periods, `${label}: only ${out.length} points`);
      assert.ok(Math.abs(amp - c.amp) <= c.amp * 0.15, `${label}: amplitude ${amp.toFixed(1)}, drawn ${c.amp}`);
      // It spans what was drawn: each end lies across the axis from the ink's end.
      const reach = Math.max(c.amp * 0.35, 12);
      assert.ok(dist(out[0], ink[0]) < reach, `${label}: starts ${dist(out[0], ink[0]).toFixed(1)} from the ink`);
      assert.ok(dist(out[out.length - 1], ink[ink.length - 1]) < reach, `${label}: ends ${dist(out[out.length - 1], ink[ink.length - 1]).toFixed(1)} from the ink`);
      for (const p of out) assert.ok(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height);
    }
  });
});

test("a nearly level wave is levelled, and the drawn order is kept", () => {
  const ink = handSine(7, 2, 0.06, { span: 420, amp: 50, wobble: 0 });
  const out = autoShape(ink);
  assert.ok(sineAmplitude(out) !== undefined);
  // Level: the second differences point straight up or down.
  const d = { x: out[0].x - 2 * out[1].x + out[2].x, y: out[0].y - 2 * out[1].y + out[2].y };
  assert.ok(Math.abs(d.x) < 1e-6 * Math.hypot(d.x, d.y) + 1e-9, "not level");
  assert.ok(out[0].x < out[out.length - 1].x, "direction lost");
  const back = autoShape([...ink].reverse());
  assert.ok(back[0].x > back[back.length - 1].x, "reversed direction lost");
});

test("arcs, parabolas, lines, zigzags and handwriting loops do not become sine waves", () => {
  const r = rng(5);
  const arc = Array.from({ length: 60 }, (_, i) => {
    const a = -Math.PI * 0.4 + (Math.PI * 0.8 * i) / 59;
    return q(500 + 180 * Math.cos(a) + r.gauss(), 600 + 180 * Math.sin(a) + r.gauss());
  });
  const parabola = Array.from({ length: 60 }, (_, i) => {
    const x = -1 + (2 * i) / 59;
    return q(500 + 160 * x + r.gauss(), 500 + 180 * x * x + r.gauss());
  });
  const line = drawn([{ x: 120, y: 300 }, { x: 640, y: 340 }], 6);
  const w = drawn([{ x: 200, y: 300 }, { x: 260, y: 460 }, { x: 320, y: 340 }, { x: 380, y: 460 }, { x: 440, y: 300 }], 7);
  const teeth = drawn(Array.from({ length: 7 }, (_, i) => ({ x: 150 + i * 70, y: i % 2 ? 520 : 440 })), 8);
  // Cursive l l: loops (a prolate trochoid), so it doubles back along its axis.
  const loops = Array.from({ length: 120 }, (_, i) => {
    const t = -Math.PI + (4 * Math.PI * i) / 119;
    return q(300 + 30 * (t - 1.8 * Math.sin(t)) + r.gauss(), 700 - 70 * Math.cos(t) + r.gauss());
  });
  const cases: [string, ReturnType<typeof q>[]][] = [["arc", arc], ["parabola", parabola], ["line", line], ["W", w], ["zigzag", teeth], ["cursive loops", loops]];
  for (const [name, ink] of cases) {
    const out = autoShape(ink);
    assert.equal(sineAmplitude(out), undefined, `${name} became a sine wave`);
  }
  assert.equal(autoShape(line).length, 2);
});

// Two-stroke arrows: a shaft, then a V drawn at one end.

/** A V whose apex is at `apex`, its arms `arm` long at `spread` either side of `back` (radians). */
function vee(apex: V, back: number, arm: number, spread: number, seed: number, arms: [number, number] = [1, 1]) {
  const end = (side: number, k: number) => ({ x: apex.x + arm * k * Math.cos(back + side * spread), y: apex.y + arm * k * Math.sin(back + side * spread) });
  return drawn([end(1, arms[0]), apex, end(-1, arms[1])], seed, 3, 0.6);
}

/** Checks `out` is a clean one-stroke arrow from `tail` to `tip`: [tail, tip, wing, tip, wing]. */
function isArrow(out: V[] | undefined, tail: V, tip: V, label: string) {
  assert.ok(out, `${label}: not merged`);
  assert.equal(out.length, 5, label);
  assert.ok(same(out[1], out[3]), `${label}: wings do not meet at the tip`);
  assert.ok(dist(out[0], tail) < 1e-6, `${label}: tail moved`);
  assert.ok(dist(out[1], tip) < 1e-6, `${label}: tip is not the shaft's end`);
  const l1 = dist(out[2], out[1]),
    l2 = dist(out[4], out[1]);
  assert.ok(Math.abs(l1 - l2) < 1e-6, `${label}: wings differ`);
  // Both wings sit the same angle off the shaft, on opposite sides, pointing back.
  const ux = (tail.x - tip.x) / dist(tail, tip),
    uy = (tail.y - tip.y) / dist(tail, tip);
  const along = (w: V) => ((w.x - tip.x) * ux + (w.y - tip.y) * uy) / dist(w, tip);
  const side = (w: V) => Math.sign(ux * (w.y - tip.y) - uy * (w.x - tip.x));
  assert.ok(Math.abs(along(out[2]) - along(out[4])) < 1e-6, `${label}: asymmetric wings`);
  assert.ok(along(out[2]) > Math.cos(40 * (Math.PI / 180)), `${label}: wings open too wide`);
  assert.notEqual(side(out[2]), side(out[4]), `${label}: wings on one side`);
  return l1 * along(out[2]);
}

test("a V drawn at either end of a separate shaft merges into one clean arrow", () => {
  const tail = q(200, 300),
    tip = q(620, 420);
  const shaft = drawn([tail, tip], 21);
  const back = Math.atan2(tail.y - tip.y, tail.x - tip.x);
  // Head at the end, its apex a little off the tip, arms 40 long at 30 degrees.
  const head = vee({ x: tip.x + 4, y: tip.y - 3 }, back, 40, 30 * (Math.PI / 180), 22);
  const length = isArrow(mergeArrowHead(shaft, head), tail, tip, "at the end");
  assert.ok(Math.abs(length - 40 * Math.cos(30 * (Math.PI / 180))) < 8, `head ${length.toFixed(1)} long`);
  // Head at the start: the arrow points the other way and starts at the far end.
  const head2 = vee({ x: tail.x - 3, y: tail.y + 2 }, back + Math.PI, 36, 35 * (Math.PI / 180), 23);
  isArrow(mergeArrowHead(shaft, head2), tip, tail, "at the start");
  // Drawn the other way round, as a ">" whose arms are uneven.
  const head3 = vee({ x: tip.x, y: tip.y }, back, 45, 25 * (Math.PI / 180), 24, [1, 0.7]);
  isArrow(mergeArrowHead(shaft, [...head3].reverse()), tail, tip, "uneven arms");
});

test("two-stroke arrows merge when turned any way, and after auto-fix straightened the pieces", () => {
  for (const angle of [0.4, 2.3, -2.9, Math.PI / 2]) {
    const tail = q(500 - 200 * Math.cos(angle), 700 - 200 * Math.sin(angle)),
      tip = q(500 + 200 * Math.cos(angle), 700 + 200 * Math.sin(angle));
    const shaft = drawn([tail, tip], 31);
    const head = vee(tip, angle + Math.PI, 50, 28 * (Math.PI / 180), 32);
    isArrow(mergeArrowHead(shaft, head), tail, tip, `turned ${angle.toFixed(2)}`);
    // Auto-fix has already made the shaft a line and the V an angle.
    const line = autoShape(shaft),
      angled = autoShape(head);
    assert.equal(line.length, 2);
    isArrow(mergeArrowHead(line, angled), tail, tip, `pre-snapped, turned ${angle.toFixed(2)}`);
  }
});

test("a V at the end of a curved shaft gets a clean head on the curve", () => {
  const r = rng(41);
  const arc = Array.from({ length: 60 }, (_, i) => {
    const a = Math.PI + (Math.PI * 0.6 * i) / 59;
    return q(500 + 200 * Math.cos(a) + r.gauss() * 0.6, 700 + 200 * Math.sin(a) + r.gauss() * 0.6);
  });
  const end = arc[arc.length - 1],
    before = arc[arc.length - 6];
  const head = vee(end, Math.atan2(before.y - end.y, before.x - end.x), 40, 30 * (Math.PI / 180), 42);
  const out = mergeArrowHead(arc, head);
  assert.ok(out, "not merged");
  const n = out.length;
  assert.ok(n > 8, "the curve was lost");
  // [...curve, wing, tip, wing]: the tip is the curve's end, the wings even.
  assert.ok(same(out[n - 4], out[n - 2]), "the head is not at the curve's end");
  assert.ok(dist(out[n - 2], end) < 6, "the tip left the shaft's end");
  assert.ok(Math.abs(dist(out[n - 3], out[n - 2]) - dist(out[n - 1], out[n - 2])) < 1e-6, "wings differ");
  assert.ok(dist(out[0], arc[0]) < 6, "the tail moved");
});

test("strokes that are not a head at a shaft's end do not merge", () => {
  const tail = q(200, 300),
    tip = q(620, 420);
  const shaft = drawn([tail, tip], 51);
  const back = Math.atan2(tail.y - tip.y, tail.x - tip.x),
    spread = 30 * (Math.PI / 180);
  const cases: [string, ReturnType<typeof q>[]][] = [
    // A V far from either end of the shaft.
    ["far away", vee({ x: 420, y: 700 }, back, 40, spread, 52)],
    // A V beside the middle of the shaft.
    ["at the middle", vee({ x: 410, y: 340 }, back, 40, spread, 53)],
    // One short straight stroke near the tip: one wing, not a V.
    ["one wing", drawn([tip, { x: tip.x - 35, y: tip.y - 25 }], 54)],
    // A V at the tip that opens forwards, away from the shaft.
    ["opening forwards", vee(tip, back + Math.PI, 40, spread, 55)],
    // A V at the tip whose arms stand square to the shaft.
    ["square to the shaft", vee(tip, back + Math.PI / 2, 40, spread, 56)],
    // A V too big to be a head for this shaft.
    ["too big", vee(tip, back, 380, spread, 57)],
  ];
  for (const [name, head] of cases) assert.equal(mergeArrowHead(shaft, head), undefined, name);
  // The shaft and the head swapped: a V is not a shaft.
  const head = vee(tip, back, 40, spread, 58);
  assert.equal(mergeArrowHead(head, shaft), undefined, "swapped");
  assert.equal(mergeArrowHead([], head), undefined, "empty shaft");
  assert.equal(mergeArrowHead(shaft, []), undefined, "empty head");
});

test("a second V at the other end makes a double arrow; one where a head already is is refused", () => {
  const tail = q(200, 300),
    tip = q(620, 420);
  const shaft = drawn([tail, tip], 61);
  const back = Math.atan2(tail.y - tip.y, tail.x - tip.x),
    spread = 30 * (Math.PI / 180);
  const one = mergeArrowHead(shaft, vee(tip, back, 40, spread, 62));
  assert.ok(one);
  const two = mergeArrowHead(one, vee(tail, back + Math.PI, 40, spread, 63));
  assert.ok(two, "not merged");
  // [wing, tail, wing, tail, tip, wing, tip, wing], as a one-stroke double arrow is drawn.
  assert.equal(two.length, 8);
  assert.ok(same(two[1], two[3]) && same(two[4], two[6]));
  assert.ok(dist(two[1], tail) < 1e-6 && dist(two[4], tip) < 1e-6);
  assert.deepEqual(two.slice(5), one.slice(2, 3).concat(one.slice(3)));
  assert.equal(mergeArrowHead(one, vee(tip, back, 40, spread, 64)), undefined, "a second head at the tip");
  assert.equal(mergeArrowHead(two, vee(tail, back + Math.PI, 40, spread, 65)), undefined, "a third head");
});
