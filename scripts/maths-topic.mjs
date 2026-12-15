// A handwritten maths topic and a sheet of hand-drawn shapes, used to put the
// same pen input into Samsung Notes, GoodNotes and Inkweave on a real tablet.
//   node scripts/maths-topic.mjs preview   -> dist/shots/maths-topic-preview.png
import { bigop, fence, frac, math, matrix, page, row, rng, sqrt, sub, sup, text } from "./handwrite.mjs";

/** The topic as lines of boxes, at cap height S px. */
export function topicLines(S) {
  const s = S * 0.62; // script size for limits, powers and indices
  const m = (t, k = S) => math(t, k);
  const pow = (b, e) => sup(m(b), m(e, s));
  const under = (b, lo) => bigopLike(b, lo, S);
  const heading = (t) => ({ box: text(t, S * 0.85), space: S * 0.9 });
  return [
    { box: text("Calculus: the key results", S * 1.4) },
    heading("1. Derivatives"),
    { box: row([m("f'(x) = "), under(m("lim"), m("h→0", s)), m(" "), frac(m("f(x+h) − f(x)"), m("h"), S)], 4), indent: S },
    { box: row([frac(m("d"), m("dx"), S), fence(pow("x", "n"), S), m(" = n"), pow("x", "n−1")], 4), indent: S },
    { box: row([frac(m("dy"), m("dx"), S), m(" = "), frac(m("dy"), m("du"), S), m(" · "), frac(m("du"), m("dx"), S)], 4), indent: S },
    heading("2. Integrals"),
    { box: row([bigop("∫", S, m("a", s), m("b", s)), m(" f(x) dx = F(b) − F(a)")], 4), indent: S },
    { box: row([bigop("∫", S, m("−∞", s), m("∞", s)), sup(m("e"), m("−x²".replace("²", "2"), s)), m(" dx = "), sqrt(m("π"), S)], 4), indent: S },
    { box: row([m("∴ "), bigop("∫", S), m(" 2x dx = "), pow("x", "2"), m(" + C")], 4), indent: S },
    heading("3. Series, e and products"),
    { box: row([pow("e", "x"), m(" = "), bigop("∑", S, m("n=0", s), m("∞", s)), m(" "), frac(pow("x", "n"), m("n!"), S)], 4), indent: S },
    { box: row([sup(m("e"), m("iπ", s)), m(" + 1 = 0")], 4), indent: S },
    { box: row([m("n! = "), bigop("∏", S, m("k=1", s), m("n", s)), m(" k")], 4), indent: S },
    heading("4. Algebra"),
    { box: row([m("x = "), frac(row([m("−b ± "), sqrt(row([pow("b", "2"), m(" − 4ac")]), S)]), m("2a"), S)], 4), indent: S },
    { box: row([m("A = "), matrix([[m("a"), m("b")], [m("c"), m("d")]], S), m("   det A = ad − bc")], 4), indent: S },
    { box: row([fence(m("a + b"), S, "|"), m(" ≤ "), fence(m("a"), S, "|"), m(" + "), fence(m("b"), S, "|"), m("    x ≠ 0,  α ≥ β,  x ∈ R")], 4), indent: S },
    heading("5. Analysis and probability"),
    { box: row([frac(m("∂f"), m("∂x"), S), m("    ∇ · F = "), frac(m("∂P"), m("∂x"), S), m(" + "), frac(m("∂Q"), m("∂y"), S)], 4), indent: S },
    { box: row([text("for all ", S * 0.85), m("ε > 0 ∃ δ > 0 :  "), fence(m("x − a"), S, "|"), m(" < δ → "), fence(m("f(x) − L"), S, "|"), m(" < ε")], 4), indent: S },
    {
      box: row([
        m("f(x) = "),
        frac(m("1"), row([m("σ"), sqrt(m("2π"), S)]), S),
        sup(m("e"), row([m("−", s), frac(pow("(x−μ)", "2"), row([m("2", s), sup(m("σ", s), m("2", s * 0.7))]), s)])),
      ], 4),
      indent: S,
    },
    { box: row([sub(m("x"), m("i", s)), m(" ~ N(μ, "), pow("σ", "2"), m(")    "), m("Σ, Δ, Ω, θ, λ, φ, ω")], 4), indent: S },
  ];
}

/** "lim" with its limit written underneath. */
function bigopLike(b, lower, S) {
  const w = Math.max(b.w, lower.w);
  const top = { ...b, strokes: b.strokes.map((l) => l.map((p) => ({ x: p.x + (w - b.w) / 2, y: p.y }))) };
  const dy = b.d + lower.h + S * 0.15;
  const lo = lower.strokes.map((l) => l.map((p) => ({ x: p.x + (w - lower.w) / 2, y: p.y + dy })));
  return { w, h: b.h, d: dy + lower.d, strokes: [...top.strokes, ...lo] };
}

/**
 * Hand-drawn shapes, each one closed stroke that holds still at its end (the
 * gesture both apps use to tidy a shape), with its name written underneath.
 * Returns { strokes: [{ points, holdEnd }], width, height } in px.
 */
/** set "basic": the first 15 shapes; "more": arrows both ways, curves, hearts, clouds and maths figures. */
export function shapeSheet(S, { seed = 11, hold = 900, set = "basic" } = {}) {
  const r = rng(seed);
  const cell = S * 6.2;
  const out = [];
  const jitter = (pts, amt) => pts.map((p) => ({ x: p.x + (r() - 0.5) * amt, y: p.y + (r() - 0.5) * amt }));
  const resample = (poly, step = 5) => {
    const pts = [];
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i], b = poly[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
    pts.push(poly[poly.length - 1]);
    return pts;
  };
  const poly = (n, rad, rot = -Math.PI / 2, sx = 1) => Array.from({ length: n + 1 }, (_, i) => ({ x: Math.cos(rot + (i * 2 * Math.PI) / n) * rad * sx, y: Math.sin(rot + (i * 2 * Math.PI) / n) * rad }));
  const ellipse = (rx, ry) => Array.from({ length: 49 }, (_, i) => ({ x: Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / 46) * rx, y: Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / 46) * ry })); // a little overlap at the end, as people draw
  const R = S * 2;
  const arcPts = (rx, ry, a0, a1, n = 24, cx = 0, cy = 0) => Array.from({ length: n + 1 }, (_, i) => ({ x: cx + Math.cos(a0 + ((a1 - a0) * i) / n) * rx, y: cy + Math.sin(a0 + ((a1 - a0) * i) / n) * ry }));
  const more = [
    ["double arrow", [{ x: -R * 0.65, y: -R * 0.35 }, { x: -R, y: 0 }, { x: -R * 0.65, y: R * 0.35 }, { x: -R, y: 0 }, { x: R, y: 0 }, { x: R * 0.65, y: -R * 0.35 }, { x: R, y: 0 }, { x: R * 0.65, y: R * 0.35 }]],
    ["curved arrow", (() => { const a = arcPts(R, R * 0.8, Math.PI * 1.05, Math.PI * 1.95, 24, 0, R * 0.4); const tip = a[a.length - 1], back = a[a.length - 4]; const ang = Math.atan2(tip.y - back.y, tip.x - back.x), h = R * 0.4; return [...a, { x: tip.x - Math.cos(ang - 0.5) * h, y: tip.y - Math.sin(ang - 0.5) * h }, tip, { x: tip.x - Math.cos(ang + 0.5) * h, y: tip.y - Math.sin(ang + 0.5) * h }]; })()],
    ["heart", Array.from({ length: 49 }, (_, i) => { const t = (i / 48) * 2 * Math.PI; return { x: (16 * Math.sin(t) ** 3 * R) / 17, y: (-(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * R) / 17 }; })],
    ["rounded box", (() => { const w = R * 1.1, h = R * 0.7, c = R * 0.3, q = (cx, cy, a) => arcPts(c, c, a, a + Math.PI / 2, 6, cx, cy); return [...q(w - c, -h + c, -Math.PI / 2), ...q(w - c, h - c, 0), ...q(-w + c, h - c, Math.PI / 2), ...q(-w + c, -h + c, Math.PI), { x: w - c, y: -h }]; })()],
    ["octagon", poly(8, R, -Math.PI / 2 + Math.PI / 8)],
    ["semicircle", [...arcPts(R, R, Math.PI, 2 * Math.PI, 24, 0, R * 0.45), { x: -R, y: R * 0.45 }]],
    ["cloud", (() => { const pts = []; const lobes = 7; for (let k = 0; k < lobes; k++) { const a0 = (k / lobes) * 2 * Math.PI, a1 = ((k + 1) / lobes) * 2 * Math.PI, am = (a0 + a1) / 2; const cx = Math.cos(am) * R * 0.85, cy = Math.sin(am) * R * 0.6, rr = R * 0.36; const p0 = { x: Math.cos(a0) * R * 0.85, y: Math.sin(a0) * R * 0.6 }, p1 = { x: Math.cos(a1) * R * 0.85, y: Math.sin(a1) * R * 0.6 }; const s0 = Math.atan2(p0.y - cy, p0.x - cx), s1 = Math.atan2(p1.y - cy, p1.x - cx); let e = s1; while (e < s0) e += 2 * Math.PI; pts.push(...arcPts(rr, rr, s0, e, 8, cx, cy)); } pts.push(pts[0]); return pts; })()],
    ["axes", [{ x: -R, y: -R }, { x: -R, y: R * 0.8 }, { x: R * 1.2, y: R * 0.8 }]],
    ["parabola", Array.from({ length: 25 }, (_, i) => { const x = -1 + i / 12; return { x: x * R, y: (x * x - 0.5) * R * 1.4 }; })],
    ["sine wave", Array.from({ length: 41 }, (_, i) => ({ x: (-1 + i / 20) * R * 1.2, y: -Math.sin((i / 40) * 2 * Math.PI) * R * 0.6 }))],
    ["zigzag", [{ x: -R, y: R * 0.5 }, { x: -R * 0.5, y: -R * 0.5 }, { x: 0, y: R * 0.5 }, { x: R * 0.5, y: -R * 0.5 }, { x: R, y: R * 0.5 }]],
    ["sector", [{ x: -R * 0.6, y: R * 0.6 }, { x: R * 0.9, y: R * 0.6 }, ...arcPts(R * 1.5, R * 1.5, 0, -Math.PI / 3, 12, -R * 0.6, R * 0.6), { x: -R * 0.6, y: R * 0.6 }]],
    ["kite", [{ x: 0, y: -R }, { x: R * 0.6, y: -R * 0.35 }, { x: 0, y: R }, { x: -R * 0.6, y: -R * 0.35 }, { x: 0, y: -R }]],
    ["tilted ellipse", ellipse(R * 1.2, R * 0.6).map((p) => ({ x: p.x * Math.cos(0.5) - p.y * Math.sin(0.5), y: p.x * Math.sin(0.5) + p.y * Math.cos(0.5) }))],
    ["right angle", [{ x: -R * 0.3, y: -R * 0.9 }, { x: -R * 0.3, y: R * 0.3 }, { x: R * 0.9, y: R * 0.3 }]],
  ];
  const basic = [
    ["line", [{ x: -R, y: R * 0.4 }, { x: R, y: -R * 0.4 }]],
    ["arrow", [{ x: -R, y: 0 }, { x: R, y: 0 }, { x: R * 0.6, y: -R * 0.35 }, { x: R, y: 0 }, { x: R * 0.6, y: R * 0.35 }]],
    ["rectangle", [{ x: -R * 1.2, y: -R * 0.7 }, { x: R * 1.2, y: -R * 0.7 }, { x: R * 1.2, y: R * 0.7 }, { x: -R * 1.2, y: R * 0.7 }, { x: -R * 1.2, y: -R * 0.7 }]],
    ["square", [{ x: -R * 0.85, y: -R * 0.85 }, { x: R * 0.85, y: -R * 0.85 }, { x: R * 0.85, y: R * 0.85 }, { x: -R * 0.85, y: R * 0.85 }, { x: -R * 0.85, y: -R * 0.85 }]],
    ["circle", ellipse(R * 0.9, R * 0.9)],
    ["ellipse", ellipse(R * 1.25, R * 0.7)],
    ["triangle", poly(3, R)],
    ["right triangle", [{ x: -R, y: -R * 0.8 }, { x: -R, y: R * 0.8 }, { x: R, y: R * 0.8 }, { x: -R, y: -R * 0.8 }]],
    ["diamond", poly(4, R, -Math.PI / 2, 0.75)],
    ["pentagon", poly(5, R)],
    ["hexagon", poly(6, R, 0)],
    ["star", Array.from({ length: 6 }, (_, i) => ({ x: Math.cos(-Math.PI / 2 + (i * 4 * Math.PI) / 5) * R, y: Math.sin(-Math.PI / 2 + (i * 4 * Math.PI) / 5) * R }))],
    ["parallelogram", [{ x: -R * 0.8, y: -R * 0.6 }, { x: R * 1.2, y: -R * 0.6 }, { x: R * 0.8, y: R * 0.6 }, { x: -R * 1.2, y: R * 0.6 }, { x: -R * 0.8, y: -R * 0.6 }]],
    ["trapezoid", [{ x: -R * 0.6, y: -R * 0.6 }, { x: R * 0.6, y: -R * 0.6 }, { x: R * 1.2, y: R * 0.6 }, { x: -R * 1.2, y: R * 0.6 }, { x: -R * 0.6, y: -R * 0.6 }]],
    ["arc", Array.from({ length: 25 }, (_, i) => ({ x: Math.cos(Math.PI + (i * Math.PI) / 24) * R, y: Math.sin(Math.PI + (i * Math.PI) / 24) * R * 0.8 + R * 0.4 }))],
  ];
  const shapes = set === "more" ? more : basic;
  const perRow = 5;
  shapes.forEach(([name, pts], i) => {
    const cx = (i % perRow) * cell + cell / 2, cy = Math.floor(i / perRow) * cell * 0.95 + R * 1.2;
    const drawn = jitter(resample(pts), S * 0.08).map((p) => ({ x: p.x + cx, y: p.y + cy }));
    out.push({ points: drawn, holdEnd: hold, name });
    // Upright hand reads best this small; long names shrink to keep clear of the next cell.
    const wide = math(name, S * 0.6).w;
    const label = math(name, S * 0.6 * Math.min(1, (cell * 0.82) / wide));
    for (const l of label.strokes) out.push({ points: l.map((p) => ({ x: p.x + cx - label.w / 2, y: p.y + cy + R * 1.35 })), label: true });
  });
  return { strokes: out, width: perRow * cell, height: Math.ceil(shapes.length / perRow) * cell * 0.95 };
}

if (process.argv[2] === "preview") {
  const { humanise } = await import("./handwrite.mjs");
  const { chromium } = await import("playwright-core");
  const S = 40;
  const t = page(topicLines(S), { lineGap: S * 0.7 });
  const strokes = humanise(t.strokes, { seed: 3 });
  const sh = shapeSheet(S);
  const path = (l, dx = 0, dy = 0) => `<polyline fill="none" stroke="#123" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${l.map((p) => `${(p.x + dx).toFixed(1)},${(p.y + dy).toFixed(1)}`).join(" ")}"/>`;
  const W = 1700, H = t.height + sh.height + 120;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="background:#fff">${strokes.map((l) => path(l, 30, 30)).join("")}${sh.strokes.map((s) => path(s.points, 30, t.height + 80)).join("")}</svg>`;
  const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => import("node:fs").then && true);
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? exe });
  const pg = await b.newPage({ viewport: { width: W, height: Math.ceil(H) } });
  await pg.setContent(svg);
  await pg.screenshot({ path: "dist/shots/maths-topic-preview.png" });
  await b.close();
  console.log(`topic ${Math.round(t.height)} px tall, ${strokes.length} strokes; shapes ${sh.strokes.length} strokes`);
}
