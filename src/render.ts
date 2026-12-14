import { width, height, Stroke, Point } from "./model";
export function segments(
  points: Point[],
  draw: (a: Point, b: Point, w: number) => void,
) {
  points.forEach((b, i) => draw(points[i - 1] ?? b, b, 1.5 + 4 * b.p));
}
export function paint(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  color: string,
) {
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  segments(points, (a, b, w) => {
    ctx.beginPath();
    ctx.lineWidth = w;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x + 0.001, b.y);
    ctx.stroke();
  });
}
export function svg(strokes: Stroke[], ids?: string[]) {
  let x = width,
    y = height,
    right = 0,
    bottom = 0,
    body = "";
  for (const s of strokes) {
    if (ids && !ids.includes(s.id)) continue;
    segments(s.points, (a, b, w) => {
      x = Math.min(x, b.x);
      y = Math.min(y, b.y);
      right = Math.max(right, b.x);
      bottom = Math.max(bottom, b.y);
      body +=
        '<path stroke-width="' +
        w +
        '" d="M' +
        a.x +
        " " +
        a.y +
        "L" +
        (b.x + 0.001) +
        " " +
        b.y +
        '"/>';
    });
  }
  const box = ids
    ? [x - 24, y - 24, right - x + 48, bottom - y + 48]
    : [0, 0, width, height];
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    box[2] +
    '" height="' +
    box[3] +
    '" viewBox="' +
    box.join(" ") +
    '"><rect x="' +
    box[0] +
    '" y="' +
    box[1] +
    '" width="100%" height="100%" fill="' +
    (ids ? "#fff1af" : "#fffdf8") +
    '"/><g stroke="#162944" stroke-linecap="round">' +
    body +
    "</g></svg>"
  );
}
