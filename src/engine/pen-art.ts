// Upright pen drawings for the pen panel, in the manner of Samsung Notes:
// a dark barrel with the nib (and the pencil's wood) in the current colour.
// Built with createElementNS: no innerHTML. Drawn in a 24 x 72 box, tip up.
import type { Pen } from "../core/types";

type Part = { d: string; fill: "ink" | "barrel" | "shine" | "metal" | "wood" | "cap" };

const BARREL = "M7 30h10v40a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z";
const SHINE = "M9 32h1.6v38H9z";

// Fills are made by tapping with the highlighter, so they borrow its art.
const ART: Record<Exclude<Pen, "fill">, Part[]> = {
  fountain: [
    { d: BARREL, fill: "barrel" },
    { d: SHINE, fill: "shine" },
    { d: "M8 22h8l1 8H7z", fill: "metal" },
    { d: "M12 2c2.6 5 4.2 10.5 4 20H8c-.2-9.5 1.4-15 4-20z", fill: "ink" },
    { d: "M11.6 8h.8v10h-.8z", fill: "barrel" },
  ],
  ballpoint: [
    { d: "M8 26h8v44a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z", fill: "barrel" },
    { d: "M9.6 28h1.4v42H9.6z", fill: "shine" },
    { d: "M8 26l3.2-16h1.6L16 26z", fill: "metal" },
    { d: "M11.2 10l.8-6 .8 6z", fill: "ink" },
    { d: "M8 58h8v3H8z", fill: "ink" },
  ],
  pencil: [
    { d: BARREL, fill: "ink" },
    { d: SHINE, fill: "shine" },
    { d: "M7 30l5-20 5 20z", fill: "wood" },
    { d: "M10.5 16l1.5-6 1.5 6z", fill: "ink" },
  ],
  calligraphy: [
    { d: BARREL, fill: "barrel" },
    { d: SHINE, fill: "shine" },
    { d: "M7 30V16l10-8v22z", fill: "ink" },
    { d: "M7 30v-3h10v3z", fill: "metal" },
  ],
  marker: [
    { d: "M6 32h12v38a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z", fill: "barrel" },
    { d: "M8 34h1.8v36H8z", fill: "shine" },
    { d: "M7.5 32l1.5-14h6l1.5 14z", fill: "cap" },
    { d: "M9.5 18l1-10 4-1.5V18z", fill: "ink" },
  ],
  // Flat tip: a square felt end. Chisel: the same body, the felt cut slanted.
  highlighter: [
    { d: "M5 34h14v36a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z", fill: "barrel" },
    { d: "M7 36h2v34H7z", fill: "shine" },
    { d: "M6.5 34l1.5-12h8l1.5 12z", fill: "cap" },
    { d: "M8.5 22V10h7v12z", fill: "ink" },
  ],
  chisel: [
    { d: "M5 34h14v36a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z", fill: "barrel" },
    { d: "M7 36h2v34H7z", fill: "shine" },
    { d: "M6.5 34l1.5-12h8l1.5 12z", fill: "cap" },
    { d: "M8.5 22V13l7-6v15z", fill: "ink" },
  ],
};

let shades = 0;

/**
 * An SVG of a pen, its nib painted in `ink` (any CSS colour). Every part is
 * drawn twice: flat, then under a left-lit gradient, so the barrels read as
 * round like Samsung's rendered pens. The gradient id is unique per drawing
 * because ids are global to the document.
 */
export function penArt(doc: Document, pen: Pen, ink: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 72");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("iw-pen-art");
  const id = `iw-shade-${++shades}`;
  const defs = doc.createElementNS(ns, "defs");
  const grad = doc.createElementNS(ns, "linearGradient");
  grad.setAttribute("id", id);
  for (const [offset, colour, opacity] of [["0", "#ffffff", "0.32"], ["0.45", "#ffffff", "0"], ["0.6", "#000000", "0"], ["1", "#000000", "0.45"]]) {
    const stop = doc.createElementNS(ns, "stop");
    stop.setAttribute("offset", offset);
    stop.setAttribute("stop-color", colour);
    stop.setAttribute("stop-opacity", opacity);
    grad.appendChild(stop);
  }
  defs.appendChild(grad);
  svg.appendChild(defs);
  for (const part of ART[pen === "fill" ? "highlighter" : pen]) {
    const p = doc.createElementNS(ns, "path");
    p.setAttribute("d", part.d);
    p.setAttribute("class", `iw-art-${part.fill}`);
    if (part.fill === "ink") p.style.fill = ink;
    svg.appendChild(p);
    if (part.fill === "shine") continue;
    const shade = doc.createElementNS(ns, "path");
    shade.setAttribute("d", part.d);
    shade.setAttribute("fill", `url(#${id})`);
    svg.appendChild(shade);
  }
  return svg;
}

// --- toolbar glyphs -----------------------------------------------------------
//
// The toolbar's pen and highlighter buttons show the nib in use, slanted like
// Samsung's strip, the body filled with the ink colour (--tool-ink). Drawn
// upright in 24 x 24 (tip at the top), then turned so the tip points down-left.
// Part kinds: "ink" fills with the ink colour, "solid" with the icon colour,
// "line" is an outline, "beam" and "glow" are the laser's red light.
type GlyphPart = ["ink" | "solid" | "line" | "beam" | "glow", string];

const BODY = (top: number, half: number) => `M${12 - half} ${top}h${2 * half}v${21.6 - top}a1.8 1.8 0 0 1-1.8 1.8h-${2 * half - 3.6}a1.8 1.8 0 0 1-1.8-1.8z`;
const withOutline = (d: string): GlyphPart[] => [["ink", d], ["line", d]];

const GLYPHS: Record<Exclude<Pen, "fill"> | "laser", GlyphPart[]> = {
  fountain: [...withOutline(BODY(12, 3)), ["line", "M9.4 12C9.4 7.2 10.8 3.8 12 1.2c1.2 2.6 2.6 6 2.6 10.8"], ["line", "M12 5.6v3.2"]],
  ballpoint: [...withOutline(BODY(10, 3)), ["line", "M9 10l2.3-6.2h1.4L15 10"], ["line", "M12 3.8V1.4"]],
  pencil: [...withOutline(BODY(9, 3)), ["line", "M9 9l3-7.6L15 9"], ["ink", "M10.9 4.2h2.2L12 1.4z"]],
  calligraphy: [...withOutline(BODY(11, 3)), ["ink", "M9 7.2l6-3.4v2.4l-6 3.4z"], ["line", "M9 11V5.6l6-3.4V11"]],
  marker: [...withOutline(BODY(11, 3.6)), ["line", "M8.4 11l1.3-3h4.6l1.3 3"], ["ink", "M10.2 8V4l3.6-1.8V8z"], ["line", "M10.2 8V4l3.6-1.8V8"]],
  highlighter: [...withOutline(BODY(12, 4)), ["line", "M8 12l1.6-4h4.8L16 12"], ["ink", "M10 8V3.4h4V8z"], ["line", "M10 8V3.4h4V8"]],
  chisel: [...withOutline(BODY(12, 4)), ["line", "M8 12l1.6-4h4.8L16 12"], ["ink", "M10 8V5.6l4-2.8V8z"], ["line", "M10 8V5.6l4-2.8V8"]],
  // A slim metal pointer, its side button, and a red dot of light past the tip.
  laser: [["solid", "M10.4 10h3.2v12a1.6 1.6 0 0 1-1.6 1.6 1.6 1.6 0 0 1-1.6-1.6z"], ["line", "M10.4 10l.6-2h2l.6 2"], ["glow", "M12 0a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z"], ["beam", "M12 2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"]],
};

const GLYPH_CLASS: Record<GlyphPart[0], string> = { ink: "iw-ink-fill", solid: "iw-fill", line: "", beam: "iw-laser-beam", glow: "iw-laser-glow" };

/** The toolbar glyph for a pen, a highlighter tip or the laser pointer. */
export function toolGlyph(doc: Document, kind: Pen | "laser"): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("iw-icon", "iw-glyph");
  svg.dataset.glyph = kind;
  const g = doc.createElementNS(ns, "g");
  g.setAttribute("transform", "rotate(-135 12 12)");
  for (const [part, d] of GLYPHS[kind === "fill" ? "highlighter" : kind]) {
    const p = doc.createElementNS(ns, "path");
    p.setAttribute("d", d);
    if (GLYPH_CLASS[part]) p.setAttribute("class", GLYPH_CLASS[part]);
    g.appendChild(p);
  }
  svg.appendChild(g);
  return svg;
}
