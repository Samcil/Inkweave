import { test } from "node:test";
import * as assert from "node:assert/strict";
import { newNotebookText, parseNotebook, serializeNotebook } from "../../src/core/format";
import { importPdf } from "../../src/core/edit";
import { addStroke, makeStroke } from "../../src/core/notebook";
import { PAPER_GROUPS, PAPER_NAMES, paperArt } from "../../src/core/paper";
import { applyTemplate, backgroundTemplate, pageFromTemplate, paperTemplate, templateFromPage, tintPage } from "../../src/core/template";
import { PAPERS, blankPage, type Style } from "../../src/core/types";

const pen: Style = { pen: "fountain", color: "#1e1e1e", width: 3 };
const line = (x0: number, y0: number, x1: number, y1: number) =>
  Array.from({ length: 10 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 9, y: y0 + ((y1 - y0) * i) / 9, p: 0.5, t: i * 8 }));

test("every paper is in the gallery once, has a name, and stays on its page", () => {
  const shown = PAPER_GROUPS.flatMap((g) => g.papers);
  assert.deepEqual([...shown].sort(), [...PAPERS].sort());
  assert.equal(new Set(shown).size, shown.length);
  for (const p of PAPERS) {
    assert.ok(PAPER_NAMES[p]);
    const art = paperArt(p, 1000, 1414);
    const marks = p === "plain" ? 0 : art.dots.length + art.lines.length + art.strong.length;
    if (p !== "plain") assert.ok(marks > 5, `${p} draws something`);
    for (const [x0, y0, x1, y1] of [...art.lines, ...art.strong, ...art.margin])
      for (const [x, y] of [[x0, y0], [x1, y1]]) assert.ok(x >= -0.01 && x <= 1000.01 && y >= -0.01 && y <= 1414.01, `${p} line inside the page`);
  }
  assert.deepEqual(paperArt("planner", 1000, 1414).labels.map((l) => l.text).slice(0, 2), ["Monday", "Tuesday"]);
  assert.ok(paperArt("isometric", 1000, 1414).lines.some(([x0, y0, x1, y1]) => Math.abs(Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI) - 30 < 0.5), "isometric has 30° lines");
});

test("every new paper is written and read back; the parser still refuses an unknown one", () => {
  const doc = { pages: PAPERS.map((p) => blankPage(p)) };
  const text = serializeNotebook("", doc);
  assert.deepEqual(parseNotebook(text).doc.pages.map((p) => p.paper), [...PAPERS]);
  assert.throws(() => parseNotebook(text.replace(" music ", " kazoo ")));
});

test("a page from a template is a fresh copy: new ids for page, ink and background", () => {
  let t = addStroke(blankPage("cornell"), makeStroke(pen, line(100, 100, 400, 100), 1));
  t = { ...t, tint: "mint", items: [{ id: "back1234", src: "Templates/week.png", x: 0, y: 0, w: 1000, h: 1414, locked: true }] };
  const a = pageFromTemplate(t),
    b = pageFromTemplate(t);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.strokes[0].id, t.strokes[0].id);
  assert.notEqual(a.items![0].id, t.items![0].id);
  assert.equal(a.paper, "cornell");
  assert.equal(a.tint, "mint");
  assert.equal(pageFromTemplate(t, null).tint, undefined, "plain paper chosen");
  assert.equal(pageFromTemplate(t, "rose").tint, "rose");
});

test("applying a template keeps the page's ink and size, and replaces an earlier template background", () => {
  let page = addStroke(blankPage("dots"), makeStroke(pen, line(100, 300, 500, 300), 1));
  const first = backgroundTemplate("Templates/a.png", { w: 800, h: 1131 })!;
  page = applyTemplate(page, first);
  assert.equal(page.items?.length, 1);
  assert.equal(page.strokes.length, 1, "own ink kept");
  const second = backgroundTemplate("Templates/b.png", { w: 1000, h: 1414 })!;
  page = applyTemplate(page, second);
  assert.equal(page.items?.length, 1, "one background at a time");
  assert.equal(page.items![0].src, "Templates/b.png");
  assert.equal(page.height, 1414, "the page keeps its size");
  page = applyTemplate(page, paperTemplate("music", "Music").page);
  assert.equal(page.paper, "music");
  assert.equal(page.items, undefined, "a bare paper removes the old background");
  assert.equal(page.strokes.length, 1);
  assert.equal(applyTemplate(page, paperTemplate("music", "Music").page), page, "no change: same page");
});

test("a template's ink goes beneath the page's own ink, scaled to the page", () => {
  const t = addStroke(blankPage("plain"), makeStroke(pen, line(0, 0, 1000, 0), 1));
  const page = addStroke({ ...blankPage("plain"), width: 500, height: 707 }, makeStroke(pen, line(10, 10, 20, 20), 2));
  const out = applyTemplate(page, t);
  assert.equal(out.strokes.length, 2);
  assert.ok(Math.abs(out.strokes[0].points.at(-1)!.x - 500) < 1, "scaled to the half-width page");
  assert.equal(out.strokes[1].id, page.strokes[0].id, "the page's own ink stays on top");
});

test("a PDF page keeps its PDF: a template only changes its paper and colour", () => {
  const doc = importPdf({ pages: [blankPage()] }, 0, "Books/calc.pdf", [{ w: 600, h: 800 }]);
  const page = doc.pages[1];
  const out = applyTemplate(page, backgroundTemplate("Templates/a.png", { w: 1, h: 1 })!, "sky");
  assert.deepEqual(out.items, page.items);
  assert.equal(out.tint, "sky");
});

test("saving a page as a template keeps the background, and the ink only when asked", () => {
  let page = addStroke(blankPage("planner"), makeStroke(pen, line(100, 100, 400, 100), 1));
  page = { ...page, items: [{ id: "back1234", src: "Templates/a.png", x: 0, y: 0, w: 1000, h: 1414, locked: true }, { id: "pic12345", src: "cat.png", x: 5, y: 5, w: 50, h: 50 }] };
  const bare = templateFromPage(page, false);
  assert.equal(bare.strokes.length, 0);
  assert.deepEqual(bare.items!.map((i) => i.src), ["Templates/a.png"]);
  const full = templateFromPage(page, true);
  assert.equal(full.strokes.length, 1);
  assert.equal(full.items!.length, 2);
  assert.notEqual(full.id, page.id);
  assert.equal(backgroundTemplate("a]b.png", { w: 1, h: 1 }), undefined, "a link that cannot be written is refused");
  assert.equal(backgroundTemplate("Templates/w.pdf#page=2", { w: 842, h: 595 })!.height, 707, "landscape PDF page keeps its shape");
});

test("changing the paper colour keeps the pattern, background and ink; the same colour changes nothing", () => {
  let page = addStroke(blankPage("cornell"), makeStroke(pen, line(100, 100, 400, 100), 1));
  page = { ...page, items: [{ id: "back1234", src: "Templates/a.png", x: 0, y: 0, w: 1000, h: 1414, locked: true }] };
  const mint = tintPage(page, "mint");
  assert.equal(mint.tint, "mint");
  assert.equal(mint.paper, "cornell");
  assert.equal(mint.items, page.items);
  assert.equal(mint.strokes, page.strokes);
  assert.equal(tintPage(mint, "mint"), mint, "same colour: same object");
  assert.equal(tintPage(mint, undefined), mint, "undefined keeps the colour");
  assert.equal("tint" in tintPage(mint, null), false, "null is plain paper");
});

// --- any paper colour (0.13) -----------------------------------------------------

import { isTint } from "../../src/core/types";
import { pageColours } from "../../src/engine/paper-colour";

test("a page can take any colour as #rrggbb; the file keeps it and old named colours still read", () => {
  const text = newNotebookText("plain");
  const { head, doc } = parseNotebook(text);
  const white = { ...doc, pages: [tintPage(doc.pages[0], "#ffffff")] };
  const saved = serializeNotebook(head, white);
  assert.match(saved, /page [a-z0-9]+ plain \d+x\d+ #ffffff/);
  assert.equal(parseNotebook(saved).doc.pages[0].tint, "#ffffff");
  assert.equal(parseNotebook(saved.replace("#ffffff", "mint")).doc.pages[0].tint, "mint", "named colours are unchanged");
  assert.throws(() => parseNotebook(saved.replace("#ffffff", "#FFF")), /bad page header/, "only the lower-case six-digit form is written, so only it is read");
  assert.ok(isTint("#1b2a41") && isTint("rose") && !isTint("#12345") && !isTint("teal") && !isTint("#ABCDEF"));
});

test("on a dark custom page auto ink turns light, on a pale one dark; dark mode dims custom colours", () => {
  const light = { paper: "#fffffd", ink: "#1e1e1e", tints: { cream: "#fbf5e6", mint: "#ecf7ef", sky: "#ebf3fb", rose: "#fbeef1", slate: "#eceef1" } };
  const dark = { paper: "#262626", ink: "#dadada", tints: { cream: "#2f2b22", mint: "#242c26", sky: "#232a31", rose: "#2f2428", slate: "#2a2c30" } };
  assert.deepEqual(pageColours(light, undefined), { paper: "#fffffd", ink: "#1e1e1e" });
  assert.deepEqual(pageColours(light, "mint"), { paper: "#ecf7ef", ink: "#1e1e1e" });
  assert.deepEqual(pageColours(light, "#ffffff"), { paper: "#ffffff", ink: "#1e1e1e" });
  const navy = pageColours(light, "#1b2a41");
  assert.equal(navy.paper, "#1b2a41");
  assert.notEqual(navy.ink, "#1e1e1e", "black ink would vanish on navy");
  const dim = pageColours(dark, "#ffffff");
  assert.notEqual(dim.paper, "#ffffff", "a white page is not a floodlight in dark mode");
  assert.equal(dim.ink, "#dadada");
});
