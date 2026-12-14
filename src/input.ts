import { Point, Tool, strokeEraser, width, height } from "./model";

export interface PointerOptions {
  eraser?: () => Tool;
  /** First pen event and button state transitions, independently of the active tool. */
  signal?: (barrel: boolean) => void;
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

// https://www.w3.org/TR/pointerevents3/#chorded-button-interactions
const tip = 1,
  barrel = 2,
  inverted = 32;
// button describes the transition (including release), buttons the current state.
function shortcut(ev: PointerEvent, down = false) {
  return (
    ev.pointerType === "pen" &&
    (!!(ev.buttons & (barrel | inverted)) ||
      (down && (ev.button === 2 || ev.button === 5)))
  );
}
// Even in mid-air a pressed button may report pressure 0.5 when the
// platform supplies no pressure data. Never infer contact from pressure.
function hasContact(ev: PointerEvent) {
  return !!(ev.buttons & (tip | inverted));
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
  let lastSignal: boolean | undefined;
  function signal(value: boolean) {
    if (lastSignal === value) return;
    lastSignal = value;
    options.signal?.(value);
  }
  function resetPen() {
    barrelHover = undefined;
    if (lastSignal) signal(false);
    lastSignal = undefined;
  }
  const resolve = (temporary: boolean) =>
    temporary ? (options.eraser?.() ?? strokeEraser) : active();

  function clearHover() {
    if (cursor) options.hover?.(cursor, null);
    cursor = undefined;
  }
  function hover(e: PointerEvent, temporary: boolean) {
    if (e.pointerType === "pen")
      barrelHover = temporary ? e.pointerId : undefined;
    if (!options.hover) return;
    const tool = resolve(temporary);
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
    if (e.pointerType === "pen") signal(temporary);
    if (e.button !== 0 && !temporary) return;
    e.preventDefault();
    if (temporary && !hasContact(e) && e.button !== 5) return hover(e, true);
    begin(e, temporary);
  };
  canvas.onpointerenter = (e) => {
    if (!gesture && e.pointerType === "pen") {
      const temporary = shortcut(e);
      signal(temporary);
      if (!hasContact(e)) hover(e, temporary);
    }
  };
  canvas.onpointermove = (e) => {
    if (e.pointerType === "touch" || (gesture && gesture.id !== e.pointerId))
      return;
    const temporary = shortcut(e);
    // Ignore contact samples after cancellation or a drag initiated elsewhere.
    if (
      !gesture &&
      hasContact(e) &&
      !(barrelHover === e.pointerId && temporary)
    )
      return;
    if (e.pointerType === "pen") signal(temporary);
    if (!gesture) {
      // Pressing the barrel in the air can turn the subsequent tip contact
      // into a chorded pointermove instead of a second pointerdown.
      if (hasContact(e)) begin(e, true);
      else hover(e, temporary);
      return;
    }
    if (e.pointerType === "pen" && e.buttons !== undefined && !hasContact(e)) {
      commit();
      hover(e, temporary);
      return;
    }
    if (e.pointerType === "pen" && temporary !== gesture.shortcut) {
      commit();
      begin(e, temporary, !temporary);
      return;
    }
    append(gesture, e, true);
  };
  canvas.onpointerup = (e) => {
    if (e.pointerType === "touch" || (gesture && gesture.id !== e.pointerId))
      return;
    if (e.pointerType === "pen") {
      barrelHover = undefined;
      signal(false);
    }
    if (gesture) {
      append(gesture, e, false);
      commit();
    } else clearHover();
  };
  canvas.onpointerleave = (e) => {
    if (e.pointerType === "pen") cancel(e);
    else if (e.pointerType !== "touch") clearHover();
  };
  canvas.oncontextmenu = (e) => {
    if (
      gesture ||
      barrelHover !== undefined ||
      ("pointerType" in e && e.pointerType === "pen")
    )
      e.preventDefault();
  };
  function cancel(e: PointerEvent) {
    if (e.pointerType === "touch" || (gesture && gesture.id !== e.pointerId))
      return;
    if (e.pointerType === "pen") resetPen();
    if (gesture) {
      gesture = undefined;
      redraw();
    } else clearHover();
  }
  canvas.onpointercancel = cancel;
  canvas.onlostpointercapture = (e) => {
    // Normal pointerup implicitly releases capture, without ending pen hover.
    if (gesture?.id === e.pointerId || barrelHover === e.pointerId) cancel(e);
  };
  return () => {
    const id = gesture?.id;
    gesture = undefined;
    canvas.onpointermove = canvas.onpointerdown = canvas.onpointerup = null;
    canvas.onpointercancel = canvas.onlostpointercapture = null;
    canvas.onpointerenter = canvas.onpointerleave = canvas.oncontextmenu = null;
    resetPen();
    if (id !== undefined && canvas.hasPointerCapture?.(id))
      canvas.releasePointerCapture(id);
    clearHover();
  };
}
