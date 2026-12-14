// Use the same normalized stroke features for training and offline recognition.
type Sample = { x: number; y: number };
export type Glyph = { points: Sample[] }[];
export const alphabet =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const grid = 5;
const plane = grid * grid;
export const featureCount = plane * 14 + 4;

export function features(strokes: Glyph): Float32Array | null {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const { points } of strokes) {
    for (const { x, y } of points) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const w = right - left,
    h = bottom - top,
    span = Math.max(w, h);
  if (!(span > 0) || !Number.isFinite(span)) return null;
  // Partly preserve aspect ratio so thin stems stay thin.
  const sx = (grid - 1) / (0.65 * w + 0.35 * span),
    sy = (grid - 1) / (0.65 * h + 0.35 * span);
  const ox = (grid - 1 - sx * w) / 2,
    oy = (grid - 1 - sy * h) / 2;
  const v = new Float32Array(featureCount);
  function add(x: number, y: number, channel: number, mass: number) {
    const i = Math.max(0, Math.min(grid - 2, Math.floor(x))),
      j = Math.max(0, Math.min(grid - 2, Math.floor(y)));
    const a = x - i,
      b = y - j,
      index = channel * plane + j * grid + i;
    v[index] += (1 - a) * (1 - b) * mass;
    v[index + 1] += a * (1 - b) * mass;
    v[index + grid] += (1 - a) * b * mass;
    v[index + grid + 1] += a * b * mass;
  }
  let length = 0,
    count = 0;
  for (const { points } of strokes) {
    if (!points.length) continue;
    count++;
    let x = (points[0].x - left) * sx + ox,
      y = (points[0].y - top) * sy + oy;
    add(x, y, 12, 1);
    for (let i = 1; i < points.length; i++) {
      const u = (points[i].x - left) * sx + ox,
        t = (points[i].y - top) * sy + oy;
      const dx = u - x,
        dy = t - y,
        d = Math.hypot(dx, dy);
      if (!d) continue;
      // Spread arc length over neighboring spatial cells and 45-degree bins.
      // Folding opposite directions also captures the shape of reverse strokes.
      const angle = (Math.atan2(dy, dx) * 4) / Math.PI + 8;
      const n = Math.ceil(d * 3),
        mass = d / n;
      const dir = Math.floor(angle),
        fraction = angle - dir;
      for (let k = 0; k < n; k++) {
        const a = (k + 0.5) / n,
          px = x + dx * a,
          py = y + dy * a;
        add(px, py, dir % 8, (1 - fraction) * mass);
        add(px, py, (dir + 1) % 8, fraction * mass);
      }
      length += d;
      x = u;
      y = t;
    }
    add(x, y, 13, 1);
  }
  for (let i = 0; i < 4 * plane; i++)
    v[8 * plane + i] = v[i] + v[4 * plane + i];
  for (let i = 0; i < 14 * plane; i++) v[i] = Math.sqrt(Math.max(0, v[i]));
  v[14 * plane] = w / span;
  v[14 * plane + 1] = h / span;
  v[14 * plane + 2] = length / 10;
  v[14 * plane + 3] = count / 2;
  return v;
}
