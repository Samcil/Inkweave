import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  blank,
  bounds,
  decode,
  eraser,
  Notebook,
  pen,
  rectanglePath,
  selectionTool,
  Style,
  tools,
} from "../src/model";

const q = (x: number, y = 50, p = 0.5) => ({ x, y, p });
const style: Style = {
  color: "#fca123",
  kind: "highlighter",
  size: 8,
  opacity: 0.3,
};
function example() {
  const b = new Notebook({ ...blank(), paper: "grid" });
  b.apply(pen({ ...style, kind: "pen" }), [q(0, 50, 0), q(100, 50, 1)]);
  return b;
}
test("a fast eraser gesture clips sparse strokes and retains pressure and style", () => {
  const b = example();
  const before = b.page;
  b.apply(eraser(10, false, false), [q(50, 0), q(50, 100)]);
  const after = b.page;
  assert.deepEqual(
    after.strokes.map((s) => s.points),
    [
      [q(0, 50, 0), q(40, 50, 0.4)],
      [q(60, 50, 0.6), q(100, 50, 1)],
    ],
  );
  for (const s of after.strokes)
    assert.deepEqual(s.style, { ...style, kind: "pen" });
  assert.deepEqual(decode(JSON.stringify(after), after.id), after);
  b.undo();
  assert.equal(b.page, before);
  b.redo();
  assert.equal(b.page, after);
});
test("one swipe cuts multiple gaps, including a retraced path, without joining the pieces", () => {
  const b = example();
  b.apply(eraser(5, false, false), [
    q(25, 0),
    q(25, 100),
    q(75, 100),
    q(75, 0),
    q(75, 100),
  ]);
  assert.deepEqual(
    b.page.strokes.map((s) => s.points.map((p) => p.x)),
    [
      [0, 20],
      [30, 70],
      [80, 100],
    ],
  );
});
test("taps, multisegment ink, dots, and highlight-only erasure", () => {
  const b = new Notebook(blank());
  b.apply(pen(), [q(50)]);
  b.apply(pen(style), [q(50)]);
  b.apply(pen(style), [q(30), q(45), q(50), q(55), q(70)]);
  const dot = b.page.strokes[0];
  b.apply(eraser(10, false, true), [q(50)]);
  assert.equal(b.page.strokes[0], dot);
  assert.deepEqual(
    b.page.strokes.slice(1).map((s) => s.points),
    [
      [q(30), q(36)],
      [q(64), q(70)],
    ],
  );
  b.apply(eraser(10, true, false), [q(50)]);
  assert.equal(b.page.strokes.length, 2);
  b.apply(eraser(11, true, false), [q(50)]);
  assert.equal(b.page.strokes.length, 0);
});
test("an eraser miss keeps redo, a new stroke invalidates redo", () => {
  const b = example();
  b.undo();
  b.apply(eraser(10, true, false), [q(0)]);
  assert.equal(b.future.length, 1);
  b.apply(pen(), [q(30)]);
  assert.equal(b.future.length, 0);
});
test("lasso selects sparse lines by crossing or tap, transforms keep linked IDs, duplicates are independent", () => {
  const b = example(),
    source = b.page.strokes[0];
  b.apply(pen(), [q(55, 54)]);
  b.apply(tools[1], [q(45, 40), q(65, 40), q(65, 60), q(45, 60)]);
  assert.equal(b.selection.length, 2);
  const r = b.link();
  b.apply(tools[1], [q(55, 54)]);
  assert.deepEqual(b.selection, [b.page.strokes[1].id]);
  b.apply(tools[1], [q(50)]);
  assert.deepEqual(b.selection, [source.id]);
  assert.throws(() => b.deleteSelection(), /Unlink/);
  assert.throws(() => b.apply(eraser(5, false, false), [q(45)]), /Unlink/);
  b.selection = r.ids;
  b.transform(100, 50, 2);
  assert.deepEqual(b.selection, r.ids);
  assert.deepEqual(bounds(b.page.strokes, r.ids), {
    x: 100,
    y: 100,
    w: 200,
    h: 8,
  });
  const transformed = b.page;
  b.duplicate();
  assert.equal(b.selection.length, 2);
  assert.deepEqual(bounds(b.page.strokes, b.selection), {
    x: 124,
    y: 124,
    w: 200,
    h: 8,
  });
  b.deleteSelection();
  assert.deepEqual(b.page, transformed);
  assert.deepEqual(decode(JSON.stringify(b.page), b.page.id), b.page);
});
test("transform keeps geometry on the page as a group", () => {
  const b = example();
  b.apply(tools[1], [q(50)]);
  b.transform(-12, 999, 99);
  assert.deepEqual(bounds(b.page.strokes, b.selection), {
    x: 0,
    y: 800,
    w: 1200,
    h: 0,
  });
});
test("reject invalid style and paper metadata during loading", () => {
  const page = example().page;
  for (const invalid of [
    { size: 0 },
    { kind: "ink" },
    { color: '" unsafe' },
    { opacity: 2 },
    { opacity: "0.5" },
  ]) {
    const raw = JSON.stringify({
      ...page,
      strokes: [{ ...page.strokes[0], style: { ...style, ...invalid } }],
    });
    assert.throws(() => decode(raw, page.id), /Invalid/);
  }
  assert.throws(
    () => decode(JSON.stringify({ ...page, paper: "bad" }), page.id),
    /Invalid/,
  );
});

test("rectangle follows drag endpoints in either direction and includes boundary dots", () => {
  const b = example();
  b.apply(pen(), [q(40, 40)]);
  b.apply(pen(), [q(45, 50), q(60, 55)]);
  b.apply(pen(), [q(35, 55), q(45, 70)]); // bounding boxes overlap, lines never touch
  const [crossing, dot, line] = b.page.strokes;
  const path = [q(60, 60), q(80, 10), q(40, 40)];
  assert.deepEqual(rectanglePath(path), [
    q(60, 60),
    q(40, 60),
    q(40, 40),
    q(60, 40),
  ]);
  assert.deepEqual(rectanglePath([]), []);
  for (const drag of [path, path.slice().reverse()]) {
    b.apply(selectionTool(true, true), drag);
    assert.deepEqual(b.selection, [crossing.id, dot.id, line.id]);
    b.apply(selectionTool(true, false), drag);
    assert.deepEqual(b.selection, [dot.id, line.id]);
  }
  b.apply(selectionTool(true, false), [q(15, 50)]);
  assert.deepEqual(b.selection, [crossing.id]);
});
test("full lasso detects excursions across a concave notch between samples", () => {
  const b = new Notebook(blank());
  const loop = [
    q(0, 0),
    q(100, 0),
    q(100, 100),
    q(60, 100),
    q(60, 30),
    q(40, 30),
    q(40, 100),
    q(0, 100),
  ];
  b.apply(pen(), [q(20, 60), q(80, 60)]);
  b.apply(pen(), [q(20, 60), q(40, 30), q(60, 30), q(80, 60)]);
  b.apply(pen(), [q(50, 70)]);
  b.apply(pen(), [q(40, 100)]);
  const [crossing, along, , corner] = b.page.strokes;
  b.apply(selectionTool(false, false), loop);
  assert.deepEqual(b.selection, [along.id, corner.id]);
  b.apply(selectionTool(false, true), loop);
  assert.deepEqual(b.selection, [crossing.id, along.id, corner.id]);
});
