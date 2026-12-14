import { bounds, clamp, select } from "./geometry";
import { erase } from "./eraser";
export { bounds };
export { rectanglePath } from "./geometry";

export type Point = { x: number; y: number; p: number };
export type Paper = "default" | "plain" | "dots" | "ruled" | "grid";
export type Style = {
  color: string;
  size: number;
  opacity?: number;
  kind: "pen" | "highlighter" | "mono";
};
export type Stroke = { id: string; points: Point[]; style?: Style };
export type Region = { id: string; ids: string[] };
export type Page = {
  version: 1;
  id: string;
  strokes: Stroke[];
  regions: Region[];
  paper?: Paper;
};
export const width = 1200,
  height = 800;
export type Limits = Readonly<{ width: number; height: number }>;
export const sheetLimits: Limits = { width, height };
// Native coordinates use CSS pixels in the entire document. These are
// validation bounds only, never dimensions for an allocated canvas.
export const documentLimits: Limits = { width: 32768, height: 16_000_000 };
export const uid = () => crypto.randomUUID();
export function blank(): Page {
  return { version: 1, id: uid(), strokes: [], regions: [] };
}

export function validStyle(style: Style): boolean {
  return (
    !!style &&
    ["pen", "mono", "highlighter"].includes(style.kind) &&
    Number.isFinite(style.size) &&
    style.size > 0 &&
    style.size <= 128 &&
    (style.opacity === undefined ||
      (Number.isFinite(style.opacity) &&
        style.opacity > 0 &&
        style.opacity <= 1)) &&
    typeof style.color === "string" &&
    /^#[\da-fA-F]{6}$/.test(style.color)
  );
}

export function decode(
  raw: string,
  id: string,
  { width, height }: Limits = sheetLimits,
): Page {
  const page: Page = JSON.parse(raw);
  const ids = new Set<string>();
  const unique = (key: string) =>
    typeof key === "string" &&
    /^[a-f0-9-]{36}$/.test(key) &&
    !ids.has(key) &&
    !!ids.add(key);
  if (
    page?.version !== 1 ||
    page.id !== id ||
    !unique(id) ||
    (page.paper !== undefined &&
      !["default", "plain", "dots", "ruled", "grid"].includes(page.paper)) ||
    !Array.isArray(page.strokes) ||
    !page.strokes.every(
      (s) =>
        unique(s?.id) &&
        (s.style === undefined || validStyle(s.style)) &&
        Array.isArray(s.points) &&
        s.points.length > 0 &&
        s.points.every(
          (q) =>
            q &&
            [q.x, q.y, q.p].every(Number.isFinite) &&
            q.p >= 0 &&
            q.p <= 1 &&
            q.x >= 0 &&
            q.x <= width &&
            q.y >= 0 &&
            q.y <= height,
        ),
    ) ||
    !Array.isArray(page.regions) ||
    !page.regions.every(
      (r) =>
        unique(r?.id) &&
        Array.isArray(r.ids) &&
        r.ids.length > 0 &&
        r.ids.every((k) => page.strokes.some((s) => s.id === k)),
    )
  )
    throw Error("Invalid or unsupported ink data");
  return page;
}
export type Result = { strokes: Stroke[]; selection?: string[] };
export interface Tool {
  name: string;
  finish: (strokes: Stroke[], path: Point[]) => Result;
}
export function pen(style?: Style): Tool {
  if (style && !validStyle(style)) throw Error("Invalid pen style");
  return {
    name: style?.kind === "highlighter" ? "Highlighter" : "Pen",
    finish: (strokes, points) => ({
      strokes: [
        ...strokes,
        { id: uid(), points, ...(style ? { style: { ...style } } : {}) },
      ],
    }),
  };
}
export function eraser(
  radius: number,
  whole: boolean,
  highlightsOnly: boolean,
): Tool {
  return {
    name: "Eraser",
    finish: (strokes, path) => ({
      strokes: erase(strokes, path, radius, whole, highlightsOnly, uid),
    }),
  };
}
export function selectionTool(rectangle = false, partial = true): Tool {
  return {
    name: "Lasso",
    finish: (strokes, path) => ({
      strokes,
      selection: select(strokes, path, rectangle, partial),
    }),
  };
}
export const lasso = selectionTool();
export const strokeEraser = eraser(14, true, false);
export const tools: Tool[] = [pen(), lasso, strokeEraser];

export class Notebook {
  history: Page[] = [];
  future: Page[] = [];
  selection: string[] = [];
  constructor(
    public page: Page,
    readonly limits: Limits = sheetLimits,
  ) {}
  apply(tool: Tool, path: Point[]) {
    if (!path.length) return;
    const { strokes, selection } = tool.finish(this.page.strokes, path);
    if (strokes !== this.page.strokes) this.replaceStrokes(strokes);
    this.selection = selection ?? [];
  }

  private replaceStrokes(strokes: Stroke[]) {
    if (this.page.regions.length) {
      const ids = new Set(strokes.map((s) => s.id));
      if (this.page.regions.some((r) => r.ids.some((id) => !ids.has(id))))
        throw Error("Unlink the equation before removing its strokes.");
    }
    this.change({ ...this.page, strokes });
  }

  deleteSelection() {
    if (!this.selection.length) return;
    const ids = new Set(this.selection);
    this.replaceStrokes(this.page.strokes.filter((s) => !ids.has(s.id)));
  }

  duplicate() {
    const { width, height } = this.limits;
    const box = bounds(this.page.strokes, this.selection);
    if (!box) return;
    this.place(
      box.x + box.w + 24 <= width ? 24 : -24,
      box.y + box.h + 24 <= height ? 24 : -24,
      1,
      true,
    );
  }

  transform(dx: number, dy: number, scale: number) {
    this.place(dx, dy, scale, false);
  }

  private place(dx: number, dy: number, scale: number, copy: boolean) {
    const box = bounds(this.page.strokes, this.selection);
    if (!box || ![dx, dy, scale].every(Number.isFinite) || scale <= 0) return;
    const { x, y, w, h } = box;
    const { width, height } = this.limits;
    const factor = Math.min(scale, width / w, height / h);
    const left = clamp(x + dx, width - w * factor),
      top = clamp(y + dy, height - h * factor);
    if (!copy && left === x && top === y && (factor === 1 || (!w && !h)))
      return;
    const ids = new Set(this.selection);
    const placed: Stroke[] = [];
    const strokes = this.page.strokes.map((s) => {
      if (!ids.has(s.id)) return s;
      const updated = {
        ...s,
        id: copy ? uid() : s.id,
        points: s.points.map((q) => ({
          x: clamp(left + (q.x - x) * factor, width),
          y: clamp(top + (q.y - y) * factor, height),
          p: q.p,
        })),
      };
      placed.push(updated);
      return copy ? s : updated;
    });
    this.replaceStrokes(copy ? [...strokes, ...placed] : strokes);
    this.selection = placed.map((s) => s.id);
  }

  change(page: Page) {
    this.history.push(this.page);
    if (this.history.length > 80) this.history.shift();
    this.future = [];
    this.page = page;
    this.selection = [];
  }
  undo() {
    const previous = this.history.pop();
    if (!previous) return;
    this.future.push(this.page);
    this.page = previous;
    this.selection = [];
  }
  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.history.push(this.page);
    this.page = next;
    this.selection = [];
  }
  link() {
    if (!this.selection.length) throw Error("Lasso an equation first.");
    const region = { id: uid(), ids: [...this.selection] };
    this.change({ ...this.page, regions: [...this.page.regions, region] });
    return region;
  }
}
