// Keyless handwriting to text. Ink is already stroke data ("online"
// handwriting), which a stroke recogniser reads far better than a picture.
// Google's handwriting input service takes strokes without a key; this module
// groups strokes into lines, builds its request and reads its reply. The call
// itself is the host's (it needs the network).
import type { Point } from "./types";

export const HANDWRITING_URL = "https://inputtools.google.com/request?ime=handwriting&cs=1&oe=UTF-8";

type Box = { top: number; bottom: number; left: number; mid: number };

function boxOf(points: readonly Point[]): Box {
  let top = Infinity, bottom = -Infinity, left = Infinity;
  for (const p of points) {
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
    left = Math.min(left, p.x);
  }
  return { top, bottom, left, mid: (top + bottom) / 2 };
}

/**
 * Strokes grouped into lines of writing, top to bottom. Within a line the
 * strokes keep the order they were written in, which the recogniser uses.
 * A stroke joins a line when its middle falls inside the line's band (with
 * some give for descenders and the dots of i and j); otherwise it starts one.
 */
export function inkLines(strokes: readonly (readonly Point[])[]): Point[][][] {
  const items = strokes
    .map((points, order) => ({ points, order, box: boxOf(points) }))
    .filter((s) => s.points.length > 0);
  if (!items.length) return [];
  const heights = items.map((s) => s.box.bottom - s.box.top).sort((a, b) => a - b);
  // A typical letter: the median stroke, never so small that dots decide.
  const letter = Math.max(8, heights[Math.floor(heights.length / 2)]);
  const lines: { top: number; bottom: number; core: number; n: number; members: typeof items }[] = [];
  // Tall strokes first: they set the lines, then dots and dashes join the nearest.
  for (const s of [...items].sort((a, b) => b.box.bottom - b.box.top - (a.box.bottom - a.box.top))) {
    const small = s.box.bottom - s.box.top < letter * 0.5;
    const fits = (l: (typeof lines)[number]) =>
      Math.abs(s.box.mid - l.core / l.n) < letter * 0.75 ||
      (small && s.box.mid >= l.top - letter * 0.5 && s.box.mid <= l.bottom + letter * 0.25);
    const line = lines.filter(fits).sort((p, q) => Math.abs(s.box.mid - p.core / p.n) - Math.abs(s.box.mid - q.core / q.n))[0];
    if (line) {
      line.top = Math.min(line.top, s.box.top);
      line.bottom = Math.max(line.bottom, s.box.bottom);
      line.core += s.box.mid;
      line.n++;
      line.members.push(s);
    } else lines.push({ top: s.box.top, bottom: s.box.bottom, core: s.box.mid, n: 1, members: [s] });
  }
  return lines
    .sort((a, b) => a.core / a.n - b.core / b.n)
    .map((l) => l.members.sort((a, b) => a.order - b.order).map((s) => s.points.map((p) => ({ ...p }))));
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The request body for the handwriting service: one request per line. */
export function handwritingRequest(lines: readonly (readonly (readonly Point[])[])[], language = "en"): string {
  const requests = lines.map((line) => {
    const all = line.flat();
    const left = Math.min(...all.map((p) => p.x)), top = Math.min(...all.map((p) => p.y));
    const right = Math.max(...all.map((p) => p.x)), bottom = Math.max(...all.map((p) => p.y));
    return {
      writing_guide: { writing_area_width: Math.max(1, Math.round(right - left)), writing_area_height: Math.max(1, Math.round(bottom - top)) },
      ink: line.map((s) => [s.map((p) => round(p.x - left)), s.map((p) => round(p.y - top)), []]),
      language,
    };
  });
  return JSON.stringify({ options: "enable_pre_space", requests });
}

/** The best reading of each line, joined with line breaks. Throws when the service says no. */
export function handwritingReply(raw: unknown): string {
  if (!Array.isArray(raw) || raw[0] !== "SUCCESS" || !Array.isArray(raw[1]))
    throw new Error("The handwriting service could not read this ink.");
  const lines = (raw[1] as unknown[]).map((r) => (Array.isArray(r) && Array.isArray(r[1]) && typeof r[1][0] === "string" ? r[1][0] : ""));
  const text = lines.filter((l) => l.trim()).join("\n");
  if (!text) throw new Error("No words were recognised. Try selecting the ink again.");
  return text;
}

/** The service's language code from a browser locale: "en-GB" → "en", "zh-TW" kept whole. */
export function handwritingLanguage(locale: string | undefined): string {
  const l = (locale ?? "en").trim();
  if (/^zh[-_](tw|hk|hant)/i.test(l)) return "zh_TW";
  const base = l.split(/[-_]/)[0].toLowerCase();
  return /^[a-z]{2,3}$/.test(base) ? base : "en";
}
