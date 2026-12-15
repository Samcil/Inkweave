import { test } from "node:test";
import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeStroke, encodeStroke, quantize } from "../../src/core/codec";
import {
  FormatError,
  MARKER,
  newNotebookText,
  parseNotebook,
  serializeNotebook,
} from "../../src/core/format";
import {
  addStroke,
  duplicate,
  eraseOn,
  insertPage,
  link,
  makeStroke,
  mergeDocs,
  withStrokes,
  recolor,
  removeStrokes,
  replacePage,
  selectIn,
  transformStrokes,
  unlink,
} from "../../src/core/notebook";
import { History } from "../../src/core/history";
import { SpatialIndex } from "../../src/core/spatial";
import { blankPage, type Doc, type Sample, type Style } from "../../src/core/types";

const pen: Style = { pen: "fountain", color: "auto", width: 3 };
const line = (x0: number, y0: number, x1: number, y1: number, n = 20) =>
  Array.from({ length: n }, (_, i): Sample => ({
    x: x0 + ((x1 - x0) * i) / (n - 1),
    y: y0 + ((y1 - y0) * i) / (n - 1),
    p: 0.3 + 0.4 * Math.sin(i),
    t: i * 4,
  }));

test("stroke lines round-trip losslessly at stored precision", () => {
  const s = makeStroke(
    { pen: "highlighter", color: "#ffcc00", width: 18.5 },
    line(10.04, 20.06, 900.55, 1300.25),
    1734190000000,
  );
  const text = encodeStroke(s);
  assert.equal(text.split(" ").length, 6);
  const back = decodeStroke(text);
  assert.deepEqual(back, s);
  assert.equal(encodeStroke(back), text);
  // Quantisation is idempotent, so re-encoding never drifts.
  for (const q of s.points) assert.deepEqual(quantize(q), q);
});

test("payload is several times smaller than JSON for smooth handwriting", () => {
  const smooth = line(100, 100, 160, 140, 50).map((q, i) => ({ ...q, p: 0.4 + i / 200 }));
  const s = makeStroke(pen, smooth, Date.now());
  const payload = encodeStroke(s).split(" ")[5];
  const json = JSON.stringify(s.points).length;
  assert.ok(payload.length * 5 < json, `payload ${payload.length} vs JSON ${json}`);
});

test("corrupt stroke lines are rejected, not guessed", () => {
  const good = encodeStroke(makeStroke(pen, line(0, 0, 10, 10), 5));
  const parts = good.split(" ");
  const bad = [
    "",
    good + " extra",
    ["UPPER", ...parts.slice(1)].join(" "),
    [parts[0], "x", ...parts.slice(2)].join(" "),
    [...parts.slice(0, 2), "zzzzzz", ...parts.slice(3)].join(" "),
    [...parts.slice(0, 3), "-1", ...parts.slice(4)].join(" "),
    [...parts.slice(0, 5), parts[5].slice(0, -3)].join(" "),
    [...parts.slice(0, 5), parts[5] + "AA"].join(" "),
    [...parts.slice(0, 5), "!!"].join(" "),
  ];
  for (const b of bad) assert.throws(() => decodeStroke(b), Error, b);
});

function sampleDoc(): Doc {
  let page = blankPage("grid");
  page = addStroke(page, makeStroke(pen, line(100, 100, 300, 120), 1));
  page = addStroke(page, makeStroke(pen, line(100, 200, 300, 220), 2));
  const linked = link(page, [page.strokes[0].id], "Power rule");
  return { pages: [linked.page, blankPage("ruled")] };
}

test("notebook text keeps user Markdown byte for byte and re-saves identically", () => {
  const head = "---\r\ninkweave: notebook\r\ntags: [calc]\r\n---\r\n# My notes  \r\nSee [[Limits]].\r\n";
  const text = serializeNotebook(head, sampleDoc());
  const parsed = parseNotebook(text);
  assert.equal(parsed.head, head);
  assert.equal(parsed.doc.pages.length, 2);
  assert.equal(parsed.doc.pages[0].regions[0].target, "Power rule");
  assert.equal(serializeNotebook(parsed.head, parsed.doc), text);
  // The link is real Markdown outside any comment, with a block ID.
  assert.match(text, /\n- \[\[Power rule\]\] \^iw-[a-z0-9]+\n/);
  const linkAt = text.indexOf("[[Power rule]]");
  const commentAt = text.indexOf("\n%%\n");
  assert.ok(linkAt > text.indexOf(MARKER) && linkAt < commentAt);
});

test("a new notebook is a valid empty notebook with frontmatter", () => {
  const parsed = parseNotebook(newNotebookText("dots"));
  assert.match(parsed.head, /^---\ninkweave: notebook\n---\n/);
  assert.equal(parsed.doc.pages.length, 1);
  assert.equal(parsed.doc.pages[0].paper, "dots");
});

test("unknown text in the managed section stops parsing instead of being lost", () => {
  const text = serializeNotebook("# x\n", sampleDoc());
  const tampered = [
    text.replace("%%\n```inkweave-page", "my own note\n%%\n```inkweave-page"),
    text.replace(/\n```\n%%\n$/, "\n"),
    text.replace("```inkweave-page\npage", "```inkweave-page\npaeg"),
    text + "<<<<<<< HEAD\n",
  ];
  for (const t of tampered)
    assert.throws(() => parseNotebook(t), FormatError);
});

test("deleting a link line in Markdown removes that link and keeps the ink", () => {
  const text = serializeNotebook("", sampleDoc());
  const edited = text.replace(/- \[\[Power rule\]\] \^iw-[a-z0-9]+\n\n/, "");
  const parsed = parseNotebook(edited);
  assert.equal(parsed.doc.pages[0].regions.length, 0);
  assert.equal(parsed.doc.pages[0].strokes.length, 2);
});

test("a renamed link target (as Obsidian rewrites it) is picked up", () => {
  const text = serializeNotebook("", sampleDoc());
  const renamed = text.replace("[[Power rule]]", "[[Maths/Power rule|power rule]]");
  const r = parseNotebook(renamed).doc.pages[0].regions[0];
  assert.equal(r.target, "Maths/Power rule|power rule");
});

function merge3(head: string, base: Doc, a: Doc, b: Doc, union: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "iw-merge-"));
  try {
    const f = (n: string, d: Doc) => writeFileSync(join(dir, n), serializeNotebook(head, d));
    f("a.md", a);
    f("base.md", base);
    f("b.md", b);
    const args = ["merge-file", ...(union ? ["--union"] : []), "a.md", "base.md", "b.md"];
    try {
      execFileSync("git", args, { cwd: dir, stdio: "pipe" });
    } catch {
      return { conflict: true, doc: undefined };
    }
    return { conflict: false, doc: parseNotebook(readFileSync(join(dir, "a.md"), "utf8")).doc };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("edits to different pages on two devices merge with plain git", () => {
  const base = sampleDoc();
  const a = replacePage(base, 0, addStroke(base.pages[0], makeStroke(pen, line(400, 400, 500, 500), 3)));
  const b = replacePage(base, 1, addStroke(base.pages[1], makeStroke(pen, line(50, 50, 80, 90), 4)));
  const r = merge3("# C\n", base, a, b, false);
  assert.equal(r.conflict, false);
  assert.equal(r.doc!.pages[0].strokes.length, 3);
  assert.equal(r.doc!.pages[1].strokes.length, 1);
});

test("same-page edits need a union merge, which keeps both devices' ink", () => {
  const base = sampleDoc();
  const p0 = base.pages[0];
  const a = replacePage(base, 0, addStroke(p0, makeStroke(pen, line(400, 400, 500, 500), 3)));
  const b = replacePage(base, 0, addStroke(p0, makeStroke(pen, line(600, 600, 700, 700), 4)));
  assert.equal(merge3("", base, a, b, false).conflict, true, "plain git conflicts on adjacent appends");
  const r = merge3("", base, a, b, true);
  assert.equal(r.doc!.pages[0].strokes.length, 4);
  // Erase on one device and append on the other: union keeps the erased
  // stroke ("add wins") but never corrupts the file.
  const erased = replacePage(base, 0, removeStrokes(p0, [p0.strokes[1].id]));
  const u = merge3("", base, a, erased, true);
  assert.equal(u.doc!.pages[0].strokes.length, 3);
  assert.equal(u.doc!.pages[0].regions.length, 1);
});

test("a merge that duplicates a stroke line keeps one copy and warns", () => {
  const text = serializeNotebook("", sampleDoc());
  const strokeLine = text.split("\n").find((l) => /^[a-z0-9]{10} f /.test(l))!;
  const doubled = text.replace(strokeLine, strokeLine + "\n" + strokeLine);
  const parsed = parseNotebook(doubled);
  assert.equal(parsed.doc.pages[0].strokes.length, 2);
  assert.equal(parsed.warnings.length, 1);
});

test("regions follow erased fragments and vanish with their last stroke", () => {
  let page = blankPage();
  page = addStroke(page, makeStroke(pen, line(100, 100, 500, 100, 60), 1));
  const { page: linked, region } = link(page, [page.strokes[0].id], "Target");
  // Cut through the middle: two fragments, both still linked.
  const cut = eraseOn(linked, [{ x: 300, y: 80, p: 1 }, { x: 300, y: 120, p: 1 }], 6, {
    whole: false,
    highlightsOnly: false,
  });
  assert.equal(cut.strokes.length, 2);
  assert.equal(cut.regions.length, 1);
  assert.deepEqual(new Set(cut.regions[0].ids), new Set(cut.strokes.map((s) => s.id)));
  assert.equal(cut.regions[0].id, region!.id);
  // Whole-stroke erase across both removes the region too.
  const gone = eraseOn(cut, line(90, 100, 510, 100, 40), 8, { whole: true, highlightsOnly: false });
  assert.equal(gone.strokes.length, 0);
  assert.equal(gone.regions.length, 0);
  // A miss returns the same page object.
  assert.equal(eraseOn(cut, [{ x: 900, y: 900, p: 1 }], 5, { whole: false, highlightsOnly: false }), cut);
});

test("move and resize keep IDs, stay on the page; duplicate gets fresh IDs", () => {
  let page = blankPage();
  page = addStroke(page, makeStroke(pen, line(100, 100, 200, 150), 1));
  const id = page.strokes[0].id;
  const moved = transformStrokes(page, [id], { scale: 1, ox: 0, oy: 0, dx: 5000, dy: -5000 });
  assert.equal(moved.strokes[0].id, id);
  for (const q of moved.strokes[0].points) {
    assert.ok(q.x >= 0 && q.x <= page.width && q.y >= 0 && q.y <= page.height);
  }
  const bigger = transformStrokes(page, [id], { scale: 2, ox: 100, oy: 100, dx: 0, dy: 0 });
  assert.equal(bigger.strokes[0].style.width, 6);
  assert.equal(bigger.strokes[0].points.at(-1)!.x, 300);
  const dup = duplicate(page, [id]);
  assert.equal(dup.page.strokes.length, 2);
  assert.notEqual(dup.ids[0], id);
  assert.equal(recolor(page, [id], "auto"), page, "no-op recolour returns same page");
});

test("lasso selects contained ink; unlink and page insertion behave", () => {
  let page = blankPage();
  page = addStroke(page, makeStroke(pen, line(100, 100, 150, 120), 1));
  page = addStroke(page, makeStroke(pen, line(400, 400, 450, 420), 2));
  const loop = [
    { x: 80, y: 80, p: 0.5 },
    { x: 200, y: 80, p: 0.5 },
    { x: 200, y: 160, p: 0.5 },
    { x: 80, y: 160, p: 0.5 },
  ];
  assert.deepEqual(selectIn(page, loop), [page.strokes[0].id]);
  const linked = link(page, [page.strokes[0].id], "X");
  assert.equal(unlink(linked.page, linked.region!.id).regions.length, 0);
  const doc = insertPage({ pages: [page] }, 1);
  assert.equal(doc.pages.length, 2);
  assert.equal(doc.pages[1].paper, page.paper);
});

test("history undoes and redoes snapshots and clears redo on a new edit", () => {
  const h = new History<number>(3);
  h.record(1);
  h.record(2);
  assert.equal(h.undo(3), 2);
  assert.equal(h.redo(2), 3);
  assert.equal(h.undo(3), 2);
  h.record(2);
  assert.equal(h.canRedo, false);
  for (let i = 0; i < 10; i++) h.record(i);
  let n = 0;
  while (h.undo(0) !== undefined) n++;
  assert.equal(n, 3);
});

test("spatial index finds wide strokes near a query and forgets removed ones", () => {
  const idx = new SpatialIndex();
  const thin = makeStroke(pen, line(10, 10, 20, 20), 1);
  const wide = makeStroke({ pen: "highlighter", color: "#ffff00", width: 60 }, line(300, 300, 310, 300), 1);
  idx.sync([thin, wide]);
  // The highlighter's centre line is 25 units away but its ink reaches.
  assert.ok(idx.query({ left: 300, right: 310, top: 320, bottom: 330 }).has(wide));
  assert.ok(!idx.query({ left: 500, right: 600, top: 500, bottom: 600 }).size);
  idx.sync([wide]);
  assert.equal(idx.size, 1);
  assert.ok(!idx.query({ left: 0, right: 50, top: 0, bottom: 50 }).has(thin));
});

test("an empty document still has a finite layout (host loads the file later)", async () => {
  const { layout, fitWidth } = await import("../../src/engine/viewport");
  const l = layout({ pages: [] });
  assert.ok(Number.isFinite(l.width) && l.width > 0);
  assert.ok(Number.isFinite(fitWidth(l, 800)));
});

test("one eraser gesture cutting a linked stroke several times keeps every fragment linked", () => {
  let page = blankPage();
  page = addStroke(page, makeStroke(pen, line(100, 100, 500, 100, 80), 1));
  ({ page } = link(page, [page.strokes[0].id], "Target"));
  // The eraser tool shares one origins map across the whole gesture.
  const origins = new Map<string, string>();
  const mode = { whole: false, highlightsOnly: false };
  for (const x of [200, 300, 150])
    page = eraseOn(page, [{ x, y: 80, p: 1 }, { x, y: 120, p: 1 }], 6, mode, origins);
  assert.equal(page.strokes.length, 4);
  assert.equal(page.regions.length, 1, "the link survives");
  assert.deepEqual(new Set(page.regions[0].ids), new Set(page.strokes.map((s) => s.id)));
});

test("a later eraser step leaves earlier fragments as the same objects (caches and redraws rely on it)", () => {
  let page = blankPage();
  page = addStroke(page, makeStroke(pen, line(100, 100, 500, 100, 80), 1));
  page = addStroke(page, makeStroke(pen, line(100, 300, 500, 300, 80), 1));
  const origins = new Map<string, string>();
  const mode = { whole: false, highlightsOnly: false };
  // Cut the top stroke, then move on and cut the bottom one in the same gesture.
  const first = eraseOn(page, [{ x: 300, y: 80, p: 1 }, { x: 300, y: 120, p: 1 }], 6, mode, origins);
  const fragments = first.strokes.filter((s) => origins.has(s.id));
  assert.equal(fragments.length, 2);
  const second = eraseOn(first, [{ x: 300, y: 280, p: 1 }, { x: 300, y: 320, p: 1 }], 6, mode, origins);
  assert.equal(second.strokes.length, 4);
  for (const f of fragments) assert.ok(second.strokes.includes(f), "an untouched fragment keeps its identity");
});

test("anything the serialiser writes, the parser reads back", () => {
  let page = blankPage();
  page = addStroke(page, makeStroke({ ...pen, width: 0.001 }, line(100, 100, 200, 100), 1));
  page = addStroke(page, makeStroke({ ...pen, width: 999 }, line(100, 200, 200, 200), 1));
  const long = Array.from({ length: 100_050 }, (_, i) => ({ x: 100 + (i % 500), y: 300, p: 0.5, t: i }));
  page = addStroke(page, makeStroke(pen, long, 1));
  const linked = link(page, [page.strokes[0].id], "Odd ] name [x]");
  const text = serializeNotebook("", { pages: [linked.page] });
  const back = parseNotebook(text);
  assert.equal(back.doc.pages[0].strokes.length, 3);
  assert.ok(back.doc.pages[0].strokes[0].style.width > 0);
  assert.ok(back.doc.pages[0].strokes[2].points.length <= 100_000);
  assert.equal(back.doc.pages[0].regions.length, 1, "an unrepresentable target keeps the excerpt");
});

test("a merge that repeats a page block keeps the ink from both copies", () => {
  const doc = sampleDoc();
  const text = serializeNotebook("", doc);
  const block = text.slice(text.indexOf("```inkweave-page"), text.indexOf("```", text.indexOf("```inkweave-page") + 3) + 3);
  const extra = addStroke(doc.pages[0], makeStroke(pen, line(300, 600, 400, 650), 9));
  const other = serializeNotebook("", { pages: [extra] });
  const otherBlock = other.slice(other.indexOf("```inkweave-page"), other.indexOf("```", other.indexOf("```inkweave-page") + 3) + 3);
  const merged = text.replace(block, block + "\n" + otherBlock);
  const parsed = parseNotebook(merged);
  assert.equal(parsed.doc.pages.length, doc.pages.length);
  assert.equal(parsed.doc.pages[0].strokes.length, doc.pages[0].strokes.length + 1);
  assert.ok(parsed.warnings.some((w) => /page/i.test(w)));
});

test("an external change while local edits are unsaved merges instead of discarding either", () => {
  const base = sampleDoc();
  const p0 = base.pages[0];
  // Local: add a stroke, erase one, change paper.
  let ours = replacePage(base, 0, addStroke(removeStrokes(p0, [p0.strokes[0].id]), makeStroke(pen, line(100, 900, 300, 900), 5)));
  ours = replacePage(ours, 0, { ...ours.pages[0], paper: "dots" });
  // Remote (another device via Sync): add a different stroke and a new page.
  let theirs = replacePage(base, 0, addStroke(p0, makeStroke(pen, line(100, 1100, 300, 1100), 6)));
  theirs = insertPage(theirs, 1);
  const merged = mergeDocs(base, ours, theirs);
  assert.equal(merged.pages.length, 3);
  const ids = new Set(merged.pages[0].strokes.map((s) => s.id));
  assert.ok(!ids.has(p0.strokes[0].id), "local erase kept");
  assert.ok(ours.pages[0].strokes.every((s) => ids.has(s.id)), "local strokes kept");
  assert.ok(theirs.pages[0].strokes.slice(-1).every((s) => ids.has(s.id)), "remote stroke kept");
  assert.equal(merged.pages[0].paper, "dots");
  // No local edits: the remote document wins as is.
  assert.equal(mergeDocs(base, base, theirs), theirs);
});

test("second review: merge keeps a new local page near its place; resolve survives a cyclic origins map", () => {
  const base: Doc = { pages: [blankPage(), blankPage(), blankPage()] };
  // We add a page after page 2; they delete page 2.
  const ours: Doc = { pages: [base.pages[0], base.pages[1], blankPage("grid"), base.pages[2]] };
  const theirs: Doc = { pages: [base.pages[0], base.pages[2]] };
  const merged = mergeDocs(base, ours, theirs);
  assert.equal(merged.pages.length, 3);
  assert.equal(merged.pages[1].id, ours.pages[2].id, "the new page stays after page 1, not first");
  const page = addStroke(blankPage(), makeStroke(pen, line(0, 0, 10, 10), 1));
  const linked = link(page, [page.strokes[0].id], "X").page;
  const cyclic = new Map([["aaaa", "bbbb"], ["bbbb", "aaaa"]]);
  const gone = withStrokes(linked, [], cyclic);
  assert.equal(gone.regions.length, 0);
});

test("second review: a user comment that mentions Inkweave is not the marker", () => {
  const text = "# Notes\n%% Inkweave todo: check this %%\n" + newNotebookText("dots").split("\n").slice(3).join("\n");
  const parsed = parseNotebook(text);
  assert.ok(parsed.head.includes("%% Inkweave todo"));
});

test("second review: the serialiser never writes an unreadable stroke", () => {
  let page = blankPage();
  page = addStroke(page, { ...makeStroke({ ...pen, width: NaN }, line(0, 0, 50, 50), NaN) });
  page = addStroke(page, { ...makeStroke(pen, line(0, 0, 50, 50), 1), points: [] });
  const back = parseNotebook(serializeNotebook("", { pages: [page] }));
  assert.equal(back.doc.pages[0].strokes.length, 1, "the empty stroke is dropped, the NaN one repaired");
});

test("when the view narrows or widens (a sidebar opens or closes) the page refits, keeping zoom and place", async () => {
  const { layout, fitWidth, refit, toDoc, clampView } = await import("../../src/engine/viewport");
  const page = { id: "pa", width: 800, height: 1100, paper: "plain", strokes: [], items: [] } as any;
  const l = layout({ pages: [page, { ...page, id: "pb" }, { ...page, id: "pc" }] } as any);
  // Fitted to a 1200px-wide area, scrolled down to the second page.
  const wide = fitWidth(l, 1200);
  const before = clampView({ scale: wide, x: 0, y: -1400 }, l, 1200, 900);
  const top = toDoc(before, 600, 0);
  // The sidebar takes 300px: the page shrinks to fit, the same text stays at the top.
  const narrow = refit(before, l, 1200, 900, 900);
  assert.ok(Math.abs(narrow.scale - fitWidth(l, 900)) < 1e-9, "still fitted to the width");
  assert.ok(narrow.x >= 0 && narrow.x + l.width * narrow.scale <= 900 + 1e-6, "no part of the page hidden under the sidebar");
  assert.ok(Math.abs(toDoc(narrow, 450, 0).y - top.y) < 1, "the same line stays at the top");
  // Closing it again comes back to where it was: no gap on the left.
  const back = refit(narrow, l, 900, 1200, 900);
  assert.ok(Math.abs(back.scale - before.scale) < 1e-9);
  assert.ok(Math.abs(back.x - before.x) < 1 && Math.abs(back.y - before.y) < 1);
  // Zoomed in to twice the fit, it stays twice the fit.
  const zoomed = refit({ ...before, scale: wide * 2 }, l, 1200, 900, 900);
  assert.ok(Math.abs(zoomed.scale / fitWidth(l, 900) - 2) < 1e-9);
});

test("a drawer floating over the view leaves the pages the room beside it", async () => {
  const { coveredSides } = await import("../../src/engine/viewport");
  const host = { left: 0, right: 1056 };
  // Obsidian mobile's left drawer, unpinned: it covers the first 466 px.
  assert.deepEqual(coveredSides(host, [{ left: 16, right: 466 }]), { left: 466, right: 0 });
  // A right drawer covers the other side.
  assert.deepEqual(coveredSides(host, [{ left: 700, right: 1056 }]), { left: 0, right: 356 });
  // Closed drawers (no box) and a pinned one beside the view cover nothing.
  assert.deepEqual(coveredSides(host, [{ left: 0, right: 0 }, { left: -450, right: 0 }]), { left: 0, right: 0 });
  // A view that starts after a ribbon is covered only where they overlap.
  assert.deepEqual(coveredSides({ left: 60, right: 1056 }, [{ left: 16, right: 466 }]), { left: 406, right: 0 });
  // Never more than half the view: a drawer that wide is a full-screen sheet (a phone), not a sidebar.
  assert.deepEqual(coveredSides({ left: 0, right: 400 }, [{ left: 0, right: 380 }]), { left: 0, right: 0 });
});
