import { App, MarkdownRenderChild, TFile } from "obsidian";
import { board } from "./markdown";
import { Notebook } from "./model";
import { mountEditor, report } from "./pad";
import { Prefs, readPrefs } from "./preferences";
import { Storage } from "./storage";

type Editor = ReturnType<typeof mountEditor>;

// A note can be displayed in multiple leaves and embedded cards. Share its
// history and serialize saves, including during a Markdown re-render.
class Session {
  editors = new Set<Editor>();
  timer?: number;
  saving = false;
  status = "Saved";
  constructor(
    readonly store: Storage,
    readonly book: Notebook,
    private release: () => void,
  ) {}

  private show(status: string) {
    this.status = status;
    for (const editor of this.editors) editor.sync.setText(status);
  }

  changed(source: Editor) {
    for (const editor of this.editors)
      if (editor !== source) editor.refresh(true);
    this.show("Unsaved");
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 850);
  }

  async flush() {
    window.clearTimeout(this.timer);
    if (this.saving) return;
    this.saving = true;
    try {
      while (this.book.page !== this.store.original) {
        this.show("Saving…");
        await this.store.save(this.book.page);
      }
      this.show("Saved");
      if (!this.editors.size) this.release();
    } catch (e) {
      this.show("Save failed · Retry Save");
      report(e);
    } finally {
      this.saving = false;
    }
  }
}

export class InlinePages {
  private pending = new Map<TFile, Promise<Session>>();
  constructor(private app: App) {}

  private async open(file: TFile) {
    const store = new Storage(this.app.vault, file);
    const page = await store.load();
    if (!store.original || !store.isInline)
      throw Error("Missing ink reference.");
    return new Session(store, new Notebook(page), () =>
      this.pending.delete(file),
    );
  }
  acquire(path: string) {
    const file = this.app.vault.getFileByPath(path);
    if (!file || !path.endsWith(".md"))
      throw Error("Use a Markdown note card for ink.");
    let loading = this.pending.get(file);
    if (!loading) {
      loading = this.open(file).catch((error) => {
        this.pending.delete(file);
        throw error;
      });
      this.pending.set(file, loading);
    }
    return loading;
  }
  flush() {
    for (const loading of this.pending.values())
      void loading.then(
        (session) => session.flush(),
        () => {},
      );
  }
}

export class InkBlock extends MarkdownRenderChild {
  private disposed = false;
  private detach?: () => void;
  constructor(
    el: HTMLElement,
    private app: App,
    private pages: InlinePages,
    private path: string,
    private source: string,
    private prefs: Prefs,
    private disabled: string[],
    private remember: (prefs: Prefs) => void,
  ) {
    super(el);
  }
  onload() {
    this.mount().catch((error) => {
      if (!this.disposed)
        this.containerEl.setText("Inkweave · " + String(error));
    });
  }
  private async mount() {
    const id = board(this.source);
    if (!id) throw Error("Use Write here in a note to set up ink.");
    const session = await this.pages.acquire(this.path);
    if (this.disposed || id !== session.book.page.id) {
      if (!session.editors.size) void session.flush();
      if (!this.disposed)
        throw Error("Ink reference changed. Reopen the note.");
      return;
    }
    const frame = this.containerEl.createDiv("iw-pad");
    frame.addClass("iw-inline");
    frame.contentEditable = "false";
    const root = frame.createDiv("modal-content");
    // Keep tablet strokes and toolbar gestures out of the host's card drag
    // and Live Preview handlers. Leave scrolling in the outer note alone.
    for (const event of ["pointerdown", "mousedown", "click", "dblclick"])
      root.addEventListener(event, (e) => e.stopPropagation());
    const prefs = readPrefs(structuredClone(this.prefs));
    const editor: Editor = mountEditor(
      root,
      this.app,
      session.store,
      session.book,
      this.disabled,
      prefs,
      () => void session.flush(),
      () => session.changed(editor),
      () => this.remember(prefs),
    );
    session.editors.add(editor);
    editor.sync.setText(session.status);
    this.detach = () => {
      editor.dispose();
      session.editors.delete(editor);
      frame.remove();
      if (!session.editors.size) void session.flush();
    };
  }
  onunload() {
    this.disposed = true;
    this.detach?.();
  }
}
