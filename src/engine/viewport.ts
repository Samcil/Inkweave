// Pure view maths: where pages sit in the scrolling document, and the
// transform from document units to screen pixels. screen = doc * scale + (x, y).
import { PAGE_WIDTH, type Doc } from "../core/types";

export const PAGE_GAP = 40;
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 6;

export type View = { scale: number; x: number; y: number };
export type Direction = "vertical" | "horizontal";
export type Layout = {
  /** Top-left of each page in document units. */
  origins: { x: number; y: number }[];
  width: number;
  height: number;
  /** Widest page, which "fit width" fits whichever way pages flow. */
  pageWidth: number;
  direction: Direction;
};

export function layout(doc: Doc, direction: Direction = "vertical"): Layout {
  // An empty document (before a file loads) still needs a sane layout.
  const pageWidth = doc.pages.length ? Math.max(...doc.pages.map((p) => p.width)) : PAGE_WIDTH;
  const origins: { x: number; y: number }[] = [];
  if (direction === "horizontal") {
    const tallest = doc.pages.length ? Math.max(...doc.pages.map((p) => p.height)) : 0;
    let x = 0;
    for (const p of doc.pages) {
      origins.push({ x, y: (tallest - p.height) / 2 });
      x += p.width + PAGE_GAP;
    }
    return { origins, width: Math.max(pageWidth, x - PAGE_GAP), height: tallest, pageWidth, direction };
  }
  let y = 0;
  for (const p of doc.pages) {
    origins.push({ x: (pageWidth - p.width) / 2, y });
    y += p.height + PAGE_GAP;
  }
  return { origins, width: pageWidth, height: Math.max(0, y - PAGE_GAP), pageWidth, direction };
}

/** Scale that fits the widest page in the viewport with a small margin. */
export function fitWidth(l: Layout, viewportWidth: number): number {
  const margin = viewportWidth < 600 ? 8 : 32;
  return clampScale((viewportWidth - 2 * margin) / l.pageWidth);
}

export function clampScale(s: number) {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
}

/** Keep the document reachable: centre it when narrower than the viewport. */
export function clampView(v: View, l: Layout, vw: number, vh: number): View {
  const scale = clampScale(v.scale);
  const w = l.width * scale,
    h = l.height * scale;
  const margin = 48;
  const x = w <= vw ? (vw - w) / 2 : Math.min(margin, Math.max(vw - w - margin, v.x));
  const y = h <= vh - 2 * margin ? margin : Math.min(margin, Math.max(vh - h - margin, v.y));
  return { scale, x, y };
}

/**
 * The view after the area changes width (a sidebar opens or closes, the
 * window or tablet turns): the zoom stays the same multiple of "fit width",
 * and the document point at the top centre stays at the top centre. Without
 * this the page overflows under a sidebar, or leaves a gap when it closes.
 */
export function refit(v: View, l: Layout, oldWidth: number, newWidth: number, newHeight: number): View {
  if (oldWidth < 2 || newWidth < 2 || oldWidth === newWidth) return clampView(v, l, newWidth, newHeight);
  const ratio = v.scale / fitWidth(l, oldWidth);
  const scale = clampScale(ratio * fitWidth(l, newWidth));
  const anchor = toDoc(v, oldWidth / 2, 0);
  return clampView({ scale, x: newWidth / 2 - anchor.x * scale, y: -anchor.y * scale }, l, newWidth, newHeight);
}

/** Zoom by `factor` keeping the screen point (sx, sy) fixed. */
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const scale = clampScale(v.scale * factor);
  const k = scale / v.scale;
  return { scale, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k };
}

export function toDoc(v: View, sx: number, sy: number) {
  return { x: (sx - v.x) / v.scale, y: (sy - v.y) / v.scale };
}

export function toScreen(v: View, dx: number, dy: number) {
  return { x: dx * v.scale + v.x, y: dy * v.scale + v.y };
}

/** Which page a document point falls on (the nearest page if in a gap). */
export function pageAt(doc: Doc, l: Layout, x: number, y: number) {
  let best = 0,
    dist = Infinity;
  for (let i = 0; i < doc.pages.length; i++) {
    const o = l.origins[i],
      p = doc.pages[i];
    const dy = y < o.y ? o.y - y : y > o.y + p.height ? y - o.y - p.height : 0;
    const dx = x < o.x ? o.x - x : x > o.x + p.width ? x - o.x - p.width : 0;
    // Pages flow one way: distance across the flow only breaks ties.
    const d = l.direction === "horizontal" ? dx + dy * 1e-3 : dy + dx * 1e-3;
    if (d < dist) {
      dist = d;
      best = i;
    }
  }
  const o = l.origins[best],
    p = doc.pages[best];
  const inside =
    x >= o.x && x <= o.x + p.width && y >= o.y && y <= o.y + p.height;
  return { index: best, x: x - o.x, y: y - o.y, inside };
}

/** Indices of pages that intersect the viewport. */
export function visiblePages(doc: Doc, l: Layout, v: View, vw: number, vh: number) {
  const a = toDoc(v, 0, 0),
    b = toDoc(v, vw, vh);
  const out: number[] = [];
  for (let i = 0; i < doc.pages.length; i++) {
    const o = l.origins[i],
      p = doc.pages[i];
    if (o.y + p.height >= a.y && o.y <= b.y && o.x + p.width >= a.x && o.x <= b.x) out.push(i);
  }
  return out;
}

/**
 * How far floating panels (Obsidian mobile's unpinned drawers) reach over
 * the view from each side, so the pages can fit in the room beside them.
 * A panel wider than half the view is a full-screen sheet (a phone's
 * drawer), not a sidebar: making room for it would leave no page at all.
 */
export function coveredSides(host: { left: number; right: number }, panels: { left: number; right: number }[]) {
  const width = host.right - host.left;
  const out = { left: 0, right: 0 };
  for (const p of panels) {
    const from = Math.max(p.left, host.left),
      to = Math.min(p.right, host.right);
    if (to - from <= 0) continue;
    const onLeft = (p.left + p.right) / 2 < (host.left + host.right) / 2;
    const reach = onLeft ? to - host.left : host.right - from;
    if (reach > width / 2) continue;
    if (onLeft) out.left = Math.max(out.left, reach);
    else out.right = Math.max(out.right, reach);
  }
  return out;
}
