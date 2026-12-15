// Typeset maths placed on a page: an item whose LaTeX sits in a visible line.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { FormatError, parseNotebook, serializeNotebook } from "../../src/core/format";
import { clipText, parseClip } from "../../src/core/edit";
import { selectIn } from "../../src/core/notebook";
import { blankPage, isMath, mathTex, validTex, type Item, type Page } from "../../src/core/types";

const head = "---\ninkweave: notebook\n---\n\n";
const maths = (tex: string, over: Partial<Item> = {}): Item => ({ id: "mth1", src: "$" + tex, x: 120, y: 300, w: 260, h: 80, ...over });
const withItems = (...items: Item[]): Page => ({ ...blankPage(), items });

test("maths round-trips: LaTeX in a visible line Obsidian renders, the placement hidden", () => {
  const tex = "\\frac{dy}{dx} = 3x^2 + \\sqrt[3]{x}";
  const page = withItems(maths(tex), { id: "pic1", src: "Files/cat.png", x: 0, y: 0, w: 100, h: 100 });
  const text = serializeNotebook(head, { pages: [page] });
  assert.ok(text.includes(`- math $${tex}$ ^iw-mth1\n`), "a visible maths line, brackets and all");
  assert.match(text, /^! mth1 120 300 260 80$/m);
  const back = parseNotebook(text).doc.pages[0];
  assert.deepEqual(back.items, page.items);
  assert.ok(isMath(back.items![0]) && mathTex(back.items![0]) === tex);
  assert.equal(isMath(back.items![1]), false);
  assert.equal(serializeNotebook(head, { pages: [back] }), text);
});

test("files from before maths items still read and write the same", () => {
  const text = serializeNotebook(head, { pages: [withItems({ id: "pic1", src: "Files/cat.png", x: 1, y: 2, w: 3, h: 4 })] });
  assert.doesNotMatch(text, /^- math /m);
  assert.equal(serializeNotebook(head, parseNotebook(text).doc), text);
});

test("deleting the maths line removes the maths; LaTeX that cannot sit on one line is never written", () => {
  const text = serializeNotebook(head, { pages: [withItems(maths("x^2"))] });
  assert.equal(parseNotebook(text.replace(/^- math .*\n/m, "")).doc.pages[0].items, undefined);
  for (const bad of ["a $ b", "two\nlines", " padded "]) {
    assert.equal(validTex(bad), false, JSON.stringify(bad));
    const out = serializeNotebook(head, { pages: [withItems(maths(bad))] });
    assert.doesNotMatch(out, /^- math |^! mth1 /m, `not written: ${JSON.stringify(bad)}`);
    assert.doesNotThrow(() => parseNotebook(out));
  }
  assert.throws(() => parseNotebook(text.replace("- math $x^2$", "- math $ x^2$")), FormatError, "padded LaTeX is an error, not silently changed");
});

test("the lasso picks maths up like a picture, and copies carry its LaTeX", () => {
  const page = withItems(maths("e^{i\\pi} + 1 = 0"));
  assert.deepEqual(selectIn(page, [{ x: 200, y: 340, p: 0.5 }]), ["mth1"], "a tap on the maths selects it");
  const clip = parseClip(clipText(page, ["mth1"]));
  assert.equal(clip?.pictures[0].src, "$e^{i\\pi} + 1 = 0");
});

test("typesetting handwritten maths replaces the ink with maths in its box, as one edit", async () => {
  const { typesetMath } = await import("../../src/core/edit");
  const { addStroke, makeStroke } = await import("../../src/core/notebook");
  const ink = Array.from({ length: 10 }, (_, i) => ({ x: 100 + i * 20, y: 200, p: 0.5, t: i }));
  const page = addStroke(addStroke(blankPage(), makeStroke({ pen: "fountain", color: "auto", width: 3 }, ink, 1)), makeStroke({ pen: "fountain", color: "auto", width: 3 }, ink, 2));
  const [a, b] = page.strokes.map((s) => s.id);
  const { page: next, id } = typesetMath(page, [a], "$$\\frac{dy}{dx}\n= 2x$$", { x: 90.4, y: 180, w: 220, h: 60 });
  assert.deepEqual(next.strokes.map((s) => s.id), [b], "the converted ink goes; the rest stays");
  const item = next.items!.find((i) => i.id === id)!;
  assert.equal(mathTex(item), "\\frac{dy}{dx} = 2x", "dollar signs dropped, lines joined");
  assert.deepEqual([item.x, item.y, item.w, item.h], [90, 180, 220, 60]);
  assert.equal(typesetMath(page, [a], "a $ b", { x: 0, y: 0, w: 10, h: 10 }).page, page, "LaTeX that cannot be stored changes nothing");
});
