// The highlighter tool end to end, with a stand-in host: tap-to-fill and the
// three line modes ("auto", "straight", "free").
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { PenTool, DEFAULT_PREFS, type EditorPrefs, type HighlightMode, type ToolHost } from "../../src/engine/tools";
import { validatePrefs } from "../../src/engine/prefs";
import { addStroke, makeStroke } from "../../src/core/notebook";
import { blankDoc, type Doc, type Page, type Sample } from "../../src/core/types";

const ring = (cx: number, cy: number, r: number, n = 90): Sample[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: cx + r * Math.cos((2 * Math.PI * i) / n), y: cy + r * Math.sin((2 * Math.PI * i) / n), p: 0.5, t: i * 8 }));
const line = (ax: number, ay: number, bx: number, by: number, n = 30): Sample[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n, p: 0.5, t: i * 8 }));

function host(page: Page, mode: HighlightMode = "auto"): ToolHost & { doc: Doc } {
  const prefs: EditorPrefs = { ...DEFAULT_PREFS, tool: "highlighter", highlightMode: mode, holdToShape: false };
  const h = {
    doc: { pages: [page] } as Doc,
    renderer: { drawLive() {}, clearLive() {} } as unknown as ToolHost["renderer"],
    prefs,
    updatePage(i: number, p: Page) {
      h.doc = { pages: h.doc.pages.map((q, k) => (k === i ? p : q)) };
    },
    setSelection() {},
    setTimer() {},
    clearTimer() {},
    animateLaser() {},
  };
  return h;
}

function draw(h: ToolHost, pts: Sample[]) {
  const tool = new PenTool("highlighter");
  tool.begin(h, 0, pts[0]);
  tool.move(h, pts.slice(1), []);
  tool.end(h);
}

const ink = (pts: Sample[]) => makeStroke({ pen: "ballpoint", color: "#1e1e1e", width: 2 }, pts, 0);

test("a highlighter tap inside half of a split circle shades that half", () => {
  const page = [ring(400, 400, 120), line(260, 400, 540, 400)].reduce((p, s) => addStroke(p, ink(s)), blankDoc().pages[0]);
  const h = host(page);
  draw(h, [{ x: 400, y: 340, p: 0.5, t: 0 }, { x: 401, y: 341, p: 0.5, t: 120 }]);
  const added = h.doc.pages[0].strokes.at(-1)!;
  assert.equal(added.style.pen, "fill");
  assert.equal(added.style.color, DEFAULT_PREFS.highlighter.color);
  const ys = added.points.map((q) => q.y);
  assert.ok(Math.max(...ys) < 402 && Math.min(...ys) > 275, `upper half only: ${Math.min(...ys)}..${Math.max(...ys)}`);
});

test("a tap in open space still leaves a highlighter dot", () => {
  const h = host(blankDoc().pages[0]);
  draw(h, [{ x: 400, y: 340, p: 0.5, t: 0 }, { x: 401, y: 340, p: 0.5, t: 90 }]);
  assert.equal(h.doc.pages[0].strokes.at(-1)!.style.pen, "highlighter");
});

test("auto straightens a nearly straight swipe but leaves shading freehand", () => {
  const wobble = line(100, 500, 600, 500).map((q, i) => ({ ...q, y: q.y + (i % 2 ? 2 : -2) }));
  const zigzag = Array.from({ length: 40 }, (_, i): Sample => ({ x: 300 + (i % 2) * 120, y: 300 + i * 4, p: 0.5, t: i * 8 }));
  const h = host(blankDoc().pages[0], "auto");
  draw(h, wobble);
  draw(h, zigzag);
  const [straight, shading] = h.doc.pages[0].strokes;
  assert.ok(straight.points.every((q) => q.y === straight.points[0].y), "the swipe is levelled");
  assert.ok(shading.points.length >= 30, `shading keeps its path (${shading.points.length} points)`);
  // "straight" turns the same zigzag into one ruler line; "free" leaves the wobble.
  const s = host(blankDoc().pages[0], "straight");
  draw(s, zigzag);
  const ruled = s.doc.pages[0].strokes[0].points;
  const [a, b] = [ruled[0], ruled[ruled.length - 1]];
  const off = (q: Sample) => Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
  // makeStroke quantises to 0.1 units, so allow that much.
  assert.ok(ruled.every((q) => off(q) < 0.15), "always-straight makes one ruler line");
  const f = host(blankDoc().pages[0], "free");
  draw(f, wobble);
  assert.ok(f.doc.pages[0].strokes[0].points.some((q, _, a) => q.y !== a[0].y), "freehand keeps the wobble");
});

test("auto also straightens a shaky swipe that jitters on every sample", () => {
  const jitter = line(140, 322, 300, 326, 30).map((q, i) => ({ ...q, y: q.y + (i % 2 ? 5 : -5) }));
  const h = host(blankDoc().pages[0], "auto");
  draw(h, jitter);
  const ys = h.doc.pages[0].strokes[0].points.map((q) => q.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.6, `straight: ${Math.min(...ys)}..${Math.max(...ys)}`);
});

test("old settings migrate: the Straighten switch off means freehand", () => {
  assert.equal(validatePrefs({ highlightStraight: false }).highlightMode, "free");
  assert.equal(validatePrefs({ highlightStraight: true }).highlightMode, "auto");
  assert.equal(validatePrefs({ highlightMode: "straight" }).highlightMode, "straight");
  assert.equal(validatePrefs({ highlightMode: "nonsense" }).highlightMode, "auto");
});
