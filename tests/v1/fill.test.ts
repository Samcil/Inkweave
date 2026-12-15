import { test } from "node:test";
import * as assert from "node:assert/strict";
import { fillRegion } from "../../src/core/fill";
import { decodeStroke, encodeStroke } from "../../src/core/codec";
import { erase } from "../../src/core/eraser";
import { restyle } from "../../src/core/edit";
import { addStroke, makeStroke } from "../../src/core/notebook";
import { blankPage, type Point, type Sample, type Style } from "../../src/core/types";

const PEN: Style = { pen: "ballpoint", color: "#1e1e1e", width: 2 };
const pts = (xy: [number, number][]): Sample[] => xy.map(([x, y], i) => ({ x, y, p: 0.5, t: i * 8 }));
const circle = (cx: number, cy: number, r: number, from = 0, to = Math.PI * 2, n = 120) =>
  pts(Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(from + ((to - from) * i) / n), cy + r * Math.sin(from + ((to - from) * i) / n)]));
const line = (ax: number, ay: number, bx: number, by: number, n = 40) => pts(Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]));
const pageWith = (...strokes: Sample[][]) => strokes.reduce((p, s) => addStroke(p, makeStroke(PEN, s, 0)), blankPage());

/** Nonzero winding: inside the filled polygon? */
function inside(poly: readonly Point[], x: number, y: number) {
  let w = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    if (a.y <= y) {
      if (b.y > y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) > 0) w++;
    } else if (b.y <= y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) < 0) w--;
  }
  return w !== 0;
}
/** Share of a grid of probe points inside `poly` and inside `want`. */
function agreement(poly: readonly Point[], want: (x: number, y: number) => boolean, box: { x: number; y: number; w: number; h: number }) {
  let same = 0,
    n = 0;
  for (let y = box.y; y <= box.y + box.h; y += 4)
    for (let x = box.x; x <= box.x + box.w; x += 4) {
      n++;
      if (inside(poly, x, y) === want(x, y)) same++;
    }
  return same / n;
}

test("a tap inside a circle fills the circle, up to the ink", () => {
  const page = pageWith(circle(300, 300, 100));
  const poly = fillRegion(page, { x: 310, y: 290, p: 0.5 });
  assert.ok(poly, "filled");
  const r = (x: number, y: number) => Math.hypot(x - 300, y - 300);
  assert.ok(agreement(poly!, (x, y) => r(x, y) < 100, { x: 180, y: 180, w: 240, h: 240 }) > 0.97);
  for (const q of poly!) assert.ok(r(q.x, q.y) < 104, `point ${q.x},${q.y} stays inside the ink`);
});

test("a line through a circle splits it: each half fills on its own", () => {
  const page = pageWith(circle(300, 300, 100), line(300, 190, 300, 410));
  const left = fillRegion(page, { x: 250, y: 300, p: 0.5 })!;
  const right = fillRegion(page, { x: 350, y: 300, p: 0.5 })!;
  assert.ok(left && right);
  const r = (x: number, y: number) => Math.hypot(x - 300, y - 300);
  assert.ok(agreement(left, (x, y) => r(x, y) < 100 && x < 300, { x: 180, y: 180, w: 240, h: 240 }) > 0.96);
  assert.ok(agreement(right, (x, y) => r(x, y) < 100 && x > 300, { x: 180, y: 180, w: 240, h: 240 }) > 0.96);
  assert.ok(!inside(left, 350, 300) && !inside(right, 250, 300), "neither half spills into the other");
});

test("small gaps where a hand-drawn shape doesn't quite close are bridged; open shapes don't fill", () => {
  // A circle drawn with a 5-unit gap still fills.
  const gap = 5 / 100;
  assert.ok(fillRegion(pageWith(circle(300, 300, 100, gap, Math.PI * 2)), { x: 300, y: 300, p: 0.5 }), "small gap bridged");
  // A half-open arc does not: the fill would leak to the whole page.
  assert.equal(fillRegion(pageWith(circle(300, 300, 100, 0, Math.PI * 1.4)), { x: 300, y: 300, p: 0.5 }), undefined);
  // Nothing around the tap.
  assert.equal(fillRegion(blankPage(), { x: 300, y: 300, p: 0.5 }), undefined);
});

test("a tap on the ink itself fills nothing", () => {
  assert.equal(fillRegion(pageWith(circle(300, 300, 100)), { x: 400, y: 300, p: 0.5 }), undefined);
});

test("a ring keeps its hole: the inner circle is not covered", () => {
  const page = pageWith(circle(300, 300, 120), circle(300, 300, 50));
  const ring = fillRegion(page, { x: 300, y: 215, p: 0.5 })!;
  assert.ok(ring, "ring filled");
  assert.ok(!inside(ring, 300, 300), "the hole stays clear");
  assert.ok(inside(ring, 300, 215) && inside(ring, 385, 300));
  const r = (x: number, y: number) => Math.hypot(x - 300, y - 300);
  assert.ok(agreement(ring, (x, y) => r(x, y) < 120 && r(x, y) > 50, { x: 170, y: 170, w: 260, h: 260 }) > 0.95);
});

test("big shapes fill too (the search widens), and the polygon stays light", () => {
  const page = pageWith(line(50, 50, 950, 50), line(950, 50, 950, 1300), line(950, 1300, 50, 1300), line(50, 1300, 50, 50));
  const poly = fillRegion(page, { x: 500, y: 700, p: 0.5 })!;
  assert.ok(poly, "a page-sized box fills");
  assert.ok(poly.length < 400, `${poly.length} points`);
  assert.ok(inside(poly, 100, 100) && inside(poly, 900, 1250) && !inside(poly, 20, 20));
});

test("fills are stored with their own pen letter, erase whole, and take only colour from restyle", () => {
  const poly = fillRegion(pageWith(circle(300, 300, 100)), { x: 300, y: 300, p: 0.5 })!;
  const fill = makeStroke({ pen: "fill", color: "#fab005", width: 1 }, poly.map((q, i) => ({ ...q, t: i })), 0);
  const back = decodeStroke(encodeStroke(fill));
  assert.equal(back.style.pen, "fill");
  assert.equal(back.points.length, fill.points.length);
  // An eraser touching the middle removes the whole fill, not a slice of its edge.
  assert.deepEqual(erase([fill], [{ x: 300, y: 300, p: 0.5 }], 4, false, false, () => "x0000"), []);
  // Highlight-only erasing counts fills as highlights.
  assert.deepEqual(erase([fill], [{ x: 300, y: 300, p: 0.5 }], 4, false, true, () => "x0000"), []);
  const page = addStroke(blankPage(), fill);
  const re = restyle(page, [fill.id], { pen: "ballpoint", color: "#1971c2", width: 4 }).strokes[0];
  assert.equal(re.style.pen, "fill");
  assert.equal(re.style.color, "#1971c2");
  assert.equal(re.style.width, 1);
});
