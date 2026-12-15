// Real-browser checks of the editor harness with trusted pen and touch input
// from the Chrome DevTools Protocol. Run: npm run browser
// Screenshots go to SHOTS (default: ./dist/shots).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const candidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) throw new Error("No Chromium found. Set CHROME_PATH.");
const shots = resolve(process.env.SHOTS ?? "dist/shots");
mkdirSync(shots, { recursive: true });
const url = pathToFileURL(resolve("dist/harness.html")).href;

const browser = await chromium.launch({ executablePath });
const errors = [];
const passed = [];
const only = process.env.IW_ONLY; // run only the steps whose name contains this
const step = async (name, fn) => {
  if (only && !name.includes(only)) return;
  await fn();
  passed.push(name);
};

async function open(viewport, query = "?reset") {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  await page.goto(url + query);
  await page.waitForSelector(".iw-toolbar");
  const cdp = await context.newCDPSession(page);
  const stage = await page.locator(".iw-stage-wrap").boundingBox();
  return { context, page, cdp, stage };
}

// --- input helpers (trusted events) ---------------------------------------------
const pen = (cdp) => ({
  async hover(x, y, buttons = 0) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, pointerType: "pen", buttons, button: "none" });
  },
  async stroke(points, { barrel = false, hold = 0, letGo = Infinity } = {}) {
    const button = barrel ? "right" : "left";
    const buttons = barrel ? 2 : 1;
    const [x0, y0] = points[0];
    // A hand holding the side button keeps holding it as the nib comes down.
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0, y: y0, pointerType: "pen", buttons: barrel ? 2 : 0, button: "none" });
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, pointerType: "pen", button, buttons, clickCount: 1, force: 0.6 });
    // letGo: the side button is released at this point while the nib stays down.
    for (const [k, [x, y, f = 0.6]] of points.slice(1).entries())
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, pointerType: "pen", button, buttons: k + 1 >= letGo ? 1 : buttons, force: f });
    if (hold) await new Promise((r) => setTimeout(r, hold));
    const [x1, y1] = points[points.length - 1];
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x1, y: y1, pointerType: "pen", button, buttons: 0, clickCount: 1 });
  },
});
async function touch(cdp, frames) {
  // frames: arrays of [x, y] per finger; [] releases all.
  let prev = 0;
  for (const f of frames) {
    const type = f.length === 0 ? "touchEnd" : prev === 0 ? "touchStart" : f.length !== prev ? "touchStart" : "touchMove";
    const touchPoints = f.map(([x, y], id) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 0.5 }));
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    prev = f.length;
  }
}
const line = (x0, y0, x1, y1, n = 24) => Array.from({ length: n }, (_, i) => [x0 + ((x1 - x0) * i) / (n - 1), y0 + ((y1 - y0) * i) / (n - 1)]);
const state = (page, fn) => page.evaluate(fn);
const strokes = (page) => state(page, () => window.inkweave.canvas.doc.pages.reduce((n, p) => n + p.strokes.length, 0));
const view = (page) => state(page, () => ({ ...window.inkweave.canvas.renderer.view }));
async function inkPixels(page, x, y, w, h) {
  return page.evaluate(([x, y, w, h]) => {
    const c = document.querySelector(".iw-dry");
    const dpr = c.width / c.getBoundingClientRect().width;
    const d = c.getContext("2d").getImageData(x * dpr, y * dpr, w * dpr, h * dpr).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
    return n;
  }, [x, y, w, h]);
}

try {
  // ---------------------------------------------------------------- desktop, light
  const { page, cdp, stage, context } = await open({ width: 1280, height: 800 });
  const P = pen(cdp);
  const sx = stage.x,
    sy = stage.y;

  await step("pen draws one stroke with trusted pen input", async () => {
    await P.stroke(line(sx + 300, sy + 200, sx + 700, sy + 260));
    assert.equal(await strokes(page), 1);
    assert.ok((await inkPixels(page, 300, 190, 400, 80)) > 200, "ink is visible on the dry canvas");
    const s = await state(page, () => window.inkweave.canvas.doc.pages[0].strokes[0]);
    assert.equal(s.style.pen, "fountain");
    assert.ok(s.points.length >= 20);
  });

  await step("side button held while touching erases, and the toolbar reports it", async () => {
    await P.hover(sx + 500, sy + 150, 2);
    const signal = await page.locator(".iw-signal").textContent();
    assert.match(signal, /Button held/);
    await P.stroke(line(sx + 500, sy + 150, sx + 500, sy + 320, 30), { barrel: true });
    const n = await strokes(page);
    assert.equal(n, 2, "the cut leaves two fragments");
    await P.hover(sx + 900, sy + 500, 0);
  });

  await step("undo and redo restore the gesture as one step", async () => {
    await page.keyboard.press("Control+z");
    assert.equal(await strokes(page), 1);
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await strokes(page), 2);
    await page.keyboard.press("Control+z");
  });

  await step("after a pen is seen, one finger scrolls instead of drawing", async () => {
    await new Promise((r) => setTimeout(r, 450)); // touches right after the pen count as a palm
    const before = await view(page);
    await touch(cdp, [[[sx + 600, sy + 600]], [[sx + 600, sy + 560]], [[sx + 600, sy + 480]], [[sx + 600, sy + 400]], []]);
    const after = await view(page);
    assert.equal(await strokes(page), 1);
    assert.ok(after.y < before.y - 100, `scrolled ${before.y} -> ${after.y}`);
  });

  await step("two-finger tap undoes", async () => {
    await P.stroke(line(sx + 300, sy + 400, sx + 500, sy + 420));
    assert.equal(await strokes(page), 2);
    await new Promise((r) => setTimeout(r, 450)); // clear the pen-near palm guard
    await touch(cdp, [[[sx + 400, sy + 600]], [[sx + 400, sy + 600], [sx + 480, sy + 600]], []]);
    assert.equal(await strokes(page), 1);
  });

  await step("pinch zooms about the fingers", async () => {
    const before = await view(page);
    await new Promise((r) => setTimeout(r, 450));
    await touch(cdp, [
      [[sx + 500, sy + 400]],
      [[sx + 500, sy + 400], [sx + 600, sy + 400]],
      [[sx + 480, sy + 400], [sx + 620, sy + 400]],
      [[sx + 450, sy + 400], [sx + 650, sy + 400]],
      [[sx + 420, sy + 400], [sx + 680, sy + 400]],
      [],
    ]);
    const after = await view(page);
    assert.ok(after.scale > before.scale * 1.3, `scale ${before.scale} -> ${after.scale}`);
    await page.evaluate(() => {
      const c = window.inkweave.canvas;
      c.renderer.setView({ ...c.renderer.view, scale: 0.85 });
    });
  });

  await step("lasso selects, drags (keeping IDs) and links to a note", async () => {
    await page.evaluate(() => {
      const c = window.inkweave.canvas;
      c.setDoc({ pages: c.doc.pages }, {});
      c.renderer.requestFull();
    });
    await page.waitForTimeout(50);
    // Scroll back to top so the first stroke is on screen.
    await page.evaluate(() => {
      const c = window.inkweave.canvas;
      c["setView"]({ scale: 0.85, x: 0, y: 48 });
    });
    await page.waitForTimeout(50);
    const target = await page.evaluate(() => {
      const c = window.inkweave.canvas;
      const s = c.doc.pages[0].strokes[0];
      const v = c.renderer.view;
      const o = c.renderer.docLayout.origins[0];
      const xs = s.points.map((p) => (o.x + p.x) * v.scale + v.x);
      const ys = s.points.map((p) => (o.y + p.y) * v.scale + v.y);
      return { id: s.id, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    await page.getByRole("button", { name: "Lasso", exact: true }).click();
    const m = 30;
    const loop = [
      [target.x0 - m, target.y0 - m], [target.x1 + m, target.y0 - m], [target.x1 + m, target.y1 + m], [target.x0 - m, target.y1 + m], [target.x0 - m, target.y0 - m + 1],
    ].map(([x, y]) => [x + sx, y + sy]);
    const dense = loop.flatMap((p, i) => (i ? line(loop[i - 1][0], loop[i - 1][1], p[0], p[1], 8).slice(1) : [p]));
    await P.stroke(dense);
    const sel = await state(page, () => window.inkweave.canvas.selection);
    assert.deepEqual(sel?.ids, [target.id]);
    assert.equal(await page.locator(".iw-selbar").isVisible(), true);
    const cx = sx + (target.x0 + target.x1) / 2,
      cy = sy + (target.y0 + target.y1) / 2;
    await P.stroke(line(cx, cy, cx + 60, cy + 90, 12));
    const moved = await state(page, () => window.inkweave.canvas.doc.pages[0].strokes[0]);
    assert.equal(moved.id, target.id, "moving keeps the stroke ID");
    await page.getByRole("button", { name: "Link to note" }).click();
    await page.getByRole("textbox", { name: "Note name" }).fill("Power rule");
    await page.getByRole("button", { name: "Link", exact: true }).click();
    await page.waitForFunction(() => window.inkweave.text().includes("[[Power rule]]"));
    assert.equal(await page.getByRole("button", { name: "Open Power rule" }).isVisible(), true);
    await page.screenshot({ path: `${shots}/desktop-light-selection.png` });
    await page.keyboard.press("Escape");
  });

  await step("pause at the end of a stroke snaps a rough box to a rectangle", async () => {
    await page.getByRole("button", { name: "Pen", exact: true }).click();
    const rough = [
      ...line(sx + 300, sy + 500, sx + 520, sy + 504, 14),
      ...line(sx + 520, sy + 504, sx + 516, sy + 640, 10).slice(1),
      ...line(sx + 516, sy + 640, sx + 302, sy + 636, 14).slice(1),
      ...line(sx + 302, sy + 636, sx + 301, sy + 506, 10).slice(1),
    ];
    await P.stroke(rough, { hold: 700 });
    const last = await state(page, () => window.inkweave.canvas.doc.pages[0].strokes.at(-1).points.map((p) => [p.x, p.y]));
    const xs = new Set(last.map(([x]) => Math.round(x)));
    // A snapped rectangle has long runs on exactly two x values for the sides.
    const counts = [...xs].map((x) => last.filter(([lx]) => Math.round(lx) === x).length).sort((a, b) => b - a);
    assert.ok(counts[0] >= 10 && counts[1] >= 10, `vertical sides are straight: ${counts.slice(0, 3)}`);
  });

  await step("auto-fix shapes: a wobbly star snaps when the pen lifts, no pause; a small o stays as written", async () => {
    const button = page.getByRole("toolbar", { name: "Ink tools" }).getByRole("button", { name: "Auto-fix shapes", exact: true });
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    // Radii of the kept ink about its centre: the farthest point near each of
    // five directions (the tips), or every point (for the o).
    const radii = (dirs) =>
      page.evaluate((dirs) => {
        // The newest stroke on any page: earlier steps leave the view scrolled.
        const pts = window.inkweave.canvas.doc.pages.flatMap((p) => p.strokes).reduce((a, b) => (b.points.at(-1).t > a.points.at(-1).t ? b : a)).points;
        const c = { x: pts.reduce((n, q) => n + q.x, 0) / pts.length, y: pts.reduce((n, q) => n + q.y, 0) / pts.length };
        const r = (q) => Math.hypot(q.x - c.x, q.y - c.y);
        if (!dirs) return pts.map(r);
        return dirs.map((d) => Math.max(...pts.filter((q) => Math.abs(Math.cos(Math.atan2(q.y - c.y, q.x - c.x) - d)) > Math.cos(0.3)).map(r)));
      }, dirs ?? null);
    const spread = (rs) => (Math.max(...rs) - Math.min(...rs)) / (rs.reduce((n, x) => n + x, 0) / rs.length);
    // A wobbly star drawn in one stroke, one tip short by 12%, aimed through the
    // renderer: earlier steps leave the view zoomed and scrolled.
    await state(page, () => window.inkweave.canvas.goToPage(0));
    const at = await state(page, () => ({ o: window.inkweave.canvas.renderer.docLayout.origins[0], v: { ...window.inkweave.canvas.renderer.view } }));
    const screen = (px, py) => [sx + (at.o.x + px) * at.v.scale + at.v.x, sy + (at.o.y + py) * at.v.scale + at.v.y];
    const [cx, cy] = screen(700, 300),
      r = 110 * at.v.scale;
    const dirs = Array.from({ length: 5 }, (_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / 5);
    const tips = Array.from({ length: 6 }, (_, i) => {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5, k = i % 5 === 2 ? 0.88 : 1;
      return [cx + r * k * Math.cos(a), cy + r * k * Math.sin(a)];
    });
    const star = tips.slice(1).flatMap(([x, y], i) => line(tips[i][0], tips[i][1], x, y, 16).slice(i ? 1 : 0)).map(([x, y], k) => [x + 2 * Math.sin(k * 1.7), y + 2 * Math.cos(k * 1.3)]);
    await P.stroke(star);
    const tipRadii = await radii(dirs);
    const tidy = spread(tipRadii);
    assert.ok(tidy < 0.02, `star tips evened out: spread ${tidy.toFixed(3)} radii ${tipRadii.map((x) => x.toFixed(1))}`);
    // An uneven o, letter-sized: auto-fix must leave it alone.
    const o = Array.from({ length: 30 }, (_, k) => {
      const a = (k * 2 * Math.PI) / 27, rr = 9 + 2 * Math.sin(3 * a);
      const [ox, oy] = screen(880, 300);
      return [ox + rr * Math.cos(a), oy + rr * Math.sin(a)];
    });
    await P.stroke(o);
    const written = spread(await radii());
    assert.ok(written > 0.2, `the o kept as written: spread ${written.toFixed(3)}`);
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "false");
  });

  await step("highlighter strokes are stored and drawn translucent", async () => {
    await page.getByRole("button", { name: "Highlighter", exact: true }).click();
    await P.stroke(line(sx + 280, sy + 300, sx + 720, sy + 300));
    const pens = await state(page, () => window.inkweave.canvas.doc.pages[0].strokes.map((s) => s.style.pen));
    assert.ok(pens.includes("highlighter"));
    await page.getByRole("button", { name: "Pen", exact: true }).click();
  });

  await step("the notebook survives a reload", async () => {
    const n = await strokes(page);
    const text = await state(page, () => window.inkweave.text());
    await page.goto(url); // without ?reset, which would clear storage
    await page.waitForSelector(".iw-toolbar");
    assert.equal(await strokes(page), n);
    assert.equal(await state(page, () => window.inkweave.text()), text, "re-serialises byte for byte");
    await page.screenshot({ path: `${shots}/desktop-light.png` });
  });

  await step("pen probe reports side button and pressure", async () => {
    await page.evaluate(() => window.inkweave.openProbe());
    const pad = await page.locator(".iw-probe-pad").boundingBox();
    const PP = pen(cdp);
    await PP.hover(pad.x + 40, pad.y + 40);
    await PP.stroke(line(pad.x + 40, pad.y + 60, pad.x + 300, pad.y + 120, 20));
    await PP.stroke(line(pad.x + 40, pad.y + 160, pad.x + 300, pad.y + 200, 10), { barrel: true });
    const table = await page.locator(".iw-probe-table").innerText();
    assert.match(table, /Side button while touching \(buttons&2\)\s+yes/);
    assert.match(table, /Pen hover events\s+yes/);
    assert.match(table, /Pointer types seen\s+pen/);
    await page.screenshot({ path: `${shots}/probe.png` });
  });
  await context.close();

  // ---------------------------------------------------------------- phone width
  await step("390 px: toolbar fits by scrolling, panels stay on screen", async () => {
    const { page, context } = await open({ width: 390, height: 844 });
    const bar = await page.locator(".iw-toolbar").boundingBox();
    assert.ok(bar.width <= 390);
    // Tapping the active tool toggles its panel: start from another tool.
    await page.getByRole("button", { name: "Lasso", exact: true }).click();
    await page.getByRole("button", { name: "Pen", exact: true }).click();
    await page.getByRole("button", { name: "Pen", exact: true }).click(); // opens options
    const panel = await page.locator(".iw-panel").boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 390, `panel ${panel.x}+${panel.width}`);
    await page.screenshot({ path: `${shots}/phone-light.png` });
    await context.close();
  });

  // ---------------------------------------------------------------- 0.6: Samsung Notes parity
  // Each step opens a fresh, reset notebook so state never leaks between steps.
  const at = (page, i, x, y) =>
    page.evaluate(([i, x, y]) => {
      const c = window.inkweave.canvas;
      const o = c.renderer.docLayout.origins[i];
      const v = c.renderer.view;
      const r = document.querySelector(".iw-stage-wrap").getBoundingClientRect();
      return [r.x + (o.x + x) * v.scale + v.x, r.y + (o.y + y) * v.scale + v.y];
    }, [i, x, y]);
  const last = (page) => state(page, () => { const s = window.inkweave.canvas.doc.pages[0].strokes; return s[s.length - 1]; });
  const prefs = (page) => state(page, () => window.inkweave.canvas.prefs);
  const btn = (page, name) => page.getByRole("button", { name, exact: true });
  /** A page's actions live in its thumbnail's ⋮ menu. */
  const pageAction = async (page, n, name) => {
    await btn(page, `Page ${n} options`).click();
    await page.getByRole("menu", { name: `Page ${n}` }).getByRole("menuitem", { name, exact: true }).click();
  };
  // One way to add a page, as in Samsung Notes: Insert (+) › New page. The page's template is in ⋮.
  const newPage = async (page) => {
    await page.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "Insert", exact: true }).click();
    await page.locator(".iw-panel").getByRole("button", { name: "New page", exact: true }).click();
  };
  const pageTemplate = async (page) => {
    await page.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "More options", exact: true }).click();
    await page.locator(".iw-panel").getByRole("button", { name: "Page template", exact: true }).click();
  };
  const openTool = async (page, name) => {
    await btn(page, name === "Lasso" ? "Pen" : "Lasso").click();
    await btn(page, name).click();
    await btn(page, name).click();
    await page.locator(".iw-panel").waitFor();
  };
  const pageLine = async (page, x0, y0, x1, y1, n = 24) => {
    const [a, b] = [await at(page, 0, x0, y0), await at(page, 0, x1, y1)];
    return line(a[0], a[1], b[0], b[1], n);
  };

  await step("pen panel: five drawn pens, the chosen one raised in the pen colour; pencil + dotted draws that stroke", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    await openTool(page, "Pen");
    await page.waitForTimeout(250); // the raise animates
    const pens = await page.evaluate(() =>
      [...document.querySelectorAll(".iw-nib")].map((b) => ({
        on: b.getAttribute("aria-checked") === "true",
        top: b.querySelector("svg").getBoundingClientRect().top,
        ink: b.querySelector(".iw-art-ink")?.style.fill,
      })),
    );
    assert.equal(pens.length, 5);
    const chosen = pens.find((p) => p.on);
    assert.ok(pens.every((p) => p.on || p.top > chosen.top + 8), `the chosen pen stands taller: ${JSON.stringify(pens)}`);
    assert.ok(pens.every((p) => p.ink), "every nib is painted in the pen colour");
    await page.getByRole("radio", { name: "Pencil" }).click();
    await page.getByRole("radio", { name: "Dotted" }).click();
    await page.screenshot({ path: `${shots}/pen-panel.png` });
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".iw-panel").count(), 0, "Escape closes the panel");
    await pen(cdp).stroke(await pageLine(page, 120, 200, 600, 200));
    const s = await last(page);
    assert.equal(s.style.pen, "pencil");
    assert.equal(s.style.dash, "dotted");
    await context.close();
  });

  await step("tooltips: pen hover names a tool and says what it does; a long press shows it without switching", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const box = await btn(page, "Eraser").boundingBox();
    await pen(cdp).hover(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(650);
    const tip = page.locator(".iw-tip");
    assert.equal(await tip.isVisible(), true);
    assert.match(await tip.textContent(), /Eraser.*pen button/);
    await pen(cdp).hover(600, 600);
    await page.waitForTimeout(500);
    const hb = await btn(page, "Highlighter").boundingBox();
    const c = [hb.x + hb.width / 2, hb.y + hb.height / 2];
    await touch(cdp, [[c]]);
    await page.waitForTimeout(700);
    await touch(cdp, [[]]);
    assert.match(await tip.textContent(), /Highlighter/);
    assert.equal((await prefs(page)).tool, "pen", "the long press did not click");
    await context.close();
  });

  await step("highlighter: straight by default, and sized to the handwriting under it", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    for (const x of [150, 190, 230, 270]) await P.stroke(await pageLine(page, x, 300, x + 18, 336, 12));
    await openTool(page, "Highlighter");
    await page.getByRole("switch", { name: /Adjust thickness/ }).check();
    await page.screenshot({ path: `${shots}/highlighter-panel.png` });
    await page.keyboard.press("Escape");
    const wobble = (await pageLine(page, 140, 322, 300, 326, 30)).map(([x, y], i) => [x, y + (i % 2 ? 5 : -5)]);
    await P.stroke(wobble);
    const s = await last(page);
    assert.equal(s.style.pen, "highlighter");
    const ys = s.points.map((q) => q.y);
    assert.ok(Math.max(...ys) - Math.min(...ys) < 0.6, `straight: ${Math.min(...ys)}..${Math.max(...ys)}`);
    assert.ok(Math.abs(ys[0] - 318) < 4, `centred on the writing: ${ys[0]}`);
    assert.ok(s.style.width > 36 && s.style.width < 50, `fitted width ${s.style.width}`);
    await context.close();
  });

  await step("Change style: swipe over ink to give it the chosen look; the pen button shows the nib in use; the page bar counts pages", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    await P.stroke(await pageLine(page, 120, 200, 600, 200));
    await P.stroke(await pageLine(page, 120, 320, 600, 320));
    const tools = page.getByRole("toolbar", { name: "Ink tools" });
    await tools.getByRole("button", { name: "Change style", exact: true }).click();
    await tools.getByRole("button", { name: "Change style", exact: true }).click();
    const card = page.locator(".iw-panel");
    await card.getByRole("radio", { name: "Marker" }).click();
    await card.getByRole("button", { name: "Colour #2f9e44" }).click();
    await page.screenshot({ path: `${shots}/change-style-panel.png` });
    await page.keyboard.press("Escape");
    // A vertical swipe crosses the top line only.
    await P.stroke(await pageLine(page, 360, 150, 360, 260));
    const looks = await state(page, () => window.inkweave.canvas.doc.pages[0].strokes.map((s) => `${s.style.pen} ${s.style.color}`));
    assert.deepEqual(looks, ["marker #2f9e44", "fountain auto"], "only the crossed stroke is restyled, and no ink is added");
    await page.keyboard.press("Control+z");
    assert.equal((await state(page, () => window.inkweave.canvas.doc.pages[0].strokes[0].style.pen)), "fountain", "one swipe is one undo step");
    // The pen button wears the nib in use.
    await tools.getByRole("button", { name: "Pen", exact: true }).click();
    await tools.getByRole("button", { name: "Pen", exact: true }).click();
    await page.locator(".iw-panel").getByRole("radio", { name: "Pencil" }).click();
    await page.keyboard.press("Escape");
    assert.equal(await tools.getByRole("button", { name: "Pen", exact: true }).locator("svg").getAttribute("data-glyph"), "pencil");
    assert.equal(await tools.getByRole("button", { name: "Laser pointer", exact: true }).locator("svg").getAttribute("data-glyph"), "laser");
    // The page bar is its own toolbar, with the count.
    const bar = page.getByRole("toolbar", { name: "Page tools" });
    assert.equal(await bar.locator(".iw-counter").textContent(), "1 / 1");
    await page.screenshot({ path: `${shots}/page-bar.png`, clip: { x: 0, y: 0, width: 1280, height: 120 } });
    // No duplicates: Insert holds New page; there is no separate Add page or Page settings button.
    for (const gone of ["Add page", "Page settings"]) assert.equal(await bar.getByRole("button", { name: gone, exact: true }).count(), 0, `no ${gone} button`);
    // New page opens the template gallery with the current page's paper chosen.
    await newPage(page);
    await page.locator(".iw-panel .iw-card.is-active").click();
    await page.waitForFunction(() => document.querySelector(".iw-counter")?.textContent === "2 / 2");
    await context.close();
  });

  await step("eraser: its ring shows while pressing; erase all clears the page and one undo restores it", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    await P.stroke(await pageLine(page, 120, 200, 600, 220));
    await P.stroke(await pageLine(page, 120, 300, 600, 320));
    await btn(page, "Eraser").click();
    // Clear of both lines and well inside the view, under the page bar too.
    const [x, y] = await at(page, 0, 700, 450);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, pointerType: "pen", button: "left", buttons: 1, clickCount: 1, force: 0.5 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 10, y, pointerType: "pen", button: "left", buttons: 1, force: 0.5 });
    assert.equal(await state(page, () => window.inkweave.canvas.renderer.overlay.hover?.eraser), true);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + 10, y, pointerType: "pen", button: "left", buttons: 0, clickCount: 1 });
    await btn(page, "Eraser").click();
    await page.locator(".iw-panel").waitFor();
    await page.screenshot({ path: `${shots}/eraser-panel.png` });
    await page.getByRole("button", { name: "Erase all handwriting" }).click();
    assert.equal(await strokes(page), 0);
    await page.keyboard.press("Control+z");
    assert.equal(await strokes(page), 2);
    await context.close();
  });

  await step("lasso: rotate by the handle, restyle in one undo step, copy and paste", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    await P.stroke(await pageLine(page, 200, 400, 600, 400));
    await btn(page, "Lasso").click();
    const loop = [];
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      loop.push(await at(page, 0, 400 + Math.cos(a) * 260, 400 + Math.sin(a) * 80));
    }
    await P.stroke(loop);
    assert.equal((await state(page, () => window.inkweave.canvas.selection?.ids.length)), 1);
    // Rotate a quarter turn: drag the handle above the box to the right of the centre.
    const handle = await page.evaluate(() => {
      const c = window.inkweave.canvas;
      const b = c.renderer.overlay.selection.box;
      const s = c.renderer.view.scale;
      return { x: b.x + b.w / 2, y: b.y - 8 / s - 30 / s, cy: b.y + b.h / 2 };
    });
    const from = await at(page, 0, handle.x, handle.y);
    const to = await at(page, 0, handle.x + 300, handle.cy);
    await P.stroke([from, ...line(from[0], from[1], to[0], to[1], 16).slice(1)]);
    const turned = await state(page, () => {
      const p = window.inkweave.canvas.doc.pages[0].strokes[0].points;
      const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    });
    assert.ok(turned.h > 350 && turned.w < 30, `upright after rotating: ${JSON.stringify(turned)}`);
    await page.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Change style" }).click();
    await page.getByRole("radio", { name: "Marker" }).click();
    await page.getByRole("radio", { name: "Pencil" }).click();
    assert.equal((await last(page)).style.pen, "pencil");
    await page.keyboard.press("Escape");
    await page.locator(".iw-editor").focus();
    await page.keyboard.press("Control+z");
    assert.equal((await last(page)).style.pen, "fountain", "both restyles undo as one step");
    // The stroke now stands upright: select it with a loop that contains it.
    const tall = [];
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      tall.push(await at(page, 0, 400 + Math.cos(a) * 120, 400 + Math.sin(a) * 300));
    }
    await P.stroke(tall);
    assert.equal(await state(page, () => window.inkweave.canvas.selection?.ids.length), 1);
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Control+v");
    await page.waitForTimeout(100);
    assert.equal(await strokes(page), 2);
    const sel = await state(page, () => window.inkweave.canvas.selection.ids);
    assert.notEqual(sel[0], (await state(page, () => window.inkweave.canvas.doc.pages[0].strokes[0].id)));
    await context.close();
  });

  await step("laser pointer: shows a fading trail and never changes the notebook", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    await btn(page, "Laser pointer").click();
    await pen(cdp).stroke(await pageLine(page, 200, 300, 700, 500));
    assert.equal(await strokes(page), 0);
    assert.equal(await state(page, () => window.inkweave.canvas.history.canUndo), false, "nothing to undo");
    assert.ok(await state(page, () => window.inkweave.canvas.renderer.overlay.laser?.points.length > 10));
    await page.waitForTimeout(1500);
    assert.equal(await state(page, () => window.inkweave.canvas.renderer.overlay.laser), undefined, "faded");
    await context.close();
  });

  await step("pages: thumbnails, duplicate, reorder, delete; pull past the end adds one", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    await pen(cdp).stroke(await pageLine(page, 200, 300, 700, 500));
    await btn(page, "Pages").click();
    assert.equal(await page.locator(".iw-thumb").count(), 1);
    await pageAction(page, 1, "Duplicate page 1");
    await page.waitForTimeout(350);
    assert.equal(await page.locator(".iw-thumb").count(), 2);
    const ids = () => state(page, () => window.inkweave.canvas.doc.pages.map((p) => p.id));
    const [a, b] = await ids();
    await pageAction(page, 2, "Move page 2 up");
    assert.deepEqual(await ids(), [b, a]);
    // Keyboard: the menu takes focus, arrows move through it, Escape closes it on its button.
    await btn(page, "Page 1 options").click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Bookmark page 1", "first item focused");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Move page 1 down", "the arrows skip Move up, which can't apply");
    await page.screenshot({ path: `${shots}/pages-menu.png` });
    // The move's debounced redraw (250 ms) lands while the menu is open: focus must stay in it.
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Move page 1 down", "a redraw keeps focus on the same item");
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("menu").count(), 0, "Escape closes the menu");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Page 1 options", "focus back on the ⋮ button");
    assert.equal(await page.locator(".iw-page-tools").count(), 0, "no row of tools under the thumbnails");
    await pageAction(page, 1, "Delete page 1");
    assert.deepEqual(await ids(), [a]);
    await page.screenshot({ path: `${shots}/pages.png` });
    await btn(page, "Close pages").click();
    await page.evaluate(() => { const c = window.inkweave.canvas; c.setView({ ...c.renderer.view, y: -1e6 }); });
    await page.waitForTimeout(450); // fingers right after the pen are a palm
    await touch(cdp, [[[640, 600]], [[640, 560]], [[640, 500]], [[640, 440]], [[640, 380]], [[640, 330]], []]);
    assert.equal((await ids()).length, 2, "pulling past the last page added one");
    await context.close();
  });

  await step("deleting the last page while looking at it scrolls back to the pages that remain", async () => {
    const { page, context } = await open({ width: 1280, height: 800 });
    await btn(page, "Pages").click();
    assert.equal(await btn(page, "Add page at the end").count(), 0, "the pages panel adds no pages of its own: Insert does");
    for (let i = 0; i < 2; i++) {
      await newPage(page);
      await page.locator(".iw-panel .iw-card.is-active").click();
      await page.waitForFunction((n) => document.querySelector(".iw-counter")?.textContent === `${n} / ${n}`, i + 2);
    }
    await page.evaluate(() => window.inkweave.canvas.goToPage(2));
    await pageAction(page, 3, "Delete page 3");
    await pageAction(page, 2, "Delete page 2");
    const seen = await page.evaluate(() => {
      const r = window.inkweave.canvas.renderer;
      const mid = (r.height / 2 - r.view.y) / r.view.scale; // document y at the middle of the screen
      return { mid, height: r.docLayout.height };
    });
    assert.ok(seen.mid >= 0 && seen.mid <= seen.height, `middle of the screen at y=${Math.round(seen.mid)}, pages end at ${seen.height}`);
    await context.close();
  });

  await step("toolbar docks on the left; pages scroll sideways; paper takes a colour", async () => {
    const { page, context } = await open({ width: 1280, height: 800 });
    await btn(page, "More options").click();
    await page.getByRole("radio", { name: "Left" }).click();
    const bar = await page.locator(".iw-toolbar").boundingBox();
    assert.ok(bar.height > bar.width * 3 && bar.x < 4, `vertical bar on the left: ${JSON.stringify(bar)}`);
    await newPage(page);
    await page.locator(".iw-panel .iw-card.is-active").click();
    await pageTemplate(page);
    await page.getByRole("radio", { name: "Horizontal" }).click();
    const o = await state(page, () => window.inkweave.canvas.renderer.docLayout.origins);
    assert.ok(o[1].x > 900 && o[1].y === o[0].y, `side by side: ${JSON.stringify(o)}`);
    // One tap on a colour changes the page, as in Samsung Notes.
    await page.locator(".iw-panel").getByRole("radio", { name: "Cream paper" }).click();
    await page.waitForTimeout(100);
    const px = await page.evaluate(() => {
      const c = window.inkweave.canvas;
      const i = c.currentPage();
      const o = c.renderer.docLayout.origins[i];
      const v = c.renderer.view;
      const cv = document.querySelector(".iw-paper");
      const dpr = cv.width / cv.getBoundingClientRect().width;
      return [...cv.getContext("2d").getImageData(((o.x + 500) * v.scale + v.x) * dpr, ((o.y + 300) * v.scale + v.y) * dpr, 1, 1).data].slice(0, 3);
    });
    assert.deepEqual(px, [251, 245, 230]);
    await page.screenshot({ path: `${shots}/docked-left.png` });
    await context.close();
  });

  await step("pictures: insert one, move and delete it with the lasso; PDF pages arrive as fixed pages", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    const items = () => state(page, () => window.inkweave.canvas.doc.pages[0].items ?? []);
    await btn(page, "Insert").click();
    await btn(page, "Picture from vault").click();
    await page.waitForTimeout(400); // the stand-in file takes 120 ms to "load"
    const [pic] = await items();
    assert.ok(pic && pic.src === "demo/photo.png" && pic.w === 600 && pic.h === 375, `placed ${JSON.stringify(pic)}`);
    assert.deepEqual(await state(page, () => window.inkweave.canvas.selection?.ids), [pic.id], "selected after insert");
    assert.equal(await state(page, () => window.inkweave.canvas.renderer.overlay.selection.rotatable), false, "pictures stay upright");
    const paperAt = (x, y) =>
      page.evaluate(([x, y]) => {
        const c = window.inkweave.canvas;
        const o = c.renderer.docLayout.origins[0];
        const v = c.renderer.view;
        const cv = document.querySelector(".iw-paper");
        const dpr = cv.width / cv.getBoundingClientRect().width;
        return [...cv.getContext("2d").getImageData(((o.x + x) * v.scale + v.x) * dpr, ((o.y + y) * v.scale + v.y) * dpr, 1, 1).data].slice(0, 3);
      }, [x, y]);
    const sky = await paperAt(pic.x + 20, pic.y + 20);
    assert.ok(sky[2] > 200 && sky[0] < 160, `picture painted beneath the ink: ${sky}`);
    await page.screenshot({ path: `${shots}/picture.png` });
    // Drag it by its middle with the lasso.
    const from = await at(page, 0, pic.x + pic.w / 2, pic.y + pic.h / 2);
    const to = await at(page, 0, pic.x + pic.w / 2 + 100, pic.y + pic.h / 2 + 50);
    await P.stroke([from, ...line(from[0], from[1], to[0], to[1], 12).slice(1)]);
    const [moved] = await items();
    assert.ok(Math.abs(moved.x - pic.x - 100) < 3 && Math.abs(moved.y - pic.y - 50) < 3, `moved ${JSON.stringify(moved)}`);
    assert.match(await page.evaluate(() => window.inkweave.text()), /^- attachment \[\[demo\/photo\.png\]\] \^iw-/m);
    await page.locator(".iw-selbar").getByRole("button", { name: "Delete" }).click();
    assert.equal((await items()).length, 0);
    await page.locator(".iw-editor").focus();
    await page.keyboard.press("Control+z");
    assert.equal((await items()).length, 1, "undo brings the picture back");
    // PDF: one fixed page per PDF page, after the current page, in order.
    await btn(page, "Insert").click();
    await btn(page, "PDF pages from vault").click();
    await page.waitForTimeout(400);
    const pages = await state(page, () => window.inkweave.canvas.doc.pages.map((p) => ({ h: p.height, items: p.items ?? [] })));
    assert.equal(pages.length, 3);
    assert.deepEqual(pages.slice(1).map((p) => [p.h, p.items[0].src, p.items[0].locked]), [
      [1294, "demo/worksheet.pdf#page=1", true],
      [773, "demo/worksheet.pdf#page=2", true],
    ]);
    await btn(page, "Lasso").click();
    const i = await state(page, () => window.inkweave.canvas.currentPage());
    assert.equal(i, 1, "went to the first PDF page");
    await P.stroke([await at(page, 1, 500, 300), await at(page, 1, 500, 300)]);
    assert.equal(await state(page, () => window.inkweave.canvas.selection), undefined, "a PDF page cannot be lassoed away");
    await btn(page, "Pen").click();
    const [a, b] = [await at(page, 1, 150, 330), await at(page, 1, 700, 330)];
    await P.stroke(line(a[0], a[1], b[0], b[1]));
    assert.equal(await state(page, () => window.inkweave.canvas.doc.pages[1].strokes.length), 1, "writes on the PDF page");
    await page.waitForTimeout(150);
    await btn(page, "Pages").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/pdf-pages.png` });
    await context.close();
  });

  await step("maths on the page: typeset where it sits, inside its box, and the lasso carries it", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    await page.evaluate(() => {
      const c = window.inkweave.canvas;
      const [p, ...rest] = c.doc.pages;
      const item = { id: "mthbrowser", src: "$\\frac{dy}{dx} = 3x^2 + \\sum_{n=1}^{\\infty} \\frac{1}{n^2}", x: 200, y: 300, w: 420, h: 120 };
      c.setDoc({ ...c.doc, pages: [{ ...p, items: [...(p.items ?? []), item] }, ...rest] });
    });
    const node = page.locator(".iw-math");
    await node.waitFor();
    // KaTeX comes from the pinned CDN; offline the LaTeX shows as text instead.
    const typeset = await page.locator(".iw-math .katex").waitFor({ timeout: 8000 }).then(() => true, () => false);
    console.log(`      maths typeset by ${typeset ? "KaTeX" : "the offline text fallback"}`);
    await page.waitForTimeout(150);
    const boxOf = () => node.boundingBox();
    const bodyOf = () => page.locator(".iw-math-body").boundingBox();
    const [tl, br] = [await at(page, 0, 200, 300), await at(page, 0, 620, 420)];
    const b = await boxOf();
    assert.ok(Math.abs(b.x - tl[0]) < 2 && Math.abs(b.y - tl[1]) < 2 && Math.abs(b.x + b.width - br[0]) < 2, `box at ${JSON.stringify(b)}, page says ${tl} to ${br}`);
    const inner = await bodyOf();
    assert.ok(inner.width > 0 && inner.x >= b.x - 1 && inner.y >= b.y - 1 && inner.x + inner.width <= b.x + b.width + 1 && inner.y + inner.height <= b.y + b.height + 1, `maths fits its box: ${JSON.stringify(inner)} in ${JSON.stringify(b)}`);
    assert.match(await page.evaluate(() => window.inkweave.text()), /^- math \$\\frac\{dy\}\{dx\} = 3x\^2.*\$ \^iw-mthbrowser$/m, "saved as a maths line");
    await page.screenshot({ path: `${shots}/maths-on-page.png` });
    // Drag it by its middle with the lasso: the model and the typeset maths move together.
    await btn(page, "Lasso").click();
    const from = await at(page, 0, 410, 360);
    const to = await at(page, 0, 510, 420);
    await P.stroke([from]); // a lasso tap on the maths selects it, as a picture
    assert.deepEqual(await state(page, () => window.inkweave.canvas.selection?.ids), ["mthbrowser"]);
    await P.stroke([from, ...line(from[0], from[1], to[0], to[1], 12).slice(1)]);
    const moved = await state(page, () => window.inkweave.canvas.doc.pages[0].items.find((i) => i.id === "mthbrowser"));
    assert.ok(Math.abs(moved.x - 300) < 3 && Math.abs(moved.y - 360) < 3, `moved ${JSON.stringify(moved)}`);
    const after = await boxOf();
    const want = await at(page, 0, moved.x, moved.y);
    assert.ok(Math.abs(after.x - want[0]) < 2 && Math.abs(after.y - want[1]) < 2, "the typeset maths followed");
    // Scrolling moves it with the page.
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(200);
    const scrolled = await boxOf();
    const there = await at(page, 0, moved.x, moved.y);
    assert.ok(Math.abs(scrolled.y - there[1]) < 2 && Math.abs(scrolled.y - after.y) > 50, "it scrolls with the page");
    await context.close();
  });

  await step("note text: an equation inserted into the note is undone, edited, deleted and moved to the page; maths on a page can be edited", async () => {
    for (const look of [{ width: 1280, height: 800, query: "?reset" }, { width: 390, height: 800, query: "?reset&theme=dark" }]) {
      const { page, cdp, context } = await open({ width: look.width, height: look.height }, look.query);
      const P = pen(cdp);
      const tools = page.getByRole("toolbar", { name: "Ink tools" });
      const note = () => state(page, () => window.inkweave.note());
      const blocks = page.locator(".iw-note-block");
      const card = page.locator(".iw-dialog");
      const press = (name) => card.getByRole("button", { name, exact: true }).click();
      const undo = () => page.evaluate(() => window.inkweave.canvas.undo());
      await page.evaluate(() => {
        // The reading itself needs a paid key: answer as the provider would.
        window.inkweave.canvas.opts.recognize = async () => ({ text: "\\frac{dy}{dx} = 2x", by: "test" });
        window.inkweave.canvas.setPrefs({ tool: "pen" });
      });
      const [x, y] = [look.width / 2, 420];
      const start = await strokes(page);
      await P.stroke(line(x - 40, y, x + 40, y));
      await P.stroke(line(x - 40, y + 20, x + 40, y + 20));
      const insert = async () => {
        await page.evaluate(() => {
          const c = window.inkweave.canvas;
          const ids = c.doc.pages[0].strokes.slice(-2).map((s) => s.id);
          c.setPrefs({ tool: "lasso" });
          c.setSelection({ page: 0, ids });
        });
        await page.getByRole("button", { name: "Convert to LaTeX", exact: true }).click();
        await press("Insert into note");
      };
      const maths = "$$\n\\frac{dy}{dx} = 2x\n$$";
      // What the user hit: undo skipped the equation and took back the ink instead.
      await insert();
      assert.equal(await note(), maths);
      await tools.getByRole("button", { name: "Undo", exact: true }).click();
      assert.equal(await note(), "", "undo takes the equation out of the note");
      assert.equal(await page.locator(".iw-note").isVisible(), false);
      assert.equal(await strokes(page), start + 2, "and leaves the handwriting");
      await page.evaluate(() => window.inkweave.canvas.redo());
      assert.equal(await note(), maths, "redo puts it back");
      await insert();
      assert.equal(await blocks.count(), 2, "each equation is its own piece");
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${shots}/note-text-${look.width}.png` });
      // Tap the first one: change it.
      await blocks.first().locator(".iw-note-md").click();
      const area = card.getByLabel("Note text (editable)");
      assert.equal(await area.inputValue(), "\\frac{dy}{dx} = 2x", "maths is edited without its $$");
      await area.fill("\\frac{dy}{dx} = 3x^2");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${shots}/note-edit-${look.width}.png` });
      const box = await card.boundingBox();
      for (const b of await card.getByRole("button").all()) {
        const r = await b.boundingBox();
        assert.ok(r.x >= box.x - 1 && r.x + r.width <= box.x + box.width + 1, `a button leaves the card at ${look.width} px`);
      }
      await press("Save");
      assert.equal(await note(), `$$\n\\frac{dy}{dx} = 3x^2\n$$\n\n${maths}`, "only that one changed");
      // Its pencil does the same: delete the other.
      await blocks.nth(1).getByRole("button", { name: "Edit note text", exact: true }).click();
      await press("Delete");
      assert.equal(await note(), "$$\n\\frac{dy}{dx} = 3x^2\n$$");
      await undo();
      assert.equal(await blocks.count(), 2, "a deletion is undone too");
      await page.evaluate(() => window.inkweave.canvas.redo());
      // Move it to the page: one step, both ways.
      await blocks.first().locator(".iw-note-md").click();
      await press("Move to page");
      const items = () => state(page, () => (window.inkweave.canvas.doc.pages[0].items ?? []).map((i) => i.src));
      assert.equal(await note(), "");
      assert.deepEqual(await items(), ["$\\frac{dy}{dx} = 3x^2"]);
      await undo();
      assert.deepEqual([await note(), await items()], ["$$\n\\frac{dy}{dx} = 3x^2\n$$", []], "one undo brings it back whole");
      await page.evaluate(() => window.inkweave.canvas.redo());
      // Maths on the page can be edited where it stands.
      await page.evaluate(() => {
        const c = window.inkweave.canvas;
        c.setSelection({ page: 0, ids: [c.doc.pages[0].items[0].id] });
      });
      await page.getByRole("button", { name: "Edit maths", exact: true }).click();
      await card.getByLabel("LaTeX (editable)").fill("y = x^3");
      await press("Save");
      assert.deepEqual(await items(), ["$y = x^3"]);
      await undo();
      assert.deepEqual(await items(), ["$\\frac{dy}{dx} = 3x^2"]);
      await context.close();
    }
  });

  await step("textbook: the highlighter snaps to printed words and offers a quote; a lasso tap follows a PDF link; contents open chapters", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    await btn(page, "Insert").click();
    await btn(page, "PDF pages from vault").click();
    await page.waitForTimeout(400);
    // The text layer loads on pen-down; ask for it first so the stroke below,
    // which the test sends faster than a hand could, finds it ready.
    await state(page, () => window.inkweave.canvas.textOn(1));
    await page.waitForTimeout(150);
    await btn(page, "Pen").click();
    await btn(page, "Highlighter").click();
    // Line 1 of the worksheet: "The derivative of x squared is two x." at y 196..224.
    const from = await at(page, 1, 150, 213), to = await at(page, 1, 330, 206);
    await P.stroke(line(from[0], from[1], to[0], to[1], 16));
    const bands = await state(page, () => window.inkweave.canvas.doc.pages[1].strokes);
    assert.equal(bands.length, 1);
    const ys = bands[0].points.map((q) => q.y);
    assert.ok(Math.max(...ys) - Math.min(...ys) < 0.01, "a straight band");
    assert.ok(Math.abs(ys[0] - 210) < 4, `centred on the printed line: ${ys[0]}`);
    assert.ok(bands[0].style.width > 25 && bands[0].style.width < 40, `as tall as the type: ${bands[0].style.width}`);
    // The band covers "derivative of x", measured in the font the page was drawn with.
    const [start, end] = await page.evaluate(() => {
      const m = document.createElement("canvas").getContext("2d");
      m.font = "16px sans-serif";
      const at = (s) => ((45 + m.measureText(s).width) / 612) * 1000;
      return [at("The "), at("The derivative of x")];
    });
    // Measure what is painted: round ends reach half the width past the points.
    const xs = bands[0].points.map((q) => q.x), r = bands[0].style.width / 2;
    const [left, right] = [Math.min(...xs) - r, Math.max(...xs) + r];
    assert.ok(Math.abs(left - start) < 8 && Math.abs(right - end) < 8, `painted ${left}..${right} vs words ${start}..${end}`);
    const offer = page.locator(".iw-offer");
    assert.match(await offer.textContent(), /derivative/);
    await page.screenshot({ path: `${shots}/textbook-highlight.png` });
    await offer.click();
    const quoted = await state(page, () => window.inkweave.note());
    assert.match(quoted, /^> derivative of x.*\n> — \[\[demo\/worksheet\.pdf#page=1\|worksheet, p\. 1\]\]$/);
    // "Go to page 2" is a link at y 376..406.
    await btn(page, "Lasso").click();
    const tap = await at(page, 1, 110, 392);
    await P.stroke([tap, tap]);
    await page.waitForTimeout(100);
    assert.equal(await state(page, () => window.inkweave.canvas.currentPage()), 2, "the link went to the PDF's page 2");
    // The PDF's table of contents sits beside the thumbnails.
    await btn(page, "Pages").click();
    await page.getByRole("tab", { name: "Contents" }).click();
    const toc = page.locator(".iw-toc");
    await toc.first().waitFor();
    assert.deepEqual(await toc.locator("span:first-child").allTextContents(), ["1 Differentiation", "1.1 The chain rule", "2 Integration"]);
    assert.match(await page.locator(".iw-toc.is-current").textContent(), /2 Integration/, "marks the chapter in view");
    await page.screenshot({ path: `${shots}/textbook-contents.png` });
    await toc.first().click();
    assert.equal(await state(page, () => window.inkweave.canvas.currentPage()), 1, "a chapter opens its page");
    await context.close();
  });

  await step("the strip holds still: switching tools moves no button; hovering explains any button", async () => {
    const { page, context } = await open({ width: 1280, height: 800 });
    const undoX = async () => (await btn(page, "Undo").boundingBox()).x;
    const before = await undoX();
    for (const tool of ["Eraser", "Lasso", "Laser pointer", "Highlighter", "Pen"]) {
      await btn(page, tool).click();
      assert.equal(await undoX(), before, `Undo stays put with ${tool}`);
    }
    // A colour tapped while erasing goes back to the pen in that colour.
    await btn(page, "Eraser").click();
    await page.locator(".iw-toolbar .iw-swatch").nth(1).click();
    assert.equal(await state(page, () => window.inkweave.canvas.prefs.tool), "pen");
    // Hover alone (no click) shows what Insert does.
    await page.mouse.move(0, 0);
    await btn(page, "Insert").hover();
    const tip = page.locator(".iw-tip");
    await tip.waitFor({ state: "visible", timeout: 2000 });
    assert.match(await tip.textContent(), /Insert.*PDF/);
    await context.close();
  });

  await step("pen ink takes pointerrawupdate (a frame sooner) without doubling any point", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    await page.evaluate(() => {
      window.__raw = 0;
      addEventListener("pointerrawupdate", () => window.__raw++, true);
    });
    const [x, y] = await at(page, 0, 200, 300);
    const send = (type, dx, dy) =>
      cdp.send("Input.dispatchMouseEvent", { type, x: x + dx, y: y + dy, pointerType: "pen", button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, force: 0.5 });
    await send("mousePressed", 0, 0);
    for (let i = 1; i <= 60; i++) await send("mouseMoved", i * 4, 20 * Math.sin(i / 6));
    await send("mouseReleased", 240, 0);
    const r = await page.evaluate(() => {
      const ts = window.inkweave.canvas.doc.pages[0].strokes.at(-1).points.map((p) => p.t);
      return { raw: window.__raw, points: ts.length, ordered: ts.every((t, i) => i === 0 || t > ts[i - 1]) };
    });
    assert.ok(r.raw >= 60, `raw updates fired: ${JSON.stringify(r)}`);
    assert.equal(r.points, 61, "one point per pen position");
    assert.ok(r.ordered, "points in time order");
    await context.close();
  });

  await step("highlighter offers Samsung's two tips; the chisel tip draws its own band", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    await openTool(page, "Highlighter");
    const tips = page.locator(".iw-panel [role=radiogroup][aria-label='Highlighter tip'] [role=radio]");
    assert.equal(await tips.count(), 2, "flat and chisel tips");
    await page.getByRole("radio", { name: "Chisel tip highlighter" }).click();
    assert.equal(await state(page, () => window.inkweave.canvas.prefs.highlighter.pen), "chisel");
    assert.equal(await page.getByRole("radio", { name: "Chisel tip highlighter" }).getAttribute("aria-checked"), "true");
    await page.screenshot({ path: `${shots}/highlighter-tips.png` });
    await page.keyboard.press("Escape");
    await pen(cdp).stroke(await pageLine(page, 100, 300, 700, 300));
    assert.equal((await last(page)).style.pen, "chisel");
    // The eraser card reads like Samsung's.
    await openTool(page, "Eraser");
    for (const name of ["Stroke eraser", "Area eraser"]) assert.equal(await page.getByRole("radio", { name }).count(), 1, name);
    assert.equal(await btn(page, "Erase all handwriting").count(), 1);
    await context.close();
  });

  await step("insert an image from this device: the file picker's picture lands selected on the page", async () => {
    const { page, context } = await open({ width: 1280, height: 800 });
    // A real PNG made in the page, handed to the file chooser like a user's photo.
    const png = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 120;
        c.height = 80;
        const g = c.getContext("2d");
        g.fillStyle = "#2f9e44";
        g.fillRect(0, 0, 120, 80);
        return c.toDataURL("image/png").split(",")[1];
      }),
      "base64",
    );
    await btn(page, "Insert").click();
    const chooser = page.waitForEvent("filechooser");
    await btn(page, "Image from this device").click();
    await (await chooser).setFiles({ name: "my photo.png", mimeType: "image/png", buffer: png });
    await page.waitForFunction(() => (window.inkweave.canvas.doc.pages[0].items ?? []).length === 1);
    const item = await state(page, () => window.inkweave.canvas.doc.pages[0].items[0]);
    assert.match(item.src, /my photo\.png$/, `picture src ${item.src}`);
    assert.ok(Math.abs(item.w / item.h - 1.5) < 0.01, "keeps the photo's shape");
    assert.equal(await state(page, () => window.inkweave.canvas.prefs.tool), "lasso", "selected for moving");
    await page.screenshot({ path: `${shots}/insert-from-device.png` });
    await context.close();
  });

  await step("lock canvas: a finger no longer scrolls; the lock in the strip unlocks it", async () => {
    const { page, cdp, stage, context } = await open({ width: 1280, height: 800 });
    const sx = stage.x, sy = stage.y;
    await pen(cdp).stroke(await pageLine(page, 100, 200, 400, 220)); // a pen is seen: fingers scroll
    await btn(page, "More options").click();
    await page.getByRole("switch", { name: /Lock canvas/ }).check();
    await page.keyboard.press("Escape");
    assert.ok(await btn(page, "Unlock canvas").isVisible(), "the lock shows while locked");
    await page.waitForTimeout(450); // touches right after the pen count as a palm
    const drag = () => touch(cdp, [[[sx + 600, sy + 600]], [[sx + 600, sy + 560]], [[sx + 600, sy + 480]], [[sx + 600, sy + 400]], []]);
    const before = await view(page);
    await drag();
    assert.deepEqual(await view(page), before, "locked: the page stays put");
    assert.match(await page.locator(".iw-status").textContent(), /locked/i);
    await btn(page, "Unlock canvas").click();
    assert.equal(await btn(page, "Unlock canvas").isVisible(), false);
    await page.waitForTimeout(450);
    await drag();
    assert.ok((await view(page)).y < before.y - 100, "unlocked: scrolls again");
    await context.close();
  });

  await step("touches on the page never reach the host's swipe handlers (Obsidian mobile opens its sidebars on them)", async () => {
    const { page, cdp, stage, context } = await open({ width: 1280, height: 800 });
    // Obsidian listens for touchstart in the bubble phase on .workspace, above the editor.
    await page.evaluate(() => {
      window.__hostTouches = 0;
      document.body.addEventListener("touchstart", () => window.__hostTouches++);
      document.body.addEventListener("touchmove", () => window.__hostTouches++);
    });
    await touch(cdp, [[[stage.x + 300, stage.y + 300]], [[stage.x + 500, stage.y + 300]], [[stage.x + 700, stage.y + 300]], []]);
    assert.equal(await state(page, () => window.__hostTouches), 0, "the page keeps its touches");
    // A sideways swipe across the tool strip must not open a sidebar either.
    const tb = await page.locator(".iw-toolbar").boundingBox();
    await touch(cdp, [[[tb.x + 200, tb.y + 10]], [[tb.x + 400, tb.y + 10]], []]);
    assert.equal(await state(page, () => window.__hostTouches), 0, "the strip keeps its touches");
    await context.close();
  });

  await step("390 px dark: pen panel and selection bar stay on screen, and the bar scrolls rather than squashing its buttons", async () => {
    const { page, cdp, context } = await open({ width: 390, height: 844 }, "?reset&theme=dark");
    await openTool(page, "Pen");
    const panel = await page.locator(".iw-panel").boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 390 && panel.y + panel.height <= 844, `panel ${JSON.stringify(panel)}`);
    // Samsung's sliders: a thin track, a small thumb, the value beside the track (not on a big thumb), readable in the dark.
    const sliders = await page.evaluate(() =>
      [...document.querySelectorAll(".iw-panel .iw-slider")].map((row) => {
        const track = row.querySelector(".iw-track").getBoundingClientRect();
        const value = row.querySelector(".iw-value");
        const v = value.getBoundingClientRect();
        const panel = getComputedStyle(row.closest(".iw-panel")).backgroundColor;
        return { inTrack: !!row.querySelector(".iw-track .iw-value"), besideTrack: v.left >= track.right - 1, height: track.height, text: getComputedStyle(value).color, panel, value: value.textContent };
      }),
    );
    const lum = (c) => {
      const [r, g, b] = c.match(/\d+/g).map((x) => Number(x) / 255);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    assert.ok(sliders.length >= 2, "size and opacity sliders");
    for (const sl of sliders) {
      assert.ok(!sl.inTrack && sl.besideTrack && sl.height <= 30, `slider value beside a slim track: ${JSON.stringify(sl)}`);
      assert.ok(Math.abs(lum(sl.text) - lum(sl.panel)) > 0.4, `slider value readable: ${JSON.stringify(sl)}`);
    }
    await page.screenshot({ path: `${shots}/phone-dark-pen-panel.png` });
    await page.keyboard.press("Escape");
    await pen(cdp).stroke(await pageLine(page, 100, 200, 800, 260));
    await btn(page, "Lasso").click();
    await pen(cdp).stroke(await pageLine(page, 300, 209, 300, 209, 2)); // a tap on the stroke
    const selbar = await page.locator(".iw-selbar").boundingBox();
    assert.ok(selbar && selbar.x >= 0 && selbar.x + selbar.width <= 390, `selection bar ${JSON.stringify(selbar)}`);
    // Too many buttons for the width: the bar scrolls; its buttons never squash into each other.
    const squashed = await page.evaluate(() =>
      [...document.querySelectorAll(".iw-selbar > *")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim() || b.className),
    );
    assert.deepEqual(squashed, [], "selection bar buttons keep their width");
    await page.screenshot({ path: `${shots}/phone-dark-selection.png` });
    await context.close();
  });

  // ---------------------------------------------------------------- 0.11
  const loopAround = async (page, cx, cy, rx, ry = rx) => {
    const out = [];
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      out.push(await at(page, 0, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry));
    }
    return out;
  };
  const dragMouse = async (page, from, to, steps = 12) => {
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
    await page.mouse.up();
  };

  await step("highlighter: a tap inside half of a split circle shades that half; Lines offers Auto, Always straight and Freehand", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    await P.stroke(await loopAround(page, 400, 400, 150));
    await P.stroke(await pageLine(page, 230, 400, 570, 400));
    await openTool(page, "Highlighter");
    const modes = page.getByRole("radiogroup", { name: "Lines" }).getByRole("radio");
    assert.deepEqual(await modes.allTextContents(), ["Auto", "Always straight", "Freehand"]);
    assert.equal(await modes.first().getAttribute("aria-checked"), "true", "Auto by default");
    await page.keyboard.press("Escape");
    const tap = await at(page, 0, 400, 320);
    await P.stroke([tap, [tap[0] + 0.5, tap[1]]]);
    const s = await last(page);
    assert.equal(s.style.pen, "fill");
    const ys = s.points.map((q) => q.y);
    assert.ok(Math.min(...ys) > 240 && Math.max(...ys) < 402, `upper half: ${Math.min(...ys)}..${Math.max(...ys)}`);
    await page.screenshot({ path: `${shots}/highlighter-fill.png` });
    // Shading by hand inside the other half stays as drawn in Auto.
    const shade = [];
    for (let i = 0; i < 12; i++) shade.push(await at(page, 0, 320 + (i % 2) * 160, 430 + i * 6));
    await P.stroke(shade);
    assert.ok((await last(page)).points.length > 8, "hand shading keeps its path");
    await context.close();
  });

  await step("palette: swipe the colours sideways; pick a custom colour by hex", async () => {
    const { page, context } = await open({ width: 1280, height: 800 });
    await openTool(page, "Pen");
    const strip = page.locator(".iw-palette-pages");
    const box = await strip.boundingBox();
    const before = await strip.evaluate((e) => e.scrollLeft);
    await dragMouse(page, [box.x + box.width * 0.85, box.y + box.height / 2], [box.x + box.width * 0.1, box.y + box.height / 2]);
    await page.waitForTimeout(600); // the snap glides
    const after = await strip.evaluate((e) => e.scrollLeft);
    assert.ok(after >= before + box.width * 0.9, `swiped a page: ${before} -> ${after}`);
    await page.getByRole("button", { name: "Custom colour", exact: true }).click();
    const editor = page.getByRole("group", { name: "Custom colour" });
    await editor.getByRole("slider", { name: "Hue" }).waitFor();
    await editor.getByRole("textbox", { name: "Hex code" }).fill("#2b8a3e");
    await editor.getByRole("button", { name: "Use colour" }).click();
    assert.equal((await prefs(page)).pen.color, "#2b8a3e");
    await page.screenshot({ path: `${shots}/palette-custom.png` });
    await context.close();
  });

  await step("duplicate repeats the copy's move: a row with even spacing", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    const sq = [];
    for (const [x, y] of [[200, 200], [300, 200], [300, 300], [200, 300], [200, 200]]) sq.push(await at(page, 0, x, y));
    await P.stroke(sq.flatMap((p, i) => (i ? line(sq[i - 1][0], sq[i - 1][1], p[0], p[1], 8).slice(1) : [p])));
    await btn(page, "Lasso").click();
    await P.stroke(await loopAround(page, 250, 250, 90));
    const bar = page.getByRole("toolbar", { name: "Selection" });
    await bar.getByRole("button", { name: "Duplicate", exact: true }).click();
    // Slide the copy right; then Duplicate again repeats that slide.
    const from = await at(page, 0, 274, 274),
      to = await at(page, 0, 424, 254);
    await P.stroke(line(from[0], from[1], to[0], to[1], 16));
    await bar.getByRole("button", { name: "Duplicate", exact: true }).click();
    const centres = await state(page, () =>
      window.inkweave.canvas.doc.pages[0].strokes.map((s) => {
        const xs = s.points.map((q) => q.x), ys = s.points.map((q) => q.y);
        return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      }),
    );
    assert.equal(centres.length, 3);
    const d1 = [centres[1][0] - centres[0][0], centres[1][1] - centres[0][1]],
      d2 = [centres[2][0] - centres[1][0], centres[2][1] - centres[1][1]];
    assert.ok(d1[0] > 100, `the copy moved right: ${d1}`);
    assert.ok(Math.hypot(d2[0] - d1[0], d2[1] - d1[1]) < 1.5, `same step twice: ${d1} then ${d2}`);
    await page.screenshot({ path: `${shots}/duplicate-repeat.png` });
    await context.close();
  });

  await step("bars move: the toolbar grip docks it right, then floats it; the page bar goes to the bottom; arrow keys dock", async () => {
    const { page, context } = await open({ width: 1280, height: 800 });
    const grip = page.getByRole("toolbar", { name: "Ink tools" }).getByRole("button", { name: "Move toolbar", exact: true });
    const work = await page.locator(".iw-work").boundingBox();
    let g = await grip.boundingBox();
    await dragMouse(page, [g.x + g.width / 2, g.y + g.height / 2], [work.x + work.width - 12, work.y + work.height / 2]);
    assert.equal((await prefs(page)).dock, "right");
    assert.equal(await page.locator(".iw-editor").getAttribute("data-dock"), "right");
    g = await grip.boundingBox();
    await dragMouse(page, [g.x + g.width / 2, g.y + g.height / 2], [work.x + work.width * 0.45, work.y + work.height * 0.55]);
    const p = await prefs(page);
    assert.equal(p.dock, "float");
    assert.ok(p.floatAt.x > 0.2 && p.floatAt.x < 0.6 && p.floatAt.y > 0.3 && p.floatAt.y < 0.7, `floats where let go: ${JSON.stringify(p.floatAt)}`);
    assert.equal(await page.locator(".iw-toolbar").evaluate((e) => getComputedStyle(e).position), "absolute");
    await page.screenshot({ path: `${shots}/toolbar-float.png` });
    const pg = page.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "Move page bar", exact: true });
    const b = await pg.boundingBox();
    await dragMouse(page, [b.x + b.width / 2, b.y + b.height / 2], [b.x + b.width / 2, work.y + work.height - 10]);
    assert.equal((await prefs(page)).pageBar, "bottom");
    const pb = await page.locator(".iw-pagebar").boundingBox();
    assert.ok(pb.y > 700, `page bar at the bottom: ${pb.y}`);
    await grip.focus();
    await page.keyboard.press("ArrowUp");
    assert.equal((await prefs(page)).dock, "top");
    await page.screenshot({ path: `${shots}/pagebar-bottom.png` });
    await context.close();
  });

  await step("guide: opens from the page bar, steps through lessons, Escape closes it (390 px dark too)", async () => {
    for (const [vp, q, name] of [[{ width: 1280, height: 800 }, "?reset", "guide"], [{ width: 390, height: 844 }, "?reset&theme=dark", "guide-phone-dark"]]) {
      const { page, context } = await open(vp, q);
      await page.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "Guide", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Guide" });
      await dialog.waitFor();
      await dialog.getByRole("button", { name: "Next" }).click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${shots}/${name}.png` });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await context.close();
    }
  });

  await step("side button, as in Samsung Notes: hold shows the eraser, erasing lasts until the pen lifts, then the tool comes back; a tap toggles (no setting)", async () => {
    const { page, cdp, stage, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    const tool = () => state(page, () => window.inkweave.canvas.prefs.tool);
    const shown = () => page.getByRole("toolbar", { name: "Ink tools" }).locator(".iw-btn.is-active .iw-sr").first().textContent();
    const x = stage.x + 600, y = stage.y + 400;
    await page.getByRole("toolbar", { name: "Ink tools" }).getByRole("button", { name: "Highlighter", exact: true }).click();
    await page.keyboard.press("Escape");
    // Two pen lines to erase.
    await btn(page, "Pen").click();
    await page.keyboard.press("Escape");
    await P.stroke(line(x - 200, y - 60, x + 200, y - 60));
    await P.stroke(line(x - 200, y + 60, x + 200, y + 60));
    assert.equal(await strokes(page), 2);
    // Holding the button in the air: the toolbar shows the eraser; the tool itself is unchanged.
    await P.hover(x, y - 140, 2);
    assert.equal(await shown(), "Eraser", "the eraser shows while the button is held");
    assert.equal(await tool(), "pen");
    // Touch down with it held, let go of the button mid-stroke: both lines are still erased.
    await P.stroke(line(x - 120, y - 140, x - 120, y + 140, 30), { barrel: true, letGo: 8 });
    assert.equal(await strokes(page), 4, "both lines cut, the second after the button was let go");
    await P.hover(x + 300, y + 200, 0);
    assert.equal(await shown(), "Pen", "the pen is back after lifting");
    assert.equal(await tool(), "pen");
    await page.screenshot({ path: `${shots}/side-button-hold.png` });
    // Samsung's WebView (Obsidian 1.15 on the tablet): a stroke with the button held arrives only as a
    // text selection over the page's catch layer, then a context menu after the lift. Replay that here.
    await page.waitForTimeout(900);
    // The layer covers its host exactly (it must never grow with its own text).
    const catchBox = await page.evaluate(() => {
      const l = document.querySelector(".iw-pen-catch");
      const a = l.getBoundingClientRect(), h = l.parentElement.getBoundingClientRect();
      return { dw: Math.abs(a.width - h.width), dh: Math.abs(a.height - h.height), chars: l.textContent.length };
    });
    assert.ok(catchBox.dw < 1 && catchBox.dh < 1 && catchBox.chars <= 400_000, `catch layer sized to its host: ${JSON.stringify(catchBox)}`);
    const select = (pts) =>
      page.evaluate(async (pts) => {
        const at = ([px, py]) => document.caretRangeFromPoint(px, py);
        const sel = getSelection();
        const start = at(pts[0]);
        if (!start?.startContainer.parentElement?.closest(".iw-pen-catch")) return "not the catch layer";
        for (const p of pts.slice(1)) {
          const r = at(p);
          sel.setBaseAndExtent(start.startContainer, start.startOffset, r.startContainer, r.startOffset);
          await new Promise((res) => setTimeout(res, 16));
        }
        return "ok";
      }, pts);
    const lift = (cx, cy) =>
      page.evaluate(([cx, cy]) => {
        const e = new PointerEvent("contextmenu", { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerType: "mouse", button: -1 });
        document.elementFromPoint(cx, cy).dispatchEvent(e);
        return { taken: e.defaultPrevented, left: String(getSelection()) };
      }, [cx, cy]);
    const path = Array.from({ length: 30 }, (_, i) => [x + 100, y - 140 + (280 * i) / 29]);
    assert.equal(await select(path), "ok");
    assert.equal(await shown(), "Eraser", "the eraser shows while the button-held stroke runs");
    assert.equal(await strokes(page), 6, "both lines cut as the stroke goes, not after it");
    const after = await lift(x + 100, y + 140);
    assert.ok(after.taken, "the page keeps the menu that ends the stroke");
    assert.equal(after.left, "", "the selection is cleared, so no handles are left on the page");
    assert.equal(await shown(), "Pen", "the tool comes back at the lift");
    // The lift's menu armed nothing. A lone menu later is a button tap (Android reports a quick
    // tap on the glass with the button held only as a menu): the eraser is picked up where you
    // can see it, and the next tap puts it down.
    await page.waitForTimeout(900);
    assert.ok((await lift(x + 300, y + 200)).taken, "a lone menu in the air");
    assert.equal(await shown(), "Eraser", "a tap picks up the eraser, visibly");
    await page.waitForTimeout(900);
    await lift(x + 300, y + 200);
    assert.equal(await shown(), "Pen", "the next tap puts it down");
    await P.stroke(line(x - 200, y + 160, x + 200, y + 160));
    assert.equal(await strokes(page), 7, "the next stroke writes");
    // A tap on the glass with the button held starts a tiny catch selection: still a tap, and the
    // ink under the nib survives (the touch is taken back).
    await page.waitForTimeout(900);
    assert.equal(await select([[x, y + 160], [x + 2, y + 160]]), "ok");
    await lift(x + 2, y + 160);
    assert.equal(await tool(), "eraser", "a button-held tap on the page picks up the eraser");
    assert.equal(await strokes(page), 7, "and erases nothing under it");
    await page.waitForTimeout(900);
    assert.equal(await select([[x, y + 160], [x + 2, y + 160]]), "ok");
    await lift(x + 2, y + 160);
    assert.equal(await tool(), "pen", "a second tap puts it down");
    assert.equal(await strokes(page), 7);
    // A long press with a finger also selects: it is not the button.
    await page.waitForTimeout(900);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + 350, y: y + 220 }] });
    assert.equal(await select([[x + 350, y + 220], [x + 380, y + 220]]), "ok");
    assert.equal(await shown(), "Pen", "a finger's selection does not erase");
    assert.equal(await page.evaluate(() => String(getSelection())), "", "and is cleared");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.equal(await strokes(page), 7);
    // A right-click with a position, off the page, is left to the host.
    const rightClick = await page.evaluate(() => {
      const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5, button: 2 });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    });
    assert.equal(rightClick, false, "an ordinary right-click outside the page is not taken");
    // A quick press with the nib in the air (pens that report hover) switches to the eraser and back.
    await page.waitForTimeout(900);
    await page.getByRole("toolbar", { name: "Ink tools" }).getByRole("button", { name: "Highlighter", exact: true }).click();
    await page.keyboard.press("Escape");
    assert.equal(await tool(), "highlighter");
    const tap = async () => {
      await P.hover(x, y, 0);
      await P.hover(x + 1, y, 2);
      await P.hover(x + 2, y, 0);
    };
    await tap();
    assert.equal(await tool(), "eraser", "first tap picks up the eraser");
    assert.equal(await strokes(page), 7, "a tap in the air leaves no ink");
    await page.waitForTimeout(900);
    await tap();
    assert.equal(await tool(), "highlighter", "second tap goes back to the tool it left");
    // A context menu counts as one tap, once per press.
    await page.waitForTimeout(900);
    assert.ok((await lift(x + 300, y + 200)).taken, "the page keeps the context menu");
    assert.equal(await tool(), "eraser");
    await lift(x + 300, y + 200);
    assert.equal(await tool(), "eraser", "a second menu for the same press is ignored");
    await page.screenshot({ path: `${shots}/side-tap-eraser.png` });
    // On the tablet, letting the button go mid-stroke blinds the page until the lift (Chromium shows
    // the pen only as a selection, which then stops). Pressing it again starts a new selection
    // elsewhere: a new stroke, never a straight cut across the gap.
    await btn(page, "Pen").click();
    await page.keyboard.press("Escape");
    await P.stroke(line(x - 300, y - 100, x - 300, y + 100));
    const kept = await strokes(page);
    await page.waitForTimeout(900);
    assert.equal(await select([[x - 380, y], [x - 370, y], [x - 350, y]]), "ok");
    assert.equal(await select([[x - 250, y], [x - 240, y], [x - 230, y]]), "ok", "the button pressed again across the line");
    assert.equal(await strokes(page), kept, "nothing erased across the gap");
    // The scrub then went still (the button let go): the page says how to go on, and a touch straight after the lift carries on erasing.
    const more = page.locator(".iw-erase-more");
    const lit = () => page.locator(".iw-btn.is-active.is-held").count();
    await more.waitFor({ state: "visible", timeout: 2000 });
    await page.screenshot({ path: `${shots}/erase-more.png` });
    await page.waitForTimeout(1200);
    assert.equal(await lit(), 1, "the catch gave up, the nib is still down: the eraser stays lit");
    assert.equal(await more.isVisible(), true, "and so does the hint");
    await lift(x - 230, y);
    assert.equal(await more.isVisible(), false, "the lift takes the hint away");
    assert.equal(await lit(), 1, "the eraser is lit for as long as a touch would erase");
    await P.stroke(line(x - 300, y + 160, x - 200, y + 160, 6));
    assert.equal(await strokes(page), kept, "the touch after the lift erased, it left no ink");
    await page.waitForTimeout(1200);
    assert.equal(await lit(), 0, "then the pen is back, and shown");
    await P.stroke(line(x - 300, y + 200, x - 200, y + 200, 6));
    assert.equal(await strokes(page), kept + 1, "after a pause the pen writes again");
    await context.close();
  });

  await step("pen helper: erasing goes on after the side button is let go, to the lift, then the tool in use writes at once", async () => {
    // Stands in for scripts/pen-helper.sh: the same one-line reports over the same kind of connection.
    const token = "0123456789abcdef";
    let out;
    let asked = 0;
    const server = createServer((req, res) => {
      asked++;
      if (req.url !== `/${token}`) return res.writeHead(403).end();
      res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
      res.write("r 4c85 7a90 fff\n");
      out = res;
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const { page, cdp, context, stage } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    try {
      const shown = () => page.evaluate(() => document.querySelector(".iw-toolbar .iw-btn.is-active .iw-sr")?.textContent);
      const x = Math.round(stage.x + stage.width / 2), y = Math.round(stage.y + 300);
      // The pen's driver knows the screen, not the page: the window's frame lies between them.
      let frame = { x: 0, y: 0 };
      const say = async (kind, cx, cy) => {
        const sx = cx + frame.x, sy = cy + frame.y;
        const hex = (v) => Math.round(v).toString(16).padStart(8, "0");
        out.write(kind === "u" ? "u\n" : `${kind} ${hex((sx / 1280) * 0x4c85)} ${hex((sy / 800) * 0x7a90)} 00000800\n`);
        await page.waitForTimeout(12);
      };
      const more = async () => {
        await page.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "More options", exact: true }).click();
        const text = await page.locator(".iw-panel").textContent();
        await page.keyboard.press("Escape");
        return text;
      };
      assert.ok(!(await more()).includes("Pen helper"), "a device without the helper is not told about it");
      await page.evaluate((v) => {
        localStorage.setItem("inkweave-pen-helper", v);
        window.dispatchEvent(new Event("focus"));
      }, `${server.address().port} ${token}`);
      for (let i = 0; i < 50 && !out; i++) await page.waitForTimeout(50);
      assert.ok(out, "the page connects to the helper");
      assert.ok((await more()).includes("Pen helper is on"), "and says so");
      const before = await strokes(page);
      await page.evaluate(() => addEventListener("pointerdown", (e) => (window.__frame = { x: e.screenX - e.clientX, y: e.screenY - e.clientY }), { capture: true }));
      for (let i = 0; i < 8; i++) await P.stroke(line(x - 200 + i * 50, y - 60, x - 200 + i * 50, y + 60));
      assert.equal(await strokes(page), before + 8);
      frame = await page.evaluate(() => window.__frame);
      await page.waitForTimeout(500);
      // One scrub across all eight. Half way the button goes: the real page would hear nothing more.
      await say("d", x - 230, y);
      for (let dx = -220; dx <= 180; dx += 10) await say("m", x + dx, y);
      assert.equal(await shown(), "Eraser", "the eraser shows for the whole scrub");
      assert.equal(await page.locator(".iw-erase-more").isVisible(), false, "no hint to lift and touch again");
      await page.screenshot({ path: `${shots}/pen-helper.png` });
      await say("u");
      assert.equal(await strokes(page), before + 16, "every line cut in two");
      assert.equal(await shown(), "Pen", "lifting the pen gives the tool back");
      await P.stroke(line(x - 200, y + 160, x + 200, y + 160));
      assert.equal(await strokes(page), before + 17, "and the next stroke writes, with no pause");
      await btn(page, "Undo").click();
      await btn(page, "Undo").click();
      assert.equal(await strokes(page), before + 8, "the scrub was one step to undo");
      // A button-held stroke elsewhere on the screen is none of the page's business.
      await say("d", 4, 4);
      await say("m", x, y);
      await say("u");
      assert.equal(await strokes(page), before + 8);
      // The helper going away mid-scrub lifts the pen; nothing is left held.
      await say("d", x - 230, y);
      await say("m", x - 190, y);
      out.end();
      server.close();
      await page.waitForTimeout(100);
      assert.equal(await shown(), "Pen");
      assert.ok((await more()).includes("Pen helper is not running"), "the page says the helper has stopped");
      assert.ok(asked >= 1);
    } finally {
      server.closeAllConnections();
      server.close();
      await context.close();
    }
    // Looking for a helper that has gone is refused by design; Chrome logs it as an error.
    for (let i = errors.length - 1; i >= 0; i--) if (errors[i].includes("ERR_CONNECTION_REFUSED")) errors.splice(i, 1);
  });

  await step("0.13: reading mode; Edit toolbar by drag and tap; any paper colour from the wheel; the page refits when the area narrows; To text without a key", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const P = pen(cdp);
    const pageBar = page.getByRole("toolbar", { name: "Page tools" });
    // Reading mode: the ink tools step aside and the pen scrolls instead of writing.
    await pageBar.getByRole("button", { name: "Reading mode", exact: true }).click();
    assert.equal(await page.locator(".iw-toolbar").isVisible(), false, "ink tools hidden while reading");
    const y0 = (await state(page, () => window.inkweave.canvas.renderer.view)).y;
    await P.stroke(await pageLine(page, 400, 480, 400, 160)); // inside the 800 px viewport
    assert.equal(await strokes(page), 0, "no ink while reading");
    assert.ok((await state(page, () => window.inkweave.canvas.renderer.view)).y < y0 - 50, "the pen scrolled the page");
    await pageBar.getByRole("button", { name: "Reading mode", exact: true }).click();
    assert.equal(await page.locator(".iw-toolbar").isVisible(), true);
    // Slider thumbs sit on their tracks even under Obsidian 1.15's rule, which lifts every thumb with top.
    await page.addStyleTag({ content: 'input[type="range"]::-webkit-slider-thumb { position: relative; top: -9px; }' });
    await btn(page, "Pen").click(); // the active tool: opens its card
    const size = page.locator(".iw-panel .iw-track input[type=range]").first();
    await size.waitFor();
    const sb = await size.boundingBox();
    const shot = await page.screenshot({ clip: { x: sb.x, y: sb.y, width: sb.width, height: sb.height } });
    const thumbY = await page.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      let sum = 0, n = 0; // the white thumb's pixels
      for (let i = 0; i < d.length; i += 4) if (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245) (sum += Math.floor(i / 4 / img.width)), n++;
      return { centre: n ? sum / n / img.height : -1, n };
    }, shot.toString("base64"));
    assert.ok(thumbY.n > 20 && Math.abs(thumbY.centre - 0.5) < 0.08, `the thumb is centred on its track: ${JSON.stringify(thumbY)}`);
    await page.keyboard.press("Escape");
    // Edit toolbar: tap the laser into More tools; drag Change style there too; drag the laser back first in line.
    const ink = page.getByRole("toolbar", { name: "Ink tools" });
    await ink.getByRole("button", { name: "Edit toolbar", exact: true }).click();
    const panel = page.locator(".iw-panel");
    const tray = (zone) => panel.getByRole("list", { name: zone, exact: true });
    await tray("In the toolbar").locator('[data-item="laser"]').click();
    assert.equal(await ink.getByRole("button", { name: "Laser pointer", exact: true }).isVisible(), false, "the laser left the toolbar");
    const box = async (loc) => {
      const b = await loc.boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    await dragMouse(page, await box(tray("In the toolbar").locator('[data-item="restyle"]')), await box(tray("More tools")), 14);
    assert.deepEqual(await tray("More tools").locator(".iw-tray-item").evaluateAll((els) => els.map((e) => e.dataset.item)), ["laser", "restyle"], "dropped right of the laser, so after it");
    const penChip = await tray("In the toolbar").locator('[data-item="pen"]').boundingBox();
    await dragMouse(page, await box(tray("More tools").locator('[data-item="laser"]')), [penChip.x + 4, penChip.y + penChip.height / 2], 14);
    assert.deepEqual((await prefs(page)).toolOrder.slice(0, 2), ["laser", "pen"], "dropped before the pen");
    assert.equal(await ink.getByRole("button", { name: "Laser pointer", exact: true }).isVisible(), true);
    await page.screenshot({ path: `${shots}/edit-toolbar.png` });
    await page.keyboard.press("Escape");
    // Any paper colour: the round wheel in Page template.
    await pageTemplate(page);
    await panel.getByRole("button", { name: "Any paper colour", exact: true }).click();
    await panel.getByRole("textbox", { name: "Hex code" }).fill("#1b2a41");
    await panel.getByRole("button", { name: "Use colour" }).click();
    assert.equal(await state(page, () => window.inkweave.canvas.doc.pages[0].tint), "#1b2a41");
    await panel.getByRole("radio", { name: "White paper" }).click();
    assert.equal(await state(page, () => window.inkweave.canvas.doc.pages[0].tint), "#ffffff", "white is one of the colours");
    await page.keyboard.press("Escape");
    // A sidebar opening narrows the area: the page refits, then fits back.
    const fit = () => page.evaluate(() => {
      const c = window.inkweave.canvas, r = c.renderer, w = r.docLayout.width * r.view.scale;
      return { left: r.view.x, right: r.view.x + w, width: r.width, scale: r.view.scale };
    });
    const wide = await fit();
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(250);
    const narrow = await fit();
    assert.ok(narrow.left >= 0 && narrow.right <= narrow.width + 1 && narrow.scale < wide.scale, `fits the narrower area: ${JSON.stringify(narrow)}`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(250);
    const back = await fit();
    assert.ok(Math.abs(back.scale - wide.scale) < 1e-6 && Math.abs(back.left - wide.left) < 2, `fits back: ${JSON.stringify(back)} vs ${JSON.stringify(wide)}`);
    // To text, keyless: the selected strokes go to the handwriting service (stubbed here: checks stay offline).
    let sent;
    await page.route("https://inputtools.google.com/**", async (route) => {
      sent = JSON.parse(route.request().postData());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(["SUCCESS", [["x", ["hello world"], [], {}]]]) });
    });
    await btn(page, "Pen").click();
    await page.keyboard.press("Escape");
    // Reading mode scrolled the page up: write lower so the lasso stays clear of the bars.
    await P.stroke(await pageLine(page, 200, 640, 500, 660));
    await btn(page, "Lasso").click();
    const loop = [];
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      loop.push(await at(page, 0, 350 + Math.cos(a) * 220, 650 + Math.sin(a) * 70));
    }
    await P.stroke(loop);
    await page.locator(".iw-selbar").getByRole("button", { name: "Convert to text", exact: true }).click();
    const result = page.getByRole("textbox", { name: "Recognised text (editable)" });
    await result.waitFor();
    assert.equal(await result.inputValue(), "hello world");
    assert.equal(sent.requests.length, 1, "one line of writing, one request");
    assert.match(await page.locator(".iw-by").textContent(), /Google handwriting/);
    // The card never covers the writing it read, even writing at the top of the view, where the card sits by default.
    const cardOverlap = () => page.evaluate(() => {
      const c = window.inkweave.canvas, r = c.renderer, v = r.view, sel = c.selection, o = r.docLayout.origins[sel.page];
      const ids = new Set(sel.ids), pts = c.doc.pages[sel.page].strokes.filter((k) => ids.has(k.id)).flatMap((k) => k.points);
      const st = c.stage.getBoundingClientRect();
      const ink = { l: st.left + (o.x + Math.min(...pts.map((p) => p.x))) * v.scale + v.x, r: st.left + (o.x + Math.max(...pts.map((p) => p.x))) * v.scale + v.x,
        t: st.top + (o.y + Math.min(...pts.map((p) => p.y))) * v.scale + v.y, b: st.top + (o.y + Math.max(...pts.map((p) => p.y))) * v.scale + v.y };
      const d = document.querySelector(".iw-dialog").getBoundingClientRect();
      const w = Math.min(ink.r, d.right) - Math.max(ink.l, d.left), h = Math.min(ink.b, d.bottom) - Math.max(ink.t, d.top);
      return { overlap: w > 0 && h > 0 ? Math.round(w * h) : 0, ink, card: { l: d.left, r: d.right, t: d.top, b: d.bottom } };
    });
    assert.equal((await cardOverlap()).overlap, 0, `the card is clear of the writing: ${JSON.stringify(await cardOverlap())}`);
    await page.getByRole("dialog", { name: "Handwriting to text" }).getByRole("button", { name: "Close", exact: true }).click();
    await page.evaluate(() => {
      const c = window.inkweave.canvas, v = c.renderer.view, sel = c.selection, o = c.renderer.docLayout.origins[sel.page];
      const ids = new Set(sel.ids), top = Math.min(...c.doc.pages[sel.page].strokes.filter((k) => ids.has(k.id)).flatMap((k) => k.points.map((p) => p.y)));
      c.setView({ ...v, y: 90 - (o.y + top) * v.scale });
    });
    await page.locator(".iw-selbar").getByRole("button", { name: "Convert to text", exact: true }).click();
    await result.waitFor();
    const high = await cardOverlap();
    assert.equal(high.overlap, 0, `writing at the top of the view: the card moves clear of it: ${JSON.stringify(high)}`);
    // A two-stroke arrow (shaft, then the pointy head) becomes one clean arrow with Auto-fix on.
    await page.keyboard.press("Escape");
    await btn(page, "Pen").click();
    await page.keyboard.press("Escape");
    const fix = page.getByRole("toolbar", { name: "Ink tools" }).getByRole("button", { name: "Auto-fix shapes", exact: true });
    await fix.click();
    assert.equal(await fix.getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    const before = await strokes(page);
    // Aim at the middle of what is on screen: earlier gestures left the view scrolled.
    const my = await page.evaluate(() => {
      const r = window.inkweave.canvas.renderer;
      return Math.round((r.height / 2 - r.view.y) / r.view.scale - r.docLayout.origins[0].y);
    });
    await P.stroke(await pageLine(page, 150, my, 550, my + 4, 30));
    const [h0, h1, h2] = [await at(page, 0, 505, my - 35), await at(page, 0, 552, my + 2), await at(page, 0, 507, my + 42)];
    await P.stroke([...line(h0[0], h0[1], h1[0], h1[1], 12), ...line(h1[0], h1[1], h2[0], h2[1], 12).slice(1)]);
    assert.equal(await strokes(page), before + 1, "shaft and head are one stroke");
    const arrow = await state(page, () => window.inkweave.canvas.doc.pages[0].strokes.at(-1).points.map((q) => [Math.round(q.x), Math.round(q.y)]));
    const xs = arrow.map(([x]) => x);
    assert.ok(Math.min(...xs) < 170 && Math.max(...xs) > 530, `the arrow spans the shaft: ${JSON.stringify(arrow)}`);
    await page.screenshot({ path: `${shots}/arrow-merge.png` });
    await fix.click();
    await page.keyboard.press("Escape");
    await context.close();
  });

  await step("More options: every choice fits inside its card, on a desktop and at 390 px", async () => {
    for (const [size, query] of [[{ width: 1280, height: 800 }, "?reset"], [{ width: 390, height: 844 }, "?reset&theme=dark"]]) {
      const { page, context } = await open(size, query);
      await page.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "More options", exact: true }).click();
      const out = await page.evaluate(() => {
        const p = document.querySelector(".iw-panel").getBoundingClientRect();
        return [...document.querySelectorAll(".iw-panel .iw-seg button")]
          .filter((b) => { const r = b.getBoundingClientRect(); return r.left < p.left - 0.5 || r.right > p.right + 0.5; })
          .map((b) => `${b.closest(".iw-seg").getAttribute("aria-label")}: ${b.textContent}`);
      });
      assert.deepEqual(out, [], `choices spill out of the card at ${size.width} px`);
      await context.close();
    }
  });

  // ---------------------------------------------------------------- dark theme
  await step("templates: Add page offers a gallery; Page settings restyles one or all pages; My templates imports a picture and saves a page", async () => {
    const { page, cdp, context } = await open({ width: 1280, height: 800 });
    const bar = page.getByRole("toolbar", { name: "Page tools" });
    const papers = () => state(page, () => window.inkweave.canvas.doc.pages.map((p) => `${p.paper}${p.tint ? " " + p.tint : ""}`));
    const [first] = await papers();
    // Add a Cornell page after this one, on mint paper.
    await newPage(page);
    const panel = page.locator(".iw-panel");
    await panel.getByRole("tab", { name: "Study" }).click();
    await panel.getByRole("radio", { name: "Mint paper" }).click();
    await page.screenshot({ path: `${shots}/template-gallery.png` });
    await panel.getByRole("button", { name: "Cornell notes", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".iw-counter")?.textContent === "2 / 2");
    assert.deepEqual(await papers(), [first, "cornell mint"]);
    await page.waitForTimeout(500); // the glide to the new page
    const [a, b] = [await at(page, 1, 150, 330), await at(page, 1, 700, 330)];
    await pen(cdp).stroke(line(a[0], a[1], b[0], b[1]));
    assert.equal(await state(page, () => window.inkweave.canvas.doc.pages[1].strokes.length), 1);
    // Page template (in ⋮): squared on every page.
    await pageTemplate(page);
    await panel.getByRole("radio", { name: "All pages" }).click();
    await panel.getByRole("tab", { name: "Basic" }).click();
    await panel.getByRole("button", { name: "Squared", exact: true }).click();
    assert.deepEqual(await papers(), ["grid mint", "grid mint"], "every page squared, in the colour chosen");
    await panel.getByRole("radio", { name: "Plain paper" }).click();
    assert.deepEqual(await papers(), ["grid", "grid"], "one tap on a colour recolours");
    // My templates: import a picture, then save this page.
    await panel.getByRole("tab", { name: "My templates" }).click();
    const png = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 200;
        c.height = 280;
        const g = c.getContext("2d");
        g.fillStyle = "#fff3bf";
        g.fillRect(0, 0, 200, 280);
        g.fillStyle = "#1971c2";
        g.fillRect(0, 0, 200, 30);
        return c.toDataURL("image/png").split(",")[1];
      }),
      "base64",
    );
    const chooser = page.waitForEvent("filechooser");
    await panel.getByRole("button", { name: "Import PDF or image", exact: true }).click();
    await (await chooser).setFiles({ name: "lab sheet.png", mimeType: "image/png", buffer: png });
    await panel.getByRole("button", { name: "lab sheet", exact: true }).waitFor();
    await panel.getByRole("textbox", { name: "Template name" }).fill("Lecture");
    await panel.getByRole("button", { name: "Save this page as a template", exact: true }).click();
    await panel.getByRole("button", { name: "Lecture", exact: true }).waitFor();
    await page.screenshot({ path: `${shots}/my-templates.png` });
    // Applying the imported picture puts it behind this page's ink, locked.
    await panel.getByRole("radio", { name: "This page" }).click();
    await panel.getByRole("button", { name: "lab sheet", exact: true }).click();
    const back = await state(page, () => {
      const p = window.inkweave.canvas.doc.pages[window.inkweave.canvas.currentPage()];
      return { items: (p.items ?? []).map((i) => `${i.src} ${!!i.locked}`), strokes: p.strokes.length, w: p.width, h: p.height };
    });
    assert.deepEqual(back.items, ["device/lab sheet.png true"]);
    assert.equal(back.strokes, 1, "the page keeps its ink");
    // Deleting a template of your own.
    await panel.getByRole("button", { name: "Delete template Lecture", exact: true }).click();
    await panel.getByRole("button", { name: "Lecture", exact: true }).waitFor({ state: "detached" });
    // Focus stays in the panel when its card goes, so Escape still closes it.
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".iw-panel")), true, "focus kept in the panel");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await context.close();
    // The gallery on a phone, dark.
    const phone = await open({ width: 390, height: 844 }, "?reset&theme=dark");
    await newPage(phone.page);
    const card = await phone.page.locator(".iw-panel").boundingBox();
    assert.ok(card.x >= 0 && card.x + card.width <= 390, `gallery on screen: ${JSON.stringify(card)}`);
    await phone.page.screenshot({ path: `${shots}/template-gallery-phone-dark.png` });
    await phone.context.close();
  });

  await step("contents: add entries with levels, pin and hide chapters, fold a chapter, rename; a tap goes to the page", async () => {
    for (const [vp, q, name] of [[{ width: 1280, height: 800 }, "?reset", "contents-own"], [{ width: 390, height: 844 }, "?reset&theme=dark", "contents-phone-dark"]]) {
      const { page, context } = await open(vp, q);
      await page.evaluate(() => {
        const c = window.inkweave.canvas;
        const p = c.doc.pages[0];
        c.setDoc({ ...c.doc, pages: [p, ...[1, 2, 3].map((n) => ({ ...p, id: `pg${n}xyz`, strokes: [] }))] });
      });
      await btn(page, "Pages").click();
      await page.getByRole("tab", { name: "Contents" }).click();
      const add = async (index, title, level) => {
        // The contents tab adds an entry for the page in view.
        await page.evaluate((i) => window.inkweave.canvas.goToPage(i), index);
        await btn(page, "Add to contents").click();
        const form = page.getByRole("group", { name: `Add page ${index + 1} to contents` });
        await form.getByRole("textbox", { name: "Entry title" }).fill(title);
        await form.getByRole("radio", { name: level, exact: true }).click();
        await form.getByRole("button", { name: "Add entry" }).click();
      };
      await add(0, "Limits", "Chapter");
      await add(1, "Epsilon-delta", "Section");
      await add(2, "Continuity", "Chapter");
      await add(3, "Revision", "Chapter");
      const titles = () => page.locator(".iw-pages-list .iw-toc .iw-toc-title").allTextContents();
      assert.deepEqual(await titles(), ["Limits", "Epsilon-delta", "Continuity", "Revision"]);
      const options = async (title) => {
        await page.getByRole("button", { name: `Options for ${title}`, exact: true }).first().click();
        return page.getByRole("group", { name: `${title}: options` });
      };
      await (await options("Revision")).getByRole("button", { name: "Pin" }).click();
      assert.deepEqual(await page.locator(".iw-pages .iw-section").allTextContents(), ["Pinned", "Contents"]);
      await (await options("Continuity")).getByRole("button", { name: "Hide" }).click();
      assert.deepEqual(await titles(), ["Revision", "Limits", "Epsilon-delta", "Revision"], "hidden chapter gone; pinned first");
      await btn(page, "Show hidden entries (1)").click();
      assert.equal(await page.locator(".iw-toc-line.is-hidden").count(), 1, "shown dimmed");
      await btn(page, "Fold Limits").click();
      assert.ok(!(await titles()).includes("Epsilon-delta"), "folded");
      await btn(page, "Unfold Limits").click();
      await (await options("Epsilon-delta")).getByRole("button", { name: "Rename" }).click();
      const box = page.getByRole("textbox", { name: "New name" });
      // A redraw landing while the box is open (a contents load, an edit's update) must not close it.
      await box.waitFor();
      await page.evaluate(() => { const p = window.inkweave.canvas.pages; p.render(); p.render(); });
      await page.waitForTimeout(150);
      assert.equal(await box.count(), 1, "the rename box survives a redraw");
      await box.fill("The epsilon-delta definition");
      await box.press("Enter");
      assert.ok((await titles()).includes("The epsilon-delta definition"));
      // A ribbon on the corner of every page with an entry of the person's own; a tap takes it off at once.
      await page.getByRole("tab", { name: "Pages" }).click();
      const toc4 = () => state(page, () => { const c = window.inkweave.canvas; return c.doc.toc.added.filter((e) => e.page === c.doc.pages[3].id).length; });
      // Every page has a ribbon; pages with an entry of the person's own (hidden ones included) have it filled.
      await page.waitForFunction(() => document.querySelectorAll(".iw-pages .iw-mark.is-on").length === 4);
      assert.equal(await page.locator(".iw-pages .iw-mark").count(), await state(page, () => window.inkweave.canvas.doc.pages.length), "a ribbon on every page");
      await btn(page, "Bookmark on page 4: Revision").click();
      assert.equal(await btn(page, "Bookmark on page 4: Revision").count(), 0, "the filled ribbon goes at once");
      assert.equal(await toc4(), 0, "and the entry with it");
      // The ribbon stays, empty: a second tap bookmarks the page again.
      const empty4 = btn(page, "Bookmark page 4");
      assert.equal(await empty4.getAttribute("aria-pressed"), "false", "an empty ribbon is left behind");
      await empty4.click();
      assert.equal(await btn(page, "Bookmark on page 4: Page 4").getAttribute("aria-pressed"), "true", "a tap on the empty ribbon fills it");
      assert.equal(await toc4(), 1);
      await btn(page, "Bookmark on page 4: Page 4").click();
      assert.equal(await toc4(), 0);
      // The page's ⋮ menu bookmarks too; the ribbon fills straight away, and quick repeats make one entry.
      await pageAction(page, 4, "Bookmark page 4");
      assert.equal(await btn(page, "Bookmark on page 4: Page 4").count(), 1, "the ribbon shows before the contents reload");
      await btn(page, "Page 4 options").click();
      assert.equal(await page.getByRole("menuitem", { name: "Bookmark page 4", exact: true }).count(), 0, "a bookmarked page offers no second bookmark");
      await page.getByRole("menuitem", { name: "Edit bookmark on page 4", exact: true }).click();
      assert.equal(await toc4(), 1);
      const editor = page.getByRole("group", { name: "Bookmark for page 4" });
      const named = editor.getByRole("textbox", { name: "Bookmark name" });
      // Every control stays inside the editor, the editor inside the thumbnail column,
      // and no label is wider than its button (tablet styles on, as Obsidian adds them).
      await page.evaluate(() => document.body.classList.add("is-mobile", "is-tablet"));
      const spills = await page.evaluate(() => {
        const box = document.querySelector(".iw-mark-editor");
        const list = box.closest(".iw-pages-list");
        const r = (e) => e.getBoundingClientRect();
        const out = [];
        const within = (a, b, what) => {
          if (a.left < b.left - 0.5 || a.right > b.right + 0.5) out.push(`${what}: ${Math.round(a.left)}–${Math.round(a.right)} outside ${Math.round(b.left)}–${Math.round(b.right)}`);
        };
        within(r(box), r(list), "editor");
        if (list.scrollWidth > list.clientWidth + 1) out.push(`list scrolls sideways ${list.scrollWidth} > ${list.clientWidth}`);
        for (const e of box.querySelectorAll("input, button")) {
          const name = e.getAttribute("aria-label") || e.textContent;
          within(r(e), r(box), name);
          if (e.scrollWidth > e.clientWidth + 1) out.push(`${name}: text ${e.scrollWidth} wider than ${e.clientWidth}`);
        }
        return out;
      });
      await named.selectText();
      await page.locator(".iw-pages-list").screenshot({ path: `${shots}/${name}-bookmark-editor.png` });
      await page.evaluate(() => document.body.classList.remove("is-mobile", "is-tablet"));
      assert.deepEqual(spills, [], "the bookmark editor fits its thumbnail column");
      assert.equal(await named.inputValue(), "Page 4", "one tap bookmarks it as a chapter");
      await named.fill("Revision notes");
      await editor.getByRole("radio", { name: "Section", exact: true }).click();
      await editor.getByRole("button", { name: "Done" }).click();
      await btn(page, "Bookmark on page 4: Revision notes").waitFor();
      // The panel's edge drags wider: thumbnails flow two to a row, the bookmark editor's levels
      // fit on one line, and the width is kept for this device. A double tap puts it back.
      const panel = page.locator(".iw-pages");
      const grip = page.getByRole("separator", { name: "Resize pages panel" });
      const w0 = (await panel.boundingBox()).width;
      const g = await grip.boundingBox();
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + g.width / 2 + 180, g.y + g.height / 2, { steps: 6 });
      await page.mouse.up();
      const w1 = (await panel.boundingBox()).width;
      assert.ok(w1 > w0 + 40, `the panel widens: ${w0} → ${w1}`);
      assert.equal(await page.evaluate(() => localStorage.getItem("inkweave-pages-width")), String(Math.round(w1)), "the width is kept");
      const tops = () => page.locator(".iw-pages-list > .iw-page-item").evaluateAll((items) => items.map((i) => Math.round(i.getBoundingClientRect().top)));
      if (vp.width > 600) {
        const t = await tops();
        assert.equal(t[0], t[1], `two pages to a row once wider: ${t}`);
        await btn(page, "Page 4 options").click();
        await page.getByRole("menuitem", { name: "Edit bookmark on page 4", exact: true }).click();
        const levels = await page.getByRole("group", { name: "Bookmark for page 4" }).getByRole("radio").evaluateAll((r) => r.map((b) => Math.round(b.getBoundingClientRect().top)));
        assert.equal(new Set(levels).size, 1, `the three levels on one line: ${levels}`);
        await page.screenshot({ path: `${shots}/${name}-pages-wide.png` });
        await page.getByRole("group", { name: "Bookmark for page 4" }).getByRole("button", { name: "Done" }).click();
      } else assert.ok(w1 <= vp.width * 0.7 + 1, "on a phone it stops short of covering the page");
      await grip.focus();
      await page.keyboard.press("ArrowLeft");
      assert.equal(Math.round((await panel.boundingBox()).width), Math.round(w1) - 16, "the arrow keys step it");
      await grip.dblclick();
      assert.equal(Math.round((await panel.boundingBox()).width), Math.round(w0), "a double tap puts it back");
      assert.equal(await page.evaluate(() => localStorage.getItem("inkweave-pages-width")), null);
      await page.getByRole("tab", { name: "Contents" }).click();
      assert.ok((await titles()).includes("Revision notes"), "the bookmark is a contents entry");
      await page.getByRole("tab", { name: "Pages" }).click();
      await page.screenshot({ path: `${shots}/${name}-bookmarks.png` });
      await page.getByRole("tab", { name: "Contents" }).click();
      await page.screenshot({ path: `${shots}/${name}.png` });
      await page.locator(".iw-pages-list .iw-toc", { hasText: "Continuity" }).click();
      await page.waitForFunction(() => window.inkweave.canvas.currentPage() === 2);
      const saved = await state(page, () => window.inkweave.text());
      assert.match(saved, /```inkweave-contents/, "saved in the note");
      await context.close();
    }
  });

  await step("dark theme: dark paper, light ink", async () => {
    const { page, cdp, stage, context } = await open({ width: 1280, height: 800 }, "?reset&theme=dark");
    await pen(cdp).stroke(line(stage.x + 300, stage.y + 200, stage.x + 700, stage.y + 260));
    const [paper, ink] = await page.evaluate(() => {
      const c = document.querySelector(".iw-paper");
      const px = c.getContext("2d").getImageData(c.width / 2, 600, 1, 1).data;
      const t = window.inkweave.canvas.renderer.theme;
      return [[...px].slice(0, 3), t.ink];
    });
    assert.ok(paper.every((v) => v < 90), `paper ${paper}`);
    assert.match(ink, /#e6e6e6|rgb\(230/i);
    await page.screenshot({ path: `${shots}/desktop-dark.png` });
    const p2 = await open({ width: 390, height: 844 }, "?reset&theme=dark");
    await p2.page.screenshot({ path: `${shots}/phone-dark.png` });
    await p2.context.close();
    await context.close();
  });

  assert.deepEqual(errors, [], "no console errors");
  console.log(`Browser checks passed (${passed.length}):\n- ${passed.join("\n- ")}`);
  console.log(`Screenshots: ${shots}`);
} catch (e) {
  console.error(`Passed before failure: ${passed.join("; ")}`);
  if (errors.length) console.error(errors.join("\n"));
  throw e;
} finally {
  await browser.close();
}
