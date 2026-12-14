import type { PointerOptions } from "./input";
import { documentLimits, type Stroke } from "./model";
import { extent } from "./geometry";

// Refit only on mount or a width change. Expanding the ink bounds during a
// stroke must never shift the page under the pen.
export function fitWidth(width: number, strokes: Stroke[]) {
  let right = 0;
  for (const s of strokes)
    right = Math.max(right, extent(s).right + (s.style?.size ?? 4) * 0.8);
  return right > width && width > 0 ? width / (right + 8) : 1;
}

// Keep the editor as the sole scroll owner. This spacer lives outside
// CodeMirror's contenteditable so no document edits or undo steps are made.
export function scrolling(
  viewContent: HTMLElement,
  canvas: HTMLCanvasElement,
  paint: () => void,
  draftBottom: number,
) {
  const scroller = viewContent.querySelector<HTMLElement>(".cm-scroller");
  let zoom = 1;
  const scale = () => zoom;
  const pixels = () => Math.max(0, scroller?.scrollTop ?? 0);
  const offset = () => pixels() / zoom;
  const options: PointerOptions = { viewport: { offset, scale, scrollBy } };
  function fit(next: number) {
    if (next === zoom) return;
    const top = offset();
    zoom = next;
    if (scroller) {
      extent = 0;
      restore(top);
    }
  }
  function restore(top: number) {
    if (!scroller || !Number.isFinite(top)) return;
    const target = Math.max(0, Math.min(documentLimits.height, top)) * zoom;
    extend(target);
    scroller.scrollTop = target;
  }
  if (!scroller) return { options, offset, fit, scale, restore, dispose() {} };

  const win = scroller.ownerDocument.defaultView;
  const spacer = scroller.ownerDocument.createElement("div");
  spacer.setAttribute("aria-hidden", "true");
  spacer.className = "iw-scroll-space";
  spacer.style.cssText =
    "position:absolute;top:0;left:0;width:1px;pointer-events:none;visibility:hidden";
  const oldPosition = scroller.style.position;
  const positioned = win?.getComputedStyle(scroller).position === "static";
  if (positioned) scroller.style.position = "relative";
  scroller.append(spacer);
  let extent = 0;
  function extend(top: number) {
    const viewport = Math.max(1, canvas.clientHeight, scroller!.clientHeight);
    if (extent && top + 1.5 * viewport < extent) return;
    // Grow in screen-sized chunks, not on every pointer sample.
    const next = Math.min(
      Math.floor(documentLimits.height * zoom),
      Math.ceil(Math.max(draftBottom * zoom + viewport, top + 3 * viewport)),
    );
    if (next > extent) {
      extent = next;
      spacer.style.height = extent + "px";
    }
  }
  function scrollBy(dy: number) {
    if (!scroller || !Number.isFinite(dy)) return;
    const top = Math.max(0, pixels() + dy);
    extend(top);
    scroller.scrollTop = top;
  }
  function onScroll() {
    extend(pixels());
    paint();
  }
  function wheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey || !e.deltaY) return;
    e.preventDefault();
    e.stopPropagation();
    const unit =
      e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
    scrollBy(e.deltaY * unit);
  }
  // Restrict touch routing to this overlay. A drag across the page must
  // never open the file explorer or move an adjacent split pane.
  const contain = (e: TouchEvent) => e.stopPropagation();
  const Observer = win?.ResizeObserver ?? ResizeObserver;
  const resize = new Observer(() => extend(pixels()));
  resize.observe(canvas);
  extend(pixels());
  scroller.addEventListener("scroll", onScroll, { passive: true });
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("touchstart", contain, { passive: true });
  canvas.addEventListener("touchmove", contain, { passive: true });

  return {
    options,
    offset,
    fit,
    scale,
    restore,
    dispose() {
      resize.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("touchstart", contain);
      canvas.removeEventListener("touchmove", contain);
      spacer.remove();
      if (positioned && scroller.style.position === "relative")
        scroller.style.position = oldPosition;
    },
  };
}
