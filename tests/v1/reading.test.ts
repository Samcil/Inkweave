import { test } from "node:test";
import * as assert from "node:assert/strict";
import { dataSpan, newNotebookText, serializeNotebook, parseNotebook } from "../../src/core/format";
import { blankPage } from "../../src/core/types";

// Reading view shows the hidden data comment as one empty section, and the editor folds it:
// both need to know exactly which lines and characters it covers.
test("dataSpan finds the hidden page data: the %% comment after the marker, not the visible lines", () => {
  const head = "---\ninkweave: notebook\n---\n\n# Kinetics\n\nA %% comment %% of my own.\n\n%%\nmine\n%%\n";
  const doc = parseNotebook(newNotebookText()).doc;
  const page2 = blankPage("ruled");
  const withMaths = { pages: [{ ...doc.pages[0], items: [{ id: "m1aaa", x: 10, y: 10, w: 80, h: 30, src: "$k = \\ln 2 / t_{1/2}" }] }, page2] };
  const text = serializeNotebook(head, withMaths);
  const span = dataSpan(text)!;
  const lines = text.split("\n");
  assert.equal(lines[span.startLine], "%%");
  assert.equal(lines[span.startLine + 1].startsWith("```inkweave-page"), true);
  assert.equal(lines[span.endLine], "%%");
  assert.ok(lines.slice(0, span.startLine).some((l) => l.startsWith("- math $")), "the visible maths line stays outside");
  assert.equal(text.slice(span.from, span.to), lines.slice(span.startLine, span.endLine + 1).join("\n"));
  assert.equal(span.pages, 2);
  assert.ok(lines[span.markerLine].startsWith("%% Inkweave:"), "the marker, where the index lines begin");
  assert.ok(span.markerLine < span.startLine);
});

test("dataSpan keeps its offsets with Windows line endings, and refuses text that is not a notebook", () => {
  const text = newNotebookText().replace(/\n/g, "\r\n");
  const span = dataSpan(text)!;
  assert.ok(text.slice(span.from, span.to).startsWith("%%\r\n```inkweave-page"));
  assert.ok(text.slice(span.from, span.to).endsWith("```\r\n%%"));
  assert.equal(span.pages, 1);
  assert.equal(dataSpan("# Just a note\n\n%%\n```inkweave-page\n```\n%%\n"), undefined, "no marker: not a notebook");
  assert.equal(dataSpan(newNotebookText().replace(/\n%%\n$/, "\n")), undefined, "an unclosed comment is not folded");
});
