// Editing operations added for Samsung Notes parity: erase all, rotate,
// restyle, clipboard, page duplicate/move, straighten, highlighter fit and
// pictures (images and PDF pages).
// Pure like notebook.ts: same object back on a no-op.
import { decodeStroke, encodeStroke, quantize } from "./codec";
import { erase } from "./eraser";
import { bounds, extent } from "./geometry";
import { validTarget } from "./format";
import { clampTransform, removeStrokes, selectionBox, transformStrokes, withItems, withStrokes } from "./notebook";
import { beneath, strokeOpacity } from "./outline";
import { shapePoints } from "./shapes";
import { MATH_PREFIX, PAGE_HEIGHT, PAGE_WIDTH, blankPage, fitItem, isHighlighter, isMath, newId, validStyle, validTex, type Doc, type Item, type Page, type Point, type Sample, type Stroke, type Style } from "./types";

/** Remove every stroke and link on the page (Samsung's "Erase all"). */
export function eraseAll(page: Page): Page {
  if (!page.strokes.length && !page.regions.length) return page;
  return { ...page, strokes: [], regions: [] };
}

/** Push a box back inside the page, or pin it to the top left if it is larger. */
function fitInside(page: Page, box: { x: number; y: number; w: number; h: number }) {
  const t = clampTransform(page, box, { scale: 1, ox: 0, oy: 0, dx: 0, dy: 0 });
  return { dx: t.dx, dy: t.dy };
}

function mapStrokes(page: Page, ids: readonly string[], fn: (q: Sample) => Sample): Stroke[] {
  const chosen = new Set(ids);
  return page.strokes.map((s) => (chosen.has(s.id) ? { ...s, points: s.points.map((q) => quantize(fn(q))) } : s));
}

/** Rotate about the selection's centre (radians, clockwise on screen), kept on the page. */
export function rotateStrokes(page: Page, ids: readonly string[], angle: number): Page {
  const box = bounds(page.strokes, ids);
  const turn = angle % (2 * Math.PI);
  if (!box || Math.abs(turn) < 1e-6) return page;
  const cx = box.x + box.w / 2,
    cy = box.y + box.h / 2;
  const cos = Math.cos(turn),
    sin = Math.sin(turn);
  const turned = mapStrokes(page, ids, (q) => ({
    ...q,
    x: cx + (q.x - cx) * cos - (q.y - cy) * sin,
    y: cy + (q.x - cx) * sin + (q.y - cy) * cos,
  }));
  const after = bounds(turned, ids)!;
  const { dx, dy } = fitInside(page, after);
  const chosen = new Set(ids);
  const placed =
    dx || dy
      ? turned.map((s) => (chosen.has(s.id) ? { ...s, points: s.points.map((q) => quantize({ ...q, x: q.x + dx, y: q.y + dy })) } : s))
      : turned;
  return withStrokes(page, placed);
}

export type StylePatch = Partial<Pick<Style, "pen" | "color" | "width" | "dash" | "opacity">>;

/**
 * Change the look of chosen strokes. Defaults are dropped (solid lines, the
 * pen's own opacity) so restyled strokes keep the short line format.
 */
export function restyle(page: Page, ids: readonly string[], patch: StylePatch): Page {
  const chosen = new Set(ids);
  let changed = false;
  const strokes = page.strokes.map((s) => {
    if (!chosen.has(s.id)) return s;
    // A fill keeps its shape and pen: only its colour (and translucency) change.
    const next: Style = s.style.pen === "fill" ? { ...s.style, ...(patch.color ? { color: patch.color } : {}) } : { ...s.style, ...patch };
    if (next.dash === "solid") delete next.dash;
    if (next.opacity !== undefined && Math.abs(next.opacity - strokeOpacity({ pen: next.pen })) < 1e-9) delete next.opacity;
    if (!validStyle(next) || sameStyle(next, s.style)) return s;
    changed = true;
    return { ...s, style: next };
  });
  return changed ? { ...page, strokes } : page;
}

function sameStyle(a: Style, b: Style) {
  return a.pen === b.pen && a.color === b.color && a.width === b.width && a.dash === b.dash && a.opacity === b.opacity;
}

// --- clipboard ---------------------------------------------------------------

/**
 * Clipboard text: a header line, then stroke lines in the file format. Plain
 * text, so copies survive between notebooks, windows and Obsidian restarts.
 */
export const CLIP_HEADER = "inkweave-clip 1";

/** What a copy carries: strokes, and pictures without ids (a paste makes fresh ones). */
export type Clip = { strokes: Stroke[]; pictures: Omit<Item, "id">[] };

// A picture line is `! <x> <y> <w> <h> <src>`; src runs to the end of the line.
const CLIP_PICTURE = /^! (-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+) (\S.*)$/;

export function clipText(page: Page, ids: readonly string[]): string {
  const chosen = new Set(ids);
  const lines = page.strokes.filter((s) => chosen.has(s.id) && s.points.length).map(encodeStroke);
  for (const i of page.items ?? []) if (chosen.has(i.id)) lines.push(`! ${i.x} ${i.y} ${i.w} ${i.h} ${i.src}`);
  return lines.length ? [CLIP_HEADER, ...lines].join("\n") : "";
}

export function parseClip(text: string): Clip | undefined {
  const lines = text.trim().split(/\r?\n/);
  if (lines[0] !== CLIP_HEADER || lines.length < 2) return undefined;
  const clip: Clip = { strokes: [], pictures: [] };
  try {
    for (const line of lines.slice(1)) {
      const m = CLIP_PICTURE.exec(line);
      if (!m) {
        clip.strokes.push(decodeStroke(line));
        continue;
      }
      const [x, y, w, h] = m.slice(1, 5).map(Number);
      if (![x, y, w, h].every(Number.isFinite) || !(w > 0) || !(h > 0) || !validTarget(m[5])) return undefined;
      clip.pictures.push(fitItem({ src: m[5], x, y, w, h }));
    }
  } catch {
    return undefined;
  }
  return clip;
}

/** Add copies with fresh ids, centred on `at` (or offset from the originals), inside the page. */
export function pasteStrokes(page: Page, clip: Clip, at?: { x: number; y: number }): { page: Page; ids: string[] } {
  if (!clip.strokes.length && !clip.pictures.length) return { page, ids: [] };
  const fresh = clip.strokes.map((s) => ({ ...s, id: newId() }));
  const pics: Item[] = clip.pictures.map((p) => ({ ...p, id: newId() }));
  const ids = [...fresh.map((s) => s.id), ...pics.map((p) => p.id)];
  const added = withItems({ ...page, strokes: [...page.strokes, ...fresh] }, [...(page.items ?? []), ...pics]);
  const box = selectionBox(added, ids)!;
  const want = at ? { dx: at.x - (box.x + box.w / 2), dy: at.y - (box.y + box.h / 2) } : { dx: 24, dy: 24 };
  return { page: transformStrokes(added, ids, { scale: 1, ox: 0, oy: 0, ...want }), ids };
}

// --- pages ---------------------------------------------------------------------

/** Copy a page after itself. Links stay with the original: one block id, one place. */
export function duplicatePage(doc: Doc, index: number): Doc {
  const src = doc.pages[index];
  if (!src) return doc;
  // Picture ids are block ids in the visible link lines, so the copy needs its own.
  const copy: Page = withItems(
    { ...src, id: newId(), strokes: src.strokes.map((s) => ({ ...s, id: newId() })), regions: [] },
    (src.items ?? []).map((i) => ({ ...i, id: newId() })),
  );
  const pages = doc.pages.slice();
  pages.splice(index + 1, 0, copy);
  return { ...doc, pages };
}

export function movePage(doc: Doc, from: number, to: number): Doc {
  const n = doc.pages.length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return doc;
  const pages = doc.pages.slice();
  const [p] = pages.splice(from, 1);
  pages.splice(to, 0, p);
  return { ...doc, pages };
}

// --- pictures -------------------------------------------------------------------

/** Largest share of the page width a newly placed picture takes. */
const PICTURE_SHARE = 0.6;

/**
 * Add a picture of natural size `size`, scaled down to fit and centred on
 * `at`, kept inside the page. Returns its id so the caller can select it.
 */
export function placePicture(page: Page, src: string, size: { w: number; h: number }, at: { x: number; y: number }): { page: Page; id?: string } {
  // A src the link line cannot hold would vanish on save: refuse it now.
  if (!validTarget(src) || !(size.w > 0) || !(size.h > 0)) return { page };
  const fit = Math.min(1, (page.width * PICTURE_SHARE) / size.w, (page.height * PICTURE_SHARE) / size.h);
  const w = Math.max(1, Math.round(size.w * fit)),
    h = Math.max(1, Math.round(size.h * fit));
  const x = Math.max(0, Math.min(page.width - w, Math.round(at.x - w / 2))),
    y = Math.max(0, Math.min(page.height - h, Math.round(at.y - h / 2)));
  const item: Item = { id: newId(), src, x, y, w, h };
  return { page: withItems(page, [...(page.items ?? []), item]), id: item.id };
}

/**
 * Insert one plain page per PDF page after page `after`, each the PDF page's
 * shape at the standard width, with that PDF page locked as its background.
 */
export function importPdf(doc: Doc, after: number, file: string, sizes: readonly { w: number; h: number }[]): Doc {
  if (!sizes.length || !validTarget(file)) return doc;
  const added = sizes.map((size, n): Page => {
    const ratio = size.h / size.w;
    // A page with no usable size (a damaged PDF) gets the standard shape.
    const height = Number.isFinite(ratio) && ratio > 0 ? Math.max(10, Math.min(99999, Math.round(PAGE_WIDTH * ratio))) : PAGE_HEIGHT;
    const back: Item = { id: newId(), src: `${file}#page=${n + 1}`, x: 0, y: 0, w: PAGE_WIDTH, h: height, locked: true };
    return { ...blankPage("plain"), height, items: [back] };
  });
  const pages = doc.pages.slice();
  pages.splice(after + 1, 0, ...added);
  return { ...doc, pages };
}

// --- stroke shaping ------------------------------------------------------------

/** The two end points when a stroke is close enough to a straight line. */
/**
 * A highlighter swipe meant as a straight band: it runs one way along its
 * best-fit line and stays near it (4% of its length RMS, 10% at worst),
 * however much the hand jitters. Shading folds back and forth, so it is
 * never mistaken for a swipe. Returns the band's two ends on that line.
 */
export function swipeLine(points: readonly Point[]): Point[] | undefined {
  if (points.length < 2) return undefined;
  const n = points.length;
  const mx = points.reduce((t, q) => t + q.x, 0) / n,
    my = points.reduce((t, q) => t + q.y, 0) / n;
  let sxx = 0,
    sxy = 0,
    syy = 0;
  for (const q of points) {
    sxx += (q.x - mx) ** 2;
    sxy += (q.x - mx) * (q.y - my);
    syy += (q.y - my) ** 2;
  }
  // Principal axis, pointing from the first point towards the last.
  const angle = Math.atan2(2 * sxy, sxx - syy) / 2;
  let ux = Math.cos(angle),
    uy = Math.sin(angle);
  const a = points[0],
    b = points[n - 1];
  if ((b.x - a.x) * ux + (b.y - a.y) * uy < 0) (ux = -ux), (uy = -uy);
  const along = (q: Point) => (q.x - mx) * ux + (q.y - my) * uy;
  const from = along(a),
    to = along(b),
    length = to - from;
  if (length < 12) return undefined;
  let reach = from,
    sum = 0,
    worst = 0;
  for (const q of points) {
    const t = along(q),
      across = Math.abs((q.x - mx) * uy - (q.y - my) * ux);
    if (t < reach - length * 0.04) return undefined;
    reach = Math.max(reach, t);
    sum += across * across;
    worst = Math.max(worst, across);
  }
  if (Math.sqrt(sum / n) > length * 0.04 || worst > length * 0.1) return undefined;
  const at = (t: number): Point => ({ x: mx + ux * t, y: my + uy * t, p: 0.5 });
  return [at(from), at(to)];
}

export function straightLine(points: readonly Point[]): Point[] | undefined {
  if (points.length < 2) return undefined;
  const fitted = shapePoints("auto", points as Point[]);
  return fitted.length === 2 ? fitted : undefined;
}

/**
 * "Adjust thickness to text": size a highlighter to the handwriting under it
 * and centre it on that line. Uses the median top and bottom of nearby ink so
 * one tall letter or a stray mark does not blow the size up.
 */
export function fitHighlight(page: Page, points: readonly Sample[], width: number): { points: Sample[]; width: number } {
  const same = { points: points.slice(), width };
  if (!points.length) return same;
  let left = Infinity,
    right = -Infinity,
    sumY = 0;
  for (const q of points) {
    left = Math.min(left, q.x);
    right = Math.max(right, q.x);
    sumY += q.y;
  }
  const midY = sumY / points.length;
  const reach = Math.max(width, 40);
  const tops: number[] = [],
    bottoms: number[] = [];
  for (const s of page.strokes) {
    if (beneath(s.style)) continue;
    const e = extent(s);
    const h = e.bottom - e.top;
    if (e.right < left || e.left > right || h > 120) continue;
    if (Math.abs((e.top + e.bottom) / 2 - midY) > reach) continue;
    tops.push(e.top);
    bottoms.push(e.bottom);
  }
  if (!tops.length) return same;
  const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const top = median(tops),
    bottom = median(bottoms);
  const fitted = Math.round(Math.max(8, Math.min(80, (bottom - top) * 1.15)) * 10) / 10;
  const shift = (top + bottom) / 2 - midY;
  return { points: points.map((q) => ({ ...q, y: q.y + shift })), width: fitted };
}

/**
 * Samsung's "Change style" swipe: every stroke the path passes within
 * `radius` of takes on `chosen`. A stroke of the same family (pen for pen,
 * highlighter for highlighter) takes the whole look; the other family takes
 * only the colour, so a swipe with a pen never turns a highlight into ink.
 */
export function restyleOn(page: Page, path: readonly Point[], radius: number, chosen: Style): Page {
  if (!path.length || !page.strokes.length) return page;
  const left = new Set(erase(page.strokes, path, radius, true, false, () => "", new Map()));
  const touched = page.strokes.filter((s) => !left.has(s));
  if (!touched.length) return page;
  const marks = isHighlighter(chosen.pen);
  const whole: StylePatch = { pen: chosen.pen, color: chosen.color, width: chosen.width, dash: chosen.dash ?? "solid", opacity: chosen.opacity ?? strokeOpacity({ pen: chosen.pen }) };
  // Fills land in either group; restyle() gives them only the colour.
  const same = touched.filter((s) => isHighlighter(s.style.pen) === marks).map((s) => s.id);
  const other = touched.filter((s) => isHighlighter(s.style.pen) !== marks).map((s) => s.id);
  return restyle(restyle(page, same, whole), other, { color: chosen.color });
}

/**
 * Replace handwritten maths with the same maths typeset, in the box the ink
 * took. Recognised LaTeX may run over several lines (an aligned block): they
 * are joined, since a maths line holds one line. Returns the page unchanged
 * when the LaTeX cannot be stored.
 */
export function typesetMath(page: Page, ids: readonly string[], tex: string, box: { x: number; y: number; w: number; h: number }): { page: Page; id?: string } {
  const r = placeTex(page, tex, box);
  return r.id ? { page: removeStrokes(r.page, ids), id: r.id } : r;
}

/** LaTeX as a maths line holds it: one line, without its $ signs. */
export const oneLine = (tex: string) =>
  tex
    .replace(/^\s*\$\$?|\$\$?\s*$/g, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");

/** Put typeset maths on a page. No id, and the same page, when the LaTeX cannot be stored. */
export function placeTex(page: Page, tex: string, box: { x: number; y: number; w: number; h: number }): { page: Page; id?: string } {
  const one = oneLine(tex);
  if (!validTex(one)) return { page };
  const item: Item = { id: newId(), src: MATH_PREFIX + one, ...fitItem({ x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) }) };
  return { page: withItems(page, [...(page.items ?? []), item]), id: item.id };
}

/** Change the LaTeX of maths on a page, where it stands. The same page when nothing changes or it cannot be stored. */
export function retypeset(page: Page, id: string, tex: string): Page {
  const src = MATH_PREFIX + oneLine(tex);
  const old = page.items?.find((i) => i.id === id);
  if (!old || !isMath(old) || old.src === src || !validTex(src.slice(MATH_PREFIX.length))) return page;
  return withItems(page, page.items!.map((i) => (i === old ? { ...i, src } : i)));
}
