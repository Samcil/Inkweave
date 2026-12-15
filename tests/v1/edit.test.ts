import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  CLIP_HEADER,
  clipText,
  duplicatePage,
  eraseAll,
  fitHighlight,
  movePage,
  parseClip,
  pasteStrokes,
  restyle,
  restyleOn,
  rotateStrokes,
  straightLine,
} from "../../src/core/edit";
import { newNotebookText, parseNotebook, serializeNotebook } from "../../src/core/format";
import { addStroke, link, makeStroke, selectionBox } from "../../src/core/notebook";
import { blankPage, type Page, type Sample, type Style } from "../../src/core/types";

const pen: Style = { pen: "fountain", color: "auto", width: 3 };
const line = (x0: number, y0: number, x1: number, y1: number, n = 20) =>
  Array.from({ length: n }, (_, i): Sample => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y: y0 + ((y1 - y0) * i) / (n - 1), p: 0.5, t: i * 8 }));
const pageWith = (...strokes: Sample[][]): Page => strokes.reduce((p, pts) => addStroke(p, makeStroke(pen, pts, 1)), blankPage());

test("erase all clears ink and links on the page, and is a no-op on an empty page", () => {
  let page = pageWith(line(10, 10, 200, 10), line(10, 50, 200, 50));
  page = link(page, [page.strokes[0].id], "Note").page;
  const cleared = eraseAll(page);
  assert.equal(cleared.strokes.length, 0);
  assert.equal(cleared.regions.length, 0);
  assert.equal(cleared.id, page.id, "same page, same paper");
  assert.equal(eraseAll(cleared), cleared);
});

test("rotate turns strokes about the selection centre and keeps them on the page", () => {
  const page = pageWith(line(400, 500, 600, 500));
  const id = page.strokes[0].id;
  const turned = rotateStrokes(page, [id], Math.PI / 2);
  const b = selectionBox(turned, [id])!;
  assert.ok(Math.abs(b.w) < 2, `vertical after a quarter turn: w=${b.w}`);
  assert.ok(Math.abs(b.h - 200) < 2, `same length: h=${b.h}`);
  assert.ok(Math.abs(b.x + b.w / 2 - 500) < 2 && Math.abs(b.y + b.h / 2 - 500) < 2, "same centre");
  assert.equal(rotateStrokes(page, [id], 0), page, "zero angle is a no-op");
  // Near the top edge a quarter turn would leave the page: it is pushed back in.
  const edge = pageWith(line(100, 5, 500, 5));
  const e = selectionBox(rotateStrokes(edge, [edge.strokes[0].id], Math.PI / 2), [edge.strokes[0].id])!;
  assert.ok(e.y >= 0 && e.y + e.h <= edge.height, `inside: y=${e.y}`);
});

test("restyle changes pen, width, dash and opacity of chosen strokes only, and skips invalid results", () => {
  const page = pageWith(line(10, 10, 200, 10), line(10, 50, 200, 50));
  const [a, b] = page.strokes;
  const next = restyle(page, [a.id], { pen: "marker", width: 8, dash: "dashed", opacity: 0.5 });
  assert.deepEqual(next.strokes[0].style, { pen: "marker", color: "auto", width: 8, dash: "dashed", opacity: 0.5 });
  assert.equal(next.strokes[1], b);
  assert.equal(restyle(page, [a.id], { width: 3 }), page, "unchanged style is a no-op");
  assert.equal(restyle(page, [a.id], { width: -1 }), page, "invalid style is refused");
  // Solid and full opacity remove the optional fields, so files stay in the short form.
  const back = restyle(next, [a.id], { dash: "solid", opacity: 1 });
  assert.equal("dash" in back.strokes[0].style, false);
  assert.equal("opacity" in back.strokes[0].style, false);
});

test("clipboard text round-trips strokes; foreign text is refused", () => {
  const page = pageWith(line(100, 100, 300, 120), line(100, 160, 300, 180));
  const text = clipText(page, page.strokes.map((s) => s.id));
  assert.ok(text.startsWith(CLIP_HEADER));
  const { strokes, pictures } = parseClip(text)!;
  assert.equal(strokes.length, 2);
  assert.equal(pictures.length, 0);
  assert.deepEqual(strokes[0].points, page.strokes[0].points);
  assert.equal(parseClip("hello"), undefined);
  assert.equal(parseClip(CLIP_HEADER + "\nnot a stroke"), undefined);
  assert.equal(clipText(page, []), "");
});

test("paste adds fresh ids, centres on the point, and stays inside the page", () => {
  const page = pageWith(line(100, 100, 300, 120));
  const clip = parseClip(clipText(page, [page.strokes[0].id]))!;
  const r = pasteStrokes(page, clip, { x: 500, y: 700 });
  assert.equal(r.page.strokes.length, 2);
  assert.notEqual(r.ids[0], page.strokes[0].id);
  const b = selectionBox(r.page, r.ids)!;
  assert.ok(Math.abs(b.x + b.w / 2 - 500) < 1 && Math.abs(b.y + b.h / 2 - 700) < 1);
  const atCorner = pasteStrokes(page, clip, { x: 995, y: 1410 });
  const corner = selectionBox(atCorner.page, atCorner.ids)!;
  assert.ok(corner.x + corner.w <= page.width + 0.01 && corner.y + corner.h <= page.height + 0.01);
  // Without a point, paste offsets from where the strokes were.
  const off = pasteStrokes(page, clip);
  const ob = selectionBox(off.page, off.ids)!;
  assert.ok(Math.abs(ob.x - 124) < 1, `offset paste x=${ob.x}`);
  assert.deepEqual(pasteStrokes(page, { strokes: [], pictures: [] }).page, page);
});

test("copied pictures travel with the ink and paste with fresh ids", () => {
  const base = pageWith(line(100, 100, 300, 120));
  const page: Page = { ...base, items: [{ id: "pic1", src: "Files/a cat.png", x: 400, y: 100, w: 200, h: 100 }] };
  const clip = parseClip(clipText(page, [page.strokes[0].id, "pic1"]))!;
  assert.deepEqual(clip.pictures, [{ src: "Files/a cat.png", x: 400, y: 100, w: 200, h: 100 }]);
  const r = pasteStrokes(page, clip, { x: 500, y: 700 });
  assert.equal(r.page.items!.length, 2);
  assert.equal(r.ids.length, 2);
  assert.ok(!r.ids.includes("pic1"));
  const b = selectionBox(r.page, r.ids)!;
  assert.ok(Math.abs(b.x + b.w / 2 - 500) < 1 && Math.abs(b.y + b.h / 2 - 700) < 1);
  // A picture alone copies too.
  assert.ok(clipText(page, ["pic1"]).startsWith(CLIP_HEADER));
});

test("pages duplicate with fresh ids and move without losing anything", () => {
  const doc = { pages: [pageWith(line(10, 10, 100, 10)), blankPage("grid"), blankPage("ruled")] };
  const d = duplicatePage(doc, 0);
  assert.equal(d.pages.length, 4);
  assert.notEqual(d.pages[1].id, d.pages[0].id);
  assert.notEqual(d.pages[1].strokes[0].id, d.pages[0].strokes[0].id);
  const m = movePage(doc, 2, 0);
  assert.deepEqual(m.pages.map((p) => p.paper), ["ruled", "dots", "grid"]);
  assert.equal(movePage(doc, 1, 1), doc);
  assert.equal(movePage(doc, 0, 9), doc, "out of range is a no-op");
});

test("straight line: nearly straight strokes snap, curves do not", () => {
  const wobble = line(100, 200, 500, 210).map((q, i) => ({ ...q, y: q.y + (i % 2 ? 1.5 : -1.5) }));
  const s = straightLine(wobble);
  assert.ok(s && s.length >= 2);
  assert.ok(Math.abs(s![0].x - 100) < 1 && Math.abs(s![s!.length - 1].x - 500) < 1);
  const arc = Array.from({ length: 30 }, (_, i): Sample => ({ x: 100 + i * 10, y: 300 - Math.sin((i / 29) * Math.PI) * 80, p: 0.5, t: i }));
  assert.equal(straightLine(arc), undefined);
});

test("highlighter fits the height of the handwriting it covers", () => {
  // Three "letters" 30 units tall sitting on y=400..430.
  let page = blankPage();
  for (const x of [100, 140, 180]) page = addStroke(page, makeStroke(pen, line(x, 400, x + 20, 430), 1));
  const r = fitHighlight(page, line(90, 420, 220, 422), 22);
  assert.ok(r.width >= 30 && r.width <= 42, `width ${r.width}`);
  const ys = r.points.map((q) => q.y);
  assert.ok(Math.abs(ys[0] - 415) < 3, `recentred on the text: ${ys[0]}`);
  // Nothing underneath: unchanged.
  const empty = fitHighlight(blankPage(), line(90, 420, 220, 422), 22);
  assert.equal(empty.width, 22);
});

test("page tint is stored in the header, and pages without one keep the old header", () => {
  const text = newNotebookText("dots");
  const doc = parseNotebook(text).doc;
  assert.equal(serializeNotebook(parseNotebook(text).head, doc), text, "untinted file unchanged");
  const tinted = { pages: [{ ...doc.pages[0], tint: "cream" as const }] };
  const out = serializeNotebook("", tinted);
  assert.match(out, /^page [a-z0-9]+ dots 1000x1414 cream$/m);
  assert.equal(parseNotebook(out).doc.pages[0].tint, "cream");
  assert.throws(() => parseNotebook(out.replace(" cream", " neon")));
});

test("prefs: valid fields survive, bad ones fall back one by one, the pen cannot be hidden", async () => {
  const { validatePrefs, remember } = await import("../../src/engine/prefs");
  const { DEFAULT_PREFS } = await import("../../src/engine/tools");
  assert.deepEqual(validatePrefs(undefined), DEFAULT_PREFS);
  const p = validatePrefs({
    tool: "laser",
    pen: { pen: "pencil", color: "#123456", width: 3, dash: "dotted" },
    highlighter: { pen: "fountain", color: "#ffff00", width: 20 },
    straighten: true,
    autoShape: true,
    favourites: [{ pen: "marker", color: "#ff0000", width: 6 }],
    recent: ["#zzzzzz"],
    dock: "left",
    hiddenTools: ["pen", "laser", "bogus"],
    laser: { color: "#00ff00", rainbow: true },
    direction: "sideways",
  });
  assert.equal(p.tool, "laser");
  assert.equal(p.pen.pen, "pencil");
  assert.deepEqual(p.highlighter, DEFAULT_PREFS.highlighter, "a pen is not a highlighter");
  assert.equal(p.straighten, true);
  assert.equal(p.autoShape, true);
  assert.equal(validatePrefs({ autoShape: "yes" }).autoShape, false, "auto-fix is off unless chosen");
  assert.equal(p.favourites.length, 1);
  assert.deepEqual(p.recent, [], "invalid colours rejected");
  assert.equal(p.dock, "left");
  assert.deepEqual(p.hiddenTools, ["laser"]);
  assert.deepEqual(p.laser, { color: "#00ff00", rainbow: true, trail: true });
  assert.equal(p.direction, "vertical");
  assert.deepEqual(remember(["#111111", "#222222"], "#222222"), ["#222222", "#111111"]);
  assert.equal(remember(Array(8).fill(0).map((_, i) => `#00000${i}` as const), "#ffffff").length, 8);
});

test("recognised text is appended to the note's own Markdown and survives a save", async () => {
  const { appendToHead, headBody } = await import("../../src/core/format");
  const text = newNotebookText("dots");
  const { head, doc } = parseNotebook(text);
  const next = appendToHead(head, "$$\nx^2\n$$");
  const saved = serializeNotebook(next, doc);
  const back = parseNotebook(saved);
  assert.match(back.head, /\$\$\nx\^2\n\$\$/);
  assert.deepEqual(back.doc, doc, "ink untouched");
  assert.equal(headBody(appendToHead("---\ninkweave: notebook\n---\n", "Hello")), "Hello");
  assert.equal(appendToHead("Intro", "More"), "Intro\n\nMore\n\n");
  assert.equal(appendToHead("Intro", "  "), "Intro");
});

test("a change-style swipe restyles the strokes it crosses: the whole look for its own family, only the colour for the other", () => {
  const marks: Style = { pen: "highlighter", color: "#ffd43b", width: 22 };
  let page = pageWith(line(100, 100, 300, 100), line(100, 400, 300, 400));
  page = addStroke(page, makeStroke(marks, line(100, 200, 300, 200), 2));
  const chosen: Style = { pen: "pencil", color: "#e03131", width: 5, dash: "dashed" };
  // A vertical swipe crossing the top pen line and the highlight, not the bottom line.
  const swipe = line(200, 50, 200, 250, 10);
  const next = restyleOn(page, swipe, 6, chosen);
  const [top, bottom, hl] = next.strokes;
  assert.deepEqual(top.style, chosen, "the crossed pen line takes the whole style");
  assert.equal(bottom, page.strokes[1], "untouched strokes keep their identity");
  assert.deepEqual(hl.style, { ...marks, color: "#e03131" }, "a highlight takes only the colour");
  assert.equal(restyleOn(page, line(600, 600, 700, 700), 6, chosen), page, "a swipe over nothing is a no-op");
  assert.equal(restyleOn(next, swipe, 6, chosen), next, "swiping again changes nothing");
});
