import { clamp, distance as deviation } from "./geometry";
import { sheetLimits, type Limits, type Point } from "./model";

export type Shape =
  "auto" | "line" | "arrow" | "ellipse" | "rectangle" | "triangle";

function point(x: number, y: number, { width, height }: Limits): Point {
  return {
    x: clamp(x, width),
    y: clamp(y, height),
    p: 0.5,
  };
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function ellipse(a: Point, b: Point, limits: Limits) {
  const rx = Math.abs(b.x - a.x) / 2,
    ry = Math.abs(b.y - a.y) / 2;
  const cx = (a.x + b.x) / 2,
    cy = (a.y + b.y) / 2;
  // Keep chord error below half a page unit and include all four extrema.
  const count =
    4 * Math.max(4, Math.ceil((Math.PI / 4) * Math.sqrt(Math.max(rx, ry))));
  const points = Array.from({ length: count }, (_, i) => {
    const angle = (i * 2 * Math.PI) / count;
    return point(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle), limits);
  });
  return [...points, points[0]];
}

function arrow(a: Point, b: Point, limits: Limits) {
  const scale = Math.min(0.3, 22 / distance(a, b));
  const dx = (a.x - b.x) * scale,
    dy = (a.y - b.y) * scale;
  const wing = (side: number) =>
    point(b.x + dx - side * dy, b.y + dy + side * dx, limits);
  return [a, b, wing(0.48), b, wing(-0.48)];
}

// Start from opposite corners, then split only the worst-fitting edge.
// At most three passes are needed to reject polygons with >4 corners.
function corners(path: Point[], tolerance: number): Point[] {
  const farthest = (a: Point) => {
    let index = 0,
      max = 0;
    for (let i = 0; i < path.length; i++) {
      const d = distance(path[i], a);
      if (d > max) {
        index = i;
        max = d;
      }
    }
    return index;
  };
  const first = farthest(path[0]);
  const indices = [first, farthest(path[first])].sort((a, b) => a - b);
  while (indices.length <= 4) {
    let worst = tolerance,
      split = -1;
    for (let j = 0; j < indices.length; j++) {
      const start = indices[j],
        end = indices[j + 1] ?? indices[0] + path.length;
      for (let i = start + 1; i < end; i++) {
        const index = i % path.length;
        const d = deviation(path[index], path[start], path[end % path.length]);
        if (d > worst) {
          worst = d;
          split = index;
        }
      }
    }
    if (split === -1) return indices.map((i) => path[i]);
    indices.push(split);
    indices.sort((a, b) => a - b);
  }
  return [];
}

/** Preserve handwriting unless a large, closed polygon is unmistakable. */
export function closedShape(path: Point[]): Point[] {
  return path.length < 4 ? path : recognize(path, true);
}

function recognize(
  path: Point[],
  pen = false,
  limits: Limits = sheetLimits,
): Point[] {
  const { width, height } = limits;
  const start = path[0],
    end = path[path.length - 1];
  let left = width,
    top = height,
    right = 0,
    bottom = 0,
    length = 0,
    area2 = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i],
      b = path[(i + 1) % path.length];
    left = Math.min(left, a.x);
    right = Math.max(right, a.x);
    top = Math.min(top, a.y);
    bottom = Math.max(bottom, a.y);
    if (i + 1 < path.length) length += distance(a, b);
    area2 += a.x * b.y - a.y * b.x;
  }
  const gap = distance(start, end);
  if (
    !pen &&
    gap >= 20 &&
    length <= gap * 1.08 &&
    path.every((q) => deviation(q, start, end) <= Math.max(2, gap * 0.025))
  ) {
    return shapePoints("line", path, limits);
  }
  const w = right - left,
    h = bottom - top,
    short = Math.min(w, h);
  if (short < (pen ? 80 : 18) || gap > short * (pen ? 0.1 : 0.24)) return path;

  // Normalised area and radial error reject retraced loops and rectangles.
  const fill = Math.abs(area2) / (2 * w * h);
  const box = [point(left, top, limits), point(right, bottom, limits)];
  if (
    !pen &&
    path.length >= 10 &&
    fill > 0.68 &&
    fill < 0.87 &&
    length + gap <= 2 * (w + h) &&
    path.every(
      (q) =>
        Math.abs(
          Math.hypot((2 * (q.x - left)) / w - 1, (2 * (q.y - top)) / h - 1) - 1,
        ) < 0.15,
    )
  ) {
    // Fit a near-circular gesture inside its original extent.
    if (Math.abs(w - h) < short * 0.08) {
      const dx = (w - short) / 2,
        dy = (h - short) / 2;
      return ellipse(
        point(left + dx, top + dy, limits),
        point(right - dx, bottom - dy, limits),
        limits,
      );
    }
    return ellipse(box[0], box[1], limits);
  }

  // A hooked pen lift can be far from a side for a few samples. Give
  // triangles some latitude there, but require a close fit over the whole loop.
  const triangleLike = fill > (pen ? 0.37 : 0.25) && fill < (pen ? 0.56 : 0.59);
  const vertices = corners(
    path,
    Math.max(2.5, (triangleLike ? 0.16 : 0.065) * short),
  );
  const perimeter = vertices.reduce(
    (n, q, i) => n + distance(q, vertices[(i + 1) % vertices.length]),
    0,
  );
  if (length + gap > perimeter * 1.15) return path;
  if (vertices.length === 3 && triangleLike) {
    const [a, b, c] = vertices;
    let error = 0;
    for (let i = 0; i < path.length; i++) {
      const q = path[i];
      const d = Math.min(
        deviation(q, a, b),
        deviation(q, b, c),
        deviation(q, c, a),
      );
      const step = distance(q, path[(i + 1) % path.length]);
      error += step * d * d;
    }
    if (error > (length + gap) * ((pen ? 0.09 : 0.105) * short) ** 2)
      return path;
    const triangle = vertices.map((q) => point(q.x, q.y, limits));
    return [...triangle, triangle[0]];
  }
  if (
    vertices.length === 4 &&
    fill > 0.84 &&
    fill < 1.04 &&
    vertices.every(
      (q) =>
        Math.min(q.x - left, right - q.x) < w * 0.12 &&
        Math.min(q.y - top, bottom - q.y) < h * 0.12,
    )
  ) {
    return shapePoints("rectangle", box, limits);
  }
  return path;
}

/** Explicit shapes use the drag bounds. Recognition runs once at pen-up. */
export function shapePoints(
  shape: Shape,
  path: Point[],
  limits: Limits = sheetLimits,
): Point[] {
  if (path.length === 0) return [];
  if (shape === "auto") return recognize(path, false, limits);
  const a = point(path[0].x, path[0].y, limits);
  const end = path[path.length - 1],
    b = point(end.x, end.y, limits);
  if (distance(a, b) === 0) return [a];
  if (shape === "arrow") return arrow(a, b, limits);
  if (a.x === b.x || a.y === b.y || shape === "line") return [a, b];
  if (shape === "ellipse") return ellipse(a, b, limits);
  if (shape === "triangle") {
    const apex = point((a.x + b.x) / 2, a.y, limits);
    return [apex, point(a.x, b.y, limits), b, apex];
  }
  return [a, point(b.x, a.y, limits), b, point(a.x, b.y, limits), a];
}
