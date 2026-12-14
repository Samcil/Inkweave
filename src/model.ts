export type Point = { x: number; y: number; p: number };
export type Stroke = { id: string; points: Point[] };
export type Region = { id: string; ids: string[] };
export type Page = {
  version: 1;
  id: string;
  strokes: Stroke[];
  regions: Region[];
};
export const width = 1200,
  height = 800;
export const uid = () => crypto.randomUUID();
export function blank(): Page {
  return { version: 1, id: uid(), strokes: [], regions: [] };
}
export function decode(raw: string, id: string): Page {
  const page: Page = JSON.parse(raw);
  const ids = new Set<string>();
  const unique = (key: string) =>
    /^[a-f0-9-]{36}$/.test(key) && !ids.has(key) && !!ids.add(key);
  if (
    page.version !== 1 ||
    page.id !== id ||
    !unique(id) ||
    !page.strokes.every(
      (s) =>
        unique(s.id) &&
        s.points.length > 0 &&
        s.points.every(
          (q) =>
            [q.x, q.y, q.p].every(Number.isFinite) &&
            q.p >= 0 &&
            q.p <= 1 &&
            q.x >= 0 &&
            q.x <= width &&
            q.y >= 0 &&
            q.y <= height,
        ),
    ) ||
    !page.regions.every(
      (r) =>
        unique(r.id) &&
        r.ids.length > 0 &&
        r.ids.every((k) => page.strokes.some((s) => s.id === k)),
    )
  )
    throw Error("Invalid or unsupported ink data");
  return page;
}
function inside(q: Point, path: Point[]) {
  let hit = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i],
      b = path[j];
    if (
      a.y > q.y !== b.y > q.y &&
      q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x
    )
      hit = !hit;
  }
  return hit;
}
function near(q: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.min(
    1,
    Math.max(0, ((q.x - a.x) * x + (q.y - a.y) * y) / (x * x + y * y || 1)),
  );
  return Math.hypot(q.x - a.x - x * t, q.y - a.y - y * t) < 14;
}
export type Result = { strokes: Stroke[]; selection?: string[] };
export interface Tool {
  name: string;
  finish: (strokes: Stroke[], path: Point[]) => Result;
}
export const tools: Tool[] = [
  {
    name: "Pen",
    finish: (strokes, points) => ({
      strokes: [...strokes, { id: uid(), points }],
    }),
  },
  {
    name: "Lasso",
    finish: (strokes, path) => ({
      strokes,
      selection: strokes
        .filter((s) => s.points.some((q) => inside(q, path)))
        .map((s) => s.id),
    }),
  },
  {
    name: "Eraser",
    finish: (strokes, path) => ({
      strokes: strokes.filter(
        (s) =>
          !s.points.some((b, i) =>
            path.some((q) => near(q, s.points[i - 1] ?? b, b)),
          ),
      ),
    }),
  },
];
export class Notebook {
  history: Page[] = [];
  selection: string[] = [];
  constructor(public page: Page) {}
  apply(tool: Tool, path: Point[]) {
    if (!path.length) return;
    const { strokes, selection } = tool.finish(this.page.strokes, path);
    if (
      this.page.regions.some((r) =>
        r.ids.some((id) => !strokes.some((s) => s.id === id)),
      )
    )
      throw Error("Unlink the equation before erasing its strokes.");
    if (strokes !== this.page.strokes) this.change({ ...this.page, strokes });
    this.selection = selection ?? [];
  }
  change(page: Page) {
    this.history.push(this.page);
    if (this.history.length > 80) this.history.shift();
    this.page = page;
    this.selection = [];
  }
  undo() {
    this.page = this.history.pop() ?? this.page;
    this.selection = [];
  }
  link() {
    if (!this.selection.length) throw Error("Lasso an equation first.");
    const region = { id: uid(), ids: this.selection };
    this.change({ ...this.page, regions: [...this.page.regions, region] });
    return region;
  }
}
