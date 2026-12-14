import { test } from "node:test";
import * as assert from "node:assert/strict";
import { fitWidth, scrolling } from "../src/scroll";

test("native note can grow past an empty page and removes its temporary space and listeners on close", () => {
  const spacer = {
    style: { height: "" },
    setAttribute() {},
    removed: false,
    remove() {
      this.removed = true;
    },
  };
  let disconnected = false;
  const note = Object.assign(new EventTarget(), {
    clientHeight: 500,
    scrollTop: 0,
    style: { position: "" },
    append(node: unknown) {
      assert.equal(node, spacer);
    },
    ownerDocument: {
      createElement: () => spacer,
      defaultView: {
        getComputedStyle: () => ({ position: "static" }),
        ResizeObserver: class {
          observe() {}
          disconnect() {
            disconnected = true;
          }
        },
      },
    },
  });
  const view = {
    querySelector: (selector: string) =>
      selector === ".cm-scroller" ? note : null,
  } as unknown as HTMLElement;
  const canvas = Object.assign(new EventTarget(), {
    clientHeight: 500,
  }) as HTMLCanvasElement;
  let paints = 0;
  const scroll = scrolling(view, canvas, () => paints++, 2800);
  assert.ok(parseFloat(spacer.style.height) >= 3300);
  assert.equal(scroll.offset(), 0);
  assert.equal(paints, 0);
  scroll.options.viewport!.scrollBy(3000);
  assert.equal(scroll.offset(), 3000);
  assert.ok(parseFloat(spacer.style.height) > 3500);
  const wheel = () =>
    canvas.dispatchEvent(
      Object.assign(new Event("wheel", { cancelable: true }), {
        deltaMode: 2,
        deltaY: 2,
      }),
    );
  assert.equal(wheel(), false);
  assert.equal(scroll.offset(), 4000);
  note.dispatchEvent(new Event("scroll"));
  assert.equal(paints, 1);
  scroll.fit(0.5);
  assert.equal(note.scrollTop, 2000);
  assert.equal(scroll.offset(), 4000);
  scroll.restore(6200);
  assert.equal(note.scrollTop, 3100);
  scroll.options.viewport!.scrollBy(50);
  assert.equal(scroll.offset(), 6300);
  scroll.fit(1);
  assert.equal(note.scrollTop, 6300);
  scroll.dispose();
  assert.equal(note.style.position, "");
  assert.ok(disconnected && spacer.removed);
  assert.equal(wheel(), true);
  note.dispatchEvent(new Event("scroll"));
  assert.equal(paints, 1);
});

test("fit wide drafts to portrait without scaling up ordinary writing", () => {
  const strokes = [{ id: "x", points: [{ x: 1050, y: 3000, p: 0.5 }] }];
  const zoom = fitWidth(390, strokes);
  assert.ok(zoom > 0.35 && zoom < 0.38);
  assert.ok(zoom * 1050 < 390);
  assert.equal(fitWidth(1280, strokes), 1);
  assert.equal(fitWidth(390, []), 1);
});
