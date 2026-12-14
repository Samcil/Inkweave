import assert from "node:assert/strict";
export async function printBrowser(page) {
  const tap = (name) => page.getByRole("button", { name, exact: true }).click();
  const doc = () => page.evaluate(() => view.editor.getValue());
  const field = page.getByLabel("Review text");
  const ready = (expected) =>
    page.waitForFunction(
      (expected) =>
        document.querySelector(".iw-review textarea")?.value === expected,
      expected,
    );
  const draw = async (...points) => {
    const [[x, y], ...rest] = points;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const [x, y] of rest) await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  };
  const before = await page.evaluate(() => {
    cm.dom.style.height = "100%";
    cm.scrollDOM.style.overflow = "auto";
    view.leaf = {
      view,
      getViewState: () => ({ state: { mode: "preview" } }),
      setViewState: async ({ state }) => {
        view.getMode = () => state.mode;
      },
    };
    view.getMode = () => "preview";
    plugin.attach();
    return Object.keys(files);
  });
  await tap("Write");
  await field.waitFor();
  await tap("Tour");
  await tap("Next");
  await tap("End tour");
  const grip = page.getByLabel("Move tools", { exact: true });
  const box = await grip.boundingBox();
  await draw([box.x + 14, box.y + 18], [84, 154]);
  const after = await grip.boundingBox();
  assert.ok(Math.abs(after.x - 70) < 4 && after.y > 100, JSON.stringify(after));
  await page.locator('.iw-quick button[aria-label*="#c33943"]').first().click();
  assert.equal(await page.evaluate(() => plugin.prefs.pen.color), "#c33943");
  await page.locator(".iw-quick button").first().click();
  await tap("Pen");
  await page.getByRole("slider", { name: "Width" }).waitFor();
  await tap("Close options");
  await tap("Ink draft");
  assert.ok(await field.isHidden());
  const canvas = page.locator(".iw-transcribe .iw-ink-space canvas").last();
  for (let i = 0; i < 3; i++) {
    const touch = (type, y) =>
      canvas.dispatchEvent(type, {
        pointerType: "touch",
        pointerId: 2,
        isPrimary: true,
        clientX: 635,
        clientY: y,
        width: 8,
        height: 10,
      });
    await touch("pointerdown", 590);
    await touch("pointermove", 200);
    await touch("pointerup", 200);
  }
  await page.waitForFunction(() => cm.scrollDOM.scrollTop >= 1000);
  assert.equal(await doc(), "Before  after");
  await draw([200, 310], [200, 400]);
  await draw([260, 310], [260, 400]);
  await draw([284, 340], [284, 400]);
  await draw([200, 355], [260, 355]);
  await draw([290, 313]);
  await tap("Convert to text");
  await ready("Hi");
  await field.focus();
  await field.evaluate((el) => {
    el.setSelectionRange(1, 1);
    el.dispatchEvent(new Event("click"));
  });
  const alternative = page.locator(".iw-alternatives button").first();
  await alternative.click();
  assert.notEqual(await field.inputValue(), "Hi");
  await tap("Read again");
  await ready("Hi");
  await field.evaluate((el) => {
    el.setSelectionRange(1, 1);
    el.dispatchEvent(new Event("click"));
  });
  await alternative.waitFor();
  await draw([370, 310], [370, 400]);
  assert.equal(await alternative.count(), 0);
  await tap("Undo");
  await ready("Hi");
  await tap("Undo");
  await tap("Redo");
  await ready("Hi");
  await tap("Done");
  assert.equal(await doc(), "Before  after");
  await tap("Write");
  await ready("Hi");
  await page.waitForFunction(() => cm.scrollDOM.scrollTop >= 1000);
  await tap("Lasso");
  await draw([164, 289], [271, 289], [271, 440], [164, 440], [164, 289]);
  await ready("H");
  await field.fill("Hello ");
  await draw([225, 355], [160, 310]);
  await tap("Deselect");
  await tap("Done");
  await tap("Write");
  assert.equal(await field.inputValue(), "Hello ");
  await tap("Insert text");
  assert.equal(await doc(), "Before Hello  after");
  await ready("i");
  await field.fill("derivatives");
  await tap("Link note");
  assert.equal(await doc(), "Before Hello [[Power rule|derivatives]] after");
  await field.fill("\n$y=x^3$\nnext");
  await tap("Insert text");
  await tap("Done");
  assert.equal(
    await doc(),
    "Before Hello [[Power rule|derivatives]]\n$y=x^3$\nnext after",
  );
  assert.deepEqual(await page.evaluate(() => Object.keys(files)), before);
  await page.keyboard.insertText("!");
  assert.ok((await doc()).endsWith("next! after"));
  assert.equal(await page.locator(".iw-scroll-space").count(), 0);
  await tap("Write");
  await field.fill("keep this");
  await page.evaluate(() => {
    window.replace = view.editor.replaceRange;
    view.editor.replaceRange = () => {};
  });
  await tap("Insert text");
  assert.equal(await field.inputValue(), "keep this");
  await page.evaluate(() => {
    view.editor.replaceRange = (text, from, to) =>
      window.replace(text.slice(0, 2), from, to);
  });
  await tap("Insert text");
  assert.equal(await field.inputValue(), "keep this");
  assert.match(await page.evaluate(() => notices.at(-1)), /full edit/i);
  await page.evaluate(() => {
    view.editor.replaceRange = window.replace;
  });
  await page.evaluate(() =>
    cm.dispatch({ changes: { from: 0, insert: "Test " } }),
  );
  await tap("Insert text");
  assert.match(await page.evaluate(() => notices.at(-1)), /note changed/i);
  await tap("Done");
  await tap("Write");
  assert.equal(await field.inputValue(), "keep this");
  await page.evaluate(() => {
    const old = view.file.path;
    view.file.path = "Renamed.md";
    onRename(view.file, old);
  });
  await tap("Done");
  await tap("Write");
  assert.equal(await field.inputValue(), "keep this");
  await page.evaluate(() => {
    const old = view.file.path;
    view.file.path = "Calculus practice.md";
    onRename(view.file, old);
  });
  await field.fill("");
  await tap("Done");
  await page.evaluate(() => {
    cm.dispatch({
      changes: {
        from: 0,
        to: cm.state.doc.length,
        insert: "---\ntags: [abc]\n---\nBody",
      },
    });
    view.editor.setCursor({ line: 0, ch: 0 });
  });
  await tap("Write");
  await field.fill("Tail");
  await tap("Insert text");
  assert.equal(await doc(), "---\ntags: [abc]\n---\nBody\nTail");
  await tap("Done");
  await page.evaluate(() => {
    cm.dispatch({
      changes: { from: 0, to: cm.state.doc.length, insert: "Before  after" },
    });
    view.editor.setCursor({ line: 0, ch: 7 });
  });
  console.log(
    "CodeMirror print: Reading view, palette drag, tour, finger scroll, real Hi strokes, alternatives, resume, lasso correction, native Markdown and link insertion, no attachments, subsequent typing and conflict checks passed.",
  );
}
