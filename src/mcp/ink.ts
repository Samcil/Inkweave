// The tools that work on ink already on a page, or draw freely: what a person
// does with the lasso, the highlighter, the eraser and Link to note. Plain
// async functions over a Vault, like tools.ts.
import { resample, type Pt } from "../core/compose";
import { eraseAll, restyle, rotateStrokes } from "../core/edit";
import { fillRegion } from "../core/fill";
import { validTarget } from "../core/format";
import { extent, type Box } from "../core/geometry";
import { addStroke, duplicate, eraseOn, hasPictures, link, makeStroke, removeStrokes, replacePage, selectionBox, transformStrokes, unlink, withItems } from "../core/notebook";
import { capReach } from "../core/outline";
import { fitItem, isHighlighter, isMark, newId, validStyle, type Doc, type Highlighter, type Page, type Style } from "../core/types";
import { box, checkFits, colourOf, contentBottom, edit, inkAlong, pageAt, pick, round, styleOf, type InkOptions, type Pick, type Rect } from "./common";
import { imageSize, imageType, viewable } from "./image";
import { Vault, VaultError } from "./vault";

const MARK_COLOUR = "#ffd43b";
/** Most an agent should be asked to carry as one picture. */
const VIEW_LIMIT = 5e6;

// --- finding ------------------------------------------------------------------

type Group = { ids: string[]; box: Box; mark: boolean };

/**
 * Strokes gathered into words and figures: pen strokes whose boxes nearly
 * touch belong together, "nearly" being a share of the writing's own height.
 * Highlights and fills are reported one by one.
 */
export function inkGroups(p: Page): Group[] {
  const pen = p.strokes.filter((s) => s.points.length && !isMark(s.style.pen));
  const boxes = pen.map((s) => extent(s));
  // Letters sit up to 0.6 of the writing's height apart and words 0.95 or more, so the
  // height is taken from the strokes nearby: a big title and small notes both split well.
  const tall = boxes.map((b) => writingHeight(b, boxes));
  const reach = Math.max(0, ...tall) * LETTER_GAP;
  const parent = pen.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // Left to right, so each stroke only meets those still within reach.
  let live: number[] = [];
  for (const i of pen.map((_, n) => n).sort((a, b) => boxes[a].left - boxes[b].left)) {
    const b = boxes[i];
    live = live.filter((j) => boxes[j].right + reach >= b.left);
    for (const j of live) {
      const a = boxes[j],
        h = Math.min(tall[i], tall[j]);
      // A dot sits further from its letter than one stroke of a letter from the next.
      const up = h * (Math.min(a.bottom - a.top, b.bottom - b.top) < h / 4 ? 0.6 : 0.25);
      if (a.right + h * LETTER_GAP >= b.left && a.top - up <= b.bottom && a.bottom + up >= b.top) parent[root(i)] = root(j);
    }
    live.push(i);
  }
  const groups = new Map<number, Group>();
  pen.forEach((s, i) => {
    const g = groups.get(root(i)),
      b = boxes[i];
    if (!g) return void groups.set(root(i), { ids: [s.id], box: b, mark: false });
    g.ids.push(s.id);
    g.box = { left: Math.min(g.box.left, b.left), right: Math.max(g.box.right, b.right), top: Math.min(g.box.top, b.top), bottom: Math.max(g.box.bottom, b.bottom) };
  });
  const marks = p.strokes.filter((s) => s.points.length && isMark(s.style.pen)).map((s) => ({ ids: [s.id], box: extent(s), mark: true }));
  return readingOrder([...groups.values(), ...marks]);
}

const LETTER_GAP = 0.75;

/** The middling height of the strokes on the same line, near this one. */
function writingHeight(b: Box, all: readonly Box[]): number {
  const near = all
    .filter((o) => o.top < b.bottom + 4 && o.bottom > b.top - 4 && o.left < b.right + 150 && o.right > b.left - 150)
    .map((o) => o.bottom - o.top)
    .filter((h) => h > 4)
    .sort((x, y) => x - y);
  return near[near.length >> 1] ?? 20;
}

/** Top to bottom in lines, left to right within one: a group joins a line when its middle falls inside it. */
function readingOrder(groups: Group[]): Group[] {
  const lines: { top: number; bottom: number; in: Group[] }[] = [];
  for (const g of groups.sort((a, b) => a.box.top - b.box.top)) {
    const mid = (g.box.top + g.box.bottom) / 2;
    const line = lines.find((l) => mid >= l.top && mid <= l.bottom);
    if (line) line.in.push(g);
    else lines.push({ top: g.box.top, bottom: g.box.bottom, in: [g] });
  }
  return lines.flatMap((l) => l.in.sort((a, b) => a.box.left - b.box.left));
}

/** Rounded outwards, so an agent can hand the bounds back as an area. */
function outward(b: Box): Rect {
  const x = Math.floor(b.left * 10) / 10,
    y = Math.floor(b.top * 10) / 10;
  return { x, y, w: Math.ceil((b.right - x) * 10) / 10, h: Math.ceil((b.bottom - y) * 10) / 10 };
}

export async function findInk(vault: Vault, path: string, page: number, area?: Rect) {
  const p = pageAt((await vault.read(path)).doc, page);
  const colours = new Map(p.strokes.map((s) => [s.id, s.style.color]));
  const near = ({ box: b }: Group) => !area || (b.left <= area.x + area.w && b.right >= area.x && b.top <= area.y + area.h && b.bottom >= area.y);
  return {
    page,
    groups: inkGroups(p)
      .filter(near)
      .map((g) => {
        const own = new Set(g.ids);
        const links = p.regions.filter((r) => r.ids.some((id) => own.has(id)));
        return {
          bounds: outward(g.box),
          strokes: g.ids.length,
          colors: [...new Set(g.ids.map((id) => colours.get(id)!))],
          ...(g.mark ? { highlight: true } : {}),
          ...(links.length ? { links: links.map((r) => ({ id: r.id, target: r.target ?? null })) } : {}),
        };
      }),
  };
}

// --- drawing ------------------------------------------------------------------

/** A smooth curve through every point (centripetal Catmull-Rom, which never loops back on itself). */
export function through(points: readonly Pt[]): Pt[] {
  if (points.length < 3) return [...points];
  const mirror = (a: Pt, b: Pt) => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y });
  const all = [mirror(points[0], points[1]), ...points, mirror(points[points.length - 1], points[points.length - 2])];
  const gap = (p: Pt, q: Pt) => Math.sqrt(Math.hypot(q.x - p.x, q.y - p.y)) || 1e-3;
  const out: Pt[] = [points[0]];
  for (let i = 1; i + 2 < all.length; i++) {
    const [a, b, c, d] = [all[i - 1], all[i], all[i + 1], all[i + 2]];
    const t1 = gap(a, b),
      t2 = t1 + gap(b, c),
      t3 = t2 + gap(c, d);
    const n = Math.max(2, Math.ceil(Math.hypot(c.x - b.x, c.y - b.y) / 4));
    for (let k = 1; k <= n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const mix = (p: Pt, q: Pt, from: number, to: number): Pt => {
        const f = (t - from) / (to - from);
        return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
      };
      const ab = mix(a, b, 0, t1),
        bc = mix(b, c, t1, t2),
        cd = mix(c, d, t2, t3);
      out.push(mix(mix(ab, bc, 0, t2), mix(bc, cd, t1, t3), t1, t2));
    }
  }
  return out;
}

function around(points: readonly Pt[]): Rect {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

const toPoints = (pairs: readonly (readonly number[])[]): Pt[] => pairs.map(([x, y]) => ({ x, y }));

export async function drawStrokes(vault: Vault, path: string, page: number, strokes: readonly (readonly (readonly number[])[])[], o: InkOptions & { smooth?: boolean } = {}) {
  const paths = strokes.map((s) => (o.smooth ? through(toPoints(s)) : toPoints(s)));
  if (!paths.length || paths.some((s) => !s.length)) throw new VaultError("Each stroke needs at least one [x, y] point.");
  const { smooth: _smooth, ...look } = o;
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const b = around(paths.flat());
    checkFits(p, b);
    const style = styleOf({ ...look, width: look.width ?? 2.6 }, 22);
    const next = paths.map((s) => inkAlong(style, s)).reduce(addStroke, p);
    return { head, doc: replacePage(doc, page - 1, next), result: { page, strokes: paths.length, bounds: box(b) } };
  });
}

export async function highlight(vault: Vault, path: string, page: number, area: Rect, o: { color?: string; pen?: Highlighter } = {}) {
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    checkFits(p, area);
    const style: Style = { pen: o.pen ?? "highlighter", color: colourOf(o.color, MARK_COLOUR), width: area.h };
    if (!validStyle(style)) throw new VaultError("A highlight covers one line of writing, up to 200 units tall: call this once per line.");
    // The tip reaches past the ends of its path by this much, so inset the path for the band to end at the area's edges.
    const inset = Math.min(capReach(style), area.w / 2 - 0.5);
    const y = area.y + area.h / 2;
    const band = inkAlong(style, [{ x: area.x + inset, y }, { x: area.x + area.w - inset, y }]);
    return { head, doc: replacePage(doc, page - 1, addStroke(p, band)), result: { page, bounds: box(area), color: style.color } };
  });
}

export async function fillArea(vault: Vault, path: string, page: number, x: number, y: number, color?: string) {
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const region = fillRegion(p, { x, y, p: 0.5 });
    if (!region) throw new VaultError(`(${round(x)}, ${round(y)}) is not inside a closed shape, or sits on its outline. Pick a point inside, or close the gap in the outline.`);
    const style: Style = { pen: "fill", color: colourOf(color, MARK_COLOUR), width: 1 };
    const stroke = makeStroke(style, region.map((q, i) => ({ ...q, t: i })), Date.now());
    return { head, doc: replacePage(doc, page - 1, addStroke(p, stroke)), result: { page, bounds: box(around(region)), color: style.color } };
  });
}

// --- changing what is there -----------------------------------------------------

export type EraseOptions = Pick & { along?: number[][]; radius?: number; all?: boolean; highlights_only?: boolean };

function erased(p: Page, o: EraseOptions): Page {
  const marksOnly = !!o.highlights_only;
  const isMarkId = (id: string) => p.strokes.some((s) => s.id === id && isMark(s.style.pen));
  if (o.all) return marksOnly ? removeStrokes(p, p.strokes.filter((s) => isMark(s.style.pen)).map((s) => s.id)) : eraseAll(p);
  if (o.along?.length) {
    const rub = o.along.length > 1 ? resample(toPoints(o.along)) : toPoints(o.along);
    return eraseOn(p, rub.map((q) => ({ ...q, p: 0.5 })), o.radius ?? 12, { whole: false, highlightsOnly: marksOnly });
  }
  if (!o.area && !o.ids?.length) throw new VaultError("Say what to erase: area, along or all (or ids from read_notebook).");
  const ids = pick(p, o);
  return removeStrokes(p, marksOnly ? ids.filter(isMarkId) : ids);
}

export async function eraseInk(vault: Vault, path: string, page: number, o: EraseOptions) {
  return edit(vault, path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const next = erased(p, o);
    if (next === p) throw new VaultError("Nothing there to erase.");
    const left = new Set(next.strokes.map((s) => s.id));
    const gone = p.strokes.filter((s) => !left.has(s.id)).length + (p.items?.length ?? 0) - (next.items?.length ?? 0);
    return { head, doc: replacePage(doc, page - 1, next), result: { page, erased: gone, strokesLeft: next.strokes.length } };
  });
}

/** Take chosen ink and pictures to another page as they are; a link goes along when all of its ink does. */
function carry(from: Page, to: Page, ids: readonly string[], copy: boolean): { from: Page; to: Page; ids: string[] } {
  const chosen = new Set(ids);
  const own = <T extends { id: string }>(x: T): T => (copy ? { ...x, id: newId() } : x);
  const strokes = from.strokes.filter((s) => chosen.has(s.id)).map(own);
  const items = (from.items ?? []).filter((i) => chosen.has(i.id)).map(own);
  const links = copy ? [] : from.regions.filter((r) => r.ids.every((id) => chosen.has(id)));
  const landed = withItems({ ...to, strokes: [...to.strokes, ...strokes], regions: [...to.regions, ...links] }, [...(to.items ?? []), ...items]);
  return { from: copy ? from : removeStrokes(from, ids), to: landed, ids: [...strokes, ...items].map((x) => x.id) };
}

export type MoveOptions = Pick & { dx?: number; dy?: number; scale?: number; rotate?: number; copy?: boolean; to_page?: number };

export async function moveInk(vault: Vault, path: string, page: number, o: MoveOptions) {
  const { dx = 0, dy = 0, scale = 1, rotate = 0, copy = false, to_page: there = page } = o;
  if (!(scale >= 0.05 && scale <= 20)) throw new VaultError("scale must be between 0.05 and 20.");
  if (!dx && !dy && scale === 1 && !rotate && !copy && there === page) throw new VaultError("That moves nothing: give dx, dy, scale, rotate, copy or to_page.");
  return edit(vault, path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    let target = pageAt(doc, there);
    let ids = pick(p, o);
    if (rotate && hasPictures(p, ids)) throw new VaultError("Pictures and typeset maths stay upright: rotate the ink on its own.");
    let next: Doc = doc;
    if (there !== page) {
      const moved = carry(p, target, ids, copy);
      next = replacePage(doc, page - 1, moved.from);
      ({ to: target, ids } = moved);
    } else if (copy) ({ page: target, ids } = duplicate(p, ids, 0));
    const b = selectionBox(target, ids)!;
    checkFits(target, { x: b.x + dx, y: b.y + dy, w: b.w * scale, h: b.h * scale });
    target = transformStrokes(target, ids, { scale, ox: b.x, oy: b.y, dx, dy });
    if (rotate) target = rotateStrokes(target, ids, (rotate * Math.PI) / 180);
    return { head, doc: replacePage(next, there - 1, target), result: { page: there, moved: ids.length, bounds: box(selectionBox(target, ids)!) } };
  });
}

export async function styleInk(vault: Vault, path: string, page: number, o: Pick & InkOptions) {
  const patch = {
    ...(o.color !== undefined ? { color: colourOf(o.color) } : {}),
    ...(o.pen ? { pen: o.pen } : {}),
    ...(o.width !== undefined ? { width: o.width } : {}),
    ...(o.dash ? { dash: o.dash } : {}),
  };
  if (!Object.keys(patch).length) throw new VaultError("Say how it should look: color, pen, width or dash.");
  return edit(vault, path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const ids = new Set(pick(p, o));
    // As the app's Change style: a pen never turns a highlight into ink, nor the other way round. They share only colour.
    const toMark = patch.pen && isHighlighter(patch.pen);
    const other = (s: Page["strokes"][number]) => patch.pen !== undefined && isMark(s.style.pen) !== toMark;
    const chosen = p.strokes.filter((s) => ids.has(s.id));
    let next = restyle(p, chosen.filter((s) => !other(s)).map((s) => s.id), patch);
    if (patch.color) next = restyle(next, chosen.filter(other).map((s) => s.id), { color: patch.color });
    const restyled = next.strokes.filter((s, i) => s !== p.strokes[i]).length;
    return { head, doc: replacePage(doc, page - 1, next), result: { page, restyled } };
  });
}

// --- links ----------------------------------------------------------------------

export async function linkInk(vault: Vault, path: string, page: number, target: string, o: Pick & { create_note?: boolean }) {
  const to = target.trim().replace(/^\[\[|\]\]$/g, "");
  const name = to.split("|")[0].split("#")[0].trim();
  if (!name || !validTarget(to)) throw new VaultError("The target must be a note's name or path, without ].");
  const found = Vault.find(to, await vault.files());
  if (!found && !o.create_note) throw new VaultError(`There is no note called "${name}". Set create_note to make it, or use search_vault to find the right name.`);
  const made = await edit(vault, path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const r = link(p, pick(p, o), to); // pictures are left out: a link holds ink
    if (!r.region) throw new VaultError("A link needs ink: that holds only pictures or maths.");
    return { head, doc: replacePage(doc, page - 1, r.page), result: { page, link: r.region.id, target: to, strokes: r.region.ids.length } };
  });
  const note = found ? { opens: found } : { created: await vault.createNote(name, `# ${name.replace(/^.*\//, "")}\n`) };
  const region = (await vault.read(path)).doc.pages.flatMap((p) => p.regions).find((r) => r.id === made.link);
  return { ...made, ...note, ...(region?.preview ? { preview: region.preview } : {}) };
}

export async function removeLink(vault: Vault, path: string, id: string) {
  return edit(vault, path, ({ head, doc }) => {
    const at = doc.pages.findIndex((p) => p.regions.some((r) => r.id === id));
    if (at < 0) throw new VaultError(`No link with id ${id}: read_notebook lists them.`);
    return { head, doc: replacePage(doc, at, unlink(doc.pages[at], id)), result: { page: at + 1, removed: id } };
  });
}

// --- pictures -------------------------------------------------------------------

export async function placePicture(vault: Vault, path: string, page: number, file: string, o: { x?: number; y?: number; w?: number } = {}) {
  const { path: src, data } = await vault.attachment(file);
  const mime = imageType(src);
  if (!mime) throw new VaultError(`${src} is not an image Inkweave can place (PNG, JPEG, GIF, WebP or SVG). For a PDF use add_pdf_pages.`);
  const size = imageSize(data, mime);
  if (!size) throw new VaultError(`${src} could not be read as an image.`);
  if (!validTarget(src)) throw new VaultError(`${src} has a ] in its name, which a link can't hold. Rename it first.`);
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const w = o.w ?? Math.min(size.w, p.width * 0.6, (p.height * 0.6 * size.w) / size.h);
    const below = contentBottom(p);
    const b = { x: o.x ?? 80, y: o.y ?? (below ? below + 24 : 80), w, h: (w * size.h) / size.w };
    checkFits(p, b);
    const item = fitItem({ id: newId(), src, ...b });
    return { head, doc: replacePage(doc, page - 1, withItems(p, [...(p.items ?? []), item])), result: { page, id: item.id, file: src, bounds: box(b) } };
  });
}

export async function viewPicture(vault: Vault, file: string) {
  const { path, data } = await vault.attachment(file);
  const mime = imageType(path);
  if (!viewable(mime)) throw new VaultError(`${path} can't be shown as an image (PNG, JPEG, GIF or WebP only).`);
  if (data.length > VIEW_LIMIT) throw new VaultError(`${path} is ${Math.round(data.length / 1e6)} MB, too large to send.`);
  return { path, mime, data };
}
