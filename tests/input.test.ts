import { test } from "node:test";
import * as assert from "node:assert/strict";
import { bind, PointerOptions } from "../src/input";
import { Point, Tool, tools } from "../src/model";

function setup(
  allowEraser = true,
  rect?: () => DOMRect,
  viewport?: PointerOptions["viewport"],
) {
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
  const signals: boolean[] = [];
  const hoverPoints: Point[] = [];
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
      rect,
      viewport,
      eraser: () => eraser,
      signal: (active) => signals.push(active),
      hover: (tool, p) => {
        if (p) hoverPoints.push(p);
        hovers.push(p ? tool.name : null);
      },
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
    signals,
    hoverPoints,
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

test("pen signal fires once per transition, including hover and leaving the page", () => {
  const { canvas, event, move, down, up, signals } = setup();
  canvas.onpointerenter!(event({ buttons: 0, pressure: 0 }));
  move({ buttons: 0, pressure: 0 });
  down();
  up();
  canvas.onlostpointercapture!(event({ buttons: 0 }));
  move({ buttons: 0 });
  down({ button: 2, buttons: 2, pressure: 0 });
  move({ buttons: 3 });
  move({ buttons: 3 });
  move({ buttons: 2, pressure: 0 });
  canvas.onpointerleave!(event({ buttons: 2 }));
  assert.deepEqual(signals, [false, true, false]);
  move({ buttons: 0 });
  assert.deepEqual(signals, [false, true, false, false]);
});

test("no pressure support can give 0.5 for barrel hover without contact", () => {
  const { down, move, up, strokes, signals } = setup();
  down({ button: 2, buttons: 2, pressure: 0.5 });
  move({ buttons: 2, pressure: 0.5, clientX: 180 });
  up({ button: 2 });
  assert.equal(strokes.length, 0);
  assert.deepEqual(signals, [true, false]);
});

test("entering with barrel held supports repeated taps and release in contact", () => {
  const { canvas, event, move, up, eraser, strokes, signals } = setup();
  canvas.onpointerenter!(event({ buttons: 2, pressure: 0 }));
  move({ buttons: 3 });
  move({ buttons: 2, pressure: 0.5 });
  move({ buttons: 3, clientX: 140 });
  move({ button: 2, buttons: 1, clientX: 141 });
  move({ buttons: 1, clientX: 145 });
  up({ clientX: 145 });
  assert.deepEqual(
    strokes.map((s) => s.tool),
    [eraser, eraser, tools[0]],
  );
  assert.deepEqual(signals, [true, false]);
});

test("touch cancellation never releases the pen, pen cancellation and disposal do", () => {
  const { canvas, event, down, cleanup, signals } = setup();
  down({ button: 5, buttons: 32 });
  canvas.onpointercancel!(event({ pointerType: "touch", pointerId: 21 }));
  assert.deepEqual(signals, [true]);
  canvas.onpointercancel!(event());
  down({ button: 5, buttons: 32 });
  cleanup();
  assert.deepEqual(signals, [true, false, true, false]);
});

test("return to hover with no buttons ends an erase before any hover motion", () => {
  const { down, move, up, strokes, signals } = setup();
  down({ button: 5, buttons: 32 });
  move({ buttons: 0, pressure: 0, clientX: 255 });
  move({ buttons: 0, pressure: 0, clientX: 256 });
  up({ clientX: 256 });
  assert.deepEqual(
    strokes[0].path.map((p) => p.x),
    [40],
  );
  assert.deepEqual(signals, [true, false]);
});

test("pen leaving mid-contact without pointerup cannot strand eraser mode", () => {
  const { canvas, event, down, up, move, strokes, signals } = setup();
  down({ button: 5, buttons: 32 });
  canvas.onpointerleave!(event({ buttons: 32 }));
  move({ buttons: 32 });
  assert.deepEqual(signals, [true, false]);
  down();
  up();
  assert.deepEqual(
    strokes.map((s) => s.tool),
    [tools[0]],
  );
});

function inline(scale = 1) {
  const input = setup();
  const target = {
    scrollHeight: 1600,
    clientHeight: 400,
    offsetHeight: 400,
    scrollTop: 100,
    getBoundingClientRect: () => ({ height: 400 * scale }),
  };
  const frame = {
    // A clipped ancestor inside a scrolling note must not swallow the drag.
    parentElement: {
      scrollHeight: 1400,
      clientHeight: 300,
      parentElement: target,
    },
    ownerDocument: {
      defaultView: {
        getComputedStyle: (el: unknown) => ({
          overflowY: el === target ? "auto" : "hidden",
        }),
      },
    },
  };
  Object.assign(input.canvas, {
    closest: (selector: string) => (selector === ".iw-inline" ? frame : null),
  });
  const touch = { pointerType: "touch", pointerId: 42, isPrimary: true };
  return { ...input, target, touch };
}

test("one finger moves the nearest inline scroller in its own coordinates without ink", () => {
  const { down, move, up, touch, target, strokes, previews } = inline(0.5);
  down(touch);
  move({ ...touch, clientY: 77 });
  assert.equal(target.scrollTop, 100);
  move({ ...touch, clientY: 50 });
  assert.equal(target.scrollTop, 160);
  move({ ...touch, clientY: 65 });
  up(touch);
  move({ ...touch, clientY: 20 });
  assert.equal(target.scrollTop, 130);
  assert.deepEqual(strokes, []);
  assert.deepEqual(previews, []);
});

test("broad contacts, horizontal swipes, multiple contacts and cancelled drags do not pan", () => {
  const { canvas, event, down, move, up, touch, target } = inline();
  down({ ...touch, width: 65 });
  move({ ...touch, clientY: 40 });
  up(touch);
  down(touch);
  move({ ...touch, clientX: 165, clientY: 65 });
  move({ ...touch, clientY: 40 });
  up(touch);
  down(touch);
  down({ ...touch, pointerId: 43, isPrimary: false });
  move({ ...touch, clientY: 40 });
  up(touch);
  down(touch);
  canvas.onpointercancel!(event(touch));
  move({ ...touch, clientY: 40 });
  assert.equal(target.scrollTop, 100);
});

test("pen proximity disarms an existing drag and vertical pen strokes never pan", () => {
  const { canvas, event, down, move, up, touch, target, strokes } = inline();
  down(touch);
  move({ buttons: 0, pressure: 0 });
  move({ ...touch, clientY: 60 });
  up(touch);
  down(touch);
  move({ ...touch, clientY: 50 });
  down();
  move({ clientY: 240 });
  move({ ...touch, clientY: 10 });
  up({ clientY: 240 });
  up(touch);
  assert.equal(strokes.length, 1);
  assert.deepEqual(
    strokes[0].path.map((p) => p.y),
    [60, 380],
  );
  assert.equal(target.scrollTop, 100);
  canvas.onpointerleave!(event({ buttons: 0, pressure: 0 }));
  down(touch);
  move({ ...touch, clientY: 60 });
  assert.equal(target.scrollTop, 120);
});

test("custom viewport maps hover, contact and subsequent samples as the note scrolls", () => {
  const rect = { left: 30, top: 100, width: 900, height: 600 };
  const { move, down, up, hoverPoints, strokes } = setup(
    true,
    () => rect as DOMRect,
  );
  move({ buttons: 0, pressure: 0, clientX: 120, clientY: 160 });
  down({ clientX: 180, clientY: 160 });
  rect.top = 40;
  move({ clientX: 210, clientY: 160 });
  up({ clientX: 240, clientY: 190 });
  assert.deepEqual(hoverPoints, [{ x: 120, y: 80, p: 0.5 }]);
  assert.deepEqual(strokes[0].path, [
    { x: 200, y: 80, p: 0.4 },
    { x: 240, y: 160, p: 0.4 },
    { x: 280, y: 200, p: 0.4 },
  ]);
});

test("editor overlay uses CSS pixels and follows actual document offset through each stroke", () => {
  let scrollTop = 3700;
  const { down, move, up, strokes, hoverPoints } = setup(
    true,
    () => ({ left: 50, top: 25, width: 1600, height: 800 }) as DOMRect,
    {
      offset: () => scrollTop,
      scrollBy: (dy) => {
        scrollTop += dy;
      },
    },
  );
  const point = { clientX: 1450, clientY: 403 };
  move({ ...point, buttons: 0 });
  down(point);
  move({ ...point, clientY: 413 });
  up({ ...point, clientY: 423 });
  assert.equal(hoverPoints[0].x, 1400);
  assert.equal(hoverPoints[0].y, 4078);
  assert.deepEqual(
    strokes[0].path.map((p) => [p.x, p.y]),
    [
      [1400, 4078],
      [1400, 4088],
      [1400, 4098],
    ],
  );

  // On devices which never emit pointerleave, pen up still releases finger scrolling.
  const finger = { pointerId: 22, pointerType: "touch", isPrimary: true };
  down(finger);
  move({ ...finger, clientY: 50 });
  up(finger);
  assert.equal(scrollTop, 3730);
  down(point);
  up(point);
  assert.equal(strokes[1].path[0].y, 4108);
});

test("stale hover never blocks scrolling indefinitely and palm stays inactive through pen lift", () => {
  const { down, move, up, target, touch } = inline();
  move({ buttons: 0, timeStamp: 100 });
  down({ ...touch, timeStamp: 110 });
  move({ ...touch, clientY: 40, timeStamp: 140 });
  up({ ...touch, timeStamp: 160 });
  assert.equal(target.scrollTop, 100);
  down({ ...touch, timeStamp: 700 });
  move({ ...touch, clientY: 40, timeStamp: 710 });
  up({ ...touch, timeStamp: 730 });
  assert.equal(target.scrollTop, 140);
  down();
  down(touch);
  up();
  move({ ...touch, clientY: 30 });
  assert.equal(target.scrollTop, 140);
});

test("portrait draft maps hover, pressure samples and pen lift through one inverse scale", () => {
  const { move, down, up, strokes, hoverPoints, event } = setup(
    true,
    () => ({ left: 10, top: 50, width: 390, height: 700 }) as DOMRect,
    { offset: () => 3000, scale: () => 1 / 3, scrollBy() {} },
  );
  const point = { clientX: 360, clientY: 150 };
  move({ ...point, buttons: 0 });
  assert.deepEqual(hoverPoints[0], { x: 1050, y: 3300, p: 0.4 });
  down(point);
  move({
    clientX: 366,
    clientY: 154,
    getCoalescedEvents: () => [
      event({ clientX: 363, clientY: 152, pressure: 0.8 }),
    ],
  });
  up({ clientX: 369, clientY: 156 });
  assert.deepEqual(strokes[0].path, [
    { x: 1050, y: 3300, p: 0.4 },
    { x: 1059, y: 3306, p: 0.8 },
    { x: 1068, y: 3312, p: 0.4 },
    { x: 1077, y: 3318, p: 0.4 },
  ]);
});
