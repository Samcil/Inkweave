import { test } from "node:test";
import * as assert from "node:assert/strict";
import { PenStream, turned } from "../../src/core/pen-stream";

test("the helper's lines become strokes in fractions of the pen's range", () => {
  const s = new PenStream();
  assert.deepEqual(s.feed("r 64 c8 10\n"), []);
  assert.deepEqual(s.feed("d 00000032 00000032 00000008\nm 64 c8 10\nu\n"), [
    { phase: "down", x: 0.5, y: 0.25, pressure: 0.5 },
    { phase: "move", x: 1, y: 1, pressure: 1 },
    { phase: "up" },
  ]);
});

test("a line cut in two by the network is read once, whole", () => {
  const s = new PenStream();
  assert.deepEqual(s.feed("r 64 64 64\nd 3"), []);
  assert.deepEqual(s.feed("2 32 32"), []);
  assert.deepEqual(s.feed("\nu\n").map((r) => r.phase), ["down", "up"]);
});

test("nothing is reported without a range, and nonsense is skipped", () => {
  const s = new PenStream();
  assert.deepEqual(s.feed("d 32 32 32\nm 32 32 32\nu\n"), [], "no range yet: a position would mean nothing");
  assert.deepEqual(s.feed("r 0 64 64\nd 32 32 32\n"), [], "an empty range is no range");
  assert.deepEqual(s.feed("r 64 64 64\nd 32 zz 32\nhello\nm 32 32 32\nu\n"), [], "a stroke whose start was unreadable is left out whole");
  assert.deepEqual(s.feed("d 32 32 32\n").map((r) => r.phase), ["down"]);
});

test("a stream that ends mid-stroke lifts the pen, once", () => {
  const s = new PenStream();
  s.feed("r 64 64 64\nd 32 32 32\n");
  assert.deepEqual(s.end(), [{ phase: "up" }]);
  assert.deepEqual(s.end(), []);
});

test("the pen's own portrait corners land on the right corners of a turned screen", () => {
  // Top left of the tablet held in its natural way up, as the screen is turned.
  assert.deepEqual(turned(0, 0, 0), { x: 0, y: 0 });
  assert.deepEqual(turned(0, 0, 90), { x: 0, y: 1 });
  assert.deepEqual(turned(0, 0, 180), { x: 1, y: 1 });
  assert.deepEqual(turned(0, 0, 270), { x: 1, y: 0 });
  // A quarter in along the short side.
  assert.deepEqual(turned(0.25, 0, 90), { x: 0, y: 0.75 });
  assert.deepEqual(turned(0.25, 0, 270), { x: 1, y: 0.25 });
});
