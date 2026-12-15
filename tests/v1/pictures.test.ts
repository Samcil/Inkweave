// Pictures on pages: images and PDF pages placed beneath the ink.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { importPdf, parseClip, pasteStrokes, placePicture } from "../../src/core/edit";
import { FormatError, parseNotebook, serializeNotebook } from "../../src/core/format";
import {
  addStroke,
  duplicate,
  makeStroke,
  mergeDocs,
  removeStrokes,
  selectIn,
  selectionBox,
  transformStrokes,
} from "../../src/core/notebook";
import { blankPage, type Item, type Page, type Sample } from "../../src/core/types";

const head = "---\ninkweave: notebook\n---\n\n";
const pic = (over: Partial<Item> = {}): Item => ({ id: "pic1", src: "Files/cat.png", x: 100, y: 200, w: 300, h: 150, ...over });
const withItems = (...items: Item[]): Page => ({ ...blankPage(), items });
const dot = (x: number, y: number): Sample[] => [{ x, y, p: 0.5, t: 0 }];

test("pictures round-trip: a visible link line for Obsidian, the placement hidden", () => {
  const page = withItems(pic(), pic({ id: "pdf1", src: "Papers/a b.pdf#page=3", x: 0, y: 0, w: 1000, h: 1414, locked: true }));
  const text = serializeNotebook(head, { pages: [page] });
  assert.match(text, /^- attachment \[\[Files\/cat\.png\]\] \^iw-pic1$/m);
  assert.match(text, /^- attachment \[\[Papers\/a b\.pdf#page=3\]\] \^iw-pdf1$/m);
  assert.match(text, /^! pic1 100 200 300 150$/m);
  assert.match(text, /^! pdf1 0 0 1000 1414 locked$/m);
  const back = parseNotebook(text).doc.pages[0];
  assert.deepEqual(back.items, page.items);
  assert.equal(serializeNotebook(head, { pages: [back] }), text);
});

test("a page without pictures is written exactly as before", () => {
  const page = blankPage();
  const text = serializeNotebook(head, { pages: [page] });
  assert.doesNotMatch(text, /attachment|^! /m);
  assert.equal(parseNotebook(text).doc.pages[0].items, undefined);
});

test("deleting a picture's link line removes the picture; a bad placement line is an error", () => {
  const text = serializeNotebook(head, { pages: [withItems(pic())] });
  const unlinked = text.replace(/^- attachment .*\n/m, "");
  assert.equal(parseNotebook(unlinked).doc.pages[0].items, undefined);
  assert.throws(() => parseNotebook(text.replace("! pic1 100 200 300 150", "! pic1 100 two 300 150")), FormatError);
  assert.throws(() => parseNotebook(text.replace("! pic1 100 200 300 150", "! pic1 100 200 0 150")), FormatError);
});

test("the lasso selects pictures by tap or loop, never a locked background", () => {
  const page = withItems(pic({ id: "back", x: 0, y: 0, w: 1000, h: 1414, locked: true }), pic());
  assert.deepEqual(selectIn(page, [{ x: 150, y: 250, p: 0.5 }]), ["pic1"]);
  assert.deepEqual(selectIn(page, [{ x: 900, y: 900, p: 0.5 }]), []);
  const loop = [
    { x: 50, y: 150, p: 0.5 },
    { x: 450, y: 150, p: 0.5 },
    { x: 450, y: 400, p: 0.5 },
    { x: 50, y: 400, p: 0.5 },
    { x: 50, y: 150, p: 0.5 },
  ];
  assert.deepEqual(selectIn(page, loop), ["pic1"]);
  // Ink on top of a picture wins a tap.
  const inked = addStroke(page, makeStroke({ pen: "fountain", color: "auto", width: 4 }, dot(150, 250), 1));
  assert.deepEqual(selectIn(inked, [{ x: 150, y: 250, p: 0.5 }]), [inked.strokes[0].id]);
});

test("move, resize, duplicate and delete apply to selected pictures", () => {
  let page = addStroke(withItems(pic()), makeStroke({ pen: "fountain", color: "auto", width: 4 }, [...dot(500, 500), ...dot(520, 520)], 1));
  const ids = ["pic1", page.strokes[0].id];
  assert.deepEqual(selectionBox(page, ids), { x: 100, y: 200, w: 420, h: 320 });
  page = transformStrokes(page, ids, { scale: 1, ox: 0, oy: 0, dx: 10, dy: 20 });
  assert.deepEqual(page.items![0], pic({ x: 110, y: 220 }));
  page = transformStrokes(page, ["pic1"], { scale: 2, ox: 110, oy: 220, dx: 0, dy: 0 });
  assert.deepEqual(page.items![0], pic({ x: 110, y: 220, w: 600, h: 300 }));
  const dup = duplicate(page, ["pic1"]);
  assert.equal(dup.page.items!.length, 2);
  assert.notEqual(dup.ids[0], "pic1");
  assert.equal(dup.page.items![1].src, "Files/cat.png");
  const gone = removeStrokes(dup.page, ["pic1", ...dup.ids]);
  assert.equal(gone.items, undefined);
  assert.equal(gone.strokes.length, 1);
});

test("placing a picture fits it on the page, keeps its shape and centres it", () => {
  const { page, id } = placePicture(blankPage(), "big.png", { w: 4000, h: 2000 }, { x: 500, y: 300 });
  const item = page.items!.find((i) => i.id === id)!;
  assert.equal(item.w, 600); // at most 60% of the page width
  assert.equal(item.h, 300);
  assert.deepEqual([item.x + item.w / 2, item.y + item.h / 2], [500, 300]);
  const edge = placePicture(blankPage(), "small.png", { w: 100, h: 50 }, { x: 990, y: 5 }).page.items![0];
  assert.deepEqual([edge.x, edge.y, edge.w, edge.h], [900, 0, 100, 50]);
});

test("importing a PDF adds one locked page per PDF page, in order, after the given page", () => {
  const start = { pages: [blankPage(), blankPage()] };
  const doc = importPdf(start, 0, "Papers/a.pdf", [
    { w: 612, h: 792 },
    { w: 842, h: 595 },
  ]);
  assert.equal(doc.pages.length, 4);
  assert.equal(doc.pages[0], start.pages[0]);
  assert.equal(doc.pages[3], start.pages[1]);
  const [p1, p2] = [doc.pages[1], doc.pages[2]];
  assert.deepEqual([p1.width, p1.height, p1.paper], [1000, 1294, "plain"]);
  assert.deepEqual(p1.items![0], { id: p1.items![0].id, src: "Papers/a.pdf#page=1", x: 0, y: 0, w: 1000, h: 1294, locked: true });
  assert.equal(p2.items![0].src, "Papers/a.pdf#page=2");
  assert.equal(p2.height, 707);
});

test("a merge keeps pictures and paper colour we added while the file changed elsewhere", () => {
  const base = { pages: [blankPage()] };
  const ours = { pages: [{ ...base.pages[0], tint: "cream" as const, items: [pic()] }] };
  const theirs = { pages: [addStroke(base.pages[0], makeStroke({ pen: "fountain", color: "auto", width: 2 }, dot(5, 5), 1))] };
  const merged = mergeDocs(base, ours, theirs).pages[0];
  assert.equal(merged.tint, "cream");
  assert.deepEqual(merged.items, [pic()]);
  assert.equal(merged.strokes.length, 1);
});

// --- found by review: edits must never write a file the parser rejects ---------

const reparses = (page: Page) => {
  const text = serializeNotebook(head, { pages: [page] });
  return parseNotebook(text).doc.pages[0];
};

test("shrinking a picture to nothing keeps it at least one unit, and the file reads back", () => {
  let page = withItems(pic({ w: 600, h: 1 }));
  for (let k = 0; k < 4; k++) page = transformStrokes(page, ["pic1"], { scale: 0.05, ox: 100, oy: 200, dx: 0, dy: 0 });
  assert.ok(page.items![0].w >= 1 && page.items![0].h >= 1, JSON.stringify(page.items![0]));
  assert.equal(reparses(page).items!.length, 1);
});

test("growing or pasting a huge picture stays within what the format can hold", () => {
  let page = withItems(pic({ w: 200, h: 200 }));
  for (let k = 0; k < 3; k++) page = transformStrokes(page, ["pic1"], { scale: 20, ox: 100, oy: 200, dx: 0, dy: 0 });
  assert.equal(reparses(page).items!.length, 1);
  const clip = parseClip("inkweave-clip 1\n! 9999999 9999999 5000000 5000000 a.png");
  const pasted = clip ? pasteStrokes(blankPage(), clip).page : blankPage();
  assert.equal(reparses(pasted).items?.length ?? 0, pasted.items?.length ?? 0);
});

test("a picture whose link text cannot be written is refused, not silently dropped later", () => {
  const r = placePicture(blankPage(), "scans/scan [1].png", { w: 100, h: 100 }, { x: 500, y: 500 });
  assert.equal(r.id, undefined);
  assert.equal(r.page.items, undefined);
  const doc = { pages: [blankPage()] };
  assert.equal(importPdf(doc, 0, "odd]name.pdf", [{ w: 612, h: 792 }]), doc);
  assert.equal(parseClip("inkweave-clip 1\n! 1 1 10 10 bad]src.png"), undefined);
});

test("a PDF page with no size gets the standard page shape", () => {
  const doc = importPdf({ pages: [blankPage()] }, 0, "a.pdf", [{ w: 0, h: 0 }]);
  assert.equal(doc.pages[1].height, 1414);
  assert.equal(parseNotebook(serializeNotebook(head, doc)).doc.pages.length, 2);
});
