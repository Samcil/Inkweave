import { test } from "node:test";
import * as assert from "node:assert/strict";
import { blank, decode, Point, Style, uid } from "../src/model";
import { drawPage, drawStroke, svg, snippet, readSnippet } from "../src/render";

const points: Point[] = [
  { x: 1, y: 2, p: 0 },
  { x: 3, y: 10, p: 0.5 },
  { x: 10, y: 8, p: 1 },
];
const style: Style = {
  kind: "highlighter",
  color: "#f8a232",
  size: 15,
  opacity: 0.5,
};

test("one highlighter path blends evenly through corners and restores alpha", () => {
  const alpha: number[] = [];
  const ctx = {
    globalAlpha: 1,
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    stroke() {
      alpha.push(this.globalAlpha);
    },
  };
  drawStroke(ctx as unknown as CanvasRenderingContext2D, points, style);
  assert.deepEqual(alpha, [0.5]);
  assert.equal(ctx.globalAlpha, 1);
  const markup = svg([{ id: "a", points, style }]);
  assert.match(markup, /stroke="#f8a232" opacity="0.5"/);
  assert.equal(markup.match(/stroke-width="15"/g)?.length, 1);
  assert.match(markup, /Q3 10/);
});

test("pressure varies pen width but mono strokes keep a fixed width", () => {
  const pen = svg([
    { id: "a", points, style: { ...style, kind: "pen", size: 3.5 } },
  ]);
  for (const w of [1.5, 3.5, 5.5])
    assert.ok(pen.includes('stroke-width="' + w + '"'));
  const mono = svg([{ id: "a", points, style: { ...style, kind: "mono" } }]);
  assert.equal(mono.match(/stroke-width=/g)?.length, 1);
  assert.match(mono, /opacity="1"/);
});

test("paper patterns apply to the full page, never to linked excerpts", () => {
  assert.doesNotMatch(svg([], undefined, "plain"), /<pattern/);
  assert.match(svg([]), /<circle/);
  assert.match(svg([], undefined, "grid"), /V32/);
  assert.doesNotMatch(svg([], undefined, "ruled"), /V32/);
  const crop = svg(
    [{ id: "a", points: [points[0]], style: { ...style, size: 128 } }],
    ["a"],
    "grid",
  );
  assert.doesNotMatch(crop, /<pattern/);
  assert.match(crop, /fff1af/);
  assert.ok(Number(crop.match(/width="(\d+)"/)?.[1]) >= 128);
});

test("SVG contains no unchecked color strings", () => {
  const bad = { ...style, color: '"/><script>alert(1)</script>' };
  assert.doesNotMatch(svg([{ id: "a", points, style: bad }]), /script/);
});

test("default paper inherits the note background and exports like plain paper", () => {
  const page = { ...blank(), paper: "default" as const };
  assert.equal(decode(JSON.stringify(page), page.id).paper, "default");
  const calls: string[] = [];
  const ctx = {
    save() {},
    restore() {},
    clearRect() {
      calls.push("clear");
    },
    fillRect() {
      calls.push("fill");
    },
  } as unknown as CanvasRenderingContext2D;
  drawPage(ctx, page);
  assert.deepEqual(calls, ["clear"]);
  drawPage(ctx, { ...page, paper: "plain" });
  assert.deepEqual(calls, ["clear", "clear", "fill"]);
  assert.equal(svg([], undefined, "default"), svg([], undefined, "plain"));
});

test("inline snippets crop ink without a background and retain the editable model", () => {
  const page = blank();
  page.paper = "ruled";
  page.strokes.push(
    { id: uid(), style, points },
    { id: uid(), points: [{ x: 20, y: 20, p: 0.25 }] },
  );
  const result = snippet(page);
  assert.ok(result.width > 19 && result.width < 1200);
  assert.ok(result.svg.includes(`width="${result.width}"`));
  assert.doesNotMatch(result.svg, /<rect|<pattern|#fff1af/);
  assert.match(result.svg, /<path /);
  assert.deepEqual(readSnippet(result.svg, page.id), page);
});

test("snippet metadata cannot break out of XML text", () => {
  const page = { ...blank(), extra: "</metadata><script>1 && 2</script>😀" };
  page.strokes.push({ id: uid(), points });
  const result = snippet(page);
  assert.doesNotMatch(result.svg, /<script|&/);
  assert.deepEqual(readSnippet(result.svg, page.id), page);
  page.strokes[0].style = { ...style, color: '"><script>' };
  assert.throws(() => snippet(page));
});

test("snippets reject missing or corrupt metadata, wrong identities and linked regions", () => {
  const page = blank();
  assert.throws(() => snippet(page));
  page.strokes.push({ id: uid(), points });
  const { svg: source } = snippet(page);
  assert.throws(() => readSnippet(source, uid()));
  assert.throws(() => readSnippet(svg(page.strokes), page.id));
  assert.throws(() => readSnippet(source.slice(0, -1), page.id));
  assert.throws(() =>
    readSnippet(source.replace('"version":1', '"version":2'), page.id),
  );
  page.regions.push({ id: uid(), ids: [page.strokes[0].id] });
  assert.throws(() => snippet(page), /linked/);
  assert.throws(
    () =>
      readSnippet(
        source.replace(
          '"regions":[]',
          '"regions":' + JSON.stringify(page.regions),
        ),
        page.id,
      ),
    /linked/,
  );
});
