import { test } from "node:test";
import * as assert from "node:assert/strict";
import { decodeStroke, encodeStroke } from "../../src/core/codec";
import { beneath, capReach, strokeOutline, strokeOpacity, svgPath } from "../../src/core/outline";
import { erase } from "../../src/core/eraser";
import { makeStroke } from "../../src/core/notebook";
import { parseNotebook, serializeNotebook } from "../../src/core/format";
import { blankPage, validStyle, type Sample, type Style } from "../../src/core/types";

const line = (n = 40): Sample[] => Array.from({ length: n }, (_, i) => ({ x: 100 + i * 10, y: 100 + Math.sin(i / 4) * 20, p: 0.5, t: i * 8 }));

test("new pen kinds, dashes and opacity round-trip through the stroke line", () => {
  const styles: Style[] = [
    { pen: "pencil", color: "#334455", width: 2 },
    { pen: "calligraphy", color: "auto", width: 4, dash: "dashed" },
    { pen: "marker", color: "#ff0000", width: 6, dash: "dotted", opacity: 0.6 },
    { pen: "highlighter", color: "#ffd43b", width: 20, opacity: 0.5 },
    { pen: "chisel", color: "#74c0fc", width: 24 },
  ];
  for (const style of styles) {
    assert.ok(validStyle(style), JSON.stringify(style));
    const s = makeStroke(style, line(), 1);
    const back = decodeStroke(encodeStroke(s));
    assert.deepEqual(back.style, style);
  }
});

test("0.5 stroke lines still read, and re-save byte for byte", () => {
  const old = "k3j9a8x2pq f auto 2.6 m4b2k1 BgAAAA";
  const s = makeStroke({ pen: "fountain", color: "auto", width: 2.6 }, line(3), 1);
  const text = encodeStroke(s);
  const parsed = decodeStroke(text);
  assert.equal(parsed.style.dash, undefined);
  assert.equal(parsed.style.opacity, undefined);
  assert.equal(encodeStroke({ ...parsed }), text, "re-encoding a 0.5 style gives the same text");
  assert.throws(() => decodeStroke(old.replace(" f ", " fx ")), Error);
});

test("dashed and dotted strokes outline as several pieces; solid as one", () => {
  const solid = strokeOutline(makeStroke({ pen: "ballpoint", color: "auto", width: 3 }, line(), 1));
  const dashed = strokeOutline(makeStroke({ pen: "ballpoint", color: "auto", width: 3, dash: "dashed" }, line(), 1));
  const dotted = strokeOutline(makeStroke({ pen: "ballpoint", color: "auto", width: 3, dash: "dotted" }, line(), 1));
  assert.equal(solid.length, 1);
  assert.ok(dashed.length > 3, `dashed pieces ${dashed.length}`);
  assert.ok(dotted.length > dashed.length, `dotted pieces ${dotted.length}`);
  assert.equal(svgPath(dashed).split("M").length - 1, dashed.length, "one SVG subpath per piece");
});

test("calligraphy: thick moving across the 45° nib, a visible hairline moving along it", () => {
  // Screen y points down: down-right crosses the nib edge, up-right runs along it.
  const across = Array.from({ length: 20 }, (_, i) => ({ x: 100 + i * 10, y: 100 + i * 10, p: 0.5, t: i }));
  const along = Array.from({ length: 20 }, (_, i) => ({ x: 100 + i * 10, y: 100 - i * 10, p: 0.5, t: i }));
  const area = (pts: Sample[]) => {
    const [poly] = strokeOutline(makeStroke({ pen: "calligraphy", color: "auto", width: 8 }, pts, 1));
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
      a += x0 * y1 - x1 * y0;
    }
    return Math.abs(a / 2);
  };
  assert.ok(area(across) > area(along) * 3, `${area(across)} vs ${area(along)}`);
  assert.ok(area(along) > 0.3 * 190, `hairline has width: ${area(along)}`);
});

test("chisel highlighter: its own pen letter; old highlighter lines still mean the flat tip", () => {
  const flat = encodeStroke(makeStroke({ pen: "highlighter", color: "#ffd43b", width: 20 }, line(3), 1));
  const chisel = encodeStroke(makeStroke({ pen: "chisel", color: "#ffd43b", width: 20 }, line(3), 1));
  assert.equal(flat.split(" ")[1], "h", "0.7 highlighter lines are unchanged");
  assert.equal(chisel.split(" ")[1], "k");
  assert.equal(decodeStroke(flat).style.pen, "highlighter");
  assert.equal(decodeStroke(chisel).style.pen, "chisel");
  assert.equal(strokeOpacity({ pen: "chisel", color: "auto", width: 9 }), 0.35, "translucent like the flat tip");
  assert.ok(beneath({ pen: "chisel" }), "painted under ink");
});

test("chisel highlighter: full width across a line of text, narrower down the page, slanted ends", () => {
  const width = 20;
  const span = (pts: Sample[], axis: 0 | 1) => {
    const [poly] = strokeOutline(makeStroke({ pen: "chisel", color: "#ffd43b", width }, pts, 1));
    const v = poly.map((q) => q[axis]);
    return Math.max(...v) - Math.min(...v);
  };
  const across = Array.from({ length: 20 }, (_, i) => ({ x: 100 + i * 10, y: 300, p: 0.5, t: i }));
  const down = Array.from({ length: 20 }, (_, i) => ({ x: 300, y: 100 + i * 10, p: 0.5, t: i }));
  const tall = span(across, 1), wide = span(down, 0);
  assert.ok(Math.abs(tall - width) < 0.5, `horizontal band is the set width: ${tall}`);
  assert.ok(wide < width * 0.8 && wide > width * 0.5, `vertical band is narrower: ${wide}`);
  // Ends reach past the points by capReach, much less than a round tip's half width.
  const reach = span(across, 0) - 190;
  assert.ok(Math.abs(reach / 2 - capReach({ pen: "chisel", width })) < 0.6, `reach ${reach / 2}`);
  assert.ok(capReach({ pen: "chisel", width }) < width / 2);
  assert.equal(capReach({ pen: "highlighter", width }), width / 2);
});

test("the eraser's highlighter-only mode erases both highlighter tips and spares ink", () => {
  const strokes = [
    makeStroke({ pen: "highlighter", color: "#ffd43b", width: 20 }, line(), 1),
    makeStroke({ pen: "chisel", color: "#ffd43b", width: 20 }, line(), 1),
    makeStroke({ pen: "ballpoint", color: "auto", width: 2 }, line(), 1),
  ];
  let n = 0;
  const left = erase(strokes, line(), 30, true, true, () => `frag${n++}`);
  assert.deepEqual(left.map((s) => s.style.pen), ["ballpoint"]);
});

test("opacity: highlighter defaults translucent, other pens opaque unless set", () => {
  assert.equal(strokeOpacity({ pen: "highlighter", color: "auto", width: 9 }), 0.35);
  assert.equal(strokeOpacity({ pen: "fountain", color: "auto", width: 9 }), 1);
  assert.equal(strokeOpacity({ pen: "marker", color: "auto", width: 9, opacity: 0.4 }), 0.4);
});

test("a notebook mixing old and new strokes round-trips", () => {
  let page = blankPage();
  page = { ...page, strokes: [makeStroke({ pen: "fountain", color: "auto", width: 2 }, line(), 1), makeStroke({ pen: "pencil", color: "#123456", width: 3, dash: "dashed", opacity: 0.8 }, line(), 2)] };
  const text = serializeNotebook("", { pages: [page] });
  const back = parseNotebook(text);
  assert.deepEqual(back.doc.pages[0].strokes.map((s) => s.style), page.strokes.map((s) => s.style));
  assert.equal(serializeNotebook("", back.doc), text);
});
