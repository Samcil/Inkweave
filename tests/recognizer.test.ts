import { test } from "node:test";
import * as assert from "node:assert/strict";
import { classify, rank } from "../src/recognition";

const stroke = (...points: [number, number][]) => ({
  points: points.map(([x, y]) => ({ x, y })),
});
const uppercase = [stroke([0, 10], [5, 0], [10, 10]), stroke([2, 6], [8, 6])];

test("offline classifier recognizes hand-defined letters and digits", () => {
  assert.equal(classify(uppercase)[0], "A");
  assert.equal(classify([stroke([0, 0], [10, 0], [5, 15])])[0], "7");
  assert.equal(
    classify([stroke([0, 0], [10, 0]), stroke([5, 0], [5, 15])])[0],
    "T",
  );
});

test("ranked alternatives retain case distinctions and cover the entire alphabet", () => {
  const glyph = [stroke([0, 0], [10, 10]), stroke([10, 0], [0, 10])];
  const predictions = rank(glyph);
  assert.equal(predictions.length, 62);
  assert.deepEqual(
    new Set(predictions.slice(0, 2).map((r) => r.label)),
    new Set(["x", "X"]),
  );
  assert.ok(
    Math.abs(predictions.reduce((s, r) => s + r.probability, 0) - 1) < 1e-6,
  );
  assert.deepEqual(
    predictions
      .map((r) => r.label)
      .sort()
      .join(""),
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  );
});

test("translation, uniform scaling and duplicate samples preserve ranking", () => {
  const other = uppercase.map((s) => ({
    points: s.points.flatMap(({ x, y }) =>
      Array(2).fill({ x: x * 6 + 7, y: y * 6 - 9 }),
    ),
  }));
  assert.deepEqual(classify(other), classify(uppercase));
});

test("empty, invalid or stationary ink produces no prediction", () => {
  for (const glyph of [
    [],
    [stroke()],
    [stroke([1, 1], [1, 1])],
    [stroke([0, 0], [Infinity, 0])],
  ])
    assert.deepEqual(classify(glyph), []);
});
