// Four stacked canvases, cheapest-to-change on top:
//   paper   page backgrounds, patterns, pictures (redrawn on view change)
//   dry     committed ink for the current view   (incremental + dirty rects)
//   overlay lasso, selection, hover cursor       (tiny, redrawn freely)
//   wet     the stroke under the pen             (desynchronized, every frame)
import type { Box } from "../core/geometry";
import { beneath, outline, strokeOpacity, strokeOutline, tracePath } from "../core/outline";
import { SpatialIndex } from "../core/spatial";
import { paperArt, type Seg } from "../core/paper";
import { TINTS, isHighlighter, isMath, mathTex, type Doc, type NamedTint, type Page, type Point, type Sample, type Stroke, type Style } from "../core/types";
import { pageColours } from "./paper-colour";
import { Pictures } from "./pictures";
import { layout, toDoc, visiblePages, type Direction, type Layout, type View } from "./viewport";

export type Theme = {
  desk: string;
  paper: string;
  pattern: string;
  ink: string;
  accent: string;
  shadow: string;
  /** Paper colours, read from --iw-tint-<name> so dark themes can darken them. */
  tints: Record<NamedTint, string>;
};

export type LaserPoint = { x: number; y: number; t: number };

export type Overlay = {
  lasso?: { page: number; path: Point[]; rectangle: boolean };
  /** `rotatable` is false when the selection holds pictures, which stay upright. */
  selection?: { page: number; box: { x: number; y: number; w: number; h: number }; rotatable?: boolean };
  hover?: { x: number; y: number; radius: number; eraser: boolean };
  flash?: { page: number; box: Box; until: number };
  regions?: { page: number; box: Box }[];
  /** Laser pointer: never part of the document. `trail` keeps a fading line. */
  laser?: { page: number; points: LaserPoint[]; color: string; rainbow: boolean; trail: boolean };
};

/** How long laser ink stays visible after it is drawn. */
export const LASER_FADE_MS = 1100;
/** Distance of the rotate handle above the selection, in CSS px. */
export const ROTATE_OFFSET = 30;

const SLOW_RENDER_MS = 12;
const SETTLE_MS = 140;
export const HANDLE_RADIUS = 11; // CSS px

type PageCache = { page: Page; index: SpatialIndex; order: Map<Stroke, number> };

const paths = new WeakMap<Stroke, Path2D>();
function pathOf(s: Stroke): Path2D {
  let p = paths.get(s);
  if (!p) {
    p = new Path2D();
    tracePath(p, strokeOutline(s));
    paths.set(s, p);
  }
  return p;
}

/**
 * Pencil grain: the colour with speckled alpha, as graphite on paper tooth.
 * Fixed to page space, so the grain zooms with the page like real paper.
 */
const grains = new Map<string, CanvasPattern | string>();
function grain(ctx: CanvasRenderingContext2D, colour: string): CanvasPattern | string {
  let g = grains.get(colour);
  if (g) return g;
  const c = ctx.canvas.ownerDocument.createElement("canvas");
  c.width = c.height = 48;
  const x = c.getContext("2d");
  if (!x) return colour;
  x.fillStyle = colour;
  x.fillRect(0, 0, 48, 48);
  const img = x.getImageData(0, 0, 48, 48);
  let seed = 7;
  for (let i = 3; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647; // deterministic: same grain on every redraw
    img.data[i] = 120 + (seed % 136);
  }
  x.putImageData(img, 0, 0);
  g = ctx.createPattern(c, "repeat") ?? colour;
  grains.set(colour, g);
  return g;
}

export class Renderer {
  readonly root: HTMLDivElement;
  private canvases: Record<"paper" | "dry" | "overlay" | "wet", HTMLCanvasElement>;
  private ctx: Record<"paper" | "dry" | "overlay" | "wet", CanvasRenderingContext2D>;
  private doc: Doc = { pages: [] };
  /** Called after each paint and each moved frame, with what is on screen. */
  onPaint?: (doc: Doc, layout: Layout, view: View) => void;
  private lay: Layout = { origins: [], width: 1, height: 1, pageWidth: 1, direction: "vertical" };
  private direction: Direction = "vertical";
  private caches = new Map<string, PageCache>();
  view: View = { scale: 1, x: 0, y: 0 };
  width = 0;
  height = 0;
  private dpr = 1;
  private renderedView?: View;
  private lastFullMs = 0;
  private frame = 0;
  private settle = 0;
  private overlayState: Overlay = {};
  private pictures = new Pictures();
  private unsubscribe = () => {};
  theme: Theme = {
    desk: "#e9e9e6",
    paper: "#fffffd",
    pattern: "rgba(0,0,0,0.16)",
    ink: "#1e1e1e",
    accent: "#7c5cff",
    shadow: "rgba(0,0,0,0.12)",
    tints: { cream: "#fbf5e6", mint: "#ecf7ef", sky: "#ebf3fb", rose: "#fbeef1", slate: "#eceef1" },
  };
  /** True when the wet canvas got a low-latency context (reported by the probe UI). */
  readonly lowLatency: boolean;

  constructor(host: HTMLElement) {
    const doc = host.ownerDocument;
    this.root = doc.createElement("div");
    this.root.className = "iw-stage";
    const make = (name: string) => {
      const c = doc.createElement("canvas");
      c.className = `iw-layer iw-${name}`;
      this.root.appendChild(c);
      return c;
    };
    this.canvases = {
      paper: make("paper"),
      dry: make("dry"),
      overlay: make("overlay"),
      wet: make("wet"),
    };
    const get = (c: HTMLCanvasElement, opts?: CanvasRenderingContext2DSettings) =>
      c.getContext("2d", opts) as CanvasRenderingContext2D;
    const wet = get(this.canvases.wet, { desynchronized: true });
    this.lowLatency = !!(wet.getContextAttributes?.() as { desynchronized?: boolean } | undefined)?.desynchronized;
    this.ctx = {
      paper: get(this.canvases.paper, { alpha: false }),
      dry: get(this.canvases.dry),
      overlay: get(this.canvases.overlay),
      wet,
    };
    host.appendChild(this.root);
  }

  get docLayout() {
    return this.lay;
  }

  /** Read colours from CSS variables so ink and paper follow the Obsidian theme. */
  readTheme() {
    const css = getComputedStyle(this.root);
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    this.theme = {
      desk: v("--iw-desk", this.theme.desk),
      paper: v("--iw-paper", this.theme.paper),
      pattern: v("--iw-pattern", this.theme.pattern),
      ink: v("--iw-ink", this.theme.ink),
      accent: v("--iw-accent", this.theme.accent),
      shadow: v("--iw-shadow", this.theme.shadow),
      tints: Object.fromEntries(TINTS.map((t) => [t, v(`--iw-tint-${t}`, this.theme.tints[t])])) as Record<NamedTint, string>,
    };
    this.requestFull();
  }

  resize() {
    const r = this.root.getBoundingClientRect();
    this.width = Math.max(1, Math.round(r.width));
    this.height = Math.max(1, Math.round(r.height));
    this.dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    for (const c of Object.values(this.canvases)) {
      c.width = Math.round(this.width * this.dpr);
      c.height = Math.round(this.height * this.dpr);
      c.style.width = `${this.width}px`;
      c.style.height = `${this.height}px`;
    }
    this.renderFull();
  }

  // --- document ---------------------------------------------------------------

  setDoc(doc: Doc) {
    this.doc = doc;
    this.lay = layout(doc, this.direction);
    const live = new Set<string>();
    for (const page of doc.pages) {
      live.add(page.id);
      const c = this.caches.get(page.id);
      if (!c) {
        const index = new SpatialIndex();
        index.sync(page.strokes);
        this.caches.set(page.id, { page, index, order: orderOf(page) });
      } else if (c.page !== page) {
        // Pictures live on the paper layer, which only a full render repaints.
        if (c.page.items !== page.items) this.requestFull();
        if (c.page.strokes !== page.strokes) {
          c.index.sync(page.strokes);
          c.order = orderOf(page);
        }
        c.page = page;
      }
    }
    for (const id of [...this.caches.keys()]) if (!live.has(id)) this.caches.delete(id);
  }

  /** Where pictures come from; the page repaints as each one finishes loading. */
  setPictures(p: Pictures) {
    this.unsubscribe();
    this.pictures = p;
    this.unsubscribe = p.subscribe(() => this.requestFull());
    this.requestFull();
  }

  /** Lay pages out top to bottom or side by side. */
  setDirection(d: Direction) {
    if (d === this.direction) return;
    this.direction = d;
    this.lay = layout(this.doc, d);
    this.requestFull();
  }

  strokesNear(pageIndex: number, box: Box): Set<Stroke> {
    const page = this.doc.pages[pageIndex];
    return page ? (this.caches.get(page.id)?.index.query(box) ?? new Set()) : new Set();
  }

  // --- view ---------------------------------------------------------------------

  setView(view: View, interactive = false) {
    this.view = view;
    if (interactive && this.renderedView && this.lastFullMs > SLOW_RENDER_MS) {
      // Too slow to redraw per frame: move the last image, redraw when settled.
      const rv = this.renderedView;
      const k = view.scale / rv.scale;
      const tx = view.x - rv.x * k,
        ty = view.y - rv.y * k;
      const t = `translate(${tx}px, ${ty}px) scale(${k})`;
      this.canvases.paper.style.transform = t;
      this.canvases.dry.style.transform = t;
      clearTimeout(this.settle);
      this.settle = window.setTimeout(() => this.requestFull(), SETTLE_MS);
      this.drawOverlay();
      this.onPaint?.(this.doc, this.lay, view);
      return;
    }
    this.requestFull();
  }

  requestFull() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderFull();
    });
  }

  renderFull() {
    const start = performance.now();
    this.canvases.paper.style.transform = "";
    this.canvases.dry.style.transform = "";
    this.drawPaper();
    const ctx = this.ctx.dry;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    for (const i of visiblePages(this.doc, this.lay, this.view, this.width, this.height)) {
      const page = this.doc.pages[i];
      const o = this.lay.origins[i];
      const tl = toDoc(this.view, 0, 0),
        br = toDoc(this.view, this.width, this.height);
      this.drawStrokes(i, {
        left: tl.x - o.x,
        top: tl.y - o.y,
        right: br.x - o.x,
        bottom: br.y - o.y,
      }, page);
    }
    this.drawOverlay();
    this.renderedView = this.view;
    this.onPaint?.(this.doc, this.lay, this.view);
    this.lastFullMs = performance.now() - start;
  }

  get lastRenderMs() {
    return this.lastFullMs;
  }

  /** Map page units to device pixels for page `i`. */
  private pageTransform(ctx: CanvasRenderingContext2D, i: number) {
    const o = this.lay.origins[i];
    const s = this.view.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s, (this.view.x + o.x * this.view.scale) * this.dpr, (this.view.y + o.y * this.view.scale) * this.dpr);
  }

  private drawPaper() {
    const ctx = this.ctx.paper;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.theme.desk;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    const px = 1 / (this.view.scale * this.dpr); // one device pixel in page units
    for (const i of visiblePages(this.doc, this.lay, this.view, this.width, this.height)) {
      const page = this.doc.pages[i];
      this.pageTransform(ctx, i);
      ctx.fillStyle = this.theme.shadow;
      ctx.fillRect(3 * px, 4 * px, page.width, page.height);
      ctx.fillStyle = pageColours(this.theme, page.tint).paper;
      ctx.fillRect(0, 0, page.width, page.height);
      paintPaper(ctx, page, this.theme.pattern, px);
      if (page.items) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, page.width, page.height);
        ctx.clip();
        paintPictures(ctx, page, this.pictures, px, this.theme.pattern);
        ctx.restore();
      }
    }
  }

  /** "Auto" ink on page `i`: the theme's, unless the page's own colour needs the other. */
  private inkOn(i: number) {
    return pageColours(this.theme, this.doc.pages[i]?.tint).ink;
  }

  private colour(s: Style, i: number) {
    return s.color === "auto" ? this.inkOn(i) : s.color;
  }

  /** Fill one stroke's path with its colour, opacity and (pencil) grain. */
  private paint(ctx: CanvasRenderingContext2D, style: Style, i: number, path?: Path2D) {
    paintWith(ctx, style, this.inkOn(i), path);
  }

  /** Draw page strokes meeting `box` (page units), highlighters beneath ink. */
  private drawStrokes(i: number, box: Box, page: Page) {
    const cache = this.caches.get(page.id);
    if (!cache) return;
    const ctx = this.ctx.dry;
    ctx.save();
    this.pageTransform(ctx, i);
    ctx.beginPath();
    ctx.rect(0, 0, page.width, page.height);
    ctx.clip();
    const hits = [...cache.index.query(box)].sort((a, b) => cache.order.get(a)! - cache.order.get(b)!);
    for (const pass of [true, false])
      for (const s of hits) {
        if (beneath(s.style) !== pass) continue;
        this.paint(ctx, s.style, i, pathOf(s));
      }
    ctx.restore();
  }

  /** Append one committed stroke without redrawing anything else. */
  commitStroke(i: number, s: Stroke) {
    if (beneath(s.style)) {
      // Must sit beneath existing ink: redraw its area in order.
      const b = strokeOutlineBox(s);
      return this.invalidate(i, b);
    }
    const page = this.doc.pages[i];
    if (!page) return;
    // Mid pan/zoom the dry canvas still shows the old view under a CSS
    // transform; drawing at the new view would misplace the stroke.
    if (this.canvases.dry.style.transform) return this.requestFull();
    const ctx = this.ctx.dry;
    ctx.save();
    this.pageTransform(ctx, i);
    ctx.beginPath();
    ctx.rect(0, 0, page.width, page.height);
    ctx.clip();
    ctx.fillStyle = this.colour(s.style, i);
    ctx.fill(pathOf(s));
    ctx.restore();
  }

  /** Clear and redraw only the part of page `i` inside `box` (page units). */
  invalidate(i: number, box: Box) {
    const page = this.doc.pages[i];
    if (!page) return;
    if (this.canvases.dry.style.transform) return this.requestFull();
    const pad = 2;
    const o = this.lay.origins[i];
    const s = this.view.scale;
    const x0 = Math.floor(((o.x + box.left) * s + this.view.x) * this.dpr) - pad,
      y0 = Math.floor(((o.y + box.top) * s + this.view.y) * this.dpr) - pad,
      x1 = Math.ceil(((o.x + box.right) * s + this.view.x) * this.dpr) + pad,
      y1 = Math.ceil(((o.y + box.bottom) * s + this.view.y) * this.dpr) + pad;
    const ctx = this.ctx.dry;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
    const g = (pad + 1) / (s * this.dpr);
    this.drawStrokes(i, { left: box.left - g, top: box.top - g, right: box.right + g, bottom: box.bottom + g }, page);
    ctx.restore();
  }

  // --- wet ink --------------------------------------------------------------------

  drawLive(i: number, style: Style, points: readonly Sample[], predicted: readonly Sample[]) {
    const ctx = this.ctx.wet;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (!points.length) return;
    this.pageTransform(ctx, i);
    const polys = outline(style, predicted.length ? [...points, ...predicted] : points, false);
    ctx.beginPath();
    tracePath(ctx, polys);
    this.paint(ctx, style, i);
  }

  clearLive() {
    const ctx = this.ctx.wet;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  // --- overlay ------------------------------------------------------------------

  setOverlay(o: Overlay) {
    this.overlayState = o;
    this.drawOverlay();
  }

  get overlay() {
    return this.overlayState;
  }

  private drawOverlay() {
    const ctx = this.ctx.overlay;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    const o = this.overlayState;
    const px = (n: number) => n / this.view.scale; // CSS px in page units
    ctx.lineJoin = ctx.lineCap = "round";
    for (const r of o.regions ?? []) {
      this.pageTransform(ctx, r.page);
      ctx.fillStyle = this.theme.accent;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(r.box.left - 8, r.box.top - 8, r.box.right - r.box.left + 16, r.box.bottom - r.box.top + 16);
      ctx.globalAlpha = 1;
    }
    if (o.flash && o.flash.until > performance.now()) {
      const b = o.flash.box;
      this.pageTransform(ctx, o.flash.page);
      ctx.fillStyle = this.theme.accent;
      ctx.globalAlpha = 0.22;
      ctx.fillRect(b.left - 12, b.top - 12, b.right - b.left + 24, b.bottom - b.top + 24);
      ctx.globalAlpha = 1;
    }
    if (o.lasso && o.lasso.path.length > 1) {
      this.pageTransform(ctx, o.lasso.page);
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = px(1.5);
      ctx.setLineDash([px(6), px(5)]);
      ctx.beginPath();
      const p = o.lasso.path;
      if (o.lasso.rectangle) {
        const a = p[0],
          b = p[p.length - 1];
        ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      } else {
        ctx.moveTo(p[0].x, p[0].y);
        for (const q of p) ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (o.selection) {
      const { box } = o.selection;
      this.pageTransform(ctx, o.selection.page);
      const m = px(8);
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = px(1.5);
      ctx.setLineDash([px(5), px(4)]);
      ctx.strokeRect(box.x - m, box.y - m, box.w + 2 * m, box.h + 2 * m);
      ctx.setLineDash([]);
      ctx.fillStyle = this.theme.paper;
      ctx.beginPath();
      ctx.arc(box.x + box.w + m, box.y + box.h + m, px(HANDLE_RADIUS - 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Rotate handle: a stalk up from the top edge, like Samsung Notes.
      if (o.selection.rotatable !== false) {
        const cx = box.x + box.w / 2,
          top = box.y - m;
        ctx.beginPath();
        ctx.moveTo(cx, top);
        ctx.lineTo(cx, top - px(ROTATE_OFFSET) + px(HANDLE_RADIUS - 3));
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, top - px(ROTATE_OFFSET), px(HANDLE_RADIUS - 3), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, top - px(ROTATE_OFFSET), px(4), -Math.PI * 0.9, Math.PI * 0.4);
        ctx.stroke();
      }
    }
    if (o.laser && o.laser.points.length) this.drawLaser(ctx, o.laser);
    if (o.hover) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.strokeStyle = o.hover.eraser ? "#e5484d" : this.theme.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(o.hover.x, o.hover.y, Math.max(3, o.hover.radius), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawLaser(ctx: CanvasRenderingContext2D, l: NonNullable<Overlay["laser"]>) {
    this.pageTransform(ctx, l.page);
    const now = performance.now();
    const px = (n: number) => n / this.view.scale;
    const pts = l.points;
    const hue = (i: number) => `hsl(${(i * 9 + now / 8) % 360} 95% 55%)`;
    ctx.lineCap = ctx.lineJoin = "round";
    if (l.trail)
      for (let i = 1; i < pts.length; i++) {
        const age = (now - pts[i].t) / LASER_FADE_MS;
        if (age >= 1) continue;
        ctx.globalAlpha = 1 - age;
        ctx.strokeStyle = l.rainbow ? hue(i) : l.color;
        ctx.lineWidth = px(5);
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    const last = pts[pts.length - 1];
    const age = (now - last.t) / LASER_FADE_MS;
    if (age < 1) {
      // A glowing dot at the tip, as a real laser pointer.
      ctx.globalAlpha = 1 - age;
      ctx.fillStyle = l.rainbow ? hue(pts.length) : l.color;
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 12 * this.dpr;
      ctx.beginPath();
      ctx.arc(last.x, last.y, px(6), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.unsubscribe();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.settle);
    this.root.remove();
  }
}

function orderOf(page: Page) {
  const m = new Map<Stroke, number>();
  page.strokes.forEach((s, i) => m.set(s, i));
  return m;
}

export function strokeOutlineBox(s: Stroke): Box {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const poly of strokeOutline(s))
    for (const [x, y] of poly) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  return { left, top, right, bottom };
}

/** Fill a traced path with a style's colour, opacity and pencil grain. */
export function paintWith(ctx: CanvasRenderingContext2D, style: Style, ink: string, path?: Path2D) {
  ctx.globalAlpha = strokeOpacity(style);
  const colour = style.color === "auto" ? ink : style.color;
  ctx.fillStyle = style.pen === "pencil" ? grain(ctx, colour) : colour;
  if (path) ctx.fill(path);
  else ctx.fill();
  ctx.globalAlpha = 1;
}

/** A sample squiggle in `style`, for nib cards and the live preview. */
export function paintSample(canvas: HTMLCanvasElement, style: Style, ink: string) {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
  const w = canvas.clientWidth || canvas.width,
    h = canvas.clientHeight || canvas.height;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const n = 48,
    pad = Math.min(w * 0.12, 16 + style.width);
  const pts: Sample[] = Array.from({ length: n }, (_, i) => {
    const f = i / (n - 1);
    return {
      x: pad + f * (w - 2 * pad),
      y: h / 2 + Math.sin(f * Math.PI * 2) * h * 0.22,
      p: 0.3 + 0.6 * Math.sin(f * Math.PI),
      t: i * 8,
    };
  });
  // Highlighters are previewed straight, as they draw by default.
  const path = isHighlighter(style.pen) ? [pts[0], { ...pts[n - 1], y: pts[0].y }].map((q) => ({ ...q, y: h / 2 })) : pts;
  ctx.beginPath();
  tracePath(ctx, outline(style, path, true));
  paintWith(ctx, style, ink);
}

/**
 * Draw a page's ink into any context at `scale` page units per pixel: page
 * thumbnails and the image sent for handwriting recognition.
 */
/**
 * Draw a page's pictures in page units. A picture still loading shows a
 * dashed frame; one that cannot be found shows a crossed frame, so the space
 * it takes stays visible and selectable.
 */
export function paintPictures(ctx: CanvasRenderingContext2D, page: Page, pictures: Pictures | undefined, px: number, line: string, mathInk?: string) {
  for (const it of page.items ?? []) {
    // Maths is typeset in the DOM over the page (MathLayer). Thumbnails, which
    // have no DOM, show the LaTeX as text in its box.
    if (isMath(it)) {
      if (mathInk) paintMathText(ctx, mathTex(it), it, mathInk);
      continue;
    }
    const pic = pictures?.get(it.src) ?? "missing";
    if (typeof pic !== "string") {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(pic, it.x, it.y, it.w, it.h);
      continue;
    }
    ctx.save();
    ctx.strokeStyle = line;
    ctx.lineWidth = Math.max(1, 1.5 * px);
    ctx.setLineDash(pic === "loading" ? [8 * px, 6 * px] : []);
    ctx.strokeRect(it.x, it.y, it.w, it.h);
    if (pic === "missing") {
      ctx.beginPath();
      ctx.moveTo(it.x, it.y);
      ctx.lineTo(it.x + it.w, it.y + it.h);
      ctx.moveTo(it.x + it.w, it.y);
      ctx.lineTo(it.x, it.y + it.h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function paintMathText(ctx: CanvasRenderingContext2D, tex: string, it: { x: number; y: number; w: number; h: number }, ink: string) {
  ctx.save();
  ctx.fillStyle = ink;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const size = Math.min(it.h * 0.6, (it.w / Math.max(1, tex.length)) * 1.8);
  ctx.font = `italic ${Math.max(4, size)}px serif`;
  ctx.fillText(tex, it.x + it.w / 2, it.y + it.h / 2, it.w);
  ctx.restore();
}

export function paintPage(
  ctx: CanvasRenderingContext2D,
  page: Page,
  opts: {
    scale: number;
    ink: string;
    paper?: string;
    box?: { x: number; y: number; w: number; h: number };
    ids?: ReadonlySet<string>;
    /** Draw the page's pictures too (thumbnails do; recognition images do not). */
    pictures?: Pictures;
    /** Draw the paper pattern in this colour (template previews and thumbnails). */
    pattern?: string;
  },
) {
  const box = opts.box ?? { x: 0, y: 0, w: page.width, h: page.height };
  ctx.save();
  ctx.setTransform(opts.scale, 0, 0, opts.scale, -box.x * opts.scale, -box.y * opts.scale);
  if (opts.paper) {
    ctx.fillStyle = opts.paper;
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  if (opts.pattern) paintPaper(ctx, page, opts.pattern, 1 / opts.scale);
  if (opts.pictures) paintPictures(ctx, page, opts.pictures, 1 / opts.scale, "rgba(0,0,0,0.25)", opts.ink);
  const chosen = opts.ids ? page.strokes.filter((s) => opts.ids!.has(s.id)) : page.strokes;
  for (const pass of [true, false])
    for (const s of chosen) if (beneath(s.style) === pass) paintWith(ctx, s.style, opts.ink, pathOf(s));
  ctx.restore();
}

/**
 * The paper pattern of `page` (paper.ts), in page units. `px` is one device
 * pixel in page units, so lines never vanish when zoomed out.
 */
export function paintPaper(ctx: CanvasRenderingContext2D, page: Page, colour: string, px: number) {
  const art = paperArt(page.paper, page.width, page.height);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = colour;
  if (art.dots.length) {
    const r = Math.max(1.3, 1.2 * px);
    ctx.beginPath();
    for (const [x, y] of art.dots) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  const segs = (list: readonly Seg[], width: number) => {
    if (!list.length) return;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of list) {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
  };
  segs(art.lines, Math.max(0.6, px));
  segs(art.strong, Math.max(1.6, 1.5 * px));
  if (art.margin.length) {
    ctx.strokeStyle = "rgba(220, 80, 80, 0.35)";
    segs(art.margin, Math.max(1, px));
  }
  if (art.labels.length) {
    ctx.fillStyle = colour;
    ctx.font = "600 20px system-ui, sans-serif";
    ctx.textBaseline = "alphabetic";
    for (const l of art.labels) ctx.fillText(l.text, l.x, l.y);
  }
  ctx.restore();
}
