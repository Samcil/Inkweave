import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Point, Style } from "../src/model";
import { drawStroke, svg } from "../src/render";

const points: Point[] = [
  { x: 1, y: 2, p: 0 },
  { x: 3, y: 10, p: 0.5 },
  { x: 10, y: 8, p: 1 },
];
const style: Style = {
  kind: "highlighter",
  color: "#f8a232",
  size: 15,
  opacity: 0.5,
};

test("one highlighter path blends evenly through corners and restores alpha", () => {
  const alpha: number[] = [];
  const ctx = {
    globalAlpha: 1,
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    stroke() {
      alpha.push(this.globalAlpha);
    },
  };
  drawStroke(ctx as unknown as CanvasRenderingContext2D, points, style);
  assert.deepEqual(alpha, [0.5]);
  assert.equal(ctx.globalAlpha, 1);
  const markup = svg([{ id: "a", points, style }]);
  assert.match(markup, /stroke="#f8a232" opacity="0.5"/);
  assert.equal(markup.match(/stroke-width="15"/g)?.length, 1);
  assert.match(markup, /Q3 10/);
});

test("pressure varies pen width but mono strokes keep a fixed width", () => {
  const pen = svg([
    { id: "a", points, style: { ...style, kind: "pen", size: 3.5 } },
  ]);
  for (const w of [1.5, 3.5, 5.5])
    assert.ok(pen.includes('stroke-width="' + w + '"'));
  const mono = svg([{ id: "a", points, style: { ...style, kind: "mono" } }]);
  assert.equal(mono.match(/stroke-width=/g)?.length, 1);
  assert.match(mono, /opacity="1"/);
});

test("paper patterns apply to the full page, never to linked excerpts", () => {
  assert.doesNotMatch(svg([], undefined, "plain"), /<pattern/);
  assert.match(svg([]), /<circle/);
  assert.match(svg([], undefined, "grid"), /V32/);
  assert.doesNotMatch(svg([], undefined, "ruled"), /V32/);
  const crop = svg(
    [{ id: "a", points: [points[0]], style: { ...style, size: 128 } }],
    ["a"],
    "grid",
  );
  assert.doesNotMatch(crop, /<pattern/);
  assert.match(crop, /fff1af/);
  assert.ok(Number(crop.match(/width="(\d+)"/)?.[1]) >= 128);
});

test("SVG contains no unchecked color strings", () => {
  const bad = { ...style, color: '"/><script>alert(1)</script>' };
  assert.doesNotMatch(svg([{ id: "a", points, style: bad }]), /script/);
});
