// Typeset maths on the pages. The canvas cannot typeset LaTeX, so each maths
// item is a DOM element over the paper layer, inside one container that moves
// and scales with the view. The host typesets (Obsidian's MathJax, KaTeX in
// the demo); the layer only places and fits. Pointer events pass through: the
// lasso picks maths up from the page model, as it does pictures.
import { isMath, mathTex, type Doc, type Item } from "../core/types";
import type { Layout, View } from "./viewport";

/** Typeset `tex` into `into` (display style). May finish later. */
export type MathTypesetter = (tex: string, into: HTMLElement) => void | Promise<void>;

/** The text size maths is typeset at before it is scaled into its box. */
const BASE_PX = 40;

export class MathLayer {
  readonly el: HTMLDivElement;
  private nodes = new Map<string, { tex: string; box: HTMLDivElement; body: HTMLDivElement }>();
  private seen = new WeakSet<readonly Item[]>();
  private layout?: Layout;

  constructor(stage: HTMLElement, before: Element | null, private typeset?: MathTypesetter) {
    const d = stage.ownerDocument;
    this.el = d.createElement("div");
    this.el.className = "iw-maths";
    this.el.setAttribute("aria-hidden", "true");
    stage.insertBefore(this.el, before);
  }

  /** Follow the view, and add, move or drop maths when the pages changed. */
  sync(doc: Doc, layout: Layout, view: View) {
    this.el.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    const fresh = doc.pages.every((p) => !p.items || this.seen.has(p.items));
    // Pages added or moved shift every origin: place again then too.
    if (fresh && layout === this.layout && this.nodes.size === countMaths(doc)) return;
    this.layout = layout;
    const live = new Set<string>();
    doc.pages.forEach((page, i) => {
      if (page.items) this.seen.add(page.items);
      const o = layout.origins[i];
      for (const it of page.items ?? []) {
        if (!isMath(it) || !o) continue;
        live.add(it.id);
        this.place(it, o.x, o.y);
      }
    });
    for (const [id, n] of this.nodes)
      if (!live.has(id)) {
        n.box.remove();
        this.nodes.delete(id);
      }
  }

  private place(it: Item, ox: number, oy: number) {
    const tex = mathTex(it);
    let n = this.nodes.get(it.id);
    if (!n || n.tex !== tex) {
      n?.box.remove();
      const d = this.el.ownerDocument;
      const box = d.createElement("div");
      box.className = "iw-math";
      const body = d.createElement("div");
      body.className = "iw-math-body";
      body.style.fontSize = `${BASE_PX}px`;
      box.appendChild(body);
      this.el.appendChild(box);
      n = { tex, box, body };
      this.nodes.set(it.id, n);
      const done = this.typeset ? this.typeset(tex, body) : (body.textContent = tex, undefined);
      const fit = () => this.fit(n!);
      if (done && typeof (done as Promise<void>).then === "function") void (done as Promise<void>).then(fit, fit);
    }
    Object.assign(n.box.style, { left: `${ox + it.x}px`, top: `${oy + it.y}px`, width: `${it.w}px`, height: `${it.h}px` });
    this.fit(n);
  }

  /** Scale the typeset maths to fill its box, keeping its shape, centred. */
  private fit(n: { box: HTMLDivElement; body: HTMLDivElement }) {
    const w = n.body.offsetWidth,
      h = n.body.offsetHeight;
    const bw = parseFloat(n.box.style.width),
      bh = parseFloat(n.box.style.height);
    if (!(w > 0 && h > 0 && bw > 0 && bh > 0)) return;
    const k = Math.min(bw / w, bh / h);
    n.body.style.transform = `translate(${(bw - w * k) / 2}px, ${(bh - h * k) / 2}px) scale(${k})`;
  }

  destroy() {
    this.el.remove();
    this.nodes.clear();
  }
}

function countMaths(doc: Doc) {
  let n = 0;
  for (const p of doc.pages) for (const it of p.items ?? []) if (isMath(it)) n++;
  return n;
}

/** A box for maths typeset at the size of the handwriting it replaces. */
export function mathBox(ink: { x: number; y: number; w: number; h: number }) {
  // Keep a little air round the ink, and never so thin that a fraction is crushed.
  const pad = Math.max(6, ink.h * 0.08);
  return { x: ink.x - pad, y: ink.y - pad, w: ink.w + 2 * pad, h: Math.max(40, ink.h + 2 * pad) };
}
