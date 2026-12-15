// The S Pen's side button on Android's WebView (Samsung, Obsidian 1.15):
// a stroke made with the button held never reaches the page as pointer
// events. Chromium turns it into a text-selection drag instead, and raises a
// context menu after the lift (measured with `npm run tablet -- side` and a
// virtual pen, 2026-12-15). So the page keeps a layer of invisible,
// selectable text: while such a drag runs, the selection's moving end is
// under the nib, and following it gives the stroke as it is drawn.
//
// Letting the button go mid-stroke stops the selection until the lift; pressing
// it again starts a new one (a new anchor) where the nib is then. That is a
// new stroke: joining the two would erase a straight line across the gap.
//
// A selection is taken as the pen only when no pointer is down (a finger's
// long press arrives with pointer events first) and it lies wholly in the
// layer (select-all from the keyboard starts elsewhere).

export type ButtonDragPhase = "down" | "move" | "up";

export type ButtonDragOptions = {
  /** Only while the side button is on: off leaves the drag alone. */
  enabled(): boolean;
  /** A pen or finger is down: the selection is a long press, not the button. */
  busy(): boolean;
  /** Called with page-area coordinates (CSS px from the host's corner). */
  drag(phase: ButtonDragPhase, x: number, y: number, time: number): void;
  /**
   * The lift's context menu ended the stroke. Only this listener is sure to hear it: Android
   * aims it at whatever is under the pen (on the tablet, the editor around the page) and
   * labels it a mouse menu.
   */
  lifted(time: number): void;
  /** The stroke has been still for STALL_MS: the nib is resting, or the button was let go and nothing more will come. */
  stalled?(x: number, y: number, time: number): void;
};

/** Line height of the catch text, in CSS px: the vertical step of the stroke. */
const LINE = 5;
/** Still for this long is more than the turn at the end of a scrub. */
const STALL_MS = 400;
/** No movement for this long after the last step ends the stroke (the lift's menu normally does). */
const IDLE_MS = 1200;
/**
 * Most characters the layer holds: a 4K screen at 4 px glyphs needs ~250k.
 * A guard: if the layer ever lost its styles it would grow with its text,
 * and its text with it, until the browser ran out of memory.
 */
const MAX_TEXT = 400_000;

/**
 * Put the catch layer in `host`, just above `below` (the canvases, which let
 * taps through) and under the page's own controls. Returns a disposer.
 */
export function watchButtonDrags(host: HTMLElement, below: Element | null, opts: ButtonDragOptions): () => void {
  const d = host.ownerDocument;
  const win = d.defaultView!;
  const layer = d.createElement("div");
  layer.className = "iw-pen-catch";
  layer.setAttribute("aria-hidden", "true");
  if (below?.parentElement === host) below.after(layer);
  else host.prepend(layer);
  const text = d.createTextNode("x");
  layer.appendChild(text);

  // Glyph metrics: a WebView may raise the font to its minimum size, so measure.
  let shift = 0;
  const fill = () => {
    const r = layer.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const probe = d.createRange();
    probe.setStart(text, 0);
    probe.setEnd(text, 1);
    const g = probe.getBoundingClientRect();
    const w = Math.max(1, g.width || 4);
    // Where a caret's box sits relative to its line's middle (the glyph may be taller than the line).
    if (g.height) shift = g.top + g.height / 2 - (r.top + LINE / 2);
    const need = Math.min(MAX_TEXT, (Math.ceil(r.width / w) + 2) * (Math.ceil(r.height / LINE) + 2));
    if (text.data.length !== need) text.data = "x".repeat(need);
  };
  fill();
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fill) : undefined;
  ro?.observe(host);

  let active = false;
  let idle = 0;
  let still = 0;
  let last = { x: 0, y: 0 };
  /** The selection's fixed end while a stroke runs: when it moves, the button was pressed again. */
  let anchor: { node: Node; offset: number } | undefined;
  const point = (node: Node, offset: number) => {
    const caret = d.createRange();
    caret.setStart(node, offset);
    const b = caret.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    return { x: b.left - h.left, y: b.top + b.height / 2 - shift - h.top };
  };
  const clear = () => win.getSelection()?.removeAllRanges();
  const end = (time: number) => {
    win.clearTimeout(idle);
    win.clearTimeout(still);
    if (!active) return;
    active = false;
    anchor = undefined;
    opts.drag("up", last.x, last.y, time);
    clear();
  };

  const onSelection = (ev: Event) => {
    const sel = win.getSelection();
    if (!sel || !sel.rangeCount || !sel.anchorNode || !sel.focusNode) return;
    if (!layer.contains(sel.anchorNode) || !layer.contains(sel.focusNode)) return;
    if (!opts.enabled() || opts.busy()) {
      // A long press, or a mode that does not erase: no selection on the page.
      end(ev.timeStamp);
      clear();
      return;
    }
    const moved = anchor && (anchor.node !== sel.anchorNode || anchor.offset !== sel.anchorOffset);
    if (!active || moved) {
      active = true;
      anchor = { node: sel.anchorNode, offset: sel.anchorOffset };
      const start = point(sel.anchorNode, sel.anchorOffset);
      opts.drag("down", start.x, start.y, ev.timeStamp);
      last = start;
    }
    const p = point(sel.focusNode, sel.focusOffset);
    if (p.x !== last.x || p.y !== last.y) {
      last = p;
      opts.drag("move", p.x, p.y, ev.timeStamp);
    }
    win.clearTimeout(idle);
    win.clearTimeout(still);
    idle = win.setTimeout(() => end(performance.now()), IDLE_MS);
    still = win.setTimeout(() => opts.stalled?.(last.x, last.y, performance.now()), STALL_MS);
  };
  // The lift raises a context menu; heard first (capture) so the page's own menu handling sees the stroke already ended.
  const onMenu = (ev: Event) => {
    if (!active) return;
    ev.preventDefault();
    // Spent here: no other handler should take it for a menu, or for a tap of the button.
    ev.stopPropagation();
    end(ev.timeStamp);
    opts.lifted(ev.timeStamp);
  };
  // A new touch also ends it (a missed menu must not leave the eraser on).
  const onDown = (ev: Event) => end(ev.timeStamp);

  d.addEventListener("selectionchange", onSelection);
  d.addEventListener("contextmenu", onMenu, { capture: true });
  host.addEventListener("pointerdown", onDown, { capture: true });
  return () => {
    end(performance.now());
    d.removeEventListener("selectionchange", onSelection);
    d.removeEventListener("contextmenu", onMenu, { capture: true });
    host.removeEventListener("pointerdown", onDown, { capture: true });
    ro?.disconnect();
    layer.remove();
  };
}
