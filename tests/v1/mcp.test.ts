import { test } from "node:test";
import * as assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { composer, type HersheyFonts } from "../../src/core/compose";
import { newNotebookText, parseNotebook, MARKER } from "../../src/core/format";
import { layoutLatex } from "../../src/core/latex";
import { ID_PATTERN } from "../../src/core/types";
import { createServer } from "../../src/mcp/server";
import { Vault } from "../../src/mcp/vault";

const NOTE = "Maths/Calculus.md";

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "inkweave-mcp-"));
  const vault = join(dir, "vault");
  mkdirSync(join(vault, "Maths"), { recursive: true });
  writeFileSync(join(vault, NOTE), newNotebookText("ruled").replace("---\n\n", "---\n\nMy own notes.\n\n"));
  writeFileSync(join(vault, "Plain.md"), "# Just a note\n");
  writeFileSync(join(dir, "outside.md"), newNotebookText());
  const server = createServer(await Vault.open(vault));
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text?: string; data?: string }[] };
    return r;
  };
  const json = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args);
    assert.ok(!r.isError, `${name} failed: ${r.content[0]?.text}`);
    return JSON.parse(r.content[0].text!);
  };
  const doc = () => parseNotebook(readFileSync(join(vault, NOTE), "utf8"));
  return { dir, vault, client, call, json, doc };
}

test("the server lists its tools and the vault's notebooks only", async () => {
  const { client, json } = await setup();
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    ...["add_page", "add_pdf_pages", "append_markdown", "arrange_page", "bookmark_page", "create_notebook", "draw_shape", "draw_strokes", "edit_text", "erase_ink"],
    ...["fill_area", "find_ink", "highlight", "link_ink", "list_notebooks", "move_ink", "note_links", "place_math", "place_picture", "read_note"],
    ...["read_notebook", "remove_link", "render_page", "search_vault", "style_ink", "style_page", "undo", "view_picture", "write_handwriting", "write_math", "write_note"],
  ]);
  const list = await json("list_notebooks", {});
  assert.deepEqual(list.notebooks.map((n: { path: string }) => n.path), [NOTE], "plain notes and files outside the vault are not listed");
  assert.equal(list.notebooks[0].pages, 1);
});

test("handwriting lands where asked, as core strokes, and the file still parses", async () => {
  const { json, doc } = await setup();
  const r = await json("write_handwriting", { path: NOTE, page: 1, text: "Hello world", x: 200, y: 300, color: "#2255CC" });
  const page = doc().doc.pages[0];
  assert.equal(page.strokes.length, r.strokes);
  assert.ok(r.strokes > 5);
  const xs = page.strokes.flatMap((s) => s.points.map((p) => p.x));
  const ys = page.strokes.flatMap((s) => s.points.map((p) => p.y));
  assert.ok(Math.abs(Math.min(...xs) - 200) < 6, `left edge ${Math.min(...xs)}`);
  assert.ok(Math.abs(Math.min(...ys) - 300) < 6, `top edge ${Math.min(...ys)}`);
  assert.ok(Math.max(...ys) - 300 < 60, "one line of 22-unit writing");
  for (const s of page.strokes) {
    assert.match(s.id, ID_PATTERN);
    assert.deepEqual(s.style, { pen: "ballpoint", color: "#2255cc", width: 2.4 });
    for (const p of s.points) assert.equal(Math.round(p.x * 10) / 10, p.x, "points are quantised as makeStroke does");
  }
  // Written below the existing ink when no position is given.
  const next = await json("write_handwriting", { path: NOTE, page: 1, text: "second" });
  assert.ok(next.bounds.y > r.bounds.y + r.bounds.h, "default position is under the lowest ink");
  assert.equal(doc().head.includes("My own notes."), true, "the user's text is kept");
});

test("parallel writes to one notebook all survive", async () => {
  const { json, doc } = await setup();
  const results = await Promise.all(
    ["one", "two", "three", "four", "five"].map((text, i) => json("write_handwriting", { path: NOTE, page: 1, text, x: 100, y: 100 + i * 60 })),
  );
  const total = results.reduce((n, r) => n + r.strokes, 0);
  assert.equal(doc().doc.pages[0].strokes.length, total);
});

test("write_math handwrites \\frac{dy}{dx} with a fraction bar", async () => {
  const { json, doc } = await setup();
  const r = await json("write_math", { path: NOTE, page: 1, latex: "\\frac{dy}{dx}", x: 100, y: 100 });
  assert.ok(r.strokes >= 5, `${r.strokes} strokes`);
  const page = doc().doc.pages[0];
  const bar = page.strokes.find((s) => {
    const ys = s.points.map((p) => p.y),
      xs = s.points.map((p) => p.x);
    return Math.max(...ys) - Math.min(...ys) < 3 && Math.max(...xs) - Math.min(...xs) > 20;
  });
  assert.ok(bar, "a flat stroke for the bar");
  const barY = bar!.points[0].y;
  const above = page.strokes.filter((s) => s !== bar && s.points.every((p) => p.y < barY));
  const below = page.strokes.filter((s) => s !== bar && s.points.every((p) => p.y > barY));
  assert.ok(above.length >= 2 && below.length >= 2, "dy above the bar, dx below");
});

test("place_math puts typeset LaTeX on the page, and read_notebook reports it apart from pictures", async () => {
  const { json, call, doc } = await setup();
  const r = await json("place_math", { path: NOTE, page: 1, latex: "\\frac{dy}{dx} = 2x", x: 120, y: 200 });
  const page = doc().doc.pages[0];
  assert.equal(page.strokes.length, 0, "no ink: the maths is typeset");
  assert.equal(page.items?.length, 1);
  assert.equal(page.items![0].src, "$\\frac{dy}{dx} = 2x");
  assert.equal(page.items![0].id, r.id);
  assert.ok(Math.abs(r.bounds.x - 120) < 1 && Math.abs(r.bounds.y - 200) < 1);
  const read = await json("read_notebook", { path: NOTE });
  assert.deepEqual(read.pages[0].pictures, []);
  assert.equal(read.pages[0].maths[0].latex, "\\frac{dy}{dx} = 2x");
  // Placed under the maths when no position is given.
  const next = await json("place_math", { path: NOTE, page: 1, latex: "\\int_0^1 x\\,dx" });
  assert.ok(next.bounds.y >= r.bounds.y + r.bounds.h);
  const bad = await call("place_math", { path: NOTE, page: 1, latex: "a $ b" });
  assert.ok(bad.isError, "a $ cannot be stored in a maths line");
  const png = await call("render_page", { path: NOTE, page: 1 });
  assert.ok(!png.isError, "a page with maths renders");
  const said = png.content.find((c) => c.type === "text")!.text!;
  assert.ok(said.includes("\\frac{dy}{dx} = 2x") && said.includes("\\int_0^1"), "maths is drawn as grey boxes: the text says what each one is");
  const corner = await call("render_page", { path: NOTE, page: 1, area: { x: 0, y: 0, w: 50, h: 50 } });
  assert.ok(!corner.content.find((c) => c.type === "text")!.text!.includes("frac"), "only the boxes in view");
});

test("LaTeX layout is lenient: unknown commands are written by name, bad braces do not throw", () => {
  const fonts = require("hersheytext/hersheytext.min.json") as HersheyFonts;
  const c = composer(fonts);
  const r = layoutLatex(c, "\\foo{x} + \\sum_{i=1}^{n} i^2", 24);
  assert.deepEqual(r.unknown, ["foo"]);
  assert.ok(r.box.strokes.length > 10);
  for (const src of ["\\frac{a}{", "x^", "}{", "\\left( x", "\\sqrt[3]{x", "\\begin{pmatrix} a & b"])
    assert.ok(layoutLatex(c, src, 24).box.w >= 0, src);
});

test("paths outside the vault and non-notebook files are refused, and nothing is written", async () => {
  const { dir, vault, call } = await setup();
  const before = readFileSync(join(dir, "outside.md"), "utf8");
  for (const path of ["../outside.md", join(dir, "outside.md"), "Maths/../../outside.md"]) {
    const r = await call("write_handwriting", { path, page: 1, text: "hi" });
    assert.equal(r.isError, true, path);
    assert.match(r.content[0].text!, /outside the vault/);
  }
  assert.equal(readFileSync(join(dir, "outside.md"), "utf8"), before);
  const plain = await call("append_markdown", { path: "Plain.md", markdown: "x" });
  assert.equal(plain.isError, true);
  assert.match(plain.content[0].text!, /not an Inkweave notebook/);
  assert.equal(readFileSync(join(vault, "Plain.md"), "utf8"), "# Just a note\n");
  const notMd = await call("read_notebook", { path: ".obsidian/app.json" });
  assert.equal(notMd.isError, true);
});

test("a notebook that does not parse is reported and left byte for byte", async () => {
  const { vault, call } = await setup();
  const file = join(vault, NOTE);
  const broken = readFileSync(file, "utf8").replace("```inkweave-page\n", "```inkweave-page\nnonsense\n");
  writeFileSync(file, broken);
  const r = await call("write_math", { path: NOTE, page: 1, latex: "x^2" });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text!, /Could not read .* left untouched/);
  assert.equal(readFileSync(file, "utf8"), broken);
});

test("render_page returns a PNG of the page's size", async () => {
  const { call, json } = await setup();
  await json("draw_shape", { path: NOTE, page: 1, kind: "circle", x: 100, y: 100, w: 200, h: 200 });
  const r = await call("render_page", { path: NOTE, page: 1 });
  assert.ok(!r.isError);
  const img = r.content.find((c) => c.type === "image")!;
  const png = Buffer.from(img.data!, "base64");
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.toString("latin1", 12, 16), "IHDR");
  assert.equal(png.readUInt32BE(16), 1000);
  assert.equal(png.readUInt32BE(20), 1414);
  const half = await call("render_page", { path: NOTE, page: 1, scale: 0.5 });
  const small = Buffer.from(half.content.find((c) => c.type === "image")!.data!, "base64");
  assert.deepEqual([small.readUInt32BE(16), small.readUInt32BE(20)], [500, 707]);
  const missing = await call("render_page", { path: NOTE, page: 2 });
  assert.equal(missing.isError, true);
});

test("pages, shapes and Markdown edit the notebook through the core functions", async () => {
  const { json, doc, call } = await setup();
  const added = await json("add_page", { path: NOTE, paper: "grid" });
  assert.deepEqual([added.page, added.pages, added.paper], [2, 2, "grid"]);
  const shape = await json("draw_shape", { path: NOTE, page: 2, kind: "rectangle", x: 100, y: 200, w: 300, h: 150 });
  assert.deepEqual(shape.bounds, { x: 100, y: 200, w: 300, h: 150 });
  await json("append_markdown", { path: NOTE, markdown: "$$\\frac{dy}{dx}$$" });
  const parsed = doc();
  assert.equal(parsed.doc.pages.length, 2);
  assert.equal(parsed.doc.pages[1].strokes.length, 1);
  assert.match(parsed.head, /My own notes\.\n\n\$\$\\frac\{dy\}\{dx\}\$\$\n\n$/);
  const off = await call("write_handwriting", { path: NOTE, page: 1, text: "too low", y: 1400 });
  assert.equal(off.isError, true);
  assert.match(off.content[0].text!, /off the page/);
  const marker = await call("append_markdown", { path: NOTE, markdown: MARKER });
  assert.equal(marker.isError, true);
  const read = await json("read_notebook", { path: NOTE });
  assert.equal(read.pages[1].strokes, 1);
  assert.equal(read.pages[1].paper, "grid");
  assert.match(read.markdown, /My own notes/);
});

test("create_notebook makes a parsable notebook and never overwrites", async () => {
  const { json, call, vault } = await setup();
  const r = await json("create_notebook", { path: "New/Agent.md", paper: "dots" });
  assert.equal(r.path, "New/Agent.md");
  assert.equal(parseNotebook(readFileSync(join(vault, "New/Agent.md"), "utf8")).doc.pages[0].paper, "dots");
  const again = await call("create_notebook", { path: NOTE });
  assert.equal(again.isError, true);
});
