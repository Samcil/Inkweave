// The note's own text above the pages. Each piece (a paragraph, an equation)
// can be tapped to change or remove it: text that can only be looked at
// seems stuck to the page.
import { noteBlocks, type NoteBlock } from "../core/note-text";
import { el, iconButton, type Tips } from "./ui";

/** Open or folded, kept on this device. */
const OPEN_KEY = "inkweave-note-open";
/** Taps on these do their own job. */
const LIVE = "a, button, input, summary, audio, video, iframe, .callout-title";

export class NotePanel {
  readonly el: HTMLDivElement;
  private shown?: string;

  constructor(
    parent: HTMLElement,
    private tips: Tips,
    private render: (markdown: string, into: HTMLElement) => void,
    private edit: (block: NoteBlock) => void,
  ) {
    this.el = el(parent.ownerDocument, "div", "iw-note", parent);
    this.el.hidden = true;
  }

  /** Show the text. `added`: its last piece is new, so open the panel, bring it into view and light it up. */
  show(body: string, added = false) {
    if (body === this.shown) return;
    this.shown = body;
    const d = this.el.ownerDocument;
    const scroll = this.el.scrollTop;
    this.tips.hide();
    this.el.replaceChildren();
    const blocks = noteBlocks(body);
    this.el.hidden = !blocks.length;
    if (!blocks.length) return;
    const details = el(d, "details", "iw-note-details", this.el);
    details.open = added || this.stored() !== "0";
    details.addEventListener("toggle", () => this.store(details.open ? "1" : "0"));
    const summary = el(d, "summary", "", details, "Note text");
    el(d, "span", "iw-note-hint", summary, "tap to edit");
    const list = el(d, "div", "iw-note-body", details);
    let last: HTMLElement | undefined;
    for (const b of blocks) {
      const row = (last = el(d, "div", "iw-note-block", list));
      this.render(body.slice(b.from, b.to), el(d, "div", "iw-note-md", row));
      iconButton(row, this.tips, "pencil", "Edit note text", () => this.edit(b), { desc: "Change it, delete it, or move maths onto the page." });
      row.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest(LIVE)) return;
        // Selecting words to copy is not a tap.
        if (!d.defaultView!.getSelection()?.isCollapsed) return;
        this.edit(b);
      });
    }
    if (added && last) {
      last.classList.add("is-new");
      last.scrollIntoView({ block: "nearest" });
    } else this.el.scrollTop = scroll;
  }

  private stored() {
    try {
      return this.el.ownerDocument.defaultView!.localStorage.getItem(OPEN_KEY);
    } catch {
      return null;
    }
  }

  private store(v: string) {
    try {
      this.el.ownerDocument.defaultView!.localStorage.setItem(OPEN_KEY, v);
    } catch {
      // Private mode: forget on restart.
    }
  }
}
