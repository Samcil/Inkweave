import { test } from "node:test";
import * as assert from "node:assert/strict";
import { height, width } from "../src/model";
import { closedShape, shapePoints, type Shape } from "../src/shapes";

const q = (x: number, y: number) => ({ x, y, p: 0.5 });
const modes: Shape[] = [
  "line",
  "rectangle",
  "triangle",
  "ellipse",
  "arrow",
  "auto",
];

test("explicit tools use drag endpoints and close polygons", () => {
  const path = [q(120, 70), q(700, 250), q(20, 10)];
  assert.deepEqual(shapePoints("line", path), [path[0], path[2]]);
  assert.deepEqual(shapePoints("rectangle", path), [
    q(120, 70),
    q(20, 70),
    q(20, 10),
    q(120, 10),
    q(120, 70),
  ]);
  assert.deepEqual(shapePoints("triangle", path), [
    q(70, 70),
    q(120, 10),
    q(20, 10),
    q(70, 70),
  ]);
  const ellipse = shapePoints("ellipse", path);
  assert.deepEqual(ellipse[0], ellipse[ellipse.length - 1]);
  for (const p of ellipse)
    assert.ok(
      Math.abs(Math.hypot((p.x - 70) / 50, (p.y - 40) / 30) - 1) < 1e-9,
    );
});

test("empty gestures, single taps and zero-area drags are well-defined", () => {
  for (const mode of modes) {
    assert.deepEqual(shapePoints(mode, []), []);
    assert.deepEqual(shapePoints(mode, [q(20, 10)]), [q(20, 10)]);
  }
  const path = [q(25, 25), q(25, 75)];
  assert.deepEqual(shapePoints("ellipse", path), path);
});

test("arrowheads and reversed drags stay on the page", () => {
  for (const mode of modes) {
    for (const path of [
      [q(10, 0), q(0, 0)],
      [q(width, height - 3), q(width, height)],
      [q(width, 0), q(0, height)],
    ]) {
      const points = shapePoints(mode, path);
      for (const p of points)
        assert.ok(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height);
      if (mode === "arrow") assert.deepEqual(points[1], path[1]);
    }
  }
});

test("snap noisy lines, hand-drawn rectangles begun mid-edge, triangles and ovals", () => {
  const line = [q(15, 10), q(33, 11), q(40, 9), q(100, 10)];
  assert.deepEqual(shapePoints("auto", line), [line[0], line[3]]);
  const rect = [
    q(50, 10),
    q(100, 11),
    q(100, 49),
    q(99, 90),
    q(0, 88),
    q(0, 10),
    q(48, 11),
  ];
  assert.deepEqual(
    shapePoints("auto", rect),
    shapePoints("rectangle", [q(0, 10), q(100, 90)]),
  );
  const triangle = [
    q(25, 10),
    q(51, 51),
    q(77, 90),
    q(50, 89),
    q(5, 90),
    q(24, 11),
  ];
  const result = shapePoints("auto", triangle);
  assert.equal(result.length, 4);
  assert.deepEqual(result[0], result[3]);
  const oval = Array.from({ length: 60 }, (_, i) => {
    const a = (i * Math.PI) / 30;
    return q(160 + 90 * Math.cos(a) + Math.sin(i), 85 + 40 * Math.sin(a));
  });
  const ellipse = shapePoints("auto", oval);
  assert.notEqual(ellipse, oval);
  assert.deepEqual(ellipse[0], ellipse[ellipse.length - 1]);
});

test("recognition preserves uncertain gestures and original pressures", () => {
  const box = shapePoints("rectangle", [q(50, 50), q(150, 150)]);
  for (const path of [
    [q(10, 10), q(17, 12), q(12, 17), q(10, 10)],
    [q(10, 10), q(80, 10), q(80, 60), q(10, 60)],
    [q(10, 10), q(100, 100), q(10, 100), q(100, 10), q(10, 10)],
    [...box, ...box],
    [{ x: 50, y: 70, p: 0.23 }, q(90, 75), q(95, 90), q(190, 90)],
  ])
    assert.equal(shapePoints("auto", path), path);
});

test("snap a nearly circular gesture without extending beyond the page", () => {
  const ring = Array.from({ length: 49 }, (_, i) => {
    const a = (i * Math.PI) / 24;
    return q(50 + 50 * Math.cos(a), 52 + 52 * Math.sin(a));
  });
  const circle = shapePoints("auto", ring);
  for (const p of circle)
    assert.ok(Math.abs(Math.hypot(p.x - 50, p.y - 52) - 50) < 1e-9);
  const retraced = [...ring, ...ring, ...ring.reverse()];
  assert.equal(shapePoints("auto", retraced), retraced);
});

// A short hook at the apex and a bowed base should not add corners.
const tall = [
  q(106, 78),
  q(94, 95),
  q(74, 142),
  q(57, 195),
  q(38, 252),
  q(44, 246),
  q(62, 241),
  q(91, 239),
  q(116, 239),
  q(130, 235),
  q(136, 230),
  q(130, 201),
  q(127, 164),
  q(126, 99),
  q(125, 84),
  q(118, 85),
  q(119, 78),
  q(111, 80),
];
const wide = [
  q(1063, 70),
  q(1016, 148),
  q(974, 220),
  q(986, 205),
  q(1000, 202),
  q(1023, 204),
  q(1053, 212),
  q(1076, 216),
  q(1102, 216),
  q(1120, 212),
  q(1125, 204),
  q(1116, 182),
  q(1094, 147),
  q(1082, 122),
  q(1079, 95),
  q(1069, 90),
  q(1072, 84),
  q(1063, 74),
];

test("recover hand-drawn triangles despite wavy bases and hooked ends in either direction", () => {
  for (const gesture of [tall, wide]) {
    for (const path of [gesture, [...gesture].reverse()]) {
      const result = shapePoints("auto", path);
      assert.equal(result.length, 4);
      assert.deepEqual(result[0], result[3]);
    }
  }
});

test("the pen recognises large triangles and boxes but preserves text and open or curved gestures", () => {
  const box = shapePoints("rectangle", [q(40, 45), q(210, 240)]);
  assert.equal(closedShape(tall).length, 4);
  assert.deepEqual(closedShape(box), box);
  assert.notEqual(closedShape(box), box);
  const small = tall.map(({ x, y }) => q(x / 3, y / 3));
  const asWritten = [
    [],
    [q(8, 4)],
    small,
    [q(50, 50), q(130, 50), q(230, 50)],
    [q(100, 50), q(170, 250), q(10, 250), q(76, 85)],
    [
      q(60, 50),
      q(130, 110),
      q(130, 180),
      q(70, 220),
      q(35, 174),
      q(40, 80),
      q(60, 50),
    ],
    shapePoints("ellipse", [q(100, 30), q(210, 280)]),
    [q(80, 100), q(94, 112), q(130, 180), q(189, 210), q(202, 152), q(76, 80)],
    [...box, ...box],
  ];
  for (const path of asWritten) assert.equal(closedShape(path), path);
});
