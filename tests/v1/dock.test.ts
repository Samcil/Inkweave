import { test } from "node:test";
import * as assert from "node:assert/strict";
import { clearSlot, dropDock, floatAt } from "../../src/engine/dock";
import { validatePrefs } from "../../src/engine/prefs";

test("a toolbar dropped near an edge docks there, elsewhere it floats", () => {
  assert.equal(dropDock(500, 20, 1000, 800), "top");
  assert.equal(dropDock(500, 790, 1000, 800), "bottom");
  assert.equal(dropDock(10, 400, 1000, 800), "left");
  assert.equal(dropDock(995, 400, 1000, 800), "right");
  assert.equal(dropDock(500, 400, 1000, 800), "float");
  // In a corner the nearer edge wins; an exact tie prefers top or bottom.
  assert.equal(dropDock(10, 40, 1000, 800), "left");
  assert.equal(dropDock(30, 30, 1000, 800), "top");
});

test("a floating toolbar is stored as fractions and kept on screen", () => {
  assert.deepEqual(floatAt(250, 200, 1000, 800, 400, 48), { x: 0.25, y: 0.25 });
  // Dragged past the right edge: its whole width stays visible.
  assert.deepEqual(floatAt(900, -30, 1000, 800, 400, 48), { x: 0.6, y: 0 });
});

test("bar positions survive a round trip through settings, and bad values fall back", () => {
  const p = validatePrefs({ dock: "float", floatAt: { x: 0.3, y: 0.5 }, pageBar: "bottom" });
  assert.equal(p.dock, "float");
  assert.deepEqual(p.floatAt, { x: 0.3, y: 0.5 });
  assert.equal(p.pageBar, "bottom");
  const bad = validatePrefs({ dock: "sideways", floatAt: { x: 4, y: "a" }, pageBar: 3 });
  assert.equal(bad.dock, "top");
  assert.deepEqual(bad.floatAt, { x: 0.04, y: 0.04 });
  assert.equal(bad.pageBar, "top");
});

// --- Edit toolbar (Samsung's custom toolbar): drag between the bar and More tools

import { arrangeTool, toolOrder } from "../../src/engine/prefs";
import { BAR_ITEMS } from "../../src/engine/tools";

test("a tool dragged into More tools leaves the toolbar; dragged back it lands where it is dropped", () => {
  let s = { toolOrder: [...BAR_ITEMS], hiddenTools: [] as typeof BAR_ITEMS[number][] };
  s = arrangeTool(s.toolOrder, s.hiddenTools, "laser", "more", 0);
  assert.deepEqual(s.hiddenTools, ["laser"]);
  s = arrangeTool(s.toolOrder, s.hiddenTools, "restyle", "more", 0);
  assert.deepEqual(s.hiddenTools, ["restyle", "laser"], "More tools reads in toolbar order, the new one where it was dropped");
  s = arrangeTool(s.toolOrder, s.hiddenTools, "laser", "bar", 1);
  const shown = s.toolOrder.filter((t) => !s.hiddenTools.includes(t));
  assert.deepEqual(shown, ["pen", "laser", "highlighter", "eraser", "lasso", "shapes"]);
  assert.deepEqual(s.hiddenTools, ["restyle"]);
});

test("reordering within the toolbar, past the end, and the pen staying put", () => {
  const s = arrangeTool(BAR_ITEMS, [], "pen", "bar", 99);
  assert.deepEqual(s.toolOrder, ["highlighter", "eraser", "lasso", "restyle", "laser", "shapes", "pen"]);
  const kept = arrangeTool(BAR_ITEMS, [], "pen", "more", 0);
  assert.deepEqual(kept, { toolOrder: [...BAR_ITEMS], hiddenTools: [] }, "the pen cannot be put away");
});

test("a stored order keeps known items once and adds new ones", () => {
  assert.deepEqual(toolOrder(["laser", "pen", "laser", "bogus"]), ["laser", "pen", "highlighter", "eraser", "lasso", "restyle", "shapes"]);
  assert.deepEqual(toolOrder(undefined), [...BAR_ITEMS]);
});

// --- swiping a strip of colour pages follows the finger ---------------------

import { settleIndex } from "../../src/engine/ui";

test("a swipe settles on the page the finger was pulling towards, never the other way", () => {
  const w = 300;
  assert.equal(settleIndex(0, -120, w, 3), 1, "drag left: the next page comes in from the right");
  assert.equal(settleIndex(300, 120, w, 3), 0, "drag right: back to the page before");
  assert.equal(settleIndex(300, 20, w, 3), 1, "a nudge stays put");
  assert.equal(settleIndex(600, -200, w, 3), 2, "no page past the last");
  assert.equal(settleIndex(0, 200, w, 3), 0, "none before the first");
  assert.equal(settleIndex(300, -30, w, 3), 1, "a short drag is not a flick without speed");
  assert.equal(settleIndex(300, -30, w, 3, -0.8), 2, "a quick flick turns the page");
  assert.equal(settleIndex(450, 0, w, 3), 2, "halfway rounds to the nearer page");
});

test("a card goes to the first slot that covers none of the writing, else the one covering least", () => {
  const area = { w: 1000, h: 800 }, card = { w: 400, h: 200 };
  const slots = [{ x: 300, y: 72 }, { x: 300, y: 500 }, { x: 0, y: 72 }];
  assert.deepEqual(clearSlot(area, card, [{ x: 100, y: 600, w: 200, h: 40 }], slots), { x: 300, y: 72 }, "writing low down: the usual slot");
  assert.deepEqual(clearSlot(area, card, [{ x: 350, y: 100, w: 300, h: 40 }], slots), { x: 300, y: 500 }, "writing under the usual slot: the next clear one");
  assert.deepEqual(clearSlot(area, card, [{ x: 350, y: 100, w: 300, h: 40 }, { x: 0, y: 450, w: 1000, h: 300 }], slots), { x: 0, y: 72 }, "every listed obstacle counts");
  assert.deepEqual(clearSlot(area, card, [], [{ x: 700, y: 700 }, { x: 10, y: 10 }]), { x: 10, y: 10 }, "a slot that sticks out of the area is skipped");
  assert.deepEqual(clearSlot(area, card, [{ x: 0, y: 0, w: 1000, h: 650 }], slots), { x: 300, y: 500 }, "nowhere clear: least covered");
  assert.deepEqual(clearSlot({ w: 300, h: 150 }, card, [], [{ x: 50, y: 40 }]), { x: 0, y: 0 }, "a card bigger than the area is kept inside it from the top left");
});
