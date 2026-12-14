import {
  App,
  MarkdownView,
  setIcon,
  Plugin,
  Notice,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { Notebook } from "./model";
import { readPrefs, defaults } from "./preferences";
import { Storage } from "./storage";
import { Pad, report } from "./pad";
export default class Inkweave extends Plugin {
  disabled: string[] = [];
  prefs = defaults();
  private pad?: Pad;
  private opening = false;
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
    const open = () => this.write(workspace.getActiveViewOfType(MarkdownView));
    this.addRibbonIcon("pen-tool", "Write or edit ink", open);
    this.addCommand({ id: "write", name: "Write or edit ink", callback: open });
    this.addSettingTab(new Options(this.app, this));
    this.registerEvent(workspace.on("layout-change", () => this.attach()));
    this.registerEvent(workspace.on("file-open", () => this.attach()));
    workspace.onLayoutReady(() => this.attach());
  }
  attach() {
    const views = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(({ view }) => {
      if (!(view instanceof MarkdownView)) return;
      views.add(view);
      if (this.launchers.get(view)?.isConnected) return;
      const button = view.containerEl.createEl("button", {
        cls: "iw-write",
        attr: { "aria-label": "Write or edit ink" },
      });
      setIcon(button, "pen-tool");
      button.append("Write");
      button.onclick = () => this.write(view);
      this.launchers.set(view, button);
    });
    for (const [view, b] of this.launchers)
      if (!views.has(view)) {
        b.remove();
        this.launchers.delete(view);
      }
  }
  async write(view: MarkdownView | null) {
    const file = view?.file;
    if (!file || !view) {
      new Notice("Open a Markdown note first.");
      return;
    }
    if (this.opening || this.pad) return;
    this.opening = true;
    try {
      if (view.getMode() === "source") await view.save();
      const store = new Storage(this.app.vault, file);
      const book = new Notebook(await store.load());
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
