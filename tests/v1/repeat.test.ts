import { test } from "node:test";
import * as assert from "node:assert/strict";
import { repeatStep, stepBetween } from "../../src/core/repeat";
import { addStroke, duplicate, makeStroke, transformStrokes } from "../../src/core/notebook";
import { rotateStrokes } from "../../src/core/edit";
import { blankPage, type Page, type Sample } from "../../src/core/types";

const square = (x: number, y: number, s: number): Sample[] =>
  [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
    [x, y],
  ].map(([px, py], i) => ({ x: px, y: py, p: 0.5, t: i * 10 }));

function start(): { page: Page; id: string } {
  const st = makeStroke({ pen: "ballpoint", color: "#1e1e1e", width: 2 }, square(100, 100, 80), 0);
  return { page: addStroke(blankPage(), st), id: st.id };
}
const centre = (page: Page, ids: string[]) => {
  const pts = page.strokes.filter((s) => ids.includes(s.id)).flatMap((s) => s.points);
  return { x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length };
};

test("a copy slid sideways repeats the same slide: a row", () => {
  const { page, id } = start();
  const one = duplicate(page, [id], 0);
  const slid = transformStrokes(one.page, one.ids, { scale: 1, ox: 0, oy: 0, dx: 120, dy: 0 });
  const step = stepBetween(slid, [id], one.ids)!;
  assert.ok(step, "a step is found");
  const two = repeatStep(slid, one.ids, step);
  const three = repeatStep(two.page, two.ids, step);
  const xs = [[id], one.ids, two.ids, three.ids].map((ids) => Math.round(centre(three.page, ids).x));
  assert.deepEqual(xs.slice(1).map((x, i) => x - xs[i]), [120, 120, 120]);
  assert.equal(three.page.strokes.length, 4);
});

test("a copy turned and shrunk repeats as a nested spiral; widths shrink too", () => {
  const { page, id } = start();
  const one = duplicate(page, [id], 0);
  const turned = rotateStrokes(one.page, one.ids, Math.PI / 12);
  const c = centre(turned, one.ids);
  const shrunk = transformStrokes(turned, one.ids, { scale: 0.8, ox: c.x, oy: c.y, dx: 0, dy: 0 });
  const step = stepBetween(shrunk, [id], one.ids)!;
  assert.ok(Math.abs(Math.atan2(step.b, step.a) - Math.PI / 12) < 0.01, "the turn is measured");
  assert.ok(Math.abs(Math.hypot(step.a, step.b) - 0.8) < 0.01, "the shrink is measured");
  const two = repeatStep(shrunk, one.ids, step);
  const w = two.page.strokes.at(-1)!.style.width;
  assert.ok(Math.abs(w - 2 * 0.8 * 0.8) < 0.02, `width follows the size (${w})`);
});

test("no step when the copy was reshaped, and no copy off the page", () => {
  const { page, id } = start();
  const one = duplicate(page, [id], 30);
  const bent = { ...one.page, strokes: one.page.strokes.map((s) => (s.id === one.ids[0] ? { ...s, points: s.points.map((q, i) => (i === 2 ? { ...q, x: q.x + 40 } : q)) } : s)) };
  assert.equal(stepBetween(bent, [id], one.ids), undefined);
  const far = repeatStep(one.page, one.ids, { a: 1, b: 0, c: 950, d: 0 });
  assert.equal(far.page, one.page);
  assert.deepEqual(far.ids, []);
});
