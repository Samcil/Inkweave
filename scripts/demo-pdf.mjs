// Print the tutorial handout PDF used for the PDF-annotation workflow.
//
//   node scripts/demo-pdf.mjs   -> docs/demo-vault/Tutorial demo/Handouts/ECG and pharmacokinetics handout.pdf
//
// Renders an A4 handout (ECG basics, pharmacokinetics, practice questions) from
// inline HTML and SVG with Chrome's page.pdf(). No network: system fonts only.
// Chrome or Edge is found as in browser.mjs; set CHROME_PATH to override.
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "docs/demo-vault/Tutorial demo/Handouts/ECG and pharmacokinetics handout.pdf");

const candidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) throw new Error("No Chromium found. Set CHROME_PATH.");

// ---- ECG model: one beat as a sum of Gaussian bumps (time in s, voltage in mV).
// PR ~0.13 s, QRS ~0.07 s, QT ~0.35 s: a normal adult beat.
const bump = (t, c, w, a) => a * Math.exp(-(((t - c) / w) ** 2));
const beat = (t) =>
  bump(t, 0.1, 0.025, 0.15) + // P
  bump(t, 0.19, 0.008, -0.1) + // Q
  bump(t, 0.21, 0.01, 1.2) + // R
  bump(t, 0.23, 0.009, -0.25) + // S
  bump(t, 0.42, 0.045, 0.3); // T
const RR = 0.8; // 75 beats per minute

/** SVG path of the trace over [0, seconds], x scaled by mmPerS, y by mmPerMv. */
function trace(seconds, mmPerS, mmPerMv, baseline) {
  const pts = [];
  for (let t = 0; t <= seconds + 1e-9; t += 0.002) {
    const v = beat(t % RR);
    pts.push(`${(t * mmPerS).toFixed(2)},${(baseline - v * mmPerMv).toFixed(2)}`);
  }
  return `M${pts.join("L")}`;
}

function grid(w, h) {
  const lines = [];
  for (let x = 0; x <= w; x++)
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" class="${x % 5 ? "g1" : "g5"}"/>`);
  for (let y = 0; y <= h; y++)
    lines.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" class="${y % 5 ? "g1" : "g5"}"/>`);
  return lines.join("");
}

// Rhythm strip at standard speed: 25 mm/s, 10 mm/mV, 4.8 s (fits the text column).
const stripW = 120,
  stripH = 30;
const strip = `<svg viewBox="0 0 ${stripW} ${stripH}" width="${stripW}mm" height="${stripH}mm" role="img" aria-label="Rhythm strip">
  ${grid(stripW, stripH)}
  <path d="${trace(4.8, 25, 10, 20)}" class="ecg"/>
</svg>`;

// One beat enlarged (150 mm/s, 40 mm/mV, first 0.62 s) with labels. Units are mm.
const S = 150,
  V = 40,
  base = 58,
  shown = 0.62;
const X = (t) => t * S;
const Y = (mv) => base - mv * V;
const bracket = (t0, t1, y, label) =>
  `<path d="M${X(t0)},${y - 2}V${y}H${X(t1)}V${y - 2}" class="br"/>` +
  `<text x="${(X(t0) + X(t1)) / 2}" y="${y + 4}" class="lab" text-anchor="middle">${label}</text>`;
const big = `<svg viewBox="-3 0 ${X(shown) + 6} 96" width="${X(shown) + 6}mm" height="96mm" role="img" aria-label="One ECG beat, labelled">
  <line x1="0" y1="${base}" x2="${X(shown)}" y2="${base}" class="axis"/>
  <path d="${trace(shown, S, V, base)}" class="ecg"/>
  <text x="${X(0.1)}" y="${Y(0.15) - 2.5}" class="wave" text-anchor="middle">P</text>
  <text x="${X(0.19) - 1.5}" y="${Y(-0.1) + 1.5}" class="wave" text-anchor="end">Q</text>
  <text x="${X(0.21)}" y="${Y(1.2) - 2}" class="wave" text-anchor="middle">R</text>
  <text x="${X(0.23) + 1.5}" y="${Y(-0.25) + 1.5}" class="wave">S</text>
  <text x="${X(0.42)}" y="${Y(0.3) - 2.5}" class="wave" text-anchor="middle">T</text>
  ${bracket(0.05, 0.175, 74, "PR interval")}
  ${bracket(0.245, 0.33, 74, "ST segment")}
  ${bracket(0.175, 0.245, 82, "QRS")}
  ${bracket(0.175, 0.52, 90, "QT interval")}
</svg>`;

// Pharmacokinetic decay curve: C = 10 e^{-0.1 t} mg/L over 24 h.
const PW = 120,
  PH = 70,
  px = (t) => 12 + (t / 24) * (PW - 18),
  py = (c) => PH - 10 - (c / 10) * (PH - 18);
const curve = [];
for (let t = 0; t <= 24.001; t += 0.25) curve.push(`${px(t).toFixed(2)},${py(10 * Math.exp(-0.1 * t)).toFixed(2)}`);
const half = Math.LN2 / 0.1;
const ticksT = [0, 6, 12, 18, 24]
  .map((t) => `<line x1="${px(t)}" y1="${py(0)}" x2="${px(t)}" y2="${py(0) + 1.5}" class="axis"/><text x="${px(t)}" y="${py(0) + 5}" class="tick" text-anchor="middle">${t}</text>`)
  .join("");
const ticksC = [0, 2.5, 5, 7.5, 10]
  .map((c) => `<line x1="${px(0) - 1.5}" y1="${py(c)}" x2="${px(0)}" y2="${py(c)}" class="axis"/><text x="${px(0) - 2.5}" y="${py(c) + 1.2}" class="tick" text-anchor="end">${c}</text>`)
  .join("");
const halfLines = [1, 2]
  .map((n) => {
    const t = n * half,
      c = 10 / 2 ** n;
    return `<path d="M${px(0)},${py(c)}H${px(t)}V${py(0)}" class="dash"/>`;
  })
  .join("");
const pk = `<svg viewBox="0 0 ${PW} ${PH}" width="${PW}mm" height="${PH}mm" role="img" aria-label="Drug concentration falling exponentially">
  <path d="M${px(0)},${py(10.6)}V${py(0)}H${px(24.5)}" class="axis"/>
  ${ticksT}${ticksC}${halfLines}
  <path d="M${curve.join("L")}" class="pk"/>
  <text x="${px(half) + 1}" y="${py(5) - 1.5}" class="lab">one half-life (6.9 h)</text>
  <text x="${px(2 * half) + 1}" y="${py(2.5) - 1.5}" class="lab">two half-lives</text>
  <text x="${(px(0) + px(24)) / 2}" y="${PH - 1}" class="lab" text-anchor="middle">time after dose (h)</text>
  <text x="3" y="${py(5)}" class="lab" text-anchor="middle" transform="rotate(-90 3 ${py(5)})">C (mg/L)</text>
</svg>`;

const footer = (n) =>
  `<footer><span>Inkweave tutorial demo · example notes for learning; not clinical advice</span><span>${n} / 3</span></footer>`;

const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>ECG and pharmacokinetics handout</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 10.5pt/1.45 Georgia, "Times New Roman", serif; color: #1d1d1f; }
  .sheet { width: 210mm; height: 297mm; padding: 16mm 14mm 14mm 16mm; display: grid;
    grid-template-columns: 1fr 48mm; grid-template-rows: auto 1fr auto; column-gap: 8mm;
    page-break-after: always; break-after: page; overflow: hidden; }
  .sheet:last-child { page-break-after: auto; break-after: auto; }
  header { grid-column: 1 / 3; border-bottom: 1.2pt solid #1d1d1f; margin-bottom: 5mm; display: flex;
    justify-content: space-between; align-items: baseline; font: 9pt Arial, sans-serif; color: #555; }
  header b { font: bold 15pt Georgia, serif; color: #1d1d1f; }
  main { grid-column: 1; }
  aside { grid-column: 2; border-left: 0.6pt solid #bbb; padding-left: 4mm; font: 8pt Arial, sans-serif; color: #999; }
  footer { grid-column: 1 / 3; display: flex; justify-content: space-between; font: 8pt Arial, sans-serif; color: #777;
    border-top: 0.5pt solid #bbb; padding-top: 2mm; }
  h2 { font-size: 12.5pt; margin: 0 0 2mm; } h3 { font-size: 11pt; margin: 4mm 0 1.5mm; }
  p { margin: 0 0 2.5mm; }
  .eq { font: italic 11.5pt "Cambria Math", Cambria, Georgia, serif; text-align: center; margin: 3mm 0; }
  .box { border: 0.6pt solid #888; border-radius: 1.5mm; padding: 2.5mm 3mm; margin: 3mm 0; background: #f6f6f4; }
  .write { border: 0.6pt dashed #aaa; border-radius: 1.5mm; margin: 2mm 0 4mm; position: relative; }
  .write::before { content: "Your working"; position: absolute; top: 1mm; left: 2mm; font: 7.5pt Arial, sans-serif; color: #aaa; }
  figure { margin: 2mm 0 3mm; } figcaption { font: 8.5pt Arial, sans-serif; color: #555; margin-top: 1mm; }
  table { border-collapse: collapse; font-size: 9.5pt; margin: 2mm 0; }
  td, th { border: 0.5pt solid #aaa; padding: 1mm 2.5mm; text-align: left; }
  svg { display: block; }
  .g1 { stroke: #f3c2c2; stroke-width: 0.12; } .g5 { stroke: #e08f8f; stroke-width: 0.3; }
  .ecg { fill: none; stroke: #111; stroke-width: 0.45; stroke-linejoin: round; }
  .pk { fill: none; stroke: #1f5fa8; stroke-width: 0.6; }
  .axis { fill: none; stroke: #444; stroke-width: 0.3; }
  .br { fill: none; stroke: #b03a2e; stroke-width: 0.35; }
  .dash { fill: none; stroke: #888; stroke-width: 0.3; stroke-dasharray: 1 1; }
  .wave { font: bold 4.2px Arial, sans-serif; fill: #b03a2e; }
  .lab { font: 3.2px Arial, sans-serif; fill: #333; } .tick { font: 2.8px Arial, sans-serif; fill: #444; }
  ol { padding-left: 5mm; margin: 0; } li { margin-bottom: 1mm; }
</style></head><body>

<section class="sheet">
  <header><b>ECG basics</b><span>Handout 1 of 2 · Cardiology</span></header>
  <main>
    <p>The electrocardiogram records, from the skin, the small voltages produced as a wave of depolarisation spreads through the heart and then recovers. Each deflection matches an electrical event; the mechanical events of the cardiac cycle follow a fraction of a second later.</p>
    <figure>${big}<figcaption>Figure 1. One normal beat, enlarged six times (150 mm/s). P: atrial depolarisation. QRS: ventricular depolarisation. T: ventricular repolarisation.</figcaption></figure>
    <h3>Reading the paper</h3>
    <p>At the standard speed of 25 mm/s, one small square (1 mm) is 0.04 s and one large square (5 mm) is 0.20 s. At the standard gain, 10 mm of height is 1 mV.</p>
    <table><tr><th>Measure</th><th>Usual adult range</th></tr>
      <tr><td>PR interval</td><td>0.12–0.20 s (3–5 small squares)</td></tr>
      <tr><td>QRS duration</td><td>under 0.12 s (3 small squares)</td></tr>
      <tr><td>Resting heart rate</td><td>60–100 beats/min</td></tr></table>
    <figure>${strip}<figcaption>Figure 2. Rhythm strip at 25 mm/s and 10 mm/mV (4.8 s shown). Measure the rate, PR interval and QRS width.</figcaption></figure>
    <h3>Rate and corrected QT</h3>
    <p>For a regular rhythm, rate = 300 ÷ (large squares between R waves). The QT interval shortens as the rate rises, so it is corrected for rate (Bazett):</p>
    <p class="eq">QTc = QT ÷ √RR &nbsp;&nbsp;(RR in seconds)</p>
  </main>
  <aside>Notes</aside>
  ${footer(1)}
</section>

<section class="sheet">
  <header><b>Pharmacokinetics</b><span>Handout 2 of 2 · Pharmacology</span></header>
  <main>
    <p>Most drugs at normal doses are eliminated by <i>first-order</i> kinetics: a constant fraction of the drug in the body is removed per unit time. After an intravenous bolus, the plasma concentration therefore falls exponentially, exactly like a first-order chemical reaction.</p>
    <p class="eq">C(t) = C<sub>0</sub> e<sup>−kt</sup>, &nbsp;&nbsp; C<sub>0</sub> = Dose ÷ V<sub>d</sub>, &nbsp;&nbsp; k = CL ÷ V<sub>d</sub></p>
    <p>V<sub>d</sub>, the volume of distribution, is the volume that would contain the whole dose at the plasma concentration. CL, the clearance, is the volume of plasma cleared of drug per unit time. Together they fix the half-life:</p>
    <p class="eq">t<sub>½</sub> = ln 2 ÷ k = 0.693 V<sub>d</sub> ÷ CL</p>
    <figure>${pk}<figcaption>Figure 3. A 400 mg bolus with V<sub>d</sub> = 40 L and CL = 4 L/h: C<sub>0</sub> = 10 mg/L, k = 0.1 per hour, t<sub>½</sub> = 6.9 h.</figcaption></figure>
    <div class="box"><b>Key points</b>
      <ol><li>Each half-life halves the concentration, whatever it started at.</li>
      <li>Steady state on regular dosing is reached after about 4–5 half-lives.</li>
      <li>Maintenance dose rate = CL × target concentration; loading dose = V<sub>d</sub> × target concentration (divide by bioavailability F for oral doses).</li>
      <li>If elimination saturates (ethanol; phenytoin at higher doses), kinetics become zero order and concentrations can rise steeply.</li></ol></div>
    <p>Area under the curve: AUC = C<sub>0</sub> ÷ k = Dose ÷ CL.</p>
  </main>
  <aside>Notes</aside>
  ${footer(2)}
</section>

<section class="sheet">
  <header><b>Practice questions</b><span>Write your answers by hand</span></header>
  <main>
    <p><b>1.</b> In Figure 2, the R waves are 4 large squares apart. What is the heart rate?</p>
    <div class="write" style="height:30mm"></div>
    <p><b>2.</b> The QT interval in Figure 2 measures 0.36 s. Calculate the QTc.</p>
    <div class="write" style="height:34mm"></div>
    <p><b>3.</b> A drug has V<sub>d</sub> = 40 L and CL = 4 L/h. What is its half-life, and what fraction of a dose remains after 24 h?</p>
    <div class="write" style="height:40mm"></div>
    <p><b>4.</b> Show that AUC = Dose ÷ CL by integrating C(t) from 0 to ∞.</p>
    <div class="write" style="height:44mm"></div>
    <p><b>5.</b> Sketch the curve of Figure 3 again for a patient whose clearance has halved. What happens to the half-life?</p>
    <div class="write" style="height:40mm"></div>
  </main>
  <aside>Notes</aside>
  ${footer(3)}
</section>
</body></html>`;

mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  // Block every request: the handout must not depend on the network.
  await page.route("**/*", (route) => route.abort());
  await page.setContent(html, { waitUntil: "load" });
  await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
} finally {
  await browser.close();
}
console.log(`${out} (${(statSync(out).size / 1024).toFixed(0)} KB)`);
