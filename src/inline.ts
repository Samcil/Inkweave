import { App, MarkdownRenderChild, TFile, Notice, Vault } from "obsidian";
import { board } from "./markdown";
import { Notebook } from "./model";
import { mountEditor, report } from "./pad";
import { Prefs, readPrefs } from "./preferences";
import { Storage, recover } from "./storage";

type Editor = ReturnType<typeof mountEditor>;

// A note can be displayed in multiple leaves and embedded cards. Share its
// history and serialize saves, including during a Markdown re-render.
class Session {
  editors = new Set<Editor>();
  timer?: number;
  saving?: Promise<boolean>;
  closing?: Promise<void>;
  status = "Saved";
  constructor(
    readonly store: Storage,
    readonly book: Notebook,
    private vault: Vault,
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

  flush(verify = false) {
    window.clearTimeout(this.timer);
    return (this.saving ??= this.write(verify).finally(() => {
      this.saving = undefined;
    }));
  }

  private async write(verify: boolean) {
    try {
      while (verify || this.book.page !== this.store.original) {
        verify = false;
        this.show("Saving…");
        await this.store.save(this.book.page);
      }
      this.show("Saved");
      return true;
    } catch (e) {
      this.show("Save failed · Retry Save");
      report(e);
      return false;
    }
  }

  close() {
    if (this.editors.size || this.closing) return;
    this.closing = this.finish().finally(() => {
      this.closing = undefined;
    });
  }

  private async finish() {
    const saved = await this.flush();
    if (this.editors.size) return;
    if (!saved && this.book.page !== this.store.original) {
      // Never discard local ink just to clear a sync conflict. If even a
      // separate recovery file fails, keep the session available for retry.
      try {
        const path = await recover(
          this.vault,
          this.store.file,
          this.book.page,
          this.store.links,
        );
        new Notice("Local ink backed up in " + path, 12000);
      } catch (error) {
        report(error);
        this.show("Recovery failed · Retry Save");
        return;
      }
    }
    if (!this.editors.size) this.release();
  }
}

export class InlinePages {
  private pending = new Map<TFile, Map<string, Promise<Session>>>();
  constructor(private app: App) {}

  private async open(file: TFile, id: string, release: () => void) {
    const store = new Storage(this.app.vault, file);
    const page = await store.load(id);
    if (!store.original || !store.isInline || page.id !== id)
      throw Error("Missing ink reference.");
    return new Session(store, new Notebook(page), this.app.vault, release);
  }

  async acquire(path: string, id: string): Promise<Session> {
    const file = this.app.vault.getFileByPath(path);
    if (!file || !path.endsWith(".md"))
      throw Error("Use a Markdown note card for ink.");
    const pages = this.pending.get(file) ?? new Map<string, Promise<Session>>();
    let loading = pages.get(id);
    if (!loading) {
      const release = () => {
        pages.delete(id);
        if (!pages.size) this.pending.delete(file);
      };
      loading = this.open(file, id, release).catch((error) => {
        release();
        throw error;
      });
      pages.set(id, loading);
      this.pending.set(file, pages);
    }
    const session = await loading;
    if (session.closing) await session.closing;
    return pages.get(id) === loading ? session : this.acquire(path, id);
  }

  flush() {
    for (const pages of this.pending.values())
      for (const loading of pages.values())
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
    if (!id) throw Error("Run Add a drawing sheet in a note to set up ink.");
    const session = await this.pages.acquire(this.path, id);
    if (this.disposed || id !== session.book.page.id) {
      session.close();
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
      async () => {
        if (await session.flush(true))
          new Notice("Ink saved · " + session.store.file.basename, 2200);
      },
      () => session.changed(editor),
      () => this.remember(prefs),
    );
    const add = root.createEl("button", {
      text: "+ Add page",
      cls: "iw-add-page",
      attr: { "aria-label": "Add page", type: "button" },
    });
    add.onclick = async () => {
      add.disabled = true;
      try {
        if (!(await session.flush(true))) return;
        const page = await session.store.appendPage(session.book.page.paper);
        new Notice("Page added at the end of the note.");
        const target = frame.ownerDocument.querySelector<HTMLElement>(
          '[data-iw-page="' + page.id + '"]',
        );
        target?.scrollIntoView({ block: "start" });
      } catch (error) {
        report(error);
      } finally {
        add.disabled = false;
      }
    };
    frame.dataset.iwPage = id;
    session.editors.add(editor);
    editor.sync.setText(session.status);
    this.detach = () => {
      editor.dispose();
      session.editors.delete(editor);
      frame.remove();
      session.close();
    };
  }
  onunload() {
    this.disposed = true;
    this.detach?.();
  }
}
