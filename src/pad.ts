import { App, Modal, Notice, FuzzySuggestModal, TFile } from "obsidian";
import { Notebook } from "./model";
import { Prefs } from "./preferences";
import { surface } from "./surface";
import { toolbar, Action } from "./toolbar";
import { Storage } from "./storage";
import { block } from "./markdown";
export class Targets extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private source: TFile,
    private choose: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("Link your writing to an existing note…");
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
export function report(error: unknown) {
  new Notice("Inkweave · " + String(error), 9000);
}
export class Pad extends Modal {
  busy = false;
  dispose?: () => void;
  constructor(
    app: App,
    private store: Storage,
    private book: Notebook,
    private disabled: string[],
    private prefs: Prefs,
    private release: () => void,
  ) {
    super(app);
  }
  onOpen() {
    const { book, contentEl: root, store, app } = this;
    this.modalEl.addClass("iw-pad");
    this.setTitle(store.file.basename);
    const { prefs, disabled } = this;
    const { act, dispose } = mountEditor(
      root,
      app,
      store,
      book,
      disabled,
      prefs,
      () => this.close(),
    );
    this.dispose = dispose;
    this.scope.register(["Mod"], "z", () => {
      act("undo");
      return false;
    });
    this.scope.register(["Mod", "Shift"], "z", () => {
      act("redo");
      return false;
    });
    this.scope.register(["Mod"], "y", () => {
      act("redo");
      return false;
    });
  }
  close() {
    if (this.busy) return;
    if (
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
    this.dispose?.();
    this.release();
    this.contentEl.empty();
  }
}

export function mountEditor(
  root: HTMLElement,
  app: App,
  store: Storage,
  book: Notebook,
  disabled: string[],
  prefs: Prefs,
  save: () => void,
  changed: () => void = () => {},
  remember: () => void = () => {},
) {
  const sheet = root.createDiv("iw-stage").createDiv("iw-sheet");
  const status = root.createDiv("iw-status");
  const hint = status.createDiv("iw-hint-text");
  const signal = status.createDiv("iw-signal");
  const sync = status.createDiv("iw-sync");
  signal.setAttribute("role", "status");
  sync.setAttribute("role", "status");
  let detected = false;
  const regions = root.createDiv("iw-regions");
  regions.hidden = true;
  const screen = surface(
    sheet,
    book,
    prefs,
    disabled,
    refresh,
    report,
    (held) => {
      detected ||= held;
      signal.dataset.held = String(held);
      signal.setText(
        held
          ? disabled.includes("Eraser")
            ? "Button held · Eraser disabled"
            : "Button held · Eraser"
          : detected
            ? "Button released"
            : "Pen detected",
      );
    },
  );
  const { update, dispose } = toolbar(
    root,
    store.file.basename,
    prefs,
    disabled,
    act,
    (paper) => {
      if ((book.page.paper ?? "dots") !== paper)
        book.change({ ...book.page, paper });
      refresh();
    },
  );
  const disposeEditor = () => {
    dispose();
    screen.dispose();
  };

  function act(action: Action) {
    if (root.inert) return;
    try {
      switch (action) {
        case "undo":
          book.undo();
          break;
        case "redo":
          book.redo();
          break;
        case "duplicate":
          book.duplicate();
          break;
        case "delete":
          book.deleteSelection();
          break;
        case "settings":
          remember();
          if (prefs.mode !== "Lasso") book.selection = [];
          break;
        case "deselect":
          book.selection = [];
          break;
        case "links":
          regions.hidden = !regions.hidden;
          break;
        case "save":
          save();
          return;
        case "link":
          new Targets(app, store.file, (file) => {
            const target = app.metadataCache.fileToLinktext(
              file,
              store.file.path,
              true,
            );
            const r = book.link();
            store.links.set(r.id, "[[" + target + "]]");
            prefs.mode = "Pen";
            refresh();
          }).open();
          return;
      }
    } catch (e) {
      report(e);
    }
    refresh();
  }
  let previous = book.page;
  function refresh(remote = false) {
    if (previous !== book.page) {
      previous = book.page;
      if (!remote) changed();
    }
    screen.refresh();
    update({
      undo: !!book.history.length,
      redo: !!book.future.length,
      selection: !!book.selection.length,
      paper: book.page.paper ?? "dots",
      links: book.page.regions.length,
    });
    const help = {
      Pen: "Tap Pen again for colours, width and favourites",
      Highlighter: "Tap Highlighter again to customise the marker",
      Lasso: prefs.rectangle
        ? "Drag a box to select ink"
        : "Tap a stroke or circle several to select",
      Shape:
        prefs.shape === "auto"
          ? "Sketch a line, rectangle, triangle or ellipse"
          : "Drag to draw a " + prefs.shape,
      Eraser:
        (prefs.whole ? "Whole strokes" : "Area eraser") +
        (prefs.highlightsOnly ? " · Highlights only" : "") +
        " · Tap Eraser for options",
    };
    hint.setText(
      book.selection.length
        ? "Drag to move · Pull the corner to resize"
        : help[prefs.mode],
    );
    if (!book.page.regions.length) regions.hidden = true;
    if (!regions.hidden) showLinks();
  }
  function button(parent: HTMLElement, label: string, click: () => void) {
    parent.createEl("button", { text: label }).onclick = click;
  }
  function showLinks() {
    regions.empty();
    button(regions, "Close links", () => (regions.hidden = true));
    book.page.regions.forEach((r, i) => {
      const row = regions.createDiv("iw-group");
      button(row, "Equation " + (i + 1), () => {
        regions.hidden = true;
        if (!disabled.includes("Lasso")) prefs.mode = "Lasso";
        book.selection = [...r.ids];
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
  refresh();

  return { act, refresh, sync, dispose: disposeEditor };
}
