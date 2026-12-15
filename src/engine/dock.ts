// Moving the two bars, as in Samsung Notes: drag the ink toolbar by its grip
// to any edge, or let go away from the edges and it floats there; the page
// bar sits at the top or the bottom. The drop rule is pure (dropDock), the
// drag itself is a small pointer-capture controller.
import type { Dock } from "./tools";

/** How close (CSS px) to an edge a drop must be to dock there. */
export const DOCK_MARGIN = 72;

/**
 * Where a toolbar dropped at (x, y) inside a w × h area goes: the nearest
 * edge within `margin`, else floating. Top and bottom win ties, because a
 * horizontal bar is the usual one.
 */
export function dropDock(x: number, y: number, w: number, h: number, margin = DOCK_MARGIN): Dock {
  const d = { top: y, bottom: h - y, left: x, right: w - x };
  const near = (Object.keys(d) as (keyof typeof d)[]).filter((k) => d[k] <= margin).sort((a, b) => d[a] - d[b] || order(a) - order(b));
  return near[0] ?? "float";
}
const order = (k: string) => ["top", "bottom", "left", "right"].indexOf(k);

/** A floating bar's top-left as fractions of the area, kept on screen. */
export function floatAt(x: number, y: number, w: number, h: number, barW: number, barH: number): { x: number; y: number } {
  const fx = Math.max(0, Math.min(w - barW, x)) / Math.max(1, w),
    fy = Math.max(0, Math.min(h - barH, y)) / Math.max(1, h);
  return { x: Math.round(fx * 1000) / 1000, y: Math.round(fy * 1000) / 1000 };
}

type DragOpts = {
  /** The area the bar moves in (the bar's own position is measured against it). */
  area: () => HTMLElement;
  bar: HTMLElement;
  /** Live feedback while dragging: the edge it would dock to, or "float". */
  hover(where: Dock, left: number, top: number): void;
  drop(where: Dock, left: number, top: number): void;
  cancel(): void;
};

/** Make `grip` drag `bar`. A press that never moves is a plain click. */
export function dragBar(grip: HTMLElement, o: DragOpts) {
  let start: { x: number; y: number; dx: number; dy: number; id: number } | undefined;
  let moving = false;
  const place = (e: PointerEvent) => {
    const box = o.area().getBoundingClientRect();
    const left = e.clientX - box.left - start!.dx,
      top = e.clientY - box.top - start!.dy;
    return { where: dropDock(e.clientX - box.left, e.clientY - box.top, box.width, box.height), left, top };
  };
  grip.addEventListener("pointerdown", (e) => {
    if (e.button > 0 && e.pointerType === "mouse") return;
    const b = o.bar.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, dx: e.clientX - b.left, dy: e.clientY - b.top, id: e.pointerId };
    moving = false;
    grip.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    if (!moving && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
    moving = true;
    const p = place(e);
    o.hover(p.where, p.left, p.top);
  });
  const finish = (e: PointerEvent, cancelled: boolean) => {
    if (!start || e.pointerId !== start.id) return;
    const was = moving;
    if (was && !cancelled) {
      const p = place(e);
      o.drop(p.where, p.left, p.top);
    } else if (was) o.cancel();
    start = undefined;
    moving = false;
    // A drag must not also count as a click on the grip.
    if (was) grip.addEventListener("click", (c) => c.stopImmediatePropagation(), { capture: true, once: true });
  };
  grip.addEventListener("pointerup", (e) => finish(e, false));
  grip.addEventListener("pointercancel", (e) => finish(e, true));
}
