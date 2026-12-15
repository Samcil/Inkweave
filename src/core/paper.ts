// Paper patterns as plain geometry. The renderer, the agent server's
// rasteriser and the template gallery all draw from this one description, so
// a page looks the same on screen, in a thumbnail and to an agent.
import type { Paper } from "./types";

/** A straight line from (x0, y0) to (x1, y1), in page units. */
export type Seg = readonly [number, number, number, number];
export type Label = { readonly x: number; readonly y: number; readonly text: string };

export type PaperArt = {
  /** Pattern dots (centres). */
  readonly dots: readonly (readonly [number, number])[];
  /** Fine pattern lines. */
  readonly lines: readonly Seg[];
  /** Heavier lines: section borders, major grid lines, axes, staves' frames. */
  readonly strong: readonly Seg[];
  /** The ruled margin, drawn in a soft red. */
  readonly margin: readonly Seg[];
  /** Small headings printed on the paper (planner days). */
  readonly labels: readonly Label[];
};

/** Pattern spacing in page units (a 1000-unit-wide page: 40 ≈ 8.4 mm on A4). */
export const STEP = 40;

/** How the gallery groups papers, in the order it shows them. */
export const PAPER_GROUPS: readonly { readonly name: string; readonly papers: readonly Paper[] }[] = [
  { name: "Basic", papers: ["plain", "dots", "ruled", "narrow", "grid"] },
  { name: "Study", papers: ["cornell", "graph", "axes", "isometric", "todo"] },
  { name: "Planning", papers: ["planner", "storyboard"] },
  { name: "Music", papers: ["music"] },
];

export const PAPER_NAMES: Readonly<Record<Paper, string>> = {
  plain: "Plain",
  dots: "Dotted",
  ruled: "Lined",
  narrow: "Narrow lined",
  grid: "Squared",
  cornell: "Cornell notes",
  graph: "Graph paper",
  axes: "Graph with axes",
  isometric: "Isometric",
  todo: "Checklist",
  planner: "Weekly planner",
  storyboard: "Storyboard",
  music: "Music staves",
};

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Notes"];

const cache = new Map<string, PaperArt>();

/** The pattern of `paper` on a page `w` by `h` page units. Results are shared: do not modify them. */
export function paperArt(paper: Paper, w: number, h: number): PaperArt {
  const key = `${paper} ${w} ${h}`;
  let art = cache.get(key);
  if (!art) {
    art = build(paper, w, h);
    if (cache.size > 64) cache.clear();
    cache.set(key, art);
  }
  return art;
}

function build(paper: Paper, w: number, h: number): PaperArt {
  const dots: [number, number][] = [];
  const lines: Seg[] = [];
  const strong: Seg[] = [];
  const margin: Seg[] = [];
  const labels: Label[] = [];
  const rows = (from: number, to: number, step: number, x0 = 0, x1 = w, into = lines) => {
    for (let y = from; y < to; y += step) into.push([x0, y, x1, y]);
  };
  const cols = (from: number, to: number, step: number, y0 = 0, y1 = h, into = lines) => {
    for (let x = from; x < to; x += step) into.push([x, y0, x, y1]);
  };
  const box = (x: number, y: number, bw: number, bh: number, into = strong) =>
    into.push([x, y, x + bw, y], [x + bw, y, x + bw, y + bh], [x + bw, y + bh, x, y + bh], [x, y + bh, x, y]);
  switch (paper) {
    case "plain":
      break;
    case "dots":
      for (let y = STEP; y < h; y += STEP) for (let x = STEP; x < w; x += STEP) dots.push([x, y]);
      break;
    case "ruled":
    case "narrow": {
      const step = paper === "narrow" ? 30 : STEP;
      rows(3 * STEP, h, step);
      margin.push([2 * STEP, 0, 2 * STEP, h]);
      break;
    }
    case "grid":
      rows(STEP, h, STEP);
      cols(STEP, w, STEP);
      break;
    case "graph":
    case "axes": {
      // Fine squares every 20 units, a heavier line every fifth.
      for (let y = 20, i = 1; y < h; y += 20, i++) (i % 5 ? lines : strong).push([0, y, w, y]);
      for (let x = 20, i = 1; x < w; x += 20, i++) (i % 5 ? lines : strong).push([x, 0, x, h]);
      if (paper === "axes") {
        // Axes through the middle, on the nearest major line.
        const cx = Math.round(w / 2 / 100) * 100,
          cy = Math.round(h / 2 / 100) * 100;
        margin.push([0, cy, w, cy], [cx, 0, cx, h]);
      }
      break;
    }
    case "cornell": {
      // Title band, cue column on the left, summary box at the foot.
      const title = 3 * STEP,
        foot = h - Math.round(h * 0.2),
        cue = Math.round(w * 0.3);
      strong.push([0, title, w, title], [cue, title, cue, foot], [0, foot, w, foot]);
      rows(title + STEP, foot, STEP, cue, w);
      rows(foot + STEP, h - STEP / 2, STEP);
      break;
    }
    case "isometric": {
      // Triangle grid: verticals, and lines at 30° either side of level.
      const d = STEP * Math.cos(Math.PI / 6); // gap between verticals
      cols(d, w, d);
      const slope = Math.tan(Math.PI / 6);
      const gap = 2 * d * slope; // vertical gap between slanted lines
      for (const s of [slope, -slope]) {
        // y = s x + c, for every c that crosses the page.
        const lo = Math.min(0, -s * w),
          hi = Math.max(h, h - s * w);
        for (let c = Math.ceil(lo / gap) * gap; c <= hi; c += gap) {
          const seg = clip(0, c, w, s * w + c, w, h);
          if (seg) lines.push(seg);
        }
      }
      break;
    }
    case "todo": {
      // A box to tick, then a line to write on.
      const step = 60;
      for (let y = 3 * STEP + step; y < h - STEP; y += step) {
        box(STEP * 1.5, y - 30, 24, 24, lines);
        lines.push([STEP * 1.5 + 44, y, w - STEP * 1.5, y]);
      }
      break;
    }
    case "planner": {
      // Two columns of four boxes: the seven days and a notes box.
      const top = 3 * STEP,
        pad = STEP,
        gap = 20;
      const bw = (w - 2 * pad - gap) / 2,
        bh = (h - top - pad - 3 * gap) / 4;
      strong.push([pad, top - 20, w - pad, top - 20]);
      DAYS.forEach((day, i) => {
        const x = pad + (i % 2) * (bw + gap),
          y = top + Math.floor(i / 2) * (bh + gap);
        box(x, y, bw, bh);
        labels.push({ x: x + 14, y: y + 30, text: day });
        rows(y + 50 + STEP, y + bh - 10, STEP, x + 14, x + bw - 14);
      });
      break;
    }
    case "storyboard": {
      // Six 16:9 frames in two columns, each with two caption lines beneath.
      const pad = STEP * 1.5,
        gap = STEP;
      const bw = (w - 2 * pad - gap) / 2,
        bh = (bw * 9) / 16;
      const cell = bh + 2 * STEP + gap;
      const rowsOf = Math.max(1, Math.floor((h - 2 * pad) / cell));
      for (let r = 0; r < rowsOf; r++)
        for (let c = 0; c < 2; c++) {
          const x = pad + c * (bw + gap),
            y = pad + r * cell;
          box(x, y, bw, bh);
          lines.push([x, y + bh + STEP * 0.9, x + bw, y + bh + STEP * 0.9], [x, y + bh + STEP * 1.8, x + bw, y + bh + STEP * 1.8]);
        }
      break;
    }
    case "music": {
      // Staves of five lines, 16 apart, with room between them for words.
      const line = 16,
        stave = 4 * line,
        gap = 80,
        x0 = STEP * 1.5,
        x1 = w - STEP * 1.5;
      for (let y = 3 * STEP; y + stave < h - STEP; y += stave + gap) {
        for (let k = 0; k < 5; k++) lines.push([x0, y + k * line, x1, y + k * line]);
        strong.push([x0, y, x0, y + stave], [x1, y, x1, y + stave]);
      }
      break;
    }
  }
  return { dots, lines, strong, margin, labels };
}

/** The part of the line from (x0,y0) to (x1,y1) (x0 = 0, x1 = w) that lies on the page. */
function clip(x0: number, y0: number, x1: number, y1: number, w: number, h: number): Seg | undefined {
  // Liang–Barsky against 0 ≤ x ≤ w, 0 ≤ y ≤ h.
  const dx = x1 - x0,
    dy = y1 - y0;
  let t0 = 0,
    t1 = 1;
  for (const [p, q] of [[-dx, x0], [dx, w - x0], [-dy, y0], [dy, h - y0]] as const) {
    if (p === 0) {
      if (q < 0) return undefined;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return undefined;
  }
  if (t1 - t0 < 1e-6) return undefined;
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}
