import { test } from "node:test";
import * as assert from "node:assert/strict";
import { decode, Notebook, pen, lasso, blank, bounds } from "../src/model";
import { readPrefs } from "../src/preferences";
import { transformSelection } from "../src/surface";

const p = (x: number, y: number) => ({ x, y, p: 0.5 });
test("legacy unstyled strokes can be mixed with styled strokes without rewriting the originals", () => {
  const first = { id: crypto.randomUUID(), points: [p(33, 57)] };
  const page = { ...blank(), strokes: [first] };
  const book = new Notebook(decode(JSON.stringify(page), page.id));
  book.apply(pen(readPrefs().highlighter), [p(40, 80), p(90, 80)]);
  assert.deepEqual(
    decode(JSON.stringify(book.page), page.id).strokes[0],
    first,
  );
});
test("a resize drag and move preserve a linked group through save, undo and redo", () => {
  const book = new Notebook(blank());
  book.apply(pen(), [p(100, 80), p(200, 180)]);
  book.apply(lasso, [p(150, 130)]);
  const r = book.link();
  book.selection = r.ids;
  transformSelection(book, [p(212, 192), p(312, 292)], true);
  transformSelection(book, [p(150, 130), p(50, 50)], false);
  assert.deepEqual(bounds(book.page.strokes, r.ids), {
    x: 0,
    y: 0,
    w: 200,
    h: 200,
  });
  const final = book.page;
  book.undo();
  book.redo();
  assert.deepEqual(decode(JSON.stringify(book.page), book.page.id), final);
});
test("invalid tool settings fall back to writable defaults", () => {
  const prefs = readPrefs({
    pen: { color: "bad", kind: "pen", size: 0 },
    radius: -1,
    mode: "Eraser",
    favourites: [null as any],
  });
  assert.deepEqual(prefs, readPrefs());
});
