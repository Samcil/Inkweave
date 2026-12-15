// The tools that let an agent do what a person does by hand: pick ink, change
// it, link it, handle pages, pictures and PDFs, and follow the vault's graph.
import { mock, test } from "node:test";
import * as assert from "node:assert/strict";
import { cpSync, existsSync, promises as fsp, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { newNotebookText, parseNotebook } from "../../src/core/format";
import { pdfPageSizes } from "../../src/mcp/pdf";
import { createServer } from "../../src/mcp/server";
import { Vault } from "../../src/mcp/vault";

const NOTE = "Maths/Calculus.md";
const PDF = "docs/demo-vault/Tutorial demo/Handouts/ECG and pharmacokinetics handout.pdf";
// 2 x 1 red PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwMAAAAYBAQAGtQvKAAAAAElFTkSuQmCC", "base64");

async function connect(root: string, opts?: { readOnly?: boolean }) {
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer(await Vault.open(root), opts).connect(a), client.connect(b)]);
  type R = { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as R;
  const json = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args);
    assert.ok(!r.isError, `${name} failed: ${r.content[0]?.text}`);
    return JSON.parse(r.content[0].text!);
  };
  const refused = async (name: string, args: Record<string, unknown>, why: RegExp) => {
    const r = await call(name, args);
    assert.equal(r.isError, true, `${name} should refuse`);
    assert.match(r.content[0].text!, why);
  };
  return { client, call, json, refused };
}

async function setup() {
  const vault = join(mkdtempSync(join(tmpdir(), "inkweave-agent-")), "vault");
  for (const d of ["Maths", "Files", ".obsidian"]) mkdirSync(join(vault, d), { recursive: true });
  writeFileSync(join(vault, NOTE), newNotebookText("ruled").replace("---\n\n", "---\n\nMy own notes on [[Chain rule]]. #maths\n\n"));
  writeFileSync(join(vault, "Maths/Chain rule.md"), "---\ntags: [maths, rules]\n---\n# Chain rule\n\nSee [[Power rule|the power rule]] and [[Missing note]].\n");
  writeFileSync(join(vault, "Maths/Power rule.md"), "# Power rule\n\nDerivative of x^n.\n");
  writeFileSync(join(vault, "Files/red.png"), PNG);
  cpSync(PDF, join(vault, "Files/handout.pdf"));
  const c = await connect(vault);
  const text = (rel = NOTE) => readFileSync(join(vault, rel), "utf8");
  const doc = () => parseNotebook(text()).doc;
  return { vault, text, doc, ...c };
}
const words = async (json: Awaited<ReturnType<typeof setup>>["json"]) => ({
  top: await json("write_handwriting", { path: NOTE, page: 1, text: "keep this", x: 100, y: 100 }),
  low: await json("write_handwriting", { path: NOTE, page: 1, text: "change this", x: 100, y: 300 }),
});
/** The exact box a tool reported, grown a little as an agent would. */
const around = (b: { x: number; y: number; w: number; h: number }, by = 6) => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by });

test("find_ink groups strokes into words, and a group's bounds select exactly that group", async () => {
  const { json, doc } = await setup();
  const { top, low } = await words(json);
  const { groups } = await json("find_ink", { path: NOTE, page: 1 });
  assert.equal(groups.length, 4, "keep / this / change / this");
  assert.equal(groups.reduce((n: number, g: { strokes: number }) => n + g.strokes, 0), top.strokes + low.strokes);
  assert.ok(groups[0].bounds.y < groups[2].bounds.y, "in reading order");
  const before = doc().pages[0].strokes.length;
  const r = await json("erase_ink", { path: NOTE, page: 1, area: groups[2].bounds });
  assert.equal(r.erased, groups[2].strokes);
  assert.equal(doc().pages[0].strokes.length, before - groups[2].strokes);
});

test("draw_strokes draws any figure, smooth or straight, and refuses to leave the page", async () => {
  const { json, refused, doc } = await setup();
  const curve = Array.from({ length: 13 }, (_, i) => [200 + i * 40, 600 - Math.round(150 * Math.sin(i / 2))]);
  const r = await json("draw_strokes", { path: NOTE, page: 1, strokes: [curve, [[200, 800], [700, 800]]], smooth: true, color: "#1c7ed6", width: 3, dash: "dashed" });
  assert.equal(r.strokes, 2);
  const [a, b] = doc().pages[0].strokes;
  assert.deepEqual([a.style.color, a.style.width, a.style.dash], ["#1c7ed6", 3, "dashed"]);
  assert.ok(a.points.length > 40, "densified so the pen outline is smooth");
  for (const [x, y] of curve) assert.ok(a.points.some((p) => Math.hypot(p.x - x, p.y - y) < 4), `passes through ${x},${y}`);
  assert.ok(b.points.every((p) => p.y === 800));
  await refused("draw_strokes", { path: NOTE, page: 1, strokes: [[[10, 10], [2000, 10]]] }, /off the page/);
});

test("highlight covers an area beneath the ink; fill_area shades a closed shape and says when one is open", async () => {
  const { json, refused, doc } = await setup();
  const { low } = await words(json);
  await json("highlight", { path: NOTE, page: 1, area: low.bounds });
  const band = doc().pages[0].strokes.at(-1)!;
  assert.equal(band.style.pen, "highlighter");
  assert.equal(band.style.width, low.bounds.h);
  const left = band.points[0].x - band.style.width / 2, right = band.points.at(-1)!.x + band.style.width / 2;
  assert.ok(Math.abs(left - low.bounds.x) < 1 && Math.abs(right - low.bounds.x - low.bounds.w) < 1, "the flat ends meet the area's edges");
  await json("draw_shape", { path: NOTE, page: 1, kind: "circle", x: 500, y: 700, w: 200, h: 200 });
  await json("fill_area", { path: NOTE, page: 1, x: 600, y: 800, color: "#ffd43b" });
  assert.equal(doc().pages[0].strokes.at(-1)!.style.pen, "fill");
  await refused("fill_area", { path: NOTE, page: 1, x: 300, y: 1200 }, /closed/);
});

test("erase_ink: an area, a rubbing path, highlights only, or the whole page", async () => {
  const { json, refused, doc } = await setup();
  const { top, low } = await words(json);
  await json("highlight", { path: NOTE, page: 1, area: low.bounds });
  const marks = await json("erase_ink", { path: NOTE, page: 1, all: true, highlights_only: true });
  assert.equal(marks.erased, 1);
  assert.equal(doc().pages[0].strokes.length, top.strokes + low.strokes, "the writing under the highlight stays");
  await json("draw_shape", { path: NOTE, page: 1, kind: "line", x: 200, y: 900, w: 400, h: 0 });
  await json("erase_ink", { path: NOTE, page: 1, along: [[400, 860], [400, 940]], radius: 20 });
  const pieces = doc().pages[0].strokes.slice(-2).map((s) => [Math.round(s.points[0].x), Math.round(s.points.at(-1)!.x)]);
  assert.deepEqual(pieces, [[200, 380], [420, 600]], "only the part under the rubber goes");
  await refused("erase_ink", { path: NOTE, page: 1 }, /area, along or all/);
  await refused("erase_ink", { path: NOTE, page: 1, area: { x: 800, y: 1300, w: 50, h: 50 } }, /Nothing .* inside/);
  await json("erase_ink", { path: NOTE, page: 1, all: true });
  assert.equal(doc().pages[0].strokes.length, 0);
});

test("move_ink moves, scales, turns and copies; to another page it takes its link along", async () => {
  const { json, doc } = await setup();
  const { low } = await words(json);
  const area = around(low.bounds);
  const moved = await json("move_ink", { path: NOTE, page: 1, area, dx: 100, dy: 50 });
  assert.ok(Math.abs(moved.bounds.x - low.bounds.x - 100) < 0.2 && Math.abs(moved.bounds.y - low.bounds.y - 50) < 0.2);
  const big = await json("move_ink", { path: NOTE, page: 1, area: around(moved.bounds), scale: 2 });
  assert.ok(Math.abs(big.bounds.w - 2 * moved.bounds.w) < 0.5 && Math.abs(big.bounds.x - moved.bounds.x) < 0.2, "from its top left corner");
  const n = doc().pages[0].strokes.length;
  const copy = await json("move_ink", { path: NOTE, page: 1, area: around(big.bounds), dy: 300, copy: true });
  assert.equal(doc().pages[0].strokes.length, n + low.strokes);
  const turned = await json("move_ink", { path: NOTE, page: 1, area: around(copy.bounds), rotate: 90 });
  assert.ok(turned.bounds.h > turned.bounds.w, "a line of writing stood on end");
  await json("link_ink", { path: NOTE, page: 1, area: around(big.bounds), target: "Chain rule" });
  await json("add_page", { path: NOTE });
  await json("move_ink", { path: NOTE, page: 1, area: around(big.bounds), to_page: 2 });
  const d = doc();
  assert.equal(d.pages[1].strokes.length, low.strokes);
  assert.equal(d.pages[1].regions[0].target, "Chain rule", "the link moved with its ink");
  assert.equal(d.pages[0].regions.length, 0);
});

test("style_ink restyles what an area holds and leaves the rest", async () => {
  const { json, refused, doc } = await setup();
  const { top, low } = await words(json);
  const r = await json("style_ink", { path: NOTE, page: 1, area: around(low.bounds), color: "#e03131", pen: "fountain", width: 4 });
  assert.equal(r.restyled, low.strokes);
  const red = doc().pages[0].strokes.filter((s) => s.style.color === "#e03131" && s.style.pen === "fountain" && s.style.width === 4);
  assert.equal(red.length, low.strokes);
  assert.equal(doc().pages[0].strokes.length - red.length, top.strokes);
  await refused("style_ink", { path: NOTE, page: 1, area: around(low.bounds) }, /color, pen, width or dash/);
});

test("link_ink makes the link the graph sees, with its preview where Obsidian keeps attachments; remove_link undoes it", async () => {
  const { json, refused, vault, text, doc } = await setup();
  writeFileSync(join(vault, ".obsidian/app.json"), JSON.stringify({ attachmentFolderPath: "./Attachments" }));
  const { low } = await words(json);
  const area = around(low.bounds);
  await refused("link_ink", { path: NOTE, page: 1, area, target: "No such topic" }, /create_note/);
  const r = await json("link_ink", { path: NOTE, page: 1, area, target: "Chain rule" });
  const preview = `Maths/Attachments/Calculus iw-${r.link}.svg`;
  assert.equal(r.preview, preview);
  assert.match(readFileSync(join(vault, preview), "utf8"), /^<svg /);
  assert.ok(text().includes(`- [[Chain rule]] ![[${preview}]] ^iw-${r.link}`));
  const back = await json("note_links", { path: "Maths/Chain rule.md" });
  assert.deepEqual(back.backlinks.map((b: { path: string; ink?: boolean }) => [b.path, !!b.ink]), [[NOTE, true]], "a handwritten link counts as a backlink");
  const made = await json("link_ink", { path: NOTE, page: 1, area, target: "Maths/Related rates", create_note: true });
  assert.equal(made.created, "Maths/Related rates.md");
  assert.ok(existsSync(join(vault, "Maths/Related rates.md")));
  await json("remove_link", { path: NOTE, link: r.link });
  assert.equal(doc().pages[0].regions.length, 1);
  assert.equal(doc().pages[0].strokes.length > 0, true, "the ink stays");
  assert.ok(!existsSync(join(vault, preview)) && existsSync(join(vault, ".trash", `Calculus iw-${r.link}.svg`)), "the preview goes to the vault's trash");
  await json("undo", { path: NOTE });
  assert.equal(doc().pages[0].regions.length, 2);
  assert.ok(existsSync(join(vault, preview)), "undo brings the preview back too");
});

test("pictures: placed at their own shape, seen by the agent, moved by id", async () => {
  const { json, call, refused, doc } = await setup();
  const r = await json("place_picture", { path: NOTE, page: 1, file: "Files/red.png", x: 300, y: 400, w: 200 });
  assert.deepEqual(r.bounds, { x: 300, y: 400, w: 200, h: 100 });
  const read = await json("read_notebook", { path: NOTE });
  assert.equal(read.pages[0].pictures[0].id, r.id);
  await json("move_ink", { path: NOTE, page: 1, ids: [r.id], dx: 50 });
  assert.equal(doc().pages[0].items![0].x, 350);
  const seen = await call("view_picture", { file: "red.png" });
  assert.deepEqual([seen.content[0].type, seen.content[0].mimeType], ["image", "image/png"]);
  assert.equal(seen.content[0].data, PNG.toString("base64"));
  await refused("view_picture", { file: "../../secret.png" }, /outside the vault|No such/);
  await refused("place_picture", { path: NOTE, page: 1, file: "Maths/Chain rule.md" }, /image/);
});

test("add_pdf_pages puts each PDF page under its own notebook page, at the PDF's shape", async () => {
  const { json, refused, doc } = await setup();
  const r = await json("add_pdf_pages", { path: NOTE, pdf: "handout.pdf", first: 2 });
  const d = doc();
  assert.equal(d.pages.length, 1 + r.added);
  assert.equal(d.pages[1].items![0].src, "Files/handout.pdf#page=2");
  assert.equal(d.pages[1].items![0].locked, true);
  assert.ok(Math.abs(d.pages[1].height - 1414) <= 2, `A4: ${d.pages[1].height}`);
  await refused("add_pdf_pages", { path: NOTE, pdf: "Files/red.png" }, /PDF/);
  await refused("add_pdf_pages", { path: NOTE, pdf: "handout.pdf", first: 99 }, /has \d+ page/);
});

test("pdfPageSizes reads inherited boxes, rotation and compressed object streams, in page order", () => {
  const plain = `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Count 3/MediaBox[0 0 600 800]/Kids[5 0 R 3 0 R]>> endobj
3 0 obj <</Type/Page/Parent 2 0 R/Rotate 90>> endobj
4 0 obj <</Type/Page/Parent 5 0 R/MediaBox [0 0 100 50]/CropBox [10 10 90 40]>> endobj
5 0 obj <</Type/Pages/Parent 2 0 R/Kids[4 0 R 6 0 R]/Count 2>> endobj
6 0 obj <</Type/Page/Parent 5 0 R>> endobj
trailer <</Root 1 0 R>>`;
  const want = [{ w: 80, h: 30 }, { w: 600, h: 800 }, { w: 800, h: 600 }];
  assert.deepEqual(pdfPageSizes(Buffer.from(plain, "latin1")), want);
  // The same objects packed into an object stream, as LaTeX and Word write them.
  const objs = [...plain.matchAll(/^(\d) 0 obj (.*) endobj$/gm)].map((m) => [m[1], m[2]]);
  let at = 0;
  const index = objs.map(([n, body]) => { const s = `${n} ${at}`; at += body.length + 1; return s; }).join(" ") + " ";
  const z = deflateSync(Buffer.from(index + objs.map((o) => o[1]).join(" "), "latin1"));
  const packed = Buffer.concat([
    Buffer.from(`%PDF-1.5\n9 0 obj <</Type/ObjStm/N ${objs.length}/First ${index.length}/Filter/FlateDecode/Length ${z.length}>> stream\n`, "latin1"), z,
    Buffer.from("\nendstream endobj\n10 0 obj <</Type/XRef/Root 1 0 R/Length 0>> stream\n\nendstream endobj\n", "latin1"),
  ]);
  assert.deepEqual(pdfPageSizes(packed), want);
  assert.throws(() => pdfPageSizes(Buffer.from("not a pdf")), /not a PDF/);
  assert.throws(() => pdfPageSizes(Buffer.from("%PDF-1.4\ntrailer <</Encrypt 3 0 R>>")), /password/);
});

test("pages: move, duplicate, delete, restyle; bookmarks appear in the contents", async () => {
  const { json, refused, doc } = await setup();
  await words(json);
  await json("add_page", { path: NOTE, paper: "grid" });
  await json("arrange_page", { path: NOTE, page: 1, action: "duplicate" });
  assert.deepEqual(doc().pages.map((p) => p.paper), ["ruled", "ruled", "grid"]);
  const moved = await json("arrange_page", { path: NOTE, page: 3, action: "move", to: 1 });
  assert.equal(moved.page, 1);
  assert.deepEqual(doc().pages.map((p) => p.paper), ["grid", "ruled", "ruled"]);
  await json("arrange_page", { path: NOTE, page: 3, action: "delete" });
  assert.equal(doc().pages.length, 2);
  await json("style_page", { path: NOTE, page: 1, paper: "cornell", tint: "#fff8e1" });
  assert.deepEqual([doc().pages[0].paper, doc().pages[0].tint], ["cornell", "#fff8e1"]);
  await json("style_page", { path: NOTE, tint: "none" });
  assert.ok(doc().pages.every((p) => p.tint === undefined) && doc().pages[0].paper === "cornell", "every page when none is named; only what was asked");
  const b = await json("bookmark_page", { path: NOTE, page: 2, title: "Worked examples", level: 1 });
  assert.deepEqual((await json("read_notebook", { path: NOTE })).contents, [{ id: b.bookmark, page: 2, title: "Worked examples", level: 1 }]);
  await json("bookmark_page", { path: NOTE, page: 2, title: "Examples" });
  assert.deepEqual((await json("read_notebook", { path: NOTE })).contents.map((c: { title: string }) => c.title), ["Examples"], "renamed, not added twice");
  await json("bookmark_page", { path: NOTE, page: 2, remove: true });
  assert.equal((await json("read_notebook", { path: NOTE })).contents, undefined);
  await json("arrange_page", { path: NOTE, page: 2, action: "delete" });
  await refused("arrange_page", { path: NOTE, page: 1, action: "delete" }, /only page/);
});

test("a page made from one of the person's templates", async () => {
  const { json, refused, vault, doc } = await setup();
  const server = await connect(vault);
  await server.json("create_notebook", { path: "Inkweave templates/Lab.md", paper: "graph" });
  await server.json("write_handwriting", { path: "Inkweave templates/Lab.md", page: 1, text: "Aim" });
  await json("add_page", { path: NOTE, template: "Lab" });
  assert.equal(doc().pages[1].paper, "graph");
  assert.ok(doc().pages[1].strokes.length > 0, "its ink comes too");
  await refused("add_page", { path: NOTE, template: "Nope" }, /Templates: Lab/);
});

test("the graph: search, read, write and edit notes, and follow links both ways", async () => {
  const { json, refused, text, vault } = await setup();
  const found = await json("search_vault", { query: "power derivative" });
  assert.equal(found.results[0].path, "Maths/Power rule.md");
  assert.deepEqual((await json("search_vault", { query: "#rules" })).results.map((r: { path: string }) => r.path), ["Maths/Chain rule.md"], "frontmatter tags count");
  const links = await json("note_links", { path: "Maths/Chain rule.md" });
  assert.deepEqual(links.links, [{ target: "Power rule", path: "Maths/Power rule.md" }]);
  assert.deepEqual(links.unresolved, ["Missing note"]);
  assert.deepEqual(links.tags, ["maths", "rules"]);
  assert.deepEqual(links.backlinks, [{ path: NOTE }]);
  await json("write_note", { path: "Maths/Limits.md", markdown: "# Limits\n\nSee [[Chain rule]]." });
  await refused("write_note", { path: "Maths/Limits.md", markdown: "again" }, /already exists/);
  await json("write_note", { path: "Maths/Limits.md", markdown: "More.", append: true });
  assert.equal(text("Maths/Limits.md"), "# Limits\n\nSee [[Chain rule]].\n\nMore.\n");
  assert.equal((await json("read_note", { path: "Maths/Limits" })).markdown, text("Maths/Limits.md"), ".md may be left off");
  await json("edit_text", { path: "Maths/Limits.md", old_text: "More.", new_text: "Less." });
  assert.match(text("Maths/Limits.md"), /Less\.\n$/);
  await refused("edit_text", { path: "Maths/Limits.md", old_text: "absent", new_text: "x" }, /not found/);
  await refused("edit_text", { path: "Maths/Chain rule.md", old_text: "rule", new_text: "x" }, /\d times/);
  await refused("write_note", { path: ".obsidian/evil.md", markdown: "x" }, /hidden folder/);
  await refused("write_note", { path: "../evil.md", markdown: "x" }, /outside the vault/);
  assert.ok(readdirSync(vault).every((f) => f !== "evil.md"));
});

test("edit_text changes a notebook's own text and can never reach its handwriting data", async () => {
  const { json, refused, text, doc } = await setup();
  await words(json);
  const ink = JSON.stringify(doc().pages);
  await json("edit_text", { path: NOTE, old_text: "My own notes", new_text: "Notes $& kept" });
  assert.match(text(), /Notes \$& kept on \[\[Chain rule\]\]/, "replacement patterns are plain text");
  assert.equal(JSON.stringify(doc().pages), ink);
  await refused("edit_text", { path: NOTE, old_text: "```inkweave-page", new_text: "" }, /not found/);
  await refused("edit_text", { path: NOTE, old_text: "inkweave: notebook", new_text: "x: y" }, /notebook/);
  const data = await json("read_note", { path: NOTE });
  assert.ok(!data.markdown.includes("inkweave-page"), "reading one as a note leaves the data out");
  assert.deepEqual((await json("search_vault", { query: "inkweave-page" })).results, []);
});

test("undo steps back through the agent's own changes, and never over anyone else's", async () => {
  const { json, refused, text, vault } = await setup();
  const start = text();
  await refused("undo", { path: NOTE }, /Nothing to undo/);
  await json("write_handwriting", { path: NOTE, page: 1, text: "one" });
  const one = text();
  await json("write_handwriting", { path: NOTE, page: 1, text: "two" });
  await json("undo", { path: NOTE });
  assert.equal(text(), one);
  const r = await json("undo", { path: NOTE });
  assert.equal(text(), start);
  assert.equal(r.remaining, 0);
  await json("write_handwriting", { path: NOTE, page: 1, text: "three" });
  writeFileSync(join(vault, NOTE), text().replace("My own", "The person's own"));
  await refused("undo", { path: NOTE }, /changed since/);
  assert.match(text(), /The person's own/);
});

test("a read-only server offers only the tools that look", async () => {
  const { vault } = await setup();
  const { client } = await connect(vault, { readOnly: true });
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["find_ink", "list_notebooks", "note_links", "read_note", "read_notebook", "render_page", "search_vault", "view_picture"]);
  rmSync(vault, { recursive: true });
});

test("the server tells an agent how to work, and every tool says whether it changes anything", async () => {
  const { client } = await setup();
  assert.match(client.getInstructions() ?? "", /render_page/);
  for (const t of (await client.listTools()).tools) {
    assert.ok(t.description && t.description.length > 30, t.name);
    assert.equal(typeof t.annotations?.readOnlyHint, "boolean", t.name);
  }
});

test("a note another program has open for a moment is written once it is let go, and never over that program's own change", async () => {
  const { json, refused, doc, text, vault } = await setup();
  const rename = fsp.rename;
  const busy = () => Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
  let failures = 3;
  // Windows refuses to replace a file that is open elsewhere, as Obsidian's is while it reads it.
  const m = mock.method(fsp, "rename", async (a: string, b: string) => {
    if (failures-- > 0) throw busy();
    return rename(a, b);
  });
  try {
    await json("write_handwriting", { path: NOTE, page: 1, text: "hi", x: 100, y: 100 });
    const strokes = doc().pages[0].strokes.length;
    assert.ok(strokes > 0);
    m.mock.mockImplementation(async () => {
      writeFileSync(join(vault, NOTE), text().replace("My own notes", "My newer notes"));
      throw busy();
    });
    await refused("write_handwriting", { path: NOTE, page: 1, text: "hi", x: 100, y: 300 }, /changed while/);
    assert.match(text(), /My newer notes/);
    assert.equal(doc().pages[0].strokes.length, strokes);
  } finally {
    m.mock.restore();
  }
  assert.deepEqual(readdirSync(join(vault, "Maths")).filter((f) => f.endsWith(".tmp")), [], "no temp files left");
});
