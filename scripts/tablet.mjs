// Test Inkweave on a real Android tablet over adb (USB or Wireless debugging).
// Obsidian's WebView is reached with Chrome DevTools Protocol, so the same
// Playwright used for desktop checks can read what the real S Pen reports.
//
//   node scripts/tablet.mjs status            device, Obsidian, debuggable WebView
//   node scripts/tablet.mjs install [vault]   copy main.js/manifest.json/styles.css and reload the plugin
//   node scripts/tablet.mjs watch [seconds]   write on the tablet; report pen rate, lag, pressure, buttons
//   node scripts/tablet.mjs shot [name]       screenshot to dist/shots/tablet-<name>.png
//   node scripts/tablet.mjs eval file.js      run a script in Obsidian's page and print what it returns (read-only checks)
//   node scripts/tablet.mjs side              guided: press, hold and release the real S Pen's button step by step
//   node scripts/tablet.mjs pen start|stop|status   the pen helper: keeps erasing after the side button is let go
//   node scripts/tablet.mjs button            virtual S Pen: does a held side button reach Obsidian and erase?
//
// ADB overrides the adb path; ADB_SERIAL picks a device when several are attached.
// Pairing (Wireless debugging) is done by the user in their own terminal:
// `adb pair <ip:port>` then `adb connect <ip:port>`. Codes never go through here.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { inject, penDevice } from "./pen-inject.mjs";

const WINGET_ADB = join(
  process.env.LOCALAPPDATA ?? "",
  "Microsoft/WinGet/Packages/Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe/platform-tools/adb.exe",
);
const ADB = process.env.ADB ?? (existsSync(WINGET_ADB) ? WINGET_ADB : "adb");
const PKG = "md.obsidian";
const PORT = 9333;
const PLUGIN_FILES = ["main.js", "manifest.json", "styles.css"];
// The pen helper (scripts/pen-helper.sh) on the tablet, and where the plugin looks for it (src/engine/pen-helper.ts).
const PEN_SCRIPT = "/data/local/tmp/inkweave-pen.sh";
const PEN_PORT = 47110;
const PEN_KEY = "inkweave-pen-helper";

function adb(args, opts = {}) {
  const serial = process.env.ADB_SERIAL ? ["-s", process.env.ADB_SERIAL] : [];
  // stderr is piped, not shown: a second user profile (Secure Folder) makes pm print permission noise.
  return execFileSync(ADB, [...serial, ...args], { encoding: opts.binary ? "buffer" : "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"] });
}
const sh = (cmd) => adb(["shell", cmd]).trim();

function device() {
  const lines = adb(["devices", "-l"]).split("\n").slice(1).filter((l) => l.trim());
  const ready = lines.filter((l) => /\sdevice\s/.test(l + " "));
  if (!ready.length) {
    const why = lines.some((l) => /unauthorized/.test(l))
      ? "The tablet has not allowed this PC yet: unlock it and tap Allow on the USB debugging prompt."
      : "No tablet found. Plug in with USB debugging on, or pair and connect with Wireless debugging.";
    throw new Error(why);
  }
  if (ready.length > 1 && !process.env.ADB_SERIAL) throw new Error(`Several devices; set ADB_SERIAL to one of:\n${ready.join("\n")}`);
  return ready[0].split(/\s+/)[0];
}

/**
 * The DevTools socket of Obsidian's WebView, forwarded to localhost. Android
 * pauses apps in the background and their socket stops answering, so bring
 * Obsidian to the front first.
 */
function forward() {
  sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
  const pid = sh(`pidof ${PKG}`).split(/\s+/)[0];
  if (!pid) throw new Error("Obsidian is not running on the tablet. Open it, then try again.");
  const sockets = sh("cat /proc/net/unix").match(/@webview_devtools_remote_\d+/g) ?? [];
  const mine = sockets.find((s) => s.endsWith(`_${pid}`));
  if (!mine) throw new Error(`Obsidian (pid ${pid}) has no DevTools socket. Seen: ${[...new Set(sockets)].join(", ") || "none"}`);
  adb(["forward", `tcp:${PORT}`, `localabstract:${mine.slice(1)}`]);
  return { pid, socket: mine.slice(1) };
}

async function attach() {
  forward();
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  // Obsidian serves its page from http://localhost/; find the one running the app.
  const pages = browser.contexts().flatMap((c) => c.pages());
  let page;
  for (const p of pages) if (!page && (await p.evaluate(() => !!globalThis.app?.vault).catch(() => false))) page = p;
  if (!page) throw new Error("Connected, but Obsidian's page is not visible yet.");
  return { browser, page };
}

async function status() {
  const serial = device();
  const model = sh("getprop ro.product.model");
  const android = sh("getprop ro.build.version.release");
  const installed = sh(`pm list packages --user 0 ${PKG}`).includes(PKG);
  const version = installed ? (sh(`dumpsys package ${PKG}`).match(/versionName=(\S+)/)?.[1] ?? "?") : "not installed";
  console.log({ serial, model, android, obsidian: version });
  if (!installed) return;
  const { pid, socket } = forward();
  const { browser, page } = await attach();
  const info = await page.evaluate(() => ({
    url: location.href,
    obsidian: globalThis.app?.vault ? "ready" : "loading",
    vault: globalThis.app?.vault?.getName?.(),
    inkweave: globalThis.app?.plugins?.manifests?.inkweave?.version ?? "not installed",
    enabled: !!globalThis.app?.plugins?.enabledPlugins?.has?.("inkweave"),
    userAgent: navigator.userAgent,
    rawupdate: "onpointerrawupdate" in globalThis,
    secure: isSecureContext,
  }));
  console.log({ pid, socket, ...info });
  await browser.close();
}

async function install(vaultArg) {
  device();
  for (const f of PLUGIN_FILES) if (!existsSync(f)) throw new Error(`${f} missing: run npm run build first.`);
  // The open vault's folder, as Obsidian knows it (a find under /sdcard misses
  // it: /sdcard is a symlink and find does not follow it).
  let vault = vaultArg;
  if (!vault) {
    const { browser, page } = await attach();
    vault = await page.evaluate(() => globalThis.app.vault.adapter.basePath ?? globalThis.app.vault.adapter.getBasePath?.());
    await browser.close();
    if (!vault) throw new Error("Could not read the vault folder from Obsidian; pass it as an argument.");
  }
  const dir = `${vault}/.obsidian/plugins/inkweave`;
  // Keep what was there, so the previous version can be put back.
  const backup = resolve(`dist/tablet-backup-${Date.now()}`);
  mkdirSync(backup, { recursive: true });
  for (const f of PLUGIN_FILES) {
    try {
      writeFileSync(join(backup, f), adb(["exec-out", `cat "${dir}/${f}"`], { binary: true }));
    } catch {}
  }
  console.log(`Backed up the old plugin to ${backup}`);
  sh(`mkdir -p "${dir}"`);
  for (const f of PLUGIN_FILES) adb(["push", f, `${dir}/${f}`]);
  console.log(`Copied ${PLUGIN_FILES.join(", ")} to ${dir}`);
  try {
    const { browser, page } = await attach();
    const v = await page.evaluate(async () => {
      const plugins = globalThis.app.plugins;
      await plugins.disablePlugin("inkweave");
      await plugins.loadManifests?.();
      await plugins.enablePluginAndSave?.("inkweave") ?? plugins.enablePlugin("inkweave");
      return plugins.manifests.inkweave?.version;
    });
    console.log(`Reloaded Inkweave ${v} in Obsidian.`);
    await browser.close();
  } catch (e) {
    console.log(`Copied, but could not reload automatically (${e.message}). Restart Obsidian on the tablet.`);
  }
}

// Runs inside Obsidian: records every pen event until collected.
const RECORDER = () => {
  const r = (globalThis.__iwTablet = {
    start: performance.now(),
    events: 0,
    samples: 0,
    raw: 0,
    delays: [],
    toFrame: [],
    gaps: [],
    pressure: [1, 0],
    tilt: false,
    twist: false,
    buttons: {},
    types: {},
    longTasks: [],
    contact: false,
    lastFrame: 0,
    // What happened, in order: pen events (moves collapsed), context menus, and Inkweave's answers.
    timeline: [],
  });
  const at = () => Math.round(performance.now() - r.start);
  const note = (line) => {
    const last = r.timeline[r.timeline.length - 1];
    if (last && last.what === line) last.times = (last.times ?? 1) + 1;
    else if (r.timeline.length < 600) r.timeline.push({ t: at(), what: line });
  };
  const mark = (ev) => {
    if (ev.type === "pointerrawupdate") return;
    const p = ev.pressure === undefined ? "" : ` p${Math.round(ev.pressure * 100) / 100}`;
    const where = ev.type === "contextmenu"
      ? ` at ${Math.round(ev.clientX)},${Math.round(ev.clientY)} on ${ev.target?.closest?.(".iw-stage-wrap") ? "the page" : (ev.target?.className || ev.target?.nodeName || "?").toString().slice(0, 40)}`
      : "";
    note(`${ev.type} ${ev.pointerType ?? "?"} button=${ev.button} buttons=${ev.buttons}${ev.type === "pointermove" ? "" : p}${where}`);
  };
  r.note = note;
  // Inkweave's own reading of the same events: wrap the open notebook's input machine.
  const m = globalThis.app?.workspace?.getMostRecentLeaf?.()?.view?.canvas?.machine;
  const quiet = new Set(["stroke-move", "hover"]);
  const told = (acts) => {
    const said = acts.filter((a) => !quiet.has(a.type)).map((a) => a.type + (a.tool ? ":" + a.tool : "") + ("held" in a ? ":" + (a.held ? "held" : "let go") : ""));
    if (said.length) note("  inkweave → " + said.join(", "));
    return acts;
  };
  if (m) {
    const handle = m.handle, menu = m.contextMenu;
    m.handle = (e) => told(handle.call(m, e));
    m.contextMenu = (t, k) => {
      const acts = menu.call(m, t, k);
      if (!acts.length) note(`  inkweave heard the menu (${k}) → nothing: last lift ${Math.round(t - m.lastContact)} ms ago, last press ${Math.round(t - m.lastPress)} ms ago`);
      return told(acts);
    };
    r.unwrap = () => { delete m.handle; delete m.contextMenu; };
    note(`inkweave side button mode: ${m.prefs.barrel}`);
  } else note("no notebook open: Inkweave's answers are not recorded");
  const onMove = (ev) => {
    r.types[ev.pointerType] = (r.types[ev.pointerType] ?? 0) + 1;
    if (ev.pointerType !== "touch") mark(ev);
    if (ev.pointerType !== "pen") return;
    r.buttons[`${ev.type}:${ev.button}/${ev.buttons}`] = (r.buttons[`${ev.type}:${ev.button}/${ev.buttons}`] ?? 0) + 1;
    if (ev.type === "pointerdown") r.contact = true;
    if (ev.type === "pointerup" || ev.type === "pointercancel") r.contact = false;
    if (ev.type === "pointerrawupdate") {
      r.raw++;
      return;
    }
    if (ev.type !== "pointermove" || !r.contact) return;
    r.events++;
    const list = ev.getCoalescedEvents?.() ?? [ev];
    r.samples += list.length || 1;
    for (const c of list.length ? list : [ev]) {
      r.pressure = [Math.min(r.pressure[0], c.pressure), Math.max(r.pressure[1], c.pressure)];
      if (c.tiltX || c.tiltY) r.tilt = true;
      if (c.twist) r.twist = true;
    }
    const handled = performance.now();
    r.delays.push(handled - ev.timeStamp);
    requestAnimationFrame(() => r.toFrame.push(performance.now() - handled));
  };
  const types = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerrawupdate"];
  for (const t of types) addEventListener(t, onMove, { capture: true, passive: true });
  // The S Pen button in the air reaches the page only as these, on Samsung's WebView.
  const extra = ["contextmenu", "pointerover", "pointerleave", "auxclick"];
  const onExtra = (ev) => ev.pointerType !== "touch" && mark(ev);
  for (const t of extra) addEventListener(t, onExtra, { capture: true, passive: true });
  // A stroke made with the button held reaches the page only as the text catch's selection.
  const onSelect = () => {
    const f = getSelection()?.focusNode;
    if (f?.parentElement?.closest?.(".iw-pen-catch")) note("text catch: the selection follows the nib");
  };
  document.addEventListener("selectionchange", onSelect);
  let running = true;
  const tick = (t) => {
    if (r.contact && r.lastFrame) r.gaps.push(t - r.lastFrame);
    r.lastFrame = t;
    if (running) requestAnimationFrame(tick);
  };
  let observer;
  r.stop = () => {
    running = false;
    for (const t of types) removeEventListener(t, onMove, { capture: true });
    for (const t of extra) removeEventListener(t, onExtra, { capture: true });
    document.removeEventListener("selectionchange", onSelect);
    r.unwrap?.();
    observer?.disconnect();
  };
  requestAnimationFrame(tick);
  try {
    observer = new PerformanceObserver((l) => l.getEntries().forEach((e) => r.longTasks.push(Math.round(e.duration))));
    observer.observe({ type: "longtask", buffered: false });
  } catch {}
};

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10;
};

async function watch(seconds = 20) {
  device();
  const { browser, page } = await attach();
  await page.evaluate(`(${RECORDER})()`);
  console.log(`Recording for ${seconds} s: write, highlight and erase on the tablet now…`);
  console.log("Side button: hold it with the nib in the air, touch and rub over ink, let go of the button, keep rubbing, lift. Then write a word.");
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const r = await page.evaluate(() => {
    const r = globalThis.__iwTablet;
    r.stop();
    delete globalThis.__iwTablet;
    const { stop, unwrap, note, ...data } = r;
    return data;
  });
  const writing = r.gaps.reduce((a, b) => a + b, 0) / 1000;
  const report = {
    penMovesPerSecondOfWriting: writing ? Math.round(r.events / writing) : 0,
    samplesPerSecondOfWriting: writing ? Math.round(r.samples / writing) : 0,
    rawUpdates: r.raw,
    inputDelayMs: { p50: pct(r.delays, 50), p95: pct(r.delays, 95), max: pct(r.delays, 100) },
    handlerToFrameMs: { p50: pct(r.toFrame, 50), p95: pct(r.toFrame, 95) },
    frameGapMsWhileWriting: { p50: pct(r.gaps, 50), p95: pct(r.gaps, 95), over50ms: r.gaps.filter((g) => g > 50).length },
    longTasksMs: r.longTasks,
    pressure: r.pressure,
    tilt: r.tilt,
    twist: r.twist,
    buttons: r.buttons,
    pointerTypes: r.types,
    timeline: r.timeline.map((e) => `${String(e.t).padStart(6)} ms  ${e.what}${e.times ? " ×" + e.times : ""}`),
  };
  console.log(JSON.stringify(report, null, 2));
  mkdirSync("dist", { recursive: true });
  writeFileSync(`dist/tablet-watch-${Date.now()}.json`, JSON.stringify(report, null, 2));
  await browser.close();
}

/**
 * Draw two lines on a blank strip of the open notebook with the virtual pen,
 * then cross each with the side button held: once pressed while hovering
 * (what a hand does; Samsung's Air command takes that press), once pressed
 * only after the nib touches. Reports the pointer events Obsidian saw and
 * whether each line was erased, then undoes it all.
 */
/**
 * Guided side-button recording: one instruction at a time, each step labelled
 * in the timeline, so every physical action lines up with what the page heard.
 */
async function side() {
  device();
  const { browser, page } = await attach();
  if (!(await page.evaluate(() => !!globalThis.app.workspace.getMostRecentLeaf()?.view?.canvas))) throw new Error("Open a notebook in Obsidian first.");
  await page.evaluate(`(${RECORDER})()`);
  const kernel = penHardware();
  const steps = [
    ["Hover the pen over an EMPTY part of the page. Press nothing, touch nothing.", 6],
    ["Press and HOLD the side button, nib still in the air. Keep holding.", 6],
    ["Still holding the button: touch an empty part of the page and draw a short line.", 6],
    ["Let go of the button but keep the nib ON the glass, still moving, for about 3 seconds. Then lift.", 8],
    ["Hands off.", 4],
    ["Quick press: press and release the side button in the air. Touch nothing.", 6],
    ["Draw a short line in an empty part.", 6],
  ];
  console.log("Follow each instruction until the next one appears. Use an empty part of the page (undo afterwards if anything is drawn).\n");
  for (const [i, [what, secs]] of steps.entries()) {
    await page.evaluate((line) => globalThis.__iwTablet.note(line), `── step ${i + 1}: ${what}`);
    console.log(`Step ${i + 1}/${steps.length} (${secs} s): ${what}`);
    await new Promise((r) => setTimeout(r, secs * 1000));
  }
  const timeline = await page.evaluate(() => {
    const r = globalThis.__iwTablet;
    r.stop();
    delete globalThis.__iwTablet;
    return r.timeline;
  }).then((page) => {
    // The pen's own reports (kernel time, aligned at the start to within adb's delay).
    const all = [...page, ...kernel.stop()].sort((a, b) => a.t - b.t);
    return all.map((e) => `${String(e.t).padStart(6)} ms  ${e.what}${e.times ? " ×" + e.times : ""}`);
  });
  console.log("\n" + timeline.join("\n"));
  mkdirSync("dist", { recursive: true });
  writeFileSync(`dist/tablet-side-${Date.now()}.json`, JSON.stringify(timeline, null, 2));
  await browser.close();
}

/**
 * The real pen's button and nib as the kernel reports them (getevent), as
 * timeline entries: ground truth for what the page did or did not hear.
 * Times are from now, the same moment the page recorder started.
 */
function penHardware() {
  const start = Date.now();
  // Samsung names the digitiser sec_e-pen; hall_wacom_* are the magnets of the pen holder.
  const devices = [...sh("getevent -pl").matchAll(/add device \d+: (\S+)\s*\n\s*name:\s*"([^"]+)"/g)].filter(([, , name]) => !/inkweave|hall/i.test(name));
  const found = devices.find(([, , name]) => /e-pen/i.test(name)) ?? devices.find(([, , name]) => /stylus|wacom|pen/i.test(name));
  if (!found) return { stop: () => [{ t: 0, what: "⚙ pen hardware: not found (getevent)" }] };
  const serial = process.env.ADB_SERIAL ? ["-s", process.env.ADB_SERIAL] : [];
  const proc = spawn(ADB, [...serial, "shell", "getevent", "-l", found[1]], { stdio: ["ignore", "pipe", "ignore"] });
  const said = { BTN_STYLUS: ["button pressed", "button let go"], BTN_TOUCH: ["nib touches", "nib lifts"], BTN_TOOL_PEN: ["in range", "out of range"] };
  const out = [{ t: 0, what: `⚙ pen hardware: ${found[2]} (${found[1]})` }];
  let rest = "";
  proc.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const l of lines) {
      const m = l.match(/(BTN_STYLUS|BTN_TOUCH|BTN_TOOL_PEN)\s+(DOWN|UP)/);
      if (m) out.push({ t: Date.now() - start, what: `⚙ pen hardware: ${said[m[1]][m[2] === "DOWN" ? 0 : 1]}` });
    }
  });
  return { stop: () => (proc.kill(), out) };
}

async function button() {
  device();
  const { browser, page } = await attach();
  const canvas = "app.workspace.getMostRecentLeaf()?.view?.canvas";
  if (!(await page.evaluate(`!!${canvas}`))) throw new Error("Open a notebook in Obsidian first.");
  // A dialog left open (the Guide, a menu) would catch the pen instead of the page.
  await page.evaluate(() => document.querySelectorAll(".iw-guide-close").forEach((b) => b.click()));
  sh("input keyevent KEYCODE_ESCAPE");
  const before = await page.evaluate(`(() => { const c = ${canvas}; window.__iwStart = c.doc; c.setPrefs?.({ tool: "pen" }); return c.doc.pages.reduce((n, p) => n + p.strokes.length, 0); })()`);
  await page.evaluate(() => {
    const log = (window.__iwLog = []);
    let last = "";
    for (const type of ["pointerover", "pointerdown", "pointermove", "pointerup", "pointercancel", "pointerout", "contextmenu", "auxclick", "click", "keydown", "mousedown", "mouseup", "mousemove"])
      window.addEventListener(type, (e) => {
        const key = `${e.type} ${e.pointerType ?? e.key ?? ""} b=${e.button} bs=${e.buttons}${e.pointerType === "pen" && e.pressure === 0 && e.type === "pointermove" ? " hover" : ""}`;
        if (e.type === "pointermove" && key === last) return;
        last = key;
        log.push(key);
      }, true);
  });
  const dpr = await page.evaluate(() => devicePixelRatio);
  const dev = penDevice();
  // A blank strip on the right of the page, in device pixels.
  const W = dev.rotation % 2 ? dev.natH : dev.natW;
  const x0 = Math.round(W * 0.7), x1 = Math.round(W * 0.85), mid = Math.round((x0 + x1) / 2);
  const line = (ax, ay, bx, by, n = 24) => Array.from({ length: n }, (_, i) => ({ x: ax + ((bx - ax) * i) / (n - 1), y: ay + ((by - ay) * i) / (n - 1) }));
  const count = () => page.evaluate(`${canvas}.doc.pages.reduce((n, p) => n + p.strokes.length, 0)`);
  const results = [];
  // A tap of the button while hovering (Samsung Notes' switch to the eraser).
  await page.evaluate(() => (window.__iwLog.length = 0));
  const toolBefore = await page.evaluate(`${canvas}.prefs.tool`);
  inject(dev, [{ points: line(x0, 650, x1, 650, 30), hover: true, click: true, after: 300 }]);
  await new Promise((r) => setTimeout(r, 500));
  shot("button-tap");
  const toolAfter = await page.evaluate(`${canvas}.prefs.tool`);
  console.log(`\nButton tapped while hovering: tool ${toolBefore} -> ${toolAfter}`);
  console.log("  " + (await page.evaluate(() => window.__iwLog.slice())).join("\n  "));
  sh("input keyevent KEYCODE_ESCAPE");
  for (const [i, mode] of ["touching", "hover"].entries()) {
    const y = 900 + i * 250;
    await page.evaluate(() => (window.__iwLog.length = 0));
    inject(dev, [{ points: line(x0, y, x1, y), after: 300 }]);
    const drawn = await count();
    inject(dev, [{ points: line(mid, y - 80, mid, y + 80, 16), button: mode, after: 400 }]);
    await new Promise((r) => setTimeout(r, 500));
    const after = await count();
    const events = await page.evaluate(() => window.__iwLog.slice());
    results.push({ mode, erased: after < drawn, added: after > drawn, events });
    // Close anything Samsung opened (Air command) before the next try.
    sh("input keyevent KEYCODE_ESCAPE");
  }
  shot("button-probe");
  for (const r of results) {
    console.log(`\nButton pressed ${r.mode === "hover" ? "while hovering, then touch" : "after the nib touched"}: ${r.erased ? "ERASED the line" : r.added ? "drew ink instead of erasing" : "nothing changed"}`);
    console.log("  " + r.events.join("\n  "));
  }
  // Put the notebook back as it was.
  for (let k = 0; k < 12; k++) if (!(await page.evaluate(`${canvas}.doc === window.__iwStart`))) await page.evaluate(`${canvas}.undo()`);
  console.log(`\nStrokes before: ${before}, after undo: ${await count()} (dpr ${dpr})`);
  await browser.close();
}

function shot(name = String(Date.now())) {
  device();
  const dir = resolve(process.env.SHOTS ?? "dist/shots");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `tablet-${name}.png`);
  writeFileSync(file, adb(["exec-out", "screencap", "-p"], { binary: true }));
  console.log(file);
}

/**
 * Start, stop or look at the pen helper. It runs as adb's shell user, which may read the pen's
 * driver; an app may not. It lives until the tablet restarts. The token is made here and goes
 * only to the helper and to this device's localStorage: without it the helper answers nobody.
 * `pen start "Inkweave test stylus"` follows the virtual pen instead, for tests.
 */
async function pen(action = "status", name = "sec_e-pen") {
  device();
  const running = () => sh(`ps -A -o ARGS | grep "${PEN_SCRIPT} serve" | grep -v grep | head -1`) !== "";
  const tell = async (value) => {
    const { browser, page } = await attach();
    await page.evaluate(([key, v]) => {
      if (v) localStorage.setItem(key, v);
      else localStorage.removeItem(key);
      // The plugin looks for the helper whenever its window comes back.
      window.dispatchEvent(new Event("focus"));
    }, [PEN_KEY, value]);
    await browser.close();
  };
  if (action === "start") {
    const token = randomBytes(16).toString("hex");
    adb(["push", resolve("scripts/pen-helper.sh"), PEN_SCRIPT]);
    sh(`sh ${PEN_SCRIPT} start ${token} ${PEN_PORT} '${name.replaceAll("'", "")}'`);
    if (!running()) throw new Error("The pen helper did not start.");
    await tell(`${PEN_PORT} ${token}`);
    console.log(`Pen helper running on the tablet, following "${name}". It stops when the tablet restarts; run this again then.`);
  } else if (action === "stop") {
    sh(`[ -f ${PEN_SCRIPT} ] && sh ${PEN_SCRIPT} stop; rm -f ${PEN_SCRIPT}`);
    await tell(undefined);
    console.log("Pen helper stopped and removed from the tablet.");
  } else if (action === "status") console.log(running() ? "Pen helper: running" : "Pen helper: not running");
  else throw new Error("Use pen start, pen stop or pen status.");
}

/** Run a script file in Obsidian's page (an expression or an async function body) and print its result as JSON. */
async function evaluate(file) {
  if (!file) throw new Error("Give a script file: npm run tablet -- eval check.js");
  const code = readFileSync(file, "utf8");
  const { browser, page } = await attach();
  try {
    const out = await page.evaluate(`(async () => { ${code} })()`);
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await browser.close();
  }
}

const [cmd = "status", arg] = process.argv.slice(2);
try {
  if (cmd === "status") await status();
  else if (cmd === "install") await install(arg);
  else if (cmd === "watch") await watch(Number(arg) || 20);
  else if (cmd === "shot") shot(arg);
  else if (cmd === "button") await button();
  else if (cmd === "eval") await evaluate(arg);
  else if (cmd === "side") await side();
  else if (cmd === "pen") await pen(arg, process.argv[4]);
  else throw new Error(`Unknown command ${cmd}. Use status, install, watch, side, shot, button, pen or eval.`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
