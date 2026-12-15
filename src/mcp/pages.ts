// The tools for whole pages: order, paper, templates, PDF pages and bookmarks.
import { duplicatePage, importPdf, movePage } from "../core/edit";
import { validTarget } from "../core/format";
import { insertPage, removePage, replacePage } from "../core/notebook";
import { applyTemplate, pageFromTemplate, tintPage } from "../core/template";
import { MAX_DEPTH, addTocEntry, cleanTitle, removeTocEntry } from "../core/toc";
import { PAPERS, TINTS, isMath, isTint, type Doc, type Page, type Paper, type Tint } from "../core/types";
import { edit, pageAt } from "./common";
import { pdfPageSizes } from "./pdf";
import { Vault, VaultError } from "./vault";

/** Where the plugin keeps the person's templates (TEMPLATE_FOLDER in host/templates.ts, which needs Obsidian). */
const TEMPLATES = "Inkweave templates/";

function checkPaper(paper?: Paper) {
  if (paper !== undefined && !PAPERS.includes(paper)) throw new VaultError(`Paper must be one of ${PAPERS.join(", ")}.`);
}

/** A template's page, its pictures linked by full path so they open from any notebook. */
async function template(vault: Vault, name: string): Promise<Page> {
  const files = await vault.files();
  const mine = files.filter((f) => f.startsWith(TEMPLATES) && /\.md$/i.test(f));
  const title = (f: string) => f.slice(TEMPLATES.length).replace(/\.md$/i, "");
  const file = mine.find((f) => title(f).toLowerCase() === name.trim().toLowerCase());
  if (!file) throw new VaultError(`No template called "${name}". Templates: ${mine.map(title).join(", ") || "none yet"}.`);
  const page = (await vault.read(file)).doc.pages[0];
  if (!page.items) return page;
  const items = page.items.map((i) => {
    const full = isMath(i) ? undefined : Vault.find(i.src, files);
    return full ? { ...i, src: full + (/#.*$/.exec(i.src)?.[0] ?? "") } : i;
  });
  return { ...page, items };
}

export async function addPage(vault: Vault, path: string, o: { paper?: Paper; after?: number; template?: string } = {}) {
  checkPaper(o.paper);
  const from = o.template ? await template(vault, o.template) : undefined;
  return vault.update(path, ({ head, doc }) => {
    const at = o.after ?? doc.pages.length;
    if (!Number.isInteger(at) || at < 0 || at > doc.pages.length) throw new VaultError(`after must be 0..${doc.pages.length}.`);
    let next = insertPage(doc, at, o.paper);
    if (from) next = replacePage(next, at, { ...pageFromTemplate(from), ...(o.paper ? { paper: o.paper } : {}) });
    return { head, doc: next, result: { page: at + 1, pages: next.pages.length, paper: next.pages[at].paper } };
  });
}

export async function arrangePage(vault: Vault, path: string, page: number, action: "move" | "duplicate" | "delete", to?: number) {
  return edit<{ page?: number; pages: number }>(vault, path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    if (action === "duplicate") {
      const next = duplicatePage(doc, page - 1);
      return { head, doc: next, result: { page: page + 1, pages: next.pages.length } };
    }
    if (action === "delete") {
      if (doc.pages.length === 1) throw new VaultError("That is the notebook's only page. Erase it with erase_ink instead.");
      const marks = (doc.toc?.added ?? []).filter((e) => e.page === p.id);
      const next = marks.reduce((d, e) => removeTocEntry(d, e.id), removePage(doc, page - 1));
      return { head, doc: next, result: { pages: next.pages.length } };
    }
    if (to === undefined) throw new VaultError("Say where to move it: to, a page number.");
    pageAt(doc, to);
    return { head, doc: movePage(doc, page - 1, to - 1), result: { page: to, pages: doc.pages.length } };
  });
}

function tintOf(tint: string): Tint | null {
  const t = tint.trim().toLowerCase();
  if (t === "none") return null;
  if (!isTint(t)) throw new VaultError(`tint must be #rrggbb, ${TINTS.join(", ")}, or none.`);
  return t;
}

export async function stylePage(vault: Vault, path: string, o: { page?: number; paper?: Paper; tint?: string; template?: string }) {
  checkPaper(o.paper);
  if (o.paper === undefined && o.tint === undefined && o.template === undefined) throw new VaultError("Say how the page should look: paper, tint or template.");
  const tint = o.tint === undefined ? undefined : tintOf(o.tint);
  const from = o.template ? await template(vault, o.template) : undefined;
  return vault.update(path, ({ head, doc }) => {
    if (o.page !== undefined) pageAt(doc, o.page);
    const look = (p: Page): Page => {
      const based = from ? applyTemplate(p, from, tint) : tintPage(p, tint);
      return o.paper && based.paper !== o.paper ? { ...based, paper: o.paper } : based;
    };
    const pages = doc.pages.map((p, i) => (o.page === undefined || o.page === i + 1 ? look(p) : p));
    return { head, doc: { ...doc, pages }, result: { changed: pages.filter((p, i) => p !== doc.pages[i]).length } };
  });
}

export async function addPdfPages(vault: Vault, path: string, pdf: string, o: { first?: number; last?: number; after?: number } = {}) {
  const { path: file, data } = await vault.attachment(pdf);
  if (!/\.pdf$/i.test(file)) throw new VaultError(`${file} is not a PDF.`);
  if (!validTarget(file)) throw new VaultError(`${file} has a ] in its name, which a link can't hold. Rename it first.`);
  let sizes;
  try {
    sizes = pdfPageSizes(data);
  } catch (e) {
    throw new VaultError(`Could not read ${file}: ${(e as Error).message}.`);
  }
  const first = o.first ?? 1,
    last = Math.min(o.last ?? sizes.length, sizes.length);
  if (first < 1 || first > last) throw new VaultError(`${file} has ${sizes.length} page(s); ask for pages within that.`);
  return vault.update(path, ({ head, doc }) => {
    const at = o.after ?? doc.pages.length;
    if (!Number.isInteger(at) || at < 0 || at > doc.pages.length) throw new VaultError(`after must be 0..${doc.pages.length}.`);
    const added = importPdf({ pages: [] }, -1, file, sizes).pages.slice(first - 1, last);
    const next: Doc = { ...doc, pages: [...doc.pages.slice(0, at), ...added, ...doc.pages.slice(at)] };
    return { head, doc: next, result: { file, added: added.length, firstPage: at + 1, pages: next.pages.length } };
  });
}

/** Contents entries the person (or an agent) made, with the pages they open now. */
export function bookmarks(doc: Doc) {
  return (doc.toc?.added ?? []).flatMap((e) => {
    const at = doc.pages.findIndex((p) => p.id === e.page);
    return at < 0 ? [] : [{ id: e.id, page: at + 1, title: e.title, level: e.depth }];
  });
}

export async function bookmarkPage(vault: Vault, path: string, page: number, o: { title?: string; level?: number; remove?: boolean } = {}) {
  const title = o.title === undefined ? undefined : cleanTitle(o.title);
  if (o.title !== undefined && !title) throw new VaultError("The title must not be blank.");
  return vault.update<{ page: number; bookmark?: string; removed?: number }>(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const mine = (doc.toc?.added ?? []).filter((e) => e.page === p.id);
    if (o.remove) {
      if (!mine.length) throw new VaultError(`Page ${page} has no bookmark.`);
      return { head, doc: mine.reduce((d, e) => removeTocEntry(d, e.id), doc), result: { page, removed: mine.length } };
    }
    const level = Math.min(MAX_DEPTH, o.level ?? mine[0]?.depth ?? 0);
    if (!mine.length) {
      const made = addTocEntry(doc, p.id, title ?? `Page ${page}`, level);
      return { head, doc: made.doc, result: { page, bookmark: made.id } };
    }
    const entry = { ...mine[0], depth: level, ...(title ? { title } : {}) };
    const toc = { ...doc.toc!, added: doc.toc!.added.map((e) => (e.id === entry.id ? entry : e)) };
    return { head, doc: { ...doc, toc }, result: { page, bookmark: entry.id } };
  });
}
