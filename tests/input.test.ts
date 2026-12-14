import { test } from "node:test";
import * as assert from "node:assert/strict";
import { bind } from "../src/input";
import { Point, Tool, tools } from "../src/model";

function setup(allowEraser = true) {
  const captures = new Set<number>();
  const canvas = {
    setPointerCapture(id: number) {
      captures.add(id);
    },
    hasPointerCapture(id: number) {
      return captures.has(id);
    },
    releasePointerCapture(id: number) {
      captures.delete(id);
    },
    getBoundingClientRect: () => ({
      left: 100,
      top: 50,
      width: 600,
      height: 400,
    }),
  } as unknown as HTMLCanvasElement;
  const strokes: { tool: Tool; path: Point[] }[] = [];
  const previews: number[] = [];
  const hovers: (string | null)[] = [];
  const eraser = { ...tools[2], name: "precision" };
  let cancelled = 0;
  const cleanup = bind(
    canvas,
    () => tools[0],
    (t) => allowEraser || t !== eraser,
    (tool, path) => strokes.push({ tool, path }),
    () => cancelled++,
    {
      eraser: () => eraser,
      hover: (tool, p) => hovers.push(p ? tool.name : null),
      preview: (_, path) => previews.push(path.length),
      start: (tool, p) => (p.x === 100 ? tools[1] : tool),
    },
  );
  const event = (options: Partial<PointerEvent> = {}) =>
    ({
      pointerType: "pen",
      pointerId: 14,
      button: 0,
      buttons: 1,
      clientX: 120,
      clientY: 80,
      pressure: 0.4,
      preventDefault() {},
      ...options,
    }) as PointerEvent;
  const down = (options?: Partial<PointerEvent>) =>
    canvas.onpointerdown!(event(options));
  const move = (options?: Partial<PointerEvent>) =>
    canvas.onpointermove!(event(options));
  const up = (options?: Partial<PointerEvent>) =>
    canvas.onpointerup!(event({ buttons: 0, pressure: 0, ...options }));
  return {
    down,
    move,
    up,
    event,
    canvas,
    cleanup,
    strokes,
    previews,
    hovers,
    eraser,
    captures,
    cancelled: () => cancelled,
  };
}
test("coalesced samples retain order and pressure in model coordinates with one preview per move", () => {
  const { down, move, up, event, previews, strokes } = setup();
  down();
  move({
    clientX: 128,
    pressure: 0.8,
    getCoalescedEvents: () => [
      event({ clientX: 122, pressure: 0.2 }),
      event({ clientX: 128, pressure: 0.8 }),
    ],
  });
  up({ clientX: 135 });
  assert.deepEqual(previews, [1, 3]);
  assert.deepEqual(strokes[0].path, [
    { x: 40, y: 60, p: 0.4 },
    { x: 44, y: 60, p: 0.2 },
    { x: 56, y: 60, p: 0.8 },
    { x: 70, y: 60, p: 0.8 },
  ]);
});
test("barrel hover alone makes no marks, subsequent tip contact erases without bridging hovering motions", () => {
  const { down, move, up, strokes, hovers, eraser } = setup();
  down({ button: 2, buttons: 2, pressure: 0 });
  move({ buttons: 3, clientX: 200 });
  move({ buttons: 3, clientX: 201 });
  move({ buttons: 2, pressure: 0, clientX: 300 });
  up({ button: 2 });
  down();
  up();
  assert.deepEqual(hovers, ["precision", null, "precision", null]);
  assert.equal(strokes[0].tool, eraser);
  assert.deepEqual(
    strokes[0].path.map((p) => p.x),
    [200, 202],
  );
  assert.equal(strokes[1].tool, tools[0]);
});
test("switching while writing uses the temporary eraser without a trailing dot", () => {
  const { down, move, up, strokes, eraser } = setup();
  down();
  move({ clientX: 121 });
  move({ button: 2, buttons: 3, clientX: 123 });
  move({ buttons: 3, clientX: 130 });
  move({ button: 2, buttons: 1, clientX: 130 });
  up({ clientX: 130 });
  assert.deepEqual(
    strokes.map((s) => s.tool),
    [tools[0], eraser],
  );
});
test("inverted tip and disabled shortcut, palm rejection and cancellation", () => {
  const { down, move, up, canvas, strokes, event, eraser, cancelled } = setup();
  down({ button: 5, buttons: 32 });
  move({ pointerType: "touch", pointerId: 1, clientX: 155 });
  up({ button: 5 });
  down();
  canvas.onlostpointercapture!(event());
  up();
  assert.equal(cancelled(), 1);
  assert.equal(strokes.length, 1);
  assert.equal(strokes[0].tool, eraser);
  assert.equal(strokes[0].path.length, 1);
  const disabled = setup(false);
  disabled.down({ button: 5, buttons: 32 });
  disabled.up();
  assert.equal(disabled.strokes.length, 0);
});
test("mouse primary supports tool substitution and cleanup releases capture", () => {
  const { canvas, strokes, captures, down, up, cleanup } = setup();
  down({ pointerType: "mouse", button: 2, buttons: 2 });
  up();
  down({ pointerType: "mouse", clientX: 150 });
  up({ pointerType: "mouse", clientX: 150 });
  assert.equal(strokes.length, 1);
  assert.equal(strokes[0].tool, tools[1]);
  assert.equal(strokes[0].path[0].p, 0.5);
  down();
  cleanup();
  assert.equal(canvas.onpointermove, null);
  assert.equal(captures.size, 0);
});

test("a cancelled barrel gesture cannot restart from stale motion", () => {
  const { down, move, canvas, event, up, strokes } = setup();
  down({ button: 2, buttons: 2, pressure: 0 });
  move({ buttons: 3 });
  canvas.onpointercancel!(event());
  move({ buttons: 3 });
  up();
  assert.deepEqual(strokes, []);
});
