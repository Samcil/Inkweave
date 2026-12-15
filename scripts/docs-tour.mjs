// Record the documentation tour on desktop Obsidian: Inkweave alongside the
// graph, Reading and Source views, Tasks, Bases, Dataview, Calendar, PDFs,
// Excalidraw and Spaced Repetition, using the demo vault (docs/demo-vault).
//
//   npm run build && node scripts/docs-tour.mjs [scene …]
//     -> dist/tour/<scene>.mp4 and <scene>.png
//   Scenes: graph links reading tasks daily pdf excalidraw flashcards
//
// Runs real Obsidian with a throwaway profile and vault (the user's own vaults
// are never opened). If Obsidian has downloaded a newer app version
// (%APPDATA%/obsidian/obsidian-*.asar), a copy of it goes into the throwaway
// profile, so the tour shows the version people use (Bases needs 1.9).
// Plugins come from docs/demo-vault/plugins.lock.json via demo-vault.mjs.
// Needs ffmpeg: FFMPEG_PATH, the winget Gyan.FFmpeg package, or PATH.
import { chromium } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "dist/tour");
const W = 1280, H = 800, FPS = 25;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findObsidian() {
  const exe = [process.env.OBSIDIAN_PATH, "C:/Program Files/Obsidian/Obsidian.exe", `${process.env.LOCALAPPDATA}/Programs/Obsidian/Obsidian.exe`,
    "/Applications/Obsidian.app/Contents/MacOS/Obsidian", "/usr/bin/obsidian"].find((p) => p && existsSync(p));
  if (!exe) throw new Error("Obsidian not found. Set OBSIDIAN_PATH.");
  return exe;
}

function findFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const winget = join(process.env.LOCALAPPDATA ?? "", "Microsoft/WinGet/Packages");
  if (existsSync(winget))
    for (const pkg of readdirSync(winget).filter((d) => d.startsWith("Gyan.FFmpeg")))
      for (const build of readdirSync(join(winget, pkg))) {
        const exe = join(winget, pkg, build, "bin/ffmpeg.exe");
        if (existsSync(exe)) return exe;
      }
  return "ffmpeg";
}

/** Obsidian with a throwaway profile and the demo vault; returns the page and a close(). */
async function launch() {
  const temp = mkdtempSync(join(tmpdir(), "inkweave-tour-"));
  const profile = join(temp, "profile"), vault = join(temp, "Demo vault");
  mkdirSync(join(vault, ".obsidian/plugins/inkweave"), { recursive: true });
  mkdirSync(profile, { recursive: true });
  const appDir = join(process.env.APPDATA ?? "", "obsidian");
  const asar = existsSync(appDir) ? readdirSync(appDir).filter((f) => /^obsidian-[\d.]+\.asar$/.test(f)).sort().pop() : undefined;
  if (asar) copyFileSync(join(appDir, asar), join(profile, asar));
  for (const f of ["main.js", "manifest.json", "styles.css"]) copyFileSync(join(root, f), join(vault, ".obsidian/plugins/inkweave", f));
  writeFileSync(join(vault, ".obsidian/community-plugins.json"), JSON.stringify(["inkweave"]));
  execFileSync(process.execPath, [join(root, "scripts/demo-vault.mjs"), vault, ...(process.env.TOUR_OFFLINE ? ["--no-download"] : [])], { stdio: "ignore" });
  const ids = JSON.parse(readFileSync(join(vault, ".obsidian/community-plugins.json"), "utf8"));
  writeFileSync(join(profile, "obsidian.json"), JSON.stringify({ vaults: { a1b2c3d4e5f6a7b8: { path: vault, ts: Date.now(), open: true } } }));
  const port = 9300 + Math.floor(Math.random() * 500);
  const child = spawn(findObsidian(), [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { stdio: "ignore" });
  let browser, page;
  for (let i = 0; i < 60 && !browser; i++) { await sleep(500); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined); }
  if (!browser) throw new Error("Obsidian did not open its DevTools port.");
  for (let i = 0; i < 60 && !page; i++) { page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html")); if (!page) await sleep(500); }
  await page.waitForFunction(() => window.app?.workspace?.layoutReady, null, { timeout: 30000 });
  const trust = page.getByRole("button", { name: /Trust author and enable plugins/i });
  if (await trust.isVisible().catch(() => false)) await trust.click();
  await page.evaluate(async (ids) => {
    if (!app.plugins.isEnabled()) await app.plugins.setEnable(true);
    for (const id of ids) if (!app.plugins.enabledPlugins.has(id)) await app.plugins.enablePluginAndSave(id);
  }, ids);
  // A fixed window size, so every video has the same frame.
  // (Electron has no DevTools Browser domain; its own window API does it.)
  await page.evaluate(([w, h]) => { const win = window.require("@electron/remote").getCurrentWindow(); win.unmaximize(); win.setSize(w, h); }, [W, H]);
  const cdp = await page.context().newCDPSession(page);
  await sleep(2500);
  return {
    page, cdp, vault, ids,
    async close() {
      await browser.close().catch(() => {});
      child.kill();
      await sleep(1000);
      rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

/** Screen recording from DevTools screencast frames, held at a steady frame rate. */
function record(cdp, name) {
  const file = join(OUT, `${name}.mp4`);
  const ff = spawn(findFfmpeg(), ["-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-",
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file],
  { stdio: ["pipe", "ignore", "inherit"] });
  let last;
  const onFrame = ({ data, sessionId }) => {
    last = Buffer.from(data, "base64");
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  };
  cdp.on("Page.screencastFrame", onFrame);
  void cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  // Frames come only when the screen changes: repeat the last one so time runs true.
  const timer = setInterval(() => { if (last) ff.stdin.write(last); }, 1000 / FPS);
  return {
    async stop() {
      clearInterval(timer);
      cdp.off("Page.screencastFrame", onFrame);
      await cdp.send("Page.stopScreencast").catch(() => {});
      ff.stdin.end();
      await new Promise((r) => ff.on("exit", r));
      return file;
    },
  };
}

/** Captions and click rings drawn over Obsidian (the same look as tutorial.mjs). */
const OVERLAY = () => {
  if (window.__tut) return;
  const d = document;
  const box = d.createElement("div");
  box.style.cssText =
    "position:fixed;left:50%;bottom:48px;transform:translateX(-50%);z-index:99999;pointer-events:none;max-width:80vw;" +
    "background:rgba(20,22,30,.88);color:#fff;border-radius:14px;padding:10px 20px;font:500 19px/1.35 system-ui,sans-serif;" +
    "box-shadow:0 6px 24px rgba(0,0,0,.3);text-align:center;transition:opacity .25s;opacity:0";
  const step = d.createElement("div");
  step.style.cssText = "font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#f6c177;margin-bottom:2px";
  const line = d.createElement("div");
  box.append(step, line);
  d.body.appendChild(box);
  window.__tut = {
    caption(s, t) { step.textContent = s ?? ""; line.textContent = t ?? ""; box.style.opacity = t ? "1" : "0"; },
    ring(x, y) {
      const r = d.createElement("div");
      r.style.cssText = `position:fixed;left:${x - 20}px;top:${y - 20}px;width:40px;height:40px;border-radius:50%;border:3px solid #f6c177;` +
        "background:rgba(246,193,119,.25);z-index:99999;pointer-events:none;transition:transform .45s,opacity .45s";
      d.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = "scale(1.6)"; r.style.opacity = "0"; });
      setTimeout(() => r.remove(), 600);
    },
  };
};

class Tour {
  constructor(page) { this.page = page; this.made = []; }
  get leaf() { return this.page.locator(".workspace-leaf.mod-active"); }
  canvas(expr) { return this.page.evaluate(`(() => { const c = app.workspace.getMostRecentLeaf()?.view?.canvas; return ${expr}; })()`); }
  async caption(step, line, ms = 0) {
    await this.page.evaluate(OVERLAY);
    await this.page.evaluate(([s, t]) => window.__tut.caption(s, t), [step, line]);
    if (ms) await sleep(ms);
  }
  /** Click as a person would: a ring where the pointer lands, then the click. */
  async click(locator, pause = 900) {
    await locator.waitFor({ state: "visible", timeout: 15000 });
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await this.page.mouse.move(x, y, { steps: 8 });
    await this.page.evaluate(OVERLAY);
    await this.page.evaluate(([x, y]) => window.__tut.ring(x, y), [x, y]);
    await sleep(250);
    await this.page.mouse.click(x, y);
    await sleep(pause);
  }
  async command(id, pause = 1200) {
    const ok = await this.page.evaluate((id) => app.commands.executeCommandById(id), id);
    if (!ok) throw new Error(`Command ${id} did not run`);
    await sleep(pause);
  }
  async open(name, mode = "preview", pause = 1500) {
    await this.page.evaluate(async ([name, mode]) => {
      const f = app.metadataCache.getFirstLinkpathDest(name, "");
      if (!f) throw new Error(`No note ${name}`);
      await app.workspace.getLeaf(false).openFile(f, mode ? { state: { mode } } : undefined);
    }, [name, mode]);
    await sleep(pause);
  }
  /** Scroll the active Reading view smoothly by dy pixels (or to the end). */
  async scroll(dy, ms = 1200) {
    await this.page.evaluate(async ([dy, ms]) => {
      const v = document.querySelector(".workspace-leaf.mod-active .markdown-preview-view");
      if (!v) return;
      const from = v.scrollTop, to = dy === "end" ? v.scrollHeight - v.clientHeight : from + dy;
      for (let i = 1; i <= 30; i++) { v.scrollTop = from + ((to - from) * i) / 30; await new Promise((r) => setTimeout(r, ms / 30)); }
    }, [dy, ms]);
    await sleep(300);
  }
  /** Close dialogs plugins open on first run (welcome screens, release notes). */
  async calm() {
    for (let i = 0; i < 4 && (await this.page.locator(".modal-container").count()); i++) {
      await this.page.locator(".modal-container .modal-close-button").first().click().catch(() => this.page.keyboard.press("Escape"));
      await sleep(300);
    }
    await this.page.evaluate(() => document.querySelectorAll(".notice").forEach((n) => n.remove()));
  }
  /** Close every tab and side panel, so each scene starts from the same screen. */
  async reset() {
    await this.page.evaluate(() => {
      app.workspace.iterateAllLeaves((l) => { if (l.getRoot() === app.workspace.rootSplit) l.detach(); });
      app.workspace.rightSplit.collapse();
      // A tag click leaves Search showing in the left sidebar; put the file list back.
      const files = app.workspace.getLeavesOfType("file-explorer")[0];
      if (files) app.workspace.revealLeaf(files);
      window.__tut?.caption("", "");
    });
    // Park the pointer on empty sidebar space: over a link it would open a hover preview.
    await this.page.mouse.move(150, H - 120);
    await sleep(500);
  }
  /** Bounds on screen of a linked region in the open notebook. */
  async regionBox(target, pageIndex) {
    return this.canvas(`(() => {
      const p = c.doc.pages[${pageIndex}], r = p.regions.find((g) => g.target === ${JSON.stringify(target)});
      const ids = new Set(r.ids), pts = p.strokes.filter((s) => ids.has(s.id)).flatMap((s) => s.points);
      const st = c.stage.getBoundingClientRect(), v = c.renderer.view, o = c.renderer.docLayout.origins[${pageIndex}];
      const X = (x) => st.left + v.x + (o.x + x) * v.scale, Y = (y) => st.top + v.y + (o.y + y) * v.scale;
      const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
      return { x: X(Math.min(...xs)), y: Y(Math.min(...ys)), r: X(Math.max(...xs)), b: Y(Math.max(...ys)), top: st.top, bottom: st.bottom };
    })()`);
  }
  /** Draw a lasso loop with the mouse around a screen box. */
  async lasso(b, pad = 14) {
    const cx = (b.x + b.r) / 2, cy = (b.y + b.b) / 2, rx = (b.r - b.x) / 2 + pad, ry = (b.b - b.y) / 2 + pad;
    const at = (i) => ({ x: cx + rx * 1.08 * Math.cos(-Math.PI / 2 + (i / 40) * 2 * Math.PI), y: cy + ry * 1.15 * Math.sin(-Math.PI / 2 + (i / 40) * 2 * Math.PI) });
    await this.page.mouse.move(at(0).x, at(0).y);
    await this.page.mouse.down();
    for (let i = 1; i <= 44; i++) { await this.page.mouse.move(at(i).x, at(i).y); await sleep(14); }
    await this.page.mouse.up();
    await sleep(700);
  }
  async still(name) { await this.page.screenshot({ path: join(OUT, `${name}.png`) }); }
}

const SCENES = {
  async graph(t) {
    await t.open("Start here");
    await t.caption("1 · The vault", "Typed notes on maths, science and medicine, plus one handwritten notebook.", 2600);
    await t.caption("1 · The vault", "Graph view: the handwritten notebook is a node like any other note.");
    await t.command("graph:open", 6500);
    await t.still("graph");
    await t.open("Lecture notebook", null, 2500);
    await t.calm();
    await t.caption("1 · The vault", "Its local graph shows every topic the handwriting links to.");
    await t.command("graph:open-local", 5500);
  },

  async links(t) {
    await t.page.evaluate(() => app.workspace.openLinkText("Lecture notebook", "", false, { eState: { iwPage: 1 } }));
    await sleep(2500);
    await t.calm();
    await t.caption("2 · Links", "Handwriting can be a link. Tinted ink links to a note.", 1800);
    const ink = t.leaf.getByRole("toolbar", { name: "Ink tools" });
    await t.click(ink.getByRole("button", { name: "Lasso", exact: true }), 600);
    if (await t.page.locator(".iw-panel").isVisible().catch(() => false)) await t.page.keyboard.press("Escape");
    // Bring the linked line on page 2 into view, then circle it.
    let b = await t.regionBox("Pharmacokinetics", 1);
    if (b.b > b.bottom - 80 || b.y < b.top + 40) {
      await t.page.mouse.move((b.x + b.r) / 2, (b.top + b.bottom) / 2);
      await t.page.mouse.wheel(0, b.y - (b.top + b.bottom) / 2);
      await sleep(900);
      b = await t.regionBox("Pharmacokinetics", 1);
    }
    await t.caption("2 · Links", "Circle it with the lasso: the selection bar offers the note.");
    await t.lasso(b);
    await t.click(t.leaf.locator(".iw-selbar").getByRole("button", { name: "Open Pharmacokinetics", exact: true }), 2000);
    await t.caption("2 · Links", "Backlinks list the notebook, so the note knows where it was handwritten.");
    await t.command("backlink:open", 3800);
    await t.still("links");
    await t.caption("2 · Links", "To make a link: lasso some ink, then Link to note, and pick or name a note.", 2600);
  },

  async reading(t) {
    await t.open("Pharmacokinetics");
    await t.caption("3 · Reading", "A typed note can embed handwriting from the notebook.", 600);
    await t.scroll("end", 2400);
    await sleep(1400);
    await t.caption("3 · Reading", "In Reading view it shows as the ink itself, light or dark.", 2400);
    await t.still("reading");
    await t.page.evaluate(() => app.workspace.openLinkText("Lecture notebook", "", false));
    await sleep(2500);
    await t.calm();
    await t.caption("3 · Reading", "Open the notebook as Markdown (⋮ › Open as Markdown) …", 1000);
    await t.page.evaluate(() => app.plugins.plugins.inkweave.openAsMarkdown(app.workspace.getMostRecentLeaf()));
    await sleep(1800);
    // The fold is a CodeMirror widget, drawn only once it is near the viewport: scroll the editor to the data, not the DOM.
    // The first scroll lands on CodeMirror's estimate of the undrawn lines' heights; the second, after it measures, lands true.
    for (let k = 0; k < 2; k++) {
      await t.page.evaluate(() => {
        // The fold runs from below the link list to the end of the file, so the end is where it shows.
        const ed = app.workspace.activeEditor?.editor, end = ed?.offsetToPos(ed.getValue().length);
        if (!end) throw new Error("no editor in the Markdown view");
        ed.scrollIntoView({ from: end, to: end }, true);
      });
      await sleep(250);
    }
    if (!(await t.leaf.locator(".iw-fold").first().isVisible())) throw new Error("the fold is not in view");
    await t.caption("3 · Reading", "… and Source mode folds the stroke data into one line; the links stay a short list.", 3200);
    await t.command("markdown:toggle-preview", 0);
    // Reading view draws a beat later: change the caption when the pages are there, not before.
    await t.leaf.locator(".markdown-preview-view .iw-read-sheet canvas").first().waitFor({ state: "visible", timeout: 10000 });
    await sleep(250);
    await t.caption("3 · Reading", "Reading view draws the pages, with typeset maths, never the raw data.", 1200);
    await t.scroll(900, 3000);
    await sleep(1200);
    await t.command("markdown:toggle-preview", 1200);
    await t.caption("3 · Reading", "One click on the fold opens it as a notebook again.");
    await t.click(t.leaf.locator(".iw-fold button").first(), 2200);
  },

  async tasks(t) {
    await t.open("Revision plan");
    await t.caption("4 · Tasks and tags", "Plan revision with the Tasks plugin: due dates, priorities, tags.", 2200);
    const box = t.leaf.locator(".markdown-preview-view li.task-list-item input[type=checkbox]:not(:checked)").first();
    await t.caption("4 · Tasks and tags", "Tick a task: Tasks stamps it done with today's date.");
    await t.click(box, 1800);
    await t.open("Tasks due");
    await t.caption("4 · Tasks and tags", "A Tasks query collects what is due across the vault, notebooks too.", 2600);
    await t.caption("4 · Tasks and tags", "Tags work everywhere: click one to see every note that has it.");
    await t.click(t.leaf.locator(".markdown-preview-view a.tag").first(), 2400);
    await t.open("Topics.base", null, 2000);
    await t.caption("4 · Tasks and tags", "Bases (built into Obsidian) turns note properties into a table.", 3000);
    await t.still("tasks");
    await t.open("Topics (Dataview)");
    await t.caption("4 · Tasks and tags", "Dataview does the same with a query, if you prefer code.", 2800);
  },

  async daily(t) {
    await t.caption("5 · Daily notes", "The Calendar plugin opens each day's note.");
    // Calendar opens its view in the right sidebar when it loads; show it (its command refuses if it is open).
    await t.page.evaluate(() => {
      const leaf = app.workspace.getLeavesOfType("calendar")[0];
      if (!leaf) return app.commands.executeCommandById("calendar:show-calendar-view");
      app.workspace.rightSplit.expand();
      app.workspace.revealLeaf(leaf);
    });
    await sleep(1500);
    const day = t.page.locator(".workspace-split.mod-right-split .day:not(.adjacent-month)").filter({ hasText: /^\s*14\s*$/ }).first();
    await t.click(day, 2200);
    await t.caption("5 · Daily notes", "Each day's note links to that lecture's pages in the notebook.", 2200);
    // The daily note opens in Live Preview, where a link is a CodeMirror span, not an <a>.
    await t.click(t.leaf.locator("a.internal-link, .cm-hmd-internal-link", { hasText: "Lecture notebook" }).first(), 2500);
    await t.calm();
    await t.caption("5 · Daily notes", "One click, and that lecture's handwriting is open.", 2400);
    await t.still("daily");
  },

  async pdf(t) {
    await t.page.evaluate(() => app.workspace.openLinkText("Lecture notebook", "", false, { eState: { iwPage: 4 } }));
    await sleep(2600);
    await t.calm();
    await t.caption("6 · PDFs", "Insert › PDF puts a handout's pages in the notebook, to write on.", 2600);
    await t.caption("6 · PDFs", "Highlight, ring and write in the margins; the PDF file itself is never changed.");
    await t.canvas("c.goToPage(5)");
    await sleep(2600);
    await t.caption("6 · PDFs", "Practice questions answered by hand, in the boxes on the page.");
    await t.canvas("c.goToPage(6)");
    await sleep(2800);
    await t.still("pdf");
    await t.caption("6 · PDFs", "The margin notes are links too: they show in each topic's backlinks.", 2400);
  },

  async excalidraw(t) {
    await t.open("Cardiac cycle");
    await t.caption("7 · Excalidraw", "Typed diagrams live in Excalidraw; handwriting in Inkweave. Link both ways.", 2400);
    await t.click(t.leaf.locator(".markdown-preview-view a.internal-link", { hasText: "Cardiac cycle diagram" }).first(), 3500);
    await t.calm();
    await t.caption("7 · Excalidraw", "The diagram links back to the notes and the lecture notebook.", 3000);
    await t.still("excalidraw");
  },

  async flashcards(t) {
    await t.open("Flashcards");
    await t.caption("8 · Flashcards", "Spaced Repetition turns question::answer lines into cards, maths included.", 2600);
    await t.command("obsidian-spaced-repetition:srs-review-flashcards", 2000);
    const deck = t.page.locator(".modal-container .tree-item-self, .modal-container .sr-deck").first();
    if (await deck.isVisible().catch(() => false)) await t.click(deck, 1800);
    await t.caption("8 · Flashcards", "Recall, then show the answer and rate how well you knew it.", 1800);
    const show = t.page.locator(".modal-container").getByRole("button", { name: /show answer/i });
    if (await show.isVisible().catch(() => false)) await t.click(show, 2600);
    await t.still("flashcards");
    await t.page.keyboard.press("Escape");
  },
};

const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : Object.keys(SCENES);
for (const n of names) if (!SCENES[n]) throw new Error(`Unknown scene "${n}". Scenes: ${Object.keys(SCENES).join(" ")}`);
mkdirSync(OUT, { recursive: true });
const obs = await launch();
const t = new Tour(obs.page);
const errors = [];
obs.page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
obs.page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().split("\n")[0].slice(0, 200)); });
const results = [];
try {
  await t.calm();
  for (const name of names) {
    await t.reset();
    const rec = record(obs.cdp, name);
    await sleep(600);
    const start = Date.now();
    let error;
    try {
      await SCENES[name](t);
      await sleep(900);
    } catch (e) {
      error = e instanceof Error ? e.message.split("\n")[0] : String(e);
      await t.still(`${name}-error`);
    }
    await t.caption("", "");
    await rec.stop();
    results.push({ scene: name, seconds: Math.round((Date.now() - start) / 1000), error });
    console.log(JSON.stringify(results.at(-1)));
  }
} finally {
  await obs.close();
}
console.log(`console errors: ${errors.length}${errors.length ? "\n  " + errors.join("\n  ") : ""}`);
if (results.some((r) => r.error)) process.exitCode = 1;
