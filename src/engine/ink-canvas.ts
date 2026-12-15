// Composition root of the editor: input -> tools -> document -> renderer.
// No Obsidian imports: the host passes callbacks for links, saving and
// recognition.
import { repeatStep, stepBetween } from "../core/repeat";
import { clipText, duplicatePage, eraseAll, importPdf, movePage, parseClip, oneLine, pasteStrokes, placePicture, placeTex, restyle, retypeset, typesetMath, type StylePatch } from "../core/edit";
import type { Box } from "../core/geometry";
import { History } from "../core/history";
import {
  duplicate,
  findRegion,
  hasPictures,
  insertPage,
  link,
  recolor,
  regionBox,
  removePage,
  removeStrokes,
  replacePage,
  selectIn,
  selectionBox,
  unlink,
} from "../core/notebook";
import { addTocEntry, contentsRows, editTocRow, removeTocEntry, type PdfOutline } from "../core/toc";
import { applyTemplate, pageFromTemplate, templateFromPage, tintPage, type Template } from "../core/template";
import { appendBlock, replaceBlock, soleMath, type NoteBlock } from "../core/note-text";
import { toMarkdown, type RecognizeKind } from "../core/recognize";
import { linkAt, pdfFiles, pdfSource, placeLayer, quoteMarkdown, type TextLayer } from "../core/textbook";
import { isMark, isMath, mathTex, validTex, type Colour, type Doc, type Page, type Point, type Region, type Sample, type Stroke, type Tint } from "../core/types";
import { inkLines } from "../core/handwriting";
import { pageColours } from "./paper-colour";
import { DEFAULT_INPUT, InputMachine, bindPointer, type Action, type InputEvent, type InputPrefs, type PointerKind, type RawPoint } from "./input";
import { PagesPanel } from "./pages";
import { Pictures, type PictureLoader } from "./pictures";
import { MathLayer, mathBox, type MathTypesetter } from "./maths";
import { LASER_FADE_MS, ROTATE_OFFSET, Renderer, paintPage } from "./renderer";
import { clearSlot } from "./dock";
import type { PenHelper } from "./pen-helper";
import { Toolbar } from "./toolbar";
import type { GalleryHost, TemplateStore } from "./templates";
import { openGuide } from "./guide";
import { NotePanel } from "./note-panel";
import {
  DEFAULT_PREFS,
  EraserTool,
  LaserTool,
  RestyleTool,
  LassoTool,
  PenTool,
  type EditorPrefs,
  type Selection,
  type Tool,
  type ToolHost,
} from "./tools";
import { el, iconButton } from "./ui";
import { clampView, fitWidth, pageAt, refit, toDoc, zoomAt, type View } from "./viewport";

export type InkCanvasOptions = {
  prefs?: EditorPrefs;
  input?: InputPrefs;
  onPrefs?(prefs: EditorPrefs, input: InputPrefs): void;
  /** Called after every committed edit (end of a gesture, undo, page change). */
  onChange?(doc: Doc): void;
  /** Ask the user for a note to link; resolve to wiki-link text or undefined. */
  pickLink?(): Promise<string | undefined>;
  openLink?(target: string): void;
  copyBlockLink?(regionId: string): void;
  probe?(): void;
  /** A pen was used before, so fingers navigate from the first touch. */
  penSeen?: boolean;
  /** Called once, the first time this editor sees a pen. */
  onPenSeen?(): void;
  /** Read handwriting in a PNG (base64) as text or LaTeX. */
  /** Read the selected ink: a picture of it and its strokes grouped into lines. `by` names who read it. */
  recognize?(input: { png: string; lines: Point[][][] }, kind: RecognizeKind): Promise<{ text: string; by: string }>;
  /** The note's own text (its Markdown, shown above the pages) was changed here: keep it. Without this there is no note text. */
  onNote?(body: string): void;
  /** Render Markdown (maths included) into an element, as the note would show it. */
  renderMarkdown?(markdown: string, into: HTMLElement): void;
  /** Typeset LaTeX (display style) into an element, for maths placed on a page. */
  typesetMath?: MathTypesetter;
  /** Load a picture on a page (an image file or one PDF page) by its link text. */
  loadPicture?: PictureLoader;
  /** Ask for an image in the vault: its link text and natural size. */
  pickPicture?(): Promise<{ src: string; w: number; h: number } | undefined>;
  /** Ask for a PDF in the vault: its link text and each page's size. */
  pickPdf?(): Promise<{ file: string; sizes: { w: number; h: number }[] } | undefined>;
  /**
   * Keep a file chosen on this device (or just photographed) where
   * loadPicture can find it, and describe it as a picture or a PDF.
   */
  importFile?(file: File): Promise<Imported | undefined>;
  /** Start recording from the microphone; the handle stops and keeps it. */
  record?(): Promise<{ stop(): Promise<void>; cancel(): void } | undefined>;
  /** The printed text and links of one PDF page, in fractions of the page. */
  loadText?(src: string): Promise<TextLayer | undefined>;
  /** Open a web link from a PDF. */
  openUrl?(url: string): void;
  /** A PDF's table of contents, with 1-based page numbers. */
  outline?(file: string): Promise<{ title: string; page: number; depth: number }[]>;
  /** The person's own page templates. */
  templates?: TemplateStore;
  /** Hide the host's chrome around the notebook (Samsung Notes' full screen). */
  fullscreen?: { active(): boolean; toggle(): void };
  /** The tablet's pen helper, which sees button-held strokes to their end. */
  penHelper?: PenHelper;
};

export type Imported =
  | { kind: "picture"; src: string; w: number; h: number }
  | { kind: "pdf"; file: string; sizes: { w: number; h: number }[] };

type Snapshot = { doc: Doc; note: string };
type Gesture = { page: number; before: Doc; start: number; kind: PointerKind; tool: Tool };

/** Pull this far (CSS px) past the last page to add one. */
const PULL_TO_ADD = 110;
/** Last copied ink, for when the system clipboard cannot be read. */
let lastClip = "";

export class InkCanvas implements ToolHost {
  readonly el: HTMLDivElement;
  readonly renderer: Renderer;
  readonly toolbar: Toolbar;
  /** The note's own Markdown, and the panel above the pages that shows it. */
  private noteText = "";
  private notePanel!: NotePanel;
  private machine: InputMachine;
  private stage: HTMLDivElement;
  private selBar: HTMLDivElement;
  /** The last Duplicate: which shapes were copied to which, so a repeat can replay the step. */
  private iwLastCopy?: { page: number; from: string[]; to: string[] };
  /** The tool a side-button tap left, so the next tap goes back to it. */
  private iwBeforeEraser?: EditorPrefs["tool"];
  private banner: HTMLDivElement;
  private pullEl: HTMLDivElement;
  private eraseMore: HTMLDivElement;
  private eraserTimer = 0;
  private dialog?: HTMLDivElement;
  private dialogRo?: ResizeObserver;
  private pages: PagesPanel;
  readonly pictures: Pictures;
  private maths: MathLayer;
  /** Undo covers the pages and the note's text together: what went from one to the other comes back whole. */
  private history = new History<Snapshot>(200);
  private gesture?: Gesture;
  private timer = 0;
  private inertia = 0;
  private flashTimer = 0;
  private laserFrame = 0;
  private fitted = false;
  private pull = 0;
  private pullText!: HTMLSpanElement;
  private picking?: (c: Colour | undefined) => void;
  /** Edits with the same key (one restyle panel) make a single undo step. */
  private coalesce?: string;
  private unbind: () => void;
  private ro?: ResizeObserver;
  private tools = {
    pen: new PenTool("pen"),
    highlighter: new PenTool("highlighter"),
    eraser: new EraserTool(),
    lasso: new LassoTool(),
    restyle: new RestyleTool(),
    laser: new LaserTool(),
  };
  doc: Doc;
  prefs: EditorPrefs;
  selection?: Selection;
  readOnly = false;
  private penReported = false;
  /** PDF text layers by picture src: loaded, loading, or none to be had. */
  private texts = new Map<string, TextLayer | "loading" | "none">();

  constructor(parent: HTMLElement, doc: Doc, private opts: InkCanvasOptions = {}) {
    const d = parent.ownerDocument;
    this.doc = doc;
    this.prefs = structuredClone(opts.prefs ?? DEFAULT_PREFS);
    this.machine = new InputMachine({ ...(opts.input ?? DEFAULT_INPUT) });
    if (opts.penSeen) this.machine.rememberPen();
    this.penReported = !!opts.penSeen;
    this.el = el(d, "div", "iw-editor", parent);
    this.el.tabIndex = 0;
    // [toolbar][main]; the toolbar docks on any side of main via CSS.
    const main = el(d, "div", "iw-main", this.el);
    this.banner = el(d, "div", "iw-banner", main);
    this.banner.hidden = true;
    const body = el(d, "div", "iw-body", main);
    this.stage = el(d, "div", "iw-stage-wrap", body);
    this.renderer = new Renderer(this.stage);
    this.renderer.setDirection(this.prefs.direction);
    this.pictures = new Pictures(opts.loadPicture);
    this.renderer.setPictures(this.pictures);
    // Typeset maths sits over the paper and under the ink, moving with the view.
    this.maths = new MathLayer(this.renderer.root, this.renderer.root.querySelector(".iw-dry"), opts.typesetMath);
    this.renderer.onPaint = (d, l, v) => this.maths.sync(d, l, v);
    this.selBar = el(d, "div", "iw-selbar", this.stage);
    this.selBar.hidden = true;
    this.selBar.setAttribute("role", "toolbar");
    this.selBar.setAttribute("aria-label", "Selection");
    // The bar floats over the page: its taps must not start a gesture underneath.
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel"])
      this.selBar.addEventListener(type, (e) => e.stopPropagation());
    // Samsung's "Drag for new page": a ring that fills as you pull, round an arrow.
    this.pullEl = el(d, "div", "iw-pull", this.stage);
    this.pullEl.hidden = true;
    const ns = "http://www.w3.org/2000/svg";
    const ring = d.createElementNS(ns, "svg");
    ring.setAttribute("viewBox", "0 0 32 32");
    ring.setAttribute("aria-hidden", "true");
    ring.classList.add("iw-pull-ring");
    for (const [cls, dPath] of [["iw-pull-track", "M16 3a13 13 0 1 1 0 26 13 13 0 0 1 0-26z"], ["iw-pull-fill", "M16 3a13 13 0 1 1 0 26 13 13 0 0 1 0-26z"], ["iw-pull-arrow", "M16 22V10m-5 5 5-5 5 5"]]) {
      const p = d.createElementNS(ns, "path");
      p.setAttribute("d", dPath);
      p.setAttribute("class", cls);
      if (cls === "iw-pull-fill") p.setAttribute("pathLength", "100");
      ring.appendChild(p);
    }
    this.pullEl.appendChild(ring);
    this.pullText = el(d, "span", "", this.pullEl);
    this.pullText.setAttribute("aria-live", "polite");
    this.eraseMore = el(d, "div", "iw-erase-more", this.stage);
    this.eraseMore.hidden = true;
    this.eraseMore.setAttribute("role", "status");
    this.eraseMore.textContent = "Lift and touch to keep erasing";
    const toolbar = (this.toolbar = new Toolbar(this.el, {
      prefs: () => this.prefs,
      setPrefs: (p) => this.setPrefs(p),
      input: () => this.machine.prefs,
      setInput: (p) => {
        this.machine.prefs = { ...this.machine.prefs, ...p };
        this.opts.onPrefs?.(this.prefs, this.machine.prefs);
      },
      undo: () => this.undo(),
      redo: () => this.redo(),
      canUndo: () => this.history.canUndo,
      canRedo: () => this.history.canRedo,
      gallery: this.galleryHost(),
      fullscreen: opts.fullscreen,
      penHelper: () => opts.penHelper?.state() ?? "none",
      reading: {
        active: () => this.machine.reading,
        toggle: () => {
          this.machine.reading = !this.machine.reading;
          // Reading puts the ink tools away: nothing half-done stays on the page.
          if (this.machine.reading) {
            this.cancelGesture();
            this.renderer.setOverlay({ ...this.renderer.overlay, hover: undefined });
          }
        },
      },
      eraseAll: () => this.eraseAllOnPage(),
      pickColour: () => this.pickColour(),
      togglePages: () => this.pages.toggle(),
      openGuide: () => this.openGuide(),
      paste: () => void this.paste(),
      ink: () => this.renderer.theme.ink,
      insert:
        opts.pickPicture || opts.pickPdf || opts.importFile || opts.record
          ? {
              picture: opts.pickPicture && (() => void this.insertPicture()),
              pdf: opts.pickPdf && (() => void this.insertPdf()),
              device: opts.importFile && ((kind) => this.fromDevice(kind)),
              record: opts.record && (() => void this.toggleRecording()),
            }
          : undefined,
      probe: opts.probe,
    }));
    // [page bar] over [tools + pages]; the tools dock on any side of the pages.
    const work = el(d, "div", "iw-work", this.el);
    work.append(toolbar.el, main);
    this.pages = new PagesPanel(
      body,
      {
        doc: () => this.doc,
        theme: () => this.renderer.theme,
        pictures: this.pictures,
        current: () => this.currentPage(),
        goTo: (i) => this.goToPage(i),
        contents: () => this.contents(),
        editContents: (row, change) => this.commit(editTocRow(this.doc, row, change, row.original)),
        addContents: (index, title, depth) => {
          const page = this.doc.pages[index];
          if (!page) return undefined;
          const { doc, id } = addTocEntry(this.doc, page.id, title, depth);
          this.commit(doc);
          this.setStatus(id ? `Added to contents: page ${index + 1}` : "Give the entry a name");
          return id;
        },
        removeContents: (id) => {
          this.commit(removeTocEntry(this.doc, id));
          this.setStatus("Removed from contents. Undo brings it back.");
        },
        // Page indices shift: a selection would point at the wrong page.
        move: (from, to) => this.pageEdit(movePage(this.doc, from, to)),
        duplicate: (i) => this.pageEdit(duplicatePage(this.doc, i)),
        remove: (i) => this.pageEdit(removePage(this.doc, i)),
      },
      this.toolbar.tips,
    );
    body.prepend(this.pages.el);
    const plain = (markdown: string, into: HTMLElement) => void (into.textContent = markdown);
    this.notePanel = new NotePanel(main, this.toolbar.tips, opts.renderMarkdown ?? plain, (block) => this.editNote(block));
    body.before(this.notePanel.el);
    this.renderer.setDoc(doc);
    this.unbind = bindPointer(this.stage, this.machine, (a, e) => this.onActions(a, e), (dx, dy, zoom, x, y) => this.onWheel(dx, dy, zoom, x, y), { above: this.renderer.root }, opts.penHelper);
    this.el.addEventListener("keydown", (e) => this.onKey(e));
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => this.layoutChanged());
      this.ro.observe(this.stage);
    }
    this.renderer.readTheme();
    this.layoutChanged();
  }

  // --- host-facing API ------------------------------------------------------------

  /** Replace the document, for example after the file changed on disk. */
  setDoc(doc: Doc, opts: { external?: boolean } = {}) {
    if (doc === this.doc) return;
    if (this.gesture) this.cancelGesture();
    this.doc = doc;
    this.coalesce = undefined;
    if (opts.external) this.history.clear();
    if (this.selection) {
      const page = doc.pages[this.selection.page];
      const ids = page ? this.selection.ids.filter((id) => page.strokes.some((s) => s.id === id) || page.items?.some((i) => i.id === id)) : [];
      this.setSelection(ids.length ? { page: this.selection.page, ids } : undefined);
    }
    this.renderer.setDoc(doc);
    // The host may create the editor before its file loads: fit on first pages.
    if (!this.fitted) this.layoutChanged();
    else this.setView(this.renderer.view);
    this.refreshChrome();
  }

  /** The note's text as the file has it: on opening, or after a change on disk. */
  setNote(body: string) {
    if (body === this.noteText) return;
    this.noteText = body;
    // Older steps hold text the file no longer has.
    this.history.clear();
    this.notePanel.show(body);
    this.refreshChrome();
  }

  /** Put Markdown at the end of the note's text, as one undo step, and say so. */
  addToNote(markdown: string, done = "Added to Note text, above the page. Tap it there to edit") {
    if (this.readOnly) return this.setStatus("This notebook is read-only");
    this.commit(this.doc, undefined, appendBlock(this.noteText, markdown));
    this.setStatus(done);
  }

  setReadOnly(message?: string) {
    this.readOnly = !!message;
    this.banner.hidden = !message;
    this.banner.textContent = message ?? "";
  }

  /** Apply settings changed elsewhere (for example the plugin settings tab). */
  configure(c: { prefs?: EditorPrefs; input?: InputPrefs }) {
    if (c.prefs) {
      const turned = c.prefs.direction !== this.prefs.direction;
      this.prefs = structuredClone(c.prefs);
      if (turned) this.applyDirection();
    }
    if (c.input) this.machine.prefs = { ...c.input };
    this.toolbar.refresh();
  }

  setStatus(text: string) {
    this.toolbar.status.textContent = text;
  }

  // --- textbooks: the printed text and links of PDF pages ------------------------

  /** The PDF page item on a notebook page, if it is one. */
  private pdfItem(page: number) {
    return this.doc.pages[page]?.items?.find((i) => i.locked && pdfSource(i.src));
  }

  textOn(page: number): { layer: TextLayer; src: string } | undefined {
    const item = this.pdfItem(page);
    const load = this.opts.loadText;
    if (!item || !load) return undefined;
    const known = this.texts.get(item.src);
    if (known === undefined) {
      this.texts.set(item.src, "loading");
      load(item.src).then(
        (layer) => this.texts.set(item.src, layer ?? "none"),
        () => this.texts.set(item.src, "none"),
      );
      return undefined;
    }
    return typeof known === "string" ? undefined : { layer: placeLayer(known, item), src: item.src };
  }

  /** The notebook's contents: each PDF's outline in order, with the person's entries and changes. */
  private async contents() {
    const outline = this.opts.outline;
    const doc = this.doc;
    const outlines: PdfOutline[] = outline ? await Promise.all(pdfFiles(doc).map(async (file) => ({ file, entries: await outline(file).catch(() => []) }))) : [];
    return contentsRows(this.doc, outlines);
  }

  /** What the template gallery needs: the page in view, previews, and adding or restyling pages. */
  private galleryHost(): GalleryHost {
    return {
      page: () => this.doc.pages[this.currentPage()] ?? this.doc.pages[0],
      store: this.opts.templates,
      preview: (canvas, page, cssWidth) => {
        const t = this.renderer.theme;
        const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
        const scale = (cssWidth / page.width) * dpr;
        canvas.width = Math.round(page.width * scale);
        canvas.height = Math.round(page.height * scale);
        canvas.style.width = `${cssWidth}px`;
        const ctx = canvas.getContext("2d");
        if (ctx) paintPage(ctx, page, { scale, ...pageColours(t, page.tint), pictures: this.pictures, pattern: t.pattern });
      },
      add: (t, tint, where) => this.addFromTemplate(t, tint, where),
      apply: (t, tint, scope) => {
        const doc = this.doc;
        const i = this.currentPage();
        const pages = doc.pages.map((p, k) => (scope === "all" || k === i ? applyTemplate(p, t.page, tint) : p));
        if (pages.every((p, k) => p === doc.pages[k])) return;
        this.commit({ ...doc, pages });
      },
      recolour: (tint, scope) => {
        const doc = this.doc;
        const i = this.currentPage();
        const pages = doc.pages.map((p, k) => (scope === "all" || k === i ? tintPage(p, tint) : p));
        if (pages.every((p, k) => p === doc.pages[k])) return;
        this.commit({ ...doc, pages });
      },
      saveCurrent: this.opts.templates
        ? async (name, keepInk) => {
            const page = this.doc.pages[this.currentPage()];
            const t = await this.opts.templates!.save(name, templateFromPage(page, keepInk));
            this.setStatus(`Saved the template ${t.name}`);
          }
        : undefined,
      status: (text) => this.setStatus(text),
    };
  }

  private addFromTemplate(t: Template, tint: Tint | null, where: "after" | "end") {
    const at = where === "end" ? this.doc.pages.length : this.currentPage() + 1;
    const pages = this.doc.pages.slice();
    pages.splice(at, 0, pageFromTemplate(t.page, tint));
    this.commit({ ...this.doc, pages });
    this.glideToPage(at);
    this.toolbar.pagePulse();
    this.setStatus(`Page ${at + 1} added: ${t.name}`);
  }

  /** The PDF behind `src` changed: read its text again when next needed. */
  forgetText(src: string) {
    this.texts.delete(src);
  }

  /** After a highlight on printed text, offer to quote it in the note. */
  highlighted(_page: number, text: string, src: string) {
    const from = pdfSource(src);
    if (!from || !this.opts.onNote || !text) return;
    this.toolbar.offer(`Quote in note: “${text.length > 40 ? text.slice(0, 38) + "…" : text}”`, () => {
      this.addToNote(quoteMarkdown(text, from.file, from.page), "Quoted in Note text, above the page");
    });
  }

  tapLink(page: number, at: { x: number; y: number }): boolean {
    const text = this.textOn(page);
    const link = text && linkAt(text.layer.links, at);
    if (!text || !link) return false;
    if (link.url) {
      if (this.opts.openUrl) this.opts.openUrl(link.url);
      else window.open(link.url, "_blank", "noopener");
      return true;
    }
    const from = pdfSource(text.src);
    if (!from || !link.page) return false;
    const want = `${from.file}#page=${link.page}`;
    const target = this.doc.pages.findIndex((p) => p.items?.some((i) => i.locked && i.src === want));
    if (target < 0) this.setStatus(`Page ${link.page} of this PDF is not in the notebook`);
    else this.goToPage(target);
    return true;
  }

  refreshTheme() {
    this.renderer.readTheme();
    this.pages.update();
  }

  /** Scroll a linked excerpt into view and flash it. */
  reveal(regionId: string): boolean {
    const found = findRegion(this.doc, regionId);
    if (!found) return false;
    const box = regionBox(this.doc.pages[found.pageIndex], found.region);
    if (!box) return false;
    const o = this.renderer.docLayout.origins[found.pageIndex];
    const v = this.renderer.view;
    const cx = o.x + (box.left + box.right) / 2,
      cy = o.y + (box.top + box.bottom) / 2;
    this.setView({ scale: v.scale, x: this.renderer.width / 2 - cx * v.scale, y: this.renderer.height / 2 - cy * v.scale });
    const until = performance.now() + 1800;
    this.renderer.setOverlay({ ...this.renderer.overlay, flash: { page: found.pageIndex, box, until } });
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.renderer.setOverlay({ ...this.renderer.overlay, flash: undefined }), 1850);
    return true;
  }

  /** The document without the gesture in progress (what a save should write). */
  get committedDoc(): Doc {
    return this.gesture?.before ?? this.doc;
  }

  /** True while a pen, finger or mouse gesture is in progress. */
  get busy() {
    return !!this.gesture;
  }

  undo() {
    if (this.gesture || this.readOnly) return;
    const prev = this.history.undo(this.snapshot());
    if (prev) this.applyHistory(prev);
  }

  redo() {
    if (this.gesture || this.readOnly) return;
    const next = this.history.redo(this.snapshot());
    if (next) this.applyHistory(next);
  }

  destroy() {
    clearTimeout(this.eraserTimer);
    if (this.recording) {
      clearInterval(this.recording.timer);
      this.recording.cancel();
      this.recording = undefined;
    }
    this.cancelGesture();
    this.picking?.(undefined);
    clearTimeout(this.timer);
    clearTimeout(this.flashTimer);
    cancelAnimationFrame(this.inertia);
    cancelAnimationFrame(this.laserFrame);
    this.unbind();
    this.ro?.disconnect();
    this.toolbar.destroy();
    this.pages.destroy();
    this.maths.destroy();
    this.renderer.destroy();
    this.el.remove();
  }

  // --- ToolHost ---------------------------------------------------------------------

  updatePage(index: number, page: Page, dirty: Box | { append: Stroke } | "full") {
    this.doc = replacePage(this.doc, index, page);
    this.renderer.setDoc(this.doc);
    if (dirty === "full") this.renderer.requestFull();
    else if ("append" in dirty) this.renderer.commitStroke(index, dirty.append);
    else this.renderer.invalidate(index, dirty);
    this.refreshRegions();
  }

  setSelection(sel?: Selection) {
    if (sel !== this.selection) this.coalesce = undefined;
    this.selection = sel;
    const page = sel && this.doc.pages[sel.page];
    const box = page && selectionBox(page, sel.ids);
    this.renderer.setOverlay({
      ...this.renderer.overlay,
      selection: this.selectionOverlay(sel),
    });
    this.renderSelBar();
  }

  setTimer(ms: number, fn: () => void) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(fn, ms);
  }

  clearTimer() {
    clearTimeout(this.timer);
  }

  animateLaser() {
    if (this.laserFrame) return;
    const tick = () => {
      this.laserFrame = 0;
      const l = this.renderer.overlay.laser;
      if (!l) return;
      const drawing = this.gesture?.tool === this.tools.laser;
      const last = l.points[l.points.length - 1];
      if (!drawing && (!last || performance.now() - last.t > LASER_FADE_MS)) {
        this.renderer.setOverlay({ ...this.renderer.overlay, laser: undefined });
        return;
      }
      this.renderer.setOverlay({ ...this.renderer.overlay });
      this.laserFrame = requestAnimationFrame(tick);
    };
    this.laserFrame = requestAnimationFrame(tick);
  }

  // --- input ----------------------------------------------------------------------------

  private onActions(actions: Action[], e: InputEvent) {
    if (!this.penReported && this.machine.penDetected) {
      this.penReported = true;
      this.opts.onPenSeen?.();
    }
    for (const a of actions) {
      switch (a.type) {
        case "stroke-start":
          if (a.tool === "primary") this.keepEraser(0);
          this.eraseMore.hidden = true;
          this.stopInertia();
          this.setPull(0);
          this.startGesture(a.tool, a.at, a.kind);
          this.eraserRing(a.at);
          break;
        case "stroke-move":
          this.eraseMore.hidden = true;
          this.moveGesture(a.samples, a.predicted);
          this.eraserRing(a.samples[a.samples.length - 1]);
          break;
        case "stroke-end":
          this.endGesture();
          break;
        case "stroke-cancel":
          this.cancelGesture();
          break;
        case "hover": {
          const erasing = a.eraser || this.prefs.tool === "eraser";
          const t = this.prefs.tool;
          const radius = erasing
            ? this.prefs.eraser.size
            : t === "pen" || t === "highlighter"
              ? (this.prefs[t].width * this.renderer.view.scale) / 2
              : 3;
          this.renderer.setOverlay({ ...this.renderer.overlay, hover: { x: a.at.x, y: a.at.y, radius, eraser: erasing } });
          break;
        }
        case "hover-end":
          this.renderer.setOverlay({ ...this.renderer.overlay, hover: undefined });
          break;
        case "pan": {
          if (this.isLocked()) break;
          this.stopInertia();
          const v = this.renderer.view;
          const want = { ...v, x: v.x + a.dx, y: v.y + a.dy };
          this.setView(want, true);
          this.trackPull(want, a.dx, a.dy);
          break;
        }
        case "zoom":
          if (this.isLocked()) break;
          this.setView(zoomAt(this.renderer.view, a.factor, a.cx, a.cy), true);
          break;
        case "gesture-end":
          if (this.prefs.lockCanvas) break;
          if (this.pull >= PULL_TO_ADD) {
            this.setPull(0);
            this.addPage(this.doc.pages.length);
            break;
          }
          this.setPull(0);
          this.startInertia(a.vx, a.vy);
          break;
        case "undo":
          this.undo();
          break;
        case "redo":
          this.redo();
          break;
        case "button":
          this.toolbar.setButtonHeld(a.held);
          break;
        case "side-tap":
          this.sideTap();
          break;
        case "erase-stalled":
          this.showEraseMore(e.x, e.y);
          break;
        case "erase-more":
          this.keepEraser(a.until);
          break;
      }
    }
    if (e.phase === "down") this.el.focus({ preventScroll: true });
  }

  /** A tap of the pen's side button: to the eraser, and back to the tool it left (as Samsung Notes does). */
  private sideTap() {
    const now = this.prefs.tool;
    const next = now === "eraser" ? (this.iwBeforeEraser ?? "pen") : "eraser";
    if (now !== "eraser") this.iwBeforeEraser = now;
    this.setPrefs({ tool: next });
    this.toolbar.refresh();
    const hover = this.renderer.overlay.hover;
    if (hover) {
      const radius = next === "eraser" ? this.prefs.eraser.size : hover.radius;
      this.renderer.setOverlay({ ...this.renderer.overlay, hover: { ...hover, radius, eraser: next === "eraser" } });
    }
  }

  /**
   * The side button was let go mid-scrub (or the nib is resting): Android tells the page nothing more until the
   * lift, so say beside the nib how to go on. Both readings are true: lifting and touching again erases.
   */
  private showEraseMore(x: number, y: number) {
    const w = this.renderer.width;
    this.eraseMore.hidden = false;
    this.eraseMore.style.left = `${Math.max(110, Math.min(w - 110, x))}px`;
    this.eraseMore.style.top = `${y > 90 ? y - 56 : y + 40}px`;
  }

  /** Keep the eraser on show while the next touch would erase, so the toolbar never promises the pen too early. */
  private keepEraser(until: number) {
    clearTimeout(this.eraserTimer);
    const left = until - performance.now();
    this.toolbar.setErasingMore(left > 0);
    if (left <= 0 || until !== Infinity) this.eraseMore.hidden = true;
    if (left > 0 && until !== Infinity) this.eraserTimer = window.setTimeout(() => this.keepEraser(0), left);
  }

  /** Show the eraser's reach while it is pressed, not only while hovering. */
  private eraserRing(at?: RawPoint) {
    if (!at || this.gesture?.tool !== this.tools.eraser) return;
    this.renderer.setOverlay({ ...this.renderer.overlay, hover: { x: at.x, y: at.y, radius: this.prefs.eraser.size, eraser: true } });
  }

  /** Accumulate a drag past the end of the document: pull to add a page. */
  private trackPull(want: View, dx: number, dy: number) {
    const got = this.renderer.view;
    const horizontal = this.prefs.direction === "horizontal";
    const excess = horizontal ? got.x - want.x : got.y - want.y;
    const back = horizontal ? dx : dy;
    if (excess > 0) this.setPull(this.pull + excess);
    else if (back > 0 && this.pull) this.setPull(Math.max(0, this.pull - back));
  }

  private setPull(n: number) {
    this.pull = n;
    // The pages lift away from the pull like Samsung's, with a rubber-band
    // give, so the gap where the new page will go opens up.
    const lift = n > 0 ? 72 * (1 - Math.exp(-n / 90)) : 0;
    this.stage.classList.toggle("is-pulling", n > 0);
    this.stage.style.setProperty("--lift", lift.toFixed(1));
    this.stage.dataset.direction = this.prefs.direction;
    this.pullEl.hidden = n < 12;
    if (this.pullEl.hidden) return;
    const ready = n >= PULL_TO_ADD;
    const text = ready ? "Release for new page" : "Drag for new page";
    if (this.pullText.textContent !== text) this.pullText.textContent = text;
    this.pullEl.classList.toggle("is-ready", ready);
    this.pullEl.style.setProperty("--pull", String(Math.min(1, n / PULL_TO_ADD)));
    this.pullEl.dataset.direction = this.prefs.direction;
  }

  private toSample(raw: RawPoint, g: { page: number; start: number; kind: PointerKind }): Sample {
    const d = toDoc(this.renderer.view, raw.x, raw.y);
    const o = this.renderer.docLayout.origins[g.page];
    const p = g.kind === "pen" ? Math.min(1, Math.max(0.05, raw.pressure || 0.5)) : 0.5;
    return { x: d.x - o.x, y: d.y - o.y, p, t: Math.max(0, raw.time - g.start) };
  }

  private startGesture(kind: "primary" | "eraser", at: RawPoint, pointer: PointerKind) {
    this.toolbar.closePanel();
    const d = toDoc(this.renderer.view, at.x, at.y);
    const hit = pageAt(this.doc, this.renderer.docLayout, d.x, d.y);
    if (this.picking) return this.finishPick(hit);
    const name = kind === "eraser" ? "eraser" : this.prefs.tool;
    // The laser changes nothing, so it works on a read-only notebook too.
    if (this.readOnly && name !== "laser") return;
    // Ink must start on paper; lasso and eraser may start in the margin.
    if (!hit.inside && (name === "pen" || name === "highlighter" || name === "laser")) return;
    if (name !== "lasso") this.setSelection(undefined);
    const tool = this.tools[name];
    this.gesture = { page: hit.index, before: this.doc, start: at.time, kind: pointer, tool };
    tool.begin(this, hit.index, this.toSample(at, this.gesture));
  }

  private moveGesture(raw: RawPoint[], predicted: RawPoint[]) {
    const g = this.gesture;
    if (!g) return;
    g.tool.move(this, raw.map((r) => this.toSample(r, g)), predicted.map((r) => this.toSample(r, g)));
  }

  private endGesture() {
    const g = this.gesture;
    if (!g) return;
    this.gesture = undefined;
    g.tool.end(this);
    if (g.tool === this.tools.eraser) this.renderer.setOverlay({ ...this.renderer.overlay, hover: undefined });
    if (this.doc !== g.before) {
      this.coalesce = undefined;
      this.history.record(this.snapshot(g.before));
      this.changed();
    }
    this.refreshChrome();
  }

  private cancelGesture() {
    const g = this.gesture;
    if (!g) return;
    this.gesture = undefined;
    g.tool.cancel(this);
    if (this.doc !== g.before) {
      this.doc = g.before;
      this.renderer.setDoc(this.doc);
      this.renderer.requestFull();
      this.refreshRegions();
    }
  }

  /** True when the canvas is locked; says so, at most every few seconds. */
  private isLocked() {
    if (!this.prefs.lockCanvas) return false;
    const now = performance.now();
    if (now - this.lockSaid > 4000) {
      this.lockSaid = now;
      this.setStatus("Canvas locked. Tap the lock to scroll again.");
    }
    return true;
  }
  private lockSaid = -Infinity;

  private onWheel(dx: number, dy: number, zoom: boolean, x: number, y: number) {
    if (this.isLocked()) return;
    this.stopInertia();
    if (zoom) this.setView(zoomAt(this.renderer.view, Math.exp(-dy * 0.0025), x, y), true);
    else this.setView({ ...this.renderer.view, x: this.renderer.view.x - dx, y: this.renderer.view.y - dy }, true);
  }

  private startInertia(vx: number, vy: number) {
    this.stopInertia();
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(32, now - last);
      last = now;
      vx *= Math.pow(0.94, dt / 16);
      vy *= Math.pow(0.94, dt / 16);
      if (Math.hypot(vx, vy) < 0.02) {
        this.inertia = 0;
        this.renderer.requestFull();
        return;
      }
      const v = this.renderer.view;
      this.setView({ ...v, x: v.x + vx * dt, y: v.y + vy * dt }, true);
      this.inertia = requestAnimationFrame(step);
    };
    if (Math.hypot(vx, vy) > 0.05) this.inertia = requestAnimationFrame(step);
  }

  private stopInertia() {
    if (this.inertia) cancelAnimationFrame(this.inertia);
    this.inertia = 0;
  }

  private onKey(e: KeyboardEvent) {
    // Typing in a panel field (colour, result text) is not a shortcut.
    if (e.key !== "Escape" && (e.target as HTMLElement).closest?.("input, textarea")) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z") {
      e.preventDefault();
      return e.shiftKey ? this.redo() : this.undo();
    }
    if (mod && key === "y") {
      e.preventDefault();
      return this.redo();
    }
    if (mod && (key === "c" || key === "x") && this.selection) {
      e.preventDefault();
      return this.copySelection(key === "x");
    }
    if (mod && key === "v") {
      e.preventDefault();
      return void this.paste();
    }
    if (mod) return;
    if ((e.key === "Delete" || e.key === "Backspace") && this.selection) {
      e.preventDefault();
      return this.deleteSelection();
    }
    if (e.key === "Escape") {
      if (this.toolbar.panelOpen) return this.toolbar.closePanel();
      if (this.picking) return this.finishPick();
      if (this.dialog) return this.closeDialog();
      if (this.selection) return this.setSelection(undefined);
    }
    const tools: Record<string, EditorPrefs["tool"]> = { p: "pen", h: "highlighter", e: "eraser", l: "lasso", s: "restyle", k: "laser" };
    if (tools[key] && !e.altKey) {
      this.setPrefs({ tool: tools[key] });
      this.toolbar.refresh();
    }
  }

  // --- view ---------------------------------------------------------------------------

  private layoutChanged() {
    const was = this.renderer.width;
    this.renderer.resize();
    if (this.renderer.width < 2 || !this.doc.pages.length) return;
    if (!this.fitted) {
      this.fitted = true;
      const scale = fitWidth(this.renderer.docLayout, this.renderer.width);
      this.setView({ scale, x: 0, y: 0 });
    } else this.setView(refit(this.renderer.view, this.renderer.docLayout, was, this.renderer.width, this.renderer.height));
  }

  private setView(v: View, interactive = false) {
    const clamped = clampView(v, this.renderer.docLayout, this.renderer.width, this.renderer.height);
    this.renderer.setView(clamped, interactive);
    this.positionSelBar();
    this.toolbar.setPage(this.currentPage(), this.doc.pages.length);
  }

  /**
   * Glide to a page instead of jumping, so a new page is seen arriving (it
   * slides up into view, as in Samsung Notes). Reduced motion jumps. Uses the
   * inertia frame, so any touch stops it.
   */
  private glideToPage(i: number, ms = 460) {
    const o = this.renderer.docLayout.origins[i];
    const still = this.el.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!o || still) return this.goToPage(i);
    this.stopInertia();
    const from = this.renderer.view;
    const to = this.prefs.direction === "horizontal" ? { ...from, x: 24 - o.x * from.scale } : { ...from, y: 24 - o.y * from.scale };
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const k = 1 - Math.pow(1 - t, 3);
      this.setView({ ...from, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }, t < 1);
      if (t < 1) this.inertia = requestAnimationFrame(step);
      else {
        this.inertia = 0;
        this.renderer.requestFull();
        this.pages.update();
      }
    };
    this.inertia = requestAnimationFrame(step);
  }

  /** The page under the middle of the viewport. */
  currentPage(): number {
    const d = toDoc(this.renderer.view, this.renderer.width / 2, this.renderer.height / 2);
    return pageAt(this.doc, this.renderer.docLayout, d.x, d.y).index;
  }

  /** Bring a page's top (or left edge, scrolling sideways) to the viewport. */
  goToPage(i: number) {
    const o = this.renderer.docLayout.origins[i];
    if (!o) return;
    const v = this.renderer.view;
    if (this.prefs.direction === "horizontal") this.setView({ ...v, x: 24 - o.x * v.scale });
    else this.setView({ ...v, y: 24 - o.y * v.scale });
    this.pages.update();
  }

  private applyDirection() {
    // A glide to a page aims at the old layout: stop it before the pages move.
    this.stopInertia();
    this.renderer.setDirection(this.prefs.direction);
    const at = this.currentPage();
    this.fitted = false;
    this.layoutChanged();
    this.goToPage(at);
  }

  // --- edits --------------------------------------------------------------------------

  private setPrefs(p: Partial<EditorPrefs>) {
    const turned = p.direction !== undefined && p.direction !== this.prefs.direction;
    this.prefs = { ...this.prefs, ...p };
    if (p.tool && p.tool !== "lasso") this.setSelection(undefined);
    if (p.tool && p.tool !== "laser" && this.renderer.overlay.laser) this.renderer.setOverlay({ ...this.renderer.overlay, laser: undefined });
    if (turned) this.applyDirection();
    this.opts.onPrefs?.(this.prefs, this.machine.prefs);
  }

  /** A whole-document edit outside a gesture: one undo step (or one per `coalesce` key). */
  private commit(doc: Doc, coalesce?: string, note = this.noteText) {
    // Read-only (damaged file): nothing may change, or it would look saved.
    if ((doc === this.doc && note === this.noteText) || this.readOnly) return;
    if (!coalesce || coalesce !== this.coalesce) this.history.record(this.snapshot());
    this.coalesce = coalesce;
    const added = note.length > this.noteText.length && note.startsWith(this.noteText);
    this.keepNote(note, added);
    if (doc === this.doc) return this.refreshChrome();
    this.doc = doc;
    const { width, height } = this.renderer.docLayout;
    this.renderer.setDoc(doc);
    // Fewer or smaller pages: the view may now sit past the last one.
    const after = this.renderer.docLayout;
    if (after.width !== width || after.height !== height) this.setView(this.renderer.view);
    this.renderer.requestFull();
    this.changed();
    this.refreshChrome();
  }

  private snapshot(doc = this.doc): Snapshot {
    return { doc, note: this.noteText };
  }

  /** Show the note's text and have the host save it, if it changed. */
  private keepNote(note: string, added = false) {
    if (note === this.noteText) return;
    this.noteText = note;
    this.notePanel.show(note, added);
    this.opts.onNote?.(note);
  }

  private applyHistory({ doc, note }: Snapshot) {
    this.coalesce = undefined;
    this.keepNote(note);
    this.setStatus("");
    if (doc === this.doc) return this.refreshChrome();
    this.doc = doc;
    this.renderer.setDoc(doc);
    this.setView(this.renderer.view);
    this.setSelection(undefined);
    this.changed();
    this.refreshChrome();
  }

  private changed() {
    this.opts.onChange?.(this.doc);
  }

  private addPage(at = this.currentPage() + 1) {
    this.commit(insertPage(this.doc, at));
    this.glideToPage(at);
    this.toolbar.pagePulse();
    this.setStatus(`Page ${at + 1} added`);
  }

  private pageEdit(doc: Doc) {
    this.setSelection(undefined);
    this.commit(doc);
  }

  private iwGuide?: { close(): void };
  /** The animated lessons, over the editor. `start` is a lesson id. */
  openGuide(start?: string) {
    this.toolbar.closePanel();
    this.iwGuide?.close();
    this.iwGuide = openGuide(this.el, { start, typesetMath: this.opts.typesetMath, onClose: () => (this.iwGuide = undefined) });
  }

  private eraseAllOnPage() {
    const i = this.currentPage();
    this.setSelection(undefined);
    this.commit(replacePage(this.doc, i, eraseAll(this.doc.pages[i])));
    this.setStatus("Page cleared. Undo brings it back.");
  }

  /** Eyedropper: the next tap on ink returns that ink's colour. */
  private pickColour(): Promise<Colour | undefined> {
    this.picking?.(undefined);
    this.setStatus("Tap ink to pick its colour");
    this.stage.classList.add("is-picking");
    return new Promise((resolve) => (this.picking = resolve));
  }

  private finishPick(hit?: { index: number; x: number; y: number }) {
    const resolve = this.picking;
    this.picking = undefined;
    this.stage.classList.remove("is-picking");
    let colour: Colour | undefined;
    if (hit) {
      const page = this.doc.pages[hit.index];
      const [id] = selectIn(page, [{ x: hit.x, y: hit.y, p: 0.5 }]);
      colour = page.strokes.find((s) => s.id === id)?.style.color;
    }
    this.setStatus(colour ? "Colour picked" : "");
    resolve?.(colour);
  }

  private editSelection(fn: (page: Page, ids: string[]) => Page, coalesce?: string) {
    const sel = this.selection;
    if (!sel) return;
    this.commit(replacePage(this.doc, sel.page, fn(this.doc.pages[sel.page], sel.ids)), coalesce);
    this.selection = sel;
    this.setSelectionOverlay();
  }

  private setSelectionOverlay() {
    const sel = this.selection;
    const page = sel && this.doc.pages[sel.page];
    const box = page && selectionBox(page, sel.ids);
    this.renderer.setOverlay({ ...this.renderer.overlay, selection: this.selectionOverlay(sel) });
    this.positionSelBar();
  }

  private deleteSelection() {
    const sel = this.selection;
    if (!sel) return;
    this.setSelection(undefined);
    this.commit(replacePage(this.doc, sel.page, removeStrokes(this.doc.pages[sel.page], sel.ids)));
  }

  private copySelection(cut: boolean) {
    const sel = this.selection;
    if (!sel) return;
    const text = clipText(this.doc.pages[sel.page], sel.ids);
    if (!text) return;
    lastClip = text;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    if (cut) this.deleteSelection();
    this.setStatus(cut ? "Cut" : "Copied");
  }

  /** Paste ink into the middle of the view, then select it to move into place. */
  private async paste() {
    if (this.readOnly) return;
    let text = lastClip;
    try {
      const system = await navigator.clipboard?.readText();
      if (system && parseClip(system)) text = system;
    } catch {
      // No clipboard permission: the in-app copy still works.
    }
    const strokes = parseClip(text);
    if (!strokes) return this.setStatus("Nothing to paste");
    const i = this.currentPage();
    const r = pasteStrokes(this.doc.pages[i], strokes, this.viewCentre(i));
    this.commit(replacePage(this.doc, i, r.page));
    this.setPrefs({ tool: "lasso" });
    this.toolbar.refresh();
    this.setSelection({ page: i, ids: r.ids });
  }

  /** The middle of the view, in page `i`'s units. */
  private viewCentre(i: number) {
    const c = toDoc(this.renderer.view, this.renderer.width / 2, this.renderer.height / 2);
    const o = this.renderer.docLayout.origins[i];
    return { x: c.x - o.x, y: c.y - o.y };
  }

  /** Put a vault image in the middle of the view, selected so it can be moved and sized. */
  private async insertPicture() {
    if (this.readOnly || !this.opts.pickPicture) return;
    this.placePicture(await this.opts.pickPicture());
  }

  /**
   * Choose a file on this device, or take a photo, and put it in the
   * notebook. The input must be clicked inside the tap's own handler, or
   * browsers refuse to open the chooser.
   */
  private fromDevice(kind: "picture" | "pdf" | "camera") {
    if (this.readOnly || !this.opts.importFile) return;
    const doc = this.el.ownerDocument;
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = kind === "pdf" ? "application/pdf,.pdf" : "image/*";
    if (kind === "camera") input.setAttribute("capture", "environment");
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file || !this.opts.importFile) return;
      this.setStatus(`Adding ${file.name}…`);
      this.opts
        .importFile(file)
        .then((got) => {
          if (!got) return this.setStatus("Not added");
          if (got.kind === "picture") this.placePicture(got);
          else this.placePdf(got);
        })
        .catch((e: unknown) => this.setStatus(`Could not add ${file.name}: ${e instanceof Error ? e.message : String(e)}`));
    });
    input.click();
  }

  private placePicture(pic: { src: string; w: number; h: number } | undefined) {
    if (!pic || this.readOnly) return;
    const i = this.currentPage();
    const r = placePicture(this.doc.pages[i], pic.src, pic, this.viewCentre(i));
    if (!r.id) return this.setStatus("Can't insert a file whose name contains ]");
    this.commit(replacePage(this.doc, i, r.page));
    this.setPrefs({ tool: "lasso" });
    this.toolbar.refresh();
    this.setSelection({ page: i, ids: [r.id] });
  }

  /** The selection outline as the renderer draws it (no rotate handle on pictures). */
  private selectionOverlay(sel?: Selection) {
    const page = sel && this.doc.pages[sel.page];
    const box = page && selectionBox(page, sel.ids);
    return sel && page && box ? { page: sel.page, box, rotatable: !hasPictures(page, sel.ids) } : undefined;
  }

  /** Add a page per PDF page after the current one and go to the first. */
  private async insertPdf() {
    if (this.readOnly || !this.opts.pickPdf) return;
    this.placePdf(await this.opts.pickPdf());
  }

  private recording?: { stop(): Promise<void>; cancel(): void; timer: number };

  /** Start recording, or stop and keep it. A red pill shows the time while it runs. */
  private async toggleRecording() {
    const now = this.recording;
    if (now) {
      this.recording = undefined;
      clearInterval(now.timer);
      this.toolbar.setRecording(undefined);
      this.setStatus("Saving the recording…");
      try {
        await now.stop();
        this.setStatus("Recording added to the note");
      } catch (e) {
        this.setStatus(`Recording not saved: ${e instanceof Error ? e.message : String(e)}`);
      }
      return;
    }
    if (!this.opts.record) return;
    let handle: Awaited<ReturnType<NonNullable<InkCanvasOptions["record"]>>>;
    try {
      handle = await this.opts.record();
    } catch (e) {
      return this.setStatus(`Microphone unavailable: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!handle) return;
    const started = Date.now();
    const stop = () => void this.toggleRecording();
    this.recording = { ...handle, timer: window.setInterval(() => this.toolbar.setRecording(Date.now() - started, stop), 500) };
    this.toolbar.setRecording(0, stop);
  }

  private placePdf(pdf: { file: string; sizes: { w: number; h: number }[] } | undefined) {
    if (!pdf || !pdf.sizes.length || this.readOnly) return;
    const i = this.currentPage();
    this.pageEdit(importPdf(this.doc, i, pdf.file, pdf.sizes));
    this.goToPage(i + 1);
    const n = pdf.sizes.length;
    this.setStatus(`Added ${n} PDF page${n === 1 ? "" : "s"}`);
  }

  private regionsInSelection(): Region[] {
    const sel = this.selection;
    if (!sel) return [];
    const ids = new Set(sel.ids);
    return this.doc.pages[sel.page].regions.filter((r) => r.ids.some((id) => ids.has(id)));
  }

  private async linkSelection() {
    const sel = this.selection;
    if (!sel || !this.opts.pickLink) return;
    const target = await this.opts.pickLink();
    if (!target || this.selection !== sel) return;
    const r = link(this.doc.pages[sel.page], sel.ids, target);
    this.commit(replacePage(this.doc, sel.page, r.page));
    this.setSelection(sel);
  }

  private copyLink() {
    const sel = this.selection;
    if (!sel || !this.opts.copyBlockLink) return;
    const ids = new Set(sel.ids);
    const exact = this.doc.pages[sel.page].regions.find((r) => r.ids.length === ids.size && r.ids.every((id) => ids.has(id)));
    if (exact) return this.opts.copyBlockLink(exact.id);
    const r = link(this.doc.pages[sel.page], sel.ids);
    if (!r.region) return;
    this.commit(replacePage(this.doc, sel.page, r.page));
    this.setSelection(sel);
    this.opts.copyBlockLink(r.region.id);
  }

  // --- recognition ----------------------------------------------------------------------

  /** The selected ink as a PNG (base64), dark on white, for recognition. */
  selectionImage(): string | undefined {
    const sel = this.selection;
    if (!sel) return undefined;
    const page = this.doc.pages[sel.page];
    const box = selectionBox(page, sel.ids);
    if (!box) return undefined;
    const pad = 16 + Math.max(0, ...page.strokes.filter((s) => sel.ids.includes(s.id)).map((s) => s.style.width));
    const area = { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
    const scale = Math.min(2, 1568 / Math.max(area.w, area.h));
    const canvas = this.el.ownerDocument.createElement("canvas");
    canvas.width = Math.max(1, Math.round(area.w * scale));
    canvas.height = Math.max(1, Math.round(area.h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    paintPage(ctx, page, { scale, ink: "#111111", paper: "#ffffff", box: area, ids: new Set(sel.ids) });
    return canvas.toDataURL("image/png").split(",")[1];
  }

  private async convert(kind: RecognizeKind) {
    const recognize = this.opts.recognize;
    const png = this.selectionImage();
    const sel = this.selection;
    if (!recognize || !png || !sel) return;
    const out = this.openDialog(kind === "math" ? "Handwriting to LaTeX" : "Handwriting to text");
    const status = el(this.el.ownerDocument, "p", "iw-help", out, "Reading your handwriting…");
    try {
      const page = this.doc.pages[sel.page];
      // Writing only: highlighter bands and fills would read as letters.
      const ink = page.strokes.filter((s) => sel.ids.includes(s.id) && !isMark(s.style.pen)).map((s) => s.points);
      const { text, by } = await recognize({ png, lines: inkLines(ink) }, kind);
      if (!out.isConnected) return;
      status.remove();
      this.showResult(out, text, kind, sel);
      el(this.el.ownerDocument, "p", "iw-help iw-by", out, `Read by ${by}`);
    } catch (e) {
      if (!out.isConnected) return;
      status.textContent = e instanceof Error ? e.message : String(e);
      status.classList.add("is-error");
    }
  }

  /** A text box with a live preview under it, for recognised text, note text and maths on a page. */
  private textEditor(out: HTMLElement, text: string, kind: RecognizeKind, label: string) {
    const d = this.el.ownerDocument;
    const area = el(d, "textarea", "iw-result", out);
    area.value = text;
    area.rows = Math.min(10, Math.max(3, text.split("\n").length + 1));
    area.setAttribute("aria-label", label);
    // See the maths as it will look while correcting the LaTeX.
    const render = this.opts.renderMarkdown;
    if (render) {
      const preview = el(d, "div", "iw-rendered", out);
      preview.setAttribute("aria-label", "Preview");
      let wait = 0;
      const show = () => {
        preview.replaceChildren();
        render(toMarkdown(area.value.trim(), kind), preview);
      };
      area.addEventListener("input", () => {
        clearTimeout(wait);
        wait = window.setTimeout(show, 250);
      });
      show();
    }
    const row = el(d, "div", "iw-dialog-actions", out);
    const button = (iconName: string, text: string, run: () => void, desc?: string, cls?: string) =>
      iconButton(row, this.toolbar.tips, iconName, text, run, { text, desc, cls });
    return { value: () => area.value.trim(), button };
  }

  /** Change or remove one piece of the note's text, or move its maths onto the page. */
  private editNote(block: NoteBlock) {
    if (this.readOnly) return this.setStatus("This notebook is read-only");
    const body = this.noteText;
    const was = body.slice(block.from, block.to);
    const tex = soleMath(was);
    const kind = tex === undefined ? "text" : "math";
    this.setSelection(undefined);
    const edit = this.textEditor(this.openDialog(tex === undefined ? "Edit note text" : "Edit maths in the note"), tex ?? was, kind, "Note text (editable)");
    /** Undo or a change on disk may have come first: then these positions mean nothing. */
    const write = (markdown: string, doc = this.doc) => {
      this.closeDialog();
      if (this.noteText !== body) return this.setStatus("The note changed meanwhile: tap the text again");
      this.commit(doc, undefined, replaceBlock(body, block, markdown));
    };
    edit.button("trash", "Delete", () => {
      write("");
      this.setStatus("Deleted from the note. Undo brings it back");
    }, "Takes it out of the note. Undo brings it back.");
    if (kind === "math")
      edit.button("text", "Move to page", () => {
        const i = this.currentPage();
        const page = this.doc.pages[i];
        const c = this.viewCentre(i);
        const w = Math.min(page.width * 0.8, 360), h = 110;
        const inside = (v: number, size: number, room: number) => Math.max(0, Math.min(room - size, v - size / 2));
        const r = placeTex(page, edit.value(), { x: inside(c.x, w, page.width), y: inside(c.y, h, page.height), w, h });
        if (!r.id) return this.setStatus("That LaTeX can't go on a page: it may not be empty or contain $");
        write("", replacePage(this.doc, i, r.page));
        // With the lasso, so it can be dragged into place at once.
        this.setPrefs({ tool: "lasso" });
        this.toolbar.refresh();
        this.setSelection({ page: i, ids: [r.id] });
      }, "Takes it out of the note's text and puts it on this page, where the lasso moves and resizes it.");
    edit.button("check", "Save", () => write(edit.value() && toMarkdown(edit.value(), kind)), undefined, "iw-primary");
  }

  /** Change the LaTeX of maths that sits on a page. */
  private editMath(at: number, id: string) {
    const item = this.doc.pages[at]?.items?.find((i) => i.id === id);
    if (!item || this.readOnly) return;
    const edit = this.textEditor(this.openDialog("Edit maths"), mathTex(item), "math", "LaTeX (editable)");
    edit.button("check", "Save", () => {
      const page = this.doc.pages[at];
      if (!page?.items?.some((i) => i.id === id)) return this.closeDialog();
      const tex = edit.value();
      if (!validTex(oneLine(tex))) return this.setStatus("That LaTeX can't go on a page: it may not be empty or contain $");
      this.closeDialog();
      this.commit(replacePage(this.doc, at, retypeset(page, id, tex)));
    }, undefined, "iw-primary");
  }

  private showResult(out: HTMLElement, text: string, kind: RecognizeKind, sel: Selection) {
    const { value, button } = this.textEditor(out, text, kind, "Recognised text (editable)");
    if (kind === "math") {
      // Swap the handwriting for typeset maths in the same place, as one undo step.
      button("text", "Place on page", () => this.placeMath(sel, value()), "Replaces the handwriting with typeset maths. Undo brings the ink back.", "iw-primary");
    }
    if (this.opts.onNote) {
      button("text", "Insert into note", () => {
        this.closeDialog();
        this.addToNote(toMarkdown(value(), kind));
      }, "Adds it to the note's Markdown above the page, where search and the graph see it. Tap it there to edit, or Undo to take it out.", "iw-primary");
    }
    button("copy", "Copy", () => {
      void navigator.clipboard?.writeText(toMarkdown(value(), kind)).catch(() => undefined);
      this.setStatus("Copied");
    });
  }

  /** Replace the selected ink with typeset maths where it was written. */
  private placeMath(sel: Selection, tex: string) {
    const page = this.doc.pages[sel.page];
    const ink = page && selectionBox(page, sel.ids);
    if (!ink) return this.setStatus("The handwriting is gone: select it again");
    const r = typesetMath(page, sel.ids, tex, mathBox(ink));
    if (!r.id) return this.setStatus("That LaTeX can't go on a page: it may not contain $");
    this.closeDialog();
    this.setSelection(undefined);
    this.commit(replacePage(this.doc, sel.page, r.page));
    this.setSelection({ page: sel.page, ids: [r.id] });
    this.setStatus("Maths placed on the page");
  }

  private openDialog(title: string) {
    this.closeDialog();
    const d = this.el.ownerDocument;
    const box = el(d, "div", "iw-dialog", this.el);
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", title);
    for (const type of ["pointerdown", "pointermove", "wheel"]) box.addEventListener(type, (e) => e.stopPropagation());
    const head = el(d, "div", "iw-dialog-head", box);
    el(d, "strong", "", head, title);
    iconButton(head, this.toolbar.tips, "x", "Close", () => this.closeDialog());
    this.dialog = box;
    // Its height changes as the result and the LaTeX preview arrive: place it again each time.
    if (typeof ResizeObserver !== "undefined") {
      this.dialogRo = new ResizeObserver(() => this.positionDialog());
      this.dialogRo.observe(box);
    }
    this.positionDialog();
    return box;
  }

  private closeDialog() {
    this.dialogRo?.disconnect();
    this.dialogRo = undefined;
    this.dialog?.remove();
    this.dialog = undefined;
  }

  /** Keep the card clear of the writing it reads, its rotate handle and its bar. */
  private positionDialog() {
    const box = this.dialog;
    const sel = this.selection;
    const page = sel && this.doc.pages[sel.page];
    const ink = page && selectionBox(page, sel.ids);
    if (!box || !sel || !ink) return;
    const area = this.el.getBoundingClientRect();
    const stage = this.stage.getBoundingClientRect();
    const o = this.renderer.docLayout.origins[sel.page];
    const v = this.renderer.view;
    const dx = stage.left - area.left, dy = stage.top - area.top;
    const l = dx + (o.x + ink.x) * v.scale + v.x, t = dy + (o.y + ink.y) * v.scale + v.y;
    const r = l + ink.w * v.scale, b = t + ink.h * v.scale;
    const avoid = [{ x: l - 8, y: t - ROTATE_OFFSET - 12, w: r - l + 16, h: b - t + ROTATE_OFFSET + 20 }];
    let below = b + 10;
    if (!this.selBar.hidden) {
      const bar = this.selBar.getBoundingClientRect();
      avoid.push({ x: bar.left - area.left, y: bar.top - area.top, w: bar.width, h: bar.height });
      below = Math.max(below, bar.bottom - area.top + 10);
    }
    const card = { w: box.offsetWidth, h: box.offsetHeight };
    const mid = (l + r) / 2 - card.w / 2;
    const at = clearSlot({ w: area.width, h: area.height }, card, avoid, [
      { x: (area.width - card.w) / 2, y: 72 }, // the usual place, top centre
      { x: mid, y: below },
      { x: mid, y: t - ROTATE_OFFSET - 14 - card.h },
      { x: r + 12, y: 72 },
      { x: l - 12 - card.w, y: 72 },
    ]);
    box.style.left = `${Math.round(at.x)}px`;
    box.style.top = `${Math.round(at.y)}px`;
    box.style.transform = "none";
  }

  // --- chrome -----------------------------------------------------------------------

  private refreshChrome() {
    this.toolbar.refresh();
    this.refreshRegions();
    this.renderSelBar();
    this.pages.update();
  }

  private refreshRegions() {
    const regions: { page: number; box: Box }[] = [];
    this.doc.pages.forEach((p, i) => {
      for (const r of p.regions) {
        const box = regionBox(p, r);
        if (box) regions.push({ page: i, box });
      }
    });
    const sel = this.selection;
    const page = sel && this.doc.pages[sel.page];
    const box = page && selectionBox(page, sel.ids);
    this.renderer.setOverlay({ ...this.renderer.overlay, regions, selection: this.selectionOverlay(sel) });
    this.positionSelBar();
  }

  private renderSelBar() {
    const bar = this.selBar;
    // Hosts (Obsidian) show tooltips on hover and hide them on mouseout; a
    // button removed while hovered would leave one stranded.
    for (const b of Array.from(bar.children)) {
      b.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      b.dispatchEvent(new MouseEvent("mouseleave"));
    }
    this.toolbar.tips.hide();
    bar.replaceChildren();
    const sel = this.selection;
    bar.hidden = !sel;
    if (!sel) return;
    const tips = this.toolbar.tips;
    const add = (iconName: string, label: string, run: () => void, desc?: string, text?: string) =>
      iconButton(bar, tips, iconName, label, run, { desc, text });
    // Links, recognition and styles are about ink: a pictures-only selection skips them.
    const chosen = new Set(sel.ids);
    const ink = this.doc.pages[sel.page].strokes.some((s) => chosen.has(s.id));
    const only = sel.ids.length === 1 ? this.doc.pages[sel.page].items?.find((i) => i.id === sel.ids[0]) : undefined;
    if (only && isMath(only)) add("pencil", "Edit maths", () => this.editMath(sel.page, only.id), "Change its LaTeX.", "Edit");
    for (const r of this.regionsInSelection()) {
      if (r.target && this.opts.openLink) {
        const target = r.target;
        add("open", `Open ${target}`, () => this.opts.openLink!(target), "Open the linked note.", target.split("|").pop()!.split("/").pop());
      }
      add("unlink", "Remove this link", () => this.editSelection((p) => unlink(p, r.id)));
    }
    if (ink && this.opts.pickLink) add("link", "Link to note", () => void this.linkSelection(), "Turn this ink into a link the graph and backlinks see.", "Link");
    if (ink && this.opts.copyBlockLink) add("link", "Copy block link", () => this.copyLink(), "Copy a link that embeds this ink in any note.", "Copy link");
    if (ink && this.opts.recognize) {
      add("text", "Convert to text", () => void this.convert("text"), "Read the handwriting and add it to the note. Free, no key needed (or your AI provider, in settings).", "To text");
      add("text", "Convert to LaTeX", () => void this.convert("math"), "Read handwritten maths as LaTeX with your AI provider (Claude, Gemini, OpenAI or compatible).", "To LaTeX");
    }
    for (const c of ink ? this.prefs.palette.slice(0, 4) : []) {
      const b = el(this.el.ownerDocument, "button", "iw-swatch", bar);
      b.type = "button";
      b.style.setProperty("--swatch", c === "auto" ? "var(--iw-ink)" : c);
      b.setAttribute("aria-label", `Recolour ${c === "auto" ? "to ink" : c}`);
      b.addEventListener("click", () => this.editSelection((p, ids) => recolor(p, ids, c as Colour)));
    }
    if (ink) {
      const styleButton = add("style", "Change style", () => {
        const s = this.selection;
        const first = s && this.doc.pages[s.page].strokes.find((x) => s.ids.includes(x.id));
        if (!first) return;
        const key = `restyle:${Math.random()}`;
        this.toolbar.openRestyle(styleButton, first.style, (patch: StylePatch) => this.editSelection((p, ids) => restyle(p, ids, patch), key));
      }, "Pen, width, opacity, line and colour.");
    }
    add("cut", "Cut", () => this.copySelection(true));
    add("copy", "Copy", () => this.copySelection(false), "Paste with the lasso panel or Ctrl+V, here or in another notebook.");
    add("plus", "Duplicate", () => {
      const s = this.selection!;
      const page = this.doc.pages[s.page];
      // Duplicating the copy again repeats however that copy was moved,
      // turned or resized: rows, grids, rings and nested spirals.
      const last = this.iwLastCopy;
      const same = last && last.page === s.page && last.to.length === s.ids.length && last.to.every((id) => s.ids.includes(id));
      const step = same ? stepBetween(page, last.from, last.to) : undefined;
      const r = step ? repeatStep(page, s.ids, step) : duplicate(page, s.ids);
      if (!r.ids.length) return;
      this.commit(replacePage(this.doc, s.page, r.page));
      this.iwLastCopy = { page: s.page, from: [...s.ids], to: r.ids };
      this.setSelection({ page: s.page, ids: r.ids });
    }, "Tap again to repeat the copy's move and turn.");
    add("trash", "Delete", () => this.deleteSelection());
    add("x", "Done", () => this.setSelection(undefined));
    this.positionSelBar();
  }

  /** Below the selection (the rotate handle sits above it), or above if there is no room. */
  private positionSelBar() {
    const sel = this.selection;
    if (!sel || this.selBar.hidden) return;
    const page = this.doc.pages[sel.page];
    const box = page && selectionBox(page, sel.ids);
    if (!box) return;
    const o = this.renderer.docLayout.origins[sel.page];
    const v = this.renderer.view;
    const h = this.selBar.offsetHeight || 50;
    const w = this.selBar.offsetWidth || 320;
    const below = (o.y + box.y + box.h) * v.scale + v.y + 18;
    const above = (o.y + box.y) * v.scale + v.y - h - ROTATE_OFFSET - 22;
    const top = below + h < this.renderer.height - 4 || above < 4 ? Math.min(below, this.renderer.height - h - 4) : above;
    const left = (o.x + box.x) * v.scale + v.x;
    this.selBar.style.left = `${Math.max(4, Math.min(left, this.renderer.width - w - 4))}px`;
    this.selBar.style.top = `${Math.max(4, top)}px`;
  }
}
