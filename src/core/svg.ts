// Static SVG for linked excerpts. These files are real vault attachments, so
// block embeds of a link show the handwriting even without the plugin.
import { bounds } from "./geometry";
import { beneath, strokeOpacity, strokeOutline, svgPath } from "./outline";
import type { Page, Region, Stroke } from "./types";

const PAD = 12;

/** Theme-neutral colour for "auto" ink. currentColor follows the note text in Obsidian. */
function fill(s: Stroke) {
  return s.style.color === "auto" ? "currentColor" : s.style.color;
}

export function regionSvg(page: Page, region: Region): string | undefined {
  const chosen = new Set(region.ids);
  const strokes = page.strokes.filter((s) => chosen.has(s.id));
  const box = bounds(strokes, region.ids);
  if (!box) return undefined;
  const pad = PAD + Math.max(...strokes.map((s) => s.style.width));
  const x = box.x - pad,
    y = box.y - pad,
    w = box.w + 2 * pad,
    h = box.h + 2 * pad;
  // Highlighters first so they sit beneath the ink, as on the page.
  const ordered = [
    ...strokes.filter((s) => beneath(s.style)),
    ...strokes.filter((s) => !beneath(s.style)),
  ];
  const paths = ordered
    .map((s) => {
      const o = strokeOpacity(s.style);
      const opacity = o < 1 ? ` fill-opacity="${o}"` : "";
      return `<path d="${svgPath(strokeOutline(s))}" fill="${fill(s)}"${opacity}/>`;
    })
    .join("");
  const r = (n: number) => Math.round(n * 10) / 10;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r(x)} ${r(y)} ${r(w)} ${r(h)}" ` +
    `width="${Math.ceil(w)}" height="${Math.ceil(h)}" data-inkweave-region="${region.id}">` +
    `<style>svg{color:#1e1e1e}@media (prefers-color-scheme:dark){svg{color:#e6e6e6}}</style>` +
    paths +
    `</svg>`
  );
}

/** Content signature: regenerate a preview only when its ink changed. */
export function regionSignature(page: Page, region: Region): string {
  const chosen = new Set(region.ids);
  return page.strokes
    .filter((s) => chosen.has(s.id))
    .map((s) => `${s.id}:${s.points.length}:${s.style.pen}:${s.style.color}:${s.style.width}:${s.style.dash ?? ""}:${s.style.opacity ?? ""}:${s.points[0]?.x}:${s.points[0]?.y}`)
    .join("|");
}
