// Textbooks: the printed text and links of a PDF page, so a highlighter can
// snap to words like a text selection and a tap can follow a link. Pure: the
// host extracts the layer with pdf.js and hands it over in page fractions.
import type { Doc, Item } from "./types";

type XY = { x: number; y: number };

/** One run of printed text (often a whole line), as pdf.js reports it. */
export type TextRun = { text: string; x: number; y: number; w: number; h: number };
/** A link on the page: to another page of the same PDF, or to a URL. */
export type PageLink = { x: number; y: number; w: number; h: number; page?: number; url?: string };
/** Runs and links in fractions of the PDF page (0..1), or in notebook units once placed. */
export type TextLayer = { runs: TextRun[]; links: PageLink[] };
/** One highlighted line: from x0 to x1, centred on y, h tall. */
export type HighlightLine = { x0: number; x1: number; y: number; h: number };

const PDF_SRC = /^(.+\.pdf)#page=(\d{1,5})$/i;

/** `Books/a.pdf#page=3` -> file and page; undefined for anything else. */
export function pdfSource(src: string): { file: string; page: number } | undefined {
  const m = PDF_SRC.exec(src);
  return m ? { file: m[1], page: Number(m[2]) } : undefined;
}

/** Map a layer in page fractions onto the rectangle its PDF page fills. */
export function placeLayer(layer: TextLayer, at: Pick<Item, "x" | "y" | "w" | "h">): TextLayer {
  const box = <T extends { x: number; y: number; w: number; h: number }>(b: T): T => ({
    ...b,
    x: at.x + b.x * at.w,
    y: at.y + b.y * at.h,
    w: b.w * at.w,
    h: b.h * at.h,
  });
  return { runs: layer.runs.map(box), links: layer.links.map(box) };
}

// Advance widths of printable ASCII in Helvetica (Arial shares them), per
// 1000 em, from the standard font metrics. Other characters count as 556.
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 222, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 222, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
function advance(ch: string): number {
  const c = ch.charCodeAt(0);
  return c >= 32 && c <= 126 ? WIDTHS[c - 32] : 556;
}

type Word = { text: string; x0: number; x1: number };
type Line = { y: number; h: number; top: number; bottom: number; words: Word[] };

/**
 * Split runs into words (sharing a run's width by character count, which is
 * close enough for body text) and group them into printed lines.
 */
function lines(runs: readonly TextRun[]): Line[] {
  const sorted = runs.filter((r) => r.text.trim() && r.w > 0 && r.h > 0).sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const out: Line[] = [];
  for (const r of sorted) {
    const cy = r.y + r.h / 2;
    let line = out[out.length - 1];
    if (!line || Math.abs(cy - line.y) > Math.min(r.h, line.h) / 2) {
      line = { y: cy, h: r.h, top: r.y, bottom: r.y + r.h, words: [] };
      out.push(line);
    }
    line.top = Math.min(line.top, r.y);
    line.bottom = Math.max(line.bottom, r.y + r.h);
    line.h = line.bottom - line.top;
    line.y = (line.top + line.bottom) / 2;
    // Share the run's width by glyph width, not character count: "The" is
    // wider than "fil", and a highlight should land on the words it names.
    const edges = [0];
    for (const ch of r.text) edges.push(edges[edges.length - 1] + advance(ch));
    const per = r.w / edges[edges.length - 1];
    for (const m of r.text.matchAll(/\S+/g)) {
      const i = m.index ?? 0;
      line.words.push({ text: m[0], x0: r.x + edges[i] * per, x1: r.x + edges[i + m[0].length] * per });
    }
  }
  for (const l of out) l.words.sort((a, b) => a.x0 - b.x0);
  return out;
}

/** The line a point is on: the nearest whose band (with some slack) holds it. */
function lineAt(ls: Line[], p: XY): number {
  let best = -1,
    bestD = Infinity;
  ls.forEach((l, i) => {
    const left = l.words[0].x0,
      right = l.words[l.words.length - 1].x1;
    if (p.x < left - l.h * 2 || p.x > right + l.h * 2) return;
    const d = Math.abs(p.y - l.y);
    if (d <= l.h * 0.9 && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/**
 * Snap a highlighter stroke to printed text, as a text selection would: on
 * one line, the words it crosses; down several lines, from the first word to
 * the last in reading order. Undefined when the stroke is not over text.
 */
export function snapToText(runs: readonly TextRun[], points: readonly XY[]): { lines: HighlightLine[]; text: string } | undefined {
  if (points.length < 2 || !runs.length) return undefined;
  const ls = lines(runs);
  let a = points[0],
    b = points[points.length - 1];
  let ia = lineAt(ls, a),
    ib = lineAt(ls, b);
  if (ia < 0 || ib < 0) return undefined;
  if (ia > ib) [a, b, ia, ib] = [b, a, ib, ia];
  const picked: { line: Line; words: Word[] }[] = [];
  if (ia === ib) {
    let left = Infinity,
      right = -Infinity;
    for (const q of points) {
      left = Math.min(left, q.x);
      right = Math.max(right, q.x);
    }
    // A word counts when the stroke covers its middle or most of it.
    const words = ls[ia].words.filter((w) => {
      const mid = (w.x0 + w.x1) / 2;
      const cover = Math.min(right, w.x1) - Math.max(left, w.x0);
      return (mid >= left && mid <= right) || cover >= (w.x1 - w.x0) / 2;
    });
    if (words.length) picked.push({ line: ls[ia], words });
  } else {
    for (let i = ia; i <= ib; i++) {
      const l = ls[i];
      const words = l.words.filter((w) => (i > ia || w.x1 > a.x) && (i < ib || w.x0 < b.x));
      if (words.length) picked.push({ line: l, words });
    }
  }
  if (!picked.length) return undefined;
  const text = picked
    .map((p) => p.words.map((w) => w.text).join(" "))
    .join("\n")
    .replace(/(\w)-\n(\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
  return {
    lines: picked.map(({ line, words }) => ({ x0: words[0].x0, x1: words[words.length - 1].x1, y: line.y, h: line.h * 1.1 })),
    text,
  };
}

/** The link under a tap, with a little slack for fingers and pens. */
export function linkAt(links: readonly PageLink[], p: XY, slack = 4): PageLink | undefined {
  return links.find((l) => p.x >= l.x - slack && p.x <= l.x + l.w + slack && p.y >= l.y - slack && p.y <= l.y + l.h + slack);
}

/** A highlight as a Markdown quote that links back to its page of the PDF. */
export function quoteMarkdown(text: string, file: string, page: number): string {
  const name = (file.split("/").pop() ?? file).replace(/\.pdf$/i, "");
  return `> ${text.replace(/\s+/g, " ").trim()}\n> — [[${file}#page=${page}|${name}, p. ${page}]]`;
}

/** The PDFs whose pages this notebook shows, in order of first appearance. */
export function pdfFiles(doc: Doc): string[] {
  const out = new Set<string>();
  for (const p of doc.pages) for (const i of p.items ?? []) if (i.locked) {
    const src = pdfSource(i.src);
    if (src) out.add(src.file);
  }
  return [...out];
}

/** A PDF's table of contents, pointed at the notebook pages showing those PDF pages. */
export function contents(
  doc: Doc,
  file: string,
  outline: readonly { title: string; page: number; depth: number }[],
): { title: string; index: number; depth: number }[] {
  const at = new Map<number, number>();
  doc.pages.forEach((p, index) => {
    for (const i of p.items ?? []) {
      const src = i.locked ? pdfSource(i.src) : undefined;
      if (src?.file === file && !at.has(src.page)) at.set(src.page, index);
    }
  });
  return outline.flatMap((e) => {
    const index = at.get(e.page);
    return index === undefined ? [] : [{ title: e.title, index, depth: e.depth }];
  });
}
