// Small DOM helpers shared by the toolbar, selection bar and pages sidebar.
//
// Tooltips are our own, not `title` or `aria-label`: Obsidian turns
// aria-labels into tooltips that show only a name and only for a mouse.
// These show a name and a one-line description on mouse or pen hover, and on
// a long press for fingers (a press that shows a tip does not also click).
// Buttons name themselves with visually hidden text, so screen readers and
// role-based tests still find them.
import { icon } from "./icons";

const HOVER_MS = 280,
  LONG_PRESS_MS = 450,
  /** After a tip, the next button's tip shows at once for this long (as in desktop menus). */
  WARM_MS = 900;

export class Tips {
  private el: HTMLDivElement;
  private timer = 0;
  private hideTimer = 0;
  private swallow?: EventTarget;
  private shownAt = -Infinity;

  constructor(private root: HTMLElement) {
    const d = root.ownerDocument;
    this.el = d.createElement("div");
    this.el.className = "iw-tip";
    this.el.setAttribute("role", "tooltip");
    this.el.hidden = true;
    root.appendChild(this.el);
  }

  attach(target: HTMLElement, title: string, desc?: string) {
    const show = () => this.show(target, title, desc);
    target.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      clearTimeout(this.timer);
      const warm = !this.el.hidden || performance.now() - this.shownAt < WARM_MS;
      this.timer = window.setTimeout(show, warm ? 0 : HOVER_MS);
    });
    target.addEventListener("pointerleave", () => {
      if (!this.el.hidden) this.shownAt = performance.now();
      this.hide();
    });
    target.addEventListener("pointerdown", (e) => {
      this.hide();
      if (e.pointerType !== "touch") return;
      this.timer = window.setTimeout(() => {
        show();
        this.swallow = target;
        this.hideTimer = window.setTimeout(() => this.hide(), 2200);
      }, LONG_PRESS_MS);
    });
    for (const type of ["pointerup", "pointercancel"]) target.addEventListener(type, () => clearTimeout(this.timer));
    // Registered before the button's own click handler, so it runs first.
    target.addEventListener("click", (e) => {
      if (this.swallow !== target) return;
      this.swallow = undefined;
      e.preventDefault();
      e.stopImmediatePropagation();
    });
  }

  private show(target: HTMLElement, title: string, desc?: string) {
    if (!target.isConnected) return;
    const d = this.root.ownerDocument;
    const t = d.createElement("strong");
    t.textContent = title;
    this.el.replaceChildren(t);
    if (desc) {
      const p = d.createElement("span");
      p.textContent = desc;
      this.el.appendChild(p);
    }
    this.el.hidden = false;
    const a = target.getBoundingClientRect(),
      box = this.root.getBoundingClientRect(),
      tip = this.el.getBoundingClientRect();
    let top = a.bottom - box.top + 6;
    if (top + tip.height > box.height - 4) top = a.top - box.top - tip.height - 6;
    let left = a.left - box.left + a.width / 2 - tip.width / 2;
    left = Math.max(4, Math.min(left, box.width - tip.width - 4));
    this.el.style.top = `${Math.max(4, top)}px`;
    this.el.style.left = `${left}px`;
  }

  hide() {
    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
    this.el.hidden = true;
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls?: string, parent?: HTMLElement, text?: string) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/** An icon button named by hidden text, with a rich tooltip. */
export function iconButton(
  parent: HTMLElement,
  tips: Tips | undefined,
  iconName: string,
  label: string,
  run: () => void,
  opts: { desc?: string; text?: string; cls?: string } = {},
) {
  const doc = parent.ownerDocument;
  const b = el(doc, "button", `iw-btn${opts.cls ? " " + opts.cls : ""}`);
  b.type = "button";
  b.appendChild(icon(doc, iconName));
  el(doc, "span", opts.text ? "" : "iw-sr", b, opts.text ?? label);
  if (opts.text && opts.text !== label) b.setAttribute("aria-label", label);
  tips?.attach(b, label, opts.desc);
  b.addEventListener("click", (e) => {
    e.preventDefault();
    run();
  });
  parent.appendChild(b);
  return b;
}

/** A labelled segmented control (radio group). */
export function choice<T extends string>(parent: HTMLElement, label: string, options: [T, string][], value: T, set: (v: T) => void) {
  const doc = parent.ownerDocument;
  const row = el(doc, "div", "iw-row iw-choice", parent);
  el(doc, "span", "iw-row-label", row, label);
  const seg = el(doc, "div", "iw-seg", row);
  seg.setAttribute("role", "radiogroup");
  seg.setAttribute("aria-label", label);
  for (const [v, text] of options) {
    const b = el(doc, "button", v === value ? "is-active" : "", seg, text);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(v === value));
    b.addEventListener("click", () => {
      for (const other of Array.from(seg.children)) {
        other.classList.toggle("is-active", other === b);
        other.setAttribute("aria-checked", String(other === b));
      }
      set(v);
    });
  }
  return row;
}

/** An on/off switch row. */
export function toggle(parent: HTMLElement, label: string, value: boolean, set: (v: boolean) => void, desc?: string) {
  const doc = parent.ownerDocument;
  const row = el(doc, "label", "iw-row iw-toggle", parent);
  const text = el(doc, "span", "iw-row-label", row, label);
  if (desc) el(doc, "small", "", text, desc);
  const input = el(doc, "input", "", row);
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  input.checked = value;
  input.addEventListener("change", () => set(input.checked));
  return input;
}

/**
 * A Samsung-style slider: minus, a dotted track whose thumb carries the
 * value, plus. The label is for screen readers; `cls` styles the track
 * (for example an opacity gradient).
 */
export function slider(
  parent: HTMLElement,
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  set: (v: number) => void,
  format = (v: number) => String(v),
  cls = "",
) {
  const doc = parent.ownerDocument;
  const row = el(doc, "div", `iw-row iw-slider${cls ? " " + cls : ""}`, parent);
  el(doc, "span", "iw-sr", row, label);
  // Buttons move a twentieth of the range, so ten taps cross half of it.
  const nudge = Math.max(step, Math.round((max - min) / 20 / step) * step);
  const decimals = (String(step).split(".")[1] ?? "").length;
  const track = el(doc, "div", "iw-track");
  const input = el(doc, "input", "", track);
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.setAttribute("aria-label", label);
  // The value sits beside the track, as in Samsung's panels, not on a big thumb.
  const out = el(doc, "output", "iw-value", undefined, format(value));
  const show = () => {
    const v = Number(input.value);
    out.textContent = format(v);
    track.style.setProperty("--pct", String((v - min) / (max - min || 1)));
  };
  const change = () => {
    show();
    set(Number(input.value));
  };
  const by = (sign: number) => () => {
    const next = Math.min(max, Math.max(min, Number(input.value) + sign * nudge));
    input.value = next.toFixed(decimals);
    change();
  };
  iconButton(row, undefined, "minus", `Less ${label.toLowerCase()}`, by(-1), { cls: "iw-step" });
  row.appendChild(track);
  row.appendChild(out);
  iconButton(row, undefined, "plus", `More ${label.toLowerCase()}`, by(1), { cls: "iw-step" });
  input.addEventListener("input", change);
  show();
  return input;
}

/**
 * Samsung's option list: one row per choice, a radio circle, the label and an
 * icon at the far end; the chosen row sits on a lighter band.
 */
export function radioRows<T extends string>(
  parent: HTMLElement,
  label: string,
  options: [T, string, string?][],
  value: T,
  set: (v: T) => void,
) {
  const doc = parent.ownerDocument;
  if (label) el(doc, "div", "iw-section", parent, label);
  const list = el(doc, "div", "iw-radios", parent);
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", label || options.map((o) => o[1]).join(" or "));
  for (const [v, text, iconName] of options) {
    const b = el(doc, "button", v === value ? "is-active" : "", list);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(v === value));
    el(doc, "span", "iw-radio-dot", b);
    el(doc, "span", "iw-radio-text", b, text);
    if (iconName) b.appendChild(icon(doc, iconName));
    b.addEventListener("click", () => {
      for (const other of Array.from(list.children)) {
        other.classList.toggle("is-active", other === b);
        other.setAttribute("aria-checked", String(other === b));
      }
      set(v);
    });
  }
  return list;
}

/**
 * Which page a swiped strip settles on: the one the finger was pulling
 * towards. `dx` is how far the pointer moved (right is positive, and pulls
 * the page before into view); `velocity` is its speed at release in px/ms.
 * A quick flick or a quarter-page drag turns one page; less springs back.
 */
export function settleIndex(startLeft: number, dx: number, width: number, count: number, velocity = 0): number {
  const w = Math.max(1, width);
  let page = Math.round(startLeft / w);
  if (Math.abs(velocity) > 0.5) page += velocity < 0 ? 1 : -1;
  else if (Math.abs(dx) > w * 0.25) page += dx < 0 ? 1 : -1;
  return Math.max(0, Math.min(count - 1, page));
}

/**
 * Let a mouse swipe a horizontal strip of pages. Fingers and pens scroll it
 * natively (`touch-action: pan-x` and CSS snapping), which is smoother than
 * anything script can do, so they are left alone: on Android a pen drag even
 * ends in pointercancel, whose position is meaningless. On release the strip
 * settles on the page the drag pulled towards; a drag never counts as a tap.
 */
export function swipeScroll(strip: HTMLElement) {
  let from: { id: number; x: number; left: number } | undefined;
  let last: { x: number; t: number; v: number } = { x: 0, t: 0, v: 0 };
  let moved = false;
  strip.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button > 0) return;
    from = { id: e.pointerId, x: e.clientX, left: strip.scrollLeft };
    last = { x: e.clientX, t: e.timeStamp, v: 0 };
    moved = false;
  });
  strip.addEventListener("pointermove", (e) => {
    if (!from || e.pointerId !== from.id) return;
    const dx = e.clientX - from.x;
    if (!moved && Math.abs(dx) < 6) return;
    if (!moved) {
      moved = true;
      strip.setPointerCapture(e.pointerId);
      strip.classList.add("is-swiping");
    }
    const dt = e.timeStamp - last.t;
    if (dt > 0) last = { x: e.clientX, t: e.timeStamp, v: 0.6 * ((e.clientX - last.x) / dt) + 0.4 * last.v };
    // The content follows the pointer: drag right, the page before slides in.
    strip.scrollLeft = from.left - dx;
  });
  const end = (e: PointerEvent) => {
    if (!from || e.pointerId !== from.id) return;
    const start = from;
    from = undefined;
    if (!moved) return;
    const release = () => strip.classList.remove("is-swiping");
    if (e.type === "pointercancel") return release();
    const w = Math.max(1, strip.clientWidth);
    const count = Math.max(1, Math.round(strip.scrollWidth / w));
    // A pause before letting go is not a flick.
    const v = e.timeStamp - last.t > 80 ? 0 : last.v;
    const page = settleIndex(start.left, e.clientX - start.x, w, count, v);
    strip.scrollTo({ left: page * w, behavior: "smooth" });
    // Snapping returns once the glide is over, so it cannot pull the other way mid-glide.
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      release();
    };
    strip.addEventListener("scrollend", finish, { once: true });
    setTimeout(finish, 500);
  };
  strip.addEventListener("pointerup", end);
  strip.addEventListener("pointercancel", end);
  strip.addEventListener(
    "click",
    (e) => {
      if (!moved) return;
      moved = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
