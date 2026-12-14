import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Notebook, blank, decode, tools } from "../src/model";
import { svg } from "../src/render";
import { board, block, update } from "../src/markdown";
import { Storage } from "../src/storage";
import { bind } from "../src/input";
const q = (x: number, y: number) => ({ x, y, p: 0.7 });
const circle = [q(0, 0), q(50, 0), q(50, 50), q(0, 50)];
function example() {
  const book = new Notebook(blank());
  book.apply(tools[0], [q(10, 10), q(40, 20)]);
  book.apply(tools[0], [q(90, 90)]);
  book.apply(tools[1], circle);
  return book;
}
test("lasso and undo preserve original strokes", () => {
  const b = example();
  assert.deepEqual(b.selection, [b.page.strokes[0].id]);
  const prev = b.page;
  b.apply(tools[2], [q(25, 15)]);
  assert.equal(b.page.strokes.length, 1);
  b.undo();
  assert.equal(b.page, prev);
  b.undo();
  assert.equal(b.page.strokes.length, 1);
});
test("linked strokes are protected until unlinked", () => {
  const b = example();
  b.link();
  assert.throws(() => b.apply(tools[2], [q(10, 10)]), /Unlink/);
  b.undo();
  b.apply(tools[2], [q(10, 10)]);
  assert.equal(b.page.strokes.length, 1);
});
test("portable previews contain only selected ink with pressure", () => {
  const b = example();
  const result = svg(b.page.strokes, b.selection);
  assert.match(result, /stroke-width="4.3"/);
  assert.doesNotMatch(result, /M90 /);
  assert.match(result, /fff1af/);
});
test("invalid versions and dangling stroke IDs are rejected", () => {
  const b = example();
  b.link();
  for (const change of [{ version: 2 }, { strokes: [] }]) {
    assert.throws(() =>
      decode(JSON.stringify({ ...b.page, ...change }), b.page.id),
    );
  }
});
test("save, reopen, edit, unlink and preserve surrounding Markdown", async () => {
  const note = { path: "Calculus practice.md" };
  const files = new Map([[note.path, "---\ntags: [math]\n---\n# Calculus"]]);
  const vault: any = {
    getFileByPath: (path: string) => (files.has(path) ? { path } : null),
    getAbstractFileByPath: () => true,
    read: ({ path }: typeof note) => files.get(path),
    create: (path: string, value: string) => files.set(path, value),
    modify: ({ path }: typeof note, value: string) => files.set(path, value),
    process: ({ path }: typeof note, f: (s: string) => string) =>
      files.set(path, f(files.get(path)!)),
  };
  const open = () => new Storage(vault, note as any);
  const store = open(),
    b = example(),
    r = b.link();
  store.links.set(r.id, "[[Power rule]]");
  const original = files.get(note.path)!;
  await store.save(b.page);
  const md = files.get(note.path)!;
  assert.ok(md.startsWith(original));
  assert.ok(md.includes("[[Power rule]] " + block(r.id)));
  assert.equal(board(md), b.page.id);
  const next = open(),
    copy = await next.load();
  assert.deepEqual(copy, b.page);
  files.set(note.path, md + "My solution");
  await next.save({ ...copy, regions: [] });
  assert.equal(files.get(note.path)!.includes("Power rule"), false);
  assert.ok(files.get(note.path)!.endsWith("My solution"));
  await assert.rejects(
    store.save({ ...copy, strokes: [], regions: [] }),
    /elsewhere/,
  );
});
test("refuse to remove user-edited blocks or duplicate a board", () => {
  const b = example(),
    r = b.link();
  const md = update("", null, b.page, new Map([[r.id, "[[Power rule]]"]]));
  assert.throws(
    () =>
      update(
        md.replace("[[Power", "Notes [[Power"),
        b.page,
        { ...b.page, regions: [] },
        new Map(),
      ),
    /Edited/,
  );
  assert.throws(() => board(md + md), /one writing/);
});
test("ignore palms, preserve pen pressure, handle cancelled strokes and hardware eraser", () => {
  const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
  const canvas: any = {
    getContext: () => ctx,
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400 }),
  };
  const b = new Notebook(blank());
  bind(
    canvas,
    () => tools[0],
    () => true,
    (tool, path) => b.apply(tool, path),
    () => {},
  );
  const pen = {
    pointerId: 1,
    pointerType: "pen",
    clientX: 5,
    clientY: 10,
    pressure: 0.7,
    button: 0,
    preventDefault() {},
  };
  canvas.onpointerdown({ ...pen, pointerType: "touch" });
  canvas.onpointerup(pen);
  canvas.onpointerdown(pen);
  canvas.onpointercancel(pen);
  canvas.onpointerup(pen);
  assert.equal(b.page.strokes.length, 0);
  canvas.onpointerdown(pen);
  canvas.onpointerup(pen);
  assert.deepEqual(b.page.strokes[0].points, [q(10, 20)]);
  canvas.onpointerdown({ ...pen, button: 5 });
  canvas.onpointerup(pen);
  assert.equal(b.page.strokes.length, 0);
});
