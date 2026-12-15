// The document model. Pure data: no DOM, no Obsidian. Every object here is
// treated as immutable once created, so caches can be keyed by identity and
// undo can keep old snapshots by reference.

/** A position in page units with normalised pressure 0..1. */
export type Point = { x: number; y: number; p: number };
/** A pen sample: a point plus milliseconds since the stroke began. */
export type Sample = Point & { t: number };

/**
 * "highlighter" has a flat felt tip; "chisel" is the slanted highlighter nib.
 * "fill" is not a pen you hold: its points are a closed region (from a
 * highlighter tap inside a shape), painted as one translucent area.
 */
export type Pen = "fountain" | "ballpoint" | "pencil" | "calligraphy" | "marker" | "highlighter" | "chisel" | "fill";
export type Highlighter = Extract<Pen, "highlighter" | "chisel">;
/** Highlighters paint translucent and beneath ink; the eraser can target only them. */
export const isHighlighter = (pen: Pen): pen is Highlighter => pen === "highlighter" || pen === "chisel";
/** Translucent marks that sit beneath ink: highlighter strokes and region fills. */
export const isMark = (pen: Pen): boolean => isHighlighter(pen) || pen === "fill";
export type Dash = "solid" | "dashed" | "dotted";
/** "auto" ink follows the theme's text colour, so black ink stays legible in dark mode. */
export type Colour = "auto" | `#${string}`;
/**
 * `dash` and `opacity` are left out at their defaults (solid; opaque, or the
 * highlighter's standard translucency) so older strokes keep their exact text.
 */
export type Style = { pen: Pen; color: Colour; width: number; dash?: Dash; opacity?: number };

export type Stroke = {
  readonly id: string;
  readonly style: Style;
  /** Wall-clock start time in ms. Lets audio or replay line up with ink later. */
  readonly t0: number;
  readonly points: readonly Sample[];
};

/** A set of strokes that a note links to. `target` is the raw wiki-link text. */
export type Region = {
  readonly id: string;
  readonly ids: readonly string[];
  readonly target?: string;
  /** Vault path text of the generated SVG preview embedded beside the link. */
  readonly preview?: string;
};

/**
 * A picture on a page, painted beneath the ink: an image file, or one page of
 * a PDF. `src` is the link text Obsidian resolves (`Files/cat.png`,
 * `Papers/a.pdf#page=3`). A locked picture is a page background the lasso
 * never picks up.
 */
export type Item = {
  readonly id: string;
  readonly src: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly locked?: boolean;
};

/**
 * Typeset maths placed on a page is an item too, so the lasso moves, sizes,
 * copies and deletes it like a picture. Its src is the LaTeX after a "$"
 * (a file link never starts with one), and it is drawn as typeset maths,
 * not loaded as a file.
 */
export const MATH_PREFIX = "$";
export function isMath(i: Pick<Item, "src">): boolean {
  return i.src.startsWith(MATH_PREFIX);
}
/** The LaTeX of a maths item. */
export function mathTex(i: Pick<Item, "src">): string {
  return i.src.slice(MATH_PREFIX.length);
}
/** LaTeX a maths line can hold: one line, no "$" (it would end the maths). */
export function validTex(tex: string): boolean {
  return !/[$\n\r]/.test(tex) && tex.length > 0 && tex.trim() === tex;
}

/** Picture sides and positions stay within what a placement line can hold. */
export const PICTURE_MIN = 1;
export const PICTURE_MAX = 99999;
/** Keep a picture's numbers inside the range the file format reads back. */
export function fitItem<T extends Omit<Item, "id" | "src">>(i: T): T {
  const side = (v: number) => (Number.isFinite(v) ? Math.min(PICTURE_MAX, Math.max(PICTURE_MIN, v)) : PICTURE_MIN);
  const at = (v: number) => (Number.isFinite(v) ? Math.min(PICTURE_MAX, Math.max(-PICTURE_MAX, v)) : 0);
  const w = side(i.w),
    h = side(i.h),
    x = at(i.x),
    y = at(i.y);
  return w === i.w && h === i.h && x === i.x && y === i.y ? i : { ...i, w, h, x, y };
}

/** Paper patterns. Their shapes are in paper.ts; names after "grid" arrived in 0.12. */
export type Paper =
  | "plain"
  | "dots"
  | "ruled"
  | "grid"
  | "narrow"
  | "graph"
  | "axes"
  | "cornell"
  | "isometric"
  | "todo"
  | "planner"
  | "storyboard"
  | "music";
/** Named paper colours: the theme maps each to a light and a dark shade. */
export type NamedTint = "cream" | "mint" | "sky" | "rose" | "slate";
/** A named colour, or any colour as lower-case #rrggbb (0.13; older readers refuse it). */
export type Tint = NamedTint | `#${string}`;

export type Page = {
  readonly id: string;
  readonly paper: Paper;
  readonly width: number;
  readonly height: number;
  /** Paper colour; absent means the theme's plain paper. */
  readonly tint?: Tint;
  /** Painting order: later strokes are drawn on top. */
  readonly strokes: readonly Stroke[];
  readonly regions: readonly Region[];
  /** Pictures beneath the ink, in painting order. Absent when there are none. */
  readonly items?: readonly Item[];
};

/** A contents entry the person added, pointing at a page by id (so reordering keeps it). */
export type TocEntry = {
  readonly id: string;
  readonly page: string;
  /** 0 is a chapter, 1 a section, and so on. */
  readonly depth: number;
  readonly title: string;
  readonly pin?: true;
  readonly hide?: true;
};

/** The person's changes to an entry read from a PDF's own outline, which is never rewritten. */
export type TocMark = {
  /** tocKey() of the PDF entry. */
  readonly key: string;
  /** A new name; absent keeps the PDF's. */
  readonly title?: string;
  readonly pin?: true;
  readonly hide?: true;
};

export type Toc = { readonly added: readonly TocEntry[]; readonly marks: readonly TocMark[] };

export type Doc = {
  readonly pages: readonly Page[];
  /** The person's contents entries and changes. Absent when there are none. */
  readonly toc?: Toc;
};

/** A4 portrait in page units. */
export const PAGE_WIDTH = 1000;
export const PAGE_HEIGHT = 1414;
export const PAPERS: readonly Paper[] = ["plain", "dots", "ruled", "grid", "narrow", "graph", "axes", "cornell", "isometric", "todo", "planner", "storyboard", "music"];
export const PENS: readonly Pen[] = ["fountain", "ballpoint", "pencil", "calligraphy", "marker", "highlighter", "chisel", "fill"];
/** The pens a person can pick for the pen or highlighter tool ("fill" is made by tapping). */
export const HAND_PENS: readonly Pen[] = PENS.filter((p) => p !== "fill");
export const TINTS: readonly NamedTint[] = ["cream", "mint", "sky", "rose", "slate"];
/** A paper colour the file format can hold. */
export const isTint = (t: unknown): t is Tint => (TINTS as readonly unknown[]).includes(t) || (typeof t === "string" && /^#[0-9a-f]{6}$/.test(t));
export const DASHES: readonly Dash[] = ["solid", "dashed", "dotted"];

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
/** Short random IDs keep each stroke line compact; 10 base-36 chars ≈ 51 bits. */
export function newId(length = 10): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let id = "";
  for (const b of bytes) id += alphabet[b % 36];
  return id;
}
export const ID_PATTERN = /^[a-z0-9]{4,24}$/;

export function blankPage(paper: Paper = "dots"): Page {
  return {
    id: newId(),
    paper,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    strokes: [],
    regions: [],
  };
}

export function blankDoc(paper: Paper = "dots"): Doc {
  return { pages: [blankPage(paper)] };
}

export function validColour(c: unknown): c is Colour {
  return c === "auto" || (typeof c === "string" && /^#[0-9a-f]{6}$/.test(c));
}

export function validStyle(s: Style): boolean {
  return (
    !!s &&
    PENS.includes(s.pen) &&
    validColour(s.color) &&
    Number.isFinite(s.width) &&
    s.width > 0 &&
    s.width <= 200 &&
    (s.dash === undefined || DASHES.includes(s.dash)) &&
    (s.opacity === undefined || (Number.isFinite(s.opacity) && s.opacity >= 0.05 && s.opacity <= 1))
  );
}

