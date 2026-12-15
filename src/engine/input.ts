// Input intent. A pure state machine turns normalised pointer events into
// actions (draw, erase, pan, zoom, undo), so every pen and finger sequence
// can be tested without a device. The DOM binder at the bottom is thin.
//
// Pointer Events bitmasks: https://www.w3.org/TR/pointerevents3/#the-buttons-property
//   buttons & 1  tip contact / left mouse
//   buttons & 2  pen barrel button / right mouse
//   buttons & 32 pen eraser end
// For a pen, pointerdown usually means tip contact. Pressing the barrel arrives
// as a pointermove whose `buttons` changed, which is how mid-stroke switches
// appear. A press with the nib in the air can also arrive as pointerdown with
// button 2 and no pressure: that is the side button, not the nib.
//
// The side button does two things, with no setting to choose between them:
// - Hold (as in Samsung Notes): while it is held the eraser is the tool;
//   touching down erases, and the erase lasts until the nib lifts even if the
//   button is let go; then the tool in use comes back.
// - Tap: a quick press with the nib in the air, or a quick tap on the glass
//   with the button held, is a "side-tap": it picks up the eraser, and the
//   next one puts it down. A tap on the glass is taken back (nothing erased).
// Android's WebView may report the button only as a context menu;
// contextMenu() turns that into the same thing when nothing else did. Off
// ("none") ignores the button.
//
// Android's WebView also goes blind when the button is let go mid-stroke. Two
// things answer that: the pen helper, when it runs (pen-helper.ts), reports
// the stroke to its real end; without it, a touch soon after carries on.
import { watchButtonDrags } from "./button-drag";
import type { PenHelper } from "./pen-helper";

export type PointerKind = "pen" | "touch" | "mouse";
export type RawPoint = { x: number; y: number; pressure: number; time: number };
export type Phase = "down" | "move" | "up" | "cancel" | "leave";

export type InputEvent = {
  phase: Phase;
  id: number;
  kind: PointerKind;
  x: number;
  y: number;
  pressure: number;
  time: number;
  buttons: number;
  button: number;
  width: number;
  height: number;
  /** New samples for this move, oldest first. Empty when a raw update already delivered them; absent means use the event itself. */
  samples?: RawPoint[];
  /** Predicted future samples: draw them, never store them. */
  predicted?: RawPoint[];
};

export type StrokeTool = "primary" | "eraser";
export type Action =
  | { type: "stroke-start"; tool: StrokeTool; at: RawPoint; kind: PointerKind }
  | { type: "stroke-move"; samples: RawPoint[]; predicted: RawPoint[] }
  | { type: "stroke-end" }
  | { type: "stroke-cancel" }
  | { type: "hover"; at: RawPoint; eraser: boolean }
  | { type: "hover-end" }
  | { type: "pan"; dx: number; dy: number }
  | { type: "zoom"; factor: number; cx: number; cy: number }
  | { type: "gesture-end"; vx: number; vy: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "button"; held: boolean }
  /** A button-held scrub went still: the button may have been let go, and the page is blind until the lift. */
  | { type: "erase-stalled" }
  /** The next touch carries on erasing if it comes before `until` (Infinity: whenever the nib lifts). */
  | { type: "erase-more"; until: number }
  | { type: "side-tap" };

export type InputPrefs = {
  /** auto: fingers draw until a pen is seen, then navigate (Samsung Notes style). */
  fingerDraws: "auto" | "always" | "never";
  /** Contacts wider than this (CSS px) are treated as a palm and ignored. */
  palmSize: number;
  /** Two-finger tap undo, three-finger tap redo. */
  tapGestures: boolean;
  /** The pen's side button: on ("hold": hold to erase, tap to switch to the eraser and back) or off. */
  barrel: "hold" | "none";
  /**
   * How pen pressure maps to width. Tablets differ: an S Pen writing normally
   * reads 0.2-0.5, where 0.5 is a full-width line. Off draws an even width.
   */
  pressure: "light" | "normal" | "firm" | "off";
};

export const DEFAULT_INPUT: InputPrefs = {
  fingerDraws: "auto",
  palmSize: 44,
  tapGestures: true,
  barrel: "hold",
  pressure: "normal",
};

const BARREL_MODES = ["hold", "none"] as const;

/** A stored side-button setting, read leniently: anything unknown is the default. */
export function barrelMode(raw: unknown): InputPrefs["barrel"] {
  return (BARREL_MODES as readonly unknown[]).includes(raw) ? (raw as InputPrefs["barrel"]) : DEFAULT_INPUT.barrel;
}

/** Exponents: below 1 lifts a soft touch, above 1 needs more force. */
const PRESSURE_CURVE = { light: 0.5, normal: 1, firm: 1.6 } as const;

/** The pressure a pen sample draws with, under the chosen feel. */
export function feelPressure(p: number, feel: InputPrefs["pressure"]): number {
  if (feel === "off") return 0.5;
  if (feel === "normal") return p;
  return Math.pow(Math.min(1, Math.max(0, p)), PRESSURE_CURVE[feel]);
}

const TIP = 1,
  BARREL = 2,
  ERASER_END = 32;
const TAP_MS = 320,
  TAP_SLOP = 12,
  PEN_GUARD_MS = 400,
  STRAY_MS = 90,
  /** Longest press of the side button that still counts as a tap. */
  SIDE_TAP_MS = 600,
  /** A context menu this soon after a stroke or a counted press belongs to it. */
  MENU_QUIET_MS = 800,
  /**
   * A button-held stroke from the text catch that was still this long before it ended went
   * blind there: Chromium stops reporting the pen once the button is let go mid-stroke.
   */
  BLIND_MS = 150,
  /** After such a stroke lifts, a touch this soon carries on erasing (and so does the one after it). */
  RESUME_MS = 800;

/** The pointer id of strokes replayed from the text catch (see button-drag.ts). */
export const CATCH_ID = -2;
/** The pointer id of strokes the pen helper reports (see pen-helper.ts). */
export const HELPER_ID = -3;

type ActiveStroke = {
  id: number;
  kind: PointerKind;
  tool: StrokeTool;
  /** Ended early (a tool switch mid-stroke): ignore movement until lift. */
  suspended: boolean;
  /** Erasing because a context menu stood in for the button: the button "lets go" at lift. */
  byMenu: boolean;
  startTime: number;
  moves: number;
  /** Erasing because the button was held as the nib touched: a short, still touch is a tap instead. */
  byBarrel: boolean;
  /** Erasing because it carries on a button-held scrub that went blind (see RESUME_MS). */
  byResume: boolean;
  /** When the nib last moved. */
  lastMove: number;
  x0: number;
  y0: number;
  /** Farthest the nib got from where it touched down, in CSS px. */
  travel: number;
};

type Finger = { x: number; y: number; sx: number; sy: number };

const point = (e: InputEvent): RawPoint => ({
  x: e.x,
  y: e.y,
  pressure: e.pressure,
  time: e.time,
});

/**
 * Is this touch a resting palm rather than a deliberate finger?
 * `e.width`/`e.height` are the contact size in CSS px (0 or 1 when the
 * device does not report it), `e.pressure` is 0..1 (often a constant 0.5 or
 * 1 for touch), and `prefs.palmSize` is the user's threshold from settings.
 * The pen probe's "touch size" readout shows what your tablet reports.
 */
export function isPalm(e: InputEvent, prefs: InputPrefs): boolean {
  // TODO(human): decide the palm rule. The current rule rejects any contact
  // wider or taller than palmSize. Real palms are large and often elongated;
  // fingertips are small and round; some devices report no size at all.
  return e.width > prefs.palmSize || e.height > prefs.palmSize;
}

export class InputMachine {
  private stroke?: ActiveStroke;
  private penSeen = false;
  private lastPen = -Infinity;
  private barrelHeld = false;
  /** The current side-button press: when it began and whether the nib touched since. */
  private press?: { at: number; touched: boolean };
  /** A side-button press reported as pointerdown with no pressure: the nib is still in the air. */
  private airPress?: number;
  private lastEvent?: InputEvent;
  private lastContact = -Infinity;
  private lastPress = -Infinity;
  private lastMouse = -Infinity;
  /** A stroke came from the text catch and its context menu (Android's sign of the lift) has not arrived yet. */
  private catchOpen = false;
  /** The text catch is copying something already handled (a button tap just counted, or the helper's stroke): ignored to its end. */
  private deafCatch = false;
  /** When the pen helper's last stroke ended. */
  private helperEnd = -Infinity;
  /** The last button-held stroke went blind before it ended: its lift arms `eraseUntil`. */
  private blindCatch = false;
  /** A plain touch before this time carries on erasing. Change it with keepErasing, so the page shows it. */
  private eraseUntil = -Infinity;
  private fingers = new Map<number, Finger>();
  private ignored = new Set<number>();
  private tap?: { start: number; max: number; moved: number; panned: boolean };
  private pinch?: { dist: number; mx: number; my: number };
  private trail: { dx: number; dy: number; time: number }[] = [];
  private mousePan?: { id: number; x: number; y: number };

  /** Reading mode (Samsung's book button): every pointer scrolls and zooms like a finger; nothing writes. */
  reading = false;

  constructor(public prefs: InputPrefs = DEFAULT_INPUT) {}

  get penDetected() {
    return this.penSeen;
  }

  /** When this machine last saw the pen: a context menu with no position goes to the notebook used last. */
  get lastPenAt() {
    return this.lastPen;
  }

  /** A pen was used before (another notebook or session): fingers navigate from the start. */
  rememberPen() {
    this.penSeen = true;
  }

  handle(e: InputEvent): Action[] {
    const out: Action[] = [];
    if (e.id === HELPER_ID) {
      const s = this.stroke?.suspended ? undefined : this.stroke;
      if (e.phase === "down") {
        // The page is getting this stroke itself.
        if (s?.kind === "pen" && s.id !== CATCH_ID) return out;
        if (s?.id === CATCH_ID) {
          // The catch saw it first: the same stroke goes on, from the better source.
          s.id = HELPER_ID;
          this.catchOpen = false;
          this.deafCatch = true;
          e = { ...e, phase: "move" };
        }
        // The helper sees the whole scrub, so there is no rest of it to wait for.
        if (this.eraseUntil > e.time) this.keepErasing(-Infinity, out);
      } else if (this.stroke && this.stroke.id !== HELPER_ID) return out;
      if (e.phase === "up") this.helperEnd = e.time;
    }
    if (e.id === CATCH_ID) {
      // Android may send a tap's menu first and its selection after: that selection is the
      // same tap, so it must not erase, nor wait for a lift menu that already came.
      // A second "down" while the catch's stroke is live is the button pressed again mid-stroke.
      const repress = this.stroke?.id === CATCH_ID && !this.stroke.suspended;
      if (e.phase === "down" && !repress && e.time - this.lastPress <= SIDE_TAP_MS) this.deafCatch = true;
      // The helper has this stroke, or just had it (a short one can be over before its selection comes).
      if (e.phase === "down" && (this.stroke?.id === HELPER_ID || e.time - this.helperEnd <= SIDE_TAP_MS)) this.deafCatch = true;
      if (this.deafCatch) {
        if (e.phase === "leave" || e.phase === "cancel") this.deafCatch = false; // the catch ends with up, then leave
        return out;
      }
    }
    if (this.reading) {
      // A pen or mouse reads like a finger; its size is not a palm's.
      const id = e.kind === "touch" ? e.id : -1000 - e.id;
      if (e.kind === "touch" || e.phase !== "move" || e.buttons) this.touch(e.kind === "touch" ? e : { ...e, id, kind: "touch", width: 1, height: 1 }, out);
      return out;
    }
    if (e.kind === "pen") this.pen(this.feel(e), out, e.pressure);
    else if (e.kind === "touch") this.touch(e, out);
    else this.mouse(e, out);
    return out;
  }

  // --- pen -------------------------------------------------------------------

  /** Apply the pressure feel once, on the way in, so every action agrees. */
  private feel(e: InputEvent): InputEvent {
    const f = this.prefs.pressure;
    if (f === "normal") return e;
    const one = <T extends { pressure: number }>(q: T): T => ({ ...q, pressure: feelPressure(q.pressure, f) });
    return { ...one(e), samples: e.samples?.map(one), predicted: e.predicted?.map(one) };
  }

  private get buttonOn() {
    return this.prefs.barrel !== "none";
  }

  /** The side button changed: start a press, or finish one and decide if it was a tap. */
  private barrelChange(held: boolean, time: number, out: Action[]) {
    this.barrelHeld = held;
    out.push({ type: "button", held });
    if (held) {
      this.press = { at: time, touched: !!this.stroke };
      this.lastPress = time;
      return;
    }
    const p = this.press;
    this.press = undefined;
    if (p && !p.touched && time - p.at <= SIDE_TAP_MS && this.buttonOn) out.push({ type: "side-tap" });
  }

  /**
   * The page was asked for a context menu. Android raises one for the S Pen's
   * button; when no pointer event reported the press, it is the only sign of
   * a tap. Fingers' long presses, menus that follow a stroke, and presses the
   * pointer events already counted are ignored.
   */
  contextMenu(time: number, kind: PointerKind): Action[] {
    if (this.catchOpen) {
      // The lift of a button-held stroke, however long after it the menu comes.
      // First, before any test of what sent it: Android labels this menu as it likes
      // (a mouse menu on the tablet), and a catch left open would swallow the next tap.
      this.catchOpen = false;
      const out: Action[] = [];
      if (this.blindCatch) this.keepErasing(time + RESUME_MS, out);
      return out;
    }
    if (kind === "touch" || !this.penSeen || !this.buttonOn) return [];
    if (time - this.lastMouse < MENU_QUIET_MS) return [];
    if (this.stroke) return this.menuHold(time);
    if (this.barrelHeld || this.airPress !== undefined) return [];
    if (time - this.lastContact < MENU_QUIET_MS || time - this.lastPress < MENU_QUIET_MS) return [];
    this.lastPress = time;
    return [{ type: "side-tap" }];
  }

  /**
   * A context menu during a stroke turns the rest of it into an erase. (In
   * the air it never arms the next touch: after a button-held stroke it is
   * that stroke's lift, and alone it is a tap, which switches tools openly.)
   */
  private menuHold(time: number): Action[] {
    if (this.barrelHeld || this.airPress !== undefined) return [];
    const s = this.stroke, last = this.lastEvent;
    const out: Action[] = [];
    if (s) {
      if (s.tool !== "primary" || s.suspended || s.kind !== "pen" || !last) return [];
      out.push({ type: "button", held: true });
      const stray = s.moves < 3 || time - s.startTime < STRAY_MS;
      this.finish(out, stray ? "stroke-cancel" : "stroke-end");
      this.begin({ ...last, time }, "eraser", out);
      this.stroke!.byMenu = true;
      return out;
    }
    return out;
  }

  /** The text catch's stroke stopped moving. The nib may be resting, or the button let go: they look the same. */
  stalled(): Action[] {
    const s = this.stroke;
    return s && s.id === CATCH_ID && s.tool === "eraser" && !s.suspended ? [{ type: "erase-stalled" }] : [];
  }

  private keepErasing(until: number, out: Action[]) {
    this.eraseUntil = until;
    out.push({ type: "erase-more", until });
  }

  private eraserHeld(e: InputEvent) {
    const barrel =
      this.buttonOn &&
      (!!(e.buttons & BARREL) || (e.phase === "down" && e.button === 2));
    return { barrel, end: !!(e.buttons & ERASER_END) || (e.phase === "down" && e.button === 5) };
  }

  private pen(e: InputEvent, out: Action[], rawPressure = e.pressure) {
    this.penSeen = true;
    this.lastPen = e.time;
    this.lastEvent = e;
    const held = !!(e.buttons & BARREL) || (e.phase === "down" && e.button === 2);
    if (held !== this.barrelHeld && e.phase !== "up" && e.phase !== "leave") this.barrelChange(held, e.time, out);
    // The side button pressed with the nib in the air, reported as a pointerdown.
    if (e.phase === "down" && e.button === 2 && !(e.buttons & TIP) && rawPressure === 0) {
      if (this.stroke) this.finish(out, "stroke-end");
      this.stroke = undefined;
      this.airPress = e.id;
      return;
    }
    if (this.airPress === e.id) {
      if (e.phase === "move" && rawPressure > 0) {
        // The nib came down with the button still held.
        this.airPress = undefined;
        const { barrel, end } = this.eraserHeld({ ...e, phase: "down", button: 2 });
        this.begin(e, barrel || end ? "eraser" : "primary", out, barrel && !end);
        return;
      }
      if (e.phase === "move") {
        out.push({ type: "hover", at: point(e), eraser: this.buttonOn });
        return;
      }
      if (e.phase === "up" || e.phase === "cancel" || e.phase === "leave") {
        this.airPress = undefined;
        if (this.barrelHeld) this.barrelChange(false, e.time, out);
        return;
      }
    }
    // The pen always wins over fingers that are down at the same time.
    if (e.phase === "down" && this.fingers.size) this.dropFingers(out);

    const s = this.stroke;
    switch (e.phase) {
      case "down": {
        if (s) this.finish(out, s.kind === "pen" ? "stroke-end" : "stroke-cancel");
        // A real touch: any earlier catch stroke has lifted, menu or not.
        this.catchOpen = e.id === CATCH_ID;
        const { barrel, end } = this.eraserHeld(e);
        // Still erasing from a scrub whose button was let go: the page never saw the rest of it.
        const resume = !barrel && !end && e.id !== CATCH_ID && e.time <= this.eraseUntil;
        if (resume) out.push({ type: "button", held: true });
        this.begin(e, barrel || end || resume ? "eraser" : "primary", out, barrel && !end);
        this.stroke!.byResume = resume;
        return;
      }
      case "move": {
        if (!s || s.id !== e.id) {
          if (!(e.buttons & (TIP | ERASER_END)))
            out.push({ type: "hover", at: point(e), eraser: this.eraserHeld(e).barrel || this.eraserHeld(e).end });
          return;
        }
        if (s.suspended) return;
        const { barrel, end } = this.eraserHeld(e);
        const wantEraser = barrel || end;
        if (s.tool === "primary" && wantEraser) {
          // Pressing the button just after touchdown would leave a dot: drop it.
          const stray = s.moves < 3 || e.time - s.startTime < STRAY_MS;
          this.finish(out, stray ? "stroke-cancel" : "stroke-end");
          this.begin(e, "eraser", out);
          return;
        }
        // Letting go of the button mid-erase keeps erasing until the nib lifts.
        s.moves++;
        s.lastMove = e.time;
        s.travel = Math.max(s.travel, Math.hypot(e.x - s.x0, e.y - s.y0));
        out.push({
          type: "stroke-move",
          samples: e.samples ?? [point(e)],
          predicted: e.predicted ?? [],
        });
        return;
      }
      case "up":
      case "cancel":
        if (s && s.id === e.id) {
          const tap = e.phase === "up" && s.byBarrel && !s.suspended && e.time - s.startTime <= SIDE_TAP_MS && s.travel <= TAP_SLOP;
          const live = !s.suspended;
          if (live) this.finish(out, e.phase === "up" && !tap ? "stroke-end" : "stroke-cancel");
          if (tap) {
            out.push({ type: "side-tap" });
            this.lastPress = e.time;
            this.press = undefined;
          }
          if (s.byMenu || s.byResume) out.push({ type: "button", held: false });
          if (e.phase === "up" && !tap && live && s.tool === "eraser") {
            if (s.id === CATCH_ID) this.blindCatch = e.time - s.lastMove >= BLIND_MS;
            // A blind catch has ended for the page, not for the hand: the nib is still down until the menu says so.
            if (s.id === CATCH_ID && this.blindCatch) this.keepErasing(Infinity, out);
            else if (s.byResume) this.keepErasing(e.time + RESUME_MS, out);
          }
          this.stroke = undefined;
          this.lastContact = e.time;
        }
        return;
      case "leave":
        if (!s) out.push({ type: "hover-end" });
        if (this.barrelHeld) {
          // The pen went out of range with the button down: not a tap.
          this.press = undefined;
          this.barrelChange(false, e.time, out);
        }
        return;
    }
  }

  private begin(e: InputEvent, tool: StrokeTool, out: Action[], byBarrel = false) {
    if (this.press) this.press.touched = true;
    this.stroke = {
      id: e.id,
      kind: e.kind,
      tool,
      suspended: false,
      byMenu: false,
      startTime: e.time,
      moves: 0,
      byBarrel,
      byResume: false,
      lastMove: e.time,
      x0: e.x,
      y0: e.y,
      travel: 0,
    };
    out.push({ type: "stroke-start", tool, at: point(e), kind: e.kind });
  }

  private finish(out: Action[], type: "stroke-end" | "stroke-cancel") {
    if (this.stroke && !this.stroke.suspended) out.push({ type });
    if (this.stroke) this.stroke.suspended = true;
  }

  // --- touch -----------------------------------------------------------------

  private fingersDraw() {
    const mode = this.prefs.fingerDraws;
    return !this.reading && (mode === "always" || (mode === "auto" && !this.penSeen));
  }

  private touch(e: InputEvent, out: Action[]) {
    if (this.ignored.has(e.id)) {
      if (e.phase === "up" || e.phase === "cancel") this.ignored.delete(e.id);
      return;
    }
    const s = this.stroke;
    switch (e.phase) {
      case "down": {
        const palm = isPalm(e, this.prefs);
        const penBusy = (s && s.kind === "pen") || e.time - this.lastPen < PEN_GUARD_MS;
        if (palm || penBusy) {
          this.ignored.add(e.id);
          return;
        }
        if (!this.fingers.size && !s && this.fingersDraw()) {
          this.fingers.set(e.id, { x: e.x, y: e.y, sx: e.x, sy: e.y });
          // Still could become a two-finger tap if a second finger lands.
          this.tap = { start: e.time, max: 1, moved: 0, panned: false };
          this.begin(e, "primary", out);
          return;
        }
        if (s && s.kind === "touch") {
          // A second finger turns a finger stroke into navigation.
          this.finish(out, "stroke-cancel");
          this.stroke = undefined;
        }
        if (!this.fingers.size)
          this.tap = { start: e.time, max: 0, moved: 0, panned: false };
        this.fingers.set(e.id, { x: e.x, y: e.y, sx: e.x, sy: e.y });
        if (this.tap) this.tap.max = Math.max(this.tap.max, this.fingers.size);
        this.pinch = undefined;
        this.trail = [];
        return;
      }
      case "move": {
        const f = this.fingers.get(e.id);
        if (!f) return;
        if (s && s.id === e.id) {
          f.x = e.x;
          f.y = e.y;
          if (this.tap)
            this.tap.moved = Math.max(this.tap.moved, Math.hypot(e.x - f.sx, e.y - f.sy));
          s.moves++;
          out.push({
            type: "stroke-move",
            samples: e.samples ?? [point(e)],
            predicted: e.predicted ?? [],
          });
          return;
        }
        const dx = e.x - f.x,
          dy = e.y - f.y;
        f.x = e.x;
        f.y = e.y;
        if (this.tap)
          this.tap.moved = Math.max(this.tap.moved, Math.hypot(e.x - f.sx, e.y - f.sy));
        if (this.tap && this.tap.moved <= TAP_SLOP) return; // could still be a tap
        if (this.tap) this.tap.panned = true;
        const [a, b] = [...this.fingers.values()];
        if (this.fingers.size === 1) {
          out.push({ type: "pan", dx, dy });
          this.trail.push({ dx, dy, time: e.time });
          return;
        }
        const mx = (a.x + b.x) / 2,
          my = (a.y + b.y) / 2,
          dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        if (this.pinch) {
          out.push({ type: "pan", dx: mx - this.pinch.mx, dy: my - this.pinch.my });
          const factor = dist / this.pinch.dist;
          if (Math.abs(factor - 1) > 1e-3) out.push({ type: "zoom", factor, cx: mx, cy: my });
        }
        this.pinch = { dist, mx, my };
        return;
      }
      case "up":
      case "cancel": {
        if (s && s.id === e.id) {
          this.finish(out, e.phase === "up" ? "stroke-end" : "stroke-cancel");
          this.stroke = undefined;
          this.fingers.delete(e.id);
          this.tap = undefined;
          return;
        }
        if (!this.fingers.delete(e.id)) return;
        this.pinch = undefined;
        if (this.fingers.size) return;
        const t = this.tap;
        this.tap = undefined;
        if (
          t &&
          e.phase === "up" &&
          this.prefs.tapGestures &&
          !t.panned &&
          t.moved <= TAP_SLOP &&
          e.time - t.start <= TAP_MS
        ) {
          if (t.max === 2) out.push({ type: "undo" });
          else if (t.max === 3) out.push({ type: "redo" });
          return;
        }
        if (t?.panned) out.push({ type: "gesture-end", ...this.velocity(e.time) });
        return;
      }
    }
  }

  private velocity(now: number) {
    const recent = this.trail.filter((p) => now - p.time < 80);
    this.trail = [];
    if (recent.length < 2) return { vx: 0, vy: 0 };
    const span = Math.max(16, now - recent[0].time);
    const sum = recent.reduce((a, p) => ({ dx: a.dx + p.dx, dy: a.dy + p.dy }), { dx: 0, dy: 0 });
    return { vx: sum.dx / span, vy: sum.dy / span };
  }

  private dropFingers(out: Action[]) {
    for (const id of this.fingers.keys()) this.ignored.add(id);
    if (this.stroke?.kind === "touch") {
      this.finish(out, "stroke-cancel");
      this.stroke = undefined;
    }
    if (this.tap?.panned) out.push({ type: "gesture-end", vx: 0, vy: 0 });
    this.fingers.clear();
    this.tap = undefined;
    this.pinch = undefined;
  }

  // --- mouse -----------------------------------------------------------------

  private mouse(e: InputEvent, out: Action[]) {
    this.lastMouse = e.time;
    const s = this.stroke;
    switch (e.phase) {
      case "down":
        if (s) return;
        if (e.button === 1) {
          this.mousePan = { id: e.id, x: e.x, y: e.y };
          return;
        }
        this.begin(e, e.button === 2 ? "eraser" : "primary", out);
        return;
      case "move":
        if (this.mousePan) {
          out.push({ type: "pan", dx: e.x - this.mousePan.x, dy: e.y - this.mousePan.y });
          this.mousePan.x = e.x;
          this.mousePan.y = e.y;
          return;
        }
        if (s) {
          out.push({
            type: "stroke-move",
            samples: e.samples ?? [point(e)],
            predicted: e.predicted ?? [],
          });
        } else out.push({ type: "hover", at: point(e), eraser: false });
        return;
      case "up":
      case "cancel":
        if (this.mousePan) {
          this.mousePan = undefined;
          return;
        }
        if (s) {
          this.finish(out, e.phase === "up" ? "stroke-end" : "stroke-cancel");
          this.stroke = undefined;
          this.lastContact = e.time;
        }
        return;
      case "leave":
        if (!s) out.push({ type: "hover-end" });
    }
  }
}

// --- DOM binder ----------------------------------------------------------------

type Coalescing = PointerEvent & {
  getCoalescedEvents?: () => PointerEvent[];
  getPredictedEvents?: () => PointerEvent[];
};

/**
 * Is this context menu the S Pen's side button rather than a right-click?
 * Samsung's WebView sends no pen hover, so it has no position for the menu:
 * it arrives at (0, 0) on whatever is there (Obsidian's workspace), not on
 * the page. A real right-click always has a position.
 */
export function strayPenMenu(ev: { clientX: number; clientY: number; pointerType?: string }): boolean {
  return ev.clientX === 0 && ev.clientY === 0 && ev.pointerType !== "touch";
}

/** Machines bound in this window; a stray pen menu goes to the one the pen used last. */
const boundMachines = new Set<InputMachine>();

/**
 * Attach pointer listeners to `el` and feed the machine. Coordinates are CSS
 * pixels relative to the element. Returns a disposer.
 */
export function bindPointer(
  el: HTMLElement,
  machine: InputMachine,
  dispatch: (actions: Action[], e: InputEvent) => void,
  wheel: (dx: number, dy: number, zoom: boolean, x: number, y: number) => void,
  /** Follow S Pen strokes made with the side button held (see button-drag.ts), with the catch layer above this child. */
  textCatch?: { above: Element | null },
  /** Follow the same strokes through the pen helper, when the device has one. */
  helper?: PenHelper,
) {
  let rect = el.getBoundingClientRect();
  /** Pointers down now: a selection made meanwhile is a long press, not the side button. */
  const pressed = new Set<number>();
  const refresh = () => (rect = el.getBoundingClientRect());
  const raw = (p: PointerEvent): RawPoint => ({
    x: p.clientX - rect.left,
    y: p.clientY - rect.top,
    pressure: p.pressure,
    time: p.timeStamp,
  });
  const kindOf = (t: string): PointerKind =>
    t === "pen" ? "pen" : t === "touch" ? "touch" : "mouse";
  // Chromium (and Android's WebView) sends pointerrawupdate as soon as the
  // pen moves; pointermove waits for the next frame. Drawing on the raw event
  // puts ink under the nib up to a frame sooner. The same positions come
  // again in the next pointermove's coalesced list, so each pointer remembers
  // the time of the newest sample it has passed on and drops older ones.
  const delivered = new Map<number, number>();
  const fresh = (id: number, samples: RawPoint[]) => {
    const last = delivered.get(id) ?? -Infinity;
    const out = samples.filter((q) => q.time > last);
    if (out.length) delivered.set(id, out[out.length - 1].time);
    return out;
  };
  const convert = (ev: PointerEvent, phase: Phase): InputEvent => {
    const c = ev as Coalescing;
    const base = raw(ev);
    let samples: RawPoint[] | undefined;
    if (phase === "move") {
      const all = c.getCoalescedEvents?.().map(raw) ?? [];
      samples = fresh(ev.pointerId, all.length ? all : [base]);
    } else delivered.set(ev.pointerId, base.time);
    return {
      phase,
      id: ev.pointerId,
      kind: kindOf(ev.pointerType),
      ...base,
      buttons: ev.buttons,
      button: ev.button,
      width: ev.width || 1,
      height: ev.height || 1,
      samples,
      predicted: phase === "move" ? (c.getPredictedEvents?.() ?? []).map(raw) : undefined,
    };
  };
  const on = (phase: Phase) => (ev: PointerEvent) => {
    if (phase === "down") pressed.add(ev.pointerId);
    if (phase === "up" || phase === "cancel") pressed.delete(ev.pointerId);
    if (phase === "down") {
      refresh();
      if (ev.pointerType !== "touch") {
        try {
          el.setPointerCapture?.(ev.pointerId);
        } catch {
          // Not an active pointer (synthetic event): capture is optional.
        }
      }
    }
    const e = convert(ev, phase);
    const actions = machine.handle(e);
    if (actions.length) dispatch(actions, e);
    if (phase !== "leave" && ev.cancelable) ev.preventDefault();
  };
  const move = on("move");
  // The S Pen button or a long press can raise the context menu: keep the
  // page, and let the machine decide whether it was a side-button tap or hold.
  const menu = (ev: MouseEvent) => {
    ev.preventDefault();
    refresh();
    const kind = kindOf((ev as PointerEvent).pointerType ?? "mouse");
    const actions = machine.contextMenu(ev.timeStamp, kind);
    if (!actions.length) return;
    const x = ev.clientX - rect.left,
      y = ev.clientY - rect.top;
    dispatch(actions, { phase: "move", id: -1, kind, x, y, pressure: 0, time: ev.timeStamp, buttons: 0, button: 2, width: 1, height: 1 });
  };
  const stray = (ev: MouseEvent) => strayPenMenu(ev as PointerEvent) && el.isConnected;
  const handlers: [string, EventListener][] = [
    ["pointerdown", on("down") as EventListener],
    ["pointermove", move as EventListener],
    // Only while touching: hover needs no head start.
    ["pointerrawupdate", ((ev: PointerEvent) => ev.buttons && ev.pointerType !== "touch" && move(ev)) as EventListener],
    ["pointerup", on("up") as EventListener],
    ["pointercancel", on("cancel") as EventListener],
    ["pointerleave", on("leave") as EventListener],
    // Touch events still fire beside pointer events (a stylus sends both on
    // Android). Hosts listen for them: Obsidian mobile opens its sidebars on a
    // sideways swipe anywhere in the workspace. The page owns its gestures.
    ["touchstart", ((ev: Event) => ev.stopPropagation()) as EventListener],
    ["touchmove", ((ev: Event) => ev.stopPropagation()) as EventListener],
    ["touchend", ((ev: Event) => ev.stopPropagation()) as EventListener],
    ["contextmenu", ((ev: MouseEvent) => !stray(ev) && menu(ev)) as EventListener],
    [
      "wheel",
      ((ev: WheelEvent) => {
        refresh();
        ev.preventDefault();
        const scale = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? rect.height : 1;
        wheel(ev.deltaX * scale, ev.deltaY * scale, ev.ctrlKey || ev.metaKey, ev.clientX - rect.left, ev.clientY - rect.top);
      }) as EventListener,
    ],
  ];
  for (const [type, fn] of handlers) el.addEventListener(type, fn, { passive: false });
  // The S Pen's menu lands outside the page (see strayPenMenu): hear it on the
  // document, and only in the notebook the pen used last.
  const doc = el.ownerDocument;
  const onStray = (ev: MouseEvent) => {
    if (!stray(ev)) return;
    for (const m of boundMachines) if (m !== machine && m.lastPenAt > machine.lastPenAt) return;
    menu(ev);
  };
  boundMachines.add(machine);
  doc.addEventListener("contextmenu", onStray, { capture: true });
  // A button-held stroke reaches the page only as a text selection: replay it as a pen stroke with the button down.
  const BUTTON_DRAG = CATCH_ID;
  const catchEvent = (phase: Phase, x: number, y: number, time: number): InputEvent => ({
    phase, id: BUTTON_DRAG, kind: "pen", x, y, pressure: 0, time, buttons: 0, button: -1, width: 1, height: 1,
  });
  const unCatch = textCatch
    ? watchButtonDrags(el, textCatch.above, {
        enabled: () => machine.prefs.barrel !== "none",
        busy: () => pressed.size > 0,
        lifted: (time) => {
          const actions = machine.contextMenu(time, "pen");
          if (actions.length) dispatch(actions, catchEvent("up", 0, 0, time));
        },
        stalled: (x, y, time) => {
          const actions = machine.stalled();
          if (actions.length) dispatch(actions, catchEvent("move", x, y, time));
        },
        drag: (phase, x, y, time) => {
          const at = { x, y, pressure: 0.5, time };
          const send = (e: InputEvent) => {
            const actions = machine.handle(e);
            if (actions.length) dispatch(actions, e);
          };
          const base = { id: BUTTON_DRAG, kind: "pen" as const, ...at, width: 1, height: 1 };
          if (phase === "down") send({ ...base, phase: "down", buttons: TIP | BARREL, button: 2 });
          else if (phase === "move") send({ ...base, phase: "move", buttons: TIP | BARREL, button: -1, samples: [at], predicted: [] });
          else {
            send({ ...base, phase: "up", buttons: 0, button: 2 });
            // Out of range: the button lets go, and the toolbar shows the tool again.
            send({ ...base, phase: "leave", buttons: 0, button: -1, pressure: 0 });
          }
        },
      })
    : undefined;
  let helping = false;
  let helperAt: RawPoint = { x: 0, y: 0, pressure: 0, time: 0 };
  const unHelp = helper?.watch(({ phase, points }) => {
    const time = performance.now();
    if (phase === "down") {
      // The helper reports the whole screen: only a touch on this page, in the window in use, is ours.
      const at = points[0];
      const hit = doc.hasFocus() ? doc.elementFromPoint(at.x, at.y) : null;
      helping = machine.prefs.barrel !== "none" && !!hit && el.contains(hit) && !hit.closest("button, input, textarea");
      refresh();
    }
    if (!helping) return;
    const send = (p: Phase, at: RawPoint, buttons: number, samples?: RawPoint[]) => {
      const e: InputEvent = { phase: p, id: HELPER_ID, kind: "pen", ...at, buttons, button: p === "move" || p === "leave" ? -1 : 2, width: 1, height: 1, samples };
      const actions = machine.handle(e);
      if (actions.length) dispatch(actions, e);
    };
    const local = points.map((q) => ({ x: q.x - rect.left, y: q.y - rect.top, pressure: q.pressure, time }));
    if (phase !== "up") {
      helperAt = local[local.length - 1];
      // The button counts as held to the lift: letting it go changes nothing, as in Samsung Notes.
      return send(phase, helperAt, TIP | BARREL, phase === "move" ? local : undefined);
    }
    helping = false;
    const at = { ...helperAt, pressure: 0, time };
    send("up", at, 0);
    send("leave", at, 0);
  });
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(refresh) : undefined;
  ro?.observe(el);
  return () => {
    unHelp?.();
    for (const [type, fn] of handlers) el.removeEventListener(type, fn);
    doc.removeEventListener("contextmenu", onStray, { capture: true });
    unCatch?.();
    boundMachines.delete(machine);
    ro?.disconnect();
  };
}
