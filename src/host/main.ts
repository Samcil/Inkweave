// Obsidian lifecycle: view registration, commands, settings and routing
// notebook files into the ink view. Everything else lives in core/ and engine/.
import { MarkdownView, Modal, Notice, Plugin, TFile, WorkspaceLeaf, editorInfoField, normalizePath, type ViewState } from "obsidian";
import { FRONTMATTER_KEY, FRONTMATTER_VALUE, isNotebookFrontmatter, newNotebookText } from "../core/format";
import { connectPenHelper } from "../engine/pen-helper";
import { PenProbe } from "../engine/probe";
import { DEFAULT_SETTINGS, InkweaveSettingTab, validateSettings, type Settings } from "./settings";
import { foldPageData } from "./fold";
import { registerReading } from "./reading";
import { FULLSCREEN, NotebookView, VIEW_TYPE } from "./view";

/** Quiet time before changed settings are written to data.json. */
const SAVE_SETTLE_MS = 400;

export default class InkweavePlugin extends Plugin {
  settings: Settings = DEFAULT_SETTINGS;
  /** Leaves the user switched to Markdown, keyed to the file they show. */
  private markdownLeaves = new WeakMap<WorkspaceLeaf, string>();
  /** Shared by every open notebook; connects only on a tablet where the helper was set up. */
  readonly penHelper = connectPenHelper(window);

  async onload() {
    this.settings = validateSettings(await this.loadData());
    this.registerView(VIEW_TYPE, (leaf) => new NotebookView(leaf, this));
    this.addSettingTab(new InkweaveSettingTab(this.app, this));
    this.routeNotebooks();
    // Reading view, embeds and hover previews draw the pages; a tap opens the notebook there.
    registerReading(this, (path, page) => void this.app.workspace.openLinkText(path, "", false, { eState: { iwPage: page } }));
    // Opened as Markdown, the page data folds into one line with a way back.
    this.registerEditorExtension(
      foldPageData((view) => {
        const info = view.state.field(editorInfoField, false);
        if (info instanceof MarkdownView && info.file) void this.makeNotebook(info.file, info.leaf);
      }),
    );

    this.addRibbonIcon("pen-tool", "New Inkweave notebook", () => void this.createNotebook());
    this.addCommand({ id: "new-notebook", name: "New notebook", callback: () => void this.createNotebook() });
    this.addCommand({ id: "pen-probe", name: "Open pen probe", callback: () => this.openProbe() });
    this.addCommand({
      id: "open-as-notebook",
      name: "Open current note as notebook",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const leaf = this.app.workspace.getMostRecentLeaf();
        if (!file || file.extension !== "md" || !leaf || leaf.view.getViewType() === VIEW_TYPE) return false;
        if (!checking) void this.makeNotebook(file, leaf);
        return true;
      },
    });
    this.addCommand({
      id: "open-guide",
      name: "Open guide",
      checkCallback: (checking) => {
        const canvas = this.app.workspace.getActiveViewOfType(NotebookView)?.canvas;
        if (!canvas) return false;
        if (!checking) canvas.openGuide();
        return true;
      },
    });
    this.addCommand({
      id: "open-as-markdown",
      name: "Open current notebook as Markdown",
      checkCallback: (checking) => {
        const leaf = this.app.workspace.getActiveViewOfType(NotebookView)?.leaf;
        if (!leaf) return false;
        if (!checking) void this.openAsMarkdown(leaf);
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file, _source, leaf) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        if (this.isNotebook(file)) return;
        menu.addItem((item) =>
          item
            .setTitle("Write in this note with Inkweave")
            .setIcon("pen-tool")
            .onClick(() => void this.makeNotebook(file, leaf ?? this.app.workspace.getLeaf(false))),
        );
      }),
    );
    this.registerEvent(
      this.app.metadataCache.on("changed", (file, _data, cache) => {
        if (isNotebookFrontmatter(cache.frontmatter)) this.notebooks.add(file.path);
        else this.notebooks.delete(file.path);
        this.routeLate(file);
      }),
    );
    this.registerEvent(this.app.vault.on("delete", (file) => void this.notebooks.delete(file.path)));
    this.registerEvent(
      this.app.vault.on("rename", (file, old) => {
        if (this.notebooks.delete(old)) this.notebooks.add(file.path);
      }),
    );
    // Follow theme changes: paper and "auto" ink colours come from CSS.
    this.registerEvent(this.app.workspace.on("css-change", () => this.forEachView((v) => v.canvas?.refreshTheme())));
  }

  /**
   * Settings change in memory at once; the file is written once they settle.
   * A slider drag sends dozens of changes a second, and writing data.json for
   * each one made the drag stutter on a tablet (and churned Sync).
   */
  async updateSettings(patch: Partial<Settings>) {
    this.settings = validateSettings({ ...this.settings, ...patch });
    if (patch.input) this.forEachView((v) => v.canvas?.configure({ input: this.settings.input }));
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.flushSettings(), SAVE_SETTLE_MS);
  }

  private saveTimer = 0;
  private async flushSettings() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    await this.saveData(this.settings);
  }

  onunload() {
    document.body.classList.remove(FULLSCREEN);
    // A change still waiting to be written is written now.
    if (this.saveTimer) void this.flushSettings();
  }

  private forEachView(fn: (v: NotebookView) => void) {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) if (leaf.view instanceof NotebookView) fn(leaf.view);
  }

  /**
   * Paths last seen as notebooks. getFileCache() returns null while a file
   * that was just written is re-indexed, which would otherwise open a
   * notebook as plain Markdown when it is reopened right after a save.
   */
  private notebooks = new Set<string>();

  /**
   * Leaves that opened a file before Obsidian had read it. A notebook that has
   * just arrived (Sync, an agent) can't be told from a plain note yet.
   */
  private unread = new WeakMap<WorkspaceLeaf, { state: ViewState; eState?: unknown; file: TFile; open: boolean }>();

  /**
   * A notebook still showing as Markdown moves to the ink view, once Obsidian
   * has read the file and finished opening the leaf. Either can come first,
   * and a leaf that is still opening ignores being moved.
   */
  private routeLate(file: TFile) {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const opened = this.unread.get(leaf);
      if (opened?.file !== file || !opened.open || !(leaf.view instanceof MarkdownView) || leaf.view.file !== file) continue;
      if (!this.app.metadataCache.getFileCache(file)) continue;
      this.unread.delete(leaf);
      if (this.isNotebook(file)) void leaf.setViewState(opened.state, opened.eState);
    }
  }

  /**
   * "A pen was used on this device." Kept in localStorage, not data.json:
   * plugin data syncs, and a phone without a pen should still draw with fingers.
   */
  get penSeen() {
    try {
      return window.localStorage.getItem("inkweave-pen-seen") === "1";
    } catch {
      return false;
    }
  }

  rememberPen() {
    try {
      window.localStorage.setItem("inkweave-pen-seen", "1");
    } catch {
      /* private mode: forget on restart */
    }
  }

  isNotebook(file: TFile) {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return this.notebooks.has(file.path);
    const yes = isNotebookFrontmatter(cache.frontmatter);
    if (yes) this.notebooks.add(file.path);
    else this.notebooks.delete(file.path);
    return yes;
  }

  /**
   * Open notebook files in the ink view. This wraps WorkspaceLeaf.setViewState
   * (as the Kanban and Excalidraw plugins do) instead of switching views on
   * file-open, because the navigation state Obsidian passes alongside, such as
   * a backlink match or a #^block subpath, would otherwise be lost.
   */
  private routeNotebooks() {
    const plugin = this;
    const proto = WorkspaceLeaf.prototype as WorkspaceLeaf & { setViewState(s: ViewState, e?: unknown): Promise<void> };
    const original = proto.setViewState;
    let active = true;
    const wrapper = function (this: WorkspaceLeaf, state: ViewState, eState?: unknown) {
      plugin.unread.delete(this);
      const path = (state.state as { file?: unknown } | undefined)?.file;
      if (active && plugin.settings.autoOpen && state.type === "markdown" && typeof path === "string" && plugin.markdownLeaves.get(this) !== path) {
        const file = plugin.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
          if (plugin.isNotebook(file)) state = { ...state, type: VIEW_TYPE };
          else if (!plugin.app.metadataCache.getFileCache(file)) {
            const opening = { state, eState, file, open: false };
            plugin.unread.set(this, opening);
            return original.call(this, state, eState).then(() => {
              opening.open = true;
              plugin.routeLate(file);
            });
          }
        }
      }
      return original.call(this, state, eState);
    };
    proto.setViewState = wrapper;
    // Another plugin may have wrapped setViewState after us. Restoring our
    // `original` then would remove their wrapper too, so only restore while we
    // are still the outermost; otherwise become a pass-through.
    this.register(() => {
      active = false;
      if (proto.setViewState === wrapper) proto.setViewState = original;
    });
  }

  async openAsMarkdown(leaf: WorkspaceLeaf) {
    const view = leaf.view as NotebookView;
    const file = view.file;
    if (!file) return;
    await view.save();
    this.markdownLeaves.set(leaf, file.path);
    await leaf.setViewState({ type: "markdown", state: { file: file.path, mode: "source" }, active: true });
  }

  /** Mark a note as a notebook, keeping its text, and open it for writing. */
  async makeNotebook(file: TFile, leaf: WorkspaceLeaf) {
    // processFrontMatter re-serialises the YAML; don't touch notebooks that
    // are already marked, so their text stays byte for byte.
    if (!this.isNotebook(file))
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        fm[FRONTMATTER_KEY] = FRONTMATTER_VALUE;
      });
    this.markdownLeaves.delete(leaf);
    await leaf.setViewState({ type: VIEW_TYPE, state: { file: file.path }, active: true });
  }

  async createNotebook() {
    const active = this.app.workspace.getActiveFile();
    const folder = this.app.fileManager.getNewFileParent(active?.path ?? "");
    const stamp = window.moment().format("YYYY-MM-DD HHmm");
    let path = normalizePath(`${folder.path}/Notebook ${stamp}.md`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder.path}/Notebook ${stamp} ${n}.md`);
    const file = await this.app.vault.create(path, newNotebookText("dots"));
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE, state: { file: file.path }, active: true });
    new Notice(`Created ${file.basename}`);
  }

  openProbe() {
    const modal = new (class extends Modal {
      probe?: PenProbe;
      onOpen() {
        this.modalEl.addClass("iw-probe-modal");
        this.probe = new PenProbe(this.contentEl);
      }
      onClose() {
        this.probe?.destroy();
      }
    })(this.app);
    modal.open();
  }
}
