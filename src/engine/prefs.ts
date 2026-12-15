// Validate editor preferences read from disk. data.json can be edited by
// hand or synced from an older or newer version: keep what is valid, default
// the rest, field by field, so one bad value never resets everything.
import { HAND_PENS, isHighlighter, validColour, validStyle, type Colour, type Style } from "../core/types";
import { BAR_ITEMS, DEFAULT_PREFS, HIGHLIGHT_MODES, TOOL_NAMES, type BarItem, type Dock, type HighlightMode, type EditorPrefs, type ToolName } from "./tools";

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const fraction = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1 ? v : undefined);
const colours = (v: unknown, max: number): Colour[] | undefined =>
  Array.isArray(v) && v.length <= max && v.every(validColour) ? (v as Colour[]) : undefined;

export function validatePrefs(raw: unknown): EditorPrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof EditorPrefs, unknown>>;
  const d = DEFAULT_PREFS;
  const eraser = (p.eraser ?? {}) as Partial<EditorPrefs["eraser"]>;
  const laser = (p.laser ?? {}) as Partial<EditorPrefs["laser"]>;
  const pen = p.pen as Style | undefined;
  const hl = p.highlighter as Style | undefined;
  const look = p.restyle as Style | undefined;
  const palette = colours(p.palette, 12);
  return {
    tool: TOOL_NAMES.includes(p.tool as ToolName) ? (p.tool as ToolName) : d.tool,
    pen: pen && validStyle(pen) && !isHighlighter(pen.pen) && HAND_PENS.includes(pen.pen) ? pen : d.pen,
    highlighter: hl && validStyle(hl) && isHighlighter(hl.pen) ? hl : d.highlighter,
    straighten: bool(p.straighten, d.straighten),
    // 0.10 and earlier stored a "Straighten lines" switch: off meant freehand.
    highlightMode: HIGHLIGHT_MODES.includes(p.highlightMode as HighlightMode)
      ? (p.highlightMode as HighlightMode)
      : (p as { highlightStraight?: unknown }).highlightStraight === false
        ? "free"
        : d.highlightMode,
    highlightFit: bool(p.highlightFit, d.highlightFit),
    eraser: {
      size: typeof eraser.size === "number" && eraser.size >= 4 && eraser.size <= 80 ? eraser.size : d.eraser.size,
      whole: bool(eraser.whole, d.eraser.whole),
      highlightsOnly: bool(eraser.highlightsOnly, d.eraser.highlightsOnly),
    },
    lassoRect: bool(p.lassoRect, d.lassoRect),
    lassoPartial: bool(p.lassoPartial, d.lassoPartial),
    holdToShape: bool(p.holdToShape, d.holdToShape),
    autoShape: bool(p.autoShape, d.autoShape),
    lockCanvas: bool(p.lockCanvas, d.lockCanvas),
    palette: palette && palette.length ? palette : d.palette,
    recent: colours(p.recent, 8) ?? d.recent,
    favourites: Array.isArray(p.favourites) && p.favourites.length <= 8 && p.favourites.every((s) => validStyle(s as Style) && (s as Style).pen !== "fill") ? (p.favourites as Style[]) : d.favourites,
    laser: {
      color: validColour(laser.color) ? laser.color : d.laser.color,
      rainbow: bool(laser.rainbow, d.laser.rainbow),
      trail: bool(laser.trail, d.laser.trail),
    },
    restyle: look && validStyle(look) && look.pen !== "fill" ? look : d.restyle,
    dock: (["top", "bottom", "left", "right", "float"] as Dock[]).includes(p.dock as Dock) ? (p.dock as Dock) : d.dock,
    floatAt: fraction((p.floatAt as { x?: unknown } | undefined)?.x) !== undefined && fraction((p.floatAt as { y?: unknown } | undefined)?.y) !== undefined ? (p.floatAt as { x: number; y: number }) : d.floatAt,
    pageBar: p.pageBar === "bottom" ? "bottom" : "top",
    // The pen must stay reachable: it can never be hidden.
    hiddenTools: Array.isArray(p.hiddenTools) ? (p.hiddenTools as BarItem[]).filter((t, i, all) => BAR_ITEMS.includes(t) && t !== "pen" && all.indexOf(t) === i) : d.hiddenTools,
    toolOrder: toolOrder(p.toolOrder),
    direction: p.direction === "horizontal" ? "horizontal" : "vertical",
  };
}

/** A stored toolbar order: known items once each, any missing ones after in their usual place. */
export function toolOrder(raw: unknown): BarItem[] {
  const known = Array.isArray(raw) ? (raw as BarItem[]).filter((t, i, all) => BAR_ITEMS.includes(t) && all.indexOf(t) === i) : [];
  return [...known, ...BAR_ITEMS.filter((t) => !known.includes(t))];
}

/**
 * Edit toolbar: put `item` at `index` among the toolbar's shown items, or
 * among "More tools". Returns the new order and hidden list. The pen stays on
 * the toolbar so writing is always one tap away.
 */
export function arrangeTool(
  order: readonly BarItem[],
  hidden: readonly BarItem[],
  item: BarItem,
  zone: "bar" | "more",
  index: number,
): { toolOrder: BarItem[]; hiddenTools: BarItem[] } {
  if (item === "pen" && zone === "more") return { toolOrder: [...order], hiddenTools: [...hidden] };
  const nextHidden = zone === "more" ? [...hidden.filter((t) => t !== item), item] : hidden.filter((t) => t !== item);
  const inZone = (t: BarItem) => (zone === "more" ? nextHidden.includes(t) : !nextHidden.includes(t));
  const rest = order.filter((t) => t !== item);
  // Index counts only the zone's items; find where that lands in the full order.
  const peers = rest.filter(inZone);
  const at = Math.max(0, Math.min(index, peers.length));
  const before = peers[at];
  const pos = before === undefined ? (peers.length ? rest.indexOf(peers[peers.length - 1]) + 1 : rest.length) : rest.indexOf(before);
  return { toolOrder: [...rest.slice(0, pos), item, ...rest.slice(pos)], hiddenTools: zone === "more" ? [...peersOrdered(rest, item, pos, nextHidden)] : nextHidden };
}

/** Hidden items keep the toolbar order too, so "More tools" reads in the same sequence. */
function peersOrdered(rest: readonly BarItem[], item: BarItem, pos: number, hidden: readonly BarItem[]): BarItem[] {
  const full = [...rest.slice(0, pos), item, ...rest.slice(pos)];
  return full.filter((t) => hidden.includes(t));
}

/** Put a colour at the front of the recent list (no duplicates, at most 8). */
export function remember(recent: readonly Colour[], c: Colour): Colour[] {
  return [c, ...recent.filter((x) => x !== c)].slice(0, 8);
}
