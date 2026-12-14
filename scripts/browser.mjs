import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(String(e));
  });
  page.setDefaultTimeout(3500);
  await page.route("http://localhost/", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: "<style>body {margin:0} .modal {position:fixed;inset:0;z-index:10} </style><main></main>",
    }),
  );
  await page.goto("http://localhost/");
  await page.addStyleTag({ path: "styles.css" });
  // Only simulate the host APIs used by the bundled plugin. The canvas,
  // browser pointer capture, storage logic and tool actions are real.
  await page.evaluate(() => {
    const el = HTMLElement.prototype;
    el.createEl = function (tag, { cls = "", attr = {}, text = "" } = {}) {
      const child = document.createElement(tag);
      child.className = cls;
      child.textContent = text;
      for (const [key, value] of Object.entries(attr))
        child.setAttribute(key, value);
      this.append(child);
      return child;
    };
    el.createDiv = function (cls) {
      return this.createEl("div", { cls });
    };
    el.addClass = function (cls) {
      this.classList.add(cls);
    };
    el.setText = function (t) {
      this.textContent = t;
    };
    el.empty = function () {
      this.replaceChildren();
    };
    class MarkdownView {
      file = { path: "Calculus practice.md", basename: "Calculus practice" };
      containerEl = document.querySelector("main");
      getMode() {
        return "preview";
      }
    }
    const view = new MarkdownView();
    window.view = view;
    window.files = { [view.file.path]: "# Practice" };
    const app = {
      workspace: {
        getActiveViewOfType: () => view,
        on() {},
        onLayoutReady(f) {
          f();
        },
        iterateAllLeaves(f) {
          f({ view });
        },
      },
      metadataCache: { fileToLinktext: () => "Power rule" },
      vault: {
        read: (f) => files[f.path],
        getAbstractFileByPath: () => true,
        getFileByPath: (path) =>
          path === view.file.path
            ? view.file
            : Object.hasOwn(files, path)
              ? { path }
              : null,
        create: (path, v) => (files[path] = v),
        process: (f, edit) => (files[f.path] = edit(files[f.path])),
      },
    };
    class Plugin {
      app = app;
      registerEvent() {}
      commands = {};
      addCommand({ id, callback }) {
        this.commands[id] = callback;
      }
      registerDomEvent(el, event, cb) {
        el.addEventListener(event, cb);
      }
      registerMarkdownCodeBlockProcessor(language, processor) {
        this[language] = processor;
      }
      addSettingTab() {}
      addRibbonIcon() {}
      loadData() {
        return this.data;
      }
      saveData(d) {
        this.data = structuredClone(d);
      }
    }
    class Modal {
      constructor(app) {
        this.app = app;
      }
      scope = { register() {} };
      open() {
        this.modalEl = document.body.createDiv("modal");
        this.contentEl = this.modalEl.createDiv("modal-content");
        this.onOpen();
      }
      close() {
        this.onClose();
        this.modalEl.remove();
      }
      setTitle() {}
    }
    window.module = { exports: {} };
    window.require = () => ({
      Plugin,
      MarkdownView,
      MarkdownRenderChild: class {
        constructor(el) {
          this.containerEl = el;
        }
      },
      Modal,
      PluginSettingTab: class {},
      Notice: class {
        constructor(text) {
          if (!text.startsWith("Ink ready")) throw Error(text);
        }
      },
      FuzzySuggestModal: class {
        setPlaceholder() {}
        open() {
          this.onChooseItem({ path: "Power rule.md" });
        }
      },
      setIcon(b, icon) {
        b.createEl("span", { text: icon[0] });
      },
    });
  });
  await page.addScriptTag({ path: "main.js" });
  await page.evaluate(async () => {
    window.plugin = new module.exports.default();
    await plugin.onload();
  });
  const tap = (label) =>
    page.getByRole("button", { name: label, exact: true }).click();
  await page.evaluate(() => plugin.commands.write());
  const canvas = page.locator("canvas").last();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tooltip = page.getByRole("tooltip");
  await button("Eraser").hover();
  await tooltip.waitFor();
  assert.match(await tooltip.innerText(), /Whole stroke/);
  assert.ok(
    await button("Eraser").evaluate((b) => b.classList.contains("iw-hinted")),
  );
  await page.keyboard.press("Escape");
  await tooltip.waitFor({ state: "hidden" });
  await button("Lasso").dispatchEvent("pointerover", {
    pointerType: "pen",
    buttons: 0,
  });
  await tooltip.waitFor();
  assert.match(await tooltip.innerText(), /circle several/);
  await button("Lasso").dispatchEvent("pointerout", { pointerType: "pen" });
  await tooltip.waitFor({ state: "hidden" });
  await button("Tour").tap();
  const title = page.locator(".iw-message strong");
  assert.equal(await title.innerText(), "Pen");
  await tap("Next");
  assert.equal(await title.innerText(), "Tool options");
  await tap("Back");
  await page.keyboard.press("ArrowRight");
  assert.equal(await title.innerText(), "Tool options");
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [800, 1280],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    for (const name of ["Lasso", "Undo", "Save & close"]) {
      const b = await button(name).boundingBox();
      assert.ok(b.x >= 0 && b.x + b.width <= width);
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      assert.equal(await title.innerText(), name);
      const card = await page.locator(".iw-card").boundingBox();
      assert.ok(
        card.x >= 0 &&
          card.x + card.width <= width &&
          card.y >= 0 &&
          card.y + card.height <= height,
      );
      assert.ok(card.y > b.y + b.height);
    }
  }
  await tap("Finish");
  assert.equal(await button("Pen").getAttribute("aria-pressed"), "true");
  assert.ok(await button("Undo").isDisabled());
  await tap("Tour");
  await tap("Next");
  await page.keyboard.press("Escape");
  await page.locator(".iw-tour").waitFor({ state: "hidden" });
  assert.ok(await canvas.isVisible());
  const drag = async (points) => {
    const { x, y, width, height } = await canvas.boundingBox();
    assert.ok(Math.abs(width / height - 1.5) < 0.01);
    for (const [i, [a, b]] of points.entries()) {
      await page.mouse.move(x + (width * a) / 1200, y + (height * b) / 800, {
        steps: i ? 6 : 1,
      });
      if (!i) await page.mouse.down();
    }
    await page.mouse.up();
  };
  await tap("Paper");
  await tap("Grid");
  await drag([
    [100, 200],
    [500, 200],
  ]);
  await tap("Eraser");
  await drag([
    [300, 180],
    [300, 220],
  ]);
  await tap("Undo");
  await tap("Redo");
  await tap("Lasso");
  await drag([[150, 200]]);
  await tap("Tour");
  const duplicate = await button("Duplicate").boundingBox();
  await page.touchscreen.tap(duplicate.x + 10, duplicate.y + 10);
  assert.equal(await title.innerText(), "Duplicate");
  await tap("End tour");
  await tap("Duplicate");
  await tap("Delete");
  await drag([[140, 200]]);
  await drag([
    [140, 200],
    [140, 300],
  ]);
  await tap("Link note");
  await tap("Highlighter");
  await drag([
    [200, 450],
    [400, 450],
  ]);
  await tap("Shape");
  await tap("Tool options");
  await tap("Rectangle");
  await drag([
    [700, 200],
    [900, 500],
  ]);
  await tap("Save & close");
  await canvas.waitFor({ state: "detached" });
  const files = await page.evaluate(() => window.files);
  const data = JSON.parse(
    files[Object.keys(files).find((k) => k.endsWith(".json"))],
  );
  assert.equal(data.strokes.length, 4);
  assert.equal(data.paper, "grid");
  assert.equal(data.regions.length, 1);
  assert.equal(data.strokes[0].points[0].y, 300);
  assert.equal(data.strokes[2].style.kind, "highlighter");
  assert.match(files["Calculus practice.md"], /\[\[Power rule\]\]/);
  await page.evaluate(() => plugin.commands.write());
  await tap("Linked equations");
  await tap("Equation 1");
  await tap("Deselect");
  await tap("Save & close");
  await canvas.waitFor({ state: "detached" });
  // Convert the existing preview once, then exercise the Markdown processor
  // in a transformed container like a zoomed Canvas card.
  await tap("Write here");
  await page.evaluate(() => {
    window.renderInk = () => {
      const md = files[view.file.path];
      const source = md
        .split("`".repeat(3) + "inkweave\n")[1]
        .split("`".repeat(3))[0];
      const host = view.containerEl.createDiv("card");
      host.style.cssText =
        "width:760px;transform:scale(.82);transform-origin:top left;";
      plugin.inkweave(source, host, {
        sourcePath: view.file.path,
        addChild(child) {
          window.blockChild = child;
          child.onload();
        },
      });
    };
    renderInk();
  });
  await canvas.waitFor();
  assert.equal(await page.locator(".modal").count(), 0);
  assert.equal(await button("Write here").count(), 0);
  await tap("Tour");
  await tap("Next");
  await tap("End tour");
  await canvas.dispatchEvent("pointermove", { pointerType: "pen", buttons: 0 });
  const signal = page.locator(".iw-signal");
  assert.equal(await signal.innerText(), "Pen detected");
  await canvas.dispatchEvent("pointerdown", {
    pointerType: "pen",
    button: 2,
    buttons: 2,
    pressure: 0,
  });
  assert.equal(await signal.innerText(), "Button held · Eraser");
  await canvas.dispatchEvent("pointerup", {
    pointerType: "pen",
    button: 2,
    buttons: 0,
  });
  assert.equal(await signal.innerText(), "Button released");
  assert.equal(await button("Pen").getAttribute("aria-pressed"), "true");
  const saved = () =>
    page
      .locator(".iw-sync")
      .filter({ hasText: /^Saved$/ })
      .waitFor();
  const countInk = () =>
    page.evaluate(
      () =>
        JSON.parse(files[Object.keys(files).find((k) => k.endsWith(".json"))])
          .strokes.length,
    );
  await drag([
    [100, 700],
    [450, 700],
  ]);
  await saved();
  assert.equal(await countInk(), 5);
  // Simulate a barrel press in hover, then an eraser sweep cutting one
  // continuous stroke, and release in contact. Synthetic pointers do not
  // have a browser capture target. Real mouse capture is exercised above.
  await canvas.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const pointer = (type, button, buttons, x, y) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          pointerType: "pen",
          pointerId: 19,
          button,
          buttons,
          pressure: buttons & 1 ? 0.5 : 0,
          clientX: rect.x + (x * rect.width) / 1200,
          clientY: rect.y + (y * rect.height) / 800,
        }),
      );
    el.setPointerCapture = () => {};
    try {
      pointer("pointerdown", 2, 2, 260, 660);
      pointer("pointermove", 0, 3, 260, 670);
      pointer("pointermove", -1, 3, 260, 730);
      pointer("pointermove", 2, 1, 260, 740);
      pointer("pointermove", -1, 1, 320, 740);
      pointer("pointerup", 0, 0, 320, 740);
    } finally {
      delete el.setPointerCapture;
    }
  });
  await tap("Save");
  await saved();
  assert.equal(await countInk(), 7);
  assert.equal(await signal.innerText(), "Button released");
  await tap("Undo");
  await tap("Undo");
  await tap("Undo");
  await tap("Save");
  await saved();
  assert.equal(await countInk(), 4);
  await tap("Redo");
  await page.evaluate(() => blockChild.onunload());
  await canvas.waitFor({ state: "detached" });
  assert.equal(await countInk(), 5);
  await page.evaluate(() => renderInk());
  await canvas.waitFor();
  assert.ok(await button("Undo").isDisabled());
  await tap("Linked equations");
  await tap("Equation 1");
  await tap("Deselect");
  await page.evaluate(() => blockChild.onunload());
  assert.equal(await page.locator("canvas").count(), 0);
  await page.evaluate(() => plugin.onunload());
  assert.equal(await page.locator(".iw-write").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: inline migration, pen signal, scaled card, autosave, tour, hints, touch, keyboard, write, erase, undo/redo, select, duplicate, delete, move, link, highlight, draw shape, save, reopen and unload passed.",
  );
} finally {
  await browser.close();
}
