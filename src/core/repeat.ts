// Repeat duplicate: after Duplicate, a move, turn or resize of the copy is
// remembered as one step, and the next Duplicate applies the same step to the
// copy. Repeating a slide makes a row (then a grid); a slide plus a turn walks
// round a ring; a shrink plus a turn makes a nested spiral.
//
// The step is measured, not recorded: the best similarity transform (move,
// turn, uniform scale) that maps the original's points onto the copy's. So it
// works however the copy was moved (drag, rotate handle, keyboard), and a copy
// edited in other ways (erased, restyled into other points) simply has no step.
import { quantize } from "./codec";
import { withItems, withStrokes } from "./notebook";
import { fitItem, newId, type Item, type Page, type Point, type Stroke } from "./types";

/** x' = a·x − b·y + c, y' = b·x + a·y + d: a turn by atan2(b, a), a scale by hypot(a, b). */
export type Step = { a: number; b: number; c: number; d: number };

const apply = (m: Step, x: number, y: number) => ({ x: m.a * x - m.b * y + m.c, y: m.b * x + m.a * y + m.d });
const scaleOf = (m: Step) => Math.hypot(m.a, m.b);

function chosenIn(page: Page, ids: readonly string[]) {
  const set = new Set(ids);
  return { strokes: page.strokes.filter((s) => set.has(s.id)), items: (page.items ?? []).filter((i) => set.has(i.id)) };
}

/** Points that mark where a picture sits: two opposite corners. */
const itemMarks = (i: Item): Point[] => [
  { x: i.x, y: i.y, p: 0 },
  { x: i.x + i.w, y: i.y + i.h, p: 0 },
];

/**
 * The step that carries `from` onto `to` (same shapes, same order), or
 * undefined when they no longer correspond or the copy was changed in a way
 * a move, turn and resize can't explain.
 */
export function stepBetween(page: Page, from: readonly string[], to: readonly string[]): Step | undefined {
  const a = chosenIn(page, from),
    b = chosenIn(page, to);
  if (!a.strokes.length && !a.items.length) return undefined;
  if (a.strokes.length !== b.strokes.length || a.items.length !== b.items.length) return undefined;
  const src: Point[] = [],
    dst: Point[] = [];
  for (let k = 0; k < a.strokes.length; k++) {
    const p = a.strokes[k].points,
      q = b.strokes[k].points;
    if (p.length !== q.length) return undefined;
    // A few hundred points pin the step down; long strokes are sampled.
    const every = Math.max(1, Math.floor(p.length / 200));
    for (let i = 0; i < p.length; i += every) {
      src.push(p[i]);
      dst.push(q[i]);
    }
  }
  for (let k = 0; k < a.items.length; k++) {
    src.push(...itemMarks(a.items[k]));
    dst.push(...itemMarks(b.items[k]));
  }
  // Closed-form least squares for a 2-D similarity (centre both point sets,
  // then the turn-and-scale is one complex ratio).
  const n = src.length;
  const sx = src.reduce((t, p) => t + p.x, 0) / n,
    sy = src.reduce((t, p) => t + p.y, 0) / n,
    tx = dst.reduce((t, p) => t + p.x, 0) / n,
    ty = dst.reduce((t, p) => t + p.y, 0) / n;
  let dot = 0,
    cross = 0,
    norm = 0;
  for (let i = 0; i < n; i++) {
    const px = src[i].x - sx,
      py = src[i].y - sy,
      qx = dst[i].x - tx,
      qy = dst[i].y - ty;
    dot += px * qx + py * qy;
    cross += px * qy - py * qx;
    norm += px * px + py * py;
  }
  const ra = norm > 1e-9 ? dot / norm : 1,
    rb = norm > 1e-9 ? cross / norm : 0;
  const m: Step = { a: ra, b: rb, c: tx - (ra * sx - rb * sy), d: ty - (rb * sx + ra * sy) };
  // Rounding to 0.1 units (and rotate-then-nudge-inside) leaves small errors;
  // anything bigger means the copy was reshaped, not just moved.
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const r = apply(m, src[i].x, src[i].y);
    worst = Math.max(worst, Math.hypot(r.x - dst[i].x, r.y - dst[i].y));
  }
  const s = scaleOf(m);
  if (worst > 1.5 || s < 0.05 || s > 20) return undefined;
  return m;
}

/**
 * Copy `ids` and apply `step` to the copies. Returns the page unchanged (and
 * no ids) when the next copy would leave the page.
 */
export function repeatStep(page: Page, ids: readonly string[], step: Step): { page: Page; ids: string[] } {
  const { strokes, items } = chosenIn(page, ids);
  if (!strokes.length && !items.length) return { page, ids: [] };
  const s = scaleOf(step);
  const copies: Stroke[] = strokes.map((st) => ({
    ...st,
    id: newId(),
    // Widths follow the size, as they do when a selection is resized; a fill's
    // width is only a placeholder.
    style: st.style.pen === "fill" ? st.style : { ...st.style, width: Math.min(200, Math.max(0.05, Math.round(st.style.width * s * 100) / 100)) },
    points: st.points.map((q) => quantize({ ...q, ...apply(step, q.x, q.y) })),
  }));
  const pics: Item[] = items.map((i) => {
    // Pictures stay upright: their centre follows the step and they resize.
    const c = apply(step, i.x + i.w / 2, i.y + i.h / 2);
    const w = i.w * s,
      h = i.h * s;
    return { ...i, id: newId(), ...fitItem({ x: Math.round((c.x - w / 2) * 100) / 100, y: Math.round((c.y - h / 2) * 100) / 100, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 }) };
  });
  const off = (x: number, y: number) => x < 0 || y < 0 || x > page.width || y > page.height;
  if (copies.some((st) => st.points.some((q) => off(q.x, q.y))) || pics.some((i) => off(i.x, i.y) || off(i.x + i.w, i.y + i.h))) return { page, ids: [] };
  const withInk = copies.length ? withStrokes(page, [...page.strokes, ...copies]) : page;
  const out = pics.length ? withItems(withInk, [...(page.items ?? []), ...pics]) : withInk;
  return { page: out, ids: [...copies, ...pics].map((x) => x.id) };
}
