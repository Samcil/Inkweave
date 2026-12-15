// Build the tutorials' "Lecture notebook": four handwritten lecture pages and
// the three handout pages annotated by hand, linked to the demo vault's notes.
//
//   npx tsx scripts/demo-notebook.mjs [out.md]
//     -> docs/demo-vault/Tutorial demo/Lecture notebook.md
//
// It uses the plugin's own core (blankPage, importPdf, link, serializeNotebook)
// and checks the file parses back unchanged. IDs are seeded, so a rerun writes
// the same file. Handwriting comes from handwrite.mjs (Hershey fonts).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bigop, fence, frac, humanise, math, page as layout, rng, row, sqrt, sub, sup, text } from "./handwrite.mjs";

// Seed newId() before the core is loaded: every page, item and region id repeats.
const seeded = rng(2026);
globalThis.crypto.getRandomValues = (a) => {
  for (let i = 0; i < a.length; i++) a[i] = Math.floor(seeded() * 256);
  return a;
};
const { blankPage, PAGE_WIDTH } = await import("../src/core/types.ts");
const { importPdf } = await import("../src/core/edit.ts");
const { link, setPreview } = await import("../src/core/notebook.ts");
const { regionSvg } = await import("../src/core/svg.ts");
const { parseNotebook, serializeNotebook } = await import("../src/core/format.ts");
const { newId } = await import("../src/core/types.ts");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = process.argv[2] ?? resolve(root, "docs/demo-vault/Tutorial demo/Lecture notebook.md");
const HANDOUT = "Tutorial demo/Handouts/ECG and pharmacokinetics handout.pdf";
// Linked-excerpt previews, as the view writes them, so embeds show ink before the notebook is ever opened.
const PREVIEWS = "Tutorial demo/Attachments";

const INK = { pen: "fountain", color: "auto", width: 2.6 };
const RED = { pen: "ballpoint", color: "#e03131", width: 2.4 };
const BLUE = { pen: "fountain", color: "#1c7ed6", width: 2.4 };
const MARK = { pen: "highlighter", color: "#ffd43b", width: 22 };
const GREEN = { pen: "highlighter", color: "#8ce99a", width: 22 };

/** Millimetres on the A4 handout to page units (1000 across). */
const mm = (v) => (v * PAGE_WIDTH) / 210;

// A wall clock for t0, so the strokes replay in writing order.
let clock = Date.UTC(2026, 11, 14, 9, 0);

/** Pen samples with a time along the stroke, at a steady writing speed. */
function timed(points) {
  let t = 0;
  return points.map((p, i) => {
    if (i) t += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) / 0.8;
    return { x: +p.x.toFixed(1), y: +p.y.toFixed(1), p: +(p.p ?? 0.5).toFixed(2), t: Math.round(t) };
  });
}

/** Words in an upright, printed hand: easier to read (and to recognise) than the cursive set. */
const hand = (str, size) => text(str, size, "futural");

/** "≈": two tildes, one above the other (Hershey has no glyph for it). */
function approx(size) {
  const t = math("~", size);
  const at = (dy) => t.strokes.map((l) => l.map((p) => ({ x: p.x, y: p.y + dy })));
  return { ...t, strokes: [...at(-size * 0.13), ...at(size * 0.13)] };
}

class Sheet {
  constructor(base) {
    this.page = base;
    this.strokes = [];
    this.links = [];
    this.items = [...(base.items ?? [])];
    this.y = 80;
  }

  /** One stroke from points in page units. */
  add(points, style = INK) {
    const pts = timed(points);
    this.strokes.push({ id: newId(), style, t0: clock, points: pts });
    clock += pts[pts.length - 1].t + 140;
    return this.strokes[this.strokes.length - 1].id;
  }

  /** Lines of boxes at (x, y), or under the last block when y is left out. */
  write(lines, { x = 70, y, width = PAGE_WIDTH - 70 - x, gap = 16, slant = 0.08, seed = 1, style = INK, to } = {}) {
    const top = y ?? this.y;
    const laid = layout(lines, { width, lineGap: gap, slant });
    const ids = humanise(laid.strokes, { step: 3, wobble: 0.5, seed }).map((pts) =>
      this.add(pts.map((p) => ({ ...p, x: p.x + x, y: p.y + top })), style),
    );
    if (y === undefined) this.y = top + laid.height + 10;
    if (to) this.links.push({ ids, to });
    // Each line's box on the page, for rings and arrows drawn around it.
    const boxes = lines.map((ln, i) => ({ x: x + (ln.indent ?? 0), y: top + laid.tops[i], w: ln.box.w, h: ln.box.h + ln.box.d }));
    return { ids, bottom: top + laid.height, boxes };
  }

  /** A straight mark (highlighter or underline) from a to b. */
  line(a, b, style) {
    const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 6));
    return this.add(Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, p: 0.5 })), style);
  }

  /** A loop drawn round a box, overlapping a little where it closes, as a hand does. */
  ring(cx, cy, rx, ry, style = RED) {
    const pts = [];
    for (let i = 0; i <= 52; i++) {
      const a = -2.2 + (i / 48) * Math.PI * 2;
      pts.push({ x: cx + rx * Math.cos(a) * (1 + 0.03 * Math.sin(i)), y: cy + ry * Math.sin(a), p: 0.45 });
    }
    return this.add(pts, style);
  }

  /** An arrow from a to b with a two-line head. */
  arrow(a, b, style = RED) {
    const ids = [this.line(a, b, style)];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    for (const s of [-1, 1]) {
      const h = { x: b.x - 18 * Math.cos(ang + s * 0.45), y: b.y - 18 * Math.sin(ang + s * 0.45) };
      ids.push(this.line(b, h, style));
    }
    return ids;
  }

  /** A curve y = f(x) for x in [x0, x1], in page units. */
  curve(f, x0, x1, style = BLUE) {
    return this.add(Array.from({ length: 41 }, (_, i) => { const x = x0 + ((x1 - x0) * i) / 40; return { x, y: f(x), p: 0.5 }; }), style);
  }

  done() {
    let page = { ...this.page, strokes: this.strokes, items: this.items.length ? this.items : undefined };
    for (const { ids, to } of this.links) page = link(page, ids, to).page;
    return page;
  }
}

// Sizes in page units: S is the cap height of body text.
const S = 24, s = S * 0.62;
const m = (t, k = S) => math(t, k);
const pow = (b, e, k = S) => sup(m(b, k), m(e, k * 0.62));
const title = (t) => ({ box: hand(t, S * 1.45) });
const head = (t) => ({ box: hand(t, S * 1.05), space: S * 0.7 });
const eq = (...parts) => ({ box: row(parts, 4), indent: S * 1.2 });
const words = (t, k = S * 0.9) => ({ box: hand(t, k), indent: S * 1.2 });

// ---- Page 1: calculus refresher (14 Dec) ----
const p1 = new Sheet(blankPage("dots"));
p1.write([title("Calculus refresher"), { box: hand("Mon 14 Dec", S * 0.8) }], { seed: 1 });
p1.write([head("Derivatives"), eq(m("f'(x) = "), m("lim"), m(" "), frac(m("f(x+h) − f(x)"), m("h"), S)), words("the slope of the tangent at x")], { seed: 2, to: "Derivatives" });
p1.write([head("Power rule"), eq(frac(m("d"), m("dx"), S), fence(pow("x", "n"), S), m(" = n"), pow("x", "n−1"))], { seed: 3, to: "Power rule" });
const chain = p1.write([head("Chain rule"), eq(frac(m("dy"), m("dx"), S), m(" = "), frac(m("dy"), m("du"), S), m(" · "), frac(m("du"), m("dx"), S)), eq(m("y = sin("), pow("x", "2"), m(")  →  y' = 2x cos("), pow("x", "2"), m(")"))], { seed: 4, to: "Chain rule" });
const rule = chain.boxes[1];
p1.ring(rule.x + rule.w / 2, rule.y + rule.h / 2, rule.w / 2 + 30, rule.h / 2 + 12);
p1.write([head("Integration by parts"), eq(bigop("∫", S), m(" u dv = uv − "), bigop("∫", S), m(" v du")), words("choose u to get simpler when differentiated")], { seed: 5, to: "Integration by parts" });

// ---- Page 2: exponentials, logs and half-life ----
const p2 = new Sheet(blankPage("dots"));
p2.write([title("Exponentials and logs")], { seed: 11 });
p2.write([
  eq(frac(m("d"), m("dx"), S), m(" "), pow("e", "kx"), m(" = k "), pow("e", "kx")),
  eq(m("ln(ab) = ln a + ln b")),
  eq(m("ln "), pow("e", "x"), m(" = x")),
], { seed: 12, to: "Exponentials and logarithms" });
p2.write([head("Decay: rate proportional to amount"), eq(frac(m("dy"), m("dt"), S), m(" = −ky  →  y = "), sub(m("y"), m("0", s)), m(" "), pow("e", "−kt"))], { seed: 13 });
const half = p2.write([head("Half-life"), eq(frac(sub(m("y"), m("0", s)), m("2"), S), m(" = "), sub(m("y"), m("0", s)), m(" "), sup(m("e"), row([m("−k", s), sub(m("t", s), m("1/2", s * 0.7))]))), eq(sub(m("t"), m("1/2", s)), m(" = "), frac(m("ln 2"), m("k"), S), m(" "), approx(S), m(" "), frac(m("0.693"), m("k"), S))], { seed: 14 });
p2.line({ x: 90, y: half.bottom - 28 }, { x: 470, y: half.bottom - 28 }, GREEN);
// The half-life line set as typeset maths, as "To LaTeX" › Place on page leaves it.
p2.items.push({ id: newId(), src: "$t_{1/2} = \\frac{\\ln 2}{k}", x: 560, y: half.bottom - 90, w: 260, h: 80 });
p2.write([words("same equation for drug elimination", S * 0.85)], { seed: 15, style: BLUE, to: "Pharmacokinetics" });

// ---- Page 3: series and oscillations (15 Dec) ----
const p3 = new Sheet(blankPage("dots"));
p3.write([title("Series and oscillations"), { box: hand("Tue 15 Dec", S * 0.8) }], { seed: 21 });
p3.write([
  head("Taylor series"),
  eq(m("f(x) = "), bigop("∑", S, m("n=0", s), m("∞", S * 0.8)), m(" "), frac(row([sup(m("f"), m("(n)", s)), m("(a)")]), m("n!"), S), m(" "), pow("(x−a)", "n")),
  eq(m("sin θ = θ − "), frac(pow("θ", "3"), m("3!"), S), m(" + "), frac(pow("θ", "5"), m("5!"), S), m(" − ...")),
  eq(m("so  sin θ "), approx(S), m(" θ  for small θ")),
], { seed: 22, to: "Taylor series" });
const pend = p3.write([
  head("Pendulum → simple harmonic motion"),
  eq(m("θ'' = −"), frac(m("g"), m("L"), S), m(" sin θ "), approx(S), m(" −"), frac(m("g"), m("L"), S), m(" θ")),
  eq(m("ω = "), sqrt(frac(m("g"), m("L"), S), S), m("     T = 2π "), sqrt(frac(m("L"), m("g"), S), S)),
], { seed: 23, to: "Simple harmonic motion" });
// A sketch of θ(t) = θ0 cos ωt under the equations.
const y0 = pend.bottom + 120;
p3.arrow({ x: 110, y: y0 }, { x: 640, y: y0 }, INK);
p3.arrow({ x: 110, y: y0 + 80 }, { x: 110, y: y0 - 95 }, INK);
p3.curve((x) => y0 - 70 * Math.cos(((x - 110) / 170) * Math.PI), 110, 620);
p3.write([{ box: m("θ(t)", S * 0.8) }], { x: 125, y: y0 - 125, seed: 24 });
p3.write([{ box: m("t", S * 0.8) }], { x: 650, y: y0 - 10, seed: 25 });

// ---- Page 4: kinetics and drug elimination (16 Dec) ----
const p4 = new Sheet(blankPage("dots"));
p4.write([title("Kinetics and drug elimination"), { box: hand("Wed 16 Dec", S * 0.8) }], { seed: 31 });
p4.write([
  head("First-order reactions"),
  eq(frac(m("d[A]"), m("dt"), S), m(" = −k[A]  →  [A] = "), sub(m("[A]"), m("0", s)), m(" "), pow("e", "−kt")),
], { seed: 32, to: "Reaction kinetics" });
p4.write([
  head("Drugs: the same maths"),
  eq(m("C(t) = "), frac(m("Dose"), sub(m("V"), m("d", s)), S), m(" "), pow("e", "−kt"), m("     k = "), frac(m("CL"), sub(m("V"), m("d", s)), S)),
  eq(sub(m("t"), m("1/2", s)), m(" = "), frac(row([m("0.693 "), sub(m("V"), m("d", s))]), m("CL"), S)),
  words("steady state after 4-5 half-lives"),
], { seed: 33, to: "Pharmacokinetics" });
p4.write([words("kidney does most of CL → renal clearance", S * 0.85)], { seed: 34, style: BLUE, to: "Renal clearance" });
p4.write([words("handout: pages 5-7 (ECG + practice questions)", S * 0.85)], { seed: 35, style: BLUE });

// ---- Pages 5-7: the handout PDF, annotated ----
const handout = importPdf({ pages: [] }, -1, HANDOUT, [1, 2, 3].map(() => ({ w: 595.28, h: 841.89 }))).pages;
const N = 13; // cap height in the margin notes
const n = (t) => ({ box: hand(t, N) });
const nm = (...parts) => ({ box: row(parts, 3) });

// Page 5: ECG basics. Notes column at x 148-196 mm.
const p5 = new Sheet(handout[0]);
p5.write([n("P: atria"), n("QRS: ventricles"), n("T: recovery"), { box: hand("small sq 0.04 s", N), space: 10 }, n("large sq 0.2 s")], { x: mm(150), y: mm(36), width: mm(50), gap: 10, seed: 41, to: "ECG basics" });
p5.ring(mm(58), mm(194.9), mm(46), mm(5.2));
p5.write([nm(hand("PR: 3-5 small sq", N))], { x: mm(150), y: mm(190), width: mm(50), seed: 42, style: RED });
p5.line({ x: mm(54), y: mm(279.6) }, { x: mm(103), y: mm(279.6) }, MARK);
p5.write([nm(hand("rate = 300/4", N)), nm(hand("= 75 bpm", N))], { x: mm(150), y: mm(225), width: mm(50), gap: 8, seed: 43, style: BLUE });

// Page 6: pharmacokinetics.
const p6 = new Sheet(handout[1]);
p6.line({ x: mm(50), y: mm(84.2) }, { x: mm(107), y: mm(84.2) }, MARK);
p6.line({ x: mm(40), y: mm(54.9) }, { x: mm(118), y: mm(54.9) }, GREEN);
p6.write([n("first order ="), n("same as decay"), n("in chemistry")], { x: mm(150), y: mm(52), width: mm(50), gap: 8, seed: 51, style: BLUE, to: "Reaction kinetics" });
p6.write([n("CL: mostly"), n("the kidneys")], { x: mm(150), y: mm(100), width: mm(50), gap: 8, seed: 52, style: BLUE, to: "Renal clearance" });
p6.write([n("exam!")], { x: mm(150), y: mm(184), width: mm(50), seed: 53, style: RED });
p6.arrow({ x: mm(149), y: mm(186) }, { x: mm(130), y: mm(186) });

// Page 7: practice questions, answered in the boxes.
const p7 = new Sheet(handout[2]);
const A = 19, a = A * 0.62;
const am = (t, k = A) => math(t, k);
const box = (top) => ({ x: mm(22), y: mm(top + 7), width: mm(112) });
p7.write([{ box: row([am("300 ÷ 4 = "), am("75"), am(" beats/min")], 4) }], { ...box(34.9), seed: 61 });
p7.write([
  { box: am("RR = 4 × 0.2 = 0.8 s") },
  { box: row([am("QTc = "), frac(am("0.36"), sqrt(am("0.8"), A), A), am(" = "), am("0.40 s")], 4) },
], { ...box(76.8), gap: 10, seed: 62 });
p7.write([
  { box: row([am("k = "), frac(am("CL"), sub(am("V"), am("d", a)), A), am(" = "), frac(am("4"), am("40"), A), am(" = 0.1 per h")], 4) },
  { box: row([sub(am("t"), am("1/2", a)), am(" = "), frac(am("0.693"), am("0.1"), A), am(" = 6.9 h")], 4) },
  { box: row([am("left after 24 h: "), sup(am("e"), am("−2.4", a)), am(" "), approx(A), am(" 0.09  (9%)")], 4) },
], { ...box(129), gap: 8, seed: 63 });
p7.write([
  { box: row([bigop("∫", A, am("0", a), row([am(" ", a), am("∞", A * 0.8)])), am(" "), sub(am("C"), am("0", a)), am(" "), sup(am("e"), am("−kt", a)), am(" dt = "), frac(sub(am("C"), am("0", a)), am("k"), A), am(" = "), frac(am("Dose"), row([sub(am("V"), am("d", a)), am(" k")]), A), am(" = "), frac(am("Dose"), am("CL"), A)], 4) },
], { ...box(180.8), width: mm(116), seed: 64 });
// Question 5: the curve again, and with clearance halved (k halves, so t½ doubles).
const ox = mm(26), oy = mm(278), cw = mm(62), ch = mm(26);
p7.arrow({ x: ox, y: oy }, { x: ox + cw, y: oy }, INK);
p7.arrow({ x: ox, y: oy }, { x: ox, y: oy - ch - 20 }, INK);
p7.curve((x) => oy - ch * Math.exp(-((x - ox) / cw) * 4), ox, ox + cw - 10, BLUE);
p7.curve((x) => oy - ch * Math.exp(-((x - ox) / cw) * 2), ox, ox + cw - 10, RED);
p7.write([n("CL halved"), { box: row([hand("so ", N), sub(math("t", N), math("1/2", N * 0.62)), hand(" doubles", N)], 3) }, n("(same C0, slower fall)")], { x: mm(94), y: mm(252), width: mm(50), gap: 8, seed: 65, style: RED });

const pages = [p1.done(), p2.done(), p3.done(), p4.done(), p5.done(), p6.done(), p7.done()];
mkdirSync(resolve(dirname(out), "Attachments"), { recursive: true });
const doc = {
  pages: pages.map((page) => page.regions.reduce((p, r) => {
    const path = `${PREVIEWS}/Lecture notebook iw-${r.id}.svg`;
    writeFileSync(resolve(dirname(out), "Attachments", path.split("/").pop()), regionSvg(p, r));
    return setPreview(p, r.id, path);
  }, page)),
};
const headText = `---
inkweave: notebook
tags:
  - lecture
  - notebook
---

# Lecture notebook

Handwritten notes from the week of 14 December: calculus (pages 1–2), series and oscillations (page 3), kinetics and drug elimination (page 4), and the [[ECG and pharmacokinetics handout.pdf|ECG and pharmacokinetics handout]] annotated by hand (pages 5–7). Each day's note in \`Daily/\` links here.

`;
const textOut = serializeNotebook(headText, doc);

// The file must read back as the same notebook.
const back = parseNotebook(textOut);
if (back.warnings.length) throw new Error(`Parser warnings: ${back.warnings.join("; ")}`);
if (serializeNotebook(back.head, back.doc) !== textOut) throw new Error("The notebook does not round-trip");
writeFileSync(out, textOut);
const strokes = doc.pages.reduce((k, p) => k + p.strokes.length, 0);
const regions = doc.pages.reduce((k, p) => k + p.regions.length, 0);
for (const [i, p] of doc.pages.entries()) for (const r of p.regions) console.log(`  page ${i + 1}  ^iw-${r.id}  [[${r.target}]]`);
console.log(`${out}: ${doc.pages.length} pages, ${strokes} strokes, ${regions} links, ${(textOut.length / 1024).toFixed(0)} KB`);
