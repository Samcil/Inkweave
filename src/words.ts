import { extent } from "./geometry";
import type { Stroke } from "./model";
import { classify } from "./recognition";

type Box = ReturnType<typeof extent>;
type Mark = Box & { stroke: Stroke; index: number };
type Group = Box & { marks: Mark[] };
const height = (b: Box) => b.bottom - b.top;
const width = (b: Box) => b.right - b.left;
const centre = (b: Box) => (b.top + b.bottom) / 2;
const flat = (b: Box) => width(b) > 4 * height(b);
const upright = (b: Box) => height(b) > 3 * width(b);

function group(m: Mark): Group {
  return { ...m, marks: [m] };
}
function append(g: Group, m: Mark) {
  g.marks.push(m);
  g.left = Math.min(g.left, m.left);
  g.right = Math.max(g.right, m.right);
  g.top = Math.min(g.top, m.top);
  g.bottom = Math.max(g.bottom, m.bottom);
}
function typical(values: number[]) {
  values.sort((a, b) => a - b);
  return Math.max(1, values[Math.floor(values.length * 0.75)]);
}

// Start each line with full-height strokes. Dots, crossbars and punctuation
// often arrive after their neighbours and cannot reliably define a baseline.
function lines(marks: Mark[]) {
  const scale = typical(marks.map((m) => Math.max(width(m), height(m))));
  const groups: Group[] = [];
  for (const m of marks.sort((a, b) => height(b) - height(a))) {
    let candidate: Group | undefined;
    let best = Infinity;
    for (const g of groups) {
      const distance = Math.abs(centre(m) - centre(g));
      const overStem =
        m.left <= g.right + scale * 0.12 && m.right >= g.left - scale * 0.12;
      const tolerance =
        height(m) >= scale * 0.4 ? 0.48 : overStem ? 0.95 : 0.75;
      if (
        distance <= Math.max(height(g), scale * 0.75) * tolerance &&
        distance < best
      ) {
        candidate = g;
        best = distance;
      }
    }
    if (candidate) append(candidate, m);
    else groups.push(group(m));
  }
  return groups.sort((a, b) => centre(a) - centre(b));
}

// The left-to-right sweep lets a crossbar bridge two uprights in H even
// if the writer drew the bar last. Restore pen order before classification.
function glyphs(line: Group, scale: number) {
  const result: Group[] = [];
  for (const m of line.marks.sort((a, b) => a.left - b.left)) {
    const prev = result[result.length - 1];
    const tolerance =
      prev &&
      (upright(prev) || upright(m)) &&
      (height(prev) < 0.16 * scale || height(m) < 0.16 * scale)
        ? 0.12
        : 0.035;
    if (prev && m.left - prev.right <= scale * tolerance) append(prev, m);
    else result.push(group(m));
  }
  return result;
}

function symbol(g: Group, scale: number) {
  const [a, b] = g.marks;
  if (g.marks.length === 1) {
    if (
      Math.max(width(a), height(a)) < scale * 0.14 ||
      (!height(a) && !width(a))
    )
      return ".";
    if (flat(a)) return "-";
  }
  if (g.marks.length === 2) {
    if (flat(a) && flat(b)) return "=";
    const [stem, bar] = height(a) > height(b) ? [a, b] : [b, a];
    if (upright(stem)) {
      if (Math.max(width(bar), height(bar)) < 0.18 * scale) {
        if (bar.bottom < stem.top) return "i";
        if (bar.top > stem.bottom) return "!";
      }
      if (flat(bar)) {
        const crossing = (centre(bar) - stem.top) / height(stem);
        if (
          crossing > 0.37 &&
          crossing < 0.65 &&
          width(bar) > 0.55 * height(stem)
        )
          return "+";
      }
    }
  }
}

// The classifier sees one glyph at a time. Only resolve ambiguous shapes
// when the surrounding text or relative height provides evidence.
function contextual(
  chars: string[],
  i: number,
  g: Group,
  scale: number,
  numeric: boolean,
) {
  const c = chars[i];
  const neighbours = (chars[i - 1] ?? "") + (chars[i + 1] ?? "");
  if (numeric || /[+=-]/.test(neighbours)) {
    if (/[oO]/.test(c)) return "0";
    if (/[lI]/.test(c)) return "1";
    if (numeric) return c;
  }
  if (
    /[I1l]/.test(c) &&
    g.marks.length === 1 &&
    upright(g) &&
    /[a-z]/i.test(neighbours)
  )
    return i === 0 || (/[A-Z]/.test(neighbours) && !/[a-z]/.test(neighbours))
      ? "I"
      : "l";
  if (/[cCoOsSuUvVwWxXzZ0]/.test(c)) {
    if (height(g) < 0.81 * scale) return c === "0" ? "o" : c.toLowerCase();
    if (c === "0" && /[a-z]/i.test(neighbours)) return "O";
  }
  return c;
}

// Reuse predictions for immutable stroke groups while the next word is
// being written. A late crossbar, a cut or a move invalidates the group.
const predictions = new WeakMap<
  Stroke,
  { glyph: Stroke[]; choices: string[] }
>();
function predict(glyph: Stroke[]) {
  const cached = predictions.get(glyph[0]);
  if (
    cached &&
    cached.glyph.length === glyph.length &&
    glyph.every((s, i) => s === cached.glyph[i])
  )
    return cached.choices;
  const choices = classify(glyph).slice(0, 4);
  predictions.set(glyph[0], { glyph, choices });
  return choices;
}

export function recognize(
  strokes: Stroke[],
  rank: (glyph: Stroke[]) => string[] = predict,
  alternatives?: string[][],
): string {
  const marks = strokes
    .map((stroke, index) => ({ ...extent(stroke), stroke, index }))
    .filter((m) => m.stroke.points.length);
  if (!marks.length) return "";
  return lines(marks)
    .map((line) => {
      const scale = typical(
        line.marks.map((m) => Math.max(height(m), width(m))),
      );
      const groups = glyphs(line, scale);
      const chars = groups.map((g) => {
        const strokes = g.marks
          .sort((a, b) => a.index - b.index)
          .map((m) => m.stroke);
        const special = symbol(g, scale);
        const options = special ? [] : rank(strokes);
        alternatives?.push(options.slice(0, 4));
        return special ?? options[0] ?? "?";
      });
      const gaps = groups.slice(1).map((g, i) => g.left - groups[i].right);
      const sorted = gaps.slice().sort((a, b) => a - b);
      const threshold =
        gaps.length < 3
          ? scale * 0.44
          : Math.max(
              scale * 0.36,
              Math.min(
                scale * 0.65,
                sorted[Math.floor(sorted.length * 0.25)] * 2.3,
              ),
            );
      const words: string[] = [];
      let start = 0;
      for (let end = 1; end <= groups.length; end++) {
        if (end < groups.length && gaps[end - 1] <= threshold) continue;
        const word = chars.slice(start, end);
        const token = word.join("");
        const numeric =
          /^[0-9oOlI.+=-]+$/.test(token) && /[0-9+=-]/.test(token);
        words.push(
          word
            .map((_, i) =>
              contextual(word, i, groups[start + i], scale, numeric),
            )
            .join(""),
        );
        start = end;
      }
      return words.join(" ");
    })
    .join("\n");
}
