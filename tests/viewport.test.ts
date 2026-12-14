import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  blank,
  decode,
  documentLimits,
  Notebook,
  pen,
  selectionTool,
  bounds,
} from "../src/model";
import { shapePoints } from "../src/shapes";
import { drawPage, redrawChanges } from "../src/render";
import { transformSelection } from "../src/surface";

const q = (x: number, y: number) => ({ x, y, p: 0.5 });
test("native draft limits leave fixed page validation unchanged", () => {
  const page = blank();
  const book = new Notebook(page, documentLimits);
  book.apply(pen(), [q(1500, 7000), q(1600, 7100)]);
  const raw = JSON.stringify(book.page);
  assert.throws(() => decode(raw, page.id));
  assert.deepEqual(decode(raw, page.id, documentLimits), book.page);
  book.apply(pen(), [q(100, documentLimits.height + 1)]);
  assert.throws(() =>
    decode(JSON.stringify(book.page), page.id, documentLimits),
  );
});
test("native lasso, move, resize and duplicate work far below the original page", () => {
  const book = new Notebook(blank(), documentLimits);
  book.apply(pen(), [q(1350, 4050), q(1450, 4150)]);
  book.apply(selectionTool(true, false), [q(1300, 4000), q(1500, 4200)]);
  assert.equal(book.selection.length, 1);
  transformSelection(book, [q(1350, 4050), q(1380, 4090)], false);
  transformSelection(book, [q(1492, 4202), q(1592, 4302)], true);
  book.duplicate();
  assert.deepEqual(bounds(book.page.strokes, book.selection), {
    x: 1404,
    y: 4114,
    w: 200,
    h: 200,
  });
  assert.equal(book.page.strokes.length, 2);
});
test("shape tools preserve positions in document space", () => {
  const rect = shapePoints(
    "rectangle",
    [q(1550, 5000), q(1750, 5300)],
    documentLimits,
  );
  assert.deepEqual(rect, [
    q(1550, 5000),
    q(1750, 5000),
    q(1750, 5300),
    q(1550, 5300),
    q(1550, 5000),
  ]);
  assert.deepEqual(shapePoints("auto", rect, documentLimits), rect);
});
test("transparent native layers clear the visible document rectangle and skip offscreen strokes", () => {
  const book = new Notebook(blank(), documentLimits);
  book.apply(pen(), [q(100, 100)]);
  book.apply(pen(), [q(1500, 4250)]);
  book.apply(pen(), [q(100, 5200)]);
  const cleared: number[][] = [],
    painted: number[] = [];
  const ctx = {
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    stroke() {},
    lineTo() {},
    clip() {},
    rect() {},
    clearRect(...args: number[]) {
      cleared.push(args);
    },
    moveTo(_x: number, y: number) {
      painted.push(y);
    },
  } as unknown as CanvasRenderingContext2D;
  const view = { width: 1600, height: 800, top: 4000 };
  drawPage(ctx, book.page, [], view);
  assert.deepEqual(cleared, [[0, 4000, 1600, 800]]);
  assert.deepEqual(painted, [4250]);
  const before = book.page;
  book.selection = [book.page.strokes[1].id];
  book.deleteSelection();
  redrawChanges(ctx, before, book.page, view);
  assert.deepEqual(cleared[1], cleared[0]);
  assert.deepEqual(painted, [4250]);
});
