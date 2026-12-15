// The notebook view: an Obsidian TextFileView whose text is the notebook
// Markdown. Obsidian owns reading, debounced saving and external reloads.
import { MarkdownRenderer, Notice, TextFileView, TFile, finishRenderMath, loadMathJax, renderMath, type Menu, type WorkspaceLeaf } from "obsidian";
import { FormatError, appendToHead, findLinkLines, headBody, parseNotebook, serializeNotebook, validTarget } from "../core/format";
import { mergeDocs, replacePage, setPreview } from "../core/notebook";
import { regionSignature, regionSvg } from "../core/svg";
import { isMath, type Doc } from "../core/types";
import { InkCanvas } from "../engine/ink-canvas";
import { coveredSides } from "../engine/viewport";
import type InkweavePlugin from "./main";
import { LinkPicker } from "./link-picker";
import { VaultPictures } from "./pictures";
import { VaultTemplates } from "./templates";
import { startRecording } from "./recorder";
import { recognize } from "./recognizer";

/** On <body> while a notebook is full screen: Obsidian's tabs, header and status bar are hidden. */
export const FULLSCREEN = "iw-fullscreen";

const NOTE_OPEN_KEY = "inkweave-note-open";

export const VIEW_TYPE = "inkweave-notebook";
const PREVIEW_DELAY = 1200;

/** A document and the exact text it was read from or written as. */
type Snapshot = { doc: Doc; text: string };

// Own fields are prefixed `iw`: TextFileView keeps undocumented fields
// (dirty, saving, saveAgain, lastSavedData, data, ...) on the same object, and
// a clash silently breaks saving.
export class NotebookView extends TextFileView {
  canvas?: InkCanvas;
  private iwHead = "";
  private iwPictures?: VaultPictures;
  private iwBroken = false;
  /** What is on disk, as this view last read or wrote it. Base for merges. */
  private iwSaved?: Snapshot;
  /** The last getViewData() result; becomes `saved` once a save completes. */
  private iwSerialized?: Snapshot;
  private iwPreviewTimer = 0;
  private iwDeferTimer = 0;
  /** Disk text waiting to be merged; saving would move the merge base. */
  private iwPendingExternal?: string;
  private iwSaving: Promise<void> = Promise.resolve();
  private iwClosing = false;
  private iwPreviewRun?: Promise<void>;
  private iwPreviewAgain = false;
  /** Region id -> generated SVG path and the ink signature it shows. */
  private iwPreviews = new Map<string, { path: string; sig: string }>();
  private iwPendingState?: Record<string, unknown>;
  /** The note text last rendered above the pages, to skip identical renders. */
  private iwNoteShown?: string;

  constructor(leaf: WorkspaceLeaf, private plugin: InkweavePlugin) {
    super(leaf);
  }

  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return this.file?.basename ?? "Notebook";
  }
  getIcon() {
    return "pen-tool";
  }

  async onOpen() {
    this.contentEl.addClass("iw-host");
    const s = this.plugin.settings;
    const pictures = (this.iwPictures = new VaultPictures(this.app, () => this.file?.path ?? ""));
    // A failed pick (unreadable PDF, broken image) should say so, not fail silently.
    const tryPick = async <T>(pick: () => Promise<T | undefined>, what: string) => {
      try {
        return await pick();
      } catch (e) {
        new Notice(`Inkweave couldn't read that ${what}: ${(e as Error).message}`);
        return undefined;
      }
    };
    this.canvas = new InkCanvas(this.contentEl, { pages: [] }, {
      prefs: s.prefs,
      input: s.input,
      penSeen: this.plugin.penSeen,
      onPenSeen: () => this.plugin.rememberPen(),
      penHelper: this.plugin.penHelper,
      onPrefs: (prefs, input) => this.plugin.updateSettings({ prefs, input }),
      onChange: () => {
        this.canvas?.setStatus("Saving…");
        this.requestSave();
        this.schedulePreviews();
      },
      pickLink: async () => {
        const target = await new LinkPicker(this.app, this.file?.path ?? "").pick();
        if (target === undefined || validTarget(target)) return target;
        new Notice("Inkweave can't link to a note whose name contains ]. Rename the note first.");
        return undefined;
      },
      openLink: (target) => void this.app.workspace.openLinkText(target.split("|")[0], this.file?.path ?? "", false),
      copyBlockLink: (id) => this.copyBlockLink(id),
      probe: () => this.plugin.openProbe(),
      recognize: (input, kind) => recognize(this.app, this.plugin.settings.recognition, input, kind),
      insertText: (markdown) => this.insertText(markdown),
      renderMarkdown: (markdown, into) => {
        into.addClass("markdown-rendered");
        void MarkdownRenderer.render(this.app, markdown, into, this.file?.path ?? "", this);
      },
      // Maths placed on a page, typeset the way the note's own $$…$$ is.
      typesetMath: async (tex, into) => {
        await loadMathJax();
        into.appendChild(renderMath(tex, true));
        await finishRenderMath();
      },
      loadPicture: pictures.load,
      loadText: pictures.text,
      outline: (file) => pictures.outline(file),
      openUrl: (url) => window.open(url, "_blank", "noopener"),
      pickPicture: () => tryPick(() => pictures.pickPicture(), "picture"),
      pickPdf: () => tryPick(() => pictures.pickPdf(), "PDF"),
      importFile: (file) => pictures.importFile(file),
      templates: new VaultTemplates(this.app, () => this.file?.path ?? ""),
      fullscreen: {
        active: () => document.body.classList.contains(FULLSCREEN),
        toggle: () => {
          const on = !document.body.classList.contains(FULLSCREEN);
          document.body.classList.toggle(FULLSCREEN, on);
          if (on) {
            this.app.workspace.leftSplit?.collapse();
            this.app.workspace.rightSplit?.collapse();
          }
          // The pages area changed size: fit again.
          window.dispatchEvent(new Event("resize"));
        },
      },
      record: () =>
        startRecording(async (blob, ext) => {
          const link = await pictures.saveRecording(blob, ext);
          this.insertText(`![[${link}]]`);
        }),
    });
    // An edited picture or PDF this notebook shows repaints from the new file.
    // Other files (our own SVG previews included) are none of its business.
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (!(f instanceof TFile) || f.extension === "md" || !this.canvas) return;
        const srcs = new Set(this.canvas.doc.pages.flatMap((p) => (p.items ?? []).filter((i) => !isMath(i)).map((i) => i.src)));
        const users = pictures.usersOf(f, srcs);
        if (!users.length) return;
        pictures.drop(f);
        for (const src of users) {
          this.canvas.pictures.forget(src);
          this.canvas.forgetText(src);
        }
      }),
    );
    this.watchDrawers();
  }

  /**
   * Obsidian mobile's sidebars are drawers that float over the view unless
   * pinned. While one is open, the pages move into the room beside it (the
   * editor's resize refits them) and fit back when it closes. Desktop
   * sidebars already resize the view, and a pinned drawer covers nothing.
   */
  private watchDrawers() {
    const drawers = Array.from(document.querySelectorAll<HTMLElement>(".workspace-drawer"));
    if (!drawers.length) return;
    const host = this.contentEl;
    const update = () => {
      const box = host.getBoundingClientRect();
      const open = drawers.filter((d) => getComputedStyle(d).display !== "none").map((d) => d.getBoundingClientRect());
      const { left, right } = coveredSides(box, open);
      const pad = (px: number) => (px > 0 ? `${Math.round(px)}px` : "");
      if (host.style.paddingLeft !== pad(left)) host.style.paddingLeft = pad(left);
      if (host.style.paddingRight !== pad(right)) host.style.paddingRight = pad(right);
    };
    // The drawer slides in: measure now and once it has settled.
    let settle = 0;
    const changed = () => {
      update();
      window.clearTimeout(settle);
      settle = window.setTimeout(update, 400);
    };
    const watch = new MutationObserver(changed);
    for (const d of drawers) watch.observe(d, { attributes: true, attributeFilter: ["class", "style"] });
    watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    this.registerEvent(this.app.workspace.on("resize", changed));
    this.register(() => {
      watch.disconnect();
      window.clearTimeout(settle);
    });
    changed();
  }

  /** Recognised text goes into the note's own Markdown, saved at once. */
  private insertText(markdown: string) {
    if (this.iwBroken) return void new Notice("Inkweave: fix the notebook before adding text to it.");
    this.iwHead = appendToHead(this.iwHead, markdown);
    this.renderNote();
    // Not ink, so the close-time "unsaved ink" check would miss it: save now.
    void this.save();
  }

  /** Show the note's Markdown (without frontmatter) above the pages, collapsible. */
  private renderNote() {
    const slot = this.canvas?.noteSlot;
    if (!slot) return;
    const body = headBody(this.iwHead);
    if (body === this.iwNoteShown) return;
    this.iwNoteShown = body;
    slot.empty();
    slot.hidden = !body;
    if (!body) return;
    const details = slot.createEl("details", { cls: "iw-note-details" });
    details.open = window.localStorage.getItem(NOTE_OPEN_KEY) !== "0";
    details.addEventListener("toggle", () => window.localStorage.setItem(NOTE_OPEN_KEY, details.open ? "1" : "0"));
    details.createEl("summary", { text: "Note text" });
    const out = details.createDiv({ cls: "iw-note-body markdown-rendered" });
    void MarkdownRenderer.render(this.app, body, out, this.file?.path ?? "", this);
  }

  async onClose() {
    // Full screen belongs to a notebook: leaving it brings Obsidian back.
    if (!this.app.workspace.getLeavesOfType(this.getViewType()).some((l) => l !== this.leaf)) document.body.classList.remove(FULLSCREEN);
    window.clearTimeout(this.iwPreviewTimer);
    window.clearTimeout(this.iwDeferTimer);
    // Merge a disk change still waiting for a gesture, then write strokes
    // still inside the save debounce while the editor exists: after
    // destroy() there is nothing left to serialise.
    this.iwClosing = true;
    if (this.iwPendingExternal !== undefined) this.setViewData(this.iwPendingExternal, false);
    if (this.file && this.hasUnsavedInk) await this.save();
    await super.onClose();
    this.canvas?.destroy();
    this.canvas = undefined;
    this.iwPictures?.destroy();
    this.iwPictures = undefined;
  }

  /** Edits made in this view that are not on disk yet. */
  get hasUnsavedInk() {
    return !!this.canvas && !!this.iwSaved && this.canvas.committedDoc !== this.iwSaved.doc;
  }

  // --- TextFileView contract --------------------------------------------------

  getViewData(): string {
    // Never overwrite a file we could not read, or write before it loaded.
    if (this.iwBroken || !this.canvas || !this.canvas.committedDoc.pages.length) return this.data;
    // Mid-gesture, write the state before it: a cancelled erase or lasso
    // must not reach the disk.
    const doc = this.canvas.committedDoc;
    const text = serializeNotebook(this.iwHead, doc);
    this.iwSerialized = { doc, text };
    return text;
  }

  setViewData(data: string, clear: boolean): void {
    this.data = data;
    const canvas = this.canvas;
    if (!canvas) return;
    window.clearTimeout(this.iwDeferTimer);
    this.iwPendingExternal = undefined;
    // Our own write coming back, or nothing new on disk.
    if (!clear && !this.iwBroken && data === this.iwSaved?.text) return;
    // Don't yank the document from under the pen: merge once the gesture
    // ends. Until then saves are held (see save()), so the merge base stays
    // the version this disk text was derived from.
    if (!clear && canvas.busy && !this.iwClosing) {
      this.iwPendingExternal = data;
      this.iwDeferTimer = window.setTimeout(() => this.setViewData(data, false), 100);
      return;
    }
    let parsed: ReturnType<typeof parseNotebook>;
    try {
      parsed = parseNotebook(data);
    } catch (e) {
      this.iwBroken = true;
      const why = e instanceof FormatError ? e.message : String(e);
      canvas.setReadOnly(`This notebook could not be read, so editing is paused to protect it. ${why}. Use "Open as Markdown" to fix it.`);
      return;
    }
    // Unsaved local edits plus a change on disk (Sync, another pane): merge,
    // rather than letting either side silently win. While the file was
    // unreadable, `saved` still holds the last good version: ink drawn before
    // it broke merges in once it is fixed.
    const base = !clear ? this.iwSaved : undefined;
    const doc = base && canvas.doc !== base.doc ? mergeDocs(base.doc, canvas.doc, parsed.doc) : parsed.doc;
    this.iwHead = parsed.head;
    this.renderNote();
    this.iwBroken = false;
    this.iwSaved = { doc: parsed.doc, text: data };
    canvas.setReadOnly(undefined);
    canvas.setDoc(doc, { external: true });
    if (clear) this.iwPreviews.clear();
    for (const r of parsed.doc.pages.flatMap((p) => p.regions))
      if (r.preview && !this.iwPreviews.has(r.id)) this.iwPreviews.set(r.id, { path: r.preview, sig: "" });
    if (parsed.warnings.length) new Notice(`Inkweave: ${parsed.warnings.join("; ")}`);
    if (doc !== parsed.doc) {
      canvas.setStatus("Merged with changes on disk");
      this.requestSave();
    } else canvas.setStatus("");
    this.applyPendingState();
  }

  clear(): void {
    window.clearTimeout(this.iwPreviewTimer);
    window.clearTimeout(this.iwDeferTimer);
    this.iwPendingExternal = undefined;
    // Drop the old file's ink, so a late save cannot write it into the next file
    // (getViewData refuses an empty document).
    this.canvas?.setDoc({ pages: [] }, { external: true });
    this.iwHead = "";
    this.renderNote();
    this.iwBroken = false;
    this.iwSaved = undefined;
    this.iwSerialized = undefined;
    this.iwPreviews.clear();
  }

  /** Saves run one at a time, so each completed write sets `saved` to exactly what it wrote. */
  save(clear?: boolean): Promise<void> {
    const run = this.iwSaving.then(() => this.saveNow(clear));
    this.iwSaving = run.catch(() => undefined);
    return run;
  }

  private async saveNow(clear?: boolean) {
    // A disk change is waiting to merge: writing now would overwrite it and
    // make the merge treat our saved strokes as deleted. The merge saves.
    if (this.iwPendingExternal !== undefined) return;
    this.iwSerialized = undefined;
    await super.save(clear);
    if (this.iwSerialized) this.iwSaved = this.iwSerialized;
    this.canvas?.setStatus(this.hasUnsavedInk ? "Saving…" : "Saved");
  }

  onPaneMenu(menu: Menu, source: string) {
    menu.addItem((item) =>
      item
        .setTitle("Open as Markdown")
        .setIcon("file-text")
        .setSection("pane")
        .onClick(() => void this.plugin.openAsMarkdown(this.leaf)),
    );
    super.onPaneMenu(menu, source);
  }

  // --- navigation -----------------------------------------------------------------

  /**
   * Backlinks pass a text match, block links pass a subpath (#^iw-...).
   * Either way, find the excerpt and scroll to it.
   */
  setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    if (state && typeof state === "object") {
      this.iwPendingState = state as Record<string, unknown>;
      this.applyPendingState();
    }
  }

  private applyPendingState() {
    const s = this.iwPendingState;
    if (!s || !this.canvas || !this.canvas.doc.pages.length) return;
    this.iwPendingState = undefined;
    // A page tapped in Reading view or an embed.
    if (typeof s.iwPage === "number") {
      const page = s.iwPage;
      window.setTimeout(() => this.canvas?.goToPage(page), 30);
      return;
    }
    const id = this.regionFromState(s);
    if (id) window.setTimeout(() => this.canvas?.reveal(id), 30);
  }

  private regionFromState(s: Record<string, unknown>): string | undefined {
    const sub = typeof s.subpath === "string" ? /#\^iw-([a-z0-9]+)/.exec(s.subpath) : null;
    if (sub) return sub[1];
    let line = typeof s.line === "number" ? s.line : undefined;
    const match = s.match as { matches?: [number, number][] } | undefined;
    // Offsets and lines refer to the file as Obsidian indexed it: our last save.
    const text = this.iwSaved?.text ?? this.data;
    if (line === undefined && match?.matches?.length) {
      const offset = match.matches[0][0];
      line = text.slice(0, offset).split("\n").length - 1;
    }
    if (line === undefined) return undefined;
    for (const [id, l] of findLinkLines(text)) if (l === line) return id;
  }

  private copyBlockLink(regionId: string) {
    if (!this.file) return;
    const link = `[[${this.app.metadataCache.fileToLinktext(this.file, "")}#^iw-${regionId}]]`;
    void navigator.clipboard.writeText(link).then(
      () => new Notice(`Copied ${link}. Put ! in front to embed the handwriting.`),
      () => new Notice(`Copy this link: ${link}`, 10000),
    );
    // The block line must exist on disk before the link resolves.
    this.requestSave();
  }

  // --- linked excerpt previews (SVG attachments) -------------------------------

  private schedulePreviews() {
    window.clearTimeout(this.iwPreviewTimer);
    this.iwPreviewTimer = window.setTimeout(() => this.updatePreviews(), PREVIEW_DELAY);
  }

  /** One run at a time; a request during a run queues one more. */
  private updatePreviews() {
    if (this.iwPreviewRun) {
      this.iwPreviewAgain = true;
      return;
    }
    this.iwPreviewRun = this.writePreviews()
      .catch((e) => console.warn("Inkweave: previews failed", e))
      .finally(() => {
        this.iwPreviewRun = undefined;
        if (this.iwPreviewAgain) {
          this.iwPreviewAgain = false;
          this.schedulePreviews();
        }
      });
  }

  /** A preview file this view generated for the region (never a user's note). */
  private ownPreview(path: string | undefined, regionId: string): TFile | undefined {
    const f = path ? this.app.vault.getAbstractFileByPath(path) : null;
    return f instanceof TFile && f.extension === "svg" && f.basename.includes(`iw-${regionId}`) ? f : undefined;
  }

  private async writePreviews() {
    const file = this.file;
    const canvas = this.canvas;
    if (!file || !canvas || this.iwBroken) return;
    // The leaf can switch files or close while we await the vault.
    const current = () => this.file === file && this.canvas === canvas;
    let doc: Doc = canvas.doc;
    const start = doc;
    const live = new Set<string>();
    for (let i = 0; i < doc.pages.length; i++) {
      for (const region of doc.pages[i].regions) {
        live.add(region.id);
        const page = doc.pages[i];
        const sig = regionSignature(page, region);
        const known = this.iwPreviews.get(region.id);
        const existing = this.ownPreview(known?.path, region.id);
        if (existing && known!.sig === sig) {
          if (region.preview !== existing.path) doc = replacePage(doc, i, setPreview(page, region.id, existing.path));
          continue;
        }
        const svg = regionSvg(page, region);
        if (!svg) continue;
        try {
          let path: string;
          if (existing) {
            await this.app.vault.modify(existing, svg);
            path = existing.path;
          } else {
            path = await this.app.fileManager.getAvailablePathForAttachment(`${file.basename} iw-${region.id}.svg`, file.path);
            if (!current()) return;
            await this.app.vault.create(path, svg);
          }
          if (!current()) return;
          this.iwPreviews.set(region.id, { path, sig });
          if (region.preview !== path) doc = replacePage(doc, i, setPreview(doc.pages[i], region.id, path));
        } catch (e) {
          console.warn("Inkweave: could not write preview", e);
        }
      }
    }
    // Remove previews whose link is gone. They go to the trash, and are
    // regenerated if Undo brings the link back.
    for (const [id, p] of [...this.iwPreviews]) {
      if (live.has(id)) continue;
      this.iwPreviews.delete(id);
      const f = this.ownPreview(p.path, id);
      if (f) await this.app.fileManager.trashFile(f);
      if (!current()) return;
    }
    // Apply only if nothing changed meanwhile and no stroke is in progress
    // (replacing the document would cancel it); otherwise try again soon.
    if (doc === start) return;
    if (canvas.doc === start && !canvas.busy) {
      canvas.setDoc(doc);
      this.requestSave();
    } else this.iwPreviewAgain = true;
  }
}
