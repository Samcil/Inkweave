import {
  App,
  Plugin,
  Modal,
  Notice,
  FuzzySuggestModal,
  TFile,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { Notebook, tools, width, height } from "./model";
import { bind } from "./input";
import { paint } from "./render";
import { Storage } from "./storage";
import { block } from "./markdown";
class Targets extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private source: TFile,
    private choose: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("Link selected ink to an existing note…");
  }
  getItems() {
    return this.app.vault
      .getMarkdownFiles()
      .filter((f) => f !== this.source && !/[\[\]|#^]/.test(f.path));
  }
  getItemText(f: TFile) {
    return f.path;
  }
  onChooseItem(file: TFile) {
    this.choose(file);
  }
}
function report(error: unknown) {
  new Notice("Inkweave · " + String(error), 9000);
}
class Pad extends Modal {
  busy = false;
  done = false;
  constructor(
    app: App,
    private store: Storage,
    private book: Notebook,
    private disabled: string[],
    private release: () => void,
  ) {
    super(app);
  }
  onOpen() {
    const { book, contentEl: root, store, app } = this;
    this.modalEl.addClass("iw-pad");
    this.setTitle(store.file.basename);
    const bar = root.createDiv("iw-tools");
    const canvas = root.createEl("canvas", {
      attr: { width, height, "aria-label": "Writing area for pen or mouse" },
    });
    const ctx = canvas.getContext("2d")!;
    const status = root.createDiv("iw-status");
    const regions = root.createDiv("iw-tools");
    let tool = tools[0];
    const enabled = (t: typeof tool) => !this.disabled.includes(t.name);
    function button(parent: HTMLElement, label: string, click: () => void) {
      const b = parent.createEl("button", { text: label });
      b.onclick = click;
      return b;
    }
    const buttons = tools.filter(enabled).map((t) => ({
      t,
      b: button(bar, t.name, () => {
        tool = t;
        refresh();
      }),
    }));
    function undo() {
      book.undo();
      refresh();
    }
    const back = button(bar, "Undo", undo);
    this.scope.register(["Mod"], "z", () => {
      undo();
      return false;
    });
    const link = button(bar, "Link note", () => {
      new Targets(app, store.file, (file) => {
        const target = app.metadataCache.fileToLinktext(
          file,
          store.file.path,
          true,
        );
        const r = book.link();
        store.links.set(r.id, "[[" + target + "]]");
        tool = tools[0];
        refresh();
      }).open();
    });
    button(bar, "Save & close", () => this.close()).addClass("mod-cta");
    function redraw() {
      ctx.clearRect(0, 0, width, height);
      const selected = new Set(book.selection);
      for (const stroke of book.page.strokes)
        paint(
          ctx,
          stroke.points,
          selected.has(stroke.id) ? "#008577" : "#162944",
        );
    }
    function refresh() {
      redraw();
      for (const { t, b } of buttons)
        b.setAttribute("aria-pressed", String(tool === t));
      link.disabled = !book.selection.length;
      back.disabled = !book.history.length;
      status.setText(
        book.selection.length
          ? book.selection.length + " strokes selected · Choose Link note"
          : tool.name === "Lasso"
            ? "Circle an equation to select it"
            : "Pen or mouse · Finger input ignored · Closing saves changes",
      );
      regions.empty();
      book.page.regions.forEach((r, i) => {
        const row = regions.createDiv("iw-group");
        button(row, "Equation " + (i + 1), () => {
          book.selection = r.ids;
          refresh();
        });
        button(row, "Copy return link", async () => {
          try {
            await navigator.clipboard.writeText(
              "[[" +
                store.file.path.slice(0, -3) +
                "#" +
                block(r.id) +
                "|Return to equation]]",
            );
            new Notice("Block link copied. Save before following it.");
          } catch (e) {
            report(e);
          }
        });
        button(row, "Unlink", () => {
          book.change({
            ...book.page,
            regions: book.page.regions.filter((item) => item !== r),
          });
          refresh();
        });
      });
    }
    bind(
      canvas,
      () => tool,
      enabled,
      (t, path) => {
        try {
          book.apply(t, path);
        } catch (e) {
          report(e);
        }
        refresh();
      },
      redraw,
    );
    refresh();
  }
  close() {
    if (this.busy) return;
    if (
      this.done ||
      this.book.page === this.store.original ||
      (!this.store.original && !this.book.page.strokes.length)
    ) {
      super.close();
      return;
    }
    this.busy = true;
    this.contentEl.inert = true;
    this.store
      .save(this.book.page)
      .then(() => {
        this.done = true;
        super.close();
      })
      .catch((e) => {
        this.busy = false;
        this.contentEl.inert = false;
        report(e);
        if (!this.contentEl.querySelector(".iw-discard"))
          this.contentEl.createEl("button", {
            text: "Close without retrying",
            cls: "iw-discard",
          }).onclick = () => super.close();
      });
  }
  onClose() {
    this.release();
    this.contentEl.empty();
  }
}
export default class Inkweave extends Plugin {
  disabled: string[] = [];
  opened = false;
  async onload() {
    this.disabled = (await this.loadData())?.disabled ?? [];
    const open = async () => {
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== "md") {
        new Notice("Open a Markdown note first.");
        return;
      }
      if (this.opened) return;
      this.opened = true;
      try {
        const store = new Storage(this.app.vault, file);
        const book = new Notebook(await store.load());
        new Pad(
          this.app,
          store,
          book,
          this.disabled,
          () => (this.opened = false),
        ).open();
      } catch (e) {
        this.opened = false;
        report(e);
      }
    };
    this.addRibbonIcon("pen-tool", "Write or edit ink", open);
    this.addCommand({ id: "write", name: "Write or edit ink", callback: open });
    this.addSettingTab(new Options(this.app, this));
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
    for (const tool of tools.slice(1))
      new Setting(this.containerEl).setName(tool.name).addToggle((toggle) =>
        toggle
          .setValue(!this.plugin.disabled.includes(tool.name))
          .onChange(async (value) => {
            this.plugin.disabled = this.plugin.disabled.filter(
              (n) => n !== tool.name,
            );
            if (!value) this.plugin.disabled.push(tool.name);
            await this.plugin.saveData({ disabled: this.plugin.disabled });
          }),
      );
  }
}
