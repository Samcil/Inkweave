// A notebook opened as Markdown (Source mode or Live Preview): the hidden
// page data folded into one line, so the note reads as text rather than a
// wall of stroke data. The data stays in the document untouched; the fold is
// atomic, so the cursor steps over it and typing never lands inside. The link
// index above it is marked too, so styles.css can show it as a short list
// rather than a full-size ink preview per link.
import { StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { dataSpan } from "../core/format";

const indexLine = Decoration.line({ class: "iw-index-line" });

const NOTEBOOK = /^---\r?\n(?:[^\n]*\n)*?inkweave:[ \t]*notebook[ \t]*\r?\n/;

class Folded extends WidgetType {
  constructor(private pages: number, private open: (view: EditorView) => void) {
    super();
  }
  eq(other: Folded) {
    return other.pages === this.pages;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "iw-fold";
    const label = document.createElement("span");
    label.textContent = `Handwriting: ${this.pages} ${this.pages === 1 ? "page" : "pages"}, kept below and hidden here`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Open as notebook";
    button.addEventListener("click", (e) => {
      e.preventDefault();
      this.open(view);
    });
    el.append(label, button);
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

function fold(state: EditorState, open: (view: EditorView) => void): DecorationSet {
  // Ordinary notes cost one look at their frontmatter per edit.
  if (!NOTEBOOK.test(state.doc.sliceString(0, 4096))) return Decoration.none;
  const span = dataSpan(state.doc.toString());
  if (!span) return Decoration.none;
  const marks = [];
  for (let n = span.markerLine + 1; n < span.startLine; n++) {
    const line = state.doc.line(n + 1); // dataSpan counts lines from 0, CodeMirror from 1
    if (line.length) marks.push(indexLine.range(line.from));
  }
  return Decoration.set([...marks, Decoration.replace({ widget: new Folded(span.pages, open), block: true }).range(span.from, span.to)]);
}

/** The editor extension. `open` switches the editor's leaf to the notebook view. */
export function foldPageData(open: (view: EditorView) => void) {
  const field = StateField.define<DecorationSet>({
    create: (state) => fold(state, open),
    update(deco, tr) {
      if (!tr.docChanged) return deco;
      // Typing in the note above leaves the data where it was: move the fold, don't rescan.
      let touched = false;
      deco.between(0, tr.startState.doc.length, (from, to) => {
        if (tr.changes.touchesRange(from, to)) touched = true;
      });
      return touched || deco.size === 0 ? fold(tr.state, open) : deco.map(tr.changes);
    },
    provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
  });
  return field;
}
