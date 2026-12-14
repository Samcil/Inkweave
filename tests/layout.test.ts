import { test } from "node:test";
import * as assert from "node:assert/strict";
import { setLayout } from "../src/layout";

test("add, switch, reapply, and remove a note layout", () => {
  const properties: Record<string, unknown> = { title: "Practice" };
  setLayout(properties, "dots");
  assert.deepEqual(properties.cssclasses, ["iw-note-dots"]);
  setLayout(properties, "grid");
  setLayout(properties, "grid");
  assert.deepEqual(properties.cssclasses, ["iw-note-grid"]);
  setLayout(properties, "default");
  assert.deepEqual(properties, { title: "Practice" });
  setLayout(properties, "default");
  assert.deepEqual(properties, { title: "Practice" });
});

test("preserve unrelated classes, metadata and aliased lists", () => {
  const original = [
    "iw-note-dots",
    "math",
    "iw-note-ruled",
    "iw-note-custom",
    "article",
  ];
  const properties = { cssclasses: original, tags: ["a"], aliases: original };
  setLayout(properties, "ruled");
  assert.deepEqual(properties.cssclasses, [
    "math",
    "iw-note-custom",
    "article",
    "iw-note-ruled",
  ]);
  assert.equal(properties.aliases, original);
  assert.equal(original.length, 5);
  assert.deepEqual(properties.tags, ["a"]);
  setLayout(properties, "default");
  assert.deepEqual(properties.cssclasses, [
    "math",
    "iw-note-custom",
    "article",
  ]);
});

test("scalar class names survive layout changes", () => {
  const note = { cssclasses: "chapter" };
  setLayout(note, "default");
  assert.equal(note.cssclasses, "chapter");
  setLayout(note, "grid");
  assert.deepEqual(note.cssclasses, ["chapter", "iw-note-grid"]);
  const legacy = { cssclasses: "math, iw-note-grid chapter" };
  setLayout(legacy, "default");
  assert.deepEqual(legacy.cssclasses, ["math", "chapter"]);
});

test("leave malformed cssclasses intact when rejecting them", () => {
  for (const cssclasses of [null, false, {}, 4, ["iw-note-grid", 42]]) {
    const properties = { cssclasses };
    assert.throws(() => setLayout(properties, "dots"), /cssclasses/);
    assert.equal(properties.cssclasses, cssclasses);
  }
});
