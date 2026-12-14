import { Point, Tool, strokeEraser, width, height } from "./model";

export interface PointerOptions {
  eraser?: () => Tool;
  /** The live path is append-only. A finished path is never reused. */
  preview?: (tool: Tool, path: Point[]) => void;
  hover?: (tool: Tool, point: Point | null) => void;
  start?: (tool: Tool, point: Point) => Tool;
}

type Gesture = {
  id: number;
  tool: Tool;
  path: Point[];
  shortcut: boolean;
  resumed: boolean;
};

function position(ev: PointerEvent, rect: DOMRect, fallback = 0.5): Point {
  const clamp = (value: number, limit: number) =>
    Math.round(Math.max(0, Math.min(limit, value)) * 10) / 10;
  return {
    x: clamp(((ev.clientX - rect.left) / rect.width) * width, width),
    y: clamp(((ev.clientY - rect.top) / rect.height) * height, height),
    p:
      ev.pointerType === "pen" && ev.pressure > 0
        ? Math.min(1, Math.round(ev.pressure * 100) / 100)
        : fallback,
  };
}

// Pointer Events reports barrel and inverted tip as bits 1 and 5.
// button describes the transition (including release), buttons the current state.
function shortcut(ev: PointerEvent, down = false) {
  return (
    ev.pointerType === "pen" &&
    (!!(ev.buttons & 34) || (down && (ev.button === 2 || ev.button === 5)))
  );
}
function hoveringWithBarrel(ev: PointerEvent) {
  return ev.pointerType === "pen" && ev.buttons === 2 && ev.pressure === 0;
}

export function bind(
  canvas: HTMLCanvasElement,
  active: () => Tool,
  enabled: (tool: Tool) => boolean,
  finish: (tool: Tool, path: Point[]) => void,
  redraw: () => void,
  options: PointerOptions = {},
) {
  let gesture: Gesture | undefined;
  let cursor: Tool | undefined;
  let barrelHover: number | undefined;
  const resolve = (temporary: boolean) =>
    temporary ? (options.eraser?.() ?? strokeEraser) : active();

  function clearHover() {
    if (cursor) options.hover?.(cursor, null);
    cursor = undefined;
  }
  function hover(e: PointerEvent) {
    if (hoveringWithBarrel(e)) barrelHover = e.pointerId;
    if (!options.hover || e.pointerType === "touch") return;
    const tool = resolve(shortcut(e));
    if (!enabled(tool)) return clearHover();
    cursor = tool;
    options.hover(tool, position(e, canvas.getBoundingClientRect()));
  }

  function append(stroke: Gesture, e: PointerEvent, preview: boolean) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const path = stroke.path;
    const length = path.length;
    function sample(ev: PointerEvent) {
      const prev = path[path.length - 1];
      const next = position(ev, rect, prev?.p);
      if (prev?.x !== next.x || prev.y !== next.y) path.push(next);
    }
    e.getCoalescedEvents?.()?.forEach(sample);
    sample(e);
    if (preview && length !== path.length) options.preview?.(stroke.tool, path);
  }

  function begin(e: PointerEvent, temporary: boolean, resumed = false) {
    const tool = resolve(temporary);
    if (!enabled(tool)) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    clearHover();
    barrelHover = undefined;
    const first = position(e, rect);
    gesture = {
      id: e.pointerId,
      tool: options.start?.(tool, first) ?? tool,
      path: [first],
      shortcut: temporary,
      resumed,
    };
    canvas.setPointerCapture(e.pointerId);
    if (!resumed) options.preview?.(gesture.tool, gesture.path);
  }

  function commit() {
    const stroke = gesture;
    gesture = undefined;
    // Releasing the barrel just before lifting the tip must not leave a dot.
    if (stroke && (!stroke.resumed || stroke.path.length > 1))
      finish(stroke.tool, stroke.path);
  }

  canvas.onpointerdown = (e) => {
    if (gesture || e.pointerType === "touch") return;
    const temporary = shortcut(e, true);
    if (e.button !== 0 && !temporary) return;
    e.preventDefault();
    if (hoveringWithBarrel(e)) return hover(e);
    begin(e, temporary);
  };
  canvas.onpointermove = (e) => {
    if (e.pointerType === "touch") return;
    if (!gesture) {
      // Pressing the barrel in the air can turn the subsequent tip contact
      // into a chorded pointermove instead of a second pointerdown.
      if (
        barrelHover === e.pointerId &&
        shortcut(e) &&
        (e.buttons & 1 || e.pressure > 0)
      )
        begin(e, true);
      else hover(e);
      return;
    }
    if (gesture.id !== e.pointerId) return;
    if (hoveringWithBarrel(e)) {
      commit();
      hover(e);
      return;
    }
    if (
      e.pointerType === "pen" &&
      e.buttons &&
      shortcut(e) !== gesture.shortcut
    ) {
      const temporary = shortcut(e);
      if (!enabled(resolve(temporary))) return;
      commit();
      begin(e, temporary, !temporary);
      return;
    }
    append(gesture, e, true);
  };
  canvas.onpointerup = (e) => {
    if (barrelHover === e.pointerId) barrelHover = undefined;
    if (gesture?.id === e.pointerId) {
      append(gesture, e, false);
      commit();
    } else if (!gesture && e.pointerType !== "touch") clearHover();
  };
  canvas.onpointerleave = (e) => {
    if (barrelHover === e.pointerId) barrelHover = undefined;
    if (e.pointerType !== "touch") clearHover();
  };
  canvas.oncontextmenu = (e) => {
    if (gesture || ("pointerType" in e && e.pointerType === "pen"))
      e.preventDefault();
  };
  canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
    if (barrelHover === e.pointerId) barrelHover = undefined;
    if (gesture?.id === e.pointerId) {
      gesture = undefined;
      redraw();
    } else if (!gesture && e.pointerType !== "touch") clearHover();
  };
  return () => {
    const id = gesture?.id;
    gesture = undefined;
    canvas.onpointermove = canvas.onpointerdown = canvas.onpointerup = null;
    canvas.onpointercancel = canvas.onlostpointercapture = null;
    canvas.onpointerleave = canvas.oncontextmenu = null;
    if (id !== undefined && canvas.hasPointerCapture?.(id))
      canvas.releasePointerCapture(id);
    clearHover();
  };
}
