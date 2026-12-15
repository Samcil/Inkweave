// Pure page and document operations. Each returns a new object, or the same
// object when nothing changed, so callers can detect no-ops by identity.
import { quantize } from "./codec";
import { erase } from "./eraser";
import { bounds, inside, rectanglePath, select, type Box } from "./geometry";
import {
  blankPage,
  newId,
  type Colour,
  type Doc,
  fitItem,
  type Item,
  type Page,
  type Paper,
  type Point,
  type Region,
  type Sample,
  type Stroke,
  type Style,
  type Toc,
  type TocMark,
} from "./types";

export function makeStroke(
  style: Style,
  points: readonly Sample[],
  t0: number,
): Stroke {
  return { id: newId(), style, t0, points: points.map(quantize) };
}

export function addStroke(page: Page, stroke: Stroke): Page {
  return { ...page, strokes: [...page.strokes, stroke] };
}

/**
 * Swap the stroke list and keep regions consistent. `origins` maps new
 * fragment IDs to the stroke they were cut from; regions follow their fragments
 * and disappear once none of their strokes remain.
 */
export function withStrokes(
  page: Page,
  strokes: readonly Stroke[],
  origins?: ReadonlyMap<string, string>,
): Page {
  if (strokes === page.strokes) return page;
  const present = new Set(strokes.map((s) => s.id));
  // origins records each fragment's immediate parent. One erase gesture can
  // cut a fragment again, so follow parent -> children until we reach
  // strokes that are on the page.
  const children = new Map<string, string[]>();
  if (origins)
    for (const [fragment, from] of origins)
      children.set(from, [...(children.get(from) ?? []), fragment]);
  const resolve = (id: string, seen = new Set<string>()): string[] => {
    if (present.has(id)) return [id];
    if (seen.has(id)) return []; // ids are random, but never loop on bad input
    seen.add(id);
    return (children.get(id) ?? []).flatMap((c) => resolve(c, seen));
  };
  let changed = false;
  const regions: Region[] = [];
  for (const r of page.regions) {
    const ids = r.ids.flatMap((id) => resolve(id));
    if (ids.length === r.ids.length && ids.every((id, i) => id === r.ids[i])) {
      regions.push(r);
      continue;
    }
    changed = true;
    if (ids.length) regions.push({ ...r, ids });
  }
  return { ...page, strokes, regions: changed ? regions : page.regions };
}

export type EraseMode = { whole: boolean; highlightsOnly: boolean };

export function eraseOn(
  page: Page,
  path: readonly Point[],
  radius: number,
  mode: EraseMode,
  origins = new Map<string, string>(),
): Page {
  const next = erase(
    page.strokes,
    path,
    radius,
    mode.whole,
    mode.highlightsOnly,
    newId,
    origins,
  );
  if (next === page.strokes) return page;
  // Fragment end points are interpolated; snap them to stored precision.
  // Only this step's new fragments: earlier ones are already snapped and must
  // stay the same objects, or every cached outline is rebuilt and redrawn at
  // each step and a long scrub slows down as it goes.
  const before = new Set(page.strokes);
  const snapped = next.map((s) =>
    origins.has(s.id) && !before.has(s) ? { ...s, points: s.points.map(quantize) } : s,
  );
  return withStrokes(page, snapped, origins);
}

export function selectIn(
  page: Page,
  path: readonly Point[],
  opts: { rectangle?: boolean; partial?: boolean } = {},
): string[] {
  const partial = opts.partial ?? false;
  const ids = select(page.strokes, path, opts.rectangle, partial);
  const items = (page.items ?? []).filter((i) => !i.locked);
  const start = path[0];
  if (!items.length || !start) return ids;
  const tap = !path.some((p) => Math.hypot(p.x - start.x, p.y - start.y) > 6);
  if (tap) {
    // Ink drawn over a picture wins; otherwise the topmost picture under the tap.
    if (ids.length) return ids;
    for (let k = items.length - 1; k >= 0; k--) {
      const i = items[k];
      if (start.x >= i.x && start.x <= i.x + i.w && start.y >= i.y && start.y <= i.y + i.h) return [i.id];
    }
    return [];
  }
  const outline = opts.rectangle ? rectanglePath(path) : path;
  const picked = items.filter((i) => {
    const corners = [
      { x: i.x, y: i.y, p: 0 },
      { x: i.x + i.w, y: i.y, p: 0 },
      { x: i.x + i.w, y: i.y + i.h, p: 0 },
      { x: i.x, y: i.y + i.h, p: 0 },
    ];
    const ins = corners.filter((c) => inside(c, outline)).length;
    return ins === 4 || (partial && (ins > 0 || inside({ x: i.x + i.w / 2, y: i.y + i.h / 2, p: 0 }, outline)));
  });
  return [...ids, ...picked.map((i) => i.id)];
}

/** Bounding box of the chosen strokes and pictures, or null when none are on the page. */
export function selectionBox(page: Page, ids: readonly string[]) {
  const ink = bounds(page.strokes, ids);
  const chosen = new Set(ids);
  const pics = (page.items ?? []).filter((i) => chosen.has(i.id));
  if (!pics.length) return ink;
  let left = Math.min(...pics.map((i) => i.x)),
    top = Math.min(...pics.map((i) => i.y)),
    right = Math.max(...pics.map((i) => i.x + i.w)),
    bottom = Math.max(...pics.map((i) => i.y + i.h));
  if (ink) {
    left = Math.min(left, ink.x);
    top = Math.min(top, ink.y);
    right = Math.max(right, ink.x + ink.w);
    bottom = Math.max(bottom, ink.y + ink.h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** True when the ids include a picture (pictures stay upright, so no rotate). */
export function hasPictures(page: Page, ids: readonly string[]): boolean {
  const chosen = new Set(ids);
  return (page.items ?? []).some((i) => chosen.has(i.id));
}

/** Replace a page's pictures; an empty list removes the field so the page reads as before. */
export function withItems(page: Page, items: readonly Item[]): Page {
  if (items === page.items) return page;
  if (!items.length) {
    if (!page.items) return page;
    const { items: _drop, ...rest } = page;
    return rest;
  }
  return { ...page, items };
}

/** Uniform scale about (ox, oy), then translate; kept inside the page. */
export type Transform = {
  scale: number;
  ox: number;
  oy: number;
  dx: number;
  dy: number;
};

export function clampTransform(
  page: Page,
  box: { x: number; y: number; w: number; h: number },
  t: Transform,
): Transform {
  const scale = Math.max(0.05, Math.min(t.scale, 20));
  const left = t.ox + (box.x - t.ox) * scale,
    top = t.oy + (box.y - t.oy) * scale;
  const w = box.w * scale,
    h = box.h * scale;
  const fit = (start: number, size: number, d: number, limit: number) =>
    size >= limit
      ? -start
      : Math.max(-start, Math.min(d, limit - size - start));
  return {
    ...t,
    scale,
    dx: fit(left, w, t.dx, page.width),
    dy: fit(top, h, t.dy, page.height),
  };
}

export function transformStrokes(
  page: Page,
  ids: readonly string[],
  t: Transform,
): Page {
  const box = selectionBox(page, ids);
  if (!box) return page;
  const c = clampTransform(page, box, t);
  if (c.scale === 1 && c.dx === 0 && c.dy === 0) return page;
  const chosen = new Set(ids);
  const map = (q: Sample): Sample =>
    quantize({
      ...q,
      x: c.ox + (q.x - c.ox) * c.scale + c.dx,
      y: c.oy + (q.y - c.oy) * c.scale + c.dy,
    });
  const round = (v: number) => Math.round(v * 100) / 100;
  const moved = page.items?.some((i) => chosen.has(i.id))
    ? withItems(
        page,
        page.items.map((i) =>
          chosen.has(i.id)
            ? fitItem({
                ...i,
                x: round(c.ox + (i.x - c.ox) * c.scale + c.dx),
                y: round(c.oy + (i.y - c.oy) * c.scale + c.dy),
                w: round(i.w * c.scale),
                h: round(i.h * c.scale),
              })
            : i,
        ),
      )
    : page;
  if (!page.strokes.some((s) => chosen.has(s.id))) return moved;
  return withStrokes(
    moved,
    page.strokes.map((s) =>
      chosen.has(s.id)
        ? {
            ...s,
            // Keep handwriting proportions: widths scale with the ink.
            style: {
              ...s.style,
              width: Math.min(200, Math.max(0.1, s.style.width * c.scale)),
            },
            points: s.points.map(map),
          }
        : s,
    ),
  );
}

export function duplicate(
  page: Page,
  ids: readonly string[],
  offset = 24,
): { page: Page; ids: string[] } {
  const chosen = new Set(ids);
  const copies = page.strokes
    .filter((s) => chosen.has(s.id))
    .map((s) => ({ ...s, id: newId() }));
  const pics = (page.items ?? []).filter((i) => chosen.has(i.id)).map((i) => ({ ...i, id: newId() }));
  if (!copies.length && !pics.length) return { page, ids: [] };
  const added = withItems({ ...page, strokes: [...page.strokes, ...copies] }, [...(page.items ?? []), ...pics]);
  const fresh = [...copies, ...pics].map((s) => s.id);
  const moved = transformStrokes(added, fresh, {
    scale: 1,
    ox: 0,
    oy: 0,
    dx: offset,
    dy: offset,
  });
  return { page: moved, ids: fresh };
}

export function removeStrokes(page: Page, ids: readonly string[]): Page {
  const chosen = new Set(ids);
  const strokes = page.strokes.filter((s) => !chosen.has(s.id));
  const items = page.items?.filter((i) => !chosen.has(i.id));
  const out = items && items.length !== page.items!.length ? withItems(page, items) : page;
  return strokes.length === page.strokes.length ? out : withStrokes(out, strokes);
}

export function recolor(
  page: Page,
  ids: readonly string[],
  color: Colour,
): Page {
  const chosen = new Set(ids);
  let changed = false;
  const strokes = page.strokes.map((s) => {
    if (!chosen.has(s.id) || s.style.color === color) return s;
    changed = true;
    return { ...s, style: { ...s.style, color } };
  });
  return changed ? { ...page, strokes } : page;
}

/** Link strokes to a note (or create an unlinked excerpt to copy a block link to). */
export function link(
  page: Page,
  ids: readonly string[],
  target?: string,
): { page: Page; region?: Region } {
  const present = new Set(page.strokes.map((s) => s.id));
  const chosen = ids.filter((id) => present.has(id));
  if (!chosen.length) return { page };
  const region: Region = { id: newId(6), ids: chosen, target };
  return { page: { ...page, regions: [...page.regions, region] }, region };
}

export function unlink(page: Page, regionId: string): Page {
  const regions = page.regions.filter((r) => r.id !== regionId);
  return regions.length === page.regions.length ? page : { ...page, regions };
}

export function setPreview(page: Page, regionId: string, preview?: string) {
  let changed = false;
  const regions = page.regions.map((r) => {
    if (r.id !== regionId || r.preview === preview) return r;
    changed = true;
    return { ...r, preview };
  });
  return changed ? { ...page, regions } : page;
}

export function setPaper(page: Page, paper: Paper): Page {
  return page.paper === paper ? page : { ...page, paper };
}

// --- documents ---------------------------------------------------------------

export function replacePage(doc: Doc, index: number, page: Page): Doc {
  if (doc.pages[index] === page) return doc;
  const pages = doc.pages.slice();
  pages[index] = page;
  return { ...doc, pages };
}

export function insertPage(doc: Doc, index: number, paper?: Paper): Doc {
  const pages = doc.pages.slice();
  pages.splice(index, 0, blankPage(paper ?? doc.pages[index - 1]?.paper));
  return { ...doc, pages };
}

export function removePage(doc: Doc, index: number): Doc {
  if (doc.pages.length <= 1) return doc;
  return { ...doc, pages: doc.pages.filter((_, i) => i !== index) };
}

export function findRegion(doc: Doc, regionId: string) {
  for (let i = 0; i < doc.pages.length; i++) {
    const region = doc.pages[i].regions.find((r) => r.id === regionId);
    if (region) return { pageIndex: i, region };
  }
}

export function regionBox(page: Page, region: Region): Box | undefined {
  const b = bounds(page.strokes, region.ids);
  return b
    ? { left: b.x, top: b.y, right: b.x + b.w, bottom: b.y + b.h }
    : undefined;
}

// --- merging --------------------------------------------------------------------

/** Merge items by id: start from theirs, then apply what ours changed relative to base. */
function mergeById<T extends { id: string }>(
  base: readonly T[],
  ours: readonly T[],
  theirs: readonly T[],
): T[] {
  const b = new Map(base.map((x) => [x.id, x]));
  const o = new Map(ours.map((x) => [x.id, x]));
  const out = theirs
    .filter((x) => !(b.has(x.id) && !o.has(x.id))) // we deleted it
    .map((x) => {
      const mine = o.get(x.id);
      return mine && mine !== b.get(x.id) ? mine : x; // we changed it
    });
  const have = new Set(out.map((x) => x.id));
  for (const x of ours) if (!b.has(x.id) && !have.has(x.id)) out.push(x); // we added it
  return out;
}

function mergePage(base: Page | undefined, ours: Page, theirs: Page): Page {
  if (!base || ours === base) return theirs;
  const strokes = mergeById(base.strokes, ours.strokes, theirs.strokes);
  const present = new Set(strokes.map((s) => s.id));
  const regions = mergeById(base.regions, ours.regions, theirs.regions)
    .map((r) => {
      const ids = r.ids.filter((id) => present.has(id));
      return ids.length === r.ids.length ? r : { ...r, ids };
    })
    .filter((r) => r.ids.length);
  const items = mergeById(base.items ?? [], ours.items ?? [], theirs.items ?? []);
  const merged: Page = {
    ...theirs,
    paper: ours.paper !== base.paper ? ours.paper : theirs.paper,
    strokes,
    regions,
  };
  const tint = ours.tint !== base.tint ? ours.tint : theirs.tint;
  const { tint: _t, ...plain } = merged;
  return withItems(tint ? { ...plain, tint } : plain, items);
}

/**
 * Three-way merge for when the file changes on disk (Sync, another pane)
 * while this editor has unsaved edits. Pages, strokes and regions are
 * matched by id. Their changes are kept, and ours are replayed on top:
 * our additions, deletions and edits win on conflict. Returns `theirs`
 * itself when we changed nothing.
 */
export function mergeDocs(base: Doc, ours: Doc, theirs: Doc): Doc {
  if (ours === base) return theirs;
  const b = new Map(base.pages.map((p) => [p.id, p]));
  const o = new Map(ours.pages.map((p) => [p.id, p]));
  const t = new Set(theirs.pages.map((p) => p.id));
  const pages: Page[] = [];
  for (const p of theirs.pages) {
    const mine = o.get(p.id);
    if (!mine) {
      if (!b.has(p.id)) pages.push(p); // they added it
      continue; // we deleted it
    }
    pages.push(mergePage(b.get(p.id), mine, p));
  }
  // Pages we added, placed after the page that precedes them locally.
  ours.pages.forEach((p, i) => {
    if (b.has(p.id) || t.has(p.id)) return;
    // After the nearest earlier local page that survived the merge.
    let at = 0;
    for (let j = i - 1; j >= 0 && !at; j--) at = pages.findIndex((q) => q.id === ours.pages[j].id) + 1;
    pages.splice(at, 0, p);
  });
  // A page they deleted but we edited is kept, so no ink is lost.
  for (const p of ours.pages) {
    const was = b.get(p.id);
    if (was && was !== p && !t.has(p.id)) pages.push(p);
  }
  const toc = mergeToc(base.toc, ours.toc, theirs.toc);
  return { pages: pages.length ? pages : theirs.pages, ...(toc ? { toc } : {}) };
}

/** Contents changes merge like strokes: by id (added entries) and by key (marks). */
function mergeToc(base: Toc | undefined, ours: Toc | undefined, theirs: Toc | undefined): Toc | undefined {
  if (ours === base) return theirs;
  const none: Toc = { added: [], marks: [] };
  const [b, o, t] = [base ?? none, ours ?? none, theirs ?? none];
  const byKey = (m: readonly TocMark[]) => m.map((x) => ({ ...x, id: x.key }));
  const added = mergeById(b.added, o.added, t.added);
  const marks = mergeById(byKey(b.marks), byKey(o.marks), byKey(t.marks)).map(({ id: _id, ...m }) => m);
  return added.length || marks.length ? { added, marks } : undefined;
}
