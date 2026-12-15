import { test } from "node:test";
import * as assert from "node:assert/strict";
import { appendBlock, noteBlocks, replaceBlock, soleMath } from "../../src/core/note-text";
import { headBody, withBody } from "../../src/core/format";
import { placeTex, retypeset } from "../../src/core/edit";
import { isMath, mathTex, type Page } from "../../src/core/types";

const texts = (body: string) => noteBlocks(body).map((b) => body.slice(b.from, b.to));

test("note text splits into the pieces a person sees", () => {
  assert.deepEqual(texts(""), []);
  assert.deepEqual(texts("$$\na\n$$\n\n$$\nb\n$$"), ["$$\na\n$$", "$$\nb\n$$"]);
  assert.deepEqual(texts("# Title\n\nOne\ntwo\n\n\n> quote\n> — [[a]]"), ["# Title", "One\ntwo", "> quote\n> — [[a]]"]);
  assert.deepEqual(texts("$$\na\n\nb\n$$\n\nafter"), ["$$\na\n\nb\n$$", "after"], "a blank line inside maths does not cut it");
  assert.deepEqual(texts("```js\n\n$$\n```\n\nafter"), ["```js\n\n$$\n```", "after"], "nor inside code, where $$ means nothing");
  assert.deepEqual(texts("$$x$$\n\nafter"), ["$$x$$", "after"], "maths on one line is closed");
  assert.deepEqual(texts("- a\n\n- b\n\n  more b\n\nafter"), ["- a\n\n- b\n\n  more b", "after"], "a spaced-out list is one list");
  assert.deepEqual(texts("See[^1]\n\n[^1]: the note"), ["See[^1]\n\n[^1]: the note"], "footnotes only work when drawn together");
  assert.deepEqual(texts("One\r\n\r\nTwo"), ["One", "Two"]);
});

test("changing one piece leaves every other character alone; emptying it removes it", () => {
  const body = "One  \nline\n\n\n$$\nx\n$$\n\nThree";
  const [one, two, three] = noteBlocks(body);
  assert.equal(replaceBlock(body, two, "$$\ny\n$$"), "One  \nline\n\n\n$$\ny\n$$\n\nThree");
  assert.equal(replaceBlock(body, two, " \n"), "One  \nline\n\n\nThree");
  assert.equal(replaceBlock(body, one, ""), "$$\nx\n$$\n\nThree");
  assert.equal(replaceBlock(body, three, ""), "One  \nline\n\n\n$$\nx\n$$");
  assert.equal(replaceBlock("only", noteBlocks("only")[0], ""), "");
  assert.equal(appendBlock("", " a \n"), "a");
  assert.equal(appendBlock("a", "b"), "a\n\nb");
  assert.equal(appendBlock("a", "  "), "a");
});

test("only a piece that is nothing but display maths counts as maths", () => {
  assert.equal(soleMath("$$\n\\frac{dy}{dx} = 2x\n$$"), "\\frac{dy}{dx} = 2x");
  assert.equal(soleMath("$$x$$"), "x");
  for (const t of ["$x$", "so $$x$$", "$$x$$ and $$y$$", "$$$$", "text"]) assert.equal(soleMath(t), undefined, t);
});

test("the note's text goes back into the file without touching its frontmatter", () => {
  const head = "---\ninkweave: notebook\ntags: [a]\n---\n\nOne\n\nTwo\n\n";
  assert.equal(withBody(head, headBody(head)), head, "no change, not a byte");
  assert.equal(withBody(head, "One\n\nTwo!"), "---\ninkweave: notebook\ntags: [a]\n---\n\nOne\n\nTwo!\n\n");
  const bare = withBody(head, "");
  assert.equal(headBody(bare), "");
  assert.ok(bare.startsWith("---\ninkweave: notebook\ntags: [a]\n---\n"));
  assert.equal(headBody(withBody(bare, "Back $& again")), "Back $& again");
  assert.equal(headBody(withBody("---\ntitle: One\n---\nOne", "Two")), "Two", "the same words in the frontmatter are not the text");
  assert.ok(withBody("---\ntitle: One\n---\nOne", "Two").includes("title: One"));
});

test("maths can be put on a page, and its LaTeX changed where it stands", () => {
  const page = { id: "p1a2b3", paper: "plain", width: 1000, height: 1400, strokes: [], regions: [] } as unknown as Page;
  const put = placeTex(page, "$$\nx^2\n$$", { x: 100, y: 200, w: 300, h: 90 });
  const item = put.page.items![0];
  assert.ok(isMath(item));
  assert.equal(mathTex(item), "x^2");
  const next = retypeset(put.page, put.id!, "x^3\n+ 1");
  assert.equal(mathTex(next.items![0]), "x^3 + 1");
  assert.deepEqual({ ...next.items![0], src: "" }, { ...item, src: "" }, "same place, size and id, so links hold");
  assert.equal(retypeset(put.page, put.id!, "x^2"), put.page, "no change, same page");
  assert.equal(retypeset(put.page, put.id!, "a $ b"), put.page, "what a maths line can't hold is refused");
});
