import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseNotebook, serializeNotebook, FormatError } from "../../src/core/format";
import { importPdf, movePage } from "../../src/core/edit";
import { mergeDocs, removePage } from "../../src/core/notebook";
import { addTocEntry, contentsRows, currentRow, editTocRow, removeTocEntry, tocKey, type PdfOutline } from "../../src/core/toc";
import { blankPage, type Doc } from "../../src/core/types";

const HEAD = "---\ninkweave: notebook\n---\n";

// A 6-page PDF after one plain page: notebook pages 1..6 show PDF pages 1..6.
function book(): { doc: Doc; outline: PdfOutline } {
  const doc = importPdf({ pages: [blankPage("dots")] }, 0, "Books/calc.pdf", Array.from({ length: 6 }, () => ({ w: 600, h: 800 })));
  const outline: PdfOutline = {
    file: "Books/calc.pdf",
    entries: [
      { title: "1 Limits", page: 1, depth: 0 },
      { title: "1.1 Intuition", page: 2, depth: 1 },
      { title: "1.2 Epsilon-delta", page: 3, depth: 1 },
      { title: "2 Derivatives", page: 4, depth: 0 },
      { title: "2.1 Rules", page: 5, depth: 1 },
      { title: "2.1.1 Chain rule", page: 6, depth: 2 },
    ],
  };
  return { doc, outline };
}
const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

test("contents keep the PDF's order and nesting, pointed at the notebook pages", () => {
  const { doc, outline } = book();
  const rows = contentsRows(doc, [outline]);
  assert.deepEqual(titles(rows), outline.entries.map((e) => e.title));
  assert.deepEqual(rows.map((r) => r.depth), [0, 1, 1, 0, 1, 2]);
  assert.deepEqual(rows.map((r) => r.index), [1, 2, 3, 4, 5, 6]);
  assert.equal(currentRow(rows, 5), 4, "page 6 of the notebook sits in 2.1");
  assert.equal(currentRow(rows, 0), -1, "the page before the book is in no chapter");
});

test("an added entry sits among the PDF's by page, follows its page when pages move, and goes with it", () => {
  const { doc, outline } = book();
  const { doc: d1, id } = addTocEntry(doc, doc.pages[3].id, "  My worked example  ", 2);
  assert.ok(id);
  let rows = contentsRows(d1, [outline]);
  assert.deepEqual(titles(rows), ["1 Limits", "1.1 Intuition", "1.2 Epsilon-delta", "My worked example", "2 Derivatives", "2.1 Rules", "2.1.1 Chain rule"]);
  assert.equal(rows[3].mine, true);
  assert.equal(rows[3].depth, 2);
  // Move that page to the front: the entry follows it.
  // That page also shows the PDF's 1.2, and the PDF's order is kept, so the entry stays beside 1.2.
  rows = contentsRows(movePage(d1, 3, 0), [outline]);
  const at = rows.findIndex((r) => r.mine);
  assert.equal(rows[at].index, 0);
  assert.equal(rows[at - 1].title, "1.2 Epsilon-delta");
  assert.equal(rows[at - 1].index, 0);
  // Without any PDF, a notebook can still have contents.
  assert.deepEqual(titles(contentsRows(d1, [])), ["My worked example"]);
  assert.equal(contentsRows(removePage(d1, 3), []).length, 0, "an entry whose page is gone is not shown");
  assert.equal(addTocEntry(doc, "nopage1234", "x").doc, doc, "unknown page: no change");
  assert.equal(addTocEntry(doc, doc.pages[1].id, "   ").doc, doc, "empty title: no change");
});

test("renaming, pinning and hiding a PDF entry never changes the PDF's own outline", () => {
  const { doc, outline } = book();
  const rows = contentsRows(doc, [outline]);
  const limits = rows[0];
  let d = editTocRow(doc, limits, { title: "Limits (week 1)", pin: true });
  d = editTocRow(d, rows[3], { hide: true });
  const after = contentsRows(d, [outline]);
  assert.equal(after[0].title, "Limits (week 1)");
  assert.equal(after[0].pinned, true);
  assert.equal(after[3].hidden, true);
  assert.deepEqual(after.map((r) => r.underHidden), [false, false, false, false, true, true], "hiding a chapter hides its sections");
  assert.equal(outline.entries[0].title, "1 Limits");
  // Renaming back to the PDF's title drops the rename; unpinning drops the mark entirely.
  let back = editTocRow(d, limits, { title: "1 Limits" }, "1 Limits");
  back = editTocRow(back, limits, { pin: false });
  back = editTocRow(back, rows[3], { hide: false });
  assert.equal(back.toc, undefined, "no changes left: no contents block");
  assert.equal(editTocRow(doc, limits, { pin: false }), doc, "no change: same doc");
});

test("only entries the person added can be deleted", () => {
  const { doc, outline } = book();
  const { doc: d1, id } = addTocEntry(doc, doc.pages[2].id, "Mine");
  assert.equal(removeTocEntry(d1, tocKey("Books/calc.pdf", 1, "1 Limits", 0)), d1);
  const d2 = removeTocEntry(d1, id!);
  assert.deepEqual(titles(contentsRows(d2, [outline])), outline.entries.map((e) => e.title));
});

test("the contents block survives a save, reads back exactly, and old files without it still read", () => {
  const { doc, outline } = book();
  const rows = contentsRows(doc, [outline]);
  let d = addTocEntry(doc, doc.pages[2].id, "Proof: squeeze theorem", 1).doc;
  d = editTocRow(d, rows[1], { title: "Intuition — read first", pin: true });
  d = editTocRow(d, rows[5], { hide: true });
  const mine = contentsRows(d, [outline]).find((r) => r.mine)!;
  d = editTocRow(d, mine, { pin: true });
  const text = serializeNotebook(HEAD, d);
  assert.match(text, /```inkweave-contents\n\+ [a-z0-9]+ [a-z0-9]+ 1 p Proof: squeeze theorem\n= [a-z0-9]+ p Intuition — read first\n= [a-z0-9]+ h\n```/);
  const back = parseNotebook(text);
  assert.deepEqual(back.doc.toc, d.toc);
  assert.equal(serializeNotebook(back.head, back.doc), text);
  assert.equal(parseNotebook(serializeNotebook(HEAD, doc)).doc.toc, undefined);
});

test("the parser refuses a damaged contents block instead of guessing", () => {
  const good = serializeNotebook(HEAD, addTocEntry(book().doc, book().doc.pages[0].id, "x").doc);
  const { doc } = book();
  const text = serializeNotebook(HEAD, addTocEntry(doc, doc.pages[1].id, "Chapter").doc);
  assert.ok(good);
  assert.throws(() => parseNotebook(text.replace(/\+ ([a-z0-9]+) ([a-z0-9]+) 0 - Chapter/, "+ $1 $2 9 - Chapter")), FormatError);
  assert.throws(() => parseNotebook(text.replace(/ - Chapter/, " x Chapter")), FormatError);
  assert.throws(() => parseNotebook(text.replace("```inkweave-contents", "```inkweave-contents\nsomething else")), FormatError);
  assert.throws(() => parseNotebook(text.replace(/(\+ .*Chapter)\n```/, "$1")), FormatError);
});

test("a three-way merge keeps both devices' contents changes", () => {
  const { doc, outline } = book();
  const rows = contentsRows(doc, [outline]);
  const ours = addTocEntry(doc, doc.pages[1].id, "Ours").doc;
  const theirs = editTocRow(addTocEntry(doc, doc.pages[2].id, "Theirs").doc, rows[0], { pin: true });
  const merged = mergeDocs(doc, ours, theirs);
  const t = titles(contentsRows(merged, [outline]));
  assert.ok(t.includes("Ours") && t.includes("Theirs"));
  assert.equal(contentsRows(merged, [outline])[0].pinned, true);
});

test("keys are stable and fit the id pattern", () => {
  const k = tocKey("Books/calc.pdf", 4, "2 Derivatives", 0);
  assert.equal(k, tocKey("Books/calc.pdf", 4, "2 Derivatives", 0));
  assert.notEqual(k, tocKey("Books/calc.pdf", 4, "2 Derivatives", 1));
  assert.match(k, /^[a-z0-9]{4,24}$/);
});
