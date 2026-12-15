// What the tools share: finding a page, checking a style, staying on the page,
// and keeping the previews of linked ink in step with the ink.
import { resample, type Pt } from "../core/compose";
import { bounds } from "../core/geometry";
import { makeStroke, replacePage, selectIn, setPreview } from "../core/notebook";
import type { Parsed } from "../core/format";
import { regionSignature, regionSvg } from "../core/svg";
import { validColour, validStyle, type Colour, type Dash, type Doc, type Page, type Pen, type Region, type Stroke, type Style } from "../core/types";
import { VaultError, type SideFile, type Vault } from "./vault";

export type Rect = { x: number; y: number; w: number; h: number };
export const round = (n: number) => Math.round(n * 10) / 10;
export const box = (b: Rect): Rect => ({ x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h) });

export type InkOptions = { color?: string; pen?: Pen; width?: number; dash?: Dash };

export function pageAt(doc: { pages: readonly Page[] }, page: number): Page {
  if (!Number.isInteger(page) || page < 1 || page > doc.pages.length)
    throw new VaultError(`Page ${page} does not exist: the notebook has ${doc.pages.length} page(s), numbered from 1.`);
  return doc.pages[page - 1];
}

export function colourOf(color: string | undefined, fallback: Colour = "auto"): Colour {
  const c = (color ?? fallback).toLowerCase() as Colour;
  if (!validColour(c)) throw new VaultError(`Colour must be "auto" or #rrggbb, not ${color}.`);
  return c;
}

export function styleOf(o: InkOptions, size: number): Style {
  const color = colourOf(o.color);
  const width = o.width ?? Math.round(Math.min(8, Math.max(1.4, size / 9)) * 10) / 10;
  const style: Style = { pen: o.pen ?? "ballpoint", color, width, ...(o.dash && o.dash !== "solid" ? { dash: o.dash } : {}) };
  if (!validStyle(style)) throw new VaultError(`Width must be between 0 and 200 page units, not ${o.width}.`);
  return style;
}

export function checkFits(p: Page, b: Rect) {
  if (b.x < 0 || b.y < 0 || b.x + b.w > p.width || b.y + b.h > p.height)
    throw new VaultError(
      `That would run off the page (from ${round(b.x)},${round(b.y)} to ${round(b.x + b.w)},${round(b.y + b.h)}; ` +
        `the page is ${p.width} × ${p.height}). Choose another position or a smaller size, or add a page.`,
    );
}

/** One stroke along a path, with points as close together as the pen's own and at about writing speed. */
export function inkAlong(style: Style, path: readonly Pt[]): Stroke {
  let t = 0;
  const pts = resample(path);
  return makeStroke(
    style,
    pts.map((q, i) => {
      if (i) t += Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y) / 0.4;
      return { x: q.x, y: q.y, p: 0.5, t };
    }),
    Date.now(),
  );
}

/** The lowest ink, maths or picture on the page, for putting the next thing beneath. */
export function contentBottom(p: Page): number {
  const ink = bounds(p.strokes, p.strokes.map((s) => s.id));
  const pics = (p.items ?? []).filter((i) => !i.locked).map((i) => i.y + i.h);
  return Math.max(ink ? ink.y + ink.h : 0, ...pics);
}

// --- choosing ink -------------------------------------------------------------

/** What to act on: everything wholly inside an area, or things read_notebook gave ids for. */
export type Pick = { area?: Rect; ids?: string[] };

/** Ids of the strokes, pictures and maths chosen, as the lasso's rectangle would. Never empty. */
export function pick(p: Page, o: Pick): string[] {
  if (o.ids?.length) {
    return o.ids.flatMap((id) => {
      const region = p.regions.find((r) => r.id === id);
      if (region) return [...region.ids];
      const item = p.items?.find((i) => i.id === id);
      if (item?.locked) throw new VaultError(`${id} is the page's background (a PDF page or template) and stays put.`);
      if (!item) throw new VaultError(`No link, picture or maths with id ${id} on this page: read_notebook lists them.`);
      return [item.id];
    });
  }
  const a = o.area;
  if (!a) throw new VaultError("Say what to change: an area, or ids from read_notebook.");
  if (!(a.w > 0 && a.h > 0)) throw new VaultError("The area needs a positive width and height.");
  // Reported bounds are rounded to 0.1; a path under 6 units long would read as a tap.
  const grow = Math.max(0.1, 4 - Math.max(a.w, a.h) / 2);
  const corners = [
    { x: a.x - grow, y: a.y - grow, p: 0 },
    { x: a.x + a.w + grow, y: a.y + a.h + grow, p: 0 },
  ];
  const ids = selectIn(p, corners, { rectangle: true });
  if (ids.length) return ids;
  const crossing = selectIn(p, corners, { rectangle: true, partial: true }).length;
  throw new VaultError(
    `Nothing on the page is wholly inside that area${crossing ? `, though ${crossing} stroke(s) cross its edge: make it larger` : ""}. find_ink gives exact bounds.`,
  );
}

// --- writing a notebook ---------------------------------------------------------

/** A preview file the plugin or this server made for the region, never one of the person's own files. */
const ownPreview = (r: Region) => (r.preview?.endsWith(".svg") && r.preview.includes(`iw-${r.id}`) ? r.preview : undefined);

function regions(doc: Doc) {
  return new Map(doc.pages.flatMap((page) => page.regions.map((region) => [region.id, { page, region }] as const)));
}

/**
 * Change a notebook, keeping the picture of each linked piece of ink in step:
 * written when the link is new or its ink changed, put in the trash when the link is gone.
 */
export async function edit<T>(vault: Vault, path: string, change: (parsed: Parsed) => { head: string; doc: Doc; result: T }): Promise<T> {
  const folder = await vault.attachmentFolder(path);
  const base = path.replace(/^.*[\\/]/, "").replace(/\.md$/i, "");
  return vault.update(path, (parsed) => {
    const next = change(parsed);
    const was = regions(parsed.doc),
      now = regions(next.doc);
    const files: SideFile[] = [];
    let doc = next.doc;
    for (const [id, { page, region }] of now) {
      const old = was.get(id);
      if (old && regionSignature(old.page, old.region) === regionSignature(page, region)) continue;
      const svg = regionSvg(page, region);
      if (!svg) continue;
      const to = ownPreview(region) ?? `${folder}${base} iw-${id}.svg`;
      files.push({ path: to, text: svg });
      if (region.preview === to) continue;
      const at = doc.pages.findIndex((p) => p.id === page.id);
      doc = replacePage(doc, at, setPreview(doc.pages[at], id, to));
    }
    for (const [id, { region }] of was) {
      const preview = ownPreview(region);
      if (!now.has(id) && preview) files.push({ path: preview });
    }
    return { ...next, doc, files };
  });
}
