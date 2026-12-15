// What each MCP tool does, as plain async functions over a Vault. No MCP
// types here: server.ts maps these onto the protocol, and the tests call
// them directly too. Pages are numbered from 1 for agents.
import { typesetMath } from "../core/edit";
import { appendToHead, headBody } from "../core/format";
import { composer, seedOf, writeBox, type Box, type HersheyFonts, type Pt } from "../core/compose";
import { bounds } from "../core/geometry";
import { layoutLatex } from "../core/latex";
import { addStroke, replacePage } from "../core/notebook";
import { shapePoints } from "../core/shapes";
import { PAPERS, isMath, mathTex, type Page, type Paper, type Style } from "../core/types";
import { box, checkFits, contentBottom, inkAlong, pageAt, round, styleOf, type InkOptions } from "./common";
import { bookmarks } from "./pages";
import { encodePng } from "./png";
import { rasterize, type Area } from "./raster";
import { VaultError, type Vault } from "./vault";

// The four Hershey fonts the composer uses. Bundled by esbuild; resolved
// from node_modules under tsx.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const allFonts = require("hersheytext/hersheytext.min.json") as HersheyFonts;
const hand = composer({ scripts: allFonts.scripts, futural: allFonts.futural, mathlow: allFonts.mathlow, greek: allFonts.greek });

const MARGIN = 40;

/** Add strokes for a composed box to a page, after checking it fits. */
async function writeInk(
  vault: Vault,
  path: string,
  page: number,
  make: (p: Page) => { box: Box; x: number; y: number; style: Style; slant: number; seed: number; notes: string[] },
) {
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const m = make(p);
    const { strokes, bounds: b } = writeBox(m.box, { x: m.x, y: m.y, style: m.style, slant: m.slant, seed: m.seed });
    if (!strokes.length) throw new VaultError("Nothing to write.");
    checkFits(p, b);
    const next = strokes.reduce(addStroke, p);
    return {
      head,
      doc: replacePage(doc, page - 1, next),
      result: { page, strokes: strokes.length, bounds: box(b), next: { x: round(m.x), y: round(b.y + b.h + m.box.h * 0.9) }, notes: m.notes },
    };
  });
}

// --- reading ------------------------------------------------------------------

export async function listNotebooks(vault: Vault) {
  return { notebooks: await vault.list() };
}

export async function readNotebook(vault: Vault, path: string) {
  const { head, doc, warnings } = await vault.read(path);
  const contents = bookmarks(doc);
  return {
    path,
    markdown: headBody(head),
    ...(contents.length ? { contents } : {}),
    pages: doc.pages.map((p, i) => {
      const ink = bounds(p.strokes, p.strokes.map((s) => s.id));
      return {
        page: i + 1,
        id: p.id,
        paper: p.paper,
        ...(p.tint ? { tint: p.tint } : {}),
        size: { width: p.width, height: p.height },
        strokes: p.strokes.length,
        inkBounds: ink ? box(ink) : null,
        pictures: (p.items ?? []).filter((it) => !isMath(it)).map((it) => ({ id: it.id, src: it.src, ...box(it), ...(it.locked ? { locked: true } : {}) })),
        maths: (p.items ?? []).filter(isMath).map((it) => ({ id: it.id, latex: mathTex(it), ...box(it) })),
        links: p.regions.map((r) => {
          const b = bounds(p.strokes, r.ids);
          return { id: r.id, target: r.target ?? null, strokes: r.ids.length, bounds: b ? box(b) : null };
        }),
      };
    }),
    ...(warnings.length ? { warnings } : {}),
  };
}

export async function renderPage(vault: Vault, path: string, page: number, opts: { scale?: number; area?: Area } = {}) {
  const { doc } = await vault.read(path);
  const p = pageAt(doc, page);
  const area = opts.area ?? { x: 0, y: 0, w: p.width, h: p.height };
  if (!(area.w > 0 && area.h > 0)) throw new VaultError("The area needs a positive width and height.");
  const scale = opts.scale ?? (opts.area ? Math.min(3, 1200 / Math.max(area.w, area.h)) : 1);
  if (!(scale > 0) || area.w * scale * area.h * scale > 16e6) throw new VaultError("That image would be too large: lower the scale.");
  const img = rasterize(p, scale, area);
  // Pictures and maths are drawn as grey boxes: say what each one in view is.
  const boxes = (p.items ?? [])
    .filter((it) => it.x < area.x + area.w && it.x + it.w > area.x && it.y < area.y + area.h && it.y + it.h > area.y)
    .map((it) => `${isMath(it) ? `maths $${mathTex(it)}$` : `picture ${it.src}`} at x ${round(it.x)}, y ${round(it.y)}, ${round(it.w)} × ${round(it.h)}`);
  return { png: encodePng(img), width: img.width, height: img.height, scale: round(scale * 1000) / 1000, boxes };
}

// --- writing ------------------------------------------------------------------

export type Placement = { x?: number; y?: number; size?: number } & InkOptions;

/** Default position: the left margin, under whatever is already on the page. */
function placeOf(p: Page, o: Placement, size: number) {
  const x = o.x ?? 2 * MARGIN;
  const bottom = contentBottom(p);
  const y = o.y ?? (bottom ? bottom + size * 1.2 : 2 * MARGIN);
  return { x, y };
}

export async function writeHandwriting(vault: Vault, path: string, page: number, text: string, o: Placement = {}) {
  if (!text.trim()) throw new VaultError("Nothing to write.");
  const size = o.size ?? 22;
  return writeInk(vault, path, page, (p) => {
    const { x, y } = placeOf(p, o, size);
    const missing = hand.missing(text);
    return {
      box: hand.paragraph(text, size, p.width - MARGIN - x),
      x,
      y,
      style: styleOf(o, size),
      slant: 0.08,
      seed: seedOf(text),
      notes: missing.length ? [`No handwriting glyph for ${missing.join(" ")}: written as "?".`] : [],
    };
  });
}

export async function writeMath(vault: Vault, path: string, page: number, latex: string, o: Placement = {}) {
  if (!latex.trim()) throw new VaultError("Nothing to write.");
  const size = o.size ?? 24;
  return writeInk(vault, path, page, (p) => {
    const { x, y } = placeOf(p, o, size);
    const { box: b, unknown } = layoutLatex(hand, latex, size);
    return {
      box: b,
      x,
      y,
      style: styleOf(o, size),
      slant: 0,
      seed: seedOf(latex),
      notes: unknown.length ? [`Unknown LaTeX commands written as their names: ${unknown.map((u) => `\\${u}`).join(" ")}`] : [],
    };
  });
}

/**
 * Place typeset maths on a page: stored as LaTeX, shown the way the note's own
 * $$…$$ is. The box is sized from the handwritten layout of the same LaTeX,
 * so it matches what write_math would take.
 */
export async function placeMath(vault: Vault, path: string, page: number, latex: string, o: { x?: number; y?: number; size?: number } = {}) {
  if (!latex.trim()) throw new VaultError("Nothing to place.");
  const size = o.size ?? 24;
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const { x, y } = placeOf(p, o, size);
    const laid = layoutLatex(hand, latex, size).box;
    const b = { x, y, w: Math.max(size, laid.w + size * 0.6), h: Math.max(size * 1.6, laid.h + laid.d + size * 0.6) };
    checkFits(p, b);
    const r = typesetMath(p, [], latex, b);
    if (!r.id) throw new VaultError("That LaTeX can't be stored on a page: it must not contain $ and must not be blank.");
    return {
      head,
      doc: replacePage(doc, page - 1, r.page),
      result: { page, id: r.id, bounds: box(b), next: { x: round(x), y: round(b.y + b.h + size * 0.6) } },
    };
  });
}

export const SHAPES = [
  "line", "arrow", "double_arrow", "rectangle", "square", "circle", "ellipse",
  "triangle", "right_triangle", "diamond", "pentagon", "hexagon", "star",
] as const;
export type ShapeKind = (typeof SHAPES)[number];

/** Corner points of a shape in its box. Lines and arrows run from (x, y) to (x + w, y + h). */
export function shapeOutline(kind: ShapeKind, x: number, y: number, w: number, h: number): Pt[] {
  const a = { x, y, p: 0.5 },
    b = { x: x + w, y: y + h, p: 0.5 };
  const left = Math.min(x, x + w),
    top = Math.min(y, y + h),
    W = Math.abs(w),
    H = Math.abs(h);
  const cx = left + W / 2,
    cy = top + H / 2;
  const polygon = (n: number, rot: number, step = 1) =>
    Array.from({ length: n + 1 }, (_, i) => ({ x: cx + (Math.cos(rot + (i * step * 2 * Math.PI) / n) * W) / 2, y: cy + (Math.sin(rot + (i * step * 2 * Math.PI) / n) * H) / 2 }));
  switch (kind) {
    case "line":
      return shapePoints("line", [a, b]);
    case "arrow":
      return shapePoints("arrow", [a, b]);
    case "double_arrow": {
      const back = shapePoints("arrow", [b, a]); // [b, a, wing, a, wing]
      const fwd = shapePoints("arrow", [a, b]);
      return [back[2], back[1], back[4], back[1], ...fwd.slice(1)];
    }
    case "rectangle":
    case "square": {
      const s = Math.min(W, H);
      const [l, t, ww, hh] = kind === "square" ? [cx - s / 2, cy - s / 2, s, s] : [left, top, W, H];
      return shapePoints("rectangle", [{ x: l, y: t, p: 0.5 }, { x: l + ww, y: t + hh, p: 0.5 }]);
    }
    case "circle": {
      const s = Math.min(W, H);
      return shapePoints("ellipse", [{ x: cx - s / 2, y: cy - s / 2, p: 0.5 }, { x: cx + s / 2, y: cy + s / 2, p: 0.5 }]);
    }
    case "ellipse":
      return shapePoints("ellipse", [{ x: left, y: top, p: 0.5 }, { x: left + W, y: top + H, p: 0.5 }]);
    case "triangle":
      return shapePoints("triangle", [{ x: left, y: top, p: 0.5 }, { x: left + W, y: top + H, p: 0.5 }]);
    case "right_triangle":
      return [{ x: left, y: top }, { x: left, y: top + H }, { x: left + W, y: top + H }, { x: left, y: top }];
    case "diamond":
      return polygon(4, -Math.PI / 2);
    case "pentagon":
      return polygon(5, -Math.PI / 2);
    case "hexagon":
      return polygon(6, 0);
    case "star":
      return polygon(5, -Math.PI / 2, 2);
  }
}

export async function drawShape(vault: Vault, path: string, page: number, kind: ShapeKind, x: number, y: number, w: number, h: number, o: InkOptions = {}) {
  if (!SHAPES.includes(kind)) throw new VaultError(`Unknown shape ${kind}. Shapes: ${SHAPES.join(", ")}.`);
  return vault.update(path, ({ head, doc }) => {
    const p = pageAt(doc, page);
    const corners = shapeOutline(kind, x, y, w, h);
    if (corners.length < 2) throw new VaultError("The shape needs a non-zero size.");
    const xs = corners.map((q) => q.x),
      ys = corners.map((q) => q.y);
    const b = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    checkFits(p, b);
    const stroke = inkAlong(styleOf({ ...o, width: o.width ?? 2.6 }, 22), corners);
    return { head, doc: replacePage(doc, page - 1, addStroke(p, stroke)), result: { page, kind, strokes: 1, bounds: box(b) } };
  });
}

// --- pages and text -----------------------------------------------------------

export async function createNotebook(vault: Vault, path: string, paper: Paper = "dots") {
  if (!PAPERS.includes(paper)) throw new VaultError(`Paper must be one of ${PAPERS.join(", ")}.`);
  return { path: await vault.create(path, paper), pages: 1 };
}

export async function appendMarkdown(vault: Vault, path: string, markdown: string) {
  if (!markdown.trim()) throw new VaultError("Nothing to append.");
  if (/^%% Inkweave: .*%%[ \t]*$/m.test(markdown)) throw new VaultError("Refused: the Markdown contains Inkweave's data marker line.");
  return vault.update(path, ({ head, doc }) => ({ head: appendToHead(head, markdown), doc, result: { appended: markdown.trim().length } }));
}
