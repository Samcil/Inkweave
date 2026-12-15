// pdf.js helpers shared by the hosts: render a page, read its words and
// links, its table of contents and its page sizes. The host supplies the
// pdf.js document (Obsidian's own pdf.js in the plugin, a pinned copy in the
// demo), so this module needs no library and no host API.
import type { TextLayer } from "../core/textbook";

/** PDF pages render this many pixels wide: sharp at about 1.5x zoom on a tablet. */
export const PDF_RENDER_WIDTH = 1800;

// Minimal shapes of the pdf.js objects used here (both hosts get pdf.js untyped).
type PdfViewport = {
  width: number;
  height: number;
  transform: number[];
  convertToViewportRectangle(r: number[]): number[];
};
type PdfTextItem = { str?: string; transform?: number[]; width?: number };
type PdfAnnotation = { subtype?: string; rect?: number[]; url?: string; unsafeUrl?: string; dest?: unknown };
type PdfPage = {
  getViewport(o: { scale: number }): PdfViewport;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  getAnnotations(): Promise<PdfAnnotation[]>;
};
export type PdfOutline = { title: string; dest?: unknown; items?: PdfOutline[] };
export type PdfDoc = {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  getDestination(name: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
  getOutline(): Promise<PdfOutline[] | null>;
  destroy(): Promise<void>;
};
export type ContentsEntry = { title: string; page: number; depth: number };

const clampPage = (doc: PdfDoc, page: number) => Math.min(Math.max(1, page), doc.numPages);

/** Multiply two affine transforms [a b c d e f], as pdf.js's Util.transform does. */
function times(m: number[], n: number[]): number[] {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** A page as a white canvas PDF_RENDER_WIDTH pixels wide. */
export async function renderPdfPage(doc: PdfDoc, page: number): Promise<HTMLCanvasElement> {
  const p = await doc.getPage(clampPage(doc, page));
  const base = p.getViewport({ scale: 1 });
  const viewport = p.getViewport({ scale: PDF_RENDER_WIDTH / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#ffffff"; // PDF pages are paper: transparent ones read badly on dark themes
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await p.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

/** Every page's size in PDF points (only the shape matters). */
export async function pdfSizes(doc: PdfDoc): Promise<{ w: number; h: number }[]> {
  const sizes: { w: number; h: number }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const v = (await doc.getPage(n)).getViewport({ scale: 1 });
    sizes.push({ w: v.width, h: v.height });
  }
  return sizes;
}

/** A destination (named or explicit) as a 1-based page number. */
async function destPage(doc: PdfDoc, dest: unknown): Promise<number | undefined> {
  try {
    const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(explicit) || !explicit.length) return undefined;
    const ref = explicit[0];
    const index = typeof ref === "number" ? ref : await doc.getPageIndex(ref);
    return index + 1;
  } catch {
    return undefined;
  }
}

/** Printed words and links of one page, in page fractions. */
export async function pdfText(doc: PdfDoc, page: number): Promise<TextLayer> {
  const p = await doc.getPage(clampPage(doc, page));
  const vp = p.getViewport({ scale: 1 });
  const runs: TextLayer["runs"] = [];
  for (const item of (await p.getTextContent()).items) {
    if (!item.str?.trim() || !item.transform || !item.width) continue;
    // Into viewport space (y down, page rotation applied); the font size is the
    // length of the transformed vertical axis, the baseline sits at its foot.
    const t = times(vp.transform, item.transform);
    const size = Math.hypot(t[2], t[3]);
    const w = item.width * Math.hypot(vp.transform[0], vp.transform[1]);
    if (!(size > 0) || !(w > 0)) continue;
    runs.push({ text: item.str, x: t[4] / vp.width, y: (t[5] - size * 0.85) / vp.height, w: w / vp.width, h: (size * 1.1) / vp.height });
  }
  const links: TextLayer["links"] = [];
  for (const a of await p.getAnnotations()) {
    if (a.subtype !== "Link" || !a.rect) continue;
    const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
    const box = { x: Math.min(x1, x2) / vp.width, y: Math.min(y1, y2) / vp.height, w: Math.abs(x2 - x1) / vp.width, h: Math.abs(y2 - y1) / vp.height };
    const url = a.url ?? a.unsafeUrl;
    if (url && /^https?:\/\//i.test(url)) links.push({ ...box, url });
    else if (a.dest !== undefined) {
      const target = await destPage(doc, a.dest);
      if (target) links.push({ ...box, page: target });
    }
  }
  return { runs, links };
}

/** The table of contents, flattened with depth, at most 500 entries. */
export async function pdfOutline(doc: PdfDoc): Promise<ContentsEntry[]> {
  const out: ContentsEntry[] = [];
  const walk = async (items: PdfOutline[] | null | undefined, depth: number) => {
    for (const it of items ?? []) {
      if (out.length >= 500) return;
      const page = await destPage(doc, it.dest);
      if (page) out.push({ title: it.title.trim() || `Page ${page}`, page, depth });
      await walk(it.items, depth + 1);
    }
  };
  await walk(await doc.getOutline(), 0);
  return out;
}
