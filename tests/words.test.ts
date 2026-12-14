import * as assert from "node:assert/strict";
import { test } from "node:test";
import type { Stroke } from "../src/model";
import { recognize } from "../src/words";

const line = (x: number, y: number, x2 = x, y2 = y): Stroke => ({
  id: "",
  points: [
    { x, y, p: 0.5 },
    { x: x2, y: y2, p: 0.5 },
  ],
});
const label = (strokes: Stroke[]) => [String(strokes.length)];

test("group crossbars and late dots without changing stroke order", () => {
  const input = [
    line(0, 5, 0, 35),
    line(20, 5, 20, 35),
    line(28, 15, 28, 35),
    line(0, 20, 20, 20),
    line(30, 6),
  ];
  const before = structuredClone(input);
  assert.equal(recognize(input, label), "3i");
  assert.deepEqual(input, before);
});

test("independent words and rows in reading order at different zoom levels", () => {
  for (const factor of [0.4, 1, 4]) {
    const input = [
      line(21, 50, 37, 73),
      line(0, 2, 16, 26),
      line(43, 0, 59, 24),
      line(0, 50, 16, 73),
    ];
    for (const stroke of input)
      for (const p of stroke.points) {
        p.x = p.x * factor + 40;
        p.y = p.y * factor + 10;
      }
    assert.equal(recognize(input, label), "1 1\n11");
  }
});

test("math operators, decimal points and contextual digits", () => {
  const ink = [
    line(0, 0, 0, 20),
    line(8, 10, 24, 10),
    line(16, 2, 16, 18),
    line(32, 0, 32, 20),
    line(39, 6, 55, 6),
    line(39, 14, 55, 14),
    line(61, 10, 76, 10),
    line(82, 0, 94, 20),
    line(98, 20),
    line(102, 0, 114, 20),
  ];
  assert.equal(
    recognize(ink, (strokes) => [strokes[0].points[0].x < 40 ? "I" : "O"]),
    "1+1=-0.0",
  );
});

test("short round letters are lower case and an uncrossed t stem gets its late bar", () => {
  const ink = [
    line(2, 0, 14, 30),
    line(19, 12, 34, 30),
    line(46, 2, 46, 30),
    line(39, 10, 53, 10),
  ];
  assert.equal(
    recognize(ink, (strokes) => [strokes.length === 2 ? "t" : "O"]),
    "Oot",
  );
});

test("ignore empty strokes, preserve isolated punctuation and unknown glyphs", () => {
  assert.equal(recognize([]), "");
  assert.equal(recognize([{ id: "", points: [] }]), "");
  assert.equal(recognize([line(4, 4)]), ".");
  assert.equal(
    recognize([line(3, 3, 18, 23)], () => []),
    "?",
  );
});

test("an isolated dotted i joins across the vertical pen lift", () => {
  assert.equal(recognize([line(10, 17, 10, 37), line(10, 9)], label), "i");
});

test("numeric hints stay within a word and repeated zeroes stay numeric", () => {
  const ink = [line(0, 0, 12, 20), line(18, 0, 30, 20), line(50, 0, 62, 20)];
  assert.equal(
    recognize(ink, (s) => [s[0].points[0].x === 0 ? "0" : "O"]),
    "00 O",
  );
});

test("local classifier and segmentation read two printed lines", () => {
  const strokes = [
    line(0, 5, 0, 35),
    line(20, 5, 20, 35),
    line(28, 15, 28, 35),
    line(0, 20, 20, 20),
    line(30, 6),
    line(0, 52, 0, 72),
    line(8, 62, 24, 62),
    line(16, 54, 16, 70),
    line(32, 52, 32, 72),
    line(39, 58, 55, 58),
    line(39, 66, 55, 66),
  ];
  assert.equal(recognize(strokes), "Hi\n1+1=");
});
