// End-to-end check in the real Obsidian desktop app.
// - Uses a throwaway profile (--user-data-dir) and a fresh vault in the temp
//   folder, so the user's own vaults and settings are never touched.
// - Drives the app over the DevTools protocol with trusted pen input.
// Run: npm run obsidian   (OBSIDIAN_PATH overrides the executable)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { deflateSync } from "node:zlib";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const exe = [process.env.OBSIDIAN_PATH, "C:/Program Files/Obsidian/Obsidian.exe", `${process.env.LOCALAPPDATA}/Programs/Obsidian/Obsidian.exe`, "/Applications/Obsidian.app/Contents/MacOS/Obsidian"].find(
  (p) => p && existsSync(p),
);
if (!exe) throw new Error("Obsidian not found. Set OBSIDIAN_PATH.");
const shots = resolve(process.env.SHOTS ?? "dist/shots");
mkdirSync(shots, { recursive: true });

const root = mkdtempSync(join(tmpdir(), "inkweave-obsidian-"));
const profile = join(root, "profile");
const vault = join(root, "Inkweave Test Vault");
const plugin = join(vault, ".obsidian", "plugins", "inkweave");
mkdirSync(profile, { recursive: true });
mkdirSync(plugin, { recursive: true });
for (const f of ["main.js", "manifest.json", "styles.css"]) copyFileSync(f, join(plugin, f));
writeFileSync(join(vault, ".obsidian", "community-plugins.json"), JSON.stringify(["inkweave"]));
writeFileSync(join(vault, "Power rule.md"), "# Power rule\n\nd/dx xⁿ = n·xⁿ⁻¹\n");
writeFileSync(join(vault, "Calculus practice.md"), "---\ninkweave: notebook\n---\n\n# Calculus practice\n");
// Picture fixtures: a two-page PDF (black box on page 1) and a 4 x 4 red PNG.
function tinyPdf() {
  const stream = (c) => `<< /Length ${c.length} >>\nstream\n${c}\nendstream`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    // Page 1: a heading in Helvetica, a black box, and a link to page 2.
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 8 0 R >> >> /Annots [7 0 R] >>",
    stream("0 0 0 rg 100 500 300 200 re f BT /F1 20 Tf 72 740 Td (The power rule) Tj ET"),
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Contents 6 0 R >>",
    stream("0 0 1 rg 100 100 200 200 re f"),
    "<< /Type /Annot /Subtype /Link /Rect [450 720 560 760] /Border [0 0 0] /Dest [5 0 R /Fit] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at = [];
  objs.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
function tinyPng() {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.from([0, 0, 0, 4, 0, 0, 0, 4, 8, 2, 0, 0, 0]);
  const rows = Buffer.concat(Array.from({ length: 4 }, () => Buffer.from([0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
writeFileSync(join(vault, "worksheet.pdf"), tinyPdf(), "latin1");
writeFileSync(join(vault, "dot.png"), tinyPng());
writeFileSync(join(profile, "obsidian.json"), JSON.stringify({ vaults: { a1b2c3d4e5f6a7b8: { path: vault, ts: Date.now(), open: true } } }));

const port = 9300 + Math.floor(Math.random() * 500);
const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { stdio: "ignore", detached: false });
const errors = [];
const passed = [];
const step = async (name, fn) => {
  await fn();
  passed.push(name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Poll an async condition from Node (waitForFunction does not await async predicates reliably). */
async function until(what, fn, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${what} (last: ${JSON.stringify(last)})`);
}

let browser;
try {
  for (let i = 0; i < 60 && !browser; i++) {
    await sleep(500);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
  }
  assert.ok(browser, "connected to Obsidian");
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html"));
    if (!page) await sleep(500);
  }
  assert.ok(page, "found the vault window");
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.waitForFunction(() => window.app?.workspace?.layoutReady, null, { timeout: 30000 });
  const cdp = await page.context().newCDPSession(page);

  // Trust prompt for a vault that ships community plugins.
  const trust = page.getByRole("button", { name: /Trust author and enable plugins/i });
  if (await trust.isVisible().catch(() => false)) await trust.click();
  await page.evaluate(async () => {
    if (!app.plugins.isEnabled()) await app.plugins.setEnable(true);
    if (!app.plugins.enabledPlugins.has("inkweave")) await app.plugins.enablePluginAndSave("inkweave");
  });
  await page.waitForFunction(() => !!app.plugins.plugins.inkweave);
  // Enabling plugins can leave the Settings dialog open over the workspace.
  await page.evaluate(() => app.setting?.close?.());
  for (let i = 0; i < 3 && (await page.locator(".modal-container").count()); i++) await page.keyboard.press("Escape");
  const version = await page.evaluate(() => /obsidian\/([0-9.]+)/i.exec(navigator.userAgent)?.[1] ?? "unknown");
  console.log(`Obsidian ${version}`);

  const pen = {
    async stroke(points, button = "left") {
      const buttons = button === "right" ? 2 : 1;
      const [x0, y0] = points[0];
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0, y: y0, pointerType: "pen", buttons: 0, button: "none" });
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, pointerType: "pen", button, buttons, clickCount: 1, force: 0.6 });
      for (const [x, y] of points.slice(1)) await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, pointerType: "pen", button, buttons, force: 0.6 });
      const [x1, y1] = points[points.length - 1];
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x1, y: y1, pointerType: "pen", button, buttons: 0, clickCount: 1 });
    },
  };
  const line = (x0, y0, x1, y1, n = 20) => Array.from({ length: n }, (_, i) => [x0 + ((x1 - x0) * i) / (n - 1), y0 + ((y1 - y0) * i) / (n - 1)]);
  const fileText = (path) => page.evaluate((p) => app.vault.adapter.read(p), path);
  const activeType = () => page.evaluate(() => app.workspace.getMostRecentLeaf()?.view.getViewType());
  const activeCanvas = "app.workspace.getMostRecentLeaf().view.canvas";

  await step("a note with `inkweave: notebook` opens in the ink view", async () => {
    await page.evaluate(() => app.workspace.openLinkText("Calculus practice", "", false));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    await page.waitForSelector(".iw-stage-wrap");
  });

  await step("the view overrides only the Obsidian members it means to", async () => {
    const clash = await page.evaluate(() => {
      const view = app.workspace.getMostRecentLeaf().view;
      const intended = new Set(["constructor", "getViewType", "getDisplayText", "getIcon", "onOpen", "onClose", "getViewData", "setViewData", "clear", "save", "onPaneMenu", "setEphemeralState"]);
      const base = new Set();
      for (let p = Object.getPrototypeOf(Object.getPrototypeOf(view)); p; p = Object.getPrototypeOf(p)) Object.getOwnPropertyNames(p).forEach((n) => base.add(n));
      // Fields Obsidian sets on the instance, seen on a plain Markdown view.
      const md = app.workspace.getLeavesOfType("markdown")[0]?.view;
      if (md) Object.keys(md).forEach((n) => base.add(n));
      const ours = [...Object.getOwnPropertyNames(Object.getPrototypeOf(view)), ...Object.keys(view).filter((n) => n.startsWith("iw") || n === "canvas" || n === "plugin")];
      return ours.filter((n) => base.has(n) && !intended.has(n));
    });
    assert.deepEqual(clash, []);
  });

  let stage;
  await step("pen ink is saved into the note as Markdown", async () => {
    stage = await page.locator(".workspace-leaf.mod-active .iw-stage-wrap").boundingBox();
    const x = stage.x + stage.width * 0.3,
      y = stage.y + 160;
    await pen.stroke(line(x, y, x + 220, y + 30));
    await pen.stroke(line(x, y + 50, x + 200, y + 60));
    const count = await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`);
    assert.equal(count, 2, "two strokes in the canvas");
    await until("ink saved", async () => /^[a-z0-9]{10} f /m.test(await fileText("Calculus practice.md")));
    const text = await fileText("Calculus practice.md");
    assert.match(text, /^---\ninkweave: notebook\n---\n\n# Calculus practice\n%% Inkweave/);
    assert.equal(text.split("\n").filter((l) => /^[a-z0-9]{10} [fbh] /.test(l)).length, 2);
  });

  let regionId;
  await step("lasso + Link creates a real [[link]] that Obsidian's graph resolves", async () => {
    await page.locator(".workspace-leaf.mod-active").getByRole("button", { name: "Lasso", exact: true }).click();
    const x = stage.x + stage.width * 0.3,
      y = stage.y + 160;
    const loop = [[x - 30, y - 30], [x + 250, y - 30], [x + 250, y + 45], [x - 30, y + 45], [x - 30, y - 29]];
    const dense = loop.flatMap((p, i) => (i ? line(loop[i - 1][0], loop[i - 1][1], p[0], p[1], 8).slice(1) : [p]));
    await pen.stroke(dense);
    const selected = await page.evaluate(`${activeCanvas}.selection?.ids.length`);
    assert.equal(selected, 1, "lasso selected the first stroke only");
    await page.getByRole("button", { name: "Link to note" }).click();
    // A partial name: the existing note is offered before "Link to new note".
    await page.locator(".prompt-input").fill("power");
    await sleep(200);
    await page.keyboard.press("Enter");
    await until("link saved", async () => (await fileText("Calculus practice.md")).includes("[[Power rule]]"));
    await page.waitForFunction(() => app.metadataCache.resolvedLinks["Calculus practice.md"]?.["Power rule.md"] >= 1, null, { timeout: 8000 });
    regionId = /\^iw-([a-z0-9]+)/.exec(await fileText("Calculus practice.md"))[1];
  });

  await step("the linked excerpt gets an SVG preview embedded beside the link", async () => {
    await until("preview link", async () => /- \[\[Power rule\]\] !\[\[[^\]]+\.svg\]\] \^iw-/.test(await fileText("Calculus practice.md")), 12000);
    const svgPath = /!\[\[([^\]]+\.svg)\]\]/.exec(await fileText("Calculus practice.md"))[1];
    const svg = await fileText(svgPath);
    assert.match(svg, /^<svg [^>]*data-inkweave-region=/);
    assert.match(svg, /<path d="M/);
  });

  await step("Power rule's backlinks include the notebook", async () => {
    const back = await page.evaluate(() => {
      const f = app.vault.getAbstractFileByPath("Power rule.md");
      const bl = app.metadataCache.getBacklinksForFile?.(f);
      return bl ? [...(bl.data?.keys?.() ?? Object.keys(bl.data ?? {}))] : null;
    });
    if (back) assert.ok(back.includes("Calculus practice.md"), `backlinks: ${back}`);
    else {
      const resolved = await page.evaluate(() => app.metadataCache.resolvedLinks["Calculus practice.md"]);
      assert.ok(resolved["Power rule.md"]);
    }
  });

  await step("a block link (#^iw-…) opens the notebook and flashes the excerpt", async () => {
    await page.evaluate(() => app.workspace.openLinkText("Power rule", "", false));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "markdown");
    await page.evaluate((id) => app.workspace.openLinkText(`Calculus practice#^iw-${id}`, "", false), regionId);
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    await page.waitForFunction((c) => !!eval(c)?.renderer.overlay.flash, activeCanvas, { timeout: 5000 });
  });

  await step("a backlink-style text match opens at the same excerpt", async () => {
    await page.evaluate(() => app.workspace.openLinkText("Power rule", "", false));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "markdown");
    await page.evaluate(async () => {
      const f = app.vault.getAbstractFileByPath("Calculus practice.md");
      const text = await app.vault.read(f);
      const at = text.indexOf("[[Power rule]]");
      await app.workspace.getLeaf(false).openFile(f, { eState: { match: { content: text, matches: [[at, at + 14]] } } });
    });
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    await page.waitForFunction((c) => !!eval(c)?.renderer.overlay.flash, activeCanvas, { timeout: 5000 });
  });

  await step("embedding the block shows the handwriting image in Reading view", async () => {
    await page.evaluate(async (id) => {
      await app.vault.create("Summary.md", `# Summary\n\n![[Calculus practice#^iw-${id}]]\n`);
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(app.vault.getAbstractFileByPath("Summary.md"), { state: { mode: "preview" } });
    }, regionId);
    await page.waitForSelector(".markdown-reading-view .internal-embed img[src*='.svg'], .markdown-reading-view .internal-embed .image-embed img", { timeout: 8000 });
    await page.screenshot({ path: `${shots}/obsidian-embed.png` });
  });

  await step("a notebook embedded in a note, or opened as Markdown, shows its pages and never its stroke data", async () => {
    // Embedded whole in Reading view: the page is drawn where the hidden data sits.
    await page.evaluate(async () => {
      await app.vault.create("Lecture summary.md", "# Lecture summary\n\n![[Calculus practice]]\n");
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath("Lecture summary.md"), { state: { mode: "preview" } });
    });
    const pages = page.locator(".workspace-leaf.mod-active .markdown-reading-view .internal-embed .iw-read-pages canvas");
    await pages.first().waitFor({ timeout: 8000 });
    assert.equal(await pages.count(), 1, "one page drawn");
    const inked = (c) => c.evaluate((el) => {
      if (!el.width) return 0;
      const d = el.getContext("2d").getImageData(0, 0, el.width, el.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 110 && d[i + 3] > 200) n++;
      return n;
    });
    const dark = await until("the page painted", () => inked(pages.first()));
    assert.ok(dark > 40, `ink drawn on the page (${dark} dark pixels)`);
    const shown = await page.locator(".workspace-leaf.mod-active .markdown-reading-view").innerText();
    assert.ok(!/inkweave-page|^[a-z0-9]{10} [fbh] /m.test(shown), "no stroke data on show");
    await page.screenshot({ path: `${shots}/obsidian-reading-embed.png` });
    // A tap on the page opens the notebook.
    await pages.first().click();
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    // Opened as Markdown: the data folds into one line, and the editor shows none of it.
    const before = await fileText("Calculus practice.md");
    await page.evaluate(() => app.commands.executeCommandById("inkweave:open-as-markdown"));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "markdown");
    const fold = page.locator(".workspace-leaf.mod-active .cm-content .iw-fold");
    await fold.waitFor({ timeout: 8000 });
    assert.match(await fold.innerText(), /Handwriting: 1 page/);
    assert.ok(!(await page.locator(".workspace-leaf.mod-active .cm-content").innerText()).includes("inkweave-page"), "no stroke data in the editor");
    // The link index above the data reads as a short list: its ink previews (a full-size
    // image per link) belong to the notebook and Reading views, not to the text.
    assert.ok((await page.locator(".workspace-leaf.mod-active .cm-content .cm-line.iw-index-line").count()) >= 1, "the link index lines are marked");
    const previews = await until("the preview embed rendered", () => page.locator(".workspace-leaf.mod-active .cm-content .internal-embed").count());
    const tall = await page.locator(".workspace-leaf.mod-active .cm-content .internal-embed").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => `${e.getAttribute("src")} in .${e.closest(".cm-line")?.className ?? "(no line)"}`));
    assert.equal(tall.length, 0, `no ink preview takes space in Source mode (${tall.length} of ${previews} shown: ${tall.join("; ")})`);
    await page.screenshot({ path: `${shots}/obsidian-source-fold.png` });
    // Its own Reading view draws the page too.
    await page.evaluate(async () => {
      const v = app.workspace.getMostRecentLeaf().view;
      await v.setState({ ...v.getState(), mode: "preview" }, { history: false });
    });
    const own = page.locator(".workspace-leaf.mod-active .markdown-reading-view .iw-read-pages canvas");
    await own.first().waitFor({ timeout: 8000 });
    assert.ok((await until("own page painted", () => inked(own.first()))) > 40);
    await page.screenshot({ path: `${shots}/obsidian-reading-notebook.png` });
    await page.evaluate(async () => {
      const v = app.workspace.getMostRecentLeaf().view;
      await v.setState({ ...v.getState(), mode: "source" }, { history: false });
    });
    await fold.getByRole("button", { name: "Open as notebook" }).click();
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    assert.equal(await fileText("Calculus practice.md"), before, "showing it as Markdown changes nothing in the file");
  });

  await step("Open as Markdown shows the text; the notebook reopens intact", async () => {
    await page.evaluate(() => app.workspace.openLinkText("Calculus practice", "", false));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    const before = await fileText("Calculus practice.md");
    await page.evaluate(() => app.commands.executeCommandById("inkweave:open-as-markdown"));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "markdown");
    await page.evaluate(() => app.workspace.getMostRecentLeaf().detach());
    await page.evaluate(() => app.workspace.openLinkText("Calculus practice", "", false));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    const strokes = await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`);
    assert.equal(strokes, 2);
    assert.equal(await fileText("Calculus practice.md"), before, "opening and closing changes nothing");
  });

  await step("an edit made outside Obsidian's editor reloads into the open view", async () => {
    const text = await fileText("Calculus practice.md");
    const strokeLine = text.split("\n").find((l) => /^[a-z0-9]{10} [fbh] /.test(l) && !text.includes(`@ ${regionId} ${l.split(" ")[0]}`));
    await page.evaluate(([t, l]) => app.vault.adapter.write("Calculus practice.md", t.replace(l + "\n", "")), [text, strokeLine]);
    await page.waitForFunction((c) => eval(c)?.doc.pages[0].strokes.length === 1, activeCanvas, { timeout: 8000 });
  });

  const strokeLines = (t) => t.split("\n").filter((l) => /^[a-z0-9]{10} [fbh] /.test(l));
  // Draw on the visible part of page 1, wherever the view has scrolled to.
  const drawOnce = async (dy) => {
    if ((await page.evaluate(`${activeCanvas}.prefs.tool`)) !== "pen")
      await page.locator(".workspace-leaf.mod-active").getByRole("button", { name: "Pen", exact: true }).click();
    const [x, y] = await page.evaluate(
      ([c, dy, h]) => {
        const r = eval(c).renderer;
        const o = r.docLayout.origins[0],
          v = r.view;
        const mid = (h / 2 - v.y) / v.scale - o.y;
        const py = Math.min(1250, Math.max(150, mid)) + dy;
        return [(o.x + 300) * v.scale + v.x, (o.y + py) * v.scale + v.y];
      },
      [activeCanvas, dy, stage.height],
    );
    await pen.stroke(line(stage.x + x, stage.y + y, stage.x + x + 180, stage.y + y + 20));
  };

  await step("a Sync change arriving while strokes are unsaved keeps both", async () => {
    const before = strokeLines(await fileText("Calculus practice.md")).length;
    await drawOnce(0); // local, still inside the save debounce
    assert.equal(await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`), before + 1, "local stroke drawn");
    const disk = await fileText("Calculus practice.md");
    const l = strokeLines(disk)[0];
    const remote = "zz" + l.slice(2, 10) + l.slice(10); // same ink, new id: "another device"
    await page.evaluate(([t, a, b]) => app.vault.adapter.write("Calculus practice.md", t.replace(a, a + "\n" + b)), [disk, l, remote]);
    await until("merged in the view", async () => (await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`)) === before + 2);
    await until("merged on disk", async () => strokeLines(await fileText("Calculus practice.md")).length === before + 2);
  });

  await step("a Sync change during a long stroke (past the autosave) loses nothing", async () => {
    const disk = await fileText("Calculus practice.md");
    const before = strokeLines(disk).length;
    await drawOnce(40); // unsaved: its 2 s autosave will fire mid-way through the next stroke
    // Draw a second stroke and hold the pen down while "Sync" writes.
    if ((await page.evaluate(`${activeCanvas}.prefs.tool`)) !== "pen") throw new Error("pen expected");
    const [x, y] = await page.evaluate(([c, h]) => {
      const r = eval(c).renderer, o = r.docLayout.origins[0], v = r.view;
      const py = Math.min(1250, Math.max(150, (h / 2 - v.y) / v.scale - o.y)) + 140;
      return [(o.x + 300) * v.scale + v.x, (o.y + py) * v.scale + v.y];
    }, [activeCanvas, stage.height]);
    const at = (dx) => ({ x: stage.x + x + dx, y: stage.y + y, pointerType: "pen", force: 0.6 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at(0), buttons: 0, button: "none" });
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at(0), button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i < 10; i++) await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at(i * 8), button: "left", buttons: 1 });
    const saved = await fileText("Calculus practice.md");
    const l = strokeLines(saved)[0];
    await page.evaluate(([t, a, b]) => app.vault.adapter.write("Calculus practice.md", t.replace(a, a + "\n" + b)), [saved, l, "yy" + l.slice(2)]);
    await sleep(2600); // longer than Obsidian's 2 s save debounce
    for (let i = 10; i < 20; i++) await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at(i * 8), button: "left", buttons: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at(160), button: "left", buttons: 0, clickCount: 1 });
    // Ours (2) + theirs (1), and nothing already saved goes missing.
    await until("all ink on disk", async () => strokeLines(await fileText("Calculus practice.md")).length === before + 3);
    assert.equal(await page.evaluate(`${activeCanvas}.doc.pages.reduce((n, p) => n + p.strokes.length, 0)`), before + 3);
  });

  await step("a damaged notebook is read-only, and editable again once fixed", async () => {
    const good = await fileText("Calculus practice.md");
    await page.evaluate((t) => app.vault.adapter.write("Calculus practice.md", t.replace("```inkweave-page", "```inkweave-page\nnot a page")), good);
    await until("read-only banner", () => page.evaluate(`${activeCanvas}.readOnly`));
    const shown = await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`);
    await page.evaluate(`${activeCanvas}.undo()`);
    assert.equal(await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`), shown, "undo is blocked while read-only");
    await page.evaluate((t) => app.vault.adapter.write("Calculus practice.md", t), good);
    await until("editable again", async () => (await page.evaluate(`${activeCanvas}.readOnly`)) === false);
    assert.equal(await fileText("Calculus practice.md"), good, "the damaged file was never overwritten");
  });

  await step("closing the tab right after drawing still saves the stroke", async () => {
    const before = strokeLines(await fileText("Calculus practice.md")).length;
    await drawOnce(80);
    await page.evaluate(() => app.workspace.getMostRecentLeaf().detach());
    await until("stroke on disk", async () => strokeLines(await fileText("Calculus practice.md")).length === before + 1);
    await page.evaluate(() => app.workspace.openLinkText("Calculus practice", "", false));
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
    await page.waitForSelector(".workspace-leaf.mod-active .iw-stage-wrap");
    stage = await page.locator(".workspace-leaf.mod-active .iw-stage-wrap").boundingBox();
  });

  await step("a vault PDF becomes pages drawn by Obsidian's pdf.js; a vault picture sits on a page; renames follow", async () => {
    const leaf = page.locator(".workspace-leaf.mod-active");
    const pick = async (menu, query) => {
      await leaf.getByRole("button", { name: "Insert", exact: true }).click();
      await page.getByRole("button", { name: menu, exact: true }).click();
      await page.locator(".prompt-input").fill(query);
      await sleep(200);
      await page.keyboard.press("Enter");
    };
    const before = await page.evaluate(`${activeCanvas}.doc.pages.length`);
    await pick("PDF pages from vault", "worksheet");
    await until("two PDF pages", async () => (await page.evaluate(`${activeCanvas}.doc.pages.length`)) === before + 2);
    const pdfSrc = await page.evaluate(`${activeCanvas}.doc.pages.flatMap((p) => p.items ?? [])[0].src`);
    assert.equal(pdfSrc, "worksheet.pdf#page=1");
    // pdf.js rendered page 1: its black box shows in the bitmap.
    const ink = await until("PDF page rendered", () =>
      page.evaluate((src) => {
        const pic = app.workspace.getMostRecentLeaf().view.canvas.pictures.get(src);
        if (typeof pic === "string") return false;
        const d = pic.getContext("2d").getImageData(pic.width / 2 - 100, pic.height * 0.3, 1, 1).data;
        return { width: pic.width, rgb: [d[0], d[1], d[2]] };
      }, pdfSrc),
    15000);
    assert.equal(ink.width, 1800);
    assert.ok(ink.rgb.every((v) => v < 40), `PDF box drawn: ${ink.rgb}`);
    // pdf.js text and links reach the engine, placed on the notebook page:
    // "The power rule" at x 72, baseline 740 (of 792), 20 pt Helvetica; a link to page 2.
    const i = await page.evaluate((src) => app.workspace.getMostRecentLeaf().view.canvas.doc.pages.findIndex((p) => p.items?.[0]?.src === src), pdfSrc);
    const text = await until("PDF text layer", () =>
      page.evaluate((i) => app.workspace.getMostRecentLeaf().view.canvas.textOn(i) ?? false, i),
    10000);
    const [run] = text.layer.runs;
    assert.equal(run.text, "The power rule");
    const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} vs ${b}`);
    near(run.x, 117.6, 2, "run x");
    near(run.y + run.h * (0.85 / 1.1), (52 / 792) * 1294.1, 3, "run baseline");
    near(run.w, 217.9, 4, "run width");
    assert.equal(text.layer.links[0]?.page, 2);
    near(text.layer.links[0].x, 735.3, 2, "link x");
    await page.keyboard.press("Escape");
    await pick("Picture from vault", "dot");
    await until("picture placed", () => page.evaluate(`${activeCanvas}.doc.pages.some((p) => (p.items ?? []).some((i) => i.src === "dot.png"))`));
    await until("saved with link lines", async () => /^- attachment \[\[dot\.png\]\] \^iw-/m.test(await fileText("Calculus practice.md")));
    // The metadata cache re-indexes after the save, a moment later: wait for it.
    const links = () => page.evaluate(() => Object.keys(app.metadataCache.resolvedLinks["Calculus practice.md"] ?? {}));
    const resolved = await until("Obsidian indexes the links", async () => {
      const r = await links();
      return r.includes("worksheet.pdf") && r.includes("dot.png") && r;
    }, 10000).catch(async () => links());
    assert.ok(resolved.includes("worksheet.pdf") && resolved.includes("dot.png"), `Obsidian sees the files: ${resolved}`);
    await page.screenshot({ path: `${shots}/obsidian-pictures.png` });
    // Without "Automatically update internal links", Obsidian asks first, and
    // renameFile waits on that dialog: start it, then answer like a user.
    await page.evaluate(() => void app.fileManager.renameFile(app.vault.getAbstractFileByPath("worksheet.pdf"), "sheets.pdf"));
    const update = page.locator(".modal-container").getByRole("button", { name: "Just once" });
    await update.waitFor({ timeout: 3000 }).then(() => update.click(), () => undefined);
    await until("link updated on rename", async () => (await fileText("Calculus practice.md")).includes("[[sheets.pdf#page=1]]"));
    await until("view follows the rename", () => page.evaluate(`${activeCanvas}.doc.pages.some((p) => (p.items ?? []).some((i) => i.src === "sheets.pdf#page=2"))`));
  });

  await step("an image from this device is saved to the vault's attachments and placed on the page", async () => {
    const leaf = page.locator(".workspace-leaf.mod-active");
    await page.keyboard.press("Escape");
    await leaf.getByRole("button", { name: "Insert", exact: true }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Image from this device", exact: true }).click();
    await (await chooser).setFiles({ name: "board photo.png", mimeType: "image/png", buffer: readFileSync(join(vault, "dot.png")) });
    const src = await until("device picture placed", () =>
      page.evaluate(`${activeCanvas}.doc.pages.flatMap((p) => p.items ?? []).map((i) => i.src).find((s) => /board photo/.test(s)) ?? false`),
    10000);
    assert.ok(existsSync(join(vault, src)), `saved in the vault as ${src}`);
    assert.deepEqual(readFileSync(join(vault, src)), readFileSync(join(vault, "dot.png")), "same bytes as the chosen file");
    await until("saved with a link line", async () => (await fileText("Calculus practice.md")).includes(`[[${src}]]`));
  });

  await step("templates live in the vault: import a picture as one, apply it, save a page, delete it", async () => {
    const leaf = page.locator(".workspace-leaf.mod-active");
    await page.keyboard.press("Escape");
    await page.evaluate(`${activeCanvas}.goToPage(0)`);
    await sleep(600);
    // The page's template lives in ⋮ (Inkweave's own: scope to "Page tools", not Obsidian's view menu).
    await leaf.getByRole("toolbar", { name: "Page tools" }).getByRole("button", { name: "More options", exact: true }).click();
    const panel = page.locator(".iw-panel");
    await panel.getByRole("button", { name: "Page template", exact: true }).click();
    await panel.getByRole("tab", { name: "My templates" }).click();
    const chooser = page.waitForEvent("filechooser");
    await panel.getByRole("button", { name: "Import PDF or image", exact: true }).click();
    await (await chooser).setFiles({ name: "grid sheet.png", mimeType: "image/png", buffer: readFileSync(join(vault, "dot.png")) });
    await panel.getByRole("button", { name: "grid sheet", exact: true }).waitFor({ timeout: 10000 });
    assert.ok(existsSync(join(vault, "Inkweave templates", "grid sheet.png")), "the picture is kept in the templates folder");
    assert.match(await fileText("Inkweave templates/grid sheet.md"), /inkweave: notebook[\s\S]*grid sheet\.png/, "the template is a one-page notebook linking it");
    await panel.getByRole("button", { name: "grid sheet", exact: true }).click();
    const back = await page.evaluate(`${activeCanvas}.doc.pages[${activeCanvas}.currentPage()].items.filter((i) => i.locked).map((i) => i.src)`);
    assert.equal(back.length, 1, "one locked background");
    assert.match(back[0], /grid sheet\.png$/, "linked from the notebook");
    // Later steps look at this page's paper: put it back (one undo step).
    await page.evaluate(`${activeCanvas}.undo()`);
    assert.equal(await page.evaluate(`${activeCanvas}.doc.pages[0].items?.some((i) => i.locked) ?? false`), false, "undo removes it");
    await panel.getByRole("textbox", { name: "Template name" }).fill("Saved page");
    await panel.getByRole("button", { name: "Save this page as a template", exact: true }).click();
    await panel.getByRole("button", { name: "Saved page", exact: true }).waitFor({ timeout: 10000 });
    assert.ok(existsSync(join(vault, "Inkweave templates", "Saved page.md")));
    await panel.getByRole("button", { name: "Delete template Saved page", exact: true }).click();
    await until("template trashed", () => !existsSync(join(vault, "Inkweave templates", "Saved page.md")));
    await page.keyboard.press("Escape");
  });

  await step("maths on a page is typeset by Obsidian's own MathJax and saved as a maths line", async () => {
    await page.keyboard.press("Escape");
    await page.evaluate(`(() => {
      const c = ${activeCanvas};
      c.goToPage(0);
      const [p, ...rest] = c.doc.pages;
      const item = { id: "mthobsidian", src: "$\\\\frac{dy}{dx} = \\\\int_0^x f(t)\\\\,dt", x: 120, y: 640, w: 380, h: 110 };
      c.setDoc({ ...c.doc, pages: [{ ...p, items: [...(p.items ?? []), item] }, ...rest] });
    })()`);
    await until("MathJax typeset the maths", () => page.evaluate(() => !!document.querySelector(".workspace-leaf.mod-active .iw-math mjx-container")), 10000);
    const fits = await page.evaluate(() => {
      const box = document.querySelector(".workspace-leaf.mod-active .iw-math").getBoundingClientRect();
      const body = document.querySelector(".workspace-leaf.mod-active .iw-math-body").getBoundingClientRect();
      return body.width > 0 && body.left >= box.left - 1 && body.right <= box.right + 1 && body.top >= box.top - 1 && body.bottom <= box.bottom + 1;
    });
    assert.ok(fits, "the typeset maths fits its box");
    const data = await page.evaluate("app.workspace.getMostRecentLeaf().view.getViewData()");
    assert.match(data, /^- math \$\\frac\{dy\}\{dx\} = \\int_0\^x f\(t\)\\,dt\$ \^iw-mthobsidian$/m);
    await page.screenshot({ path: `${shots}/obsidian-maths.png` });
    // Embedded in another note, the page shows the maths typeset too, not its LaTeX.
    const path = await page.evaluate(() => app.workspace.getActiveFile().path);
    await until("the maths line saved", async () => /^- math \$/m.test(await fileText(path)));
    await page.evaluate(async (path) => {
      const name = path.replace(/\.md$/, "");
      await app.vault.create("Maths summary.md", `# Maths summary\n\n![[${name}]]\n`);
      await app.workspace.getLeaf("tab").openFile(app.vault.getAbstractFileByPath("Maths summary.md"), { state: { mode: "preview" } });
    }, path);
    await until("the embedded page typeset its maths", () => page.evaluate(() => !!document.querySelector(".workspace-leaf.mod-active .iw-read-pages .iw-math mjx-container")), 10000);
    // The index lines above the pages shrink to the links to notes; maths and attachments are on the pages.
    const reading = await page.locator(".workspace-leaf.mod-active .markdown-reading-view").innerText();
    assert.ok(!/\battachment\b/.test(reading), "attachment index lines are not shown");
    assert.ok(await page.locator(".workspace-leaf.mod-active .iw-read-index li:not(.iw-read-hidden)").count() >= 1, "the link to Power rule stays");
    await page.locator(".workspace-leaf.mod-active .iw-read-page").first().screenshot({ path: `${shots}/obsidian-reading-maths.png` });
    await page.evaluate(() => app.workspace.getMostRecentLeaf().detach());
    await page.waitForFunction(() => app.workspace.getMostRecentLeaf()?.view.getViewType() === "inkweave-notebook");
  });

  await step("the note's text is edited in place: an inserted equation is undone, changed, moved to the page or deleted, and the file follows", async () => {
    const leaf = page.locator(".workspace-leaf.mod-active");
    const path = await page.evaluate(() => app.workspace.getActiveFile().path);
    const before = await fileText(path);
    const head = (t) => t.split("%% Inkweave")[0];
    const blocks = leaf.locator(".iw-note-block");
    const count = await blocks.count();
    const card = leaf.locator(".iw-dialog");
    const press = (name) => card.getByRole("button", { name, exact: true }).click();
    const insert = () => page.evaluate(`${activeCanvas}.addToNote("$$\\n\\\\frac{dy}{dx} = 2x\\n$$")`);
    const strokes = () => page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`);
    const ink = await strokes();
    await insert();
    await until("the equation saved in the note's Markdown", async () => head(await fileText(path)).includes("$$\n\\frac{dy}{dx} = 2x\n$$"));
    assert.equal(await blocks.count(), count + 1);
    await until("the note's maths typeset", () => blocks.last().locator("mjx-container").count());
    await page.screenshot({ path: `${shots}/obsidian-note-text.png` });
    await leaf.getByRole("toolbar", { name: "Ink tools" }).getByRole("button", { name: "Undo", exact: true }).click();
    await until("undo took it out of the file", async () => head(await fileText(path)) === head(before));
    assert.equal(await strokes(), ink, "undo left the ink alone");
    await insert();
    await blocks.last().locator(".iw-note-md").click();
    await card.getByLabel("Note text (editable)").fill("\\frac{dy}{dx} = 3x^2");
    await page.screenshot({ path: `${shots}/obsidian-note-edit.png` });
    await press("Save");
    await until("the change saved", async () => head(await fileText(path)).includes("\\frac{dy}{dx} = 3x^2"));
    assert.ok(!head(await fileText(path)).includes("= 2x"), "the old equation is gone");
    await blocks.last().locator(".iw-note-md").click();
    await press("Move to page");
    await until("the maths moved to a page line", async () => {
      const t = await fileText(path);
      return head(t) === head(before) && /^- math \$\\frac\{dy\}\{dx\} = 3x\^2\$/m.test(t);
    });
    await page.evaluate(`${activeCanvas}.undo()`);
    await until("one undo brings it back to the text", async () => {
      const t = await fileText(path);
      return head(t).includes("= 3x^2") && !/^- math .*3x\^2/m.test(t);
    });
    await blocks.last().getByRole("button", { name: "Edit note text", exact: true }).click();
    await press("Delete");
    await until("deleted from the file", async () => head(await fileText(path)) === head(before));
  });

  await step("on a tablet, Obsidian's button styles don't leak into Inkweave's (colour dots stay round, page thumbnails don't cover their delete buttons)", async () => {
    // Obsidian styles every <button>: a background and shadow, and on tablets
    // 4px 20px padding (".is-tablet button:not(.clickable-icon)"). Desktop
    // Obsidian ships the same app.css, so turn the tablet classes on here.
    // Scoped to the editor: the view header has its own "More options".
    const leaf = page.locator(".workspace-leaf.mod-active .iw-editor");
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.body.classList.add("is-mobile", "is-tablet"));
    const leaks = () =>
      page.evaluate(() => {
        const plain = document.body.appendChild(document.createElement("button"));
        const obsidian = getComputedStyle(plain);
        const ref = { pad: obsidian.paddingLeft, bg: obsidian.backgroundColor, shadow: obsidian.boxShadow };
        plain.remove();
        const out = [];
        for (const b of document.querySelectorAll(".workspace-leaf.mod-active .iw-editor button")) {
          if (!b.getClientRects().length) continue;
          const c = getComputedStyle(b);
          const name = b.className + " " + (b.textContent ?? "").trim().slice(0, 20);
          if (c.paddingLeft === ref.pad && ref.pad !== "0px") out.push(`${name}: padding ${c.paddingLeft}`);
          if (c.backgroundColor === ref.bg && ref.bg !== "rgba(0, 0, 0, 0)") out.push(`${name}: background ${c.backgroundColor}`);
          if (c.boxShadow === ref.shadow && ref.shadow !== "none") out.push(`${name}: shadow`);
          // Obsidian also fixes every button's height (44px on tablets): a
          // taller child spills out and covers whatever sits below it.
          const r = b.getBoundingClientRect();
          // (Pen art leaves its card on purpose: the strip clips it.)
          for (const k of b.querySelectorAll("canvas, img")) {
            const q = k.getBoundingClientRect();
            if (q.top < r.top - 1 || q.bottom > r.bottom + 1) out.push(`${name}: ${k.tagName} spills out (${Math.round(q.height)} > ${Math.round(r.height)})`);
          }
          const box = b.closest(".iw-pages-list")?.getBoundingClientRect();
          if (box && (r.top < box.top || r.bottom > box.bottom)) continue; // scrolled out of the list
          const strip = b.closest(".iw-palette-pages, .iw-chips")?.getBoundingClientRect();
          if (strip && (r.left < strip.left || r.right > strip.right)) continue; // a colour page or template category scrolled out of its strip
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (hit && !b.contains(hit) && !hit.closest(".iw-panel, .iw-tip")) out.push(`${name}: covered by ${hit.tagName}.${hit.className}`);
        }
        return out;
      });
    const found = new Set(await leaks());
    // then: a row inside the card just opened (New page, Page template), checked and shot too.
    const open = async (name, then) => {
      await leaf.getByRole("button", { name, exact: true }).click();
      await sleep(150);
      if (then) {
        await page.locator(".iw-panel").getByRole("button", { name: then, exact: true }).click();
        await sleep(200);
      }
      for (const l of await leaks()) found.add(`[${then ?? name}] ${l}`);
      if (then) await page.screenshot({ path: `${shots}/obsidian-tablet-${then.replace(" ", "-").toLowerCase()}.png` });
      await page.keyboard.press("Escape");
    };
    for (const tool of ["Highlighter", "Eraser", "Lasso", "Change style", "Laser pointer", "Pen"]) {
      await leaf.getByRole("button", { name: tool, exact: true }).click();
      await open(tool); // tapping the active tool opens its card
    }
    for (const name of ["Insert", "More options", "Edit toolbar"]) await open(name);
    await open("Insert", "New page");
    await open("More options", "Page template");
    await open("More options", "Edit toolbar");
    // The pages panel stays open (it is a sidebar, not a card): add a page
    // and delete it again with real clicks, which fail if anything covers them.
    await leaf.getByRole("button", { name: "Pages", exact: true }).click();
    const panel = page.locator(".workspace-leaf.mod-active .iw-pages");
    await panel.waitFor();
    for (const l of await leaks()) found.add(`[Pages] ${l}`);
    await panel.getByRole("tab", { name: "Contents" }).click();
    await sleep(150);
    for (const l of await leaks()) found.add(`[Contents] ${l}`);
    await panel.getByRole("tab", { name: "Pages" }).click();
    const count = () => page.evaluate(`${activeCanvas}.doc.pages.length`);
    const before = await count();
    // One way to add a page: Insert › New page, then "same again" (the paper in view).
    await leaf.getByRole("button", { name: "Insert", exact: true }).click();
    await page.locator(".iw-panel").getByRole("button", { name: "New page", exact: true }).click();
    // The gallery reopens on the last tab used (My templates, after the step above): pick a paper tab.
    await page.locator(".iw-panel .iw-chips").getByRole("tab", { name: "Basic", exact: true }).click();
    await page.locator(".iw-panel .iw-card").first().click();
    await sleep(600);
    assert.equal(await count(), before + 1, "Insert › New page adds a page");
    // Each thumbnail has a ⋮ menu (bookmark, move, duplicate, delete); its rows must not be covered.
    await panel.getByRole("button", { name: `Page ${before + 1} options`, exact: true }).click({ timeout: 3000 });
    const menu = panel.getByRole("menu", { name: `Page ${before + 1}` });
    await menu.getByRole("menuitem", { name: `Bookmark page ${before + 1}`, exact: true }).click({ timeout: 3000 });
    await panel.getByRole("button", { name: `Bookmark on page ${before + 1}: Page ${before + 1}`, exact: true }).click({ timeout: 3000 });
    assert.equal(await panel.locator(".iw-mark.is-on").count(), 0, "a tap on the ribbon takes the bookmark off");
    // The ribbon stays, empty; a tap fills it again, another empties it.
    await panel.getByRole("button", { name: `Bookmark page ${before + 1}`, exact: true }).click({ timeout: 3000 });
    assert.equal(await panel.locator(".iw-mark.is-on").count(), 1, "a tap on the empty ribbon bookmarks the page");
    await panel.getByRole("button", { name: `Bookmark on page ${before + 1}: Page ${before + 1}`, exact: true }).click({ timeout: 3000 });
    assert.equal(await panel.locator(".iw-mark.is-on").count(), 0);
    await panel.getByRole("button", { name: `Page ${before + 1} options`, exact: true }).click({ timeout: 3000 });
    for (const l of await leaks()) found.add(`[Page menu] ${l}`);
    await menu.getByRole("menuitem", { name: `Delete page ${before + 1}`, exact: true }).click({ timeout: 3000 });
    assert.equal(await count(), before, "Delete page removes it");
    await page.screenshot({ path: `${shots}/obsidian-tablet-toolbar.png` });
    await panel.getByRole("button", { name: "Close pages" }).click();
    await page.evaluate(() => document.body.classList.remove("is-mobile", "is-tablet"));
    assert.deepEqual([...found], [], "Inkweave buttons keep their own look");
  });

  await step("opening the left sidebar narrows the view: the page refits, and fits back when it closes", async () => {
    await page.evaluate(`${activeCanvas}.goToPage(0)`);
    const fit = () =>
      page.evaluate(`(() => { const r = ${activeCanvas}.renderer, w = r.docLayout.width * r.view.scale; return { left: r.view.x, right: r.view.x + w, width: r.width, scale: r.view.scale }; })()`);
    await page.evaluate(() => app.workspace.leftSplit.collapse());
    await sleep(600);
    const wide = await fit();
    await page.evaluate(() => app.workspace.leftSplit.expand());
    await sleep(800);
    const narrow = await fit();
    await page.screenshot({ path: `${shots}/obsidian-sidebar-open.png` });
    assert.ok(narrow.width < wide.width, `the sidebar takes room: ${narrow.width} < ${wide.width}`);
    assert.ok(narrow.left >= -1 && narrow.right <= narrow.width + 1, `the page fits beside the sidebar: ${JSON.stringify(narrow)}`);
    await page.evaluate(() => app.workspace.leftSplit.collapse());
    await sleep(800);
    const back = await fit();
    assert.ok(Math.abs(back.scale - wide.scale) < 0.01 && Math.abs(back.left - wide.left) < 3, `fits back: ${JSON.stringify(back)} vs ${JSON.stringify(wide)}`);
  });

  await step("dark theme renders dark paper", async () => {
    // Earlier steps may leave a (white) PDF page in view: look at the first page.
    await page.evaluate(`${activeCanvas}.goToPage(0)`);
    await page.evaluate(() => app.changeTheme?.("obsidian") ?? document.body.classList.replace("theme-light", "theme-dark"));
    await sleep(400);
    await page.screenshot({ path: `${shots}/obsidian-dark.png` });
    const paper = await page.evaluate(() => {
      const c = document.querySelector(".workspace-leaf.mod-active .iw-paper");
      const d = c.getContext("2d").getImageData(c.width / 2, c.height * 0.7, 1, 1).data;
      return [d[0], d[1], d[2]];
    });
    assert.ok(paper.every((v) => v < 100), `paper ${paper}`);
    await page.evaluate(() => app.changeTheme?.("moonstone"));
    await sleep(300);
    await page.screenshot({ path: `${shots}/obsidian-light.png` });
  });

  await step("a notebook Obsidian indexes before its tab has finished opening still ends in the ink view", async () => {
    // A tablet is slow enough for this; here the Markdown view is made slow,
    // before it knows its file and then while it loads it.
    for (const method of ["setState", "onLoadFile"]) {
      await page.evaluate(async (method) => {
        const md = await app.vault.create(`Slow plain ${method}.md`, "Plain\n");
        const leaf = app.workspace.getLeaf("tab");
        await leaf.openFile(md);
        const proto = Object.getPrototypeOf(leaf.view);
        const own = Object.hasOwn(proto, method);
        const original = proto[method];
        const path = `Slow notebook ${method}.md`;
        let indexed = false;
        const ref = app.metadataCache.on("changed", (f) => void (indexed ||= f.path === path));
        proto[method] = async function (...args) {
          for (let i = 0; i < 100 && !indexed; i++) await new Promise((r) => setTimeout(r, 50));
          await new Promise((r) => setTimeout(r, 100));
          return original.apply(this, args);
        };
        try {
          const file = await app.vault.create(path, "---\ninkweave: notebook\n---\n");
          await app.workspace.getLeaf("tab").openFile(file);
          if (!indexed) throw new Error("the file was never indexed");
        } finally {
          if (own) proto[method] = original;
          else delete proto[method];
          app.metadataCache.offref(ref);
        }
      }, method);
      await until(`the ink view (slow ${method})`, async () => (await activeType()) === "inkweave-notebook", 4000);
      await page.evaluate(() => app.workspace.getMostRecentLeaf().detach());
    }
  });

  await step("an agent works on a notebook that is open: ink, a link, a picture and a PDF page all show, and the graph sees them", async () => {
    const agent = new Client({ name: "obsidian-check", version: "1" });
    await agent.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/inkweave-mcp.mjs", vault], stderr: "ignore" }));
    const call = async (name, args) => {
      const r = await agent.callTool({ name, arguments: { path: "Agent page.md", ...args } });
      assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
      return JSON.parse(r.content[0].text);
    };
    try {
      await call("create_notebook", { paper: "grid" });
      await until("Obsidian sees the new notebook", () => page.evaluate(() => !!app.vault.getAbstractFileByPath("Agent page.md")));
      await page.evaluate(() => app.workspace.openLinkText("Agent page", "", false));
      await until("it opens in the ink view", () => page.evaluate(() => app.workspace.getMostRecentLeaf()?.view.file?.path === "Agent page.md" && !!app.workspace.getMostRecentLeaf().view.canvas?.doc));
      // Every change from here lands under the open view.
      const { bounds } = await call("write_handwriting", { page: 1, text: "power", x: 100, y: 100, size: 40 });
      const { link, preview } = await call("link_ink", { page: 1, area: bounds, target: "Power rule" });
      await call("place_picture", { page: 1, file: "dot.png", x: 100, y: 300, w: 200 });
      await call("add_pdf_pages", { pdf: "sheets.pdf", last: 1 });
      const shown = await until("the open view follows", () =>
        page.evaluate(() => {
          const { doc, pictures } = app.workspace.getMostRecentLeaf().view.canvas;
          if (doc.pages.length !== 2 || !doc.pages[0].strokes.length) return false;
          const src = doc.pages[0].items?.[0]?.src;
          return { regions: doc.pages[0].regions.map((r) => r.id), picture: src === "dot.png" && typeof pictures.get(src) !== "string" };
        }),
      );
      assert.deepEqual(shown.regions, [link]);
      await until("the picture is drawn", () => page.evaluate(() => typeof app.workspace.getMostRecentLeaf().view.canvas.pictures.get("dot.png") !== "string"));
      await page.screenshot({ path: `${shots}/obsidian-agent.png` });
      await page.evaluate(`${activeCanvas}.goToPage(1)`);
      await until("the PDF page is drawn", () => page.evaluate(() => typeof app.workspace.getMostRecentLeaf().view.canvas.pictures.get("sheets.pdf#page=1") !== "string"), 15000);
      await until("the graph has the link, the picture, the PDF and the preview", () =>
        page.evaluate((preview) => {
          const to = Object.keys(app.metadataCache.resolvedLinks["Agent page.md"] ?? {});
          return ["Power rule.md", "dot.png", "sheets.pdf", preview].every((f) => to.includes(f));
        }, preview),
      10000);
      // The person's next stroke is saved on top of the agent's work, not over it.
      await page.evaluate(`${activeCanvas}.goToPage(0)`);
      const penTool = page.locator(".workspace-leaf.mod-active").getByRole("button", { name: "Pen", exact: true });
      if ((await penTool.getAttribute("aria-pressed")) !== "true") await penTool.click();
      await page.keyboard.press("Escape");
      const before = await page.evaluate(`${activeCanvas}.doc.pages[0].strokes.length`);
      const box = await page.locator(".workspace-leaf.mod-active .iw-stage").boundingBox();
      await pen.stroke(line(box.x + box.width * 0.4, box.y + box.height * 0.6, box.x + box.width * 0.6, box.y + box.height * 0.65));
      await until("the stroke is saved", async () => (await call("read_notebook", {})).pages[0].strokes === before + 1, 8000);
      assert.match(await fileText("Agent page.md"), new RegExp(`- \\[\\[Power rule\\]\\] !\\[\\[.*\\]\\] \\^iw-${link}`));
    } finally {
      await agent.close();
    }
  });

  assert.deepEqual(errors, [], "no console errors");
  console.log(`Obsidian checks passed (${passed.length}):\n- ${passed.join("\n- ")}`);
} catch (e) {
  await browser?.contexts()[0]?.pages().find((p) => p.url().includes("index.html"))?.screenshot({ path: `${shots}/obsidian-failure.png` }).catch(() => undefined);
  console.error(`Passed before failure: ${passed.join("; ")}`);
  if (errors.length) console.error(errors.join("\n"));
  throw e;
} finally {
  await browser?.close().catch(() => undefined);
  child.kill();
  await sleep(1500);
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    console.warn(`Could not remove ${root}`);
  }
}
