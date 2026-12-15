// Record the Inkweave tutorial on a real Android tablet: a virtual S Pen writes,
// captions explain each step, and every scene is saved as a screen recording.
//
//   node scripts/tutorial.mjs [scene ...]   -> dist/tutorial/<scene>.mp4 (+ a still .png)
//   scenes: write erase shapes highlight lasso text latex pages views (default: all)
//   annotate (docs tour: writes on the demo handout; needs docs/demo-vault/Tutorial demo in the vault)
//
// Each scene works in a new notebook, which is trashed at the end; the notebook
// that was open is reopened and changed settings are put back. The text scene
// calls Google's free handwriting endpoint and then your AI provider; the latex
// scene calls your AI provider (a fraction of a penny each).
// Obsidian must be unlocked and in front. ADB and ADB_SERIAL as in tablet.mjs.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { humanise, frac, math, row, sqrt, sup, text } from "./handwrite.mjs";
import { inject, penDevice } from "./pen-inject.mjs";
import { shapeSheet } from "./maths-topic.mjs";

const WINGET_ADB = join(
  process.env.LOCALAPPDATA ?? "",
  "Microsoft/WinGet/Packages/Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe/platform-tools/adb.exe",
);
const ADB = process.env.ADB ?? (existsSync(WINGET_ADB) ? WINGET_ADB : "adb");
const SERIAL = process.env.ADB_SERIAL ? ["-s", process.env.ADB_SERIAL] : [];
const PKG = "md.obsidian";
const PORT = 9333;
const OUT = resolve("dist/tutorial");
const CANVAS = "app.workspace.getMostRecentLeaf()?.view?.canvas";

const adb = (args, binary = false) =>
  execFileSync(ADB, [...SERIAL, ...args], { encoding: binary ? "buffer" : "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"] });
const sh = (cmd) => adb(["shell", cmd]).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The virtual pen writes into whatever app is in front: refuse unless it is Obsidian. */
function assertObsidianInFront() {
  const focus = sh("dumpsys window | grep -m1 mCurrentFocus");
  if (!focus.includes(PKG)) throw new Error(`Stopped: ${focus.replace(/.*\{|\}.*/g, "") || "another app"} is in front, not Obsidian`);
}

async function attach() {
  sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
  const pid = sh(`pidof ${PKG}`).split(/\s+/)[0];
  if (!pid) throw new Error("Obsidian is not running on the tablet.");
  const sock = (sh("cat /proc/net/unix").match(/@webview_devtools_remote_\d+/g) ?? []).find((s) => s.endsWith(`_${pid}`));
  if (!sock) throw new Error("Obsidian's WebView has no DevTools socket.");
  adb(["forward", `tcp:${PORT}`, `localabstract:${sock.slice(1)}`]);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  for (const p of browser.contexts().flatMap((c) => c.pages())) if (await p.evaluate(() => !!globalThis.app?.vault).catch(() => false)) return { browser, page: p };
  throw new Error("Connected, but Obsidian's page is not visible yet.");
}

/** Screen recording of the tablet; stop() pulls it to dist/tutorial/<name>.mp4. */
function record(name, dev) {
  const landscape = dev.rotation % 2 === 1;
  const [w, h] = landscape ? [dev.natH, dev.natW] : [dev.natW, dev.natH];
  const size = `${Math.round(w / 2 / 16) * 16}x${Math.round(h / 2 / 16) * 16}`;
  const remote = `/sdcard/iw-tutorial-${name}.mp4`;
  const proc = spawn(ADB, [...SERIAL, "shell", "screenrecord", "--bit-rate", "6000000", "--size", size, "--time-limit", "178", remote], { stdio: "ignore" });
  return {
    async stop() {
      try { sh("pkill -2 screenrecord"); } catch { /* already finished */ }
      await Promise.race([new Promise((r) => proc.on("exit", r)), sleep(6000)]);
      await sleep(1200); // screenrecord writes the file's index after the signal
      const local = join(OUT, `${name}.mp4`);
      adb(["pull", remote, local]);
      sh(`rm -f ${remote}`);
      return local;
    },
  };
}

/** Captions and tap rings drawn over Obsidian, so the video explains itself. */
const OVERLAY = () => {
  if (window.__tut) return;
  const d = document;
  const box = d.createElement("div");
  box.style.cssText =
    "position:fixed;left:50%;bottom:var(--tut-bottom,96px);transform:translateX(-50%);z-index:99999;pointer-events:none;max-width:80vw;" +
    "background:rgba(20,22,30,.88);color:#fff;border-radius:14px;padding:12px 22px;font:500 21px/1.35 system-ui,sans-serif;" +
    "box-shadow:0 6px 24px rgba(0,0,0,.3);text-align:center;transition:opacity .25s;opacity:0";
  const step = d.createElement("div");
  step.style.cssText = "font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:#f6c177;margin-bottom:2px";
  const line = d.createElement("div");
  box.append(step, line);
  d.body.appendChild(box);
  window.__tut = {
    caption(s, t) {
      step.textContent = s ?? "";
      line.textContent = t ?? "";
      box.style.opacity = t ? "1" : "0";
    },
    ring(x, y) {
      const r = d.createElement("div");
      r.style.cssText = `position:fixed;left:${x - 22}px;top:${y - 22}px;width:44px;height:44px;border-radius:50%;border:3px solid #f6c177;` +
        "background:rgba(246,193,119,.25);z-index:99999;pointer-events:none;transition:transform .45s,opacity .45s";
      d.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = "scale(1.6)"; r.style.opacity = "0"; });
      setTimeout(() => r.remove(), 600);
    },
    remove() { box.remove(); delete window.__tut; },
  };
};

class Tutor {
  constructor(page, dev) {
    this.page = page;
    this.dev = dev;
    this.leaf = page.locator(".workspace-leaf.mod-active");
    this.ink = this.leaf.getByRole("toolbar", { name: "Ink tools" });
    this.bar = this.leaf.locator(".iw-pagebar");
    this.made = [];
    this.dropped = 0;
  }
  canvas(expr) { return this.page.evaluate(`(() => { const c = ${CANVAS}; return ${expr}; })()`); }
  async caption(step, line, ms = 0) {
    await this.page.evaluate(OVERLAY);
    await this.page.evaluate(([s, t]) => window.__tut.caption(s, t), [step, line]);
    if (ms) await sleep(ms);
  }
  /** Tap a control the way a finger would: a ring where it lands, then the click. */
  async tap(locator, pause = 700) {
    await locator.waitFor({ state: "visible", timeout: 15000 });
    const b = await locator.boundingBox();
    if (b) await this.page.evaluate(([x, y]) => window.__tut?.ring(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
    await sleep(250);
    await locator.click();
    // Park the mouse on the desk so the button's hover tooltip does not linger in the video.
    await this.page.mouse.move((await this.page.evaluate(() => innerWidth)) - 24, 400);
    await sleep(pause);
  }
  /**
   * Choose the highlighted result in a picker (Obsidian's suggestion prompt): a ring on it,
   * then the item's own click. Playwright's click waits for an actionability check the mobile
   * prompt never passes, and Enter is lost when the prompt's input has dropped focus.
   */
  async choose(pause = 1600) {
    const item = this.page.locator(".prompt-results .suggestion-item.is-selected, .suggestion-container .suggestion-item.is-selected").first();
    await item.waitFor({ state: "visible", timeout: 15000 });
    const b = await item.boundingBox();
    if (b) await this.page.evaluate(([x, y]) => window.__tut?.ring(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
    await sleep(350);
    await item.evaluate((el) => el.click());
    await sleep(pause);
    if (await item.isVisible().catch(() => false)) throw new Error("The picker did not take the choice");
  }
  inkButton(name) { return this.ink.getByRole("button", { name, exact: true }); }
  pageButton(name) { return this.bar.getByRole("button", { name, exact: true }); }
  selButton(name) { return this.leaf.locator(".iw-selbar").getByRole("button", { name, exact: true }); }
  /** Pick a tool with its toolbar button; close the panel a second tap would open. */
  async tool(name, label) {
    if ((await this.canvas("c.prefs.tool")) !== name) await this.tap(this.inkButton(label), 500);
    if (await this.page.locator(".iw-panel").isVisible().catch(() => false)) await this.page.keyboard.press("Escape");
    await sleep(300);
  }
  /** Page units -> tablet pixels, read fresh each time (the view can move). */
  async map(i = 0) {
    return this.canvas(`(() => { const r = c.stage.getBoundingClientRect(), v = c.renderer.view, o = c.renderer.docLayout.origins[${i}], p = c.doc.pages[${i}];
      return { dpr: devicePixelRatio, x: r.left + v.x + o.x * v.scale, y: r.top + v.y + o.y * v.scale, s: v.scale, w: p.width, h: p.height,
        seen: Math.min(p.height, (r.bottom - 90 - (r.top + v.y + o.y * v.scale)) / v.scale) }; })()`);
  }
  /** Draw strokes given in page units: [{ points: [{x, y, p?, hold?}], button?, after? }]. */
  async pen(strokes, { page = 0, msPerPoint = 7 } = {}) {
    const m = await this.map(page);
    assertObsidianInFront();
    const dev = strokes.map((s) => ({ ...s, points: s.points.map((q) => ({ ...q, x: (m.x + q.x * m.s) * m.dpr, y: (m.y + q.y * m.s) * m.dpr })) }));
    inject(this.dev, dev, { msPerPoint });
    await sleep(400);
  }
  /** Handwriting at (x, y) top-left, cap height `size` page units. Returns its box. */
  async write(str, x, y, size, { seed = 5, font, page = 0 } = {}) {
    const b = typeof str === "string" ? (font === "script" ? text(str, size) : math(str, size)) : str;
    // Laid-out maths has ascenders above y = 0: put the top of the ink at y.
    const top = Math.min(...b.strokes.flat().map((p) => p.y));
    const pts = humanise(b.strokes.map((l) => l.map((p) => ({ x: p.x + x - p.y * 0.08, y: p.y - top + y }))), { seed, step: 3 });
    const before = await this.canvas(`c.doc.pages[${page}].strokes.length`);
    await this.pen(pts.map((points) => ({ points, after: 60 })), { page });
    // Count what arrived: Android can drop or cancel a stroke, and the video should not hide it.
    const auto = await this.canvas("c.prefs.autoShape");
    const got = (await this.canvas(`c.doc.pages[${page}].strokes.length`)) - before;
    if (!auto && got < pts.length) this.dropped += pts.length - got;
    // The ink's own bounds: glyph boxes leave room above and below the letters.
    const xs = pts.flat().map((p) => p.x), ys = pts.flat().map((p) => p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  }
  /** A lasso loop around a box (page units), drawn with the Lasso tool. */
  async lassoAround(r, pad = 18, page = 0) {
    await this.tool("lasso", "Lasso");
    const m = await this.map(page);
    // A rounded rectangle `pad` outside the ink's box. An ellipse cuts the box's corners off,
    // and ink in a corner (a square root's bar, top right) was left out of the selection.
    const corners = [[r.x + r.w, r.y, -Math.PI / 2], [r.x + r.w, r.y + r.h, 0], [r.x, r.y + r.h, Math.PI / 2], [r.x, r.y, Math.PI]];
    const loop = corners.flatMap(([x, y, a0]) => Array.from({ length: 7 }, (_, k) => {
      const a = a0 + (k / 6) * (Math.PI / 2);
      return { x: x + Math.cos(a) * pad, y: y + Math.sin(a) * pad };
    }));
    const edge = (a, b, n) => Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
    const dense = loop.flatMap((p, i) => edge(p, loop[(i + 1) % loop.length], Math.max(1, Math.round(Math.hypot(loop[(i + 1) % loop.length].x - p.x, loop[(i + 1) % loop.length].y - p.y) / 12))));
    // Close the loop past its start, as people do. Stay on the visible page: a loop off
    // its edge can open Obsidian's drawers instead.
    const points = [...dense, ...dense.slice(0, 4)].map((p) => ({ x: Math.max(8, Math.min(m.w - 8, p.x)), y: Math.max(8, Math.min(m.seen - 8, p.y)) }));
    await this.pen([{ points }], { page });
    await sleep(600);
  }
  async notebook() {
    const before = await this.page.evaluate(() => app.workspace.getActiveFile()?.path);
    if (!this.home) this.home = before;
    await this.page.evaluate(() => app.plugins.plugins.inkweave.createNotebook());
    for (let k = 0; k < 40; k++) {
      await sleep(250);
      const path = await this.page.evaluate(() => app.workspace.getActiveFile()?.path);
      if (path && path !== before && (await this.canvas("!!c && c.doc.pages.length > 0"))) {
        this.made.push(path);
        break;
      }
    }
    // A fresh notebook may greet with the Guide or a notice; clear the stage.
    await this.page.evaluate(() => document.querySelectorAll(".iw-guide-close, .notice").forEach((b) => (b.classList.contains("notice") ? b.remove() : b.click())));
    await sleep(800);
    await this.canvas(`c.setPrefs({ tool: "pen" })`);
  }
  async cleanUp() {
    await this.page.evaluate(() => window.__tut?.remove());
    for (const path of this.made) {
      await this.page.evaluate(async (p) => {
        const f = app.vault.getAbstractFileByPath(p);
        if (f) await app.fileManager.trashFile(f);
        // A linked excerpt leaves its preview picture beside the notebook ("<name> iw-<id>.svg").
        const base = p.split("/").pop().replace(/\.md$/, "");
        for (const svg of app.vault.getFiles().filter((x) => x.extension === "svg" && x.basename.startsWith(`${base} iw-`))) await app.fileManager.trashFile(svg);
      }, path);
    }
    if (this.home) await this.page.evaluate((p) => { const f = app.vault.getAbstractFileByPath(p); if (f) return app.workspace.getLeaf(false).openFile(f); }, this.home);
  }
  async still(name) {
    writeFileSync(join(OUT, `${name}.png`), adb(["exec-out", "screencap", "-p"], true));
  }
}

const strokeCount = "c.doc.pages.reduce((n, p) => n + p.strokes.length, 0)";
const ellipse = (cx, cy, rx, ry, n = 48, hold = 0) =>
  Array.from({ length: n + 2 }, (_, i) => ({ x: cx + Math.cos(-Math.PI / 2 + (i / n) * 2 * Math.PI) * rx, y: cy + Math.sin(-Math.PI / 2 + (i / n) * 2 * Math.PI) * ry, hold: i === n + 1 ? hold : undefined }));
const line = (ax, ay, bx, by, n = 24, hold = 0) =>
  Array.from({ length: n }, (_, i) => ({ x: ax + ((bx - ax) * i) / (n - 1), y: ay + ((by - ay) * i) / (n - 1), hold: i === n - 1 && hold ? hold : undefined }));

const SCENES = {
  async write(t) {
    await t.caption("1 · Write", "Write with the S Pen. Pressure gives the line its weight.");
    await t.write("Lecture notes", 60, 60, 46, { seed: 2, font: "script" });
    await t.write("Pens feel like paper; ink is stored", 60, 150, 28, { seed: 3 });
    await t.write("as Markdown, so Obsidian keeps it.", 60, 200, 28, { seed: 4 });
    await t.caption("1 · Write", "Tap the pen again for nibs, colours and width.", 400);
    await t.tap(t.inkButton("Pen"), 2200);
    await t.page.keyboard.press("Escape");
    await t.caption("1 · Write", "Undo and redo sit at the end of the toolbar (or tap with two and three fingers).", 600);
    await t.tap(t.inkButton("Undo"), 900);
    await t.tap(t.inkButton("Undo"), 900);
    await t.tap(t.inkButton("Redo"), 900);
    await t.tap(t.inkButton("Redo"), 1200);
    await t.still("write");
  },

  async erase(t) {
    await t.caption("2 · Erase", "Write something, then rub part of it out.");
    await t.write("erase me", 80, 80, 44, { seed: 6 });
    await t.pen([{ points: line(80, 200, 520, 200, 40) }, { points: line(80, 260, 520, 260, 40) }]);
    await t.caption("2 · Erase", "Tap the page with the side button held: that picks up the eraser. Nothing under the tap is erased.", 1400);
    // Android often loses the first virtual button tap (no menu, no selection, no pointer
    // events) and then loses every one after it until a plain contact. So on a lost tap, touch
    // an empty spot of the page bar (draws nothing) and tap again.
    const tap = async (x, y, want) => {
      for (let i = 0; i < 4; i++) {
        await t.pen([{ points: [{ x, y }, { x: x + 1, y }, { x: x + 2, y: y + 1 }], button: "hover", after: 500 }], { msPerPoint: 30 });
        await sleep(400);
        if (await t.canvas("c.prefs.tool") === want) return;
        console.error(`button tap ${i + 1} sent nothing; unsticking and tapping again`);
        const bar = await t.page.evaluate(() => { const r = document.querySelector(".workspace-leaf.mod-active .iw-pagebar").getBoundingClientRect(); return { x: (r.left + r.width * 0.4) * devicePixelRatio, y: (r.top + r.height / 2) * devicePixelRatio }; });
        assertObsidianInFront();
        inject(t.dev, [{ points: [bar, { x: bar.x + 1, y: bar.y }] }], { msPerPoint: 30 });
        await sleep(500);
      }
      throw new Error(`button tap never switched to ${want}`);
    };
    await tap(300, 200, "eraser");
    await sleep(500);
    await t.caption("2 · Erase", `Now the ${await t.canvas("c.prefs.tool")} is in hand: an ordinary stroke erases.`, 900);
    await t.pen([{ points: line(300, 170, 300, 290, 24) }], { msPerPoint: 12 });
    await sleep(900);
    await t.caption("2 · Erase", "Tap with the button again to put it down.", 1000);
    await tap(600, 320, "pen");
    await sleep(500);
    await t.caption("2 · Erase", `Back to the ${await t.canvas("c.prefs.tool")}.`, 1400);
    await t.caption("2 · Erase", "Or hold the button and scrub: it erases only while held. Lift, and the pen is back.", 1200);
    const zig = Array.from({ length: 36 }, (_, i) => ({ x: 150 + i * 6, y: i % 2 ? 70 : 130 }));
    await t.pen([{ points: zig, button: "hover", after: 500 }], { msPerPoint: 12 });
    await sleep(1500);
    await t.write("still the pen", 80, 340, 36, { seed: 8 });
    await t.caption("2 · Erase", `Tool: ${await t.canvas("c.prefs.tool")}. No modes, no menus.`, 2200);
    await t.still("erase");
  },

  async shapes(t) {
    const m = await t.map();
    if (!(await t.canvas("c.prefs.autoShape"))) await t.tap(t.inkButton("Auto-fix shapes"), 800);
    await t.caption("3 · Shapes", "Auto-fix shapes is on: draw a shape and hold the pen still at the end to tidy it.", 1500);
    // The sheet on the left, as big as the visible height allows; graph and arrow in a column to its right.
    const S = Math.min(18.5, (m.seen - 70) / 17.7, (m.w * 0.62) / 31);
    const sheet = shapeSheet(S, { hold: 800 });
    const ox = 20, oy = 40;
    const strokes = sheet.strokes.map((s) => ({
      points: s.points.map((p, i) => ({ x: p.x + ox, y: p.y + oy, hold: s.holdEnd && i === s.points.length - 1 ? s.holdEnd : undefined })),
      after: s.label ? 20 : 250,
    }));
    await t.pen(strokes, { msPerPoint: 6 });
    await t.caption("3 · Shapes", "Each one snapped to a clean shape; the labels stayed as handwriting.", 1800);
    // Maths figures: axes and a parabola become a graph; a two-stroke arrow merges.
    const gx = ox + sheet.width + 50, gw = Math.min(280, m.w - gx - 30), gh = Math.min(200, (m.seen - oy - 120) * 0.7), y0 = oy;
    await t.caption("3 · Shapes", "Graphs too: axes, then a curve, which is fitted as a smooth parabola.", 600);
    await t.pen([{ points: line(gx, y0, gx, y0 + gh, 30, 700).concat(line(gx, y0 + gh, gx + gw, y0 + gh, 30, 700).slice(1)) }]);
    await t.pen([{ points: Array.from({ length: 30 }, (_, i) => { const u = -1 + i / 14.5; return { x: gx + gw / 2 + u * gw * 0.4, y: y0 + 15 + u * u * (gh - 40) }; }) }], { msPerPoint: 10 });
    await t.caption("3 · Shapes", "An arrow drawn in two strokes (shaft, then head) becomes one arrow.", 600);
    const ay = y0 + gh + 70;
    await t.pen([{ points: line(gx, ay, gx + gw - 20, ay, 30) }]);
    await t.pen([{ points: [...line(gx + gw - 55, ay - 30, gx + gw - 18, ay, 10), ...line(gx + gw - 18, ay, gx + gw - 55, ay + 30, 10).slice(1)] }]);
    await sleep(1500);
    await t.still("shapes");
  },

  async highlight(t) {
    await t.caption("4 · Highlight", "The highlighter goes behind your ink and draws straight by default.");
    const r = await t.write("The key idea is here", 60, 80, 36, { seed: 9 });
    await t.tool("highlighter", "Highlighter");
    await t.pen([{ points: line(r.x - 6, r.y + r.h * 0.55, r.x + r.w + 6, r.y + r.h * 0.6, 40) }], { msPerPoint: 10 });
    await sleep(1200);
    await t.caption("4 · Highlight", "Draw a shape with the pen, then tap inside it with the highlighter to fill it.", 600);
    await t.tool("pen", "Pen");
    await t.pen([{ points: ellipse(260, 330, 150, 85) }]);
    await t.tool("highlighter", "Highlighter");
    await t.pen([{ points: [{ x: 260, y: 330 }, { x: 260.5, y: 330.5 }] }], { msPerPoint: 40 });
    await sleep(1800);
    await t.tool("pen", "Pen");
    await t.still("highlight");
  },

  async lasso(t) {
    await t.caption("5 · Select", "The lasso selects ink to move, copy, restyle or convert.");
    const r = await t.write("Move me", 80, 80, 44, { seed: 12 });
    await t.lassoAround(r);
    await t.caption("5 · Select", "Drag inside the selection to move it.", 600);
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    await t.pen([{ points: line(cx, cy, cx + 160, cy + 160, 40) }], { msPerPoint: 14 });
    await sleep(800);
    await t.caption("5 · Select", "The bar under it has the actions: Duplicate…", 600);
    await t.tap(t.selButton("Duplicate"), 1000);
    // The copy lands just beside the original and is now the selection: drag it clear.
    const copy = await t.canvas(`(() => { const s = c.selection, ids = new Set(s.ids);
      const pts = c.doc.pages[s.page].strokes.filter((k) => ids.has(k.id)).flatMap((k) => k.points);
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }; })()`);
    await t.caption("5 · Select", "The copy is selected: drag it somewhere clear.", 300);
    await t.pen([{ points: line(copy.x, copy.y, copy.x - 200, copy.y + 150, 40) }], { msPerPoint: 14 });
    await sleep(800);
    await t.caption("5 · Select", "…Change style…", 400);
    await t.tap(t.selButton("Change style"), 2000);
    await t.page.keyboard.press("Escape");
    await t.caption("5 · Select", "…and Done to put it down.", 400);
    await t.tap(t.selButton("Done"), 1200);
    await t.still("lasso");
  },

  async text(t) {
    await t.caption("6 · To text", "Write a line, lasso it, and choose To text.");
    const r = await t.write("Revise integration by parts", 60, 80, 34, { seed: 14 });
    await t.lassoAround(r);
    await t.tap(t.selButton("Convert to text"), 200);
    await t.caption("6 · To text", "Read for free by Google's handwriting service, no key needed. You can correct it in the box.", 0);
    const box = t.leaf.getByRole("textbox", { name: "Recognised text (editable)" });
    await box.waitFor({ timeout: 45000 });
    await sleep(2500);
    await t.caption("6 · To text", "Insert into note puts it in the Markdown, where search and the graph find it.", 800);
    await t.tap(t.leaf.getByRole("button", { name: "Insert into note", exact: true }), 1500);
    // The same line, read by your AI provider instead (Settings › Handwriting recognition).
    const rec = await t.page.evaluate(() => app.plugins.plugins.inkweave.settings.recognition);
    t.restore.push(() => t.page.evaluate((v) => app.plugins.plugins.inkweave.updateSettings({ recognition: v }), rec));
    await t.page.evaluate((v) => app.plugins.plugins.inkweave.updateSettings({ recognition: { ...v, text: "ai" } }), rec);
    await t.caption("6 · To text", "Or let your AI provider read it: Settings › Handwriting recognition › To text.", 600);
    // Put the first selection down, or the new loop starts on its rotate handle and spins the ink.
    if (await t.canvas("!!c.selection")) {
      const done = t.selButton("Done");
      if (await done.count()) await t.tap(done, 600);
      else await t.canvas("c.setSelection(undefined)");
    }
    await t.lassoAround(r);
    await t.tap(t.selButton("Convert to text"), 200);
    await box.waitFor({ timeout: 60000 });
    await t.caption("6 · To text", "Read by Claude with your own API key, kept in Obsidian's secret storage.", 3500);
    await t.still("text");
    await t.page.keyboard.press("Escape");
  },

  async latex(t) {
    await t.caption("7 · To LaTeX", "Handwritten maths becomes LaTeX: write the quadratic formula…");
    const S = 40, s = S * 0.62, m = (x, k = S) => math(x, k);
    const formula = row([m("x = "), frac(row([m("−b ± "), sqrt(row([sup(m("b"), m("2", s)), m(" − 4ac")]), S)]), m("2a"), S)], 4);
    const r = await t.write(formula, 80, 70, S, { seed: 16 });
    await t.lassoAround({ ...r, y: r.y - 10, h: r.h + 30 });
    await t.caption("7 · To LaTeX", "…lasso it and choose To LaTeX. Claude reads it; the preview shows the typeset result.", 200);
    await t.tap(t.selButton("Convert to LaTeX"), 200);
    const box = t.leaf.getByRole("textbox", { name: "Recognised text (editable)" });
    await box.waitFor({ timeout: 60000 });
    await sleep(3500);
    await t.caption("7 · To LaTeX", "Place on page swaps the ink for typeset maths in the same spot.", 800);
    await t.tap(t.leaf.getByRole("button", { name: "Place on page", exact: true }), 2500);
    await t.caption("7 · To LaTeX", "Undo brings the handwriting back; redo typesets it again.", 600);
    await t.tap(t.inkButton("Undo"), 1600);
    await t.tap(t.inkButton("Redo"), 2000);
    await t.canvas("c.setSelection(undefined)");
    await sleep(800);
    await t.still("latex");
  },

  async pages(t) {
    await t.caption("8 · Pages", "Insert › New page opens the paper gallery.");
    await t.tap(t.pageButton("Insert"), 900);
    await t.tap(t.page.locator(".iw-panel").getByRole("button", { name: "New page", exact: true }).first(), 1200);
    const basic = t.page.locator(".iw-panel .iw-chips").getByRole("tab", { name: "Basic", exact: true });
    if (await basic.isVisible().catch(() => false)) await t.tap(basic, 900);
    await t.caption("8 · Pages", "Pick a paper: lined, squared, dotted, Cornell, music and more.", 600);
    await t.tap(t.page.locator(".iw-panel .iw-card").nth(2), 1600);
    await t.caption("8 · Pages", "Pages shows every page as a thumbnail.", 400);
    await t.tap(t.pageButton("Pages"), 1500);
    const grip = t.leaf.getByRole("separator", { name: "Resize pages panel" });
    const g = await grip.boundingBox();
    if (g) {
      await t.caption("8 · Pages", "Drag its edge to widen it: thumbnails flow two or three to a row.", 600);
      const x = g.x + g.width / 2, y = g.y + g.height / 2;
      await t.page.mouse.move(x, y);
      await t.page.mouse.down();
      for (let k = 1; k <= 12; k++) { await t.page.mouse.move(x + k * 16, y); await sleep(40); }
      await t.page.mouse.up();
      await sleep(1200);
    }
    await t.caption("8 · Pages", "Tap a ribbon to bookmark a page; it then shows in Contents.", 600);
    await t.tap(t.leaf.locator(".iw-pages").getByRole("button", { name: "Bookmark page 1", exact: true }), 1500);
    await t.tap(t.leaf.locator(".iw-pages").getByRole("tab", { name: "Contents", exact: true }), 2200);
    await t.tap(t.leaf.locator(".iw-pages").getByRole("tab", { name: "Pages", exact: true }), 800);
    await t.page.evaluate(() => localStorage.removeItem("inkweave-pages-width"));
    await t.still("pages");
    await t.tap(t.pageButton("Pages"), 600);
  },

  async views(t) {
    await t.write("Reading mode", 80, 80, 40, { seed: 18 });
    await t.caption("9 · Views", "Reading mode: the pen scrolls instead of writing, for revision.", 400);
    await t.tap(t.pageButton("Reading mode"), 1200);
    await t.pen([{ points: line(400, 600, 400, 300, 30) }], { msPerPoint: 14 });
    await sleep(800);
    await t.tap(t.pageButton("Reading mode"), 900);
    await t.caption("9 · Views", "Full screen hides Obsidian's chrome around the page.", 400);
    await t.tap(t.pageButton("Full screen"), 1800);
    await t.tap(t.pageButton("Full screen"), 1000);
    await t.caption("9 · Views", "More options › Page template changes this page's paper and colour.", 400);
    await t.tap(t.bar.getByRole("button", { name: "More options", exact: true }), 900);
    await t.tap(t.page.getByRole("menuitem", { name: "Page template" }).or(t.page.locator(".iw-panel").getByRole("button", { name: "Page template", exact: true })).first(), 2200);
    await t.page.keyboard.press("Escape");
    await t.caption("9 · Views", "And the Guide walks through every tool, animated.", 400);
    await t.tap(t.pageButton("Guide"), 3000);
    await t.still("views");
    await t.page.evaluate(() => document.querySelectorAll(".iw-guide-close").forEach((b) => b.click()));
  },

  async annotate(t) {
    const handout = "Tutorial demo/Handouts/ECG and pharmacokinetics handout.pdf";
    if (!(await t.page.evaluate((p) => !!app.vault.getAbstractFileByPath(p), handout))) throw new Error(`Copy docs/demo-vault/Tutorial demo into the vault first (${handout} is missing)`);
    await t.caption("10 · PDFs", "Insert › PDF pages from vault: each page of a handout becomes a page to write on.", 300);
    await t.tap(t.pageButton("Insert"), 900);
    await t.tap(t.page.locator(".iw-panel").getByRole("button", { name: "PDF pages from vault", exact: true }), 1200);
    await t.page.keyboard.type("ECG and pharm", { delay: 70 });
    await sleep(700);
    await t.choose(2000);
    for (let k = 0; k < 40 && (await t.canvas("c.doc.pages.length")) < 4; k++) await sleep(250);
    await t.caption("10 · PDFs", "The practice questions: write the working in the box, as on paper.", 300);
    await t.canvas("c.goToPage(3)");
    await sleep(2600); // the glide, then the PDF page paints
    // Page units (1000 across A4): question 1's box starts 35 mm down, question 2's text is at 71 mm.
    const ans = await t.write("300 ÷ 4 = 75 beats/min", 120, 196, 26, { seed: 31, page: 3 });
    await t.caption("10 · PDFs", "The highlighter goes behind the print.", 300);
    await t.tool("highlighter", "Highlighter");
    await t.pen([{ points: line(80, 342, 600, 342, 32) }], { page: 3, msPerPoint: 10 });
    await t.tool("pen", "Pen");
    await t.caption("10 · PDFs", "Notes go in the margin, where the handout leaves room.", 300);
    await t.write("RR = 0.8 s", 715, 176, 18, { seed: 32, page: 3 });
    await t.caption("10 · PDFs", "Lasso the answer and link it to a note: it shows in that note's backlinks.", 300);
    await t.lassoAround(ans, 18, 3);
    await t.tap(t.selButton("Link to note"), 1200);
    await t.page.keyboard.type("ECG basics", { delay: 70 });
    await sleep(800);
    await t.choose(1600);
    await t.caption("10 · PDFs", "Linked: the ink is tinted, and the PDF file itself is never changed.", 2200);
    await t.still("annotate");
  },
};

// Recorded only when asked for: it needs the demo handout in the vault.
const ON_REQUEST = ["annotate"];
const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : Object.keys(SCENES).filter((n) => !ON_REQUEST.includes(n));
for (const n of names) if (!SCENES[n]) throw new Error(`Unknown scene "${n}". Scenes: ${Object.keys(SCENES).join(" ")}`);
mkdirSync(OUT, { recursive: true });
const { browser, page } = await attach();
const t = new Tutor(page, penDevice());
t.restore = [];
// Scenes pick tools and switch Auto-fix; put the pen prefs back exactly as they were.
const prefs = await page.evaluate(() => structuredClone(app.plugins.plugins.inkweave.settings.prefs));
t.restore.push(async () => {
  await page.evaluate(async (p) => {
    app.workspace.getMostRecentLeaf()?.view?.canvas?.setPrefs?.(p);
    await app.plugins.plugins.inkweave.updateSettings({ prefs: p });
  }, prefs);
});
const results = [];
try {
  for (const name of names) {
    await t.notebook();
    const rec = record(name, t.dev);
    await sleep(1200);
    const start = Date.now();
    t.dropped = 0;
    let error;
    try {
      await SCENES[name](t);
      await sleep(800);
    } catch (e) {
      error = e instanceof Error ? e.message.split("\n")[0] : String(e);
      await t.still(`${name}-error`);
    }
    await t.caption("", "");
    const file = await rec.stop();
    results.push({ scene: name, seconds: Math.round((Date.now() - start) / 1000), mb: +(statSync(file).size / 1e6).toFixed(1), strokes: await t.canvas(strokeCount), dropped: t.dropped, error });
    console.log(JSON.stringify(results.at(-1)));
  }
} finally {
  for (const undo of t.restore) await undo();
  await t.cleanUp();
  await browser.close();
}
if (results.some((r) => r.error)) process.exitCode = 1;
