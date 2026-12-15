// Core workload timings on a dense page: 500 strokes x 50 samples.
// Excludes painting, device input and disk I/O. Run: npm run bench
import { performance } from "node:perf_hooks";
import { encodeStroke, decodeStroke } from "../src/core/codec";
import { parseNotebook, serializeNotebook } from "../src/core/format";
import { addStroke, eraseOn, link, makeStroke, selectIn, transformStrokes } from "../src/core/notebook";
import { strokeOutline } from "../src/core/outline";
import { SpatialIndex } from "../src/core/spatial";
import { regionSvg } from "../src/core/svg";
import { blankPage, type Page, type Sample } from "../src/core/types";

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function wiggle(x: number, y: number): Sample[] {
  return Array.from({ length: 50 }, (_, i) => ({
    x: x + i * 1.6 + Math.sin(i / 3) * 6,
    y: y + Math.cos(i / 4) * 8,
    p: 0.35 + 0.3 * Math.sin(i / 8),
    t: i * 4,
  }));
}
let page: Page = blankPage();
for (let i = 0; i < 500; i++) page = addStroke(page, makeStroke({ pen: "fountain", color: "auto", width: 2.6 }, wiggle(20 + rand() * 860, 20 + rand() * 1360), i));
const ids = page.strokes.slice(0, 40).map((s) => s.id);
const region = link(page, ids, "Target").region!;
const circle = (cx: number, cy: number, r: number, n = 100) =>
  Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos((i / n) * 2 * Math.PI), y: cy + r * Math.sin((i / n) * 2 * Math.PI), p: 0.5 }));
const sweep = Array.from({ length: 100 }, (_, i) => ({ x: 100 + i * 8, y: 700 + Math.sin(i / 5) * 40, p: 0.5 }));
const text = serializeNotebook("# Bench\n", { pages: [page] });

function time(name: string, fn: () => unknown, samples = 50) {
  for (let i = 0; i < 5; i++) fn();
  const t: number[] = [];
  for (let i = 0; i < samples; i++) {
    const a = performance.now();
    fn();
    t.push(performance.now() - a);
  }
  t.sort((a, b) => a - b);
  return { operation: name, "p50 ms": t[Math.floor(samples / 2)].toFixed(3), "p95 ms": t[Math.floor(samples * 0.95)].toFixed(3) };
}

const rows = [
  time("Append stroke (pen-up)", () => addStroke(page, makeStroke({ pen: "fountain", color: "auto", width: 2.6 }, wiggle(500, 500), 0))),
  time("Stroke outline, cold (50 pts)", () => strokeOutline({ ...page.strokes[0] })),
  time("Lasso select (100-pt loop)", () => selectIn(page, circle(500, 700, 250))),
  time("Erase sweep segment (live, per move)", () => eraseOn(page, sweep.slice(50, 52), 7, { whole: false, highlightsOnly: false })),
  time("Erase 100-pt gesture (area)", () => eraseOn(page, sweep, 7, { whole: false, highlightsOnly: false })),
  time("Move 40 selected strokes", () => transformStrokes(page, ids, { scale: 1, ox: 0, oy: 0, dx: 3, dy: 4 })),
  time("Spatial index rebuild", () => new SpatialIndex().sync(page.strokes)),
  time("Encode 500 strokes (uncached)", () => page.strokes.map((s) => encodeStroke({ ...s }))),
  time("Serialize notebook (cached lines)", () => serializeNotebook("# Bench\n", { pages: [page] })),
  time("Parse + validate notebook", () => parseNotebook(text)),
  time("Region SVG (40 strokes)", () => regionSvg(page, region)),
];
console.log(`Node ${process.version}, ${process.platform}/${process.arch}. 500 strokes x 50 samples; notebook text ${(text.length / 1024).toFixed(0)} KiB.`);
console.table(rows);
void decodeStroke;
