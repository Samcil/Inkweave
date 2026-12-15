// Textbooks: PDF pages whose printed text the highlighter snaps to, whose
// links can be followed, and whose highlights become quotes in the note.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { contents, linkAt, pdfFiles, pdfSource, placeLayer, quoteMarkdown, snapToText, type TextLayer } from "../../src/core/textbook";
import { blankPage, type Item, type Sample } from "../../src/core/types";

// A PDF page of 1000 x 1400 units, on a notebook page at its natural size.
const item: Item = { id: "pdf1", src: "Books/Calculus.pdf#page=12", x: 0, y: 0, w: 1000, h: 1400, locked: true };
// Three printed lines, each one pdf.js run, in fractions of the PDF page.
const layer: TextLayer = {
  runs: [
    { text: "The derivative of x squared", x: 0.1, y: 0.1, w: 0.5, h: 0.02 },
    { text: "is two x, by the power rule.", x: 0.1, y: 0.13, w: 0.5, h: 0.02 },
    { text: "Next we meet the chain rule", x: 0.1, y: 0.16, w: 0.5, h: 0.02 },
  ],
  links: [
    { x: 0.1, y: 0.5, w: 0.2, h: 0.02, page: 30 },
    { x: 0.5, y: 0.5, w: 0.2, h: 0.02, url: "https://example.org/notes" },
  ],
};
const placed = placeLayer(layer, item);
const swipe = (x0: number, y0: number, x1: number, y1: number, n = 12): Sample[] =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y: y0 + ((y1 - y0) * i) / (n - 1), p: 0.5, t: i * 8 }));

test("a text layer lands where its PDF page sits on the notebook page", () => {
  const shifted = placeLayer(layer, { ...item, x: 50, y: 100, w: 500, h: 700 });
  assert.deepEqual(
    { x: shifted.runs[0].x, y: shifted.runs[0].y, w: shifted.runs[0].w, h: shifted.runs[0].h },
    { x: 100, y: 170, w: 250, h: 14 },
  );
  assert.equal(shifted.links[0].page, 30);
});

test("a swipe across part of a printed line highlights just the words it crossed", () => {
  // "The derivative of x squared" spans x 100..600 at y 140..168.
  const hit = snapToText(placed.runs, swipe(170, 152, 400, 158));
  assert.ok(hit);
  assert.equal(hit.lines.length, 1);
  assert.match(hit.text, /^derivative of( x)?$/);
  assert.ok(!hit.text.includes("The "), hit.text);
  const [l] = hit.lines;
  assert.ok(Math.abs(l.y - 154) < 1, `centred on the line: ${l.y}`);
  assert.ok(l.h >= 28 && l.h < 40, `as tall as the line: ${l.h}`);
});

test("a swipe that runs down the page selects in reading order, like text", () => {
  const hit = snapToText(placed.runs, swipe(300, 154, 250, 238, 20));
  assert.ok(hit);
  assert.equal(hit.lines.length, 3);
  assert.ok(hit.lines[1].x0 <= 101 && hit.lines[1].x1 >= 599, "the middle line is whole");
  assert.match(hit.text, /x squared is two x, by the power rule\. Next/);
});

test("a swipe from bottom to top selects the same text", () => {
  const down = snapToText(placed.runs, swipe(300, 154, 250, 238, 20));
  const up = snapToText(placed.runs, swipe(250, 238, 300, 154, 20));
  assert.equal(up?.text, down?.text);
});

test("away from any text the highlighter draws freely", () => {
  assert.equal(snapToText(placed.runs, swipe(100, 900, 500, 905)), undefined);
  assert.equal(snapToText([], swipe(100, 152, 500, 155)), undefined);
});

test("hyphens broken across lines join up in the quote", () => {
  const runs = placeLayer(
    { runs: [{ text: "differen-", x: 0.1, y: 0.1, w: 0.2, h: 0.02 }, { text: "tiation works", x: 0.1, y: 0.13, w: 0.3, h: 0.02 }], links: [] },
    item,
  ).runs;
  assert.equal(snapToText(runs, swipe(110, 154, 380, 196, 16))?.text, "differentiation works");
});

test("links: a tap inside one finds it, a tap beside it does not", () => {
  assert.equal(linkAt(placed.links, { x: 200, y: 714 })?.page, 30);
  assert.equal(linkAt(placed.links, { x: 600, y: 714 })?.url, "https://example.org/notes");
  assert.equal(linkAt(placed.links, { x: 450, y: 714 }), undefined);
});

test("pdfSource reads the file and page from a picture's link", () => {
  assert.deepEqual(pdfSource("Books/Calculus.pdf#page=12"), { file: "Books/Calculus.pdf", page: 12 });
  assert.equal(pdfSource("Files/cat.png"), undefined);
});

test("a highlight becomes a quote that links back to its page", () => {
  assert.equal(
    quoteMarkdown("is two x, by the power rule.", "Books/Calculus.pdf", 12),
    "> is two x, by the power rule.\n> — [[Books/Calculus.pdf#page=12|Calculus, p. 12]]",
  );
  // Quote markers and stray whitespace in the text cannot break the block.
  assert.equal(quoteMarkdown("  a\n\nb  ", "x.pdf", 1), "> a b\n> — [[x.pdf#page=1|x, p. 1]]");
});

test("a PDF's contents point at the notebook pages that show those PDF pages", () => {
  const pdfPage = (n: number) => ({ ...blankPage(), items: [{ ...item, id: `p${n}`, src: `Books/Calculus.pdf#page=${n}` }] });
  const doc = { pages: [blankPage(), pdfPage(1), pdfPage(2), blankPage(), pdfPage(3)] };
  const outline = [
    { title: "1 Limits", page: 1, depth: 0 },
    { title: "1.1 Continuity", page: 3, depth: 1 },
    { title: "2 Series", page: 9, depth: 0 }, // not imported: left out
  ];
  assert.deepEqual(contents(doc, "Books/Calculus.pdf", outline), [
    { title: "1 Limits", index: 1, depth: 0 },
    { title: "1.1 Continuity", index: 4, depth: 1 },
  ]);
  assert.deepEqual(pdfFiles(doc), ["Books/Calculus.pdf"]);
});
