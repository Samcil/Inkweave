import { extent } from "./geometry";
import {
  bounds,
  decode,
  height,
  Page,
  Paper,
  Point,
  Stroke,
  Style,
  width,
} from "./model";

const legacy: Style = { kind: "pen", color: "#162944", size: 3.5 };
const paperColor = "#fffdf8",
  guideColor = "#cfdae6",
  spacing = 32;
const round = (v: number) => Math.round(v * 100) / 100;
const safeColor = (color: string) =>
  /^#[0-9a-f]{6}$/i.test(color) ? color : legacy.color;
const opacity = (style: Style) =>
  style.kind === "highlighter"
    ? Math.max(0, Math.min(1, style.opacity ?? 0.38))
    : 1;

function thickness(style: Style, p: number) {
  // At half pressure a pen writes at the chosen size. The original
  // fixed 3.5 pen thus retains its old 1.5 to 5.5 pressure range.
  if (style.kind !== "pen") return round(style.size);
  return Math.max(
    0.1,
    Math.round((10 * style.size * (1.5 + 4 * p)) / 3.5) / 10,
  );
}

interface PathSink {
  start(x: number, y: number, size: number): void;
  line(x: number, y: number): void;
  curve(cx: number, cy: number, x: number, y: number): void;
  end(): void;
}

// Both renderers use the same midpoint curves. Group equal widths to
// keep SVGs small and composite an entire marker stroke in one operation.
function trace(points: Point[], style: Style, path: PathSink) {
  if (!points.length) return;
  const first = points[0];
  let size = thickness(style, first.p);
  path.start(first.x, first.y, size);
  if (points.length === 1) path.line(first.x + 0.01, first.y);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2;
    if (i === 1) path.line(x, y);
    else if (
      Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 24 ||
      Math.abs(a.x - points[i - 2].x) + Math.abs(a.y - points[i - 2].y) > 24
    ) {
      // Preserve corners of sparse shapes and straight segments.
      path.line(a.x, a.y);
      path.line(x, y);
    } else path.curve(a.x, a.y, x, y);
    const next = thickness(style, b.p);
    if (next !== size) {
      path.end();
      path.start(x, y, next);
      size = next;
    }
    if (i === points.length - 1) path.line(b.x, b.y);
  }
  path.end();
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  style: Style = legacy,
) {
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = safeColor(style.color);
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * opacity(style);
  trace(points, style, {
    start(x, y, size) {
      ctx.beginPath();
      ctx.lineWidth = size;
      ctx.moveTo(x, y);
    },
    line(x, y) {
      ctx.lineTo(x, y);
    },
    curve(cx, cy, x, y) {
      ctx.quadraticCurveTo(cx, cy, x, y);
    },
    end() {
      ctx.stroke();
    },
  });
  ctx.globalAlpha = alpha;
}

export function paint(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  color: string,
) {
  drawStroke(ctx, points, { ...legacy, color });
}

function drawPaper(ctx: CanvasRenderingContext2D, paper: Paper) {
  if (paper === "default") return;
  ctx.fillStyle = paperColor;
  ctx.fillRect(0, 0, width, height);
  if (paper === "plain") return;
  ctx.beginPath();
  ctx.strokeStyle = ctx.fillStyle = guideColor;
  ctx.lineWidth = 1;
  for (let y = spacing / 2; y < height; y += spacing) {
    if (paper === "dots") {
      for (let x = spacing / 2; x < width; x += spacing) {
        ctx.moveTo(x + 1.2, y);
        ctx.arc(x, y, 1.2, 0, 2 * Math.PI);
      }
    } else {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
  }
  if (paper === "grid") {
    for (let x = spacing / 2; x < width; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
  }
  if (paper === "dots") ctx.fill();
  else ctx.stroke();
}

// Native editor ink is transparent and follows the note's own paper.
// Its context has already been translated into document coordinates.
export type Viewport = { top: number; width: number; height: number };

export function drawPage(
  ctx: CanvasRenderingContext2D,
  page: Page,
  selection: string[] = [],
  viewport?: Viewport,
) {
  ctx.save();
  if (viewport) ctx.clearRect(0, viewport.top, viewport.width, viewport.height);
  else {
    ctx.clearRect(0, 0, width, height);
    drawPaper(ctx, page.paper ?? "dots");
  }
  const selected = new Set(selection);
  for (const s of page.strokes) {
    const style = s.style ?? legacy;
    if (viewport) {
      const box = extent(s);
      if (
        box.bottom + style.size < viewport.top ||
        box.top - style.size > viewport.top + viewport.height ||
        box.left - style.size > viewport.width
      )
        continue;
    }
    drawStroke(
      ctx,
      s.points,
      selected.has(s.id) ? { ...style, color: "#008577" } : style,
    );
  }
  ctx.restore();
}

function svgStroke(stroke: Stroke) {
  const style = stroke.style ?? legacy;
  let body = "",
    d = "",
    weight = 0;
  trace(stroke.points, style, {
    start(x, y, size) {
      weight = size;
      d = `M${round(x)} ${round(y)}`;
    },
    line(x, y) {
      d += `L${round(x)} ${round(y)}`;
    },
    curve(cx, cy, x, y) {
      d += `Q${round(cx)} ${round(cy)} ${round(x)} ${round(y)}`;
    },
    end() {
      body += `<path stroke-width="${weight}" d="${d}"/>`;
    },
  });
  return `<g stroke="${safeColor(style.color)}" opacity="${opacity(style)}">${body}</g>`;
}

function guides(paper: Paper) {
  if (paper === "default" || paper === "plain") return "";
  const half = spacing / 2;
  const mark =
    paper === "dots"
      ? `<circle cx="${half}" cy="${half}" r="1.2" fill="${guideColor}"/>`
      : `<path stroke="${guideColor}" d="M0 ${half}H${spacing}${paper === "grid" ? `M${half} 0V${spacing}` : ""}"/>`;
  return `<defs><pattern id="guides" width="${spacing}" height="${spacing}" patternUnits="userSpaceOnUse">${mark}</pattern></defs><rect width="100%" height="100%" fill="url(#guides)"/>`;
}

export function svg(strokes: Stroke[], ids?: string[], paper: Paper = "dots") {
  const selected = ids && new Set(ids);
  const ink = selected ? strokes.filter((s) => selected.has(s.id)) : strokes;
  const crop = ids && bounds(ink, ids);
  return renderSvg(
    ink,
    crop,
    (x, y, w, h) =>
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ids ? "#fff1af" : paperColor}"/>` +
      (ids ? "" : guides(paper)),
    24,
  ).svg;
}

function renderSvg(
  ink: Stroke[],
  crop: ReturnType<typeof bounds> | undefined,
  underlay: (x: number, y: number, w: number, h: number) => string,
  minPad: number,
) {
  const pad = ink.reduce(
    (margin, s) =>
      Math.max(margin, Math.ceil((s.style?.size ?? legacy.size) * 0.8) + 6),
    minPad,
  );
  const [x, y, w, h] = crop
    ? [crop.x - pad, crop.y - pad, crop.w + 2 * pad, crop.h + 2 * pad].map(
        round,
      )
    : [0, 0, width, height];
  return {
    width: w,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">` +
      underlay(x, y, w, h) +
      `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${ink.map(svgStroke).join("")}</g></svg>`,
  };
}

function snippetPage(raw: string, id: string) {
  const page = decode(raw, id);
  if (!page.strokes.length)
    throw Error("Write something before inserting ink.");
  if (page.regions.length)
    throw Error("Ink snippets cannot contain linked regions.");
  return page;
}

export function snippet(page: Page): { svg: string; width: number } {
  // JSON escapes keep arbitrary extension fields inside XML text, including
  // strings containing a closing metadata tag. JSON.parse reverses them.
  const raw = JSON.stringify(page).replace(
    /[<>&\u007f-\uffff]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  const ink = snippetPage(raw, page.id).strokes;
  return renderSvg(
    ink,
    bounds(
      ink,
      ink.map((s) => s.id),
    ),
    () => `<metadata id="inkweave">${raw}</metadata>`,
    0,
  );
}

export function readSnippet(source: string, id: string): Page {
  // Read only the model. External SVG markup is never inserted into the DOM.
  const match =
    /^<svg [^<>]*><metadata id="inkweave">([^<>]+)<\/metadata>/.exec(source);
  if (
    !match ||
    !source.endsWith("</svg>") ||
    source.includes("<metadata", match[0].length)
  )
    throw Error("Invalid Inkweave snippet.");
  return snippetPage(match[1], id);
}

// Repaint changed ink and its neighbours only. Outward rounding keeps the
// antialiased edge of a clip from leaving a seam across a translucent stroke.
export function redrawChanges(
  ctx: CanvasRenderingContext2D,
  before: Page,
  after: Page,
  viewport?: Viewport,
) {
  if (before.paper !== after.paper) return drawPage(ctx, after, [], viewport);
  if (before.strokes === after.strokes) return;
  const prior = new Set(before.strokes),
    next = new Set(after.strokes);
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  function expand(s: Stroke) {
    const box = extent(s),
      pad = (s.style?.size ?? 4) + 2;
    x = Math.min(x, Math.floor(box.left - pad));
    y = Math.min(y, Math.floor(box.top - pad));
    r = Math.max(r, Math.ceil(box.right + pad));
    b = Math.max(b, Math.ceil(box.bottom + pad));
  }
  for (const s of prior) if (!next.has(s)) expand(s);
  for (const s of next) if (!prior.has(s)) expand(s);
  if (!Number.isFinite(x)) return;
  const nearby = after.strokes.filter((s) => {
    const box = extent(s),
      pad = (s.style?.size ?? 4) + 2;
    return (
      box.left - pad <= r &&
      box.top - pad <= b &&
      box.right + pad >= x &&
      box.bottom + pad >= y
    );
  });
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, r - x, b - y);
  ctx.clip();
  drawPage(ctx, { ...after, strokes: nearby }, [], viewport);
  ctx.restore();
}
