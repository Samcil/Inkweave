import { Point, Tool, tools, width, height } from "./model";
import { paint } from "./render";
export function bind(
  canvas: HTMLCanvasElement,
  active: () => Tool,
  enabled: (tool: Tool) => boolean,
  finish: (tool: Tool, path: Point[]) => void,
  redraw: () => void,
) {
  const ctx = canvas.getContext("2d")!;
  let pointer: number | null = null,
    path: Point[] = [],
    tool: Tool;
  function sample(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e]) {
      const point = {
        x:
          Math.round(
            Math.max(
              0,
              Math.min(width, ((ev.clientX - rect.left) * width) / rect.width),
            ) * 10,
          ) / 10,
        y:
          Math.round(
            Math.max(
              0,
              Math.min(
                height,
                ((ev.clientY - rect.top) * height) / rect.height,
              ),
            ) * 10,
          ) / 10,
        p:
          ev.pointerType === "pen" && ev.pressure
            ? Math.round(ev.pressure * 100) / 100
            : 0.5,
      };
      const prev = path[path.length - 1];
      if (prev && prev.x === point.x && prev.y === point.y) continue;
      path.push(point);
      paint(
        ctx,
        prev ? [prev, point] : [point],
        tool.name === "Pen"
          ? "#162944"
          : tool.name === "Eraser"
            ? "#db6955"
            : "#008577",
      );
    }
  }
  canvas.onpointerdown = (e) => {
    if (
      pointer !== null ||
      e.pointerType === "touch" ||
      ![0, 5].includes(e.button)
    )
      return;
    tool =
      e.pointerType === "pen" && (e.button === 5 || e.buttons & 32)
        ? tools[2]
        : active();
    if (!enabled(tool)) return;
    e.preventDefault();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    path = [];
    sample(e);
  };
  canvas.onpointermove = (e) => {
    if (e.pointerId === pointer) sample(e);
  };
  canvas.onpointerup = (e) => {
    if (e.pointerId === pointer) {
      sample(e);
      pointer = null;
      finish(tool, path);
    }
  };
  canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
    if (e.pointerId === pointer) {
      pointer = null;
      redraw();
    }
  };
}
