import {
  App,
  TFile,
  FuzzySuggestModal,
  MarkdownView,
  setIcon,
  Plugin,
  Notice,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { transcribe, moveDraft } from "./transcribe";
import { startInk } from "./editor";
import { InkBlock, InlinePages } from "./inline";
import { Notebook } from "./model";
import { readPrefs, defaults } from "./preferences";
import { Storage } from "./storage";
import { Pad, report } from "./pad";
import { Layout, setLayout } from "./layout";

class LayoutPicker extends FuzzySuggestModal<Layout> {
  constructor(
    app: App,
    private file: TFile,
  ) {
    super(app);
    this.setPlaceholder("Choose the layout for this note…");
  }
  getItems(): Layout[] {
    return ["default", "dots", "ruled", "grid"];
  }
  getItemText(item: Layout) {
    return item === "default"
      ? "Default · Obsidian"
      : item[0].toUpperCase() + item.slice(1);
  }
  async onChooseItem(item: Layout) {
    try {
      await this.app.fileManager.processFrontMatter(this.file, (properties) =>
        setLayout(properties, item),
      );
      new Notice("Note layout · " + this.getItemText(item));
    } catch (error) {
      report(error);
    }
  }
}

export default class Inkweave extends Plugin {
  disabled: string[] = [];
  prefs = defaults();
  private pad?: Pad;
  private pages!: InlinePages;
  private opening = false;
  private ink?:
    Awaited<ReturnType<typeof startInk>> | ReturnType<typeof transcribe>;
  private loadingInk = false;
  private unloaded = false;
  private launchers = new Map<MarkdownView, HTMLElement>();
  async persist() {
    await this.saveData({ disabled: this.disabled, prefs: this.prefs });
  }
  async onload() {
    const data = await this.loadData();
    if (Array.isArray(data?.disabled))
      this.disabled = data.disabled.filter((name: string) => name !== "Pen");
    this.prefs = readPrefs(data?.prefs ?? {});
    const { workspace } = this.app;
    this.pages = new InlinePages(this.app);
    this.registerMarkdownCodeBlockProcessor("inkweave", (source, el, ctx) => {
      ctx.addChild(
        new InkBlock(
          el,
          this.app,
          this.pages,
          ctx.sourcePath,
          source,
          this.prefs,
          this.disabled,
          (prefs) => {
            this.prefs = readPrefs(prefs);
            this.persist().catch(report);
          },
        ),
      );
    });
    this.registerDomEvent(document, "visibilitychange", () => {
      if (document.hidden) {
        this.pages.flush();
        this.ink?.backup();
      }
    });
    this.addCommand({
      id: "note-layout",
      name: "Change note layout",
      callback: () => {
        const file = workspace.getActiveViewOfType(MarkdownView)?.file;
        if (file) new LayoutPicker(this.app, file).open();
        else new Notice("Open a Markdown note first.");
      },
    });
    this.registerEvent(
      workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension === "md")
          menu.addItem((item) =>
            item
              .setTitle("Change note layout")
              .setIcon("book-open")
              .onClick(() => new LayoutPicker(this.app, file).open()),
          );
      }),
    );
    const active = () => workspace.getActiveViewOfType(MarkdownView);
    this.addCommand({
      id: "editor-ink",
      name: "Insert an ink drawing as an SVG at cursor",
      callback: () => this.begin(active()),
    });
    this.addCommand({
      id: "editor-edit",
      name: "Edit ink at cursor",
      callback: () => this.begin(active(), true),
    });
    this.addCommand({
      id: "editor-text",
      name: "Handwriting to text",
      callback: () => this.text(active()),
    });
    const open = () => this.write(workspace.getActiveViewOfType(MarkdownView));
    this.addCommand({
      id: "write-inline",
      name: "Add a drawing sheet",
      callback: open,
    });
    this.addRibbonIcon("pen-tool", "Handwriting to text", () =>
      this.text(active()),
    );
    this.addCommand({
      id: "write",
      name: "Open full-screen pad for a non-inline note",
      callback: () =>
        this.write(workspace.getActiveViewOfType(MarkdownView), false),
    });
    this.addSettingTab(new Options(this.app, this));
    this.registerEvent(workspace.on("layout-change", () => this.attach()));
    this.registerEvent(workspace.on("file-open", () => this.attach()));
    this.registerEvent(workspace.on("active-leaf-change", () => this.attach()));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        try {
          moveDraft(this.app, oldPath, file.path);
        } catch (error) {
          report(error);
        }
      }),
    );
    workspace.onLayoutReady(() => this.attach());
  }
  async begin(view: MarkdownView | null, edit = false) {
    if (!view || view.getMode() !== "source")
      return void new Notice("Switch to Editing view first.");
    if (this.loadingInk) return;
    if (this.ink?.view === view && this.ink.current() && "text" in this.ink)
      return;
    if (this.ink && !this.ink.dispose()) return;
    this.loadingInk = true;
    try {
      this.ink = await startInk(
        this.app,
        view,
        this.prefs,
        this.disabled,
        edit,
        () => {
          this.ink = undefined;
        },
      );
      if (this.unloaded || !this.ink.current()) this.ink.dispose(true);
    } catch (error) {
      report(error);
    } finally {
      this.loadingInk = false;
    }
  }
  async text(view: MarkdownView | null) {
    if (!view?.file) return void new Notice("Open a Markdown note first.");
    if (this.loadingInk || this.unloaded) return;
    if (this.ink?.view === view && this.ink.current() && !("text" in this.ink))
      return;
    if (this.ink && !this.ink.dispose()) return;
    this.loadingInk = true;
    try {
      if (view.getMode() !== "source") {
        const { leaf, file } = view;
        const state = leaf.getViewState();
        await leaf.setViewState({
          ...state,
          state: { ...state.state, mode: "source" },
        });
        if (
          this.unloaded ||
          !(leaf.view instanceof MarkdownView) ||
          leaf.view.file !== file
        )
          return;
        view = leaf.view;
      }
      this.ink = transcribe(
        this.app,
        view,
        this.prefs,
        this.disabled,
        () => {
          this.ink = undefined;
        },
        () => this.persist().catch(report),
      );
    } catch (error) {
      report(error);
    } finally {
      this.loadingInk = false;
    }
  }
  attach() {
    if (this.ink && !this.ink.current()) this.ink.dispose(true);
    const views = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(({ view }) => {
      if (!(view instanceof MarkdownView)) return;
      views.add(view);
      const source = view.getMode() === "source";
      const old = this.launchers.get(view);
      if (old?.isConnected && old.dataset.source === String(source)) return;
      old?.remove();
      const group = view.containerEl.createDiv("iw-launchers");
      group.dataset.source = String(source);
      const add = (label: string, icon: string, run: () => void) => {
        const button = group.createEl("button", {
          cls: "iw-write",
          attr: { type: "button", "aria-label": label, title: label },
        });
        setIcon(button, icon);
        button.append(label);
        button.onclick = run;
      };
      add("Write", "pen-tool", () => this.text(view));
      this.launchers.set(view, group);
    });
    for (const [view, b] of this.launchers)
      if (!views.has(view)) {
        b.remove();
        this.launchers.delete(view);
      }
  }
  async write(view: MarkdownView | null, inline = true) {
    const file = view?.file;
    if (!file || !view) {
      new Notice("Open a Markdown note first.");
      return;
    }
    const current = view.containerEl.querySelector(".iw-inline");
    if (current) {
      if (!inline) new Notice("This note already has an inline editor.");
      current.scrollIntoView({ block: "center" });
      return;
    }
    if (this.opening || this.pad) return;
    this.opening = true;
    try {
      if (view.getMode() === "source") await view.save();
      const store = new Storage(this.app.vault, file);
      const book = new Notebook(await store.load());
      if (store.isInline) {
        new Notice(
          "Ink is already in this note. Switch to Reading view to write.",
        );
        return;
      }
      if (inline) {
        if (!store.original) book.page.paper = "default";
        await store.save(book.page, true);
        new Notice("Ink ready. Use Reading view if you see the code block.");
        return;
      }
      this.prefs.mode = "Pen";
      this.pad = new Pad(
        this.app,
        store,
        book,
        this.disabled,
        this.prefs,
        () => {
          this.pad = undefined;
          this.persist().catch(report);
        },
      );
      this.pad.open();
    } catch (e) {
      this.pad = undefined;
      report(e);
    } finally {
      this.opening = false;
    }
  }
  onunload() {
    this.unloaded = true;
    this.ink?.dispose(true);
    this.pages.flush();
    this.pad?.close();
    for (const button of this.launchers.values()) button.remove();
    this.launchers.clear();
  }
}
class Options extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: Inkweave,
  ) {
    super(app, plugin);
  }
  display() {
    this.containerEl.empty();
    for (const name of ["Lasso", "Eraser", "Highlighter", "Shape"])
      new Setting(this.containerEl).setName(name).addToggle((toggle) =>
        toggle
          .setValue(!this.plugin.disabled.includes(name))
          .onChange(async (value) => {
            this.plugin.disabled = this.plugin.disabled.filter(
              (n) => n !== name,
            );
            if (!value) this.plugin.disabled.push(name);
            await this.plugin.persist();
          }),
      );
  }
}
