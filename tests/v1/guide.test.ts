// The Guide's lesson content. The demos need a DOM, so they are checked in a
// browser; here we check the text every lesson shows.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { LESSONS } from "../../src/engine/guide";

test("the ten lessons, in order", () => {
  assert.deepEqual(
    LESSONS.map((l) => l.id),
    ["latex", "text", "graphs", "shapes", "fill", "style", "repeat", "side-button", "pages", "ai"],
  );
});

test("lesson ids are unique", () => {
  assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length);
});

test("every lesson has a title, a summary, 2 to 7 steps and a demo", () => {
  for (const l of LESSONS) {
    assert.ok(l.title.trim(), `${l.id}: title`);
    assert.ok(l.summary.trim(), `${l.id}: summary`);
    assert.ok(l.steps.length >= 2 && l.steps.length <= 7, `${l.id}: ${l.steps.length} steps`);
    assert.equal(typeof l.demo, "function", `${l.id}: demo`);
  }
});

test("steps are sentences ending with a full stop", () => {
  for (const l of LESSONS)
    for (const s of l.steps) {
      assert.ok(s.trim().length > 0, `${l.id}: empty step`);
      assert.ok(s.endsWith("."), `${l.id}: "${s}"`);
    }
});

test("code spans in the text are balanced", () => {
  for (const l of LESSONS)
    for (const s of [l.summary, ...l.steps]) assert.equal((s.match(/`/g) ?? []).length % 2, 0, `${l.id}: "${s}"`);
});

test("UI names match the app", () => {
  const all = (id: string) => {
    const l = LESSONS.find((x) => x.id === id)!;
    return [l.summary, ...l.steps].join(" ");
  };
  assert.match(all("latex"), /To LaTeX/);
  assert.match(all("latex"), /Place on page/);
  assert.match(all("latex"), /Insert into note/);
  assert.match(all("latex"), /Settings → Inkweave → Handwriting recognition/);
  assert.match(all("text"), /To text/);
  assert.match(all("graphs"), /Auto-fix shapes/);
  assert.match(all("graphs"), /Hold to draw shapes/);
  assert.match(all("side-button"), /Open Air command with Pen button/);
  assert.match(all("ai"), /claude mcp add inkweave -- node/);
  for (const tool of ["write_handwriting", "write_math", "place_math", "draw_shape", "add_page"]) assert.match(all("ai"), new RegExp(tool));
});
