import { test } from "node:test";
import * as assert from "node:assert/strict";
import { hexToHsv, hsvToHex, normaliseHex } from "../../src/core/colour";

test("hex text is normalised, and anything else is refused", () => {
  assert.equal(normaliseHex("#FF8800"), "#ff8800");
  assert.equal(normaliseHex("f80"), "#ff8800");
  assert.equal(normaliseHex("  #1e1e1e "), "#1e1e1e");
  for (const bad of ["", "#12345", "red", "#ggg000", "#1234567"]) assert.equal(normaliseHex(bad), undefined, bad);
});

test("primaries and greys map to the expected hue, saturation and value", () => {
  assert.deepEqual(hexToHsv("#ff0000"), { h: 0, s: 1, v: 1 });
  assert.deepEqual(hexToHsv("#00ff00"), { h: 120, s: 1, v: 1 });
  assert.deepEqual(hexToHsv("#0000ff"), { h: 240, s: 1, v: 1 });
  assert.deepEqual(hexToHsv("#000000"), { h: 0, s: 0, v: 0 });
  const grey = hexToHsv("#808080");
  assert.equal(grey.s, 0);
  assert.ok(Math.abs(grey.v - 128 / 255) < 1e-9);
});

test("every palette colour survives hex → hsv → hex exactly", () => {
  const colours = ["#e03131", "#f08c00", "#fab005", "#2f9e44", "#1971c2", "#7048e8", "#c2255c", "#1e1e1e", "#868e96", "#ffffff", "#00ffff", "#ff00ff"];
  for (const c of colours) assert.equal(hsvToHex(hexToHsv(c)), c);
  // And a sweep of the whole cube, every 17th step.
  for (let r = 0; r < 256; r += 17)
    for (let g = 0; g < 256; g += 17)
      for (let b = 0; b < 256; b += 17) {
        const hex = `#${[r, g, b].map((k) => k.toString(16).padStart(2, "0")).join("")}`;
        assert.equal(hsvToHex(hexToHsv(hex)), hex);
      }
});

test("out-of-range input is clamped, and hue wraps", () => {
  assert.equal(hsvToHex({ h: 360, s: 1, v: 1 }), "#ff0000");
  assert.equal(hsvToHex({ h: -120, s: 1, v: 1 }), "#0000ff");
  assert.equal(hsvToHex({ h: 0, s: 2, v: -1 }), "#000000");
});
