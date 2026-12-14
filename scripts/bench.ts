// Run with npx tsx scripts/bench.ts. Measures individual model operations,
// not browser drawing, vault I/O or end-to-end device latency.
import { performance } from "node:perf_hooks";
import {
  Notebook,
  Page,
  Point,
  Stroke,
  decode,
  eraser,
  tools,
} from "../src/model";
import { svg } from "../src/render";

const samples = 50;
const warmup = 8;

// Simulate joined letters with a pair of loops and varying pressure. Match
// the coordinate and pressure quantisation of the pointer adapter.
function point(x: number, y: number, p = 0.5): Point {
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    p: Math.round(p * 100) / 100,
  };
}
const fixtureId = (n: number) =>
  "00000000-0000-4000-8000-" + n.toString().padStart(12, "0");

function handwriting(n: number): Stroke {
  const left = 6 + 47 * (n % 25);
  const baseline = 23 + 40 * Math.floor(n / 25);
  return {
    id: fixtureId(n + 1),
    style: { kind: "pen", size: 3.5, color: "#162944" },
    points: Array.from({ length: 50 }, (_, i) => {
      const t = i / 49;
      const angle = t * 4 * Math.PI;
      return point(
        left + 40 * t + 6 * Math.sin(angle),
        baseline - (10 + (n % 5)) * Math.cos(angle) - 3 * t,
        0.5 + 0.3 * Math.sin(angle / 2 + n),
      );
    }),
  };
}

const page: Page = {
  id: fixtureId(0),
  version: 1,
  regions: [],
  strokes: Array.from({ length: 500 }, (_, i) => handwriting(i)),
};
const json = JSON.stringify(page);
const loop = Array.from({ length: 100 }, (_, i) => {
  const angle = (2 * Math.PI * i) / 100;
  return point(600 + 200 * Math.cos(angle), 400 + 70 * Math.sin(angle));
});
const drag = Array.from({ length: 100 }, (_, i) =>
  point(350 + 5 * i, 405 + 17 * Math.sin(i / 10)),
);

function gesture(tool: (typeof tools)[number], path: Point[]) {
  return () => {
    // A fresh session shares the immutable fixture. Every run starts with
    // exactly the same geometry, including after destructive operations.
    const book = new Notebook(page);
    book.apply(tool, path);
    return book.selection.length || book.page.strokes.length;
  };
}

function measure(operation: string, run: () => number) {
  const durations: number[] = [];
  const expected = run();
  for (let i = -warmup; i < samples; i++) {
    const start = performance.now();
    const count = run();
    const elapsed = performance.now() - start;
    if (count !== expected) throw Error("Unstable result for " + operation);
    if (i >= 0) durations.push(elapsed);
  }
  durations.sort((a, b) => a - b);
  const percentile = (p: number) =>
    durations[Math.ceil(p * samples) - 1].toFixed(3);
  return {
    operation,
    "p50 ms": percentile(0.5),
    "p95 ms": percentile(0.95),
    result: expected,
  };
}

console.log(
  `Node ${process.version}, ${process.platform}/${process.arch}. 500 strokes × 50 points. ${samples} samples per operation after warmup.`,
);
console.log(
  "Result counts are strokes (selected for lasso), or characters for serialisation.",
);
const area = eraser(10, false, false);
console.table([
  measure("Pen append", gesture(tools[0], page.strokes[0].points)),
  measure("Lasso (100)", gesture(tools[1], loop)),
  measure("Area erase (10)", gesture(area, drag.slice(0, 10))),
  measure("Area erase (100)", gesture(area, drag)),
  measure("Whole erase (100)", gesture(eraser(10, true, false), drag)),
  measure("SVG preview", () => svg(page.strokes).length),
  measure("JSON encode", () => JSON.stringify(page).length),
  measure("JSON decode + validate", () => decode(json, page.id).strokes.length),
]);
