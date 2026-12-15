// The tool strip and its option panels, modelled on Samsung Notes: tap a
// tool to use it, tap it again for its panel. Plain DOM, no host dependencies.
import { DASHES, isHighlighter, type Colour, type Dash, type Highlighter, type Pen, type Style } from "../core/types";
import { strokeOpacity } from "../core/outline";
import type { InputPrefs } from "./input";
import { arrangeTool, remember } from "./prefs";
import { paintSample } from "./renderer";
import { TOOL_NAMES, type BarItem, type Dock, type EditorPrefs, type HighlightMode, type ToolName } from "./tools";
import { penArt, toolGlyph } from "./pen-art";
import { icon } from "./icons";
import { colourEditor } from "./colour-picker";
import { dragBar, floatAt } from "./dock";
import { templateGallery, type GalleryHost } from "./templates";
import { Tips, choice, el, iconButton, radioRows, slider, swipeScroll, toggle } from "./ui";

export type ToolbarHost = {
  prefs(): EditorPrefs;
  setPrefs(p: Partial<EditorPrefs>): void;
  input(): InputPrefs;
  setInput(p: Partial<InputPrefs>): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Templates for adding a page and for the page in view. */
  gallery: GalleryHost;
  /** Present when the host can hide its own chrome around the notebook. */
  fullscreen?: { active(): boolean; toggle(): void };
  /** Is the tablet's pen helper set up, and answering? */
  penHelper(): "none" | "on" | "off";
  /** Samsung's reading mode: the pen scrolls instead of writing and the ink tools step aside. */
  reading?: { active(): boolean; toggle(): void };
  eraseAll(): void;
  /** Wait for a tap on ink and return its colour. */
  pickColour(): Promise<Colour | undefined>;
  togglePages(): void;
  /** The animated how-to lessons. */
  openGuide?(): void;
  paste(): void;
  /** The theme's ink colour, for previews of "auto". */
  ink(): string;
  /** Present when the host can pick vault files to put on pages. */
  insert?: {
    picture?: () => void;
    pdf?: () => void;
    /** Choose a file on this device, or take a photo. Must run inside the tap. */
    device?: (kind: "picture" | "pdf" | "camera") => void;
    /** Start or stop a voice recording. */
    record?: () => void;
  };
  probe?: () => void;
};

const TOOLS: Record<ToolName, { label: string; desc: string }> = {
  pen: { label: "Pen", desc: "Write and draw. Tap again for nibs, colours and width." },
  highlighter: { label: "Highlighter", desc: "Mark behind your ink. Draws straight lines unless you turn that off." },
  eraser: { label: "Eraser", desc: "Erase part of a stroke or whole strokes. Holding the pen button erases too." },
  lasso: { label: "Lasso", desc: "Select ink to move, resize, rotate, copy, restyle or link." },
  restyle: { label: "Change style", desc: "Swipe over ink to give it the pen, colour and size you choose. Tap again to choose." },
  laser: { label: "Laser pointer", desc: "Point at the page while presenting. Nothing is saved." },
};

const NIBS: [Exclude<Pen, Highlighter>, string][] = [
  ["fountain", "Fountain pen"],
  ["ballpoint", "Ballpoint"],
  ["pencil", "Pencil"],
  ["calligraphy", "Calligraphy"],
  ["marker", "Marker"],
];
// Samsung offers two highlighter tips: a flat felt tip and a slanted chisel.
const HIGHLIGHTER_NIBS: [Highlighter, string][] = [
  ["highlighter", "Flat tip highlighter"],
  ["chisel", "Chisel tip highlighter"],
];

/** Colour pages, swiped through like Samsung's palette. */
export const PALETTE_PAGES: { name: string; colours: Colour[] }[] = [
  { name: "Basic", colours: ["auto", "#1e1e1e", "#868e96", "#e03131", "#f08c00", "#fab005", "#2f9e44", "#1971c2", "#7048e8", "#c2255c"] },
  { name: "Pastel", colours: ["#ffc9c9", "#ffd8a8", "#fff3bf", "#d3f9d8", "#c5f6fa", "#d0ebff", "#e5dbff", "#fcc2d7", "#e9ecef", "#ffffff"] },
  { name: "Deep", colours: ["#7f1d1d", "#7c2d12", "#713f12", "#14532d", "#134e4a", "#1e3a8a", "#312e81", "#581c87", "#3f3f46", "#000000"] },
];
const HIGHLIGHTS: Colour[] = ["#ffd43b", "#8ce99a", "#74c0fc", "#faa2c1", "#ffa94d", "#b197fc"];

export class Toolbar {
  /** The ink tools: pens, eraser, lasso, colours, undo. */
  readonly el: HTMLDivElement;
  /** Samsung's header row: everything about pages, apart from the ink tools. */
  readonly pageBar: HTMLDivElement;
  private counter: HTMLSpanElement;
  /** Host-owned text slot, for example "Saved". */
  readonly status: HTMLSpanElement;
  readonly tips: Tips;
  private signal: HTMLSpanElement;
  private panel?: HTMLDivElement;
  private buttons = new Map<string, HTMLButtonElement>();
  private toolRow: HTMLDivElement;
  private quickRow: HTMLDivElement;
  private doc: Document;
  /** The colour page last shown, by name, so it survives a reopen. */
  private palettePage = "Mine";
  private offered?: HTMLButtonElement;
  private offerTimer = 0;
  private dismiss = (e: Event) => {
    const t = e.target as Node;
    if (this.panel && !this.panel.contains(t) && !this.el.contains(t) && !this.pageBar.contains(t)) this.closePanel();
  };

  constructor(private root: HTMLElement, private host: ToolbarHost) {
    this.doc = root.ownerDocument;
    this.tips = new Tips(root);
    this.el = el(this.doc, "div", "iw-toolbar");
    this.el.setAttribute("role", "toolbar");
    this.el.setAttribute("aria-label", "Ink tools");
    this.toolRow = el(this.doc, "div", "iw-group", this.el);
    for (const t of TOOL_NAMES)
      this.buttons.set(`tool-${t}`, iconButton(this.toolRow, this.tips, t, TOOLS[t].label, () => this.pickTool(t), { desc: TOOLS[t].desc }));
    // Samsung's "Auto-fix shapes" toolbar item: a circle and a diamond. It snaps
    // at pen-up; pausing to snap ("Hold to draw shapes") is in the pen card.
    this.buttons.set("shapes", iconButton(this.toolRow, this.tips, "shapes", "Auto-fix shapes", () => {
      this.host.setPrefs({ autoShape: !this.host.prefs().autoShape });
      this.refresh();
    }, { desc: "On: shapes you draw snap tidy when you lift the pen: lines, arrows, arcs, circles, boxes, triangles, diamonds, stars and more. Handwriting stays as written." }));
    this.quickRow = el(this.doc, "div", "iw-group iw-quick", this.el);
    const history = el(this.doc, "div", "iw-group", this.el);
    this.buttons.set("undo", iconButton(history, this.tips, "undo", "Undo", () => host.undo(), { desc: "Or tap with two fingers." }));
    this.buttons.set("redo", iconButton(history, this.tips, "redo", "Redo", () => host.redo(), { desc: "Or tap with three fingers." }));
    // Samsung's toolbar ends in a grid that opens its toolbar editor.
    this.buttons.set("edit-bar", iconButton(history, this.tips, "grid", "Edit toolbar", () => this.openEditBar(), { desc: "Drag tools to arrange the toolbar, or into More tools to put them away." }));
    // The page bar, apart from the ink tools as in Samsung Notes: page count
    // on the left, then Samsung's order: reading mode, insert (where a new
    // page comes from too: one way to add a page), pages, full screen, more.
    this.pageBar = el(this.doc, "div", "iw-pagebar");
    this.pageBar.setAttribute("role", "toolbar");
    this.pageBar.setAttribute("aria-label", "Page tools");
    this.counter = el(this.doc, "span", "iw-counter", this.pageBar);
    this.counter.setAttribute("aria-live", "polite");
    el(this.doc, "span", "iw-spacer", this.pageBar);
    const pages = el(this.doc, "div", "iw-group", this.pageBar);
    if (host.reading)
      this.buttons.set("reading", iconButton(pages, this.tips, "book", "Reading mode", () => {
        this.closePanel();
        host.reading!.toggle();
        this.refresh();
      }, { desc: "Read without writing by accident: the pen and fingers scroll and zoom. Tap again to write." }));
    this.buttons.set("insert", iconButton(pages, this.tips, "plus", "Insert", () => this.openInsert(), { desc: "A new page from a template, a PDF, an image, a photo or a voice recording." }));
    this.buttons.set("pages", iconButton(pages, this.tips, "list", "Pages", () => host.togglePages(), { desc: "Thumbnails and contents: jump to, reorder, copy, bookmark or delete pages." }));
    // Shown only while locked, so the reason the page won't move is in view.
    this.buttons.set("lock", iconButton(pages, this.tips, "lock", "Unlock canvas", () => {
      this.host.setPrefs({ lockCanvas: false });
      this.refresh();
    }, { desc: "The canvas is locked: fingers and the wheel don't scroll or zoom. Tap to unlock." }));
    if (host.fullscreen)
      this.buttons.set("fullscreen", iconButton(pages, this.tips, "fullscreen", "Full screen", () => {
        host.fullscreen!.toggle();
        this.refresh();
      }, { desc: "Hide Obsidian's tabs and sidebars around the notebook. Tap again to bring them back." }));
    if (host.openGuide) this.buttons.set("guide", iconButton(pages, this.tips, "help", "Guide", () => host.openGuide!(), { desc: "Short animated lessons: maths, text, graphs, shapes, shading, patterns." }));
    this.buttons.set("more", iconButton(pages, this.tips, "kebab", "More options", () => this.openMore(), { desc: "Page template, pen and touch, and the toolbar." }));
    const info = el(this.doc, "div", "iw-group iw-info", this.el);
    this.signal = el(this.doc, "span", "iw-signal", info);
    this.status = el(this.doc, "span", "iw-status", info);
    this.status.setAttribute("aria-live", "polite");
    root.prepend(this.el);
    root.prepend(this.pageBar);
    this.grips();
    this.doc.addEventListener("pointerdown", this.dismiss, true);
    // Panels and the bars must never start a page gesture or drag the host.
    for (const bar of [this.el, this.pageBar])
      for (const type of ["pointerdown", "pointermove", "touchstart", "touchmove", "wheel"]) bar.addEventListener(type, (e) => e.stopPropagation());
    this.refresh();
  }

  /**
   * Grips on both bars. The ink toolbar docks to the nearest edge or floats
   * where it is let go; the page bar goes to the top or the bottom half it is
   * dropped in. Arrow keys on a grip do the same without dragging.
   */
  private grips() {
    const area = () => this.el.parentElement ?? this.root;
    const tools = iconButton(this.el, this.tips, "grip", "Move toolbar", () => {}, { desc: "Drag to any edge, or let go elsewhere to float it. Arrow keys dock it." });
    tools.classList.add("iw-grip");
    this.el.prepend(tools);
    const keys: Record<string, Dock> = { ArrowUp: "top", ArrowDown: "bottom", ArrowLeft: "left", ArrowRight: "right" };
    tools.addEventListener("keydown", (e) => {
      const dock = keys[e.key];
      if (!dock) return;
      e.preventDefault();
      this.host.setPrefs({ dock });
      this.refresh();
      tools.focus();
    });
    dragBar(tools, {
      area,
      bar: this.el,
      hover: (where, left, top) => {
        this.closePanel();
        this.root.classList.add("is-moving-bar");
        this.root.dataset.dock = where;
        this.el.setAttribute("aria-orientation", where === "left" || where === "right" ? "vertical" : "horizontal");
        this.el.style.left = where === "float" ? `${left}px` : "";
        this.el.style.top = where === "float" ? `${top}px` : "";
      },
      drop: (where, left, top) => {
        this.root.classList.remove("is-moving-bar");
        const box = area().getBoundingClientRect(),
          bar = this.el.getBoundingClientRect();
        this.host.setPrefs(where === "float" ? { dock: where, floatAt: floatAt(left, top, box.width, box.height, bar.width, bar.height) } : { dock: where });
        this.refresh();
      },
      cancel: () => {
        this.root.classList.remove("is-moving-bar");
        this.refresh();
      },
    });
    const pages = iconButton(this.pageBar, this.tips, "grip", "Move page bar", () => {}, { desc: "Drag up or down: the page bar sits above or below the pages." });
    pages.classList.add("iw-grip");
    this.pageBar.prepend(pages);
    pages.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      this.host.setPrefs({ pageBar: e.key === "ArrowUp" ? "top" : "bottom" });
      this.refresh();
      pages.focus();
    });
    const half = (top: number) => (top + this.pageBar.offsetHeight / 2 < this.root.clientHeight / 2 ? "top" : "bottom");
    dragBar(pages, {
      area: () => this.root,
      bar: this.pageBar,
      hover: (_, __, top) => {
        this.closePanel();
        this.root.dataset.pagebar = half(top);
      },
      drop: (_, __, top) => {
        this.host.setPrefs({ pageBar: half(top) });
        this.refresh();
      },
      cancel: () => this.refresh(),
    });
  }

  /** A one-tap action in the status corner, for a few seconds (e.g. quote a highlight). */
  offer(label: string, run: () => void, ms = 8000) {
    this.offered?.remove();
    clearTimeout(this.offerTimer);
    const b = el(this.doc, "button", "iw-offer", this.status.parentElement!);
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", () => {
      b.remove();
      run();
    });
    this.offered = b;
    this.offerTimer = window.setTimeout(() => b.remove(), ms);
  }

  private recPill?: HTMLButtonElement;

  /** The recording pill: elapsed time, tap to stop. `undefined` removes it. */
  setRecording(ms: number | undefined, stop?: () => void) {
    if (ms === undefined) {
      this.recPill?.remove();
      this.recPill = undefined;
      return;
    }
    if (!this.recPill && stop) {
      const b = el(this.doc, "button", "iw-offer iw-rec", this.status.parentElement!);
      b.type = "button";
      b.addEventListener("click", stop);
      this.recPill = b;
    }
    if (!this.recPill) return;
    const s = Math.floor(ms / 1000);
    this.recPill.textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} · Stop recording`;
  }

  /** The page count in the page bar: the page in view, of how many. */
  setPage(index: number, count: number) {
    const text = `${index + 1} / ${count}`;
    if (this.counter.textContent === text) return;
    this.counter.textContent = text;
    this.counter.setAttribute("aria-label", `Page ${index + 1} of ${count}`);
  }

  /** A short pulse on the counter and the Insert button, when a page was added. */
  pagePulse() {
    for (const node of [this.counter, this.buttons.get("insert")!]) {
      node.classList.remove("is-pulse");
      void node.offsetWidth;
      node.classList.add("is-pulse");
    }
  }

  /** The side button is down: the eraser shows as the tool until it lets go (Samsung Notes does the same). */
  setButtonHeld(held: boolean) {
    this.iwHeld = held;
    this.showSignal();
  }

  /** The button was let go mid-scrub: the next touch still erases, so the eraser stays lit until it would not. */
  setErasingMore(on: boolean) {
    if (this.iwMore === on) return;
    this.iwMore = on;
    this.showSignal();
  }

  private iwHeld = false;
  private iwMore = false;

  private showSignal() {
    this.signal.textContent = this.iwHeld ? "Button held · Eraser" : this.iwMore ? "Still erasing" : "";
    this.signal.classList.toggle("is-on", this.iwHeld || this.iwMore);
    this.markTool();
  }

  private markTool() {
    const p = this.host.prefs();
    const held = this.iwHeld || this.iwMore;
    const shown = held && this.host.input().barrel === "hold" ? "eraser" : p.tool;
    for (const t of TOOL_NAMES) {
      const b = this.buttons.get(`tool-${t}`)!;
      b.classList.toggle("is-active", shown === t);
      b.classList.toggle("is-held", held && shown === t && p.tool !== t);
      b.setAttribute("aria-pressed", String(shown === t));
    }
  }

  private pickTool(t: ToolName) {
    const p = this.host.prefs();
    if (p.tool === t) return this.panel?.dataset.tool === t ? this.closePanel() : this.openToolOptions(t);
    this.host.setPrefs({ tool: t });
    this.closePanel();
    this.refresh();
  }

  private ink(style: "pen" | "highlighter") {
    return this.host.prefs()[style];
  }

  /** Set the pen or highlighter style; remember colours as recent. */
  private setStyle(target: "pen" | "highlighter", patch: Partial<Style>) {
    const p = this.host.prefs();
    const next: Style = { ...p[target], ...patch };
    if (next.dash === "solid") delete next.dash;
    if (next.opacity !== undefined && Math.abs(next.opacity - strokeOpacity({ pen: next.pen })) < 1e-9) delete next.opacity;
    const extra: Partial<EditorPrefs> = patch.color ? { recent: remember(p.recent, patch.color) } : {};
    this.host.setPrefs({ [target]: next, ...extra });
  }

  refresh() {
    const p = this.host.prefs();
    this.root.dataset.dock = p.dock;
    this.root.dataset.pagebar = p.pageBar;
    // The status corner sits over the pages, not in the bar: a floating bar
    // would otherwise carry it along and cover its own buttons.
    const info = this.status.parentElement!, work = this.el.parentElement;
    if (work && info.parentElement !== work) work.append(info);
    this.el.style.left = p.dock === "float" ? `${p.floatAt.x * 100}%` : "";
    this.el.style.top = p.dock === "float" ? `${p.floatAt.y * 100}%` : "";
    this.el.setAttribute("aria-orientation", p.dock === "left" || p.dock === "right" ? "vertical" : "horizontal");
    // Edit toolbar's order; a put-away tool still shows while it is the one in use.
    for (const item of p.toolOrder) {
      const b = this.barButton(item);
      this.toolRow.append(b);
      b.hidden = p.hiddenTools.includes(item) && p.tool !== item;
    }
    this.markTool();
    const reading = !!this.host.reading?.active();
    this.root.classList.toggle("is-reading", reading);
    const book = this.buttons.get("reading");
    if (book) {
      book.classList.toggle("is-on", reading);
      book.setAttribute("aria-pressed", String(reading));
    }
    // Like Samsung's strip, the pen and highlighter show the nib in use, their
    // bodies in its colour; the laser is a pointer with its red light.
    for (const t of ["pen", "highlighter"] as const) {
      const c = p[t].color;
      const b = this.buttons.get(`tool-${t}`)!;
      b.style.setProperty("--tool-ink", c === "auto" ? "var(--iw-chrome-text)" : c);
      this.glyph(b, p[t].pen);
    }
    this.glyph(this.buttons.get("tool-laser")!, "laser");
    const look = p.restyle.color;
    this.buttons.get("tool-restyle")!.style.setProperty("--tool-ink", look === "auto" ? "var(--iw-chrome-text)" : look);
    const shapes = this.buttons.get("shapes")!;
    shapes.classList.toggle("is-on", p.autoShape);
    shapes.setAttribute("aria-pressed", String(p.autoShape));
    const lock = this.buttons.get("lock")!;
    lock.hidden = !p.lockCanvas;
    lock.classList.toggle("is-on", p.lockCanvas);
    const full = this.buttons.get("fullscreen");
    if (full && this.host.fullscreen) {
      const on = this.host.fullscreen.active();
      full.setAttribute("aria-pressed", String(on));
      full.classList.toggle("is-on", on);
      const want = on ? "fullscreen-exit" : "fullscreen";
      const old = full.querySelector("svg.iw-icon") as SVGSVGElement | null;
      if (old?.dataset.name !== want) {
        const next = icon(this.doc, want);
        next.dataset.name = want;
        old ? old.replaceWith(next) : full.prepend(next);
      }
    }
    this.buttons.get("undo")!.disabled = !this.host.canUndo();
    this.buttons.get("redo")!.disabled = !this.host.canRedo();
    this.renderQuick(p);
  }

  /** Swap a tool button's icon for a nib glyph, only when the nib changed. */
  private glyph(b: HTMLButtonElement, kind: Pen | "laser") {
    const old = b.querySelector("svg.iw-icon") as SVGSVGElement | null;
    if (old?.dataset.glyph === kind) return;
    const next = toolGlyph(this.doc, kind);
    if (old) old.replaceWith(next);
    else b.prepend(next);
  }

  /** Favourites, three colours and the size, for the pen or highlighter in use. */
  private renderQuick(p: EditorPrefs) {
    const row = this.quickRow;
    row.replaceChildren();
    // Always shown, as on Samsung's strip, so switching tools never shifts
    // the buttons. With a non-ink tool they show the pen; a tap picks the pen.
    const target = p.tool === "highlighter" ? "highlighter" : "pen";
    const use = () => {
      if (this.host.prefs().tool !== target) this.host.setPrefs({ tool: target });
    };
    const style = p[target];
    for (const [i, fav] of p.favourites.entries()) {
      if (isHighlighter(fav.pen) !== (target === "highlighter")) continue;
      const b = this.chip(row, fav, `Favourite ${i + 1}`);
      b.classList.toggle("is-active", sameLook(fav, style));
      b.addEventListener("click", () => {
        use();
        this.host.setPrefs({ [target]: { ...fav } });
        this.refresh();
      });
    }
    // Three colours, as on Samsung's strip: the one in use and the latest
    // others, in a fixed order so a tap never moves the dot under the pen.
    const base = target === "highlighter" ? HIGHLIGHTS : p.palette;
    const fits = (c: Colour) => (target === "highlighter") === HIGHLIGHTS.includes(c);
    const colours = [...new Set([...p.recent.filter(fits), ...base])].slice(0, 3);
    if (!colours.includes(style.color)) colours[colours.length - 1] = style.color;
    colours.sort((a, b) => base.indexOf(a) - base.indexOf(b));
    for (const c of colours) {
      const b = this.swatch(row, c, style.color === c);
      this.tips.attach(b, c === "auto" ? "Ink colour" : `Colour ${c}`, "Tap to write in this colour. Tap the pen again for every colour.");
      b.addEventListener("click", () => {
        use();
        this.setStyle(target, { color: c });
        this.refresh();
      });
    }
    // One line showing the size, as on Samsung's strip; it opens the card,
    // whose first control is the size slider.
    const size = el(this.doc, "button", "iw-width", row);
    size.type = "button";
    el(this.doc, "span", "iw-sr", size, "Size");
    const [lo, hi] = target === "pen" ? [0.6, 12] : [6, 60];
    const bar = el(this.doc, "span", "iw-width-bar", size);
    bar.style.height = `${(2 + ((style.width - lo) / (hi - lo)) * 8).toFixed(1)}px`;
    this.tips.attach(size, "Size", "Tap for size, opacity, line and colours.");
    size.addEventListener("click", () => {
      use();
      this.refresh();
      if (this.panel?.dataset.tool === target) this.closePanel();
      else this.openToolOptions(target);
    });
  }

  private swatch(parent: HTMLElement, c: Colour, active: boolean) {
    const b = el(this.doc, "button", "iw-swatch" + (c === "auto" ? " is-auto" : "") + (active ? " is-active" : ""), parent);
    b.type = "button";
    b.style.setProperty("--swatch", c === "auto" ? "var(--iw-ink)" : c);
    b.setAttribute("aria-label", c === "auto" ? "Ink colour (follows theme)" : `Colour ${c}`);
    b.setAttribute("aria-pressed", String(active));
    return b;
  }

  /** A small canvas showing a style, used for favourites and nib cards. */
  private chip(parent: HTMLElement, style: Style, label: string, cls = "iw-chip") {
    const b = el(this.doc, "button", cls, parent);
    b.type = "button";
    b.setAttribute("aria-label", label);
    const c = el(this.doc, "canvas", "", b);
    requestAnimationFrame(() => paintSample(c, style, this.host.ink()));
    return b;
  }

  // --- panels ------------------------------------------------------------------

  /**
   * A dark card. Its head holds the title (or, for pens, only icons, as in
   * Samsung's pen card), any actions, and a close button in a grey circle.
   */
  private openPanel(anchor: HTMLElement, title: string, tool?: string, actions?: (head: HTMLElement) => void, quiet = false) {
    this.closePanel();
    const panel = el(this.doc, "div", "iw-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", title);
    if (tool) panel.dataset.tool = tool;
    const head = el(this.doc, "div", "iw-panel-head" + (quiet ? " is-quiet" : ""), panel);
    if (quiet) actions?.(head);
    el(this.doc, "div", "iw-panel-title", head, quiet ? "" : title);
    if (!quiet) actions?.(head);
    iconButton(head, undefined, "x", "Close", () => this.closePanel(), { cls: "iw-close" });
    for (const type of ["pointerdown", "pointermove", "touchmove", "wheel"]) panel.addEventListener(type, (e) => e.stopPropagation());
    // Mount on the editor, not the bar: the bar scrolls on narrow screens
    // and would clip an absolutely positioned child.
    this.root.appendChild(panel);
    this.place(panel, anchor);
    this.panel = panel;
    return panel;
  }

  /** Put the panel next to the bar on whichever side it is docked. */
  private place(panel: HTMLElement, anchor: HTMLElement) {
    // Page bar panels drop down from the header, whatever side the tools are on.
    const inHeader = this.pageBar.contains(anchor);
    const a = anchor.getBoundingClientRect(),
      bar = (inHeader ? this.pageBar : this.el).getBoundingClientRect(),
      box = this.root.getBoundingClientRect();
    // A bar in the lower half (page bar at the bottom, a low floating
    // toolbar) opens its panels upwards.
    const low = bar.top + bar.height / 2 > box.top + box.height / 2;
    const docked = inHeader ? "top" : this.host.prefs().dock;
    const dock = docked === "float" || inHeader ? (low ? "bottom" : "top") : docked;
    const w = Math.min(312, box.width - 8);
    panel.style.width = `${w}px`;
    panel.style.maxHeight = `${Math.max(160, box.height - 16)}px`;
    const along = (start: number, size: number, limit: number) => Math.max(4, Math.min(start, limit - size - 4));
    if (dock === "top" || dock === "bottom") {
      panel.style.left = `${along(a.left - box.left, w, box.width)}px`;
      if (dock === "top") panel.style.top = `${bar.bottom - box.top + 4}px`;
      else panel.style.bottom = `${box.bottom - bar.top + 4}px`;
      if (dock === "bottom") panel.style.maxHeight = `${Math.max(160, bar.top - box.top - 12)}px`;
    } else {
      panel.style.top = `${along(a.top - box.top, Math.min(560, box.height - 8), box.height)}px`;
      if (dock === "left") panel.style.left = `${bar.right - box.left + 4}px`;
      else panel.style.right = `${box.right - bar.left + 4}px`;
    }
  }

  get panelOpen() {
    return !!this.panel;
  }

  closePanel() {
    this.tips.hide();
    // Removing the focused button would drop focus to the page body, and
    // keyboard shortcuts (undo, paste) would stop reaching the editor.
    const hadFocus = !!this.panel?.contains(this.doc.activeElement);
    this.panel?.remove();
    if (hadFocus) this.root.focus({ preventScroll: true });
    this.panel = undefined;
  }

  private openToolOptions(t: ToolName) {
    const anchor = this.buttons.get(`tool-${t}`)!;
    if (t === "pen") return this.openPen(anchor);
    if (t === "highlighter") return this.openHighlighter(anchor);
    if (t === "restyle") return this.openChangeStyle(anchor);
    const p = this.host.prefs();
    if (t === "eraser") {
      const panel = this.openPanel(anchor, "Handwriting eraser", t);
      const set = (e: Partial<EditorPrefs["eraser"]>) => this.host.setPrefs({ eraser: { ...this.host.prefs().eraser, ...e } });
      radioRows(panel, "", [["whole", "Stroke eraser", "trail"], ["area", "Area eraser", "eraser"]], p.eraser.whole ? "whole" : "area", (v) => set({ whole: v === "whole" }));
      slider(panel, "Eraser size", 4, 60, 1, p.eraser.size, (size) => set({ size }), (v) => `${v}`);
      toggle(panel, "Erase highlighter only", p.eraser.highlightsOnly, (highlightsOnly) => set({ highlightsOnly }));
      el(this.doc, "hr", "iw-dotted", panel);
      iconButton(panel, this.tips, "trash", "Erase all handwriting", () => {
        this.host.eraseAll();
        this.closePanel();
      }, { text: "Erase all handwriting", desc: "Clears the ink on this page. Pictures and PDF pages stay. Undo brings it back.", cls: "iw-wide iw-danger" });
      return;
    }
    const panel = this.openPanel(anchor, t === "lasso" ? "Selection mode" : TOOLS[t].label, t);
    if (t === "lasso") {
      radioRows(panel, "", [["free", "Lasso", "lasso"], ["rect", "Rectangle", "rect"]], p.lassoRect ? "rect" : "free", (v) => this.host.setPrefs({ lassoRect: v === "rect" }));
      toggle(panel, "Include partially selected objects", p.lassoPartial, (lassoPartial) => this.host.setPrefs({ lassoPartial }), "Off: only ink fully inside the loop.");
      iconButton(panel, this.tips, "paste", "Paste", () => {
        this.host.paste();
        this.closePanel();
      }, { text: "Paste", desc: "Paste copied ink into the middle of the view.", cls: "iw-wide" });
    }
    if (t === "laser") {
      const set = (l: Partial<EditorPrefs["laser"]>) => this.host.setPrefs({ laser: { ...this.host.prefs().laser, ...l } });
      this.pills(panel, "Pointer", [["trail", "Trail", "trail"], ["dot", "Dot", "dot"]], p.laser.trail ? "trail" : "dot", (v) => set({ trail: v === "trail" }));
      radioRows(panel, "", [["rainbow", "Rainbow"], ["single", "Single colour"]], p.laser.rainbow ? "rainbow" : "single", (v) => {
        set({ rainbow: v === "rainbow" });
        this.openToolOptions("laser");
      });
      if (p.laser.rainbow) return;
      const row = el(this.doc, "div", "iw-colours", panel);
      for (const c of ["#e5484d", "#30a46c", "#0090ff", "#f76b15", "#8e4ec6"] as Colour[]) {
        const b = this.swatch(row, c, p.laser.color === c);
        b.addEventListener("click", () => {
          set({ color: c, rainbow: false });
          this.openToolOptions("laser");
        });
      }
    }
  }

  /** Samsung's pen card: upright pens, size and opacity, line, straighten, colours. */
  private openPen(anchor: HTMLElement) {
    const p = this.host.prefs();
    const panel = this.openPanel(anchor, "Pen", "pen", (head) => this.favouriteStar(head, "pen", anchor), true);
    const style = p.pen;
    const ink = style.color === "auto" ? this.host.ink() : style.color;
    this.nibCards(panel, "pen", NIBS, style.pen, ink, anchor);
    this.favouriteRow(panel, "pen", anchor);
    this.styleControls(panel, "pen");
    toggle(panel, "Straighten lines", p.straighten, (straighten) => this.host.setPrefs({ straighten }));
    toggle(panel, "Hold to draw shapes", p.holdToShape, (holdToShape) => {
      this.host.setPrefs({ holdToShape });
      this.refresh();
    }, "Pause at the end of a stroke to snap it.");
    this.colourPicker(panel, "pen", anchor);
  }

  private openHighlighter(anchor: HTMLElement) {
    const p = this.host.prefs();
    const panel = this.openPanel(anchor, "Highlighter", "highlighter", (head) => this.favouriteStar(head, "highlighter", anchor), true);
    const ink = p.highlighter.color === "auto" ? this.host.ink() : p.highlighter.color;
    this.nibCards(panel, "highlighter", HIGHLIGHTER_NIBS, p.highlighter.pen, ink, anchor);
    this.favouriteRow(panel, "highlighter", anchor);
    this.styleControls(panel, "highlighter");
    choice(panel, "Lines", [["auto", "Auto"], ["straight", "Always straight"], ["free", "Freehand"]] as [HighlightMode, string][], p.highlightMode, (highlightMode) => this.host.setPrefs({ highlightMode }));
    el(this.doc, "p", "iw-help", panel, "Tap inside a closed shape to shade it.");
    toggle(panel, "Adjust thickness to text", p.highlightFit, (highlightFit) => this.host.setPrefs({ highlightFit }));
    this.colourPicker(panel, "highlighter", anchor);
  }

  /** The row of drawn nibs: tap one to write with it. The chosen one wears a preview. */
  private nibCards(panel: HTMLElement, target: "pen" | "highlighter", list: [Pen, string][], current: Pen, ink: string, anchor: HTMLElement) {
    const nibs = el(this.doc, "div", "iw-nibs", panel);
    nibs.setAttribute("role", "radiogroup");
    nibs.setAttribute("aria-label", target === "pen" ? "Pen type" : "Highlighter tip");
    for (const [pen, label] of list) {
      const on = current === pen;
      const card = el(this.doc, "button", "iw-nib" + (on ? " is-active" : ""), nibs);
      card.type = "button";
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(on));
      card.appendChild(penArt(this.doc, pen, ink));
      if (on) card.appendChild(target === "pen" ? this.preview(ink) : this.preview(ink, 7, 0.45));
      el(this.doc, "span", "iw-sr", card, label);
      this.tips.attach(card, label);
      card.addEventListener("click", () => {
        this.setStyle(target, { pen, opacity: undefined });
        this.reopen(target, anchor);
        this.refresh();
      });
    }
  }

  private reopen(target: "pen" | "highlighter", anchor: HTMLElement) {
    return target === "pen" ? this.openPen(anchor) : this.openHighlighter(anchor);
  }

  /** Size and opacity sliders, and for pens the line pills. */
  private styleControls(panel: HTMLElement, target: "pen" | "highlighter") {
    const style = this.ink(target);
    const live = (patch: Partial<Style>) => {
      this.setStyle(target, patch);
      this.refresh();
    };
    const [min, max, step] = target === "pen" ? [0.6, 12, 0.1] : [6, 60, 1];
    slider(panel, "Width", min, max, step, style.width, (width) => live({ width }), (v) => v.toFixed(target === "pen" ? 1 : 0));
    const opacity = slider(panel, "Opacity", 10, 100, 5, Math.round(strokeOpacity(style) * 100), (v) => live({ opacity: v / 100 }), String, "iw-opacity");
    const swatch = style.color === "auto" ? this.host.ink() : style.color;
    opacity.parentElement!.style.setProperty("--swatch", swatch);
    // The thumb is filled with the colour, so its number must contrast.
    opacity.parentElement!.style.setProperty("--swatch-text", isLight(this.doc, swatch) ? "#1c1c1e" : "#ffffff");
    if (target === "pen") this.linePills(panel, style.dash ?? "solid", (dash) => live({ dash }));
  }

  /** Solid, dashed and dotted as drawn samples, a radio group. */
  private linePills(panel: HTMLElement, value: Dash, set: (d: Dash) => void) {
    const ns = "http://www.w3.org/2000/svg";
    const row = el(this.doc, "div", "iw-lines", panel);
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", "Line");
    const dashes: Record<Dash, string> = { solid: "", dashed: "6 4", dotted: "0.1 4" };
    for (const d of DASHES) {
      const b = el(this.doc, "button", d === value ? "is-active" : "", row);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(d === value));
      const svg = this.doc.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 32 8");
      svg.setAttribute("aria-hidden", "true");
      const line = this.doc.createElementNS(ns, "line");
      for (const [k, v] of [["x1", "3"], ["y1", "4"], ["x2", "29"], ["y2", "4"], ["stroke-dasharray", dashes[d]]]) if (v) line.setAttribute(k, v);
      svg.appendChild(line);
      b.appendChild(svg);
      el(this.doc, "span", "iw-sr", b, d[0].toUpperCase() + d.slice(1));
      b.addEventListener("click", () => {
        for (const o of Array.from(row.children)) {
          o.classList.toggle("is-active", o === b);
          o.setAttribute("aria-checked", String(o === b));
        }
        set(d);
      });
    }
  }

  /** A dark bubble over the chosen pen with a sample squiggle in its ink. */
  private preview(ink: string, width = 2.2, opacity = 1) {
    const ns = "http://www.w3.org/2000/svg";
    const bubble = el(this.doc, "span", "iw-preview");
    const svg = this.doc.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 40 24");
    svg.setAttribute("aria-hidden", "true");
    const path = this.doc.createElementNS(ns, "path");
    path.setAttribute("d", "M5 17c5-1 7-10 11-10s1 11 6 11 6-12 13-9");
    path.style.stroke = ink;
    path.style.strokeWidth = String(width);
    path.style.opacity = String(opacity);
    svg.appendChild(path);
    bubble.appendChild(svg);
    return bubble;
  }

  /** Big icon pills in a row, one chosen (Samsung's laser and line styles). */
  private pills<T extends string>(panel: HTMLElement, label: string, options: [T, string, string][], value: T, set: (v: T) => void) {
    const row = el(this.doc, "div", "iw-lines", panel);
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", label);
    for (const [v, text, iconName] of options) {
      const b = el(this.doc, "button", v === value ? "is-active" : "", row);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(v === value));
      b.appendChild(icon(this.doc, iconName));
      el(this.doc, "span", "iw-sr", b, text);
      b.addEventListener("click", () => {
        for (const o of Array.from(row.children)) {
          o.classList.toggle("is-active", o === b);
          o.setAttribute("aria-checked", String(o === b));
        }
        set(v);
      });
    }
  }

  /** The star in a panel head: orange when this pen is a favourite; tap to add or remove it. */
  private favouriteStar(head: HTMLElement, target: "pen" | "highlighter", anchor: HTMLElement) {
    const now = this.host.prefs();
    const saved = now.favourites.some((f) => sameLook(f, now[target]));
    if (!saved && now.favourites.length >= 8) return;
    const star = iconButton(head, this.tips, "star", saved ? "Remove from favourites" : "Save as favourite", () => {
      const p = this.host.prefs();
      const favourites = saved ? p.favourites.filter((f) => !sameLook(f, p[target])) : [...p.favourites, { ...p[target] }];
      this.host.setPrefs({ favourites });
      this.refresh();
      this.reopen(target, anchor);
    }, { desc: "Favourites sit on the toolbar, one tap away, like a pen case. Up to eight." });
    star.classList.toggle("is-on", saved);
    star.setAttribute("aria-pressed", String(saved));
  }

  private favouriteRow(panel: HTMLElement, target: "pen" | "highlighter", anchor: HTMLElement) {
    const list = this.host.prefs().favourites;
    const mine = [...list.entries()].filter(([, f]) => isHighlighter(f.pen) === (target === "highlighter"));
    if (!mine.length) return;
    const favs = el(this.doc, "div", "iw-favs", panel);
    for (const [i, f] of mine) {
      const chip = this.chip(favs, f, `Use favourite ${i + 1}`);
      chip.classList.toggle("is-active", sameLook(f, this.ink(target)));
      chip.addEventListener("click", () => {
        this.host.setPrefs({ [target]: { ...f } });
        this.refresh();
        this.reopen(target, anchor);
      });
      chip.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        this.host.setPrefs({ favourites: list.filter((_, j) => j !== i) });
        this.reopen(target, anchor);
      });
    }
  }

  /** Colour dots in pages (swipe-free: tap the page dots), an eyedropper and a custom colour. */
  private colourPicker(panel: HTMLElement, target: "pen" | "highlighter", anchor: HTMLElement) {
    const p = this.host.prefs();
    const current = p[target].color;
    const reopen = () => this.reopen(target, anchor);
    const set = (c: Colour) => {
      this.setStyle(target, { color: c });
      this.refresh();
      reopen();
    };
    const wrap = el(this.doc, "div", "iw-palette", panel);
    // Samsung's first page dot is a clock: the colours used last.
    const fits = (c: Colour) => (target === "highlighter") === HIGHLIGHTS.includes(c);
    const recent = p.recent.filter(fits).slice(0, 8);
    const pages = [
      ...(recent.length ? [{ name: "Recent", colours: recent }] : []),
      ...(target === "highlighter" ? [{ name: "Mine", colours: HIGHLIGHTS }, ...PALETTE_PAGES.slice(1)] : [{ name: "Mine", colours: p.palette }, ...PALETTE_PAGES]),
    ];
    const first = Math.max(0, pages.findIndex((pg) => pg.name === this.palettePage));
    const body = el(this.doc, "div", "iw-palette-body", wrap);
    // Every page side by side in one strip: swipe it, or tap a dot.
    const strip = el(this.doc, "div", "iw-palette-pages", body);
    strip.setAttribute("aria-label", "Colours (swipe for more)");
    for (const pg of pages) {
      const grid = el(this.doc, "div", "iw-colours iw-palette-page", strip);
      grid.setAttribute("aria-label", `${pg.name} colours`);
      for (const c of pg.colours) this.swatch(grid, c, c === current).addEventListener("click", () => set(c));
    }
    const tools = el(this.doc, "div", "iw-palette-tools", body);
    iconButton(tools, this.tips, "pipette", "Pick colour from ink", () => {
      this.closePanel();
      void this.host.pickColour().then((c) => {
        if (!c) return;
        this.setStyle(target, { color: c });
        this.refresh();
      });
    }, { desc: "Then tap any ink on the page to use its colour.", cls: "iw-mini" });
    const custom = el(this.doc, "button", "iw-custom", tools);
    custom.type = "button";
    el(this.doc, "span", "iw-sr", custom, "Custom colour");
    this.tips.attach(custom, "Custom colour", "Any colour: drag on the spectrum or type its hex code.");
    custom.addEventListener("click", () => {
      wrap.replaceChildren();
      const editor = colourEditor(wrap, current === "auto" ? this.host.ink() : current, {
        onDone: (hex) => {
          const c = hex as Colour;
          if (target === "pen") {
            const mine = this.host.prefs().palette;
            if (!mine.includes(c)) this.host.setPrefs({ palette: [...mine, c].slice(-12) });
            this.palettePage = "Mine";
          }
          set(c);
        },
        onCancel: reopen,
      });
      editor.el.scrollIntoView?.({ block: "nearest" });
    });
    const dots = el(this.doc, "div", "iw-dots", wrap);
    dots.setAttribute("role", "tablist");
    dots.setAttribute("aria-label", "Colour pages");
    const dotButtons = pages.map((pg, i) => {
      const b = el(this.doc, "button", "", dots);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-label", `${pg.name} colours`);
      if (pg.name === "Recent") {
        b.classList.add("iw-recent");
        b.appendChild(icon(this.doc, "clock"));
      }
      b.addEventListener("click", () => strip.scrollTo({ left: i * strip.clientWidth, behavior: "smooth" }));
      return b;
    });
    const show = (i: number) => {
      dotButtons.forEach((b, k) => {
        b.classList.toggle("is-active", k === i);
        b.setAttribute("aria-selected", String(k === i));
      });
      this.palettePage = pages[i].name;
    };
    const pageAt = () => Math.min(pages.length - 1, Math.max(0, Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth))));
    strip.addEventListener("scroll", () => show(pageAt()), { passive: true });
    swipeScroll(strip);
    show(first);
    // The panel is laid out now: open on the page last used, without animating.
    strip.scrollLeft = first * strip.clientWidth;
  }

  private barButton(item: BarItem) {
    return this.buttons.get(item === "shapes" ? "shapes" : `tool-${item}`)!;
  }

  private barLabel(item: BarItem) {
    return item === "shapes" ? "Auto-fix shapes" : TOOLS[item].label;
  }

  /**
   * Samsung's custom toolbar: the toolbar's items in one tray and the put-away
   * ones in another. Drag a tool to place it, tap to move it across, or use
   * the arrow keys to shift it along.
   */
  private openEditBar() {
    const p = this.host.prefs();
    const panel = this.openPanel(this.buttons.get("edit-bar")!, "Edit toolbar");
    panel.classList.add("iw-wide-panel");
    const zones: Record<"bar" | "more", HTMLElement> = { bar: el(this.doc, "div"), more: el(this.doc, "div") };
    const place = (item: BarItem, zone: "bar" | "more", index: number) => {
      const cur = this.host.prefs();
      this.host.setPrefs(arrangeTool(cur.toolOrder, cur.hiddenTools, item, zone, index));
      this.refresh();
      this.openEditBar();
      this.panel?.querySelector<HTMLElement>(`[data-item="${item}"]`)?.focus();
    };
    for (const zone of ["bar", "more"] as const) {
      el(this.doc, "div", "iw-section", panel, zone === "bar" ? "In the toolbar" : "More tools");
      const tray = (zones[zone] = el(this.doc, "div", "iw-tray", panel));
      tray.dataset.zone = zone;
      tray.setAttribute("role", "list");
      tray.setAttribute("aria-label", zone === "bar" ? "In the toolbar" : "More tools");
      const items = p.toolOrder.filter((t) => (zone === "more") === p.hiddenTools.includes(t));
      if (!items.length) el(this.doc, "span", "iw-help", tray, zone === "more" ? "Drag tools here to put them away." : "");
      items.forEach((item, index) => {
        const chip = el(this.doc, "button", "iw-tray-item", tray);
        chip.type = "button";
        chip.dataset.item = item;
        chip.setAttribute("role", "listitem");
        chip.appendChild(icon(this.doc, item));
        el(this.doc, "span", "", chip, this.barLabel(item));
        const locked = item === "pen";
        chip.setAttribute("aria-description", locked ? "The pen stays on the toolbar. Arrow keys move it along." : zone === "bar" ? "Tap to put away. Drag or use arrow keys to move." : "Tap to add to the toolbar.");
        chip.addEventListener("keydown", (e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          place(item, zone, index + (e.key === "ArrowLeft" ? -1 : 1));
        });
        let drag: { id: number; x: number; y: number; on: boolean } | undefined;
        chip.addEventListener("pointerdown", (e) => {
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
          chip.setPointerCapture?.(e.pointerId);
        });
        chip.addEventListener("pointermove", (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (!drag.on && Math.hypot(dx, dy) < 6) return;
          drag.on = true;
          chip.classList.add("is-dragging");
          chip.style.transform = `translate(${dx}px, ${dy}px)`;
          const over = this.dropSpot(zones, e.clientX, e.clientY);
          for (const z of Object.values(zones)) z.classList.toggle("is-over", z === over?.tray);
        });
        const end = (e: PointerEvent) => {
          if (!drag || e.pointerId !== drag.id) return;
          const was = drag;
          drag = undefined;
          if (!was.on) return;
          chip.classList.remove("is-dragging");
          chip.style.transform = "";
          // The drag is the gesture: the click that follows must not also move it.
          chip.addEventListener("click", (c) => c.stopImmediatePropagation(), { once: true, capture: true });
          const spot = e.type === "pointerup" ? this.dropSpot(zones, e.clientX, e.clientY, chip) : undefined;
          if (spot && !(locked && spot.zone === "more")) place(item, spot.zone, spot.index);
          else this.openEditBar();
        };
        chip.addEventListener("pointerup", end);
        chip.addEventListener("pointercancel", end);
        chip.addEventListener("click", () => {
          if (locked) return;
          place(item, zone === "bar" ? "more" : "bar", 99);
        });
      });
    }
    el(this.doc, "p", "iw-help", panel, "Tools in More tools still work from the keyboard: P pen, H highlighter, E eraser, L lasso, K laser.");
  }

  /** Which tray a drag is over, and the place among its items (reading order) it would land. */
  private dropSpot(zones: Record<"bar" | "more", HTMLElement>, x: number, y: number, dragged?: HTMLElement) {
    for (const zone of ["bar", "more"] as const) {
      const tray = zones[zone];
      const r = tray.getBoundingClientRect();
      if (x < r.left - 12 || x > r.right + 12 || y < r.top - 16 || y > r.bottom + 16) continue;
      const chips = [...tray.querySelectorAll<HTMLElement>(".iw-tray-item")].filter((c) => c !== dragged);
      let index = chips.length;
      for (let i = 0; i < chips.length; i++) {
        const c = chips[i].getBoundingClientRect();
        const sameRow = y >= c.top && y <= c.bottom;
        if (y < c.top || (sameRow && x < c.left + c.width / 2)) {
          index = i;
          break;
        }
      }
      return { zone, tray, index };
    }
    return undefined;
  }

  /** Samsung's Page template (in ⋮): the template and colour of this page or all, and the scrolling direction. */
  private openPaper() {
    const panel = this.openPanel(this.buttons.get("more")!, "Page template");
    panel.classList.add("iw-wide-panel");
    radioRows(panel, "Scrolling direction", [["vertical", "Vertical", "vertical"], ["horizontal", "Horizontal", "horizontal"]], this.host.prefs().direction, (direction) =>
      this.host.setPrefs({ direction }),
    );
    el(this.doc, "div", "iw-section", panel, "Template");
    templateGallery(panel, this.host.gallery, this.tips, "page", () => this.closePanel());
    el(this.doc, "p", "iw-help", panel, "A template keeps the ink on the page. PDF pages keep their PDF and take only the colour and pattern. Colours adjust in dark mode.");
  }

  /** New page (from Insert): the template gallery, where one tap adds the page. */
  private openAddPage() {
    const panel = this.openPanel(this.buttons.get("insert")!, "New page");
    panel.classList.add("iw-wide-panel");
    templateGallery(panel, this.host.gallery, this.tips, "add", () => this.closePanel());
    el(this.doc, "p", "iw-help", panel, "Tap a template to add the page. Pulling past the last page adds one like the page before it.");
  }

  /** Samsung's Insert menu: one labelled row per source, grouped by where it comes from. */
  private openInsert() {
    const panel = this.openPanel(this.buttons.get("insert")!, "Insert");
    const ins = this.host.insert ?? {};
    const run = (f: () => void) => () => {
      this.closePanel();
      f();
    };
    const row = (iconName: string, text: string, desc: string, f: () => void) =>
      iconButton(panel, this.tips, iconName, text, run(f), { text, desc, cls: "iw-wide iw-menu" });
    el(this.doc, "div", "iw-section", panel, "Page");
    row("plus", "New page", "Choose a template for the new page: lined, squared, Cornell, planner, music, or your own. Pulling past the last page adds one too.", () => this.openAddPage());
    const device = ins.device;
    if (device) {
      el(this.doc, "div", "iw-section", panel, "From this device");
      row("pdf", "PDF from this device", "Choose a PDF; each page becomes a notebook page you can write on. In Obsidian it is saved to your attachments folder.", () => device("pdf"));
      row("image", "Image from this device", "PNG, JPG, WebP, GIF or SVG. It lands in the middle of the page, selected, to move and size.", () => device("picture"));
      if (this.doc.defaultView?.matchMedia?.("(pointer: coarse)").matches)
        row("camera", "Camera", "Take a photo of a page, a board or a diagram and put it on the page.", () => device("camera"));
    }
    if (ins.pdf || ins.picture) el(this.doc, "div", "iw-section", panel, "From the vault");
    if (ins.pdf) row("pdf", "PDF pages from vault", "Each PDF page becomes a notebook page you can write on.", ins.pdf);
    if (ins.picture) row("image", "Picture from vault", "Any image already in your vault.", ins.picture);
    if (ins.record) {
      el(this.doc, "div", "iw-section", panel, "Sound");
      row("mic", "Voice recording", "Record a lecture or a thought while you write. It is saved to the vault and linked in the note.", ins.record);
    }
    el(this.doc, "p", "iw-help", panel, "Pictures sit beneath your ink. Select one with the lasso to move, resize or delete it. PDF pages stay fixed, and the highlighter snaps to their printed words.");
  }

  private openMore() {
    const i = this.host.input();
    const p = this.host.prefs();
    const panel = this.openPanel(this.buttons.get("more")!, "More options");
    const menu = (iconName: string, text: string, desc: string, f: () => void) =>
      iconButton(panel, this.tips, iconName, text, f, { text, desc, cls: "iw-wide iw-menu" });
    menu("paper", "Page template", "The template and colour of this page or every page, and the scrolling direction.", () => this.openPaper());
    menu("grid", "Edit toolbar", "Arrange the toolbar: drag tools in, out or along.", () => this.openEditBar());
    el(this.doc, "div", "iw-section", panel, "Pen and touch");
    choice(panel, "Side button", [["hold", "On"], ["none", "Off"]], i.barrel, (barrel) => this.host.setInput({ barrel }));
    el(this.doc, "p", "iw-help", panel, i.barrel === "none" ? "The side button does nothing." : "Hold the side button and write to erase; lift the pen to get your tool back. Or tap the page with the button held to pick up the eraser, and tap again to put it down.");
    const helper = this.host.penHelper();
    if (i.barrel !== "none" && helper !== "none")
      el(this.doc, "p", "iw-help", panel, helper === "on" ? "Pen helper is on: you can let the button go while erasing, and it erases until you lift the pen." : "Pen helper is not running (it stops when the tablet restarts). Until it is started again, keep the button held while you erase.");
    choice(panel, "Finger draws", [["auto", "Until pen"], ["always", "Always"], ["never", "Never"]], i.fingerDraws, (fingerDraws) => this.host.setInput({ fingerDraws }));
    toggle(panel, "Lock canvas", p.lockCanvas, (lockCanvas) => {
      this.host.setPrefs({ lockCanvas });
      this.refresh();
    }, "Fingers and the wheel stop scrolling and zooming, so a resting hand never moves the page. The Pages panel still jumps between pages.");
    toggle(panel, "Tap gestures", i.tapGestures, (tapGestures) => this.host.setInput({ tapGestures }), "Two-finger tap undoes, three-finger tap redoes.");
    el(this.doc, "div", "iw-section", panel, "Bars");
    choice(panel, "Toolbar", [["top", "Top"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"], ["float", "Float"]] as [Dock, string][], p.dock, (dock) => {
      this.host.setPrefs({ dock });
      this.refresh();
      this.openMore();
    });
    choice(panel, "Page bar", [["top", "Top"], ["bottom", "Bottom"]] as ["top" | "bottom", string][], p.pageBar, (pageBar) => {
      this.host.setPrefs({ pageBar });
      this.refresh();
      this.openMore();
    });
    el(this.doc, "p", "iw-help", panel, "Or drag either bar by its dotted grip. Pinch to zoom. Keys: P pen, H highlighter, E eraser, L lasso, K laser.");
    if (this.host.probe) {
      const probe = this.host.probe;
      iconButton(panel, this.tips, "pen", "Open pen probe", () => {
        this.closePanel();
        probe();
      }, { text: "Pen probe", desc: "See what your tablet reports for pressure, hover and the side button.", cls: "iw-wide" });
    }
  }

  /**
   * Samsung's "Change style" card: the pen, colour and size a swipe gives the
   * ink it crosses. Pens take the whole look; highlights take the colour.
   */
  private openChangeStyle(anchor: HTMLElement) {
    const look = this.host.prefs().restyle;
    const set = (patch: Partial<Style>) => {
      const next: Style = { ...this.host.prefs().restyle, ...patch };
      if (next.dash === "solid") delete next.dash;
      const extra: Partial<EditorPrefs> = patch.color ? { recent: remember(this.host.prefs().recent, patch.color) } : {};
      this.host.setPrefs({ restyle: next, ...extra });
      this.refresh();
    };
    const panel = this.openPanel(anchor, "Change style", "restyle");
    const ink = look.color === "auto" ? this.host.ink() : look.color;
    const nibs = el(this.doc, "div", "iw-nibs", panel);
    nibs.setAttribute("role", "radiogroup");
    nibs.setAttribute("aria-label", "Pen type");
    for (const [pen, label] of NIBS) {
      const on = look.pen === pen;
      const card = el(this.doc, "button", "iw-nib" + (on ? " is-active" : ""), nibs);
      card.type = "button";
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(on));
      card.appendChild(penArt(this.doc, pen, ink));
      el(this.doc, "span", "iw-sr", card, label);
      this.tips.attach(card, label);
      card.addEventListener("click", () => {
        set({ pen });
        this.openChangeStyle(anchor);
      });
    }
    slider(panel, "Width", 0.6, 12, 0.1, look.width, (width) => set({ width }), (v) => v.toFixed(1));
    this.linePills(panel, look.dash ?? "solid", (dash) => set({ dash }));
    const grid = el(this.doc, "div", "iw-colours", panel);
    for (const c of PALETTE_PAGES[0].colours)
      this.swatch(grid, c, c === look.color).addEventListener("click", () => {
        set({ color: c });
        this.openChangeStyle(anchor);
      });
    el(this.doc, "p", "iw-help", panel, "Swipe over handwriting, shapes or graphs to restyle them. Highlights take only the colour. To restyle a whole area at once, select it with the lasso and tap Change style.");
  }

  /** A panel for restyling selected ink, opened from the selection bar. */
  openRestyle(anchor: HTMLElement, current: Style, apply: (patch: Partial<Style>) => void) {
    const panel = this.openPanel(anchor, "Change style");
    const marks = isHighlighter(current.pen);
    const nibs = el(this.doc, "div", "iw-nibs", panel);
    nibs.setAttribute("role", "radiogroup");
    nibs.setAttribute("aria-label", "Pen type");
    const ink = current.color === "auto" ? this.host.ink() : current.color;
    for (const [pen, label] of marks ? HIGHLIGHTER_NIBS : NIBS) {
      const card = el(this.doc, "button", "iw-nib" + (current.pen === pen ? " is-active" : ""), nibs);
      card.type = "button";
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(current.pen === pen));
      card.appendChild(penArt(this.doc, pen, ink));
      el(this.doc, "span", "iw-sr", card, label);
      card.addEventListener("click", () => {
        for (const o of Array.from(nibs.children)) {
          o.classList.toggle("is-active", o === card);
          o.setAttribute("aria-checked", String(o === card));
        }
        apply({ pen });
      });
    }
    slider(panel, "Width", 0.6, marks ? 60 : 12, 0.1, current.width, (width) => apply({ width }), (v) => v.toFixed(1));
    slider(panel, "Opacity", 10, 100, 5, Math.round(strokeOpacity(current) * 100), (v) => apply({ opacity: v / 100 }), String, "iw-opacity");
    this.linePills(panel, current.dash ?? "solid", (dash) => apply({ dash }));
    const grid = el(this.doc, "div", "iw-colours", panel);
    for (const c of PALETTE_PAGES[0].colours) this.swatch(grid, c, c === current.color).addEventListener("click", () => apply({ color: c }));
  }

  destroy() {
    clearTimeout(this.offerTimer);
    this.closePanel();
    this.doc.removeEventListener("pointerdown", this.dismiss, true);
    this.el.remove();
    this.pageBar.remove();
  }
}

/**
 * True for a light colour (relative luminance over 0.5). Themes give ink as
 * hex, rgb() or hsl(); a canvas normalises any of them to #rrggbb or rgba().
 */
function isLight(doc: Document, c: string) {
  const ctx = doc.createElement("canvas").getContext("2d");
  if (!ctx) return false;
  ctx.fillStyle = c;
  const v = String(ctx.fillStyle);
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
  const rgb = /^rgba?\((\d+), (\d+), (\d+)/.exec(v);
  const parts = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : rgb ? rgb.slice(1).map(Number) : undefined;
  if (!parts) return false;
  const [r, g, b] = parts.map((x) => x / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

function sameLook(a: Style, b: Style) {
  return a.pen === b.pen && a.color === b.color && a.width === b.width && a.dash === b.dash && a.opacity === b.opacity;
}
