import { printBrowser } from "./print-browser.mjs";
import { build } from "esbuild";
import assert from "node:assert/strict";

// Exercise a real CodeMirror 6 document, focus and text input. The adapter
// exposes the same cursor, line and range operations as Obsidian's Editor.
export async function editorBrowser(page) {
  const bundle = await build({
    stdin: {
      contents:
        'import {EditorView} from "@codemirror/view"; window.EditorView = EditorView;',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    view.getMode = () => "source";
    const parent = (view.contentEl =
      view.containerEl.createDiv("view-content"));
    parent.style.cssText = "position:relative;height:100vh";
    const cm = (window.cm = new EditorView({ doc: "Before  after", parent }));
    const offset = ({ line, ch }) => cm.state.doc.line(line + 1).from + ch;
    view.editor = {
      getValue: () => cm.state.doc.toString(),
      posToOffset: offset,
      getCursor: () => {
        const pos = cm.state.selection.main.head;
        const line = cm.state.doc.lineAt(pos);
        return { line: line.number - 1, ch: pos - line.from };
      },
      getLine: (n) => cm.state.doc.line(n + 1).text,
      replaceRange: (insert, from, to) =>
        cm.dispatch({
          changes: { from: offset(from), to: offset(to), insert },
        }),
      setCursor: (pos) => cm.dispatch({ selection: { anchor: offset(pos) } }),
      focus: () => cm.focus(),
    };
    view.editor.setCursor({ line: 0, ch: 7 });
    const drafts = new Map();
    plugin.app.loadLocalStorage = (k) => drafts.get(k);
    plugin.app.saveLocalStorage = (k, v) => drafts.set(k, structuredClone(v));
    window.properties = { cssclasses: ["article"], tags: ["math"] };
    plugin.app.fileManager = {
      processFrontMatter: async (file, edit) => edit(properties),
    };
    plugin.attach();
  });
  await printBrowser(page);
  const tap = (name) => page.getByRole("button", { name, exact: true }).click();
  const ink = page.getByLabel("Ink at cursor", { exact: true });
  const doc = () => page.evaluate(() => view.editor.getValue());
  const stroke = async () => {
    const b = await ink.boundingBox();
    await page.mouse.move(b.x + 112, b.y + 80);
    await page.mouse.down();
    await page.mouse.move(b.x + 302, b.y + 150, { steps: 10 });
    await page.mouse.up();
  };
  await page.evaluate(() => plugin.commands["editor-ink"]());
  const b = await ink.boundingBox();
  await page.mouse.click(b.x + 100, b.y + b.height - 16);
  await page.setViewportSize({ width: 1280, height: 390 });
  await page.locator("canvas.iw-bounded").waitFor();
  assert.ok((await ink.boundingBox()).width < 800);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("canvas.iw-bounded").waitFor({ state: "detached" });
  await tap("Undo");
  await stroke();
  await tap("Undo");
  await tap("Redo");
  await tap("Close ink");
  assert.equal(await doc(), "Before  after");
  await page.evaluate(() => plugin.commands["editor-ink"]());
  await tap("Insert ink and open keyboard");
  await ink.waitFor({ state: "detached" });
  const first = await doc();
  assert.match(
    first,
    /^Before !\[\[Inkweave\/iw-ink-[a-f0-9-]{36}\.svg\|\d+\]\] after$/,
  );
  const path = first.split("[[")[1].split("|")[0];
  const old = await page.evaluate((path) => files[path], path);
  assert.match(old, /<metadata id="inkweave">/);
  assert.ok(await page.evaluate(() => cm.hasFocus));
  await page.evaluate(() => plugin.commands["editor-edit"]());
  await ink.waitFor();
  await stroke();
  await tap("Insert ink");
  await ink.waitFor({ state: "detached" });
  const next = await doc();
  assert.notEqual(next, first);
  assert.equal(await page.evaluate((path) => files[path], path), old);
  await page.evaluate(() => {
    plugin.prefs.highlightsOnly = true;
    plugin.prefs.whole = true;
  });
  await page.evaluate(() => plugin.commands["editor-edit"]());
  await ink.waitFor();
  await tap("Eraser");
  await stroke();
  await tap("Close ink");
  await page.evaluate(() => plugin.commands["editor-edit"]());
  await tap("Insert ink");
  assert.equal(await doc(), "Before  after");
  await page.evaluate(() => view.editor.focus());
  assert.ok(await page.evaluate(() => cm.hasFocus));
  await page.keyboard.insertText("x squared");
  assert.equal(await doc(), "Before x squared after");
  await page.evaluate(() => plugin.commands["editor-ink"]());
  await stroke();
  await page.evaluate(() =>
    cm.dispatch({ changes: { from: 0, insert: "Changed " } }),
  );
  await tap("Insert ink");
  assert.ok(await ink.isVisible());
  assert.match(await page.evaluate(() => notices.at(-1)), /note changed/i);
  await page.evaluate(() => {
    window.storeDraft = plugin.app.saveLocalStorage;
    plugin.app.saveLocalStorage = () => {
      throw Error("quota");
    };
  });
  await tap("Close ink");
  assert.ok(await ink.isVisible());
  await page.evaluate(() => {
    view.getMode = () => "preview";
    plugin.attach();
    plugin.app.saveLocalStorage = window.storeDraft;
  });
  await page.waitForFunction(() =>
    Object.entries(files).some(
      ([path, body]) =>
        path.includes("Recovery-") &&
        !JSON.parse(body).links &&
        JSON.parse(body).page.strokes.length === 1,
    ),
  );
  await ink.waitFor({ state: "detached" });
  for (const layout of ["grid", "dots", "ruled", "default"]) {
    const props = await page.evaluate(async (value) => {
      window.nextLayout = value;
      await plugin.commands["note-layout"]();
      return properties;
    }, layout);
    assert.deepEqual(props, {
      cssclasses: [
        "article",
        ...(layout === "default" ? [] : ["iw-note-" + layout]),
      ],
      tags: ["math"],
    });
  }
  await page.evaluate(() => cm.destroy());
  console.log(
    "CodeMirror: ink insertion, local draft, re-edit, concurrent text, keyboard focus, text insertion and note layouts passed.",
  );
}
