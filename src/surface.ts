import { bind } from "./input";
import { scrolling, fitWidth } from "./scroll";
import { extent } from "./geometry";
import {
  Notebook,
  type Limits,
  Point,
  Tool,
  Page,
  pen,
  eraser,
  selectionTool,
  rectanglePath,
  bounds,
  width,
  height,
} from "./model";
import { drawPage, drawStroke, redrawChanges, type Viewport } from "./render";
import { closedShape, shapePoints } from "./shapes";
import type { Prefs } from "./preferences";

type Rect = NonNullable<ReturnType<typeof bounds>>;
const accent = "#007969";
function handle(b: Rect, { width, height }: Limits) {
  return {
    x: Math.min(width - 10, b.x + b.w + 12),
    y: Math.min(height - 10, b.y + b.h + 12),
  };
}
function ring(
  ctx: CanvasRenderingContext2D,
  p: { x: number; y: number },
  r: number,
  fill: string,
) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();
}
function outline(ctx: CanvasRenderingContext2D, b: Rect, limits: Limits) {
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.strokeRect(b.x - 10, b.y - 10, b.w + 20, b.h + 20);
  ctx.setLineDash([]);
  if (b.w + b.h > 0) ring(ctx, handle(b, limits), 9, accent);
  ctx.restore();
}
function gesture(
  tool: Tool,
  start: Point,
  b: Rect | null,
  limits: Limits,
): Tool {
  if (!b || tool.name !== "Lasso") return tool;
  const corner = handle(b, limits);
  const resize =
    b.w + b.h > 0 && Math.hypot(start.x - corner.x, start.y - corner.y) < 18;
  const move =
    start.x >= b.x - 10 &&
    start.x <= b.x + b.w + 10 &&
    start.y >= b.y - 10 &&
    start.y <= b.y + b.h + 10;
  return resize || move ? { ...tool, name: resize ? "Resize" : "Move" } : tool;
}
export function transformSelection(
  book: Notebook,
  path: Point[],
  resize: boolean,
) {
  const b = bounds(book.page.strokes, book.selection);
  if (!b || path.length < 2) return;
  const last = path[path.length - 1],
    dx = last.x - path[0].x,
    dy = last.y - path[0].y;
  if (resize) {
    const scale = 1 + (dx * b.w + dy * b.h) / (b.w * b.w + b.h * b.h || 1);
    book.transform(0, 0, Math.max(0.05, scale));
  } else book.transform(dx, dy, 1);
}

export function surface(
  sheet: HTMLElement,
  book: Notebook,
  prefs: Prefs,
  disabled: string[],
  changed: () => void,
  report: (e: unknown) => void,
  signal?: (barrel: boolean) => void,
  native?: HTMLElement,
) {
  const factor = Math.min(2, Math.max(1, Math.ceil(window.devicePixelRatio)));
  let viewport: Viewport | undefined;
  const create = (label: string) => {
    const canvas = sheet.createEl("canvas", { attr: { "aria-label": label } });
    if (!native) {
      canvas.width = width * factor;
      canvas.height = height * factor;
    }
    const ctx = canvas.getContext("2d")!;
    ctx.scale(factor, factor);
    return ctx;
  };
  const base = create("Saved ink"),
    live = create("Write with a pen or mouse");
  let frame = 0,
    box: Rect | null = null,
    rendered: Page | undefined;
  let hadSelection = false,
    cursor = false;
  let sweepLength = 0;
  const clearLive = () => {
    if (viewport)
      live.clearRect(0, viewport.top, viewport.width, viewport.height);
    else live.clearRect(0, 0, width, height);
  };
  const clear = () => {
    sweepLength = 0;
    cursor = false;
    cancelAnimationFrame(frame);
    frame = 0;
    clearLive();
  };
  function refresh() {
    clear();
    const page = book.page;
    if (!native && (!rendered || rendered.paper !== page.paper))
      sheet.setAttribute("data-paper", page.paper ?? "dots");
    // A normal stroke adds just one draw operation to the committed layer.
    if (rendered !== page || hadSelection || book.selection.length) {
      if (
        rendered &&
        !hadSelection &&
        !book.selection.length &&
        page.paper === rendered.paper &&
        page.strokes.length === rendered.strokes.length + 1 &&
        rendered.strokes.every((s, i) => page.strokes[i] === s)
      ) {
        const last = page.strokes[page.strokes.length - 1];
        drawStroke(base, last.points, last.style);
      } else if (rendered && !hadSelection && !book.selection.length)
        redrawChanges(base, rendered, page, viewport);
      else drawPage(base, page, book.selection, viewport);
    }
    rendered = page;
    hadSelection = !!book.selection.length;
    box = hadSelection ? bounds(page.strokes, book.selection) : null;
    if (box) outline(base, box, book.limits);
  }
  const erase = () => eraser(prefs.radius, prefs.whole, prefs.highlightsOnly);
  function active() {
    switch (prefs.mode) {
      case "Highlighter":
        return pen({ ...prefs.highlighter });
      case "Shape":
        return { ...pen({ ...prefs.pen }), name: "Shape" };
      case "Lasso":
        return selectionTool(prefs.rectangle, prefs.partial);
      case "Eraser":
        return erase();
      default:
        return pen({ ...prefs.pen });
    }
  }
  function finish(t: Tool, path: Point[]) {
    try {
      if (t.name === "Move" || t.name === "Resize")
        transformSelection(book, path, t.name === "Resize");
      else
        book.apply(
          t,
          t.name === "Shape"
            ? shapePoints(prefs.shape, path, book.limits)
            : (t.name === "Pen" || t.name === "Highlighter") &&
                !native &&
                prefs.autoShape &&
                !disabled.includes("Shape")
              ? closedShape(path)
              : path,
        );
    } catch (e) {
      report(e);
    }
    changed();
  }
  function preview(t: Tool, path: Point[]) {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      clearLive();
      const last = path[path.length - 1];
      if (!last) return;
      if (t.name === "Move" || t.name === "Resize") {
        const temp = new Notebook(book.page, book.limits);
        temp.selection = book.selection;
        transformSelection(temp, path, t.name === "Resize");
        const selected = new Set(book.selection);
        if (rendered) {
          drawPage(
            base,
            {
              ...book.page,
              strokes: book.page.strokes.filter((s) => !selected.has(s.id)),
            },
            [],
            viewport,
          );
          rendered = undefined;
        }
        for (const s of temp.page.strokes)
          if (selected.has(s.id)) drawStroke(live, s.points, s.style);
        const rect = bounds(temp.page.strokes, book.selection);
        if (rect) outline(live, rect, book.limits);
      } else if (t.name === "Eraser") {
        // Expose the true clipped ink during the drag, without adding undo steps.
        const before = rendered ?? book.page;
        const { strokes } = t.finish(
          before.strokes,
          path.slice(Math.max(0, sweepLength - 1)),
        );
        sweepLength = path.length;
        const after = { ...before, strokes };
        if (!rendered || hadSelection) drawPage(base, after, [], viewport);
        else redrawChanges(base, before, after, viewport);
        rendered = after;
        hadSelection = false;
        ring(live, last, prefs.radius, "#ffffff66");
      } else if (t.name === "Lasso") {
        live.save();
        live.beginPath();
        for (const q of prefs.rectangle ? rectanglePath(path) : path)
          live.lineTo(q.x, q.y);
        live.closePath();
        live.fillStyle = "#00968018";
        live.fill();
        live.strokeStyle = accent;
        live.lineWidth = 2;
        live.setLineDash([7, 5]);
        live.stroke();
        live.restore();
      } else {
        const points =
          t.name === "Shape" && prefs.shape !== "auto"
            ? shapePoints(prefs.shape, path, book.limits)
            : path;
        drawStroke(
          live,
          points,
          t.name === "Highlighter" ? prefs.highlighter : prefs.pen,
        );
      }
    });
  }
  // Allocate only viewport-sized layers, even for a very long note. Both
  // layers use the same transform so a pen-up never shifts the stroke.
  const scroll = native
    ? scrolling(
        native,
        live.canvas,
        paintViewport,
        book.page.strokes.reduce(
          (bottom, s) => Math.max(bottom, extent(s).bottom),
          0,
        ),
      )
    : undefined;
  let measuredWidth = 0;
  function paintViewport() {
    if (!scroll) return;
    const w = sheet.clientWidth,
      h = sheet.clientHeight;
    if (!w || !h) return;
    if (w !== measuredWidth) {
      measuredWidth = w;
      scroll.fit(fitWidth(w, book.page.strokes));
    }
    const zoom = scroll.scale();
    const density = factor * zoom;
    const dy = Math.round(scroll.offset() * density);
    const top = dy / density;
    if (
      viewport &&
      base.canvas.width === w * factor &&
      base.canvas.height === h * factor &&
      viewport.width === w / zoom &&
      viewport.top === top
    )
      return;
    viewport = { width: w / zoom, height: h / zoom, top };
    for (const ctx of [base, live]) {
      const canvas = ctx.canvas;
      if (canvas.width !== w * factor) canvas.width = w * factor;
      if (canvas.height !== h * factor) canvas.height = h * factor;
      ctx.setTransform(density, 0, 0, density, 0, -dy);
    }
    rendered = undefined;
    refresh();
  }
  const observer = native ? new ResizeObserver(paintViewport) : undefined;
  observer?.observe(sheet);
  if (native) paintViewport();
  const unbind = bind(
    live.canvas,
    active,
    (t) => !disabled.includes(t.name),
    finish,
    refresh,
    {
      ...scroll?.options,
      eraser: erase,
      signal,
      preview,
      start: (t, p) => gesture(t, p, box, book.limits),
      hover: (t, p) => {
        if (frame || (!cursor && (!p || t.name !== "Eraser"))) return;
        cursor = !!p && t.name === "Eraser";
        clearLive();
        if (p && t.name === "Eraser") ring(live, p, prefs.radius, "#ffffff66");
      },
    },
  );
  return {
    refresh,
    scrollTop: () => scroll?.offset() ?? 0,
    restoreScroll(top: number) {
      scroll?.restore(top);
      paintViewport();
    },
    dispose() {
      observer?.disconnect();
      scroll?.dispose();
      clear();
      unbind();
    },
  };
}
