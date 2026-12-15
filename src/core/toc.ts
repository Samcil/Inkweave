// The notebook's contents: a PDF's own outline (order and nesting kept as the
// PDF has them) with the person's entries placed among them by page, and the
// person's renames, pins and hides laid over the PDF entries without ever
// changing the PDF's data. Pure: the pages panel draws what this returns.
import { pdfSource } from "./textbook";
import { newId, type Doc, type Toc, type TocEntry, type TocMark } from "./types";

/** One PDF's outline as the PDF reader returns it, flattened with depth. */
export type PdfOutline = {
  readonly file: string;
  readonly entries: readonly { readonly title: string; readonly page: number; readonly depth: number }[];
};

export type ContentsRow = {
  /** tocKey for a PDF entry; the entry id for one the person added. */
  readonly key: string;
  readonly title: string;
  /** Notebook page index the entry opens. */
  readonly index: number;
  readonly depth: number;
  readonly pinned: boolean;
  readonly hidden: boolean;
  /** Added by the person (can be deleted), rather than read from a PDF. */
  readonly mine: boolean;
  /** Under a hidden entry, so hidden with it. */
  readonly underHidden: boolean;
  /** The PDF's own title (renaming back to it removes the rename). */
  readonly original?: string;
};

export const MAX_DEPTH = 5;
export const MAX_TITLE = 200;

/** A stable key for a PDF outline entry: the same PDF entry gets the same key on every device. */
export function tocKey(file: string, page: number, title: string, depth: number): string {
  // FNV-1a, 32 bits, twice with different seeds: 14 base-36 characters.
  const text = `${file}\u0000${page}\u0000${depth}\u0000${title}`;
  const hash = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36).padStart(7, "0");
  };
  return hash(0x811c9dc5) + hash(0x01234567);
}

/** A title a contents line can hold: one line, trimmed, not empty, not too long. */
export function cleanTitle(title: string): string | undefined {
  const t = title.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE).trim();
  return t || undefined;
}

/**
 * Every contents row, in reading order: each PDF's outline as the PDF orders
 * it, PDFs in the order their pages first appear, and the person's entries
 * placed after the last row that opens at or before their page.
 */
export function contentsRows(doc: Doc, outlines: readonly PdfOutline[]): ContentsRow[] {
  const marks = new Map((doc.toc?.marks ?? []).map((m) => [m.key, m]));
  const rows: Omit<ContentsRow, "underHidden">[] = [];
  for (const { file, entries } of outlines) {
    // The notebook page that shows each PDF page, first one wins.
    const at = new Map<number, number>();
    doc.pages.forEach((p, index) => {
      for (const i of p.items ?? []) {
        const src = i.locked ? pdfSource(i.src) : undefined;
        if (src?.file === file && !at.has(src.page)) at.set(src.page, index);
      }
    });
    for (const e of entries) {
      const index = at.get(e.page);
      if (index === undefined) continue;
      const key = tocKey(file, e.page, e.title, e.depth);
      const m = marks.get(key);
      rows.push({ key, title: m?.title ?? e.title, index, depth: e.depth, pinned: !!m?.pin, hidden: !!m?.hide, mine: false, original: e.title });
    }
  }
  const pageIndex = new Map(doc.pages.map((p, i) => [p.id, i]));
  const mine = (doc.toc?.added ?? [])
    .map((e, order) => ({ e, order, index: pageIndex.get(e.page) }))
    .filter((x): x is { e: TocEntry; order: number; index: number } => x.index !== undefined)
    .sort((a, b) => a.index - b.index || a.order - b.order);
  for (const { e, index } of mine) {
    let at = rows.length;
    // After the last row opening at or before this page (and before any later one).
    while (at > 0 && rows[at - 1].index > index) at--;
    rows.splice(at, 0, { key: e.id, title: e.title, index, depth: e.depth, pinned: !!e.pin, hidden: !!e.hide, mine: true });
  }
  // A hidden entry hides the entries nested under it.
  let hiddenDepth = Infinity;
  return rows.map((r) => {
    if (r.depth <= hiddenDepth) hiddenDepth = Infinity;
    const underHidden = hiddenDepth < Infinity;
    if (!underHidden && r.hidden) hiddenDepth = r.depth;
    return { ...r, underHidden };
  });
}

/** The row covering page `index`: the last one that opens at or before it. */
export function currentRow(rows: readonly ContentsRow[], index: number): number {
  let here = -1;
  rows.forEach((r, i) => {
    if (r.index <= index && (here < 0 || r.index >= rows[here].index)) here = i;
  });
  return here;
}

// --- edits (each returns the same doc when nothing changes) ----------------------

function withToc(doc: Doc, toc: Toc): Doc {
  if (!toc.added.length && !toc.marks.length) {
    if (!doc.toc) return doc;
    const { toc: _gone, ...rest } = doc;
    return rest;
  }
  return { ...doc, toc };
}

const tocOf = (doc: Doc): Toc => doc.toc ?? { added: [], marks: [] };

/** Add an entry opening page `pageId`. Returns its id, or the same doc when the title or page is unusable. */
export function addTocEntry(doc: Doc, pageId: string, title: string, depth = 0): { doc: Doc; id?: string } {
  const t = cleanTitle(title);
  if (!t || !doc.pages.some((p) => p.id === pageId)) return { doc };
  const entry: TocEntry = { id: newId(), page: pageId, depth: Math.max(0, Math.min(MAX_DEPTH, Math.round(depth) || 0)), title: t };
  const toc = tocOf(doc);
  return { doc: withToc(doc, { ...toc, added: [...toc.added, entry] }), id: entry.id };
}

/** Change a row's name, pin or hide. A PDF entry's change is kept as a mark beside the PDF's outline. */
export function editTocRow(
  doc: Doc,
  row: Pick<ContentsRow, "key" | "mine">,
  change: { title?: string; pin?: boolean; hide?: boolean; depth?: number },
  /** The PDF's own title, so renaming back to it removes the rename. */
  original?: string,
): Doc {
  const toc = tocOf(doc);
  const title = change.title === undefined ? undefined : cleanTitle(change.title);
  if (change.title !== undefined && !title) return doc;
  const flags = <T extends { pin?: true; hide?: true }>(x: T): T => {
    let out = x;
    for (const f of ["pin", "hide"] as const) {
      const want = change[f];
      if (want === undefined || !!out[f] === want) continue;
      if (want) out = { ...out, [f]: true };
      else {
        const { [f]: _drop, ...rest } = out;
        out = rest as T;
      }
    }
    return out;
  };
  if (row.mine) {
    let changed = false;
    const added = toc.added.map((e) => {
      if (e.id !== row.key) return e;
      let next = flags(e);
      if (title && title !== next.title) next = { ...next, title };
      if (change.depth !== undefined) {
        const depth = Math.max(0, Math.min(MAX_DEPTH, Math.round(change.depth)));
        if (depth !== next.depth) next = { ...next, depth };
      }
      if (next !== e) changed = true;
      return next;
    });
    return changed ? withToc(doc, { ...toc, added }) : doc;
  }
  const was: TocMark = toc.marks.find((m) => m.key === row.key) ?? { key: row.key };
  let mark = flags(was);
  if (title) {
    if (title === original) {
      const { title: _t, ...rest } = mark;
      mark = rest;
    } else if (title !== mark.title) mark = { ...mark, title };
  }
  if (mark === was || (mark.title === was.title && !!mark.pin === !!was.pin && !!mark.hide === !!was.hide)) return doc;
  const empty = !mark.title && !mark.pin && !mark.hide;
  const rest = toc.marks.filter((m) => m.key !== row.key);
  return withToc(doc, { ...toc, marks: empty ? rest : [...rest, mark] });
}

/** Delete an entry the person added. PDF entries are hidden, never deleted. */
export function removeTocEntry(doc: Doc, id: string): Doc {
  const toc = doc.toc;
  if (!toc || !toc.added.some((e) => e.id === id)) return doc;
  return withToc(doc, { ...toc, added: toc.added.filter((e) => e.id !== id) });
}
