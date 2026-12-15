import { test } from "node:test";
import * as assert from "node:assert/strict";
import { rankLinkTargets, type NoteEntry } from "../../src/core/link-targets";

// A stand-in for Obsidian's prepareFuzzySearch: letters in order, tighter is better.
const fuzzy = (query: string) => (text: string) => {
  const q = query.toLowerCase(), t = text.toLowerCase();
  let at = -1, first = -1;
  for (const ch of q) {
    at = t.indexOf(ch, at + 1);
    if (at < 0) return null;
    if (first < 0) first = at;
  }
  return -(at - first) - first * 0.1;
};

const notes: NoteEntry<string>[] = [
  { file: "a", name: "Power rule", aliases: [], mtime: 1 },
  { file: "b", name: "Powers of ten", aliases: [], mtime: 3 },
  { file: "c", name: "Chain rule", aliases: ["Differentiation by substitution"], mtime: 2 },
  { file: "d", name: "Start here", aliases: [], mtime: 9 },
];

test("an empty query lists notes, newest first, with no new-note offer", () => {
  assert.deepEqual(rankLinkTargets("", notes, fuzzy).map((c) => c.file), ["d", "b", "c", "a"]);
});

test("existing notes come before the offer to create one", () => {
  const out = rankLinkTargets("Power", notes, fuzzy);
  // Equal matches go newest first.
  assert.deepEqual(out.map((c) => c.file ?? `new:${c.name}`), ["b", "a", "new:Power"]);
});

test("an exact name (any case) means no new-note offer", () => {
  const out = rankLinkTargets("power RULE", notes, fuzzy);
  assert.equal(out[0].file, "a");
  assert.ok(out.every((c) => c.file));
});

test("aliases find their note, and say which alias matched", () => {
  const out = rankLinkTargets("substitution", notes, fuzzy);
  assert.equal(out[0].file, "c");
  assert.equal(out[0].alias, "Differentiation by substitution");
});

test("a fuzzy match finds a note a substring search would miss", () => {
  assert.equal(rankLinkTargets("pwr rl", notes, fuzzy)[0].file, "a");
});

test("names Obsidian can't link to are never offered as new notes", () => {
  for (const bad of ["a#b", "x|y", "[[z]]", "p^q"]) assert.ok(rankLinkTargets(bad, notes, fuzzy).every((c) => c.file), bad);
});
