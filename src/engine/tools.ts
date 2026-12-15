// Tools turn a gesture on one page into page edits. They change the page
// live through the host; the controller records one undo step per gesture.
import type { Box } from "../core/geometry";
import {
  addStroke,
  clampTransform,
  eraseOn,
  makeStroke,
  removeStrokes,
  hasPictures,
  selectIn,
  selectionBox,
  transformStrokes,
} from "../core/notebook";
import { fitHighlight, restyleOn, rotateStrokes, straightLine, swipeLine } from "../core/edit";
import { snapToText, type TextLayer } from "../core/textbook";
import { fillRegion } from "../core/fill";
import { autoShape, mergeArrowHead, shapePoints } from "../core/shapes";
import { capReach } from "../core/outline";
import { isMark, type Colour, type Doc, type Page, type Point, type Sample, type Stroke, type Style } from "../core/types";
/** A head drawn this soon after its shaft (or before it) joins it into one arrow. */
const ARROW_PAIR_MS = 4000;
import { HANDLE_RADIUS, ROTATE_OFFSET, strokeOutlineBox, type LaserPoint, type Renderer } from "./renderer";
import type { Direction } from "./viewport";

export type ToolName = "pen" | "highlighter" | "eraser" | "lasso" | "restyle" | "laser";
export const TOOL_NAMES: readonly ToolName[] = ["pen", "highlighter", "eraser", "lasso", "restyle", "laser"];
/** What the toolbar editor arranges: the tools and Auto-fix shapes. */
export type BarItem = ToolName | "shapes";
export const BAR_ITEMS: readonly BarItem[] = [...TOOL_NAMES, "shapes"];
/** An edge of the page area, or "float": wherever the toolbar was let go. */
export type Dock = "top" | "bottom" | "left" | "right" | "float";

/**
 * How the highlighter treats a swipe. "auto" straightens only strokes that
 * are already nearly straight, so shading inside a shape stays freehand;
 * "straight" makes every swipe a ruler line (closed shapes keep their shape);
 * "free" never changes what was drawn.
 */
export type HighlightMode = "auto" | "straight" | "free";
export const HIGHLIGHT_MODES: readonly HighlightMode[] = ["auto", "straight", "free"];

export type EditorPrefs = {
  tool: ToolName;
  pen: Style;
  highlighter: Style;
  /** Pen: nearly straight strokes become straight lines. */
  straighten: boolean;
  highlightMode: HighlightMode;
  /** Highlighter: match the height of the handwriting underneath. */
  highlightFit: boolean;
  /** Eraser radius in CSS pixels, so it feels the same at any zoom. */
  eraser: { size: number; whole: boolean; highlightsOnly: boolean };
  lassoRect: boolean;
  /** Lasso also picks strokes that are only partly inside. */
  lassoPartial: boolean;
  /** Pause at the end of a stroke to snap it to a shape. */
  holdToShape: boolean;
  /** Samsung's "Auto-fix shapes": every shape-sized pen stroke snaps at pen-up, no pause. */
  autoShape: boolean;
  /** Samsung's "Lock canvas": fingers and the wheel no longer scroll or zoom. */
  lockCanvas: boolean;
  /** The user's own colours, shown first. */
  palette: Colour[];
  /** Colours used most recently, newest first. */
  recent: Colour[];
  /** Saved pen presets. */
  favourites: Style[];
  laser: { color: Colour; rainbow: boolean; trail: boolean };
  /** Samsung's "Change style": the look a swipe gives the strokes it crosses. */
  restyle: Style;
  /** Where the toolbar sits. */
  dock: Dock;
  /** A floating toolbar's top-left, as fractions of the page area. */
  floatAt: { x: number; y: number };
  /** The page bar: above the pages or below them. */
  pageBar: "top" | "bottom";
  /** Toolbar items left off the toolbar, in "More tools" (tools stay on the keyboard). */
  hiddenTools: BarItem[];
  /** The order of the toolbar's items, as arranged in Edit toolbar. */
  toolOrder: BarItem[];
  direction: Direction;
};

export const DEFAULT_PREFS: EditorPrefs = {
  tool: "pen",
  pen: { pen: "fountain", color: "auto", width: 2.6 },
  highlighter: { pen: "highlighter", color: "#ffd43b", width: 22 },
  straighten: false,
  highlightMode: "auto",
  highlightFit: false,
  eraser: { size: 14, whole: false, highlightsOnly: false },
  lassoRect: false,
  lassoPartial: false,
  holdToShape: true,
  autoShape: false,
  lockCanvas: false,
  palette: ["auto", "#1971c2", "#e03131", "#2f9e44", "#f08c00", "#7048e8"],
  recent: [],
  favourites: [],
  laser: { color: "#e5484d", rainbow: false, trail: true },
  restyle: { pen: "ballpoint", color: "#e03131", width: 2.6 },
  dock: "top",
  floatAt: { x: 0.04, y: 0.04 },
  pageBar: "top",
  hiddenTools: [],
  toolOrder: [...BAR_ITEMS],
  direction: "vertical",
};

export type Selection = { page: number; ids: string[] };

export interface ToolHost {
  readonly doc: Doc;
  readonly renderer: Renderer;
  readonly prefs: EditorPrefs;
  /** Live page update. `dirty` limits the repaint; "append" draws one stroke. */
  updatePage(index: number, page: Page, dirty: Box | { append: Stroke } | "full"): void;
  selection?: Selection;
  setSelection(sel?: Selection): void;
  setTimer(ms: number, fn: () => void): void;
  clearTimer(): void;
  /** Keep redrawing the overlay until the laser has faded. */
  animateLaser(): void;
  /** The printed text and links of a PDF page, placed on the page; undefined until loaded. */
  textOn?(page: number): { layer: TextLayer; src: string } | undefined;
  /** A highlight snapped to printed text. */
  highlighted?(page: number, text: string, src: string): void;
  /** A tap that selected nothing: follow a PDF link there. True if it did. */
  tapLink?(page: number, at: Point): boolean;
}

export interface Tool {
  begin(host: ToolHost, page: number, s: Sample): void;
  move(host: ToolHost, samples: Sample[], predicted: Sample[]): void;
  end(host: ToolHost): void;
  cancel(host: ToolHost): void;
}

// --- pen and highlighter ------------------------------------------------------

const HOLD_MS = 450,
  HOLD_SLOP = 3;

function densify(poly: Point[], pressure: number, t: number): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[i + 1];
    out.push({ x: a.x, y: a.y, p: pressure, t });
    if (!b) break;
    const n = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / 4);
    for (let k = 1; k < n; k++)
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, p: pressure, t });
  }
  return out;
}

/** End point of a straight stroke, levelled when within a few degrees of horizontal. */
/** How far (page units) the pen may wander and still count as a tap. */
const TAP_SLOP = 4;

function levelled(a: Sample, b: Sample): Sample {
  return Math.abs(b.y - a.y) < Math.abs(b.x - a.x) * Math.tan((5 * Math.PI) / 180) ? { ...b, y: a.y } : b;
}

export class PenTool implements Tool {
  private page = 0;
  private points: Sample[] = [];
  private t0 = 0;
  private style!: Style;
  private anchor?: Sample;
  /** Straight highlighter: the live stroke is a line from the first point. */
  private straight = false;
  private mode: HighlightMode = "auto";
  snapped = false;

  constructor(private which: "pen" | "highlighter") {}

  begin(host: ToolHost, page: number, s: Sample) {
    this.page = page;
    this.points = [s];
    this.t0 = Date.now();
    this.style = host.prefs[this.which];
    this.mode = host.prefs.highlightMode;
    this.straight = this.which === "highlighter" && this.mode === "straight";
    this.snapped = false;
    // Start loading a PDF page's text now, so it is ready when the pen lifts.
    if (this.which === "highlighter") host.textOn?.(page);
    this.anchor = s;
    this.draw(host, []);
    this.armHold(host);
  }

  move(host: ToolHost, samples: Sample[], predicted: Sample[]) {
    if (this.snapped) return;
    for (const s of samples) {
      const last = this.points[this.points.length - 1];
      if (last && last.x === s.x && last.y === s.y) continue;
      this.points.push(s);
      if (this.anchor && Math.hypot(s.x - this.anchor.x, s.y - this.anchor.y) > HOLD_SLOP) {
        this.anchor = s;
        this.armHold(host);
      }
    }
    this.draw(host, predicted);
  }

  private draw(host: ToolHost, predicted: Sample[]) {
    if (this.straight && !this.snapped) {
      const a = this.points[0],
        b = levelled(a, predicted[predicted.length - 1] ?? this.points[this.points.length - 1]);
      host.renderer.drawLive(this.page, this.style, densify([a, b], a.p, b.t), []);
      return;
    }
    host.renderer.drawLive(this.page, this.style, this.points, predicted);
  }

  private armHold(host: ToolHost) {
    if (!host.prefs.holdToShape) return;
    host.setTimer(HOLD_MS, () => {
      if (this.points.length < 8) return;
      const fitted = shapePoints("auto", this.points);
      if (fitted === this.points || fitted.length === this.points.length) return;
      const mean = this.points.reduce((n, q) => n + q.p, 0) / this.points.length;
      this.points = densify(fitted, mean, this.points[this.points.length - 1].t);
      this.snapped = true;
      host.renderer.drawLive(this.page, this.style, this.points, []);
    });
  }

  /** The stroke as it should be kept: straightened, shaped or fitted to text. */
  private shaped(host: ToolHost, page: Page): { points: Sample[]; style: Style } {
    let points = this.points;
    let style = this.style;
    let line = false;
    if (!this.snapped && points.length > 1) {
      const mean = points.reduce((n, q) => n + q.p, 0) / points.length;
      const t = points[points.length - 1].t;
      if (this.straight) {
        // Follow shapes: a closed box or ellipse stays one; anything else is a line.
        const fitted = shapePoints("auto", points);
        if (fitted.length > 2 && fitted !== points) points = densify(fitted, mean, t);
        else {
          points = densify([points[0], levelled(points[0], points[points.length - 1])], mean, t);
          line = true;
        }
      } else if (this.which === "pen" && host.prefs.autoShape && autoShape(points) !== points) {
        points = densify(autoShape(points), mean, t);
      } else if (this.which === "pen" && host.prefs.straighten) {
        const l = straightLine(points);
        if (l) points = densify(l, mean, t);
      } else if (this.which === "highlighter" && this.mode === "auto") {
        const l = straightLine(points) ?? swipeLine(points);
        if (l) {
          points = densify([l[0], levelled(l[0] as Sample, l[1] as Sample)], mean, t);
          line = true;
        }
      } else if (this.which === "highlighter") line = !!straightLine(points);
    }
    if (this.which === "highlighter" && host.prefs.highlightFit && line) {
      const f = fitHighlight(page, points, style.width);
      points = f.points;
      style = { ...style, width: f.width };
    }
    return { points, style };
  }

  end(host: ToolHost) {
    host.clearTimer();
    host.renderer.clearLive();
    if (!this.points.length) return;
    const page = host.doc.pages[this.page];
    if (this.which === "highlighter" && this.fillTap(host, page)) return;
    if (this.which === "highlighter" && this.snapToPrint(host, page)) return;
    const shaped = this.shaped(host, page);
    const clamped = shaped.points.map((q) => ({
      ...q,
      x: Math.max(0, Math.min(page.width, q.x)),
      y: Math.max(0, Math.min(page.height, q.y)),
    }));
    const stroke = makeStroke(shaped.style, clamped, this.t0);
    if (this.which === "pen" && host.prefs.autoShape && this.mergeArrow(host, page, stroke)) return;
    host.updatePage(this.page, addStroke(page, stroke), { append: stroke });
    this.points = [];
  }

  /**
   * Arrows are usually drawn in two strokes: a shaft, then a V for the head.
   * With Auto-fix shapes on, a V at the end of the stroke just drawn joins it
   * into one clean arrow, as Samsung Notes does. The head may come first too.
   */
  private mergeArrow(host: ToolHost, page: Page, stroke: Stroke): boolean {
    const prev = page.strokes[page.strokes.length - 1];
    if (!prev || isMark(prev.style.pen) || stroke.t0 - prev.t0 > ARROW_PAIR_MS) return false;
    const merged = mergeArrowHead(prev.points as Sample[], stroke.points as Sample[]) ?? mergeArrowHead(stroke.points as Sample[], prev.points as Sample[]);
    if (!merged) return false;
    const shaftFirst = !!mergeArrowHead(prev.points as Sample[], stroke.points as Sample[]);
    const shaft = shaftFirst ? prev : stroke;
    const mean = shaft.points.reduce((n, q) => n + q.p, 0) / shaft.points.length;
    const arrow = makeStroke(shaft.style, densify(merged, mean, stroke.points[stroke.points.length - 1].t), prev.t0);
    host.updatePage(this.page, addStroke(removeStrokes(page, [prev.id]), arrow), "full");
    this.points = [];
    return true;
  }

  /**
   * A highlighter tap (the pen barely moves) inside a closed shape shades
   * the whole region the ink encloses: a circle, half a split circle, a box
   * cell. A tap in open space still leaves a dot.
   */
  private fillTap(host: ToolHost, page: Page): boolean {
    const pts = this.points;
    const a = pts[0];
    if (pts.some((q) => Math.hypot(q.x - a.x, q.y - a.y) > TAP_SLOP)) return false;
    const region = fillRegion(page, a);
    if (!region) return false;
    const style: Style = { pen: "fill", color: this.style.color, width: 1, ...(this.style.opacity !== undefined ? { opacity: this.style.opacity } : {}) };
    const stroke = makeStroke(style, region.map((q, i) => ({ ...q, t: i })), this.t0);
    host.updatePage(this.page, addStroke(page, stroke), { append: stroke });
    this.points = [];
    return true;
  }

  /**
   * On a PDF page, a highlighter swipe over printed text becomes one straight
   * band per line, sized to the type, like selecting text. A loop or a
   * scribble is left alone, so circling a figure still works.
   */
  private snapToPrint(host: ToolHost, page: Page): boolean {
    const text = host.textOn?.(this.page);
    const pts = this.points;
    if (!text || pts.length < 2) return false;
    let travel = 0;
    for (let i = 1; i < pts.length; i++) travel += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const reach = Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y);
    if (travel > reach * 1.6 + 12) return false;
    const hit = snapToText(text.layer.runs, pts);
    if (!hit) return false;
    const mean = pts.reduce((n, q) => n + q.p, 0) / pts.length;
    const t = pts[pts.length - 1].t;
    let next = page;
    for (const l of hit.lines) {
      // The nib paints past each end point (half the width for a round tip): inset them
      // so the painted band starts and stops at the words' edges.
      const width = Math.round(l.h * 10) / 10;
      const inset = Math.min(capReach({ pen: this.style.pen, width }), (l.x1 - l.x0) / 2);
      const band = densify([{ x: l.x0 + inset, y: l.y, p: mean }, { x: l.x1 - inset, y: l.y, p: mean }], mean, t);
      const stroke = makeStroke({ ...this.style, width }, band, this.t0);
      next = addStroke(next, stroke);
      host.updatePage(this.page, next, { append: stroke });
    }
    this.points = [];
    host.highlighted?.(this.page, hit.text, text.src);
    return true;
  }

  cancel(host: ToolHost) {
    host.clearTimer();
    host.renderer.clearLive();
    this.points = [];
  }
}

// --- eraser --------------------------------------------------------------------

export class EraserTool implements Tool {
  private page = 0;
  private last?: Sample;
  private origins = new Map<string, string>();

  begin(host: ToolHost, page: number, s: Sample) {
    this.page = page;
    this.origins = new Map();
    this.last = s;
    this.apply(host, [s]);
  }

  move(host: ToolHost, samples: Sample[]) {
    for (const s of samples) {
      if (this.last) this.apply(host, [this.last, s]);
      this.last = s;
    }
  }

  private apply(host: ToolHost, path: Sample[]) {
    const page = host.doc.pages[this.page];
    const radius = host.prefs.eraser.size / host.renderer.view.scale;
    const next = eraseOn(page, path, radius, host.prefs.eraser, this.origins);
    if (next === page) return;
    const kept = new Set(next.strokes);
    let box: Box | undefined;
    for (const s of page.strokes) {
      if (kept.has(s)) continue;
      const b = strokeOutlineBox(s);
      box = box ? union(box, b) : b;
    }
    host.updatePage(this.page, next, box ?? "full");
  }

  end() {
    this.last = undefined;
  }
  cancel() {
    this.last = undefined;
  }
}

// --- change style ----------------------------------------------------------------

/** Swipe over strokes to give them the chosen look (Samsung's "Change style"). */
export class RestyleTool implements Tool {
  private page = 0;
  private last?: Sample;

  begin(host: ToolHost, page: number, s: Sample) {
    this.page = page;
    this.last = s;
    this.apply(host, [s]);
  }

  move(host: ToolHost, samples: Sample[]) {
    for (const s of samples) {
      if (this.last) this.apply(host, [this.last, s]);
      this.last = s;
    }
  }

  private apply(host: ToolHost, path: Sample[]) {
    const page = host.doc.pages[this.page];
    // The same reach as a small eraser: about a fingertip's width on screen.
    const radius = 10 / host.renderer.view.scale;
    const next = restyleOn(page, path, radius, host.prefs.restyle);
    if (next === page) return;
    const before = new Set(page.strokes);
    let box: Box | undefined;
    for (const [i, s] of next.strokes.entries()) {
      if (before.has(s)) continue;
      // Old and new outlines both: a thinner style must clear the wider ink.
      for (const b of [strokeOutlineBox(page.strokes[i]), strokeOutlineBox(s)]) box = box ? union(box, b) : b;
    }
    host.updatePage(this.page, next, box ?? "full");
  }

  end() {
    this.last = undefined;
  }
  cancel() {
    this.last = undefined;
  }
}

// --- laser pointer -------------------------------------------------------------

/** Points at the page for an audience; draws on the overlay only, never saved. */
export class LaserTool implements Tool {
  private page = 0;
  private points: LaserPoint[] = [];

  begin(host: ToolHost, page: number, s: Sample) {
    this.page = page;
    this.points = [{ x: s.x, y: s.y, t: performance.now() }];
    this.show(host);
  }

  move(host: ToolHost, samples: Sample[]) {
    const now = performance.now();
    for (const s of samples) this.points.push({ x: s.x, y: s.y, t: now });
    // Faded points are gone for good: keep the list short on long talks.
    if (this.points.length > 600) this.points = this.points.slice(-400);
    this.show(host);
  }

  private show(host: ToolHost) {
    const l = host.prefs.laser;
    host.renderer.setOverlay({
      ...host.renderer.overlay,
      laser: { page: this.page, points: this.points, color: l.color === "auto" ? "#e5484d" : l.color, rainbow: l.rainbow, trail: l.trail },
    });
    host.animateLaser();
  }

  end() {}
  cancel(host: ToolHost) {
    host.renderer.setOverlay({ ...host.renderer.overlay, laser: undefined });
  }
}

// --- lasso ---------------------------------------------------------------------

type LassoMode =
  | { kind: "draw"; path: Point[] }
  | { kind: "move" | "resize" | "rotate"; start: Sample; origin: Page; box: { x: number; y: number; w: number; h: number }; prev: Box };

/** Snap a rotation to the nearest 15 degrees when within 4 degrees of it. */
function snapAngle(a: number) {
  const step = Math.PI / 12,
    near = Math.round(a / step) * step;
  return Math.abs(a - near) < (4 * Math.PI) / 180 ? near : a;
}

export class LassoTool implements Tool {
  private page = 0;
  private mode?: LassoMode;

  begin(host: ToolHost, page: number, s: Sample) {
    this.page = page;
    const sel = host.selection;
    const p = host.doc.pages[page];
    if (sel && sel.page === page) {
      const box = selectionBox(p, sel.ids);
      if (box) {
        const scale = host.renderer.view.scale;
        const m = 8 / scale,
          hr = (HANDLE_RADIUS * 1.8) / scale;
        const hx = box.x + box.w + m,
          hy = box.y + box.h + m;
        const chosen = new Set(sel.ids);
        const widest = Math.max(1, ...p.strokes.filter((x) => chosen.has(x.id)).map((x) => x.style.width));
        const prev = padBox(box, Math.max(m, widest * 1.5 + 2));
        const rx = box.x + box.w / 2,
          ry = box.y - m - ROTATE_OFFSET / scale;
        if (!hasPictures(p, sel.ids) && Math.hypot(s.x - rx, s.y - ry) <= hr) {
          // A rotated box can reach further than the original: repaint its circle.
          const r = Math.hypot(box.w, box.h) / 2 + widest * 1.5 + 2;
          const c = { x: rx, y: box.y + box.h / 2 };
          this.mode = { kind: "rotate", start: s, origin: p, box, prev: { left: c.x - r, top: c.y - r, right: c.x + r, bottom: c.y + r } };
          return;
        }
        if (Math.hypot(s.x - hx, s.y - hy) <= hr) {
          this.mode = { kind: "resize", start: s, origin: p, box, prev };
          return;
        }
        if (s.x >= box.x - m && s.x <= box.x + box.w + m && s.y >= box.y - m && s.y <= box.y + box.h + m) {
          this.mode = { kind: "move", start: s, origin: p, box, prev };
          return;
        }
      }
    }
    host.setSelection(undefined);
    this.mode = { kind: "draw", path: [s] };
    this.drawPath(host);
  }

  move(host: ToolHost, samples: Sample[]) {
    const m = this.mode;
    if (!m || !samples.length) return;
    const s = samples[samples.length - 1];
    if (m.kind === "draw") {
      m.path.push(...samples);
      this.drawPath(host);
      return;
    }
    const ids = host.selection?.ids ?? [];
    let next: Page;
    if (m.kind === "move") {
      next = transformStrokes(m.origin, ids, { scale: 1, ox: 0, oy: 0, dx: s.x - m.start.x, dy: s.y - m.start.y });
    } else if (m.kind === "rotate") {
      const cx = m.box.x + m.box.w / 2,
        cy = m.box.y + m.box.h / 2;
      const angle = snapAngle(Math.atan2(s.y - cy, s.x - cx) - Math.atan2(m.start.y - cy, m.start.x - cx));
      next = rotateStrokes(m.origin, ids, angle);
    } else {
      const ox = m.box.x,
        oy = m.box.y;
      const d0 = Math.hypot(m.start.x - ox, m.start.y - oy) || 1;
      const scale = Math.hypot(s.x - ox, s.y - oy) / d0;
      const t = clampTransform(m.origin, m.box, { scale, ox, oy, dx: 0, dy: 0 });
      next = transformStrokes(m.origin, ids, t);
    }
    const box = selectionBox(next, ids);
    if (!box) return;
    const widest = Math.max(1, ...next.strokes.filter((x) => ids.includes(x.id)).map((x) => x.style.width));
    const nb = padBox(box, widest * 1.5 + 2);
    host.updatePage(this.page, next, union(m.prev, nb));
    m.prev = nb;
    host.setSelection({ page: this.page, ids });
  }

  end(host: ToolHost) {
    const m = this.mode;
    this.mode = undefined;
    if (!m || m.kind !== "draw") return;
    host.renderer.setOverlay({ ...host.renderer.overlay, lasso: undefined });
    const page = host.doc.pages[this.page];
    const path = host.prefs.lassoRect && m.path.length > 1 ? rectPath(m.path) : m.path;
    const ids = selectIn(page, path, { rectangle: host.prefs.lassoRect, partial: host.prefs.lassoPartial });
    const first = m.path[0];
    const tap = m.path.every((q) => Math.hypot(q.x - first.x, q.y - first.y) <= 6 / host.renderer.view.scale);
    if (!ids.length && tap && host.tapLink?.(this.page, first)) return host.setSelection(undefined);
    host.setSelection(ids.length ? { page: this.page, ids } : undefined);
  }

  cancel(host: ToolHost) {
    this.mode = undefined;
    host.renderer.setOverlay({ ...host.renderer.overlay, lasso: undefined });
  }

  private drawPath(host: ToolHost) {
    if (this.mode?.kind !== "draw") return;
    host.renderer.setOverlay({
      ...host.renderer.overlay,
      lasso: { page: this.page, path: this.mode.path, rectangle: host.prefs.lassoRect },
    });
  }
}

function rectPath(path: Point[]): Point[] {
  const a = path[0],
    b = path[path.length - 1];
  return [a, { ...a, x: b.x }, b, { ...b, x: a.x }];
}

export function union(a: Box, b: Box): Box {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

function padBox(b: { x: number; y: number; w: number; h: number }, m: number): Box {
  return { left: b.x - m, top: b.y - m, right: b.x + b.w + m, bottom: b.y + b.h + m };
}
