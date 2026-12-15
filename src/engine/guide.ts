// The Guide: short animated lessons shown over the editor. Each lesson has a
// looping SVG demo in which a pen writes, the app responds, and the result
// settles, so the "why" is seen rather than read.
//
// Plain DOM + SVG + Web Animations: no libraries, no network, no `obsidian`.
// Nothing touches `document` at module load, so Node can import LESSONS
// (tests/v1/guide.test.ts checks the lesson text).
//
// Timing model: a demo is a script of timed changes on a Scene. Each animated
// property of each element becomes one Web Animation that spans the whole
// loop and repeats forever, so every part stays in step without timers, and
// reduced motion simply pauses every animation on the final frame.

export type GuideLesson = {
  id: string;
  title: string;
  summary: string;
  steps: string[];
  /** Builds an animation into the svg (viewBox 0 0 400 240) and returns a stop function. */
  demo: (svg: SVGSVGElement) => () => void;
};

type Typeset = (tex: string, into: HTMLElement) => void | Promise<void>;

/** The host's maths typesetter for a demo's svg, set by openGuide. */
const typesetters = new WeakMap<SVGSVGElement, Typeset>();

const NS = "http://www.w3.org/2000/svg";
type P = { x: number; y: number };
type Attrs = Record<string, string | number>;

// Colours are CSS so the themes apply; guide.css defines the --iw-guide-*
// names, and the fallbacks keep a demo readable outside the guide.
const INK = "var(--iw-guide-ink, #1e1e1e)";
const INK_MUTED = "var(--iw-guide-ink-muted, rgba(30, 30, 30, 0.55))";
const ACCENT = "var(--iw-guide-accent, #7c5cff)";
const ACCENT_SOFT = "color-mix(in srgb, var(--iw-guide-accent, #7c5cff) 16%, transparent)";
const CHROME = "var(--iw-guide-chrome, #1c1c1e)";
const CHROME_TEXT = "var(--iw-guide-text, #f2f2f7)";
const CHROME_MUTED = "var(--iw-guide-muted, #a0a0a8)";
const CHROME_LINE = "var(--iw-guide-line, rgba(255, 255, 255, 0.14))";
const PAPER = "var(--iw-guide-paper, #fffdf8)";
const DESK = "color-mix(in srgb, var(--iw-guide-paper, #fffdf8) 72%, #86868c)";
const HILITE = "#ffd60a";
const BLUE = "#3e8bff";
const GREEN = "#34c759";
const PINK = "#ff5fa2";
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SERIF = '"STIX Two Math", "Cambria Math", "Times New Roman", Times, serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const EASE = "cubic-bezier(.4, 0, .2, 1)";
const SETTLE = "cubic-bezier(.2, .9, .3, 1.15)";

// ---------------------------------------------------------------------------
// Geometry: perfect shapes as point lists, and a hand's wobble on top.

const pt = (x: number, y: number): P => ({ x, y });
const r1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (p: P) => `${r1(p.x)} ${r1(p.y)}`;

function length(pts: readonly P[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return s;
}

/** Points at most `step` apart along a polyline. */
function resample(pts: readonly P[], step = 3): P[] {
  const out: P[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[i + 1];
    out.push(a);
    if (!b) break;
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
    for (let k = 1; k < n; k++) out.push(pt(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
  }
  return out;
}

/** An elliptical arc from angle a0 to a1 (radians, 0 = right, clockwise in SVG). */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 48): P[] {
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(pt(cx + rx * Math.cos(a), cy + ry * Math.sin(a)));
  }
  return out;
}

const closedPoly = (corners: readonly P[]) => resample([...corners, corners[0]], 4);

function regular(cx: number, cy: number, r: number, n: number, rot = -Math.PI / 2): P[] {
  return Array.from({ length: n }, (_, i) => pt(cx + r * Math.cos(rot + (2 * Math.PI * i) / n), cy + r * Math.sin(rot + (2 * Math.PI * i) / n)));
}

function star(cx: number, cy: number, ro: number, ri: number): P[] {
  return Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.PI * i) / 5;
    const r = i % 2 ? ri : ro;
    return pt(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });
}

function heart(cx: number, cy: number, k: number): P[] {
  const out: P[] = [];
  for (let i = 0; i <= 64; i++) {
    const t = Math.PI + (2 * Math.PI * i) / 64; // starts and ends at the dip
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    out.push(pt(cx + x * k, cy - y * k));
  }
  return out;
}

/** Seeded random numbers, so every loop looks the same. */
function lcg(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** A hand's version of a shape: slow drift of `amp` units plus a fine tremor. */
function wobble(pts: readonly P[], seed: number, amp = 2, tremor = 0.4): P[] {
  const r = lcg(seed);
  const [a, b, c, d] = [r() * 6.3, r() * 6.3, r() * 6.3, r() * 6.3];
  const dense = resample(pts, 3);
  let s = 0;
  return dense.map((p, i) => {
    if (i) s += Math.hypot(p.x - dense[i - 1].x, p.y - dense[i - 1].y);
    return pt(
      p.x + amp * (0.65 * Math.sin(s / 26 + a) + 0.35 * Math.sin(s / 9 + b)) + (r() - 0.5) * tremor,
      p.y + amp * (0.65 * Math.cos(s / 21 + c) + 0.35 * Math.sin(s / 11 + d)) + (r() - 0.5) * tremor,
    );
  });
}

/** A smooth path through points (Catmull-Rom as cubic Béziers). */
function smooth(pts: readonly P[]): string {
  if (pts.length < 3) return `M${pts.map(fmt).join("L")}`;
  let d = `M${fmt(pts[0])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[i + 2] ?? p2;
    d += `C${fmt(pt(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6))} ${fmt(pt(p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6))} ${fmt(p2)}`;
  }
  return d;
}

const lines = (pts: readonly P[], closed = false) => `M${pts.map(fmt).join("L")}${closed ? "Z" : ""}`;

/** An arrow: the shaft and a two-barbed head, as separate strokes. */
function arrow(a: P, b: P, head = 9): { shaft: P[]; head: P[] } {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const barb = (s: number) => pt(b.x - head * Math.cos(ang + s * 0.5), b.y - head * Math.sin(ang + s * 0.5));
  return { shaft: [a, b], head: [barb(1), b, barb(-1)] };
}

// ---------------------------------------------------------------------------
// Handwriting, generated once from the Hershey single-stroke fonts with
// src/core/compose.ts (scripts: "x y x y;…" per stroke, top-left at 0,0).

const HAND = {
  deriv: { w: 138, h: 63, d: "22.4 0 20.6 22.4;22.2 10.9 20.3 8.5 18.2 7.3 14.9 7.3 12.5 8.5 10.1 10.9 8.8 14.2 8.8 16.2 9.8 19 11.9 20.9 14 21.9 17.1 22.2 19 21.4 21.1 19.4;29.6 7.1 34.4 21.8;42.1 8.2 35.1 22.6 32.8 26.2 30.4 27.9 27.9 29 26.4 29.5;0 34.6 46.1 34.7;18.3 40.2 16.4 62.4;18.1 50.9 15.9 48.5 13.6 47.5 10.2 47.9 7.9 49.3 5.7 51.5 4.7 54.4 4.9 56.1 5.9 58.9 7.8 61.1 9.6 62.5 12.4 62.9 14.3 62 16.5 59.7;25.8 48 36.3 63;37.6 48.2 25.2 62.9;56.5 31 75.2 31;56 37.2 74.6 37.2;91.3 22 102.8 21.6 95.6 29.8 98.4 30 100.2 31.4 101.1 32.7 102 35.9 102.1 37.7 101.1 40.5 99 42.4 95.8 43.6 92.4 44 89 43.2 87.8 42.2 86.9 39.8;108.7 28.9 119 44;121.1 29.2 108.3 43.5;128.5 24.5 128.9 24.1 130.1 22.5 131.1 21.3 132.5 20.2 135 20.2 135.9 21.3 136.2 22.5 136.6 24.1 136.6 25.2 136.1 26.1 135 27.7 127.9 34.5 137.5 34.9" },
  chain: { w: 211, h: 16, d: "7.1 2.3 7.9 2.7 7.9 4.5 6.9 7.4 6 9.7 5.1 11.5 3.6 13.8 2.3 15.1 1.1 15.5 0.7 15.3 0.1 14.5 0 12.6 0.5 9.4 1 7.4 1.5 5.8 2.9 3.4 4.5 1.7 6.1 0.9 8.5 0.5 11.5 0.8 12.9 1.7 13.4 2.3 13.8 3.4 13.6 5.3 12.9 6.7 12.3 7.6 11.2 8.6 9.2 8.8 7.2 8 7.8 8.4 8.3 9.5 8.1 13.1 8.6 14.8 10 15.8 11.6 15.2 12.6 14.4 14.3 11.9;17.2 14.4 18.7 13.3 19.3 12.3 19.7 10.9 19.4 9.8 18.5 9.5 17.9 9.6 16.7 10.1 16.3 11.1 16.5 13 17.3 14.5 18.5 15.6 19.7 15.9 20.8 15.3 21.4 14.4 22.9 11.8;24.9 12.5 26.6 9.3 26 12.4 25.7 14.3 26.1 15.2 26.4 15.7 28.4 15.4 29.9 14 31 11.4 31.4 8.8;31.1 8.7 31.5 11.7 32.1 12.8 33.6 13.1 35.3 12.4;39.2 5.8 39.5 6.8 40.5 6.7 40.8 5.6 40.2 5.2;37.9 11.7 39 8.6 37.3 13.1 37 15 37.8 16.1 38.7 16 40.5 14.9 41.5 13.8 43.1 11.5;44.9 12.6 46.7 10.1 47.5 8.1 47.2 9.2 48.2 11.6 48.6 13.5 48.3 15.4 47 16.2;44.8 14.3 45.8 15.1 48.4 15.6 49.8 15.3 50.8 14.7 52.6 12.3;54.9 14.2 56.5 13.8 57.5 13.1 58.6 11.4 58.7 9.6 57.9 8.7 57 8.8 55.2 10 54.3 11.7 54.2 13.9 55.1 15 56.8 15.3 58.6 15.1 60.1 14.6 60.8 14.2 62 12.4;70.4 12.2 71.9 9.7 73.2 6.5;74.6 0.6 70.4 13.8 70.7 15.3 71.7 15.7 73.3 15.4 74.7 14.5 75.2 13.8 76.3 12;70.1 6.2 75.2 6.7;78.1 11.7 79.4 10 81.7 6.8 82.8 5.4 83.9 2.8 84.1 0.9 83.4 0 81.7 1 80.6 2.9 79.5 6.1 78.7 10.4 78.2 15.7;78 15.6 78.9 13.9 79.9 12.5 81.7 10.1 83.4 8.9 84.8 8.6 85.3 9.4 84.9 11.3 83.9 13.9 83.7 15.4 84.6 15.8 85.6 15.3 87.4 14.3 88.4 13.7 89.8 12;94.2 14.1 95.4 12.9 95.7 12.2 96.1 11.1 95.9 10.2 95.2 9.7 94.8 9.6 93.8 9.8 93.4 10.8 93.5 12.9 94 14.7 95 15.9 96.1 16.2 97.3 15.3 98.1 14 99.8 11.5;113 10 112.7 9.6 111.9 9.4 110.6 9.7 109.6 10.3 109.2 10.5 108.7 11.5 108.7 12.9 109.1 14.6 110.2 15.9 112 16.2 114 14.6 115.6 12;117.2 12.2 118.7 9.6 120.6 5.8 121 4.5 121.4 2.8 121.3 1.7 120.7 1.1 119.5 1.5 119.2 2.4 118.7 5.1 117.9 9.5 117 15.6;116.2 15.5 117 13.8 118 12.5 119.8 10.2 121.5 9 123 8.7 123.5 9.4 123.2 11.2 122.1 13.8 121.9 15.4 122.7 15.9 123.7 15.4 125.5 14.4 126.5 13.7 128 11.9;137.2 11.5 136.7 10.3 135.5 9.4 134.3 9.1 132.8 9.5 131.9 10.2 131 11.9 130.7 13.7 131.4 15.3 132.9 15.8 134.6 15.5 136.2 14.5 137.1 13.1 138.5 9.1 137.7 13 137.4 15.3 137.9 15.8 138.5 15.5 140 14.5 141 13.8 142.7 11.9;147.9 6 148 6.2 148.7 5.8 148.3 5 147.2 5.4;144.7 12.1 146.3 9.6 145.3 14 145.7 15.1 146.6 15.3 147.3 15 148.4 14.4 148.7 14.2 149.8 12.5;152.9 12.5 154.5 9.8 155.9 8.6 156.3 9.2 155.8 10.3 154.8 13.7 154 16.2;155.5 12.9 155.8 11.5 156.9 9.8 158.3 9.6 160 9.8 161.1 10.2 161.5 11.1 160.9 12.9 160.8 14.4 161.2 15.5 161.5 16 162.6 15.5 163.3 14.4 165 11.8;173.1 12 174.6 10.2 175.5 8.9 175.8 10.1 178.2 9.7 178.9 10.2 178.7 11.7 177.7 14.1 177.5 15.2 178.1 16 178.9 15.8 180.6 14.7 181.6 13.7 183.2 11.7;185.5 11.7 186.6 8.5 184.7 13 184.4 14.9 185 16.1 186.7 16.2 188.5 15.1 190.4 13.1 192 10.7;192.7 9.1 191.1 12.9 190.7 14.3 191 15.4 191.5 15.9 193 15.5 194 14.6 195.8 12;197.3 11.7 198.6 10.1 201 6.9 202.1 5.3 203.2 2.8 203.4 0.9 202.6 0 200.8 1 199.7 3 198.7 6.1 197.9 11 198.1 14.9 199.2 15.1 200.3 15 201.9 14.6 202.6 14.4 203.7 12.6;205.8 14.8 207.6 13.7 208.4 12.4 208.9 10.7 208.6 9.4 207.4 9.2 206.5 9.7 205.1 10.5 204.7 11.5 205.1 13.1 206.2 14.2 207.7 15.1 208.9 15.6 210 15.4 210.3 14.8 211.5 12.2" },
  keyIdea: { w: 138, h: 37, d: "7.3 7.6 4.8 6.2 3.3 4 3 3.2 4.1 1.3 6.5 0.3 8 0 10.6 0.7 12 2.7 11.9 5.1 10.5 10.1 7.9 17.4 5.3 22 2.9 24 0.8 23.6 0 22.1 0.3 20;25.8 3.2 25.9 1.3 25.1 0.3 24.3 0 22.2 0.7 19.9 2.7 17.4 6.3 14.8 9 12.2 10.5 9.8 10.6;12.1 9.8 13.1 12.6 13.4 20.9 14.9 23.1 16.4 23.8 17.8 23.3 20 22.1 20.8 21.2 22.7 18.3;28 21.3 30.1 19.8 30.8 18.7 31.6 16.9 31.4 15.1 30.4 14.1 29.6 13.8 27.7 14.5 26.9 16.4 26.9 19.9 27.8 22.6 29.7 24.2 31.6 24.4 33.7 23 35 21.3 37.6 17.5;40.5 17.7 42.4 12.9 39.7 20 39.5 22.8 40.6 24.3 43.1 24.3 45.8 22.8 48.5 20 50.9 16.3;51.4 14.1 44.9 34.5 44 36.3 41.7 37 40.3 35.9 39.9 33.9 40.7 31 44 27.8 47.6 25.3 50.3 23.7 54.1 21 57.7 17.6;74.7 8.2 75 9.3 76.4 9 76.4 7.5 75.1 7.4;71 17.7 73.1 13.6 70.9 20.8 71.2 23.2 72.8 24 74.2 23.5 76.5 22.1 77.4 21.1 79.4 18.1;93.6 16.7 92.2 14.1 89.6 13.1 87 13.5 84.6 15.1 83.6 16.3 82.8 18.3 83.1 20.1 84.5 22.1 86.7 23.4 88.8 23.8 90.7 23.1 91.5 20.9 98.3 0;93.8 13.7 92.9 19.7 93.2 23 94.7 23.8 95.9 23.4 98 22.2 98.8 21.3 100.8 18.3;107.4 21.3 109.4 19.8 110.2 18.7 110.9 16.9 110.8 15.1 109.8 14.1 109 13.9 107.1 14.4 106.3 16.3 106.3 19.8 107.1 22.6 109 24.2 110.9 24.4 113 23 114.3 21.3 117 17.5;130 16.9 128.8 14.3 126.3 13.2 123.7 13.4 121.3 14.9 120.2 16.2 119.3 18.3 119.5 20.3 120.9 22.3 123.2 23.5 125.4 23.7 127.4 22.9 128.3 20.7 130.5 13.8 129.4 19.2 129.6 22.3 130.9 23.5 132.3 23.7 134.6 22.9 135.6 21.9 137.7 18.3" },
  sumWrong: { w: 166, h: 25, d: "3.7 6.2 3.7 4.6 4.8 2.2 5.7 1.3 7.9 0.6 12.4 0.9 14.8 2 16.2 2.7 17.4 4.6 17.3 6.8 15.8 9.3 12.9 13.2 0 24.9 15.8 24.8;46.8 4 44.9 25;35.7 13.9 56.2 14.3;77.6 6.7 78 5.2 79.4 2.4 80.5 1 82.5 0 86.7 0.5 88.7 2 89.8 3.2 91 5.2 91.2 7 90.1 9 87.5 12.6 74.8 24.5 90.4 24.9;111 10.6 131.4 10.3;110.3 17.7 130.8 17.3;164.8 0 153.1 0.1 150.7 10.7 151.9 9.9 155.6 8.8 159.4 8.6 162.9 9.4 165.1 11.4 165.8 14.9 165.3 17.6 163.6 21.3 160.9 23.7 157.3 24.6 154.1 24.2 151 22.9 150.3 21.8 149.4 19.9" },
  four: { w: 17, h: 24, d: "12.8 0.5 0 16.7 17.4 16.6;13.3 0 10.7 23.9" },
  area: { w: 139, h: 22, d: "0 13.5 1 12.8 2.7 11 4.5 8.8 7.3 4.4 9.5 0.3 9.8 13.9 9.4 11.5 8.2 9.4 6.7 8.4 4.3 7.5 2.7 7.7 1.9 8.3 1.9 9.3 2.9 10.2 4.5 11.4 6.8 13 8.8 14.1 12 14.4;11.4 10.3 12.6 8.6 13.3 7.6 13.6 9 15.9 8.7 16.7 9 16.8 10.2 15.9 12.3 15.6 13.3 16 14.3 16.6 14.3 18 13.4 18.9 12.3 20.5 10.2;23.6 12.4 24.6 11.3 24.9 10.8 25.2 9.9 25.1 9 24.6 8.5 24.3 8.2 23.3 8.4 22.9 9.3 22.9 11.4 23.3 13.2 24.2 14.4 25.2 14.5 26.4 13.5 27.2 12.4 28.9 10;35.9 10.2 35.6 9.1 34.6 8.3 33.5 7.8 32.2 8.1 31.3 8.8 30.3 10.5 30 12.2 30.5 13.8 31.9 14.3 33.6 13.8 35.3 12.8 36.2 11.4 37.5 7.8 36.6 11.6 36.3 13.8 36.6 14.2 37.2 13.8 38.6 12.8 39.6 12.1 41.3 10.5;53.5 8.1 52.3 8.4 51.4 9.1 51.1 9.3 50.5 10.2 50.4 11.4 50.8 12.9 51.7 14.1 52.8 14.4 54.1 13.7 55 12.7 56.1 10.9 56.4 9.4 55.9 8.3 54.4 8.1 53.4 9.1 53.1 10.4 53.5 11.3 54.8 11.5 57 11.4 58.7 11 59.7 10.8;61.1 10.5 63.6 6.8 64.7 4.8 65 3.8 65.5 2.2 65.5 1.1 65.1 0.3 64.2 0.5 63.8 1.5 62.5 6.8 60.3 13.1 58 18.2 57 20.4 56.8 21.6 57.5 21.8 59.1 20.8 60.2 18.8 61.1 13.1 61.8 14.2 63 14.4 64 13.6 64.3 12.5 65.5 10.1;79.9 9.4 78.8 8.1 77.2 7.8 75.7 8.3 74.5 9.2 74.2 9.6 73.9 10.5 74.2 11.4 74.8 12.7 75.9 13.8 76.8 14.3 77.8 13.8 78.4 12.3 79.9 7.8 79.5 10.7 79.9 12.7 80.8 13.8 81.5 14.3 82.5 13.8 82.8 13 83.8 10.5;97.5 9.2 97.5 8.9 97.1 8.4 96.1 8.2 95 8.5 94.4 8.8 93.5 10.2 93.2 11.8 93.6 13.6 94.8 14.4 96.8 14.2 99.1 12.4 100.8 10.2;103.7 4.4 103.5 4.8 103.8 4.9 103.6 4.5 102.8 4.9;101.8 10.3 102.9 7.3 101.1 11.4 100.7 13.2 101.3 14.4 102.1 14.5 103.9 13.5 104.9 12.3 106.5 10;108 11.1 109.7 8.8 110.4 7 110.3 8.1 112 8.2 112.3 9.2 112.1 11 111.4 13.1 111.7 13.5 112.7 13.7 113.7 13.4 115.1 12.8 115.6 12.6 116.7 11;123.1 8.7 122.7 8.4 122 8.2 120.8 8.5 119.9 9 119.6 9.2 119.2 10.1 119.1 11.3 119.5 13 120.4 14.2 122.1 14.5 124 13 125.5 10.5;126.4 10.9 128 8.9 130.2 5.4 131 3.7 131.5 1.5 131.3 0.3 130.4 0 128.9 0.9 128.2 2.3 127.7 4.7 127.3 9 127.6 12.9 128.3 13.7 128.9 14 130 13.6 130.4 12.9 131.5 10.7;134.2 13 135.7 11.9 136.4 10.9 136.8 9.4 136.4 8.4 135.5 8.1 134.7 8.4 133.6 9 133.2 9.9 133.6 11.5 134.4 12.8 135.7 13.7 136.8 14.1 137.8 13.7 138.1 13 139.4 10.6" },
  areaMath: { w: 96, h: 22, d: "9.1 1.2 0 21.7;10 0.8 15.7 20.8;4.4 14.4 13.7 14.1;25.9 9.5 42.9 10;26 14.9 42.7 15.1;61.4 7.6 56.2 20.7;65.4 8.1 66.2 14 67 18.7 67.9 21.2;54.1 10.4 56 8.6 58.8 8 71.2 8.3;76.6 8 75.7 21.8;77.1 13.8 78.4 10.6 80.2 8.5 81.9 7.6 84.5 7.9;88.9 3.8 89.1 2.8 89.9 1.2 90.3 0.4 91.3 0 93.5 0.4 94.6 1.3 95.3 1.9 96.1 2.8 96.3 3.7 95.8 4.8 94.4 6.8 87.5 13.4 95.9 13.7" },
};

function hand(name: keyof typeof HAND, x: number, y: number, k = 1): P[][] {
  return HAND[name].d.split(";").map((s) => {
    const n = s.split(" ").map(Number);
    const out: P[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) out.push(pt(x + n[i] * k, y + n[i + 1] * k));
    return out;
  });
}

// ---------------------------------------------------------------------------
// The Scene: elements plus a timeline of property changes.

type Value = string | number;
type Key = { t: number; v: Value; e: string };
type InkOptions = {
  colour?: string;
  width?: number;
  opacity?: number;
  speed?: number;
  dur?: number;
  parent?: Element;
  /** Straight segments (a clean shape) instead of a smoothed hand. */
  sharp?: boolean;
  closed?: boolean;
  /** Moves the pen along the stroke (default true). */
  pen?: boolean;
};

const DEFAULTS: Record<string, Value> = { opacity: 1, transform: "translate(0px, 0px)", strokeDashoffset: 0 };
const PEN_HOME = pt(440, 290);
let sceneCount = 0;

class Scene {
  readonly doc: Document;
  readonly defs: SVGDefsElement;
  readonly root: SVGGElement;
  private readonly uid = `iwg${++sceneCount}`;
  private ids = 0;
  private tracks = new Map<Element, Map<string, Key[]>>();
  private penKeys: Key[] = [{ t: 0, v: `translate(${PEN_HOME.x}px, ${PEN_HOME.y}px)`, e: "linear" }];
  private penSpans: [number, number][] = [];
  private pen: SVGGElement;
  private penButton: SVGRectElement;
  private penRing: SVGCircleElement;

  /** `minLoop`: the shortest loop; it grows to fit the script plus a pause on the result. */
  constructor(readonly svg: SVGSVGElement, private readonly minLoop = 0, penTint?: string) {
    this.doc = svg.ownerDocument;
    svg.replaceChildren();
    this.defs = this.el("defs", {}, svg);
    this.root = this.el("g", {}, svg);
    // The pen: tip at 0,0, body up and to the right as if held in a right hand.
    this.pen = this.el("g", { class: "iw-guide-pen" }, this.root);
    this.penRing = this.el("circle", { r: 11 }, this.pen, `fill:none;stroke:${INK_MUTED};stroke-width:1.2;stroke-dasharray:3 2`);
    this.set(this.penRing, "opacity", 0);
    const body = this.el("g", { transform: "rotate(32)" }, this.pen);
    this.el("ellipse", { cx: 7, cy: -20, rx: 3.5, ry: 22, transform: "rotate(-6 7 -20)" }, body, "fill:#000;opacity:.12");
    this.el("path", { d: "M0 0 L-2.3 -8 L2.3 -8 Z" }, body, `fill:${penTint ?? "#8e8e93"}`);
    this.el("rect", { x: -3.2, y: -50, width: 6.4, height: 43, rx: 3.2 }, body, `fill:${penTint ?? "#2c2c2e"};stroke:#fff;stroke-opacity:.7;stroke-width:.6`);
    this.el("rect", { x: -3.6, y: -31, width: 1.8, height: 9, rx: 0.9 }, body, "fill:#8e8e93");
    this.penButton = this.el("rect", { x: -4, y: -32, width: 2.6, height: 11, rx: 1.3 }, body, `fill:${ACCENT}`);
    this.set(this.penButton, "opacity", 0);
  }

  // Elements ---------------------------------------------------------------

  el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, parent: Element = this.root, style = ""): SVGElementTagNameMap[K] {
    const e = this.doc.createElementNS(NS, tag) as SVGElementTagNameMap[K];
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (style) e.setAttribute("style", style);
    parent.appendChild(e);
    return e;
  }

  g(parent: Element = this.root): SVGGElement {
    return this.el("g", {}, parent);
  }

  id(): string {
    return `${this.uid}-${++this.ids}`;
  }

  text(x: number, y: number, str: string, o: { size?: number; weight?: number; fill?: string; anchor?: string; family?: string; italic?: boolean; parent?: Element } = {}): SVGTextElement {
    const t = this.el(
      "text",
      { x, y, "text-anchor": o.anchor ?? "start" },
      o.parent ?? this.root,
      `font-family:${o.family ?? SANS};font-size:${o.size ?? 11}px;font-weight:${o.weight ?? 500};fill:${o.fill ?? INK};${o.italic ? "font-style:italic;" : ""}`,
    );
    t.textContent = str;
    return t;
  }

  /** A path that is simply there (no drawing). */
  path(d: string, style: string, parent: Element = this.root): SVGPathElement {
    return this.el("path", { d }, parent, `fill:none;stroke-linecap:round;stroke-linejoin:round;${style}`);
  }

  /** Rotation and scale happen about this point (viewBox units). */
  origin(el: SVGElement, p: P): void {
    el.style.transformBox = "view-box";
    el.style.transformOrigin = `${p.x}px ${p.y}px`;
  }

  // Timeline ---------------------------------------------------------------

  private keys(el: Element, prop: string): Key[] {
    let m = this.tracks.get(el);
    if (!m) this.tracks.set(el, (m = new Map()));
    let k = m.get(prop);
    if (!k) m.set(prop, (k = [{ t: 0, v: DEFAULTS[prop] ?? 0, e: "linear" }]));
    return k;
  }

  /** The value at the start of each loop. */
  set(el: Element, prop: string, v: Value): this {
    this.keys(el, prop)[0].v = v;
    return this;
  }

  /** Change `prop` to `v` over [at, at + dur]. Calls on one element go in time order. */
  to(el: Element, prop: string, at: number, dur: number, v: Value, easing = EASE): this {
    const k = this.keys(el, prop);
    k.push({ t: at, v: k[k.length - 1].v, e: easing }, { t: at + Math.max(dur, 1), v, e: "linear" });
    return this;
  }

  show(el: Element, at: number, dur = 260): this {
    if (!this.tracks.get(el)?.has("opacity")) this.set(el, "opacity", 0);
    return this.to(el, "opacity", at, dur, 1);
  }

  hide(el: Element, at: number, dur = 220): this {
    return this.to(el, "opacity", at, dur, 0);
  }

  /** Appear with a small settle, as the app's popovers do. */
  pop(el: SVGElement, at: number, centre: P, from = 0.94): this {
    this.origin(el, centre);
    this.set(el, "transform", `scale(${from})`);
    this.to(el, "transform", at, 320, "scale(1)", SETTLE);
    return this.show(el, at, 200);
  }

  // The pen ----------------------------------------------------------------

  private penAt(t: number, p: P, e = "linear"): void {
    this.penKeys.push({ t, v: `translate(${r1(p.x)}px, ${r1(p.y)}px)`, e });
  }

  private penLast(): Key {
    return this.penKeys[this.penKeys.length - 1];
  }

  /** The pen glides to `p`, arriving at `at + dur`. */
  penMove(p: P, at: number, dur = 360): number {
    const last = this.penLast();
    this.penKeys.push({ t: at, v: last.v, e: EASE });
    this.penAt(at + dur, p);
    this.penSpans.push([at, at + dur]);
    return at + dur;
  }

  /** The pen follows `pts` over [at, at + dur], gliding there first. */
  trace(pts: readonly P[], at: number, dur: number): void {
    const last = this.penLast();
    const from = Math.max(last.t, at - 320);
    this.penKeys.push({ t: from, v: last.v, e: EASE });
    const total = length(pts) || 1;
    const every = Math.max(1, Math.ceil(pts.length / 48));
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (i % every === 0 || i === pts.length - 1) this.penAt(at + (dur * s) / total, pts[i]);
    }
    this.penSpans.push([from, at + dur]);
  }

  /** A tap: the pen comes down on `p` and a ripple spreads. Returns when it is done. */
  tap(p: P, at: number): number {
    this.penMove(p, at - 380, 380);
    const ripple = this.el("circle", { cx: p.x, cy: p.y, r: 14 }, this.root, `fill:${ACCENT};fill-opacity:.25;stroke:${ACCENT};stroke-width:1.5`);
    this.origin(ripple, p);
    this.set(ripple, "opacity", 0).set(ripple, "transform", "scale(0.2)");
    this.to(ripple, "opacity", at, 60, 1, "linear").to(ripple, "opacity", at + 80, 420, 0);
    this.to(ripple, "transform", at, 480, "scale(1)", "cubic-bezier(.2,.7,.3,1)");
    this.penSpans.push([at, at + 200]);
    return at + 220;
  }

  sideButton(at: number, held: boolean): void {
    this.to(this.penButton, "opacity", at, 140, held ? 1 : 0);
  }

  eraserRing(at: number, on: boolean): void {
    this.to(this.penRing, "opacity", at, 140, on ? 1 : 0);
  }

  // Ink --------------------------------------------------------------------

  /** A stroke drawn progressively, with the pen on its tip. */
  ink(pts: readonly P[], at: number, o: InkOptions = {}): { path: SVGPathElement; end: number } {
    const dur = o.dur ?? Math.min(2600, Math.max(90, length(pts) / (o.speed ?? 0.3)));
    const d = o.sharp ? lines(pts, o.closed) : smooth(pts);
    const path = this.el(
      "path",
      { d, pathLength: 1 },
      o.parent ?? this.root,
      `fill:none;stroke:${o.colour ?? INK};stroke-width:${o.width ?? 2.2};stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1 2;${o.opacity !== undefined ? `stroke-opacity:${o.opacity};` : ""}`,
    );
    this.set(path, "strokeDashoffset", 1).to(path, "strokeDashoffset", at, dur, 0, "linear");
    this.set(path, "opacity", 0).to(path, "opacity", at, 1, 1, "linear");
    if (o.pen !== false) this.trace(pts, at, dur);
    return { path, end: at + dur };
  }

  /** Several strokes written in turn, lifting the pen between them. */
  write(strokes: readonly P[][], at: number, o: InkOptions = {}): { g: SVGGElement; paths: SVGPathElement[]; end: number } {
    const g = this.g(o.parent);
    const paths: SVGPathElement[] = [];
    let t = at;
    let prev: P | null = null;
    for (const s of strokes) {
      if (prev) t += 70 + Math.hypot(s[0].x - prev.x, s[0].y - prev.y) * 1.4;
      const r = this.ink(s, t, { speed: 0.26, ...o, parent: g });
      paths.push(r.path);
      t = r.end;
      prev = s[s.length - 1];
    }
    return { g, paths, end: t };
  }

  /** Strokes that are already on the page. */
  still(strokes: readonly P[][], style: string, parent: Element = this.root): { g: SVGGElement; paths: SVGPathElement[] } {
    const g = this.g(parent);
    return { g, paths: strokes.map((s) => this.path(smooth(s), style, g)) };
  }

  /** A rough stroke becomes a clean one, with a brief glow so the change is seen. */
  snap(rough: Element, clean: string, at: number, o: { width?: number; colour?: string; parent?: Element } = {}): SVGPathElement {
    const parent = o.parent ?? this.root;
    const glow = this.path(clean, `stroke:${ACCENT};stroke-width:${(o.width ?? 2.2) + 6};stroke-opacity:.3`, parent);
    this.set(glow, "opacity", 0).to(glow, "opacity", at, 120, 1).to(glow, "opacity", at + 260, 520, 0);
    const c = this.path(clean, `stroke:${o.colour ?? INK};stroke-width:${o.width ?? 2.2}`, parent);
    this.show(c, at, 160);
    this.hide(rough, at, 160);
    return c;
  }

  /** A lasso: a dashed accent loop revealed as the pen draws it. */
  lasso(pts: readonly P[], at: number): { g: SVGGElement; end: number } {
    const id = this.id();
    const mask = this.el("mask", { id, maskUnits: "userSpaceOnUse", x: -40, y: -40, width: 480, height: 320 }, this.defs);
    const r = this.ink(pts, at, { parent: mask, colour: "#fff", width: 9, speed: 0.55 });
    const g = this.g();
    this.path(smooth(pts), `stroke:${ACCENT};stroke-width:1.6;stroke-dasharray:5 4`, g).setAttribute("mask", `url(#${id})`);
    return { g, end: r.end };
  }

  /** Text typed in from left to right inside [x, x + w], with a caret. */
  typeIn(el: SVGTextElement, at: number, dur: number, box: { x: number; y: number; w: number; h: number }, chars: number): void {
    const id = this.id();
    const clip = this.el("clipPath", { id, clipPathUnits: "userSpaceOnUse" }, this.defs);
    const rect = this.el("rect", { x: box.x, y: box.y, width: box.w, height: box.h }, clip);
    this.origin(rect, pt(box.x, box.y));
    this.set(rect, "transform", "scaleX(0)").to(rect, "transform", at, dur, "scaleX(1)", `steps(${chars}, end)`);
    el.setAttribute("clip-path", `url(#${id})`);
    const caret = this.el("rect", { x: box.x, y: box.y + 2, width: 1.2, height: box.h - 4 }, el.parentElement ?? this.root, `fill:${ACCENT}`);
    this.set(caret, "opacity", 0).to(caret, "opacity", at, 1, 1);
    this.set(caret, "transform", "translate(0px, 0px)").to(caret, "transform", at, dur, `translate(${box.w}px, 0px)`, `steps(${chars}, end)`);
    this.to(caret, "opacity", at + dur + 700, 200, 0);
  }

  // App chrome drawn in the demo ------------------------------------------

  /** A dark rounded card with a soft shadow. */
  card(x: number, y: number, w: number, h: number, parent: Element = this.root): SVGGElement {
    const g = this.g(parent);
    this.el("rect", { x: x + 1, y: y + 3, width: w, height: h, rx: 12 }, g, "fill:#000;opacity:.16");
    this.el("rect", { x, y, width: w, height: h, rx: 12 }, g, `fill:${CHROME};stroke:${CHROME_LINE};stroke-width:1`);
    return g;
  }

  /** A text button; returns its centre. */
  button(parent: Element, x: number, y: number, label: string, o: { primary?: boolean; size?: number; w?: number } = {}): P {
    const size = o.size ?? 9.5;
    const w = o.w ?? label.length * size * 0.56 + 18;
    const h = size + 11;
    this.el("rect", { x, y, width: w, height: h, rx: h / 2 }, parent, o.primary ? `fill:${ACCENT}` : `fill:rgba(255,255,255,.1)`);
    this.text(x + w / 2, y + h / 2 + size * 0.36, label, { parent, size, weight: 600, anchor: "middle", fill: o.primary ? "#fff" : CHROME_TEXT });
    return pt(x + w / 2, y + h / 2);
  }

  /** The selection bar: a dark pill of text buttons centred on cx. */
  bar(cx: number, y: number, labels: readonly string[]): { g: SVGGElement; at: P[] } {
    const size = 9.5;
    const widths = labels.map((l) => l.length * size * 0.56 + 16);
    const total = widths.reduce((a, b) => a + b, 0) + 8;
    const g = this.g();
    this.el("rect", { x: cx - total / 2 + 1, y: y + 3, width: total, height: 26, rx: 13 }, g, "fill:#000;opacity:.16");
    this.el("rect", { x: cx - total / 2, y, width: total, height: 26, rx: 13 }, g, `fill:${CHROME};stroke:${CHROME_LINE}`);
    const at: P[] = [];
    let x = cx - total / 2 + 4;
    labels.forEach((l, i) => {
      at.push(pt(x + widths[i] / 2, y + 13));
      this.text(x + widths[i] / 2, y + 16.5, l, { parent: g, size, weight: 600, anchor: "middle", fill: CHROME_TEXT });
      if (i) this.el("line", { x1: x, y1: y + 7, x2: x, y2: y + 19 }, g, `stroke:${CHROME_LINE}`);
      x += widths[i];
    });
    return { g, at };
  }

  /** A small accent label on the page. */
  chip(x: number, y: number, label: string, anchor: "start" | "middle" | "end" = "middle"): SVGGElement {
    const w = label.length * 5.3 + 16;
    const left = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
    const g = this.g();
    this.el("rect", { x: left, y: y - 9, width: w, height: 18, rx: 9 }, g, `fill:${ACCENT_SOFT}`);
    this.text(left + w / 2, y + 3.3, label, { parent: g, size: 9.5, weight: 600, anchor: "middle", fill: ACCENT });
    return g;
  }

  /** Typeset maths: the host's typesetter if there is one, else serif SVG text. */
  maths(tex: string, centre: P, size: number, box: { w: number; h: number }, fallback: (g: SVGGElement) => void, parent: Element = this.root): SVGGElement {
    const g = this.g(parent);
    const typeset = typesetters.get(this.svg);
    const drawFallback = () => {
      g.replaceChildren();
      fallback(g);
    };
    if (!typeset) {
      drawFallback();
      return g;
    }
    const fo = this.el("foreignObject", { x: centre.x - box.w / 2, y: centre.y - box.h / 2, width: box.w, height: box.h }, g);
    const div = this.doc.createElement("div");
    div.className = "iw-guide-math";
    div.style.fontSize = `${size}px`;
    fo.appendChild(div);
    try {
      const done = typeset(tex, div);
      if (done && typeof done.then === "function") done.then(undefined, drawFallback);
    } catch {
      drawFallback();
    }
    return g;
  }

  // Running ----------------------------------------------------------------

  play(): () => void {
    // The loop fits the script, then holds the result before fading out.
    let last = 0;
    for (const props of this.tracks.values()) for (const keys of props.values()) for (const k of keys) last = Math.max(last, k.t);
    for (const k of this.penKeys) last = Math.max(last, k.t);
    for (const [, e] of this.penSpans) last = Math.max(last, e + 480);
    const loop = Math.max(this.minLoop, last + 2600);
    /** The frame shown with reduced motion: everything done, before the loop fades. */
    const end = loop - 700;
    this.set(this.root, "opacity", 0).to(this.root, "opacity", 0, 350, 1).to(this.root, "opacity", loop - 450, 400, 0);
    if (this.penSpans.length) {
      this.root.appendChild(this.pen); // on top of everything drawn since
      this.keys(this.pen, "transform").splice(0, Infinity, ...this.penKeys);
      const spans = [...this.penSpans].sort((a, b) => a[0] - b[0]);
      const merged: [number, number][] = [];
      for (const [s, e] of spans) {
        const m = merged[merged.length - 1];
        if (m && s <= m[1] + 900) m[1] = Math.max(m[1], e);
        else merged.push([s, e]);
      }
      this.set(this.pen, "opacity", 0);
      for (const [s, e] of merged) this.to(this.pen, "opacity", Math.max(0, s - 200), 200, 1).to(this.pen, "opacity", e + 220, 260, 0);
    } else this.pen.remove();

    const win = this.doc.defaultView;
    const still = win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const anims: Animation[] = [];
    for (const [el, props] of this.tracks)
      for (const [prop, keys] of props) {
        const ordered = keys.map((k, i) => ({ k, i })).sort((a, b) => a.k.t - b.k.t || a.i - b.i);
        const frames: Keyframe[] = ordered.map(({ k }) => ({ offset: Math.min(1, Math.max(0, k.t / loop)), easing: k.e, [prop]: k.v }));
        frames.push({ offset: 1, [prop]: ordered[ordered.length - 1].k.v });
        const a = el.animate(frames, { duration: loop, iterations: Infinity });
        if (still) {
          a.pause();
          a.currentTime = end;
        }
        anims.push(a);
      }
    return () => {
      for (const a of anims) a.cancel();
      this.svg.replaceChildren();
    };
  }
}

// ---------------------------------------------------------------------------
// Typeset maths without a typesetter: serif SVG text.

function serif(s: Scene, g: SVGGElement, x: number, y: number, str: string, size: number, o: { italic?: boolean; anchor?: string } = {}): SVGTextElement {
  return s.text(x, y, str, { parent: g, size, family: SERIF, weight: 400, italic: o.italic, anchor: o.anchor });
}

/** dy/dx = 3x², centred on c. */
function derivative(s: Scene, c: P, k: number): (g: SVGGElement) => void {
  return (g) => {
    // Numerator descenders and denominator ascenders clear the bar.
    const left = c.x - 1.9 * k;
    const fx = left + 0.6 * k;
    const axis = c.y;
    serif(s, g, fx, axis - 0.3 * k, "dy", k, { italic: true, anchor: "middle" });
    s.el("line", { x1: left, y1: axis, x2: left + 1.2 * k, y2: axis }, g, `stroke:${INK};stroke-width:${k * 0.045}`);
    serif(s, g, fx, axis + 0.92 * k, "dx", k, { italic: true, anchor: "middle" });
    const base = axis + 0.3 * k;
    serif(s, g, left + 1.45 * k, base, "=", k);
    serif(s, g, left + 2.3 * k, base, "3", k);
    serif(s, g, left + 2.82 * k, base, "x", k, { italic: true });
    serif(s, g, left + 3.34 * k, base - 0.42 * k, "2", k * 0.64);
  };
}

/** A = πr², centred on c. */
function circleArea(s: Scene, c: P, k: number): (g: SVGGElement) => void {
  return (g) => {
    const t = serif(s, g, c.x, c.y + 0.32 * k, "", k, { anchor: "middle" });
    const span = (str: string, style = "", dy = 0) => {
      const e = s.el("tspan", dy ? { dy } : {}, t, style);
      e.textContent = str;
    };
    span("A", "font-style:italic");
    span(" = π");
    span("r", "font-style:italic");
    span("2", `font-size:${k * 0.64}px`, -0.42 * k);
  };
}

// ---------------------------------------------------------------------------
// Small icons for the toolbars drawn in demos (centred on 0,0, about 14 units).

function icon(s: Scene, parent: Element, kind: "pen" | "highlighter" | "shapes" | "style" | "pages" | "add" | "insert" | "paper" | "more", c: P, colour = CHROME_TEXT): SVGGElement {
  const g = s.el("g", { transform: `translate(${c.x} ${c.y})` }, parent);
  const st = `stroke:${colour};stroke-width:1.4`;
  switch (kind) {
    case "pen":
      s.path("M-5 5 L3 -3 L5 -1 L-3 7 Z M-5 5 L-6 7 L-3 7", st, g);
      break;
    case "highlighter":
      s.path("M-5 6 L-5 2 L2 -5 L6 -1 L-1 6 Z", st, g);
      s.path("M-6 7 L-1 7", `stroke:${HILITE};stroke-width:2.4`, g);
      break;
    case "shapes":
      s.el("circle", { cx: -2.5, cy: -1, r: 4 }, g, `fill:none;${st}`);
      s.path("M3.5 -1 L7 3 L3.5 7 L0 3 Z", st, g);
      break;
    case "style":
      s.text(0, 4.5, "A", { parent: g, size: 13, weight: 700, anchor: "middle", fill: colour, family: SERIF });
      break;
    case "pages":
      for (const [x, y] of [[-6, -6], [1, -6], [-6, 1], [1, 1]]) s.el("rect", { x, y, width: 5, height: 5, rx: 1 }, g, `fill:none;${st}`);
      break;
    case "add":
      s.path("M-5 -7 H3 L6 -4 V7 H-5 Z M0.5 -2 V4 M-2.5 1 H3.5", st, g);
      break;
    case "insert":
      s.el("rect", { x: -6, y: -6, width: 12, height: 12, rx: 2.5 }, g, `fill:none;${st}`);
      s.path("M0 -3 V3 M-3 0 H3", st, g);
      break;
    case "paper":
      s.path("M-6 -3 H6 M-6 3 H6", st, g);
      s.el("circle", { cx: 2, cy: -3, r: 1.8 }, g, `fill:${CHROME};${st}`);
      s.el("circle", { cx: -2, cy: 3, r: 1.8 }, g, `fill:${CHROME};${st}`);
      break;
    case "more":
      for (const x of [-4.5, 0, 4.5]) s.el("circle", { cx: x, cy: 0, r: 1.2 }, g, `fill:${colour}`);
      break;
  }
  return g;
}

/** A dark toolbar pill with icons; returns the icon centres. */
function toolbar(s: Scene, x: number, y: number, kinds: Parameters<typeof icon>[2][], gap = 26): { g: SVGGElement; at: P[] } {
  const g = s.g();
  const w = kinds.length * gap + 8;
  s.el("rect", { x: x + 1, y: y + 3, width: w, height: 28, rx: 14 }, g, "fill:#000;opacity:.14");
  s.el("rect", { x, y, width: w, height: 28, rx: 14 }, g, `fill:${CHROME};stroke:${CHROME_LINE}`);
  const at = kinds.map((k, i) => pt(x + 4 + gap * i + gap / 2, y + 14));
  kinds.forEach((k, i) => icon(s, g, k, at[i]));
  return { g, at };
}

/** An accent "on" state behind a toolbar icon. */
function selected(s: Scene, parent: Element, c: P, at: number, r = 11): SVGCircleElement {
  const ring = s.el("circle", { cx: c.x, cy: c.y, r }, parent, `fill:color-mix(in srgb, var(--iw-guide-accent, #7c5cff) 45%, transparent)`);
  parent.insertBefore(ring, parent.children[2] ?? null);
  if (at > 0) s.show(ring, at, 160);
  return ring;
}

/** The selection's text-measured highlight, or an estimate if layout is not ready. */
function substringBox(t: SVGTextElement, start: number, count: number, size: number): { x: number; w: number } {
  try {
    const x = t.getStartPositionOfChar(start).x;
    const w = t.getSubStringLength(start, count);
    if (w > 0) return { x, w };
  } catch {
    // not laid out yet
  }
  const x0 = Number(t.getAttribute("x"));
  return { x: x0 + start * size * 0.55, w: count * size * 0.55 };
}

// ---------------------------------------------------------------------------
// The lessons. Coordinates are in the 400 × 240 viewBox.

function demoLatex(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const ink = s.write(hand("deriv", 131, 24), 500);
  let t = ink.end + 300;
  const lasso = s.lasso(wobble(arc(200, 56, 98, 50, -2.3, -2.3 + 2 * Math.PI + 0.3, 64), 11, 2.2, 0.3), t);
  t = lasso.end + 150;
  const bar = s.bar(200, 116, ["To LaTeX", "To text", "Link", "Duplicate"]);
  s.pop(bar.g, t, pt(200, 128));
  t = s.tap(bar.at[0], t + 650);
  s.hide(bar.g, t + 100).hide(lasso.g, t + 100);

  // The LaTeX card: editable source, live preview, two ways out.
  const card = s.card(70, 106, 260, 124);
  s.text(84, 124, "LaTeX", { parent: card, size: 9, weight: 600, fill: CHROME_MUTED });
  s.el("rect", { x: 82, y: 130, width: 236, height: 22, rx: 6 }, card, `fill:rgba(255,255,255,.07);stroke:${CHROME_LINE}`);
  const src = s.text(90, 145, "\\frac{dy}{dx} = 3x^2", { parent: card, size: 11, family: MONO, fill: CHROME_TEXT, weight: 400 });
  const preview = s.g(card);
  s.el("rect", { x: 82, y: 158, width: 236, height: 38, rx: 6 }, preview, "fill:#fffdf8");
  const pv = s.g(preview);
  pv.style.setProperty("--iw-guide-ink", "#1e1e1e");
  s.maths("\\frac{dy}{dx} = 3x^2", pt(200, 176), 13, { w: 230, h: 36 }, derivative(s, pt(200, 175), 13), pv);
  const place = s.button(card, 82, 203, "Place on page", { primary: true, w: 112 });
  s.button(card, 202, 203, "Insert into note", { w: 116 });
  s.pop(card, t + 150, pt(200, 168));
  s.typeIn(src, t + 450, 900, { x: 88, y: 132, w: 228, h: 18 }, 20);
  s.show(preview, t + 1450, 300);
  t = s.tap(place, t + 2700);
  s.hide(card, t + 150);

  // Ink out, typeset maths in, in the same place.
  s.hide(ink.g, t + 200, 280);
  const typeset = s.maths("\\frac{dy}{dx} = 3x^2", pt(200, 58), 30, { w: 220, h: 80 }, derivative(s, pt(200, 54), 30));
  s.pop(typeset, t + 320, pt(200, 56), 0.9);
  const chip = s.chip(200, 128, "Stored as LaTeX · undo brings the ink back");
  s.show(chip, t + 900);
  return s.play();
}

function demoText(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const ink = s.write(hand("chain", 95, 34), 500, { width: 1.9 });
  let t = ink.end + 300;
  const lasso = s.lasso(wobble(arc(200, 42, 124, 28, -2.6, -2.6 + 2 * Math.PI + 0.3, 64), 5, 2, 0.3), t);
  t = lasso.end + 150;
  const bar = s.bar(200, 82, ["To text", "To LaTeX", "Link", "Duplicate"]);
  s.pop(bar.g, t, pt(200, 94));
  t = s.tap(bar.at[0], t + 650);
  s.hide(bar.g, t + 100).hide(lasso.g, t + 100);

  const card = s.card(80, 76, 240, 92);
  s.text(94, 94, "Text", { parent: card, size: 9, weight: 600, fill: CHROME_MUTED });
  s.el("rect", { x: 92, y: 100, width: 216, height: 24, rx: 6 }, card, `fill:rgba(255,255,255,.07);stroke:${CHROME_LINE}`);
  const words = s.text(100, 116, "Revise the chain rule", { parent: card, size: 11.5, fill: CHROME_TEXT });
  const insert = s.button(card, 92, 136, "Insert into note", { primary: true, w: 216 });
  s.pop(card, t + 150, pt(200, 122));
  s.typeIn(words, t + 450, 800, { x: 98, y: 103, w: 208, h: 18 }, 21);
  t = s.tap(insert, t + 2000);
  s.hide(card, t + 120);

  // The note's Markdown, and search finding the words.
  const note = s.card(60, 80, 280, 148);
  s.el("rect", { x: 72, y: 92, width: 256, height: 26, rx: 13 }, note, `fill:rgba(255,255,255,.08)`);
  s.el("circle", { cx: 87, cy: 104, r: 4.5 }, note, `fill:none;stroke:${CHROME_MUTED};stroke-width:1.5`);
  s.path("M90.5 107.5 L94 111", `stroke:${CHROME_MUTED};stroke-width:1.5`, note);
  const query = s.text(101, 109, "chain", { parent: note, size: 11, fill: CHROME_TEXT });
  const found = s.text(316, 109, "1 match", { parent: note, size: 9, fill: ACCENT, anchor: "end", weight: 600 });
  s.text(74, 136, "Note text", { parent: note, size: 9, weight: 600, fill: CHROME_MUTED });
  s.text(74, 156, "# Calculus", { parent: note, size: 11, fill: CHROME_MUTED, family: MONO });
  const mark = s.el("rect", { x: 0, y: 166, width: 0, height: 18, rx: 4 }, note, `fill:${ACCENT};fill-opacity:.35`);
  const line = s.text(74, 179, "Revise the chain rule", { parent: note, size: 11, fill: CHROME_TEXT, family: MONO });
  s.text(74, 201, "Searchable like any typed note.", { parent: note, size: 9.5, fill: CHROME_MUTED });
  s.pop(note, t + 250, pt(200, 154));
  const lineIn = s.g(note);
  lineIn.appendChild(line);
  s.show(lineIn, t + 450, 300);
  s.typeIn(query, t + 1000, 500, { x: 99, y: 96, w: 60, h: 16 }, 5);
  s.show(found, t + 1650).show(mark, t + 1650);
  const box = substringBox(line, 11, 5, 11);
  mark.setAttribute("x", String(box.x - 2));
  mark.setAttribute("width", String(box.w + 4));
  return s.play();
}

function demoGraphs(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const bar = toolbar(s, 284, 8, ["pen", "highlighter", "style", "shapes"]);
  selected(s, bar.g, bar.at[0], 0);
  let t = s.tap(bar.at[3], 700);
  selected(s, bar.g, bar.at[3], t - 200);
  const tip = s.chip(392, 50, "Auto-fix shapes: on", "end");
  s.show(tip, t - 100).hide(tip, t + 1500);

  // Axes as arrows: they snap straight.
  const yAxis = arrow(pt(72, 218), pt(72, 26));
  const xAxis = arrow(pt(48, 196), pt(378, 196));
  const roughAxis = (a: { shaft: P[]; head: P[] }, seed: number) => ({ shaft: wobble(resample(a.shaft, 4), seed, 1.8, 0.5), head: wobble(a.head, seed + 1, 1.2, 0.3) });
  for (const [a, seed] of [[yAxis, 3], [xAxis, 8]] as const) {
    const r = roughAxis(a, seed);
    const shaft = s.ink(r.shaft, t + 200, { speed: 0.45 });
    const head = s.ink(r.head, shaft.end + 160, { speed: 0.2 });
    const roughG = s.g();
    roughG.append(shaft.path, head.path);
    s.snap(roughG, `${lines(a.shaft)} ${lines(a.head)}`, head.end + 220);
    t = head.end + 400;
  }

  // A shaky parabola becomes a smooth spline through the same shape.
  const parab = (u: number) => pt(215 + 85 * u, 176 - 118 * u * u);
  const clean = Array.from({ length: 41 }, (_, i) => parab(-1 + i / 20));
  const shaky = wobble(clean, 21, 2.2, 1.8);
  const curve = s.ink(shaky, t + 200, { speed: 0.16 });
  s.snap(curve.path, smooth(clean), curve.end + 300);
  const spline = s.chip(330, 92, "Smooth spline", "start");
  s.show(spline, curve.end + 500);

  // Labels are small, so they stay as written.
  const y = s.write([[pt(84, 30), pt(88, 37), pt(91, 40)], [pt(95, 30), pt(89, 44), pt(85, 50)]], curve.end + 1100, { width: 1.8 });
  const x = s.write([[pt(360, 206), pt(370, 218)], [pt(370, 206), pt(360, 218)]], y.end + 200, { width: 1.8 });
  const small = s.chip(318, 226, "Letters stay as written", "end");
  s.show(small, x.end + 200);
  return s.play();
}

function demoShapes(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const cells: { name: string; c: P; rough: P[][]; clean: string }[] = [];
  const add = (name: string, c: P, rough: P[][], clean: string) => cells.push({ name, c, rough, clean });
  {
    const c = pt(80, 64);
    add("Circle", c, [wobble(arc(c.x, c.y, 30, 29, -2, -2 + 2 * Math.PI + 0.35), 2, 2.4, 0.4)], smooth(arc(c.x, c.y, 30, 30, 0, 2 * Math.PI, 64)) + "Z");
  }
  {
    const c = pt(200, 64);
    const tri = [pt(c.x - 30, c.y - 30), pt(c.x - 30, c.y + 28), pt(c.x + 32, c.y + 28)];
    add("Right triangle", c, [wobble(closedPoly(tri), 4, 2, 0.4)], `${lines(tri, true)} M${c.x - 30} ${c.y + 20} h8 v8`);
  }
  {
    const c = pt(320, 66);
    const st = star(c.x, c.y, 33, 14);
    add("Star", c, [wobble(closedPoly(st), 6, 1.6, 0.4)], lines(st, true));
  }
  {
    const c = pt(80, 168);
    add("Heart", c, [wobble(heart(c.x, c.y - 2, 1.75), 9, 1.8, 0.4)], smooth(heart(c.x, c.y - 2, 1.75)));
  }
  {
    const c = pt(200, 166);
    const hex = regular(c.x, c.y, 31, 6, 0);
    add("Hexagon", c, [wobble(closedPoly(hex), 12, 1.8, 0.4)], lines(hex, true));
  }
  {
    const c = pt(320, 178);
    const a = arc(c.x, c.y, 34, 34, Math.PI * 1.08, Math.PI * 1.92, 40);
    const end = a[a.length - 1];
    const ang = Math.atan2(end.y - a[a.length - 2].y, end.x - a[a.length - 2].x);
    const barb = (k: number) => pt(end.x - 9 * Math.cos(ang + k * 0.5), end.y - 9 * Math.sin(ang + k * 0.5));
    const head = [barb(1), end, barb(-1)];
    add("Curved arrow", c, [wobble(a, 14, 1.6, 0.4), wobble(head, 15, 0.9, 0.3)], `${smooth(a)} ${lines(head)}`);
  }
  let t = 450;
  for (const cell of cells) {
    const w = s.write(cell.rough, t, { speed: 0.34 });
    s.snap(w.g, cell.clean, w.end + 200);
    const label = s.text(cell.c.x, cell.c.y < 120 ? 114 : 222, cell.name, { size: 10, weight: 600, anchor: "middle", fill: INK_MUTED });
    s.show(label, w.end + 300);
    t = w.end + 650;
  }
  return s.play();
}

function demoFill(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const c = pt(200, 132),
    r = 82;
  const fills = s.g(); // under the ink
  const circle = s.ink(wobble(arc(c.x, c.y, r, r - 2, -1.9, -1.9 + 2 * Math.PI + 0.3), 7, 2.4, 0.4), 450, { speed: 0.42 });
  s.snap(circle.path, smooth(arc(c.x, c.y, r, r, 0, 2 * Math.PI, 72)) + "Z", circle.end + 200);
  const cut = s.ink(wobble([pt(c.x - r - 4, c.y + 2), pt(c.x + r + 5, c.y - 1)], 9, 1.6, 0.5), circle.end + 650, { speed: 0.4 });
  s.snap(cut.path, lines([pt(c.x - r, c.y), pt(c.x + r, c.y)]), cut.end + 200);
  let t = cut.end + 700;

  const tool = s.g();
  const pill = s.card(12, 10, 150, 26, tool);
  void pill;
  s.el("rect", { x: 22, y: 19, width: 10, height: 10, rx: 3 }, tool, `fill:${HILITE}`);
  const mode1 = s.text(40, 27.5, "Highlighter", { parent: tool, size: 10, weight: 600, fill: CHROME_TEXT });
  const mode2 = s.text(40, 27.5, "Highlighter · Freehand", { parent: tool, size: 10, weight: 600, fill: CHROME_TEXT });
  s.pop(tool, t, pt(80, 23));
  s.set(mode2, "opacity", 0);

  // One tap floods the upper half.
  const id = s.id();
  const clip = s.el("clipPath", { id, clipPathUnits: "userSpaceOnUse" }, s.defs);
  s.el("path", { d: `M${c.x - r} ${c.y} A${r} ${r} 0 0 1 ${c.x + r} ${c.y} Z` }, clip);
  const half = s.g(fills);
  half.setAttribute("clip-path", `url(#${id})`);
  const tapAt = pt(c.x - 10, c.y - 40);
  const flood = s.el("circle", { cx: tapAt.x, cy: tapAt.y, r: 130 }, half, `fill:${HILITE};fill-opacity:.55`);
  s.origin(flood, tapAt);
  s.set(flood, "transform", "scale(0)");
  t = s.tap(tapAt, t + 900);
  s.to(flood, "transform", t - 200, 650, "scale(1)", "cubic-bezier(.3,.7,.3,1)");
  const tapChip = s.chip(c.x, c.y - r - 12, "One tap fills the region");
  s.show(tapChip, t + 200).hide(tapChip, t + 1800);

  // Freehand shading in the lower half.
  s.hide(mode1, t + 1200, 160).show(mode2, t + 1250, 160);
  const zig: P[] = [];
  for (let i = 0; i <= 12; i++) {
    const x = c.x - 64 + i * 10.7;
    const yMax = c.y + Math.sqrt(Math.max(0, r * r - (x - c.x) ** 2)) - 10;
    zig.push(pt(x, i % 2 ? Math.min(yMax, c.y + 74) : c.y + 9));
  }
  const shade = s.ink(wobble(zig, 31, 1.2, 0.6), t + 1700, { colour: PINK, width: 8, opacity: 0.38, speed: 0.55, parent: fills });
  const shadeChip = s.chip(c.x, c.y + r + 14, "Or shade by hand");
  s.show(shadeChip, shade.end + 100);
  return s.play();
}

function demoStyle(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const strokes = hand("keyIdea", 150, 26);
  const band = s.path("M146 46 L292 46", `stroke:${HILITE};stroke-width:20;stroke-opacity:.5;stroke-linecap:butt`);
  const bandNew = s.path("M146 46 L292 46", `stroke:${GREEN};stroke-width:20;stroke-opacity:.45;stroke-linecap:butt`);
  s.set(bandNew, "opacity", 0);
  const before = s.still(strokes, `stroke:${INK};stroke-width:1.7`);
  const after = s.still(strokes, `stroke:${BLUE};stroke-width:3.2`);

  const bar = toolbar(s, 284, 196, ["pen", "highlighter", "style", "shapes"]);
  const penOn = selected(s, bar.g, bar.at[0], 0);
  let t = s.tap(bar.at[2], 800);
  selected(s, bar.g, bar.at[2], t - 200);
  s.hide(penOn, t - 200, 160);

  // The Change style card.
  const card = s.card(14, 96, 176, 132);
  s.text(28, 115, "Change style", { parent: card, size: 10.5, weight: 700, fill: CHROME_TEXT });
  const rows = [["Pen", 136], ["Width", 160], ["Line", 184], ["Colour", 208]] as const;
  for (const [label, y] of rows) s.text(28, y + 3.5, label, { parent: card, size: 9, fill: CHROME_MUTED });
  ["Fountain", "Ballpoint", "Marker"].forEach((n, i) => {
    s.el("rect", { x: 72 + i * 38, y: 128, width: 34, height: 16, rx: 8 }, card, i === 1 ? `fill:${ACCENT}` : "fill:rgba(255,255,255,.1)");
    s.text(89 + i * 38, 139, n, { parent: card, size: 6.8, weight: 600, anchor: "middle", fill: CHROME_TEXT });
  });
  s.path("M74 160 L176 160", `stroke:rgba(255,255,255,.25);stroke-width:3`, card);
  const fill = s.path("M74 160 L100 160", `stroke:${ACCENT};stroke-width:3`, card);
  const knob = s.el("circle", { cx: 100, cy: 160, r: 6 }, card, "fill:#fff");
  s.path("M74 184 L118 184", `stroke:${CHROME_TEXT};stroke-width:2`, card);
  s.path("M130 184 L176 184", `stroke:${CHROME_MUTED};stroke-width:2;stroke-dasharray:5 4`, card);
  const swatches = ["#1e1e1e", BLUE, "#ff453a", GREEN, "#ff9f0a"].map((col, i) => {
    const p = pt(80 + i * 22, 208);
    s.el("circle", { cx: p.x, cy: p.y, r: 7 }, card, `fill:${col};stroke:rgba(255,255,255,.5);stroke-width:${i === 0 ? 2 : 0.8}`);
    return p;
  });
  const ring = s.el("circle", { cx: swatches[1].x, cy: swatches[1].y, r: 9.5 }, card, `fill:none;stroke:#fff;stroke-width:1.6`);
  s.set(ring, "opacity", 0);
  s.pop(card, t + 100, pt(102, 162));
  t = s.tap(swatches[1], t + 900);
  s.show(ring, t - 200, 120);
  // Drag the width knob.
  s.penMove(pt(100, 160), t + 200, 320);
  s.trace([pt(100, 160), pt(140, 160)], t + 560, 420);
  s.origin(knob, pt(100, 160));
  s.to(knob, "transform", t + 560, 420, "translate(40px, 0px)", "linear");
  s.origin(fill, pt(74, 160));
  s.set(fill, "transform", "scaleX(1)").to(fill, "transform", t + 560, 420, "scaleX(2.54)", "linear");
  t += 1250;
  s.hide(card, t, 200);

  // Swipe across the ink: each stroke takes the new look as the pen passes.
  const swipe = wobble([pt(138, 40), pt(304, 34)], 41, 2, 0.4);
  const trail = s.ink(swipe, t + 450, { colour: ACCENT, width: 26, opacity: 0.16, speed: 0.16 });
  s.hide(trail.path, trail.end + 150, 400);
  const x0 = 138,
    x1 = 304,
    t0 = t + 450,
    dt = trail.end - t0;
  const when = (x: number) => t0 + (dt * Math.min(1, Math.max(0, (x - x0) / (x1 - x0))));
  strokes.forEach((st, i) => {
    const minX = Math.min(...st.map((p) => p.x));
    s.hide(before.paths[i], when(minX), 120);
    s.set(after.paths[i], "opacity", 0).show(after.paths[i], when(minX), 160);
  });
  s.hide(band, when(146), 120).show(bandNew, when(146), 160);
  const chip = s.chip(220, 84, "Highlights take only the colour");
  s.show(chip, trail.end + 300);
  return s.play();
}

function demoRepeat(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const c0 = pt(64, 168);
  const D = pt(54, -17);
  const turn = 18;
  const triangle = (parent: Element) => s.path(lines([pt(c0.x, c0.y - 25), pt(c0.x + 22, c0.y + 13), pt(c0.x - 22, c0.y + 13)], true), `stroke:${INK};stroke-width:2.4;fill:${ACCENT_SOFT}`, parent);
  const place = (k: number, extra = pt(0, 0)) => `translate(${r1(k * D.x + extra.x)}px, ${r1(k * D.y + extra.y)}px) rotate(${k * turn}deg)`;
  const centre = (k: number) => pt(c0.x + k * D.x, c0.y + k * D.y);

  triangle(s.root);
  const copies: SVGGElement[] = [];
  for (let k = 1; k <= 5; k++) {
    const g = s.g();
    triangle(g);
    s.origin(g, c0);
    s.set(g, "opacity", 0);
    copies.push(g);
  }
  // The selection frame with its rotate handle.
  const sel = s.g();
  s.el("rect", { x: c0.x - 30, y: c0.y - 33, width: 60, height: 54, rx: 4 }, sel, `fill:none;stroke:${ACCENT};stroke-width:1.3;stroke-dasharray:4 3`);
  s.path(`M${c0.x} ${c0.y - 33} L${c0.x} ${c0.y - 45}`, `stroke:${ACCENT};stroke-width:1.3`, sel);
  s.el("circle", { cx: c0.x, cy: c0.y - 49, r: 4.5 }, sel, `fill:${PAPER};stroke:${ACCENT};stroke-width:1.5`);
  s.origin(sel, c0);
  s.set(sel, "opacity", 0);

  let t = 500;
  const lasso = s.lasso(wobble(arc(c0.x, c0.y - 4, 40, 40, -2, -2 + 2 * Math.PI + 0.3, 48), 17, 2, 0.3), t);
  t = lasso.end + 150;
  s.hide(lasso.g, t, 180).show(sel, t, 180);
  const bar = s.bar(200, 12, ["Duplicate", "Change style", "Delete"]);
  s.pop(bar.g, t, pt(200, 25));

  // First copy: duplicate, then move it and turn it by hand.
  t = s.tap(bar.at[0], t + 700);
  const first = copies[0];
  s.set(first, "transform", "translate(10px, 10px)");
  s.show(first, t - 150, 160);
  s.set(sel, "transform", "translate(0px, 0px)").to(sel, "transform", t - 150, 1, "translate(10px, 10px)");
  const start = pt(c0.x + 10, c0.y + 10);
  s.penMove(start, t + 200, 360);
  const drag = [start, pt(start.x + 20, start.y - 14), pt(centre(1).x, centre(1).y)];
  s.trace(drag, t + 620, 640);
  s.to(first, "transform", t + 620, 640, `translate(${D.x}px, ${D.y}px)`, "ease-in-out");
  s.to(sel, "transform", t + 620, 640, `translate(${D.x}px, ${D.y}px)`, "ease-in-out");
  t += 1400;
  const handle = (a: number) => pt(centre(1).x + 49 * Math.sin(a), centre(1).y - 49 * Math.cos(a));
  s.penMove(handle(0), t, 340);
  const swing = Array.from({ length: 10 }, (_, i) => handle(((turn * Math.PI) / 180) * (i / 9)));
  s.trace(swing, t + 380, 520);
  s.to(first, "transform", t + 380, 520, place(1), "ease-in-out");
  s.to(sel, "transform", t + 380, 520, place(1), "ease-in-out");
  t += 1200;

  // Each tap repeats the same move and turn.
  for (let k = 2; k <= 5; k++) {
    t = s.tap(bar.at[0], t + 300);
    const g = copies[k - 1];
    s.set(g, "transform", place(k - 1));
    s.show(g, t - 200, 140);
    s.to(g, "transform", t - 200, 380, place(k), SETTLE);
    s.to(sel, "transform", t - 200, 380, place(k), SETTLE);
    t += 250;
  }
  s.hide(sel, t + 600).hide(bar.g, t + 600);
  const chip = s.chip(392, 226, "Each tap repeats the move and turn", "end");
  s.show(chip, t + 700);
  return s.play();
}

function demoSideButton(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  const origin = pt(117, 92);
  const strokes = hand("sumWrong", origin.x, origin.y);
  const sum = s.write(strokes, 500);
  const five = sum.paths.filter((_, i) => Math.min(...strokes[i].map((p) => p.x)) > origin.x + 140);
  const fiveX = origin.x + 152,
    fiveY = origin.y + 12;
  let t = sum.end + 500;

  const held = s.chip(200, 40, "Hold the side button: eraser");
  const free = s.chip(200, 40, "Lift the pen: back to writing");
  s.set(free, "opacity", 0);
  s.penMove(pt(fiveX - 14, fiveY - 16), t, 400);
  t += 450;
  s.sideButton(t, true);
  s.eraserRing(t, true);
  s.show(held, t);
  const scrub: P[] = [];
  for (let i = 0; i <= 8; i++) scrub.push(pt(fiveX - 12 + (i % 2) * 26, fiveY - 16 + i * 4.4));
  s.trace(scrub, t + 250, 1100);
  five.forEach((p, i) => s.hide(p, t + 450 + i * 300, 260));
  t += 1550;
  s.sideButton(t, false);
  s.eraserRing(t, false);
  s.hide(held, t).show(free, t + 150);
  const four = s.write(hand("four", fiveX - 8, origin.y + 1), t + 500);
  const tick = s.chip(fiveX + 4, origin.y + 50, "No tool switch", "middle");
  s.show(tick, four.end + 300);
  return s.play();
}

function demoPages(svg: SVGSVGElement): () => void {
  const s = new Scene(svg);
  // The desk runs past the viewBox to the stage's edges.
  s.el("rect", { x: -400, y: -240, width: 1200, height: 720 }, s.root, `fill:${DESK}`);
  // Paper patterns.
  const dots = s.id(),
    grid = s.id();
  const dp = s.el("pattern", { id: dots, width: 10, height: 10, patternUnits: "userSpaceOnUse" }, s.defs);
  s.el("circle", { cx: 5, cy: 5, r: 0.8 }, dp, `fill:${INK};fill-opacity:.25`);
  const gp = s.el("pattern", { id: grid, width: 10, height: 10, patternUnits: "userSpaceOnUse" }, s.defs);
  s.path("M10 0 L0 0 L0 10", `stroke:${INK};stroke-opacity:.16;stroke-width:.6`, gp);

  // The viewport and its pages.
  const view = s.id();
  const vc = s.el("clipPath", { id: view, clipPathUnits: "userSpaceOnUse" }, s.defs);
  s.el("rect", { x: 0, y: 62, width: 400, height: 178 }, vc);
  const port = s.g();
  port.setAttribute("clip-path", `url(#${view})`);
  const pages = s.g(port);
  const W = 120,
    H = 154,
    X = 140,
    Y0 = 74,
    STEP = 166;
  const pageAt = (k: number) => {
    const g = s.g(pages);
    s.el("rect", { x: X + 1, y: Y0 + k * STEP + 2, width: W, height: H, rx: 3 }, g, "fill:#000;opacity:.12");
    s.el("rect", { x: X, y: Y0 + k * STEP, width: W, height: H, rx: 3 }, g, `fill:${PAPER}`);
    return g;
  };
  const p1 = pageAt(0);
  s.el("rect", { x: X, y: Y0, width: W, height: H, rx: 3 }, p1, `fill:url(#${dots})`);
  s.still(hand("area", X + 14, Y0 + 18, 0.62), `stroke:${INK};stroke-width:1.2`, p1);
  s.still(hand("areaMath", X + 24, Y0 + 46, 0.7), `stroke:${INK};stroke-width:1.3`, p1);
  const p2 = pageAt(1);
  s.el("rect", { x: X, y: Y0 + STEP, width: W, height: H, rx: 3 }, p2, `fill:url(#${dots})`);
  const p3 = pageAt(2);
  const mint = s.el("rect", { x: X, y: Y0 + 2 * STEP, width: W, height: H, rx: 3 }, p3, `fill:color-mix(in srgb, ${GREEN} 16%, var(--iw-guide-paper, #fffdf8))`);
  const p3dots = s.el("rect", { x: X, y: Y0 + 2 * STEP, width: W, height: H, rx: 3 }, p3, `fill:url(#${dots})`);
  const p3grid = s.el("rect", { x: X, y: Y0 + 2 * STEP, width: W, height: H, rx: 3 }, p3, `fill:url(#${grid})`);
  s.set(mint, "opacity", 0).set(p3grid, "opacity", 0).set(p2, "opacity", 0).set(p3, "opacity", 0);

  // The pull-to-add ring below the last page.
  const ringC = pt(X + W / 2, Y0 + STEP + H + 30);
  const ringG = s.g(pages);
  s.el("circle", { cx: ringC.x, cy: ringC.y, r: 11 }, ringG, `fill:none;stroke:${INK};stroke-opacity:.2;stroke-width:2.5`);
  const ring = s.el("circle", { cx: ringC.x, cy: ringC.y, r: 11, pathLength: 1, transform: `rotate(-90 ${ringC.x} ${ringC.y})` }, ringG, `fill:none;stroke:${ACCENT};stroke-width:2.5;stroke-dasharray:1 2;stroke-linecap:round`);
  s.path(`M${ringC.x - 4} ${ringC.y} H${ringC.x + 4} M${ringC.x} ${ringC.y - 4} V${ringC.y + 4}`, `stroke:${ACCENT};stroke-width:1.6`, ringG);
  s.set(ringG, "opacity", 0).set(ring, "strokeDashoffset", 1);

  // Page bar and pen strip.
  const pb = s.g();
  s.el("rect", { x: 86, y: 6, width: 228, height: 28, rx: 14 }, pb, `fill:${CHROME};stroke:${CHROME_LINE}`);
  const counters = ["1 / 1", "2 / 2", "3 / 3"].map((n, i) => {
    const c = s.text(118, 24, n, { parent: pb, size: 10.5, weight: 700, anchor: "middle", fill: CHROME_TEXT });
    s.origin(c, pt(118, 20));
    if (i) s.set(c, "opacity", 0);
    return c;
  });
  const kinds = ["pages", "add", "insert", "paper", "more"] as const;
  const at = kinds.map((k, i) => {
    const c = pt(162 + i * 33, 20);
    icon(s, pb, k, c);
    return c;
  });
  const strip = s.g();
  s.el("rect", { x: 122, y: 38, width: 156, height: 22, rx: 11 }, strip, `fill:${CHROME};stroke:${CHROME_LINE}`);
  ["pen", "highlighter", "style", "shapes"].forEach((k, i) => icon(s, strip, k as "pen", pt(146 + i * 36, 49), CHROME_MUTED));
  const count = (from: number, to: number, when: number) => {
    s.hide(counters[from], when, 120).show(counters[to], when + 60, 120);
    s.set(counters[to], "transform", "scale(1)").to(counters[to], "transform", when + 60, 160, "scale(1.35)").to(counters[to], "transform", when + 240, 260, "scale(1)");
  };

  // 1. Add page: a new page, and the view glides to it.
  let t = s.tap(at[1], 900);
  s.show(p2, t - 150, 200);
  count(0, 1, t);
  s.to(pages, "transform", t, 460, `translate(0px, ${-STEP}px)`);
  t += 1100;

  // 2. Pull past the last page until the ring fills.
  const pull = [pt(260, 226), pt(262, 196), pt(261, 170)];
  s.penMove(pull[0], t, 400);
  s.trace(pull, t + 450, 1100);
  s.show(ringG, t + 500, 200);
  s.to(pages, "transform", t + 450, 1100, `translate(0px, ${-STEP - 52}px)`, "ease-out");
  s.to(ring, "strokeDashoffset", t + 500, 1000, 0, "linear");
  t += 1650;
  s.hide(ringG, t, 150);
  s.show(p3, t, 200);
  count(1, 2, t);
  s.to(pages, "transform", t, 460, `translate(0px, ${-2 * STEP}px)`);
  t += 1000;

  // 3. Page settings: grid paper in mint.
  t = s.tap(at[3], t);
  const card = s.card(262, 62, 130, 104);
  s.text(274, 80, "Page settings", { parent: card, size: 9.5, weight: 700, fill: CHROME_TEXT });
  const patterns = ["Plain", "Dotted", "Lined", "Squared"].map((n, i) => {
    const p = pt(278 + i * 29, 100);
    s.el("rect", { x: p.x - 11, y: p.y - 11, width: 22, height: 22, rx: 5 }, card, `fill:rgba(255,255,255,.1)`);
    if (n === "Dotted") for (const [dx, dy] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) s.el("circle", { cx: p.x + dx, cy: p.y + dy, r: 1 }, card, `fill:${CHROME_TEXT}`);
    if (n === "Lined") s.path(`M${p.x - 6} ${p.y - 3} H${p.x + 6} M${p.x - 6} ${p.y + 3} H${p.x + 6}`, `stroke:${CHROME_TEXT};stroke-width:.9`, card);
    if (n === "Squared") s.path(`M${p.x - 6} ${p.y - 3} H${p.x + 6} M${p.x - 6} ${p.y + 3} H${p.x + 6} M${p.x - 3} ${p.y - 6} V${p.y + 6} M${p.x + 3} ${p.y - 6} V${p.y + 6}`, `stroke:${CHROME_TEXT};stroke-width:.9`, card);
    s.text(p.x, p.y + 21, n, { parent: card, size: 7, anchor: "middle", fill: CHROME_MUTED });
    return p;
  });
  const tints = ["#ffffff", "#fbf5e6", "#ecf7ef", "#ebf3fb", "#fbeef1"].map((col, i) => {
    const p = pt(280 + i * 23, 146);
    s.el("circle", { cx: p.x, cy: p.y, r: 7.5 }, card, `fill:${col};stroke:rgba(255,255,255,.4);stroke-width:.8`);
    return p;
  });
  const pick = (p: P, w: number) => {
    const r = s.el("rect", { x: p.x - w / 2, y: p.y - w / 2, width: w, height: w, rx: w / 2.2 }, card, `fill:none;stroke:${ACCENT};stroke-width:2`);
    s.set(r, "opacity", 0);
    return r;
  };
  const gridPick = pick(patterns[3], 26),
    dotPick = pick(patterns[1], 26),
    mintPick = pick(tints[2], 20);
  s.set(dotPick, "opacity", 1);
  s.pop(card, t + 100, pt(327, 110));
  t = s.tap(patterns[3], t + 900);
  s.hide(dotPick, t - 200, 100).show(gridPick, t - 200, 120);
  s.hide(p3dots, t - 150, 260).show(p3grid, t - 150, 260);
  t = s.tap(tints[2], t + 500);
  s.show(mintPick, t - 200, 120);
  s.show(mint, t - 150, 300);
  s.hide(card, t + 700, 200);
  return s.play();
}

function demoAgent(svg: SVGSVGElement): () => void {
  const s = new Scene(svg, 0, ACCENT);
  // The chat with Claude, on the left.
  const chat = s.card(10, 12, 150, 216);
  s.el("circle", { cx: 26, cy: 30, r: 5 }, chat, `fill:${ACCENT}`);
  s.text(37, 33.5, "Claude", { parent: chat, size: 10.5, weight: 700, fill: CHROME_TEXT });
  const ask = s.g(chat);
  s.el("rect", { x: 40, y: 46, width: 110, height: 34, rx: 10 }, ask, `fill:${ACCENT}`);
  s.text(48, 60, "Add the area of a", { parent: ask, size: 9, fill: "#fff" });
  s.text(48, 73, "circle to my notes", { parent: ask, size: 9, fill: "#fff" });
  s.pop(ask, 400, pt(95, 63));
  const calls = ["write_handwriting", "write_math", "place_math"].map((name, i) => {
    const y = 104 + i * 26;
    const g = s.g(chat);
    s.el("rect", { x: 20, y: y - 11, width: 130, height: 20, rx: 6 }, g, "fill:rgba(255,255,255,.07)");
    s.text(30, y + 2.5, name, { parent: g, size: 8.6, family: MONO, fill: CHROME_TEXT, weight: 400 });
    const done = s.path(`M136 ${y - 1} L139 ${y + 2} L144 ${y - 4}`, `stroke:${GREEN};stroke-width:1.8`, g);
    s.set(done, "opacity", 0);
    return { g, done };
  });
  s.text(20, 212, "Inkweave MCP server", { parent: chat, size: 8, fill: CHROME_MUTED });

  // The page on the right, written by the agent's pen.
  s.el("rect", { x: 172, y: 12, width: 218, height: 216, rx: 8 }, s.root, `fill:none;stroke:${INK};stroke-opacity:.14`);
  let t = 1100;
  s.show(calls[0].g, t);
  const words = s.write(hand("area", 196, 32), t + 300, { speed: 0.5 });
  s.show(calls[0].done, words.end + 100);
  t = words.end + 500;
  s.show(calls[1].g, t);
  const sum = s.write(hand("areaMath", 214, 74, 1.05), t + 300, { speed: 0.45 });
  s.show(calls[1].done, sum.end + 100);
  t = sum.end + 500;
  s.show(calls[2].g, t);
  const typeset = s.maths("A = \\pi r^2", pt(281, 160), 26, { w: 200, h: 56 }, circleArea(s, pt(281, 158), 30));
  s.pop(typeset, t + 500, pt(281, 160), 0.85);
  s.show(calls[2].done, t + 800);
  const chip = s.chip(281, 204, "Typeset with place_math");
  s.show(chip, t + 1000);
  return s.play();
}

// ---------------------------------------------------------------------------

export const LESSONS: GuideLesson[] = [
  {
    id: "latex",
    title: "Write maths, get LaTeX",
    summary:
      "Ink is quick to write but can't be searched or reused; LaTeX can. Circle your maths, let Claude read it, then swap the ink for typeset maths or add it to the note. It needs your own Anthropic API key, and each conversion is a paid call on your account.",
    steps: [
      "Add your Anthropic API key in Settings → Inkweave → Handwriting recognition.",
      "Choose Lasso and circle the handwritten maths.",
      "Tap To LaTeX on the selection bar.",
      "Correct the LaTeX if needed while the preview renders below it.",
      "Tap Place on page to swap the ink for typeset maths in the same place. Undo brings the ink back.",
      "Or tap Insert into note to add `$$…$$` to Note text, above the page. Tap it there to edit it, delete it or move it to the page.",
    ],
    demo: demoLatex,
  },
  {
    id: "text",
    title: "Handwriting to text",
    summary:
      "Obsidian search can't read ink, so turn the words you want to find again into text. The selection is read and the text goes into the note's Markdown, where search, links and the graph see it. It needs an internet connection but no key.",
    steps: [
      "Choose Lasso and circle the words.",
      "Tap To text on the selection bar.",
      "Fix any word that was misread.",
      "Tap Insert into note. Obsidian search now finds it.",
      "It shows under Note text, above the page. Tap it there to edit or delete it.",
    ],
    demo: demoText,
  },
  {
    id: "graphs",
    title: "Graphs that look drawn by a pro",
    summary:
      "A shaky hand shouldn't make a graph hard to read. With Auto-fix on, axes snap straight and curves are redrawn as smooth splines that keep the shape you meant.",
    steps: [
      "Turn on Auto-fix shapes: the circle-and-diamond button in the ink toolbar.",
      "Draw each axis as an arrow. It snaps straight.",
      "Draw a curve, such as a parabola or a sine wave.",
      "Lift the pen: the curve becomes a smooth spline that keeps your shape but drops the tremor.",
      "Without Auto-fix, pause at the end of a stroke instead (Hold to draw shapes, in the pen card).",
      "Label as normal: strokes under about 12 mm are left alone, so letters survive.",
    ],
    demo: demoGraphs,
  },
  {
    id: "shapes",
    title: "Shapes for maths",
    summary:
      "Diagrams need exact geometry, and rulers are slow. Draw a shape roughly in one go and Inkweave recognises it and redraws it cleanly where you drew it.",
    steps: [
      "Turn on Auto-fix shapes, or pause at the end of a stroke.",
      "Draw lines and arrows: line, arrow, double arrow, curved arrow, arc or angle.",
      "Draw curves: parabola, circle, semicircle, sector or ellipse.",
      "Draw boxes: rectangle, square or rounded box.",
      "Draw triangles: right, isosceles or equilateral.",
      "Draw other shapes: diamond, kite, parallelogram, trapezoid, pentagon, hexagon, star or heart.",
    ],
    demo: demoShapes,
  },
  {
    id: "fill",
    title: "Fill and shade inside shapes",
    summary:
      "Shading shows which region you mean faster than words can. One tap with the highlighter fills the closed region under the pen.",
    steps: [
      "Draw a circle, then split it with a line.",
      "Choose the Highlighter.",
      "Tap once inside one half: that region fills with the highlighter colour.",
      "To shade by hand instead, set the highlighter to Freehand and colour it in.",
      "Move, recolour or erase fills just like ink.",
    ],
    demo: demoFill,
  },
  {
    id: "style",
    title: "Change style",
    summary:
      "Restyling beats redrawing. Pick a look once, then swipe across any ink to give it that pen, width, line style and colour.",
    steps: [
      "Tap the A tool in the ink toolbar.",
      "Choose a pen, width, line style and colour.",
      "Swipe across ink to restyle it. Highlights take only the colour.",
      "To restyle a whole area, lasso it and tap Change style on the selection bar.",
    ],
    demo: demoStyle,
  },
  {
    id: "repeat",
    title: "Copy, rotate, repeat",
    summary:
      "Patterns are tedious to draw by hand. Duplicate remembers how you moved and turned the last copy, so every further tap repeats it.",
    steps: [
      "Lasso a shape and tap Duplicate.",
      "Move the copy, and turn it with the handle on top.",
      "Tap Duplicate again: the next copy repeats the same move and turn.",
      "Keep tapping to build a row, a grid, a spiral or a chain of nested shapes.",
    ],
    demo: demoRepeat,
  },
  {
    id: "side-button",
    title: "Erase with the side button",
    summary:
      "Switching tools breaks your train of thought. Hold the S Pen's side button and the eraser is in your hand, as in Samsung Notes, without reaching for the toolbar.",
    steps: [
      "Press and hold the side button: the toolbar shows the eraser.",
      "Touch the screen and rub over ink to erase it. You can let go of the button now.",
      "Lift the pen: you are back on the pen or highlighter you were using.",
      "On a Samsung tablet, open Settings → Advanced features → S Pen → Air command.",
      "Turn off Open Air command with Pen button, or Samsung opens its own menu instead.",
      "Run Inkweave: Open pen probe from the command palette to check what your pen sends.",
    ],
    demo: demoSideButton,
  },
  {
    id: "pages",
    title: "Pages and paper",
    summary:
      "A notebook should feel like paper you can reshape. The page bar above the pen strip looks after pages, inserts and the paper itself.",
    steps: [
      "Read where you are from the count (N / M) at the left of the page bar.",
      "Tap Add page (+) and pick a template: lined, squared, Cornell, planner, music, or one of your own.",
      "Or pull past the last page until the ring fills, then let go: the new page matches the one before.",
      "Tap Page settings (the book) to give this page, or every page, another template or colour; My templates imports a PDF or picture, or saves this page.",
      "Tap Pages (the list) for thumbnails, or Contents: a PDF's chapters in its own order, plus entries you add. Pin, hide or fold them.",
      "Tap Insert to add a PDF, an image, a camera photo or a voice recording.",
      "Drag either toolbar by its grip to another edge, or leave it floating.",
    ],
    demo: demoPages,
  },
  {
    id: "ai",
    title: "Let an AI write with you",
    summary:
      "An assistant that can see your pages can explain things on them. The Inkweave MCP server lets Claude and other agents look at your pages, write and draw on them, and link ink to your notes.",
    steps: [
      "Build the server with `npm run build`: it makes `dist/inkweave-mcp.mjs`.",
      "Add it to Claude Code: `claude mcp add inkweave -- node /path/to/dist/inkweave-mcp.mjs /path/to/vault`.",
      "Ask for what you want: check my working on page 3, or link each topic word to its note.",
      "It writes with `write_handwriting` and `write_math`, places typeset maths with `place_math`, draws with `draw_shape` and adds pages with `add_page`.",
      "It can also highlight, erase, move and link ink, bring in pictures and PDFs, and undo its own changes.",
      "Add `--read-only` after the vault path to let it look and change nothing.",
    ],
    demo: demoAgent,
  },
];

// ---------------------------------------------------------------------------
// The overlay.

type GuideOptions = { start?: string; typesetMath?: Typeset; onClose?: () => void };

/** Text with `code` spans. */
function rich(doc: Document, into: HTMLElement, text: string): void {
  into.replaceChildren();
  text.split("`").forEach((part, i) => {
    if (!part) return;
    if (i % 2) {
      const c = doc.createElement("code");
      c.textContent = part;
      into.appendChild(c);
    } else into.appendChild(doc.createTextNode(part));
  });
}

function glyph(doc: Document, d: string): SVGSVGElement {
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "iw-guide-glyph");
  const p = doc.createElementNS(NS, "path");
  p.setAttribute("d", d);
  svg.appendChild(p);
  return svg;
}

export function openGuide(root: HTMLElement, opts: GuideOptions = {}): { close(): void } {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const returnFocus = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
  const still = () => win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: Element, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    parent.appendChild(e);
    return e;
  };
  const button = (parent: Element, cls: string, label: string, onClick: () => void, hidden = false): HTMLButtonElement => {
    const b = h("button", cls, parent);
    b.type = "button";
    h("span", hidden ? "iw-sr" : "iw-guide-btn-label", b, label);
    b.addEventListener("click", onClick);
    return b;
  };

  const overlay = h("div", "iw-guide", root);
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Guide");
  overlay.tabIndex = -1;
  const sheet = h("div", "iw-guide-sheet", overlay);

  const head = h("header", "iw-guide-head", sheet);
  const heading = h("div", "iw-guide-heading", head);
  h("p", "iw-guide-eyebrow", heading, "Inkweave");
  h("h2", "iw-guide-heading-title", heading, "Guide");
  const closeButton = button(head, "iw-guide-close", "Close", () => close(), true);
  closeButton.prepend(glyph(doc, "M6 6 L18 18 M18 6 L6 18"));

  const body = h("div", "iw-guide-body", sheet);
  const nav = h("nav", "iw-guide-nav", body);
  nav.setAttribute("aria-label", "Lessons");
  const tabs = LESSONS.map((lesson, i) => {
    const b = h("button", "iw-guide-tab", nav);
    b.type = "button";
    h("span", "iw-guide-tab-num", b, String(i + 1)).setAttribute("aria-hidden", "true");
    h("span", "iw-guide-tab-title", b, lesson.title);
    b.addEventListener("click", () => go(i));
    return b;
  });

  const main = h("section", "iw-guide-main", body);
  const scroll = h("div", "iw-guide-scroll", main);
  const stage = h("div", "iw-guide-stage", scroll);
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 400 240");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.setAttribute("class", "iw-guide-svg");
  svg.setAttribute("role", "img");
  stage.appendChild(svg);
  const copy = h("div", "iw-guide-copy", scroll);
  const intro = h("div", "iw-guide-intro", copy);
  const kicker = h("p", "iw-guide-kicker", intro);
  const title = h("h3", "iw-guide-title", intro);
  const summary = h("p", "iw-guide-summary", intro);
  const steps = h("ol", "iw-guide-steps", copy);

  const foot = h("footer", "iw-guide-foot", main);
  const prev = button(foot, "iw-guide-btn iw-guide-prev", "Previous", () => go(index - 1));
  prev.prepend(glyph(doc, "M15 5 L8 12 L15 19"));
  const dots = h("div", "iw-guide-dots", foot);
  dots.setAttribute("aria-hidden", "true");
  const dotEls = LESSONS.map(() => h("span", "iw-guide-dot", dots));
  const next = button(foot, "iw-guide-btn iw-guide-next", "Next", () => go(index + 1));
  next.append(glyph(doc, "M9 5 L16 12 L9 19"));

  let index = -1;
  let stop: (() => void) | null = null;
  let closed = false;

  function go(i: number): void {
    if (closed || i === index || i < 0 || i >= LESSONS.length) return;
    stop?.();
    stop = null;
    index = i;
    const lesson = LESSONS[i];
    tabs.forEach((b, j) => {
      b.classList.toggle("is-active", j === i);
      if (j === i) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
    });
    dotEls.forEach((d, j) => d.classList.toggle("is-active", j === i));
    kicker.textContent = `Lesson ${i + 1} of ${LESSONS.length}`;
    title.textContent = lesson.title;
    rich(doc, summary, lesson.summary);
    steps.replaceChildren();
    for (const step of lesson.steps) rich(doc, h("li", "iw-guide-step", steps), step);
    prev.disabled = i === 0;
    next.disabled = i === LESSONS.length - 1;
    svg.setAttribute("aria-label", `${lesson.title}: animated example`);
    if (opts.typesetMath) typesetters.set(svg, opts.typesetMath);
    try {
      stop = lesson.demo(svg);
    } catch (e) {
      svg.replaceChildren();
      console.error("Inkweave guide: the demo failed", e);
    }
    copy.classList.remove("is-entering");
    void copy.offsetWidth; // restart the entrance animation
    copy.classList.add("is-entering");
    scroll.scrollTop = 0;
    const b = tabs[i];
    nav.scrollTo({
      left: b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2,
      top: b.offsetTop - (nav.clientHeight - b.offsetHeight) / 2,
      behavior: still() ? "auto" : "smooth",
    });
  }

  // Keys and pointers stay in the guide, so the editor underneath does not
  // switch tools, draw or zoom while it is open.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  const onOverlayKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    if (typing) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      go(index - 1);
    } else if (e.key === "Tab") {
      const focusable = [...overlay.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
      if (!focusable.length) return;
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      if (e.shiftKey && (doc.activeElement === first || doc.activeElement === overlay)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && doc.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  const swallow = (e: Event) => e.stopPropagation();
  const swallowed = ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel", "touchstart", "touchmove", "touchend", "contextmenu", "keyup"];
  let downOnBackdrop = false;
  const onDown = (e: PointerEvent) => {
    downOnBackdrop = e.target === overlay;
  };
  const onClick = (e: MouseEvent) => {
    if (downOnBackdrop && e.target === overlay) close();
    downOnBackdrop = false;
  };
  doc.addEventListener("keydown", onKey, true);
  overlay.addEventListener("keydown", onOverlayKey);
  overlay.addEventListener("pointerdown", onDown);
  overlay.addEventListener("click", onClick);
  for (const type of swallowed) overlay.addEventListener(type, swallow);

  function close(): void {
    if (closed) return;
    closed = true;
    stop?.();
    stop = null;
    doc.removeEventListener("keydown", onKey, true);
    overlay.remove();
    if (returnFocus?.isConnected) returnFocus.focus();
    opts.onClose?.();
  }

  const startAt = Math.max(0, LESSONS.findIndex((l) => l.id === opts.start));
  go(startAt);
  // Focus the dialog itself: Tab then moves through its buttons, and no
  // focus ring sits on a lesson before the user has pressed a key.
  overlay.focus({ preventScroll: true });
  return { close };
}
