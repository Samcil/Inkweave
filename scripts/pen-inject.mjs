// Draw with a virtual stylus on an Android tablet over adb, so any app
// (Samsung Notes, GoodNotes, Obsidian) sees stylus input with hover, pressure,
// tilt and holds, paced in real time.
//
// How: Android's `uinput` shell command registers a virtual input device from
// JSON and plays events with delays inside one process. The shell user may use
// /dev/uinput; writing to the real pen (/dev/input/eventN) is blocked by
// SELinux, and `input stylus` has no pressure and starts a process per point.
//
//   import { penDevice, inject } from "./pen-inject.mjs";
//   const dev = penDevice();            // the screen's size and rotation
//   inject(dev, strokes);               // strokes in landscape screen px
//
// A stroke is { points: [{ x, y, p?, hold? }], after? }: p is pressure 0..1
// (default: a quick rise and a softer lift), hold is ms to stay still there,
// after is ms of hover-out before the next stroke. button holds the side
// button: "hover" presses it while hovering before the touch (what a person
// usually does, and what Samsung's Air command catches), "touching" only once
// the nib is down; release: i lets it go at point i while the nib stays
// down (the person relaxing their grip mid-scrub), and press: j presses it
// again at point j (j > i). hover: true moves the pen over the points without
// touching (for tooltips and hover tests); with click: true it also taps the
// side button (down ~150 ms, then up) halfway along, never touching.
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The same adb tablet.mjs finds (winget's platform-tools works without PATH).
const WINGET_ADB = join(process.env.LOCALAPPDATA ?? "", "Microsoft/WinGet/Packages/Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe/platform-tools/adb.exe");
const adbPath = () => process.env.ADB ?? (existsSync(WINGET_ADB) ? WINGET_ADB : "adb");
const adb = (...args) => execFileSync(adbPath(), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });

const RANGE = 32767; // virtual digitizer units on each axis
const MAX_P = 4095;

/** The screen in its natural orientation, and how it is rotated now. */
export function penDevice() {
  const [w, h] = adb("shell", "wm size").match(/(\d+)x(\d+)/).slice(1).map(Number);
  const rot = Number(adb("shell", "dumpsys window displays | grep -o 'mRotation=ROTATION_[0-9]*' | head -1").match(/ROTATION_(\d+)/)?.[1] ?? 0) / 90;
  return { natW: w, natH: h, rotation: rot };
}

/** Screen px in the current rotation -> virtual digitizer units (natural orientation). */
function toDigitizer(dev, x, y) {
  let nx, ny;
  switch (dev.rotation) {
    case 1: nx = dev.natW - y; ny = x; break;
    case 2: nx = dev.natW - x; ny = dev.natH - y; break;
    case 3: nx = y; ny = dev.natH - x; break;
    default: nx = x; ny = y;
  }
  const clamp = (v) => Math.max(0, Math.min(RANGE, Math.round(v)));
  return [clamp((nx / dev.natW) * RANGE), clamp((ny / dev.natH) * RANGE)];
}

const absInfo = (code, max, min = 0) => ({ code, info: { value: 0, minimum: min, maximum: max, fuzz: 0, flat: 0, resolution: 0 } });

/** Play strokes; returns when the last one is drawn. */
// keys: extra key codes to declare. The real S Pen (sec_e-pen) also has a keyboard mapper, so
// Android raises KEYCODE_STYLUS_BUTTON_PRIMARY for its side button; declaring any key (e.g.
// ["KEY_PROG1"]) gives the virtual pen one too.
export function inject(dev, strokes, { msPerPoint = 8, tilt = [-20, 8], name = "Inkweave test stylus", keys = [] } = {}) {
  // Off the screen is clamped to its edge, and the bottom edge is Android's app-switch swipe:
  // a badly aimed stroke once left Obsidian for Chrome, where the next would have landed.
  const [w, h] = dev.rotation % 2 ? [dev.natH, dev.natW] : [dev.natW, dev.natH];
  const off = strokes.flatMap((s) => s.points).find((q) => q.x < 0 || q.y < 0 || q.x > w || q.y > h - 50);
  if (off) throw new Error(`Stopped: a point at ${Math.round(off.x)},${Math.round(off.y)} is off the ${w} × ${h} screen or in its bottom 50 px`);
  const lines = [];
  const cmd = (o) => lines.push(JSON.stringify({ id: 1, ...o }));
  cmd({
    type: "uinput",
    command: "register",
    name,
    vid: 0x18d1,
    pid: 0x4e57,
    bus: "usb",
    configuration: [
      { type: "UI_SET_EVBIT", data: ["EV_KEY", "EV_ABS"] },
      { type: "UI_SET_KEYBIT", data: ["BTN_TOUCH", "BTN_TOOL_PEN", "BTN_STYLUS", ...keys] },
      { type: "UI_SET_ABSBIT", data: ["ABS_X", "ABS_Y", "ABS_PRESSURE", "ABS_DISTANCE", "ABS_TILT_X", "ABS_TILT_Y"] },
      { type: "UI_SET_PROPBIT", data: ["INPUT_PROP_DIRECT"] },
    ],
    abs_info: [absInfo("ABS_X", RANGE), absInfo("ABS_Y", RANGE), absInfo("ABS_PRESSURE", MAX_P), absInfo("ABS_DISTANCE", 255), absInfo("ABS_TILT_X", 63, -63), absInfo("ABS_TILT_Y", 63, -63)],
  });
  // Android needs a moment to add the device before it takes events.
  cmd({ command: "delay", duration: 600 });
  let batch = [];
  const ev = (...e) => batch.push(...e);
  const syn = () => ev("EV_SYN", "SYN_REPORT", 0);
  const flush = (ms) => {
    if (batch.length) cmd({ command: "inject", events: batch });
    batch = [];
    if (ms > 0) cmd({ command: "delay", duration: Math.round(ms) });
  };
  const at = (x, y) => {
    const [dx, dy] = toDigitizer(dev, x, y);
    ev("EV_ABS", "ABS_X", dx, "EV_ABS", "ABS_Y", dy);
  };
  for (const s of strokes) {
    const pts = s.points;
    if (!pts.length) continue;
    ev("EV_KEY", "BTN_TOOL_PEN", 1);
    at(pts[0].x, pts[0].y);
    ev("EV_ABS", "ABS_DISTANCE", 30, "EV_ABS", "ABS_TILT_X", tilt[0], "EV_ABS", "ABS_TILT_Y", tilt[1]);
    syn();
    flush(16);
    if (s.button === "hover") {
      ev("EV_KEY", "BTN_STYLUS", 1);
      syn();
      flush(120);
    }
    const n = pts.length;
    if (s.hover) {
      pts.forEach((q, i) => {
        at(q.x, q.y);
        syn();
        flush(q.hold ?? msPerPoint);
        if (s.click && i === Math.floor(pts.length / 2)) {
          ev("EV_KEY", "BTN_STYLUS", 1);
          syn();
          flush(150);
          ev("EV_KEY", "BTN_STYLUS", 0);
          syn();
          flush(60);
        }
      });
      ev("EV_KEY", "BTN_TOOL_PEN", 0);
      syn();
      flush(s.after ?? 40);
      continue;
    }
    pts.forEach((q, i) => {
      const taper = Math.min(1, (i + 1) / 3, (n - i + 1) / 3);
      const p = q.p ?? 0.25 + 0.3 * taper;
      at(q.x, q.y);
      ev("EV_ABS", "ABS_PRESSURE", Math.max(1, Math.round(p * MAX_P)));
      if (i === 0) ev("EV_ABS", "ABS_DISTANCE", 0, "EV_KEY", "BTN_TOUCH", 1);
      if (i === 1 && s.button === "touching") ev("EV_KEY", "BTN_STYLUS", 1);
      if (s.button && i === s.release) ev("EV_KEY", "BTN_STYLUS", 0);
      if (s.button && i === s.press) ev("EV_KEY", "BTN_STYLUS", 1);
      syn();
      flush(q.hold ?? msPerPoint);
    });
    ev("EV_ABS", "ABS_PRESSURE", 0, "EV_KEY", "BTN_TOUCH", 0);
    syn();
    if (s.button && (s.release === undefined || (s.press ?? -1) > s.release)) {
      ev("EV_KEY", "BTN_STYLUS", 0);
      syn();
    }
    ev("EV_ABS", "ABS_DISTANCE", 30);
    syn();
    ev("EV_KEY", "BTN_TOOL_PEN", 0);
    syn();
    flush(s.after ?? 40);
  }
  // Let the last events land before the device goes away.
  flush(400);
  const dir = mkdtempSync(join(tmpdir(), "iw-pen-"));
  const file = join(dir, "iw-pen.jsonl");
  writeFileSync(file, lines.join("\n") + "\n");
  adb("push", file, "/data/local/tmp/iw-pen.jsonl");
  const t = Date.now();
  adb("shell", "uinput /data/local/tmp/iw-pen.jsonl");
  return { strokes: strokes.length, commands: lines.length, seconds: (Date.now() - t) / 1000 };
}
