// Page thumbnails sidebar: jump to a page; each thumbnail's ⋮ menu moves,
// duplicates, deletes or bookmarks it (as in Notability). Every thumbnail has
// a ribbon in its corner (as in Samsung Notes): an empty outline, filled orange
// once the page is bookmarked. Tapping the ribbon toggles the bookmark.
// A bookmark is a contents entry: a chapter, section or subsection.
// Thumbnails redraw only for pages whose object changed (pages are immutable).
import { currentRow, type ContentsRow } from "../core/toc";
import type { Doc, Page } from "../core/types";
import type { Pictures } from "./pictures";
import { paintPage, type Theme } from "./renderer";
import { pageColours } from "./paper-colour";
import { icon } from "./icons";
import { Tips, el, iconButton } from "./ui";

export type PagesHost = {
  doc(): Doc;
  theme(): Theme;
  /** Thumbnails show pictures, and repaint as they finish loading. */
  pictures?: Pictures;
  current(): number;
  goTo(index: number): void;
  move(from: number, to: number): void;
  duplicate(index: number): void;
  remove(index: number): void;
  /** The notebook's contents: its PDFs' outlines with the person's entries and changes. */
  contents?(): Promise<ContentsRow[]>;
  /** Rename, pin, hide or (for the person's own entries) indent a row. */
  editContents?(row: ContentsRow, change: { title?: string; pin?: boolean; hide?: boolean; depth?: number }): void;
  /** Add a contents entry opening page `index`; returns its id. */
  addContents?(index: number, title: string, depth: number): string | undefined;
  removeContents?(id: string): void;
};

const LEVELS: [number, string][] = [[0, "Chapter"], [1, "Section"], [2, "Subsection"]];

const THUMB_WIDTH = 112;

/** The panel's width, dragged by its edge. Per device (screens differ), so not in the synced settings. */
const WIDTH_KEY = "inkweave-pages-width";
const MIN_WIDTH = 160, MAX_WIDTH = 640;
function storedWidth(): number | undefined {
  try {
    const n = Number(globalThis.localStorage?.getItem(WIDTH_KEY));
    return n >= MIN_WIDTH && n <= MAX_WIDTH ? n : undefined;
  } catch {
    return undefined;
  }
}
function storeWidth(w: number | undefined) {
  try {
    if (w === undefined) globalThis.localStorage?.removeItem(WIDTH_KEY);
    else globalThis.localStorage?.setItem(WIDTH_KEY, String(Math.round(w)));
  } catch {
    // Storage may be off (private mode): the width lasts for this session.
  }
}

export class PagesPanel {
  readonly el: HTMLDivElement;
  private list: HTMLDivElement;
  private drawn = new Map<HTMLCanvasElement, Page>();
  private timer = 0;
  private unsubscribe = () => {};
  private tab: "pages" | "contents" = "pages";
  /** Rows whose subsections are folded away, by key. */
  private folded = new Set<string>();
  private showHidden = false;
  /** The row whose actions are open, by key. */
  private actionsFor?: string;
  private renaming?: string;
  /** The "add to contents" form is open, for this page index. */
  private adding?: number;
  private tabs?: HTMLDivElement;
  /** The person's own contents entries by page index: the bookmarks shown on thumbnails. */
  private marks = new Map<number, ContentsRow[]>();
  /** Bumped by every bookmark change, so a contents load started earlier can't undo it. */
  private markGen = 0;
  /** The page whose bookmark editor is open. */
  private marking?: number;
  /** The page whose ⋮ menu is open. */
  private menuFor?: number;
  /** Bumped by each contents render: only the latest one draws. */
  private contentsGen = 0;

  constructor(parent: HTMLElement, private host: PagesHost, private tips: Tips) {
    const d = parent.ownerDocument;
    this.el = el(d, "div", "iw-pages");
    this.el.setAttribute("role", "region");
    this.el.setAttribute("aria-label", "Pages");
    this.el.hidden = true;
    for (const type of ["pointerdown", "pointermove", "touchmove", "wheel"]) this.el.addEventListener(type, (e) => e.stopPropagation());
    const head = el(d, "div", "iw-pages-head", this.el);
    if (host.contents) {
      // A textbook's structure sits beside its pages, as in a PDF reader.
      const tabs = el(d, "div", "iw-seg", head);
      tabs.setAttribute("role", "tablist");
      for (const [t, label] of [["pages", "Pages"], ["contents", "Contents"]] as const) {
        const b = el(d, "button", t === this.tab ? "is-active" : "", tabs, label);
        b.type = "button";
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(t === this.tab));
        b.addEventListener("click", () => {
          this.tab = t;
          for (const o of Array.from(tabs.children)) {
            o.classList.toggle("is-active", o === b);
            o.setAttribute("aria-selected", String(o === b));
          }
          this.render();
        });
      }
      this.tabs = tabs;
    } else el(d, "strong", "", head, "Pages");
    iconButton(head, tips, "x", "Close pages", () => this.toggle(false));
    this.list = el(d, "div", "iw-pages-list", this.el);
    this.grip(d);
    parent.appendChild(this.el);
    this.unsubscribe =
      host.pictures?.subscribe(() => {
        // A thumbnail drawn while its picture loaded shows a placeholder.
        for (const c of this.drawn.keys()) (c as HTMLCanvasElement & { iwPage?: Page }).iwPage = undefined;
        this.update();
      }) ?? (() => {});
  }

  get open() {
    return !this.el.hidden;
  }

  /**
   * The panel's right edge: drag it (mouse, pen or finger) to widen the
   * panel, so thumbnails flow two or more to a row. Arrow keys step it,
   * a double tap or Home puts it back.
   */
  private grip(d: Document) {
    const g = el(d, "div", "iw-pages-grip", this.el);
    g.setAttribute("role", "separator");
    g.setAttribute("aria-orientation", "vertical");
    g.setAttribute("aria-label", "Resize pages panel");
    g.setAttribute("aria-valuemin", String(MIN_WIDTH));
    g.tabIndex = 0;
    this.gripEl = g;
    this.setWidth(storedWidth(), false);
    g.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      g.setPointerCapture?.(e.pointerId);
      g.classList.add("is-dragging");
      const x0 = e.clientX, w0 = this.el.getBoundingClientRect().width;
      const move = (m: PointerEvent) => this.setWidth(w0 + m.clientX - x0, false);
      const up = () => {
        g.removeEventListener("pointermove", move);
        g.removeEventListener("pointerup", up);
        g.removeEventListener("pointercancel", up);
        g.classList.remove("is-dragging");
        storeWidth(this.width);
      };
      g.addEventListener("pointermove", move);
      g.addEventListener("pointerup", up);
      g.addEventListener("pointercancel", up);
    });
    g.addEventListener("dblclick", () => this.setWidth(undefined));
    g.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0;
      if (!step && e.key !== "Home") return;
      e.preventDefault();
      e.stopPropagation();
      this.setWidth(step ? this.el.getBoundingClientRect().width + step : undefined);
    });
  }

  private gripEl?: HTMLElement;
  /** The width the person chose, or undefined for the default (narrow for pages, wider for contents). */
  private width?: number;

  private setWidth(w: number | undefined, save = true) {
    const room = this.el.parentElement?.getBoundingClientRect().width || globalThis.innerWidth || MAX_WIDTH;
    const max = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room * 0.7));
    this.width = w === undefined ? undefined : Math.round(Math.min(max, Math.max(MIN_WIDTH, w)));
    this.el.style.width = this.width === undefined ? "" : `${this.width}px`;
    this.gripEl?.setAttribute("aria-valuemax", String(Math.round(max)));
    if (this.width === undefined) this.gripEl?.removeAttribute("aria-valuenow");
    else this.gripEl?.setAttribute("aria-valuenow", String(this.width));
    if (save) storeWidth(this.width);
  }

  toggle(open = !this.open) {
    this.el.hidden = !open;
    if (open) this.render();
  }

  /** Debounced: called after every edit, but drawing waits for a quiet moment. */
  update() {
    if (!this.open) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.render(), 250);
  }

  render() {
    // Contents needs room for long chapter titles; thumbnails do not.
    this.el.classList.toggle("is-contents", this.tab === "contents");
    if (this.tab === "contents") return void this.renderContents();
    const d = this.el.ownerDocument;
    const doc = this.host.doc();
    const current = this.host.current();
    const old = new Map<string, HTMLCanvasElement>();
    for (const [c, p] of this.drawn) old.set(p.id, c);
    this.drawn.clear();
    const refocus = this.keepFocus();
    this.list.replaceChildren();
    doc.pages.forEach((page, i) => {
      // An open menu or bookmark editor takes a whole row of the grid.
      const open = this.menuFor === i || this.marking === i;
      const item = el(d, "div", "iw-page-item" + (i === current ? " is-current" : "") + (open ? " is-open" : ""), this.list);
      const frame = el(d, "div", "iw-thumb-frame", item);
      const thumb = el(d, "button", "iw-thumb", frame);
      thumb.type = "button";
      thumb.setAttribute("aria-label", `Go to page ${i + 1}`);
      thumb.addEventListener("click", () => {
        if (this.menuFor !== undefined) {
          this.menuFor = undefined;
          this.render();
        }
        this.host.goTo(i);
      });
      const reuse = old.get(page.id);
      const canvas = reuse ?? d.createElement("canvas");
      thumb.appendChild(canvas);
      if (!reuse || (canvas as HTMLCanvasElement & { iwPage?: Page }).iwPage !== page) this.paint(canvas, page);
      this.drawn.set(canvas, page);
      if (this.host.addContents) this.ribbon(frame, i);
      const foot = el(d, "div", "iw-page-foot", item);
      el(d, "span", "iw-page-no", foot, String(i + 1));
      const more = iconButton(foot, this.tips, "kebab", `Page ${i + 1} options`, () => {
        this.menuFor = this.menuFor === i ? undefined : i;
        this.marking = undefined;
        this.render();
        const open = this.list.querySelector<HTMLElement>(".iw-page-menu .iw-btn:not(:disabled)");
        (open ?? this.list.querySelector<HTMLElement>(`.iw-page-more[data-index="${i}"]`))?.focus();
      }, { cls: "iw-page-more" });
      more.dataset.index = String(i);
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-expanded", String(this.menuFor === i));
      if (this.menuFor === i) this.pageMenu(item, i, doc.pages.length);
      if (this.marking === i) this.markEditor(item, i);
    });
    refocus();
    this.list.querySelector(".is-current")?.scrollIntoView?.({ block: "nearest" });
    void this.loadMarks();
  }

  /**
   * A rebuild (an edit's debounced update, a contents load) removes the focused
   * button and focus falls to <body>, where Escape and the arrows go unheard.
   * Returns a function that focuses the same control in the new list.
   */
  private keepFocus(): () => void {
    // No instanceof: a pop-out window's elements come from another realm.
    const a = this.el.ownerDocument.activeElement as HTMLElement | null;
    if (!a || !this.list.contains(a)) return () => {};
    // A ribbon's name changes when it is toggled: find it, and ⋮, by page instead.
    const cls = ["iw-mark", "iw-page-more"].find((c) => a.classList.contains(c));
    const key = cls ? `.${cls}[data-index="${a.dataset.index}"]` : undefined;
    const label = a.getAttribute("aria-label"),
      role = a.getAttribute("role");
    return () => {
      const again = key
        ? this.list.querySelector<HTMLElement>(key)
        : Array.from(this.list.querySelectorAll<HTMLElement>("[aria-label]")).find((b) => b.getAttribute("aria-label") === label && b.getAttribute("role") === role);
      again?.focus({ preventScroll: true });
    };
  }

  /** The page's actions, under its thumbnail: bookmark, move, duplicate, delete. */
  private pageMenu(item: HTMLElement, i: number, count: number) {
    const d = this.el.ownerDocument;
    const menu = el(d, "div", "iw-page-menu", item);
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", `Page ${i + 1}`);
    const n = i + 1;
    const act = (run: () => void) => () => {
      this.menuFor = undefined;
      run();
      this.render();
    };
    const items: [string, string, string, () => void, boolean?, string?][] = [];
    if (this.host.addContents) {
      if (this.marks.has(i)) {
        items.push(["bookmark", "Name and level", `Edit bookmark on page ${n}`, () => (this.marking = i)]);
        items.push(["x", "Remove bookmark", `Remove bookmark from page ${n}`, () => this.setMark(i, false)]);
      } else items.push(["bookmark", "Bookmark", `Bookmark page ${n}`, () => this.setMark(i, true), false, "Adds the page to the contents as a chapter."]);
    }
    items.push(
      ["up", "Move up", `Move page ${n} up`, () => this.host.move(i, i - 1), i === 0],
      ["down", "Move down", `Move page ${n} down`, () => this.host.move(i, i + 1), i === count - 1],
      ["copy", "Duplicate", `Duplicate page ${n}`, () => this.host.duplicate(i)],
      ["trash", "Delete", `Delete page ${n}`, () => this.host.remove(i), count <= 1, "Undo brings it back."],
    );
    for (const [ic, text, label, run, off, desc] of items) {
      const b = iconButton(menu, this.tips, ic, label, act(run), { text, desc, cls: "iw-menu" + (ic === "trash" ? " iw-danger" : "") });
      b.setAttribute("role", "menuitem");
      b.disabled = !!off;
    }
    menu.addEventListener("keydown", (e) => {
      const all = Array.from(menu.querySelectorAll<HTMLElement>(".iw-btn:not(:disabled)"));
      const at = all.indexOf(d.activeElement as HTMLElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
      } else if (e.key === "Escape") {
        e.stopPropagation();
        this.menuFor = undefined;
        this.render();
        this.list.querySelector<HTMLElement>(`.iw-page-more[data-index="${i}"]`)?.focus();
      }
    });
  }

  /**
   * Bookmark page `i` (as a chapter named after it) or take its bookmark off.
   * The ribbon follows at once; the contents load only confirms it.
   */
  private setMark(i: number, on: boolean) {
    this.markGen++;
    if (on) {
      if (this.marks.has(i)) return;
      const title = `Page ${i + 1}`;
      const key = this.host.addContents?.(i, title, 0);
      if (key) this.marks.set(i, [{ key, title, index: i, depth: 0, pinned: false, hidden: false, mine: true, underHidden: false }]);
    } else {
      // Every entry on the page: two quick taps once made two.
      for (const r of this.marks.get(i) ?? []) this.host.removeContents?.(r.key);
      this.marks.delete(i);
      if (this.marking === i) this.marking = undefined;
    }
  }

  /** Which pages carry the person's own entries; repaint the corner marks when that changes. */
  private async loadMarks() {
    const gen = this.markGen;
    const rows = (await this.host.contents?.().catch(() => [])) ?? [];
    if (gen !== this.markGen) return; // a tap since then already knows better
    const next = new Map<number, ContentsRow[]>();
    for (const r of rows) if (r.mine) next.set(r.index, [...(next.get(r.index) ?? []), r]);
    const sig = (m: Map<number, ContentsRow[]>) => JSON.stringify([...m].sort(([a], [b]) => a - b).map(([i, rs]) => [i, rs.map((r) => [r.key, r.title, r.depth])]));
    const same = sig(next) === sig(this.marks);
    this.marks = next;
    if (same || this.tab !== "pages" || !this.open) return;
    this.render();
  }

  /**
   * The ribbon in the thumbnail's corner: empty when the page has no bookmark,
   * orange when it has. A tap toggles it; Undo reverses either.
   */
  private ribbon(frame: HTMLElement, i: number) {
    const d = this.el.ownerDocument;
    const mark = this.marks.get(i)?.[0];
    const b = el(d, "button", "iw-mark" + (mark ? " is-on" : ""), frame);
    b.type = "button";
    b.dataset.index = String(i);
    b.appendChild(icon(d, "bookmark"));
    const label = mark ? `Bookmark on page ${i + 1}: ${mark.title}` : `Bookmark page ${i + 1}`;
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-pressed", String(!!mark));
    this.tips.attach(
      b,
      label,
      mark ? "Tap to remove it. The page's ⋮ menu renames it or makes it a section." : "Adds the page to the contents as a chapter.",
    );
    b.addEventListener("click", () => {
      this.setMark(i, !mark);
      this.render();
    });
  }

  /** Name the bookmark and choose its level: chapter, section or subsection. */
  private markEditor(item: HTMLElement, i: number, existing?: HTMLElement) {
    const d = this.el.ownerDocument;
    const mark = this.marks.get(i)?.[0];
    const box = existing ?? el(d, "div", "iw-mark-editor", item);
    box.replaceChildren();
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", `Bookmark for page ${i + 1}`);
    if (!mark) {
      el(d, "span", "iw-help", box, "Bookmarking…");
      return;
    }
    const input = el(d, "input", "iw-input", box);
    input.type = "text";
    input.value = mark.title;
    input.setAttribute("aria-label", "Bookmark name");
    const save = () => {
      const title = input.value.trim();
      if (title && title !== mark.title) this.host.editContents?.(mark, { title });
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        save();
        this.marking = undefined;
        this.render();
      }
      if (e.key === "Escape") {
        this.marking = undefined;
        this.render();
      }
    });
    input.addEventListener("change", save);
    const seg = el(d, "div", "iw-seg", box);
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Level");
    for (const [v, text] of LEVELS) {
      const on = Math.min(mark.depth, 2) === v;
      const b = el(d, "button", on ? "is-active" : "", seg, text);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(on));
      b.addEventListener("click", () => {
        save();
        if (!on) this.host.editContents?.(mark, { depth: v });
        this.render();
      });
    }
    const row = el(d, "div", "iw-row", box);
    iconButton(row, this.tips, "check", "Done", () => {
      save();
      this.marking = undefined;
      this.render();
    }, { text: "Done" });
    iconButton(row, this.tips, "trash", "Remove bookmark", () => {
      this.setMark(i, false);
      this.render();
    }, { text: "Remove" });
  }

  /** Switch to the Contents tab with the add form open for page `index`. */
  openAdd(index: number) {
    this.adding = index;
    this.tab = "contents";
    for (const o of Array.from(this.tabs?.children ?? [])) {
      const on = o.textContent === "Contents";
      o.classList.toggle("is-active", on);
      o.setAttribute("aria-selected", String(on));
    }
    this.toggle(true);
  }

  private async renderContents() {
    const d = this.el.ownerDocument;
    const gen = ++this.contentsGen;
    const rows = (await this.host.contents?.().catch(() => [])) ?? [];
    if (this.tab !== "contents") return; // switched back while loading
    if (gen !== this.contentsGen) return; // a later render is on its way with newer rows
    this.drawn.clear();
    this.list.replaceChildren();
    const current = this.host.current();
    // Tools: add an entry for this page, show what is hidden.
    const bar = el(d, "div", "iw-toc-bar", this.list);
    if (this.host.addContents)
      iconButton(bar, this.tips, "plus", "Add to contents", () => {
        // The page in view now: the list may have been drawn before a scroll.
        this.adding = this.adding === undefined ? this.host.current() : undefined;
        this.render();
      }, { text: "Add", desc: `A contents entry for the page in view (page ${current + 1}).` });
    const hiddenCount = rows.filter((r) => r.hidden).length;
    if (hiddenCount) {
      const eye = iconButton(bar, this.tips, this.showHidden ? "eye" : "eye-off", this.showHidden ? "Hide hidden entries" : `Show hidden entries (${hiddenCount})`, () => {
        this.showHidden = !this.showHidden;
        this.render();
      }, { text: this.showHidden ? "Showing hidden" : `${hiddenCount} hidden` });
      eye.setAttribute("aria-pressed", String(this.showHidden));
    }
    if (this.adding !== undefined && this.host.addContents) this.addForm(this.adding);
    if (!rows.length) {
      el(d, "p", "iw-help", this.list, "No contents yet. Add an entry for this page, or insert a PDF that has a table of contents: its chapters and sections appear here in the PDF's order.");
      return;
    }
    const here = currentRow(rows, current);
    const pinned = rows.filter((r) => r.pinned && (this.showHidden || (!r.hidden && !r.underHidden)));
    if (pinned.length) {
      el(d, "div", "iw-section", this.list, "Pinned");
      for (const r of pinned) this.tocRow(r, rows.indexOf(r) === here, false, true);
      el(d, "div", "iw-section", this.list, "Contents");
    }
    let foldDepth = Infinity;
    rows.forEach((r, i) => {
      if (r.depth <= foldDepth) foldDepth = Infinity;
      const hiddenNow = (r.hidden || r.underHidden) && !this.showHidden;
      if (foldDepth < Infinity || hiddenNow) return;
      const parent = i + 1 < rows.length && rows[i + 1].depth > r.depth;
      if (parent && this.folded.has(r.key)) foldDepth = r.depth;
      this.tocRow(r, i === here, parent, false);
    });
    this.list.querySelector(".iw-toc.is-current")?.scrollIntoView?.({ block: "nearest" });
  }

  private addForm(index: number) {
    const d = this.el.ownerDocument;
    const form = el(d, "div", "iw-toc-form", this.list);
    form.setAttribute("role", "group");
    form.setAttribute("aria-label", `Add page ${index + 1} to contents`);
    const input = el(d, "input", "iw-input", form);
    input.type = "text";
    input.value = `Page ${index + 1}`;
    input.setAttribute("aria-label", "Entry title");
    let depth = 0;
    const seg = el(d, "div", "iw-seg", form);
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Level");
    for (const [v, text] of LEVELS) {
      const b = el(d, "button", v === depth ? "is-active" : "", seg, text);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(v === depth));
      b.addEventListener("click", () => {
        depth = v;
        for (const o of Array.from(seg.children)) {
          o.classList.toggle("is-active", o === b);
          o.setAttribute("aria-checked", String(o === b));
        }
      });
    }
    const done = () => {
      this.host.addContents!(index, input.value, depth);
      this.adding = undefined;
      this.render();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") done();
      if (e.key === "Escape") {
        this.adding = undefined;
        this.render();
      }
    });
    iconButton(form, this.tips, "check", "Add entry", done, { text: `Add for page ${index + 1}`, cls: "iw-wide" });
    setTimeout(() => input.select(), 0);
  }

  private tocRow(r: ContentsRow, current: boolean, parent: boolean, inPinned: boolean) {
    const d = this.el.ownerDocument;
    const line = el(d, "div", "iw-toc-line" + (r.hidden || r.underHidden ? " is-hidden" : ""), this.list);
    line.style.paddingLeft = `${inPinned ? 0 : Math.min(r.depth, 5) * 14}px`;
    if (parent && !inPinned) {
      const open = !this.folded.has(r.key);
      const fold = iconButton(line, this.tips, open ? "down" : "right", `${open ? "Fold" : "Unfold"} ${r.title}`, () => {
        if (open) this.folded.add(r.key);
        else this.folded.delete(r.key);
        this.render();
      }, { cls: "iw-fold" });
      fold.setAttribute("aria-expanded", String(open));
    } else el(d, "span", "iw-fold-space", line);
    if (this.renaming === r.key + inPinned) {
      const input = el(d, "input", "iw-input", line);
      input.type = "text";
      input.value = r.title;
      input.setAttribute("aria-label", "New name");
      const finish = (save: boolean) => {
        this.renaming = undefined;
        if (save) this.host.editContents?.(r, { title: input.value });
        this.render();
      };
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      });
      // A redraw replaces the box and blurs it on the way out; only moving away ends the rename.
      input.addEventListener("blur", () => setTimeout(() => input.isConnected && this.renaming && finish(true), 0));
      setTimeout(() => input.select(), 0);
    } else {
      const b = el(d, "button", "iw-toc" + (current ? " is-current" : "") + (r.depth === 0 ? " is-chapter" : ""), line);
      b.type = "button";
      if (r.pinned) b.appendChild(icon(d, "pin"));
      el(d, "span", "iw-toc-title", b, r.title);
      el(d, "span", "iw-toc-page", b, String(r.index + 1));
      b.addEventListener("click", () => this.host.goTo(r.index));
    }
    if (!this.host.editContents) return;
    const key = r.key + inPinned;
    const more = iconButton(line, this.tips, "more", `Options for ${r.title}`, () => {
      this.actionsFor = this.actionsFor === key ? undefined : key;
      this.render();
    }, { cls: "iw-toc-more" });
    more.setAttribute("aria-expanded", String(this.actionsFor === key));
    if (this.actionsFor !== key) return;
    const acts = el(d, "div", "iw-toc-actions", this.list);
    acts.setAttribute("role", "group");
    acts.setAttribute("aria-label", `${r.title}: options`);
    const act = (ic: string, text: string, f: () => void, desc?: string) =>
      iconButton(acts, this.tips, ic, text, () => {
        this.actionsFor = undefined;
        f();
        this.render();
      }, { text, desc });
    act("settings", "Rename", () => (this.renaming = key), r.mine ? undefined : "The PDF itself is not changed.");
    act("pin", r.pinned ? "Unpin" : "Pin", () => this.host.editContents!(r, { pin: !r.pinned }), "Pinned entries stay at the top of the contents.");
    act(r.hidden ? "eye" : "eye-off", r.hidden ? "Show" : "Hide", () => this.host.editContents!(r, { hide: !r.hidden }), "Hiding a chapter hides its sections too. Show hidden entries to bring it back.");
    if (r.mine) {
      if (r.depth > 0) act("up", "Outdent", () => this.host.editContents!(r, { depth: r.depth - 1 }));
      if (r.depth < 5) act("down", "Indent", () => this.host.editContents!(r, { depth: r.depth + 1 }));
      act("trash", "Delete", () => this.host.removeContents?.(r.key), "Removes the entry, never the page.");
    }
  }

  private paint(canvas: HTMLCanvasElement, page: Page) {
    const t = this.host.theme();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const scale = (THUMB_WIDTH / page.width) * dpr;
    canvas.width = Math.round(page.width * scale);
    canvas.height = Math.round(page.height * scale);
    canvas.style.width = `${THUMB_WIDTH}px`;
    const ctx = canvas.getContext("2d");
    if (ctx) paintPage(ctx, page, { scale, ...pageColours(t, page.tint), pictures: this.host.pictures, pattern: t.pattern });
    (canvas as HTMLCanvasElement & { iwPage?: Page }).iwPage = page;
  }

  destroy() {
    this.unsubscribe();
    clearTimeout(this.timer);
    this.el.remove();
  }
}
