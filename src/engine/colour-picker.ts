// The custom colour picker, drawn by us so it looks and feels the same on
// every device (Android's <input type="color"> opens a small system grid).
// A saturation-and-brightness square, a hue strip, and the hex code, as in
// Samsung Notes' spectrum. Dragging anywhere on the square or strip moves the
// ring there and keeps following the pen or finger.
import { hexToHsv, hsvToHex, normaliseHex, type Hsv } from "../core/colour";
import { el } from "./ui";

export type ColourEditor = { el: HTMLDivElement; value(): string };

export function colourEditor(
  parent: HTMLElement,
  start: string,
  opts: { onDone: (hex: string) => void; onCancel: () => void },
): ColourEditor {
  const doc = parent.ownerDocument;
  const root = el(doc, "div", "iw-spectrum", parent);
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Custom colour");
  let hsv: Hsv = hexToHsv(normaliseHex(start) ?? "#1e1e1e");

  const square = el(doc, "div", "iw-sv", root);
  square.setAttribute("role", "slider");
  square.setAttribute("aria-label", "Saturation and brightness");
  square.tabIndex = 0;
  const ring = el(doc, "div", "iw-sv-ring", square);
  const hue = el(doc, "div", "iw-hue", root);
  hue.setAttribute("role", "slider");
  hue.setAttribute("aria-label", "Hue");
  hue.setAttribute("aria-valuemin", "0");
  hue.setAttribute("aria-valuemax", "360");
  hue.tabIndex = 0;
  const knob = el(doc, "div", "iw-hue-knob", hue);

  const row = el(doc, "div", "iw-spectrum-row", root);
  const swatches = el(doc, "div", "iw-spectrum-compare", row);
  const before = el(doc, "span", "iw-spectrum-old", swatches);
  before.style.background = normaliseHex(start) ?? "#1e1e1e";
  before.title = "Before";
  const after = el(doc, "span", "iw-spectrum-new", swatches);
  const hexBox = el(doc, "input", "iw-hex", row);
  hexBox.type = "text";
  hexBox.inputMode = "text";
  hexBox.spellcheck = false;
  hexBox.maxLength = 7;
  hexBox.setAttribute("aria-label", "Hex code");

  const actions = el(doc, "div", "iw-spectrum-actions", root);
  const cancel = el(doc, "button", "iw-btn iw-text-btn", actions, "Cancel");
  cancel.type = "button";
  const done = el(doc, "button", "iw-btn iw-primary iw-text-btn", actions, "Use colour");
  done.type = "button";

  const value = () => hsvToHex(hsv);
  const paint = (fromText = false) => {
    const hex = value();
    square.style.setProperty("--hue", `hsl(${hsv.h} 100% 50%)`);
    ring.style.left = `${hsv.s * 100}%`;
    ring.style.top = `${(1 - hsv.v) * 100}%`;
    ring.style.background = hex;
    knob.style.left = `${(hsv.h / 360) * 100}%`;
    knob.style.background = `hsl(${hsv.h} 100% 50%)`;
    after.style.background = hex;
    square.setAttribute("aria-valuetext", `saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`);
    hue.setAttribute("aria-valuenow", String(Math.round(hsv.h)));
    if (!fromText) hexBox.value = hex;
  };

  // Drag on a surface: the first press jumps there, then the value follows.
  const drag = (target: HTMLElement, move: (fx: number, fy: number) => void) => {
    const at = (e: PointerEvent) => {
      const r = target.getBoundingClientRect();
      move(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
      paint();
    };
    target.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      target.classList.add("is-dragging");
      at(e);
    });
    target.addEventListener("pointermove", (e) => {
      if (target.hasPointerCapture(e.pointerId)) at(e);
    });
    for (const type of ["pointerup", "pointercancel"]) target.addEventListener(type, () => target.classList.remove("is-dragging"));
  };
  drag(square, (fx, fy) => (hsv = { ...hsv, s: fx, v: 1 - fy }));
  drag(hue, (fx) => (hsv = { ...hsv, h: Math.min(359.9, fx * 360) }));

  // Arrow keys for people without a pointer.
  square.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    hsv = { ...hsv, s: Math.min(1, Math.max(0, hsv.s + d[0])), v: Math.min(1, Math.max(0, hsv.v + d[1])) };
    paint();
  });
  hue.addEventListener("keydown", (e) => {
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    hsv = { ...hsv, h: (hsv.h + d * (e.shiftKey ? 15 : 3) + 360) % 360 };
    paint();
  });
  hexBox.addEventListener("input", () => {
    const hex = normaliseHex(hexBox.value);
    hexBox.classList.toggle("is-invalid", !hex);
    if (!hex) return;
    hsv = hexToHsv(hex);
    paint(true);
  });
  hexBox.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && normaliseHex(hexBox.value)) opts.onDone(value());
  });
  cancel.addEventListener("click", () => opts.onCancel());
  done.addEventListener("click", () => opts.onDone(value()));
  paint();
  return { el: root, value };
}
