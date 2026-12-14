import { App, MarkdownView, Notice, setIcon } from "obsidian";
import { recover, ensureFolder } from "./storage";
import { bind } from "./input";
import { folder } from "./markdown";
import {
  blank,
  decode,
  eraser,
  height,
  Notebook,
  pen,
  uid,
  width,
} from "./model";
import { report } from "./pad";
import type { Prefs } from "./preferences";
import { drawStroke, readSnippet, snippet } from "./render";
import { closedShape } from "./shapes";

export function handwriting(view: MarkdownView) {
  view.editor.focus();
  new Notice(
    "Write in your keyboard’s handwriting panel. On Samsung Keyboard, open ⋯ and choose Handwriting. Recognised text goes at the cursor.",
    8000,
  );
}

export function atCursor(line: string, ch: number) {
  const pattern = /!\[\[(Inkweave\/iw-ink-([a-f0-9-]{36})\.svg)\|(\d+)\]\]/g;
  return Array.from(line.matchAll(pattern)).find(
    (match) => match.index! <= ch && ch <= match.index! + match[0].length,
  );
}

// Use the existing Markdown editor for text, placement and undo. Pen input
// temporarily overlays its viewport. Each insert is one native editor edit.
export async function startInk(
  app: App,
  view: MarkdownView,
  prefs: Prefs,
  disabled: string[],
  edit: boolean,
  release: () => void,
) {
  const { file, editor } = view;
  if (!file || view.getMode() !== "source")
    throw Error("Switch to Editing view first.");
  const original = editor.getValue();
  const cursor = editor.getCursor();
  const match = edit
    ? atCursor(editor.getLine(cursor.line), cursor.ch)
    : undefined;
  if (edit && !match)
    throw Error(
      "Place the cursor next to an Inkweave handwriting embed first.",
    );
  const from = match ? { line: cursor.line, ch: match.index! } : cursor;
  const to = match
    ? { line: cursor.line, ch: from.ch + match[0].length }
    : cursor;
  const key = "inkweave:draft:" + file.path + ":" + (match?.[2] ?? "new");
  const draft = app.loadLocalStorage(key);
  const page = blank();
  if (draft) {
    page.strokes = decode(JSON.stringify(draft), draft.id).strokes;
    new Notice("Resumed your local ink draft.");
  } else if (match) {
    const asset = app.vault.getFileByPath(match[1]);
    if (!asset) throw Error("Handwriting file missing. Check vault sync.");
    page.strokes = readSnippet(await app.vault.read(asset), match[2]).strokes;
  }
  const current = () =>
    view.file === file &&
    view.getMode() === "source" &&
    view.containerEl.isConnected;
  if (!current()) throw Error("Note changed. Start Ink again.");
  const book = new Notebook(page);
  const host = view.contentEl.createDiv("iw-editor");
  const bar = host.createDiv("iw-penbar");
  const space = host.createDiv("iw-ink-space");
  const base = space.createEl("canvas", { attr: { "aria-hidden": "true" } });
  const canvas = space.createEl("canvas", {
    attr: { "aria-label": "Ink at cursor" },
  });
  const ctx = base.getContext("2d")!;
  const live = canvas.getContext("2d")!;
  let frame = 0;
  const clear = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    live.clearRect(0, 0, width, height);
  };
  let scale = 1,
    erasing = false,
    disposed = false,
    committed = false,
    busy = false;
  const state = host.createDiv("iw-editor-status");
  state.setAttribute("role", "status");
  state.setText("Write here · Insert ink places it at your cursor");
  function control(
    label: string,
    icon: string,
    run: () => void,
    visible = false,
  ) {
    const button = bar.createEl("button", {
      attr: { type: "button", "aria-label": label, title: label },
    });
    setIcon(button, icon);
    if (visible) button.append(label);
    button.onclick = run;
    return button;
  }
  const draw = control("Pen", "pen-tool", () => {
    erasing = false;
    paint();
  });
  const rub = control("Eraser", "eraser", () => {
    erasing = true;
    paint();
  });
  rub.hidden = disabled.includes("Eraser");
  const undo = control("Undo", "undo-2", () => {
    book.undo();
    changed();
  });
  const redo = control("Redo", "redo-2", () => {
    book.redo();
    changed();
  });
  control("Insert ink", "check", () => void insert(false), true);
  control(
    "Insert ink and open keyboard",
    "keyboard",
    () => void insert(true),
    true,
  );
  control("Close ink", "x", () => dispose());
  function paint() {
    clear();
    draw.setAttribute("aria-pressed", String(!erasing));
    rub.setAttribute("aria-pressed", String(erasing));
    undo.disabled = !book.history.length;
    redo.disabled = !book.future.length;
    ctx.clearRect(0, 0, width, height);
    for (const s of book.page.strokes) drawStroke(ctx, s.points, s.style);
  }
  let timer: number | undefined;
  function backup() {
    window.clearTimeout(timer);
    if (committed) return true;
    try {
      app.saveLocalStorage(
        key,
        !draft && book.page === page
          ? null
          : book.page.strokes.length || match
            ? book.page
            : null,
      );
      return true;
    } catch (error) {
      report(error);
      state.setText("Draft not saved · Insert ink before leaving");
      return false;
    }
  }
  function changed() {
    paint();
    state.setText("Insert ink to save in the note");
    window.clearTimeout(timer);
    timer = window.setTimeout(backup, 400);
  }
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = space;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio, 2);

    // Preserve geometry on portrait tablets and across keyboard resizes.
    scale = Math.max(w / width, h / height);
    for (const stroke of book.page.strokes)
      for (const p of stroke.points)
        scale = Math.min(scale, w / (p.x + 8), h / (p.y + 8));
    const shownW = Math.min(w, width * scale),
      shownH = Math.min(h, height * scale);
    for (const layer of [base, canvas]) {
      layer.style.width = shownW + "px";
      layer.style.height = shownH + "px";
      layer.width = Math.round(shownW * dpr);
      layer.height = Math.round(shownH * dpr);
      layer.getContext("2d")!.scale(dpr * scale, dpr * scale);
    }
    canvas.classList.toggle("iw-bounded", shownW < w - 1 || shownH < h - 1);
    paint();
  });
  resize.observe(space);
  paint();
  const erase = () => eraser(prefs.radius, prefs.whole, false);
  const unbind = bind(
    canvas,
    () => (erasing ? erase() : pen({ ...prefs.pen })),
    (t) => !disabled.includes(t.name),
    (tool, points) => {
      book.apply(
        tool,
        tool.name === "Pen" && prefs.autoShape && !disabled.includes("Shape")
          ? closedShape(points)
          : points,
      );
      changed();
    },
    paint,
    {
      rect: () => {
        const b = canvas.getBoundingClientRect();
        return new DOMRect(b.x, b.y, width * scale, height * scale);
      },
      eraser: erase,
      signal: (held) =>
        state.setText(
          held && !rub.hidden ? "Button held · Eraser" : "Pen detected",
        ),
      preview(tool, points) {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          clear();
          if (tool.name === "Eraser") {
            const p = points[points.length - 1];
            live.beginPath();
            live.arc(p.x, p.y, prefs.radius, 0, 2 * Math.PI);
            live.strokeStyle = "#008577";
            live.lineWidth = 2;
            live.stroke();
          } else drawStroke(live, points, prefs.pen);
        });
      },
    },
  );
  function dispose(force = false) {
    if (disposed) return true;
    if (!backup()) {
      if (!force) return false;
      void recover(app.vault, file!, book.page).then(
        (path) => new Notice("Local ink backed up in " + path, 12000),
        report,
      );
    }
    disposed = true;
    clear();
    resize.disconnect();
    unbind();
    host.remove();
    release();
    return true;
  }
  async function insert(text: boolean) {
    if (busy || disposed) return;
    busy = host.inert = true;
    try {
      if (
        (book.page.strokes.length || match) &&
        (!match || draft || book.page !== page)
      ) {
        const check = () => {
          if (disposed || !current() || editor.getValue() !== original)
            throw Error(
              "The note changed. Close Ink and resume your draft at the new cursor.",
            );
        };
        check();
        let embed = "";
        if (book.page.strokes.length) {
          // Immutable files keep undo and other embeds of the original intact.
          const copy = { ...book.page, id: uid() };
          const asset = snippet(copy);
          const path = folder + "/iw-ink-" + copy.id + ".svg";
          const display = Math.max(12, Math.round(asset.width * scale));
          embed = "![[" + path + "|" + display + "]]";
          await ensureFolder(app.vault);
          await app.vault.create(path, asset.svg);
        }
        check();
        editor.replaceRange(embed, from, to);
        editor.setCursor({ line: from.line, ch: from.ch + embed.length });
      }
      committed = true;
      try {
        app.saveLocalStorage(key, null);
      } catch (error) {
        report(error);
      }
      dispose();
      if (text) handwriting(view);
      else editor.focus();
    } catch (error) {
      report(error);
    } finally {
      busy = host.inert = false;
    }
  }
  return {
    dispose,
    view,
    current: () => current() && host.isConnected,
    text: () => insert(true),
    backup,
  };
}
