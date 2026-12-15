import { test } from "node:test";
import * as assert from "node:assert/strict";
import { cleanResult, recognizePrompt, toMarkdown } from "../../src/core/recognize";

test("recognition results lose fences and dollar wrappers, then become Markdown", () => {
  assert.equal(cleanResult("```latex\nx^2 + 1\n```", "math"), "x^2 + 1");
  assert.equal(cleanResult("$$ \\frac{a}{b} $$", "math"), "\\frac{a}{b}");
  assert.equal(cleanResult("\\[ a=b \\]", "math"), "a=b");
  assert.equal(cleanResult("$y$", "math"), "y");
  assert.equal(cleanResult("  Hello $x$ world \n", "text"), "Hello $x$ world", "inline maths in text is kept");
  assert.equal(toMarkdown("x^2", "math"), "$$\nx^2\n$$");
  assert.equal(toMarkdown("Notes", "text"), "Notes");
  assert.match(recognizePrompt("math"), /LaTeX/);
});

// --- keyless handwriting (stroke recogniser) and AI providers ------------------

import { inkLines, handwritingRequest, handwritingReply, handwritingLanguage } from "../../src/core/handwriting";
import { providerRequest, providerReply, validProvider, modelOf } from "../../src/core/providers";

const stroke = (x: number, y: number, h = 30) => [0, 1, 2, 3].map((i) => ({ x: x + i * 3, y: y + (i * h) / 3, p: 0.5 }));

test("ink is split into lines top to bottom, keeping written order within a line", () => {
  const dot = [{ x: 62, y: 92, p: 0.5 }, { x: 63, y: 93, p: 0.5 }];
  const strokes = [stroke(200, 300), stroke(10, 100), stroke(60, 100), dot, stroke(10, 300), stroke(110, 104, 22)];
  const lines = inkLines(strokes);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].map((s) => s[0].x), [10, 60, 62, 110], "the i's dot stays on its line, order as written");
  assert.deepEqual(lines[1].map((s) => s[0].x), [200, 10]);
  assert.deepEqual(inkLines([]), []);
});

test("the handwriting request has one entry per line, in coordinates from the line's corner", () => {
  const body = JSON.parse(handwritingRequest(inkLines([stroke(10, 100), stroke(50, 100)]), "en"));
  assert.equal(body.requests.length, 1);
  const r = body.requests[0];
  assert.equal(r.language, "en");
  assert.equal(r.ink.length, 2);
  assert.deepEqual(r.ink[0][0].slice(0, 2), [0, 3]);
  assert.deepEqual(r.ink[0][1].slice(0, 2), [0, 10]);
  assert.deepEqual(r.writing_guide, { writing_area_width: 49, writing_area_height: 30 });
});

test("the service's reply becomes lines of text; failures say so", () => {
  const reply = ["SUCCESS", [["a", ["hello", "hallo"], [], {}], ["b", ["world"], [], {}]]];
  assert.equal(handwritingReply(reply), "hello\nworld");
  assert.throws(() => handwritingReply(["FAILED_TO_PARSE_REQUEST_BODY"]), /could not read/);
  assert.throws(() => handwritingReply(["SUCCESS", [["a", [], [], {}]]]), /No words/);
  assert.equal(handwritingLanguage("en-GB"), "en");
  assert.equal(handwritingLanguage("fr"), "fr");
  assert.equal(handwritingLanguage("zh-TW"), "zh_TW");
  assert.equal(handwritingLanguage(undefined), "en");
});

test("an OpenAI-compatible provider gets a chat request with the image; a local server needs no key", () => {
  const cfg = validProvider({ provider: "openai", model: "llava", baseUrl: "http://localhost:11434/v1/" });
  const r = providerRequest(cfg, "", "AAAA", "math");
  assert.equal(r.url, "http://localhost:11434/v1/chat/completions");
  assert.equal(r.headers.authorization, undefined);
  const body = JSON.parse(r.body);
  assert.equal(body.model, "llava");
  assert.equal(body.messages[1].content[0].image_url.url, "data:image/png;base64,AAAA");
  assert.match(body.messages[1].content[1].text, /LaTeX/);
  assert.equal(providerRequest(cfg, "sk-1", "AAAA", "text").headers.authorization, "Bearer sk-1");
  assert.equal(providerReply("openai", 200, { choices: [{ message: { content: "x^2" } }] }), "x^2");
});

test("Gemini gets generateContent with the key in a header, never the URL", () => {
  const cfg = validProvider({ provider: "gemini", model: "gemini-x" });
  const r = providerRequest(cfg, "AIza1", "AAAA", "text");
  assert.equal(r.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent");
  assert.equal(r.headers["x-goog-api-key"], "AIza1");
  assert.ok(!r.url.includes("AIza1"));
  assert.equal(JSON.parse(r.body).contents[0].parts[0].inline_data.data, "AAAA");
  assert.equal(providerReply("gemini", 200, { candidates: [{ content: { parts: [{ text: "a" }, { text: "b" }] } }] }), "ab");
});

test("provider settings are read leniently and errors are plain", () => {
  assert.deepEqual(validProvider({ provider: "bogus", model: 3 }), { provider: "anthropic", model: "", baseUrl: "" });
  assert.equal(modelOf(validProvider({})), "claude-opus-5-5");
  assert.throws(() => providerRequest(validProvider({ provider: "gemini" }), "k", "A", "text"), /Choose a model/);
  assert.throws(() => providerRequest(validProvider({ provider: "gemini", model: "m" }), "", "A", "text"), /API key/);
  assert.throws(() => providerRequest(validProvider({ provider: "openai", model: "m", baseUrl: "ftp://x" }), "", "A", "text"), /https/);
  assert.throws(() => providerReply("openai", 401, { error: { message: "bad key" } }), /rejected: bad key/);
  assert.throws(() => providerReply("gemini", 200, { candidates: [] }), /No text/);
});
