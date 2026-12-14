// Consume the UJI archive's text file from stdin. Share feature extraction
// between training and inference to prevent numerical drift.
import { readFileSync } from "node:fs";
import { alphabet, features, Glyph } from "../src/recognition/features";

function samples() {
  const lines = readFileSync(0, "utf8").split(/\r?\n/);
  const all: { glyph: Glyph; label: number; test: boolean }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("WORD ")) continue;
    const [, name, session] = lines[i].split(/\s+/);
    const label = alphabet.indexOf(name);
    if (label < 0 || name.length !== 1) continue;
    const count = Number(lines[++i].trim().split(/\s+/)[1]);
    const glyph: Glyph = [];
    for (let k = 0; k < count; k++) {
      const values = lines[++i].split("#")[1].trim().split(/\s+/).map(Number);
      const points = [];
      for (let j = 0; j < values.length; j += 2)
        points.push({ x: values[j], y: values[j + 1] });
      glyph.push({ points });
    }
    all.push({ glyph, label, test: session.startsWith("tst_") });
  }
  return all;
}

let seed = 472;
const random = () =>
  (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
function augment(glyph: Glyph) {
  const tilt = 0.52 * random(),
    rot = 0.25 * random(),
    stretch = 1 + 0.35 * random();
  return glyph.map(({ points }) => ({
    points: points.map(({ x, y }) => ({
      x: x * stretch + (tilt - rot) * y,
      y: y + rot * x,
    })),
  }));
}
const data = samples();
if (process.argv.includes("--evaluate")) {
  const { classify } =
    require("../src/recognition") as typeof import("../src/recognition");
  const held = data.filter((row) => row.test);
  let exact = 0,
    folded = 0,
    top3 = 0,
    top5 = 0;
  const start = performance.now();
  for (const { glyph, label } of held) {
    const predictions = classify(glyph);
    const answer = alphabet[label];
    exact += Number(predictions[0] === answer);
    folded += Number(predictions[0].toLowerCase() === answer.toLowerCase());
    top3 += Number(predictions.slice(0, 3).includes(answer));
    top5 += Number(predictions.slice(0, 5).includes(answer));
  }
  console.log({
    samples: held.length,
    exact,
    folded,
    top3,
    top5,
    msPerGlyph: (performance.now() - start) / held.length,
  });
} else
  for (const { glyph, label, test } of data) {
    for (let j = 0; j < (test ? 1 : 7); j++) {
      const f = features(j ? augment(glyph) : glyph);
      if (!f) throw Error("empty sample");
      const record = new Float32Array([+test, label, ...f]);
      process.stdout.write(Buffer.from(record.buffer));
    }
  }
