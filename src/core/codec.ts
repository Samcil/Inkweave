// One stroke = one line of text:
//   <id> <pen> <colour> <width> <t0 base36> <payload base64url>
// The payload holds varint, zigzag, delta-encoded samples quantised to
// 0.1 page units, 1/255 pressure and whole milliseconds. Line-per-stroke means
// a line-based merge (git, Obsidian Sync) unions edits from two devices.
import {
  ID_PATTERN,
  PENS,
  validColour,
  type Pen,
  type Sample,
  type Style,
  type Stroke,
} from "./types";

// Pen field: one letter, then optional "d" (dashed) or "o" (dotted), then
// optional "@" opacity percent. 0.5 files only used the bare letters f/b/h,
// which still read and write exactly as before.
const PEN_CODE: Record<Pen, string> = {
  fountain: "f",
  ballpoint: "b",
  pencil: "p",
  calligraphy: "c",
  marker: "m",
  highlighter: "h",
  chisel: "k",
  // Region fills (0.11). Older readers refuse the letter, so a file with a
  // fill opens read-only there instead of losing it on the next save.
  fill: "a",
};
const PEN_FIELD = /^([a-z])([do])?(?:@(\d{1,3}))?$/;

function penField(style: Style): string {
  const dash = style.dash === "dashed" ? "d" : style.dash === "dotted" ? "o" : "";
  const opacity = style.opacity === undefined ? "" : `@${Math.round(Math.min(1, Math.max(0.05, style.opacity)) * 100)}`;
  return PEN_CODE[style.pen] + dash + opacity;
}
const CODE_PEN = Object.fromEntries(
  Object.entries(PEN_CODE).map(([pen, code]) => [code, pen as Pen]),
);
const MAX_SAMPLES = 100_000;
const MIN_WIDTH = 0.01;
const MAX_WIDTH = 200;

/** Evenly thin a (pathologically) long stroke to the stored maximum, keeping both ends. */
function fitSamples(points: readonly Sample[]): readonly Sample[] {
  if (points.length <= MAX_SAMPLES) return points;
  const step = (points.length - 1) / (MAX_SAMPLES - 1);
  return Array.from({ length: MAX_SAMPLES }, (_, i) => points[Math.round(i * step)]);
}
const MAX_COORD = 1_000_000; // quantised units, generous for any page size

/** Snap a sample to the stored precision so memory and disk agree. */
export function quantize(s: Sample): Sample {
  return {
    x: Math.round(s.x * 10) / 10,
    y: Math.round(s.y * 10) / 10,
    p: Math.round(Math.min(1, Math.max(0, s.p)) * 255) / 255,
    t: Math.max(0, Math.round(s.t)),
  };
}

// --- byte helpers -----------------------------------------------------------

const B64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_INDEX = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64_INDEX[B64.charCodeAt(i)] = i;

function toBase64Url(bytes: number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) throw new Error("bad payload length");
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let o = 0,
    acc = 0,
    bits = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const v = c < 128 ? B64_INDEX[c] : -1;
    if (v < 0) throw new Error("bad payload character");
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, o);
}

const zig = (n: number) => (n >= 0 ? n * 2 : -n * 2 - 1);
const unzig = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

function pushVarint(out: number[], n: number) {
  // Numbers stay below 2^53; use arithmetic, not 32-bit shifts.
  while (n >= 128) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
}

class Reader {
  i = 0;
  constructor(private bytes: Uint8Array) {}
  varint(): number {
    let n = 0,
      scale = 1;
    for (let k = 0; k < 8; k++) {
      if (this.i >= this.bytes.length) throw new Error("truncated payload");
      const b = this.bytes[this.i++];
      n += (b & 127) * scale;
      if (b < 128) return n;
      scale *= 128;
    }
    throw new Error("varint too long");
  }
  done() {
    return this.i === this.bytes.length;
  }
}

// --- stroke lines -----------------------------------------------------------

// Unchanged strokes re-serialise to exactly the text they were read from,
// so opening and saving on another device never produces a spurious diff.
const original = new WeakMap<Stroke, string>();

export function encodeStroke(s: Stroke): string {
  const cached = original.get(s);
  if (cached) return cached;
  const bytes: number[] = [];
  const points = fitSamples(s.points);
  pushVarint(bytes, points.length);
  let x = 0,
    y = 0,
    p = 0,
    t = 0;
  for (const raw of points) {
    const q = quantize(raw);
    const qx = Math.round(q.x * 10),
      qy = Math.round(q.y * 10),
      qp = Math.round(q.p * 255),
      qt = Math.max(t, q.t); // time never runs backwards
    pushVarint(bytes, zig(qx - x));
    pushVarint(bytes, zig(qy - y));
    pushVarint(bytes, zig(qp - p));
    pushVarint(bytes, qt - t);
    x = qx;
    y = qy;
    p = qp;
    t = qt;
  }
  // Write only what decodeStroke accepts, or the whole notebook turns read-only.
  const w = Number.isFinite(s.style.width) ? s.style.width : 2;
  const width = Number(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)).toFixed(2));
  const color = s.style.color === "auto" ? "auto" : s.style.color.slice(1);
  const line = [
    s.id,
    penField(s.style),
    color,
    String(width),
    (Number.isFinite(s.t0) ? Math.max(0, Math.round(s.t0)) : 0).toString(36),
    toBase64Url(bytes),
  ].join(" ");
  original.set(s, line);
  return line;
}

export function decodeStroke(line: string): Stroke {
  const parts = line.split(" ");
  if (parts.length !== 6) throw new Error("expected 6 fields");
  const [id, code, colour, widthText, t0Text, payload] = parts;
  if (!ID_PATTERN.test(id)) throw new Error("bad stroke id");
  const field = PEN_FIELD.exec(code);
  const pen = field && CODE_PEN[field[1]];
  if (!pen || !PENS.includes(pen)) throw new Error("bad pen");
  const dash = field[2] === "d" ? "dashed" : field[2] === "o" ? "dotted" : undefined;
  const opacity = field[3] === undefined ? undefined : Number(field[3]) / 100;
  if (opacity !== undefined && !(opacity >= 0.05 && opacity <= 1)) throw new Error("bad opacity");
  const color = colour === "auto" ? "auto" : `#${colour}`;
  if (!validColour(color)) throw new Error("bad colour");
  const width = Number(widthText);
  if (!(width > 0 && width <= MAX_WIDTH)) throw new Error("bad width");
  if (!/^[0-9a-z]{1,12}$/.test(t0Text)) throw new Error("bad time");
  const t0 = parseInt(t0Text, 36);
  const r = new Reader(fromBase64Url(payload));
  const n = r.varint();
  if (n < 1 || n > MAX_SAMPLES) throw new Error("bad sample count");
  const points: Sample[] = new Array(n);
  let x = 0,
    y = 0,
    p = 0,
    t = 0;
  for (let i = 0; i < n; i++) {
    x += unzig(r.varint());
    y += unzig(r.varint());
    p += unzig(r.varint());
    t += r.varint();
    if (Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD || p < 0 || p > 255)
      throw new Error("sample out of range");
    points[i] = { x: x / 10, y: y / 10, p: p / 255, t };
  }
  if (!r.done()) throw new Error("trailing payload bytes");
  const style: Style = { pen, color, width };
  if (dash) style.dash = dash;
  if (opacity !== undefined) style.opacity = opacity;
  const stroke: Stroke = { id, style, t0, points };
  original.set(stroke, line);
  return stroke;
}
