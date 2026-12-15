// Page templates. A template is a page: its paper pattern and colour, any
// locked background (an image, or a page of a PDF), and any ink drawn on it
// (a planner's headings, say). Built-in templates are a bare paper; the
// person's own are one-page notebooks kept in the vault, so they sync.
import { pdfSource } from "./textbook";
import { validTarget } from "./format";
import { PAGE_HEIGHT, PAGE_WIDTH, blankPage, newId, type Item, type Page, type Paper, type Tint } from "./types";

export type Template = {
  /** "paper:<name>" for a built-in; the host's id (its file path) for the person's own. */
  readonly id: string;
  readonly name: string;
  readonly page: Page;
};

/** A built-in template: just a paper pattern. */
export function paperTemplate(paper: Paper, name: string): Template {
  return { id: `paper:${paper}`, name, page: { ...blankPage(paper), id: "tmpl" + paper.slice(0, 20) } };
}

/** A fresh page made from a template, with its own ids so it can sit beside other copies. */
export function pageFromTemplate(t: Page, tint?: Tint | null): Page {
  const page: Page = {
    ...t,
    id: newId(),
    strokes: t.strokes.map((s) => ({ ...s, id: newId() })),
    regions: [],
    ...(t.items?.length ? { items: t.items.map((i) => ({ ...i, id: newId() })) } : {}),
  };
  return withTint(page, tint);
}

/**
 * Give a page a paper colour, keeping its pattern, background and ink.
 * tint: a colour, null for plain paper, undefined to keep what the page has.
 */
export function tintPage(page: Page, tint: Tint | null | undefined): Page {
  return withTint(page, tint);
}

function withTint(page: Page, tint: Tint | null | undefined): Page {
  if (tint === undefined || (tint ?? undefined) === page.tint) return page;
  const { tint: _t, ...rest } = page;
  return tint ? { ...rest, tint } : rest;
}

const isPdfBack = (i: Item) => !!i.locked && !!pdfSource(i.src);

/**
 * Give an existing page a template's look. The page keeps its ink and its
 * size. A PDF page keeps its PDF and only takes the paper and colour, since
 * the PDF is what it is for. Otherwise the template's background replaces any
 * earlier template background, and its ink goes beneath the page's own.
 */
export function applyTemplate(page: Page, t: Page, tint?: Tint | null): Page {
  const items = page.items ?? [];
  if (items.some(isPdfBack)) {
    const next = page.paper === t.paper ? page : { ...page, paper: t.paper };
    return withTint(next, tint === undefined ? (t.tint ?? null) : tint);
  }
  const sx = page.width / t.width,
    sy = page.height / t.height;
  const backs = (t.items ?? []).filter((i) => i.locked).map((i) => ({ ...i, id: newId(), x: i.x * sx, y: i.y * sy, w: i.w * sx, h: i.h * sy }));
  const ink = t.strokes.map((s) => ({
    ...s,
    id: newId(),
    points: sx === 1 && sy === 1 ? s.points : s.points.map((p) => ({ ...p, x: p.x * sx, y: p.y * sy })),
  }));
  const kept = items.filter((i) => !i.locked);
  const nothingNew = !backs.length && !ink.length && !items.some((i) => i.locked);
  let next: Page = page;
  if (!nothingNew) {
    const all = [...backs, ...kept];
    const { items: _i, ...rest } = page;
    next = { ...rest, strokes: [...ink, ...page.strokes], ...(all.length ? { items: all } : {}) };
  }
  if (next.paper !== t.paper) next = { ...next, paper: t.paper };
  return withTint(next, tint === undefined ? (t.tint ?? null) : tint);
}

/** The template a page makes: its paper, colour and background, and its ink when `keepInk`. */
export function templateFromPage(page: Page, keepInk: boolean): Page {
  const items = (page.items ?? []).filter((i) => i.locked || keepInk).map((i) => ({ ...i, id: newId() }));
  const { items: _i, ...rest } = page;
  return {
    ...rest,
    id: newId(),
    regions: [],
    strokes: keepInk ? page.strokes.map((s) => ({ ...s, id: newId() })) : [],
    ...(items.length ? { items } : {}),
  };
}

/**
 * A template from a picture or one page of a PDF: plain paper the shape of
 * the picture at the standard width, with the picture locked across it.
 * `src` is link text (`Templates/week.pdf#page=2`). Undefined when unusable.
 */
export function backgroundTemplate(src: string, size: { w: number; h: number }): Page | undefined {
  if (!validTarget(src) || !(size.w > 0) || !(size.h > 0)) return undefined;
  const ratio = size.h / size.w;
  const height = Number.isFinite(ratio) ? Math.max(10, Math.min(99999, Math.round(PAGE_WIDTH * ratio))) : PAGE_HEIGHT;
  const back: Item = { id: newId(), src, x: 0, y: 0, w: PAGE_WIDTH, h: height, locked: true };
  return { ...blankPage("plain"), height, items: [back] };
}
