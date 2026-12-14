import { App, MarkdownView, Notice, setIcon } from "obsidian";
import { blank, decode, documentLimits, Notebook, Page } from "./model";
import { report, Targets } from "./pad";
import type { Prefs } from "./preferences";
import { recover } from "./storage";
import { surface } from "./surface";
import { Action, floating } from "./toolbar";
import { alternatives } from "./alternatives";
import { recognize } from "./words";

type Draft = {
  page: Page;
  selection: string[];
  correction?: string;
  covered?: string[];
  inkOnly?: boolean;
  scroll: number;
};

const draftKey = (path: string) => "inkweave:print:" + path;

export function moveDraft(app: App, from: string, to: string) {
  if (from === to || !from.endsWith(".md")) return;
  const prev = draftKey(from),
    next = draftKey(to);
  const source = app.loadLocalStorage(prev),
    existing = app.loadLocalStorage(next);
  if (existing) {
    const key = next + ":recovery:" + crypto.randomUUID();
    app.saveLocalStorage(key, existing);
    new Notice("An older local draft was preserved under " + key, 10000);
  }
  if (source || existing) app.saveLocalStorage(next, source ?? null);
  if (source) app.saveLocalStorage(prev, null);
}

// A draft never enters the vault's attachment pipeline. Commit exactly one
// native range edit after the user has checked the proposed transcription.
export function transcribe(
  app: App,
  view: MarkdownView,
  prefs: Prefs,
  disabled: string[],
  release: () => void,
  persist: () => void,
) {
  const { file, editor } = view;
  if (!file || view.getMode() !== "source")
    throw Error("Open a Markdown note in Editing view.");
  const key = () => draftKey(file.path);
  const saved = app.loadLocalStorage(key()) as Draft | null;
  const book = new Notebook(
    saved
      ? decode(JSON.stringify(saved.page), saved.page.id, documentLimits)
      : blank(),
    documentLimits,
  );
  if (saved)
    book.selection = book.page.strokes
      .filter((s) => saved.selection?.includes(s.id))
      .map((s) => s.id);
  let original = editor.getValue();
  let cursor = editor.getCursor();
  // A note opened from Reading can have its initial caret before YAML.
  // Put new writing below the document instead of corrupting properties.
  const front = original.match(
    /^---[ \t]*\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\n|$)/m,
  );
  let appendLine = false;
  if (
    front?.index === 0 &&
    cursor.line < front[0].trimEnd().split("\n").length
  ) {
    const lines = original.split("\n");
    cursor = { line: lines.length - 1, ch: lines[lines.length - 1].length };
    appendLine = !!cursor.ch;
    new Notice(
      "Your cursor was in note properties. Writing will go at the end of the note.",
    );
  }
  let closed = false;
  let corrected = typeof saved?.correction === "string";
  let inkOnly = !!saved?.inkOnly;
  let covered = new Set(saved?.covered ?? []);
  let timer = 0,
    backupTimer = 0;
  let lastPage = book.page,
    selection = book.selection.join();
  prefs.mode = "Pen";
  const host = view.contentEl.createDiv("iw-editor iw-transcribe");
  const space = host.createDiv("iw-ink-space");
  const review = host.createDiv("iw-review");
  const status = review.createDiv("iw-feedback");
  status.setAttribute("role", "status");
  const controls = review.createDiv("iw-confirm");
  const field = controls.createEl("textarea", {
    attr: {
      "aria-label": "Review text",
      rows: "1",
      placeholder: "Print separate letters or type here",
    },
  });
  field.value = saved?.correction ?? "";
  const current = () =>
    !closed &&
    host.isConnected &&
    view.file === file &&
    view.getMode() === "source";

  function button(
    name: string,
    icon: string,
    run: () => void,
    tip: string,
    show = true,
  ) {
    const b = controls.createEl("button", {
      attr: { type: "button", "aria-label": name, title: tip },
    });
    setIcon(b, icon);
    if (show) b.append(name);
    b.onclick = run;
    return b;
  }
  const mode = button(
    "Ink draft",
    "pen-tool",
    () => {
      inkOnly = !inkOnly;
      suggest();
      schedule();
    },
    "Switch between a local ink draft and text recognition",
  );
  controls.prepend(mode);
  const setChoices = alternatives(review, field, correction);
  const read = button(
    "Read again",
    "refresh-cw",
    () => {
      corrected = false;
      suggest();
      schedule();
    },
    "Replace the review with a fresh reading of the selected ink",
    false,
  );
  const insert = button(
    "Insert text",
    "check",
    () => commit(),
    "Insert reviewed Markdown at the note cursor",
  );
  insert.classList.add("iw-primary");
  const link = button(
    "Link note",
    "link",
    () =>
      new Targets(app, file, (target) => {
        if (current())
          commit(app.metadataCache.fileToLinktext(target, file.path, true));
      }).open(),
    "Use this text as a link to an existing note",
  );
  button(
    "Done",
    "x",
    () => {
      if (dispose()) editor.focus();
    },
    "Return to typing and keep unfinished writing on this device",
  );
  const palette = floating(host, prefs, disabled, act);
  const screen = surface(
    space,
    book,
    prefs,
    disabled,
    changed,
    report,
    (held) => {
      if (held)
        status.setText(
          disabled.includes("Eraser")
            ? "Eraser disabled"
            : "Button held · Eraser",
        );
      else hint();
    },
    view.contentEl,
  );
  if (saved && Number.isFinite(saved.scroll))
    screen.restoreScroll(saved.scroll);
  function hint() {
    if (inkOnly)
      return status.setText(
        "Ink stays on this device · Lasso a word or convert all pen strokes",
      );
    const scoped = book.selection.length ? "Selection" : "All pen strokes";
    status.setText(
      corrected
        ? "Correction kept for the original strokes · Tap ↻ to read the current ink"
        : book.page.strokes.length
          ? scoped + " · Check the text before inserting at the cursor."
          : "Print with your pen · Scroll with one finger · Drag the grip to move tools",
    );
  }
  function buttons() {
    insert.disabled = link.disabled = !field.value.trim() || !!timer;
    read.disabled = !book.page.strokes.length && !corrected;
    for (const el of [read, field, insert, link]) el.hidden = inkOnly;
    const modeName = inkOnly ? "Convert to text" : "Ink draft";
    mode.setAttribute("aria-label", modeName);
    mode.lastChild!.textContent = modeName;
  }
  function suggest() {
    window.clearTimeout(timer);
    timer = 0;
    setChoices();
    if (!corrected && !inkOnly) {
      const options: string[][] = [];
      const strokes = scope();
      covered = new Set(strokes.map((s) => s.id));
      field.value = recognize(strokes, undefined, options);
      setChoices(options);
      field.rows = Math.min(3, field.value.split("\n").length);
    }
    hint();
    if (!inkOnly && !corrected && book.page.strokes.length && !field.value)
      status.setText(
        "Add pen strokes or type your text. Marker ink is skipped.",
      );
    buttons();
  }
  function backup() {
    window.clearTimeout(backupTimer);
    if (closed) return true;
    try {
      const draft: Draft = {
        page: book.page,
        selection: book.selection,
        correction: corrected ? field.value : undefined,
        covered: corrected ? [...covered] : undefined,
        inkOnly,
        scroll: screen.scrollTop(),
      };
      app.saveLocalStorage(
        key(),
        book.page.strokes.length || draft.correction ? draft : null,
      );
      return true;
    } catch (error) {
      report(error);
      status.setText(
        "Draft storage failed · Keep this note open until you insert your text",
      );
      return false;
    }
  }
  function schedule() {
    window.clearTimeout(backupTimer);
    backupTimer = window.setTimeout(backup, 500);
  }
  function scope() {
    const ids = new Set(book.selection);
    return book.page.strokes.filter(
      (s) => (!ids.size || ids.has(s.id)) && s.style?.kind !== "highlighter",
    );
  }
  field.oninput = () => {
    setChoices();
    correction();
  };
  function correction() {
    if (!corrected) covered = new Set(scope().map((s) => s.id));
    corrected = true;
    window.clearTimeout(timer);
    timer = 0;
    buttons();
    hint();
    schedule();
  }
  function update() {
    palette.update({
      undo: !!book.history.length,
      redo: !!book.future.length,
      selection: !!book.selection.length,
      paper: "default",
      links: 0,
    });
    screen.refresh();
  }
  function changed() {
    update();
    if (lastPage === book.page && selection === book.selection.join()) return;
    lastPage = book.page;
    selection = book.selection.join();
    window.clearTimeout(timer);
    if (!field.value) corrected = false;
    setChoices();
    if (corrected || inkOnly) {
      // Do not overwrite a typed correction if another stroke arrives.
      timer = 0;
      hint();
    } else {
      field.value = "";
      timer = window.setTimeout(suggest, 320);
      status.setText("Reading handwriting…");
    }
    buttons();
    schedule();
  }
  function act(action: Action) {
    switch (action) {
      case "settings":
        persist();
        if (prefs.mode !== "Lasso") book.selection = [];
        break;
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
      case "deselect":
        book.selection = [];
        break;
      default:
        return;
    }
    changed();
  }
  function commit(target?: string) {
    if (inkOnly || timer || !field.value.trim()) return;
    if (!current() || editor.getValue() !== original) {
      new Notice(
        "The note changed. Tap Done, place your cursor and reopen Write to resume.",
      );
      return;
    }
    let text = field.value;
    if (target) {
      const alias = text.trim();
      if (/[\[\]|\r\n]/.test(alias))
        return void new Notice(
          "Use a single line without brackets or pipes for a link label.",
        );
      text = "[[" + target + (alias === target ? "" : "|" + alias) + "]]";
      if (editor.getLine(cursor.line)[cursor.ch - 1] === "!") text = " " + text;
    }
    if (appendLine) text = "\n" + text;
    const lines = text.split("\n");
    const end = {
      line: cursor.line + lines.length - 1,
      ch: (lines.length === 1 ? cursor.ch : 0) + lines[lines.length - 1].length,
    };
    const offset = editor.posToOffset(cursor);
    const expected = original.slice(0, offset) + text + original.slice(offset);
    try {
      editor.replaceRange(text, cursor, cursor);
    } catch (error) {
      report(error);
      return;
    }
    const actual = editor.getValue();
    if (actual !== expected) {
      new Notice(
        "Obsidian did not apply the full edit. Your draft is safe. Check the note before retrying.",
      );
      return;
    }
    appendLine = false;
    cursor = end;
    original = actual;
    book.page = {
      ...book.page,
      strokes: book.page.strokes.filter((s) => !covered.has(s.id)),
    };
    book.selection = [];
    book.history = [];
    book.future = [];
    corrected = false;
    field.value = "";
    lastPage = book.page;
    selection = "";
    if (prefs.mode === "Lasso") prefs.mode = "Pen";
    update();
    suggest();
    status.setText(
      (target ? "Linked" : "Inserted") +
        " · " +
        (book.page.strokes.length
          ? "Remaining ink ready to review"
          : "Keep writing or tap Done to edit the note"),
    );
    backup();
    editor.setCursor(cursor);
  }
  function dispose(force = false) {
    if (closed) return true;
    if (!backup()) {
      if (!force) return false;
      void recover(
        app.vault,
        file!,
        book.page,
        undefined,
        corrected ? field.value : undefined,
      ).then((path) => new Notice("Draft recovery saved in " + path), report);
    }
    closed = true;
    window.clearTimeout(timer);
    screen.dispose();
    palette.dispose();
    host.remove();
    release();
    return true;
  }
  update();
  suggest();
  return { view, current, dispose, backup };
}
