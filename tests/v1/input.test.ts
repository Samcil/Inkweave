import { test } from "node:test";
import * as assert from "node:assert/strict";
import { InputMachine, DEFAULT_INPUT, barrelMode, strayPenMenu, type InputEvent, type Action, type InputPrefs } from "../../src/engine/input";
type InputPrefsPressure = InputPrefs["pressure"];

let clock = 1000;
function ev(kind: InputEvent["kind"], phase: InputEvent["phase"], o: Partial<InputEvent> = {}): InputEvent {
  clock += o.time !== undefined ? 0 : 16;
  return {
    phase,
    kind,
    id: kind === "pen" ? 1 : 10,
    x: 100,
    y: 100,
    pressure: phase === "down" || o.buttons ? 0.5 : 0,
    time: clock,
    buttons: phase === "down" ? 1 : 0,
    button: phase === "down" ? 0 : -1,
    width: kind === "touch" ? 20 : 1,
    height: kind === "touch" ? 20 : 1,
    ...o,
  };
}
const types = (a: Action[]) => a.map((x) => x.type);
function run(m: InputMachine, events: InputEvent[]) {
  return events.flatMap((e) => m.handle(e));
}

test("pen draws with the primary tool and reports coalesced samples", () => {
  const m = new InputMachine();
  const a = run(m, [
    ev("pen", "down"),
    ev("pen", "move", { buttons: 1, samples: [{ x: 101, y: 100, pressure: 0.4, time: 1 }, { x: 102, y: 100, pressure: 0.5, time: 2 }] }),
    ev("pen", "up"),
  ]);
  assert.deepEqual(types(a), ["stroke-start", "stroke-move", "stroke-end"]);
  assert.equal((a[0] as any).tool, "primary");
  assert.equal((a[1] as any).samples.length, 2);
});

test("holding the side button before touching erases, and releasing it shows button state", () => {
  const m = new InputMachine();
  const a = run(m, [
    ev("pen", "move", { buttons: 2 }), // hover with button held
    ev("pen", "down", { buttons: 3, button: 0 }),
    ev("pen", "move", { buttons: 3 }),
    ev("pen", "up", { buttons: 2 }),
    ev("pen", "move", { buttons: 0 }), // button released in the air
  ]);
  assert.deepEqual(types(a), ["button", "hover", "stroke-start", "stroke-move", "stroke-end", "button", "hover"]);
  assert.equal((a[2] as any).tool, "eraser");
  assert.equal((a[1] as any).eraser, true, "hover cursor shows the eraser while the button is held");
});

test("pressing the button mid-stroke ends the ink and continues as an eraser", () => {
  const m = new InputMachine();
  const a = run(m, [
    ev("pen", "down"),
    ev("pen", "move", { buttons: 1 }),
    ev("pen", "move", { buttons: 1 }),
    ev("pen", "move", { buttons: 1 }),
    ev("pen", "move", { buttons: 1, time: (clock += 200) }),
    ev("pen", "move", { buttons: 3 }),
    ev("pen", "move", { buttons: 3 }),
    ev("pen", "up"),
  ]);
  assert.deepEqual(types(a), [
    "stroke-start", "stroke-move", "stroke-move", "stroke-move", "stroke-move",
    "button", "stroke-end", "stroke-start", "stroke-move", "stroke-end",
  ]);
  assert.equal((a[7] as any).tool, "eraser");
});

test("a button press right after touchdown cancels the stray dot instead of keeping it", () => {
  const m = new InputMachine();
  const a = run(m, [ev("pen", "down"), ev("pen", "move", { buttons: 3 }), ev("pen", "up")]);
  assert.deepEqual(types(a), ["stroke-start", "button", "stroke-cancel", "stroke-start", "stroke-end"]);
});

test("releasing the button mid-erase keeps erasing until the pen lifts (Samsung Notes)", () => {
  const m = new InputMachine();
  const a = run(m, [
    ev("pen", "down", { buttons: 3 }),
    ev("pen", "move", { buttons: 3 }),
    ev("pen", "move", { buttons: 1 }),
    ev("pen", "move", { buttons: 1 }),
    ev("pen", "up"),
    ev("pen", "down"),
  ]);
  assert.deepEqual(types(a), ["button", "stroke-start", "stroke-move", "button", "stroke-move", "stroke-move", "stroke-end", "stroke-start"]);
  assert.equal((a[1] as any).tool, "eraser");
  assert.equal((a[7] as any).tool, "primary", "the next touch draws with the tool in use");
});

test("the hardware eraser end erases; side button can be switched off", () => {
  const m = new InputMachine();
  assert.equal((m.handle(ev("pen", "down", { buttons: 32, button: 5 }))[0] as any).tool, "eraser");
  m.handle(ev("pen", "up"));
  const off = new InputMachine({ ...DEFAULT_INPUT, barrel: "none" });
  const a = off.handle(ev("pen", "down", { buttons: 3 }));
  assert.equal((a.find((x) => x.type === "stroke-start") as any).tool, "primary");
});

test("fingers draw until a pen appears, then they navigate", () => {
  const m = new InputMachine();
  assert.equal(types(m.handle(ev("touch", "down")))[0], "stroke-start");
  m.handle(ev("touch", "up"));
  run(m, [ev("pen", "down"), ev("pen", "up")]);
  clock += 1000;
  const a = run(m, [
    ev("touch", "down"),
    ev("touch", "move", { y: 150 }),
    ev("touch", "move", { y: 170 }),
    ev("touch", "up", { y: 170 }),
  ]);
  assert.ok(!types(a).includes("stroke-start"));
  assert.deepEqual(types(a).filter((t) => t === "pan").length, 2);
  assert.equal(types(a).at(-1), "gesture-end");
});

test("palms and touches while the pen is near are ignored", () => {
  const m = new InputMachine({ ...DEFAULT_INPUT, fingerDraws: "always" });
  assert.deepEqual(m.handle(ev("touch", "down", { id: 3, width: 90, height: 70 })), []);
  assert.deepEqual(m.handle(ev("touch", "move", { id: 3, y: 300 })), []);
  m.handle(ev("touch", "up", { id: 3 }));
  m.handle(ev("pen", "move", { buttons: 0 })); // pen hovering
  assert.deepEqual(m.handle(ev("touch", "down", { id: 4 })), [], "pen in range guards against the palm");
});

test("a pen touching down cancels a finger stroke in progress", () => {
  const m = new InputMachine({ ...DEFAULT_INPUT, fingerDraws: "always" });
  m.handle(ev("touch", "down"));
  const a = m.handle(ev("pen", "down"));
  assert.deepEqual(types(a), ["stroke-cancel", "stroke-start"]);
});

test("two-finger tap undoes, three-finger tap redoes, a drag does not", () => {
  const m = new InputMachine();
  m.handle(ev("pen", "down"));
  m.handle(ev("pen", "up"));
  clock += 1000;
  const two = run(m, [
    ev("touch", "down", { id: 20 }),
    ev("touch", "down", { id: 21, x: 160 }),
    ev("touch", "up", { id: 20 }),
    ev("touch", "up", { id: 21, x: 160 }),
  ]);
  assert.deepEqual(types(two), ["undo"]);
  const three = run(m, [
    ev("touch", "down", { id: 20 }),
    ev("touch", "down", { id: 21, x: 160 }),
    ev("touch", "down", { id: 22, x: 220 }),
    ev("touch", "up", { id: 20 }),
    ev("touch", "up", { id: 21 }),
    ev("touch", "up", { id: 22 }),
  ]);
  assert.deepEqual(types(three), ["redo"]);
  const slow = run(m, [
    ev("touch", "down", { id: 20 }),
    ev("touch", "down", { id: 21, x: 160 }),
    ev("touch", "up", { id: 20, time: (clock += 900) }),
    ev("touch", "up", { id: 21 }),
  ]);
  assert.deepEqual(types(slow), [], "a long press is not a tap");
});

test("two fingers pinch to zoom about their midpoint", () => {
  const m = new InputMachine({ ...DEFAULT_INPUT, fingerDraws: "never" });
  const a = run(m, [
    ev("touch", "down", { id: 30, x: 100, y: 100 }),
    ev("touch", "down", { id: 31, x: 200, y: 100 }),
    ev("touch", "move", { id: 31, x: 230, y: 100 }),
    ev("touch", "move", { id: 31, x: 300, y: 100 }),
  ]);
  const zoom = a.find((x) => x.type === "zoom") as any;
  assert.ok(zoom && zoom.factor > 1);
  assert.equal(zoom.cx, 200);
});

test("mouse: left draws, right erases, middle pans", () => {
  const m = new InputMachine();
  assert.equal((m.handle(ev("mouse", "down", { button: 0 }))[0] as any).tool, "primary");
  m.handle(ev("mouse", "up"));
  assert.equal((m.handle(ev("mouse", "down", { button: 2, buttons: 2 }))[0] as any).tool, "eraser");
  m.handle(ev("mouse", "up"));
  m.handle(ev("mouse", "down", { button: 1, buttons: 4 }));
  assert.deepEqual(types(m.handle(ev("mouse", "move", { x: 120 }))), ["pan"]);
});

test("while fingers draw, a two-finger tap still undoes (and cancels the dot)", () => {
  const m = new InputMachine({ ...DEFAULT_INPUT, fingerDraws: "always" });
  clock += 1000;
  const a = run(m, [
    ev("touch", "down", { id: 30 }),
    ev("touch", "down", { id: 31, x: 160 }),
    ev("touch", "up", { id: 30 }),
    ev("touch", "up", { id: 31, x: 160 }),
  ]);
  assert.deepEqual(types(a), ["stroke-start", "stroke-cancel", "undo"]);
  // A quick line, then a second finger, is not a tap.
  const drawn = run(m, [
    ev("touch", "down", { id: 33 }),
    ev("touch", "move", { id: 33, x: 160 }),
    ev("touch", "down", { id: 34, x: 300 }),
    ev("touch", "up", { id: 33, x: 160 }),
    ev("touch", "up", { id: 34, x: 300 }),
  ]);
  assert.ok(!types(drawn).includes("undo"));
  // A quick one-finger dot is ink, not a gesture.
  const dot = run(m, [ev("touch", "down", { id: 32 }), ev("touch", "up", { id: 32 })]);
  assert.deepEqual(types(dot), ["stroke-start", "stroke-end"]);
});

test("a remembered pen makes fingers navigate from the first touch", () => {
  const m = new InputMachine();
  m.rememberPen();
  clock += 1000;
  assert.ok(!types(m.handle(ev("touch", "down", { id: 40 }))).includes("stroke-start"));
});

test("pen pressure follows the chosen feel: light writing reads heavier, off gives an even width", () => {
  const sampled = (pressure: InputPrefsPressure) => {
    const m = new InputMachine({ ...DEFAULT_INPUT, pressure });
    const a = run(m, [
      ev("pen", "down", { pressure: 0.2 }),
      ev("pen", "move", { buttons: 1, samples: [{ x: 101, y: 100, pressure: 0.2, time: 1 }, { x: 102, y: 100, pressure: 0.5, time: 2 }] }),
      ev("pen", "up"),
    ]);
    return [(a[0] as any).at.pressure, ...(a[1] as any).samples.map((s: any) => s.pressure)];
  };
  assert.deepEqual(sampled("normal"), [0.2, 0.2, 0.5], "normal leaves pressure alone");
  const light = sampled("light"), firm = sampled("firm");
  assert.ok(light[0] > 0.35 && light[2] > 0.6, `light lifts a soft touch: ${light}`);
  assert.ok(firm[0] < 0.15 && firm[2] < 0.45, `firm needs more force: ${firm}`);
  assert.deepEqual(sampled("off"), [0.5, 0.5, 0.5], "off draws every point at full width");
  for (const p of [light, firm]) assert.ok(p.every((v) => v > 0 && v <= 1));
});

test("the pressure feel never touches fingers or the mouse", () => {
  const m = new InputMachine({ ...DEFAULT_INPUT, pressure: "light", fingerDraws: "always" });
  const a = run(m, [ev("touch", "down", { pressure: 0.2 })]);
  assert.equal((a[0] as any).at.pressure, 0.2);
});

// --- side-button tap (Samsung Notes: tap the button to switch to the eraser) --

const hover = (buttons: number, o: Partial<InputEvent> = {}) => ev("pen", "move", { buttons, pressure: 0, ...o });

const tapMode = () => new InputMachine({ ...DEFAULT_INPUT, barrel: "tap" });

test("the side button holds the eraser by default, like Samsung Notes", () => {
  assert.equal(DEFAULT_INPUT.barrel, "hold");
  const m = new InputMachine();
  const a = run(m, [hover(0), hover(2), hover(2), hover(0)]);
  assert.deepEqual(types(a).filter((t) => t === "button" || t === "side-tap"), ["button", "button"], "a press in the air shows the eraser and puts it back: no toggle");
});

test("tapping the side button while hovering switches tools, once", () => {
  const m = tapMode();
  const a = run(m, [hover(0), hover(2), hover(2), hover(0), hover(0)]);
  assert.equal(types(a).filter((t) => t === "side-tap").length, 1);
  assert.ok(!types(a).includes("stroke-start"), "a tap in the air never draws or erases");
});

test("a side-button tap reported as pointerdown/up with button 2 and no pressure is not ink", () => {
  const m = tapMode();
  const a = run(m, [
    hover(0),
    ev("pen", "down", { buttons: 2, button: 2, pressure: 0 }),
    ev("pen", "up", { buttons: 0, button: 2, pressure: 0 }),
  ]);
  assert.ok(!types(a).includes("stroke-start"));
  assert.equal(types(a).filter((t) => t === "side-tap").length, 1);
});

test("pressing in the air then touching down erases rather than tapping", () => {
  const m = new InputMachine();
  const a = run(m, [
    hover(0),
    ev("pen", "down", { buttons: 2, button: 2, pressure: 0 }),
    ev("pen", "move", { buttons: 2, pressure: 0.4 }),
    ev("pen", "move", { buttons: 2, pressure: 0.4 }),
    ev("pen", "up", { buttons: 0, button: 2, pressure: 0 }),
  ]);
  assert.equal((a.find((x) => x.type === "stroke-start") as any)?.tool, "eraser");
  assert.ok(!types(a).includes("side-tap"));
});

test("holding the button to erase, or holding it a long time in the air, is not a tap", () => {
  const m = tapMode();
  const erase = run(m, [hover(2), ev("pen", "down", { buttons: 3 }), ev("pen", "move", { buttons: 3 }), ev("pen", "up", { buttons: 2 }), hover(0)]);
  assert.ok(!types(erase).includes("side-tap"));
  const long = run(m, [hover(2), hover(2, { time: (clock += 1500) }), hover(0)]);
  assert.ok(!types(long).includes("side-tap"));
});

test("side-button modes: hold only, tap only, or off", () => {
  const tapOf = (barrel: InputPrefs["barrel"]) => types(run(new InputMachine({ ...DEFAULT_INPUT, barrel }), [hover(0), hover(2), hover(0)])).includes("side-tap");
  const toolOf = (barrel: InputPrefs["barrel"]) =>
    (new InputMachine({ ...DEFAULT_INPUT, barrel }).handle(ev("pen", "down", { buttons: 3 })).find((x) => x.type === "stroke-start") as any).tool;
  assert.deepEqual([tapOf("hold"), tapOf("tap"), tapOf("none")], [false, true, false]);
  assert.deepEqual([toolOf("hold"), toolOf("tap"), toolOf("none")], ["eraser", "primary", "primary"]);
});

test("a context menu from the pen's button counts as a tap, but not after a stroke, a finger, or twice", () => {
  const m = tapMode();
  run(m, [hover(0)]);
  assert.deepEqual(types(m.contextMenu((clock += 50), "mouse")), ["side-tap"]);
  assert.deepEqual(m.contextMenu((clock += 50), "mouse"), [], "the same press is not counted twice");
  clock += 1000;
  assert.deepEqual(m.contextMenu(clock, "touch"), [], "a finger's long press is not the pen");
  run(m, [ev("pen", "down", { buttons: 2, button: 2, pressure: 0.4 }), ev("pen", "move", { buttons: 2, pressure: 0.4 }), ev("pen", "up", { buttons: 0 })]);
  assert.deepEqual(m.contextMenu((clock += 30), "mouse"), [], "Android raises one after a hold-to-erase stroke");
  assert.ok(!types(run(m, [hover(0)])).includes("side-tap"), "the button comes up in the air after erasing: not a tap");
  clock += 1000;
  run(m, [hover(2)]);
  assert.deepEqual(m.contextMenu((clock += 30), "mouse"), [], "while the button is down, its release decides");
  assert.equal(types(run(m, [hover(0)])).filter((t) => t === "side-tap").length, 1);
  assert.deepEqual(new InputMachine().contextMenu(5000, "mouse"), [], "no pen yet: a mouse right-click is not a tap");
});

test("old settings (eraser, both) become hold to erase", () => {
  assert.equal(barrelMode("eraser"), "hold");
  assert.equal(barrelMode("both"), "hold");
  assert.equal(barrelMode("tap"), "tap");
  assert.equal(barrelMode("bogus"), DEFAULT_INPUT.barrel);
});

// Samsung's WebView (Obsidian 1.15 on the tablet, 2026-12-15): a stroke made
// with the side button held never arrives as pointer events. Chromium turns it
// into a text selection, which the page's text catch follows, and raises a
// context menu after the lift. That menu ends the stroke; it must never arm
// the next one (it did in 0.13, so the next normal stroke erased).

test("hold mode: a context menu in the air never arms the next stroke", () => {
  const m = new InputMachine();
  run(m, [ev("pen", "down"), ev("pen", "up")]);
  assert.deepEqual(m.contextMenu((clock += 2000), "mouse"), []);
  run(m, [hover(0)]);
  assert.deepEqual(m.contextMenu((clock += 2000), "mouse"), [], "nor while hovering");
  const a = m.handle(ev("pen", "down", { time: (clock += 300) }));
  assert.equal((a[0] as any).tool, "primary");
});

test("hold mode: a button-held stroke from the text catch erases at once, then the tool comes back at the lift", () => {
  const m = new InputMachine();
  run(m, [ev("pen", "down"), ev("pen", "up")]);
  const id = -2;
  const a = run(m, [
    ev("pen", "down", { id, buttons: 3, button: 2 }),
    ev("pen", "move", { id, buttons: 3 }),
    ev("pen", "move", { id, buttons: 3 }),
    ev("pen", "up", { id, buttons: 0, button: 2 }),
    ev("pen", "leave", { id, buttons: 0 }),
  ]);
  assert.deepEqual(types(a), ["button", "stroke-start", "stroke-move", "stroke-move", "stroke-end", "hover-end", "button"]);
  assert.equal((a[0] as any).held, true, "the toolbar shows the eraser");
  assert.equal((a[1] as any).tool, "eraser");
  assert.equal((a[6] as any).held, false, "and lets go at the lift");
  assert.deepEqual(m.contextMenu((clock += 10), "mouse"), [], "the menu after the lift changes nothing");
  const next = m.handle(ev("pen", "down", { time: (clock += 400) }));
  assert.equal((next[0] as any).tool, "primary", "the next stroke writes");
});

// Samsung's WebView puts the S Pen's menu at (0, 0) on Obsidian's workspace,
// outside the page; a real right-click always has a position.
test("a context menu with no position is the S Pen's button; a right-click or a finger is not", () => {
  assert.equal(strayPenMenu({ clientX: 0, clientY: 0, pointerType: "mouse" }), true);
  assert.equal(strayPenMenu({ clientX: 0, clientY: 0, pointerType: "pen" }), true);
  assert.equal(strayPenMenu({ clientX: 0, clientY: 0 }), true, "older WebViews: a MouseEvent with no pointerType");
  assert.equal(strayPenMenu({ clientX: 412, clientY: 300, pointerType: "mouse" }), false, "a desktop right-click");
  assert.equal(strayPenMenu({ clientX: 0, clientY: 0, pointerType: "touch" }), false, "a finger's long press");
});

test("hold mode: a context menu during a stroke turns the rest of it into an erase", () => {
  const m = new InputMachine();
  run(m, [ev("pen", "down"), ...[1, 2, 3, 4].map(() => ev("pen", "move", { buttons: 1, time: (clock += 40) }))]);
  const menu = m.contextMenu((clock += 20), "mouse");
  assert.deepEqual(types(menu), ["button", "stroke-end", "stroke-start"]);
  assert.equal((menu[2] as any).tool, "eraser");
  const rest = run(m, [ev("pen", "move", { buttons: 1 }), ev("pen", "up")]);
  assert.deepEqual(types(rest), ["stroke-move", "stroke-end", "button"]);
});

test("hold mode: the context menu Android raises after a real button press changes nothing", () => {
  const m = new InputMachine();
  run(m, [hover(2), ev("pen", "down", { buttons: 3 })]);
  assert.deepEqual(m.contextMenu((clock += 20), "mouse"), [], "the pointer events already hold the eraser");
  run(m, [ev("pen", "up", { buttons: 2 })]);
  assert.deepEqual(m.contextMenu((clock += 20), "mouse"), [], "just after the stroke");
  assert.deepEqual(m.contextMenu((clock += 20), "touch"), [], "a finger's long press");
});

test("reading mode: the pen and the mouse scroll the page and never write", () => {
  const m = new InputMachine();
  m.reading = true;
  const a = run(m, [ev("pen", "down", { x: 100, y: 300 }), ev("pen", "move", { buttons: 1, x: 100, y: 250 }), ev("pen", "move", { buttons: 1, x: 100, y: 200 }), ev("pen", "up", { x: 100, y: 200 })]);
  assert.ok(!types(a).includes("stroke-start"), "no ink");
  assert.ok(a.some((x) => x.type === "pan" && x.dy < 0), "the page follows the nib");
  const mouse = run(m, [ev("mouse", "down", { x: 10, y: 10 }), ev("mouse", "move", { buttons: 1, x: 10, y: 60 }), ev("mouse", "up")]);
  assert.ok(!types(mouse).includes("stroke-start"));
  m.reading = false;
  assert.equal(types(m.handle(ev("pen", "down")))[0], "stroke-start", "writing again once reading ends");
});
