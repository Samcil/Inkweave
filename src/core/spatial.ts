// A uniform grid over page units. Strokes are small relative to a page, so a
// grid answers "what is near this rectangle" with far less code than an R-tree.
import { extent, type Box } from "./geometry";
import type { Stroke } from "./types";

const CELL = 128;

export class SpatialIndex {
  private cells = new Map<number, Set<Stroke>>();
  private strokes = new Set<Stroke>();

  private key(cx: number, cy: number) {
    return cx * 65536 + cy;
  }
  private inked(s: Stroke): Box {
    const e = extent(s),
      r = s.style.width / 2 + 1;
    return {
      left: e.left - r,
      right: e.right + r,
      top: e.top - r,
      bottom: e.bottom + r,
    };
  }
  private span(b: Box) {
    return {
      x0: Math.floor(b.left / CELL),
      x1: Math.floor(b.right / CELL),
      y0: Math.floor(b.top / CELL),
      y1: Math.floor(b.bottom / CELL),
    };
  }

  /** Bring the index in line with a stroke list, touching only the differences. */
  sync(next: readonly Stroke[]) {
    const keep = new Set(next);
    for (const s of this.strokes) if (!keep.has(s)) this.remove(s);
    for (const s of next) if (!this.strokes.has(s)) this.add(s);
  }

  add(s: Stroke) {
    this.strokes.add(s);
    const { x0, x1, y0, y1 } = this.span(this.inked(s));
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = this.key(x, y);
        let cell = this.cells.get(k);
        if (!cell) this.cells.set(k, (cell = new Set()));
        cell.add(s);
      }
  }

  remove(s: Stroke) {
    if (!this.strokes.delete(s)) return;
    const { x0, x1, y0, y1 } = this.span(this.inked(s));
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = this.key(x, y);
        const cell = this.cells.get(k);
        cell?.delete(s);
        if (cell && !cell.size) this.cells.delete(k);
      }
  }

  /** Strokes whose bounds (grown by their half width) meet the box. */
  query(b: Box): Set<Stroke> {
    const out = new Set<Stroke>();
    const { x0, x1, y0, y1 } = this.span(b);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const cell = this.cells.get(this.key(x, y));
        if (!cell) continue;
        for (const s of cell) {
          if (out.has(s)) continue;
          const e = this.inked(s);
          if (
            e.right >= b.left &&
            e.left <= b.right &&
            e.bottom >= b.top &&
            e.top <= b.bottom
          )
            out.add(s);
        }
      }
    return out;
  }

  get size() {
    return this.strokes.size;
  }
}
