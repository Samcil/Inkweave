import { guide } from "./guide";
import { setIcon } from "obsidian";
import type { Prefs } from "./preferences";
import type { Paper, Style } from "./model";
export type Action =
  | "settings"
  | "undo"
  | "redo"
  | "delete"
  | "duplicate"
  | "save"
  | "links"
  | "link"
  | "deselect";
type State = {
  undo: boolean;
  redo: boolean;
  selection: boolean;
  paper: Paper;
  links: number;
};
type Panel = Prefs["mode"] | "Paper";
const modes: [Prefs["mode"], string][] = [
  ["Pen", "pen-tool"],
  ["Highlighter", "highlighter"],
  ["Eraser", "eraser"],
  ["Lasso", "lasso"],
  ["Shape", "shapes"],
];
function row(parent: HTMLElement, cls = "iw-row") {
  const el = parent.ownerDocument.createElement("div");
  el.className = cls;
  parent.append(el);
  return el;
}
function button(
  parent: HTMLElement,
  label: string,
  icon: string,
  click: () => void,
  text = "",
) {
  const b = parent.ownerDocument.createElement("button");
  b.type = "button";

  b.setAttribute("aria-label", label);
  if (icon) setIcon(b, icon);
  if (text) b.append(text);
  b.onclick = click;
  parent.append(b);
  return b;
}
function pressed(b: HTMLElement, value: boolean) {
  b.setAttribute("aria-pressed", String(value));
}
function range(
  parent: HTMLElement,
  name: string,
  start: number,
  end: number,
  value: number,
  apply: (v: number) => void,
) {
  const label = parent.ownerDocument.createElement("label");
  const input = parent.ownerDocument.createElement("input");
  const number = parent.ownerDocument.createElement("span");
  input.type = "range";
  input.setAttribute("aria-label", name);
  input.min = String(start);
  input.max = String(end);
  input.value = number.textContent = String(value);
  input.oninput = () => (number.textContent = input.value);
  input.onchange = () => apply(input.valueAsNumber);
  label.append(name, input, number);
  parent.append(label);
}
const same = (a: Style, b: Style) =>
  a.color === b.color &&
  a.kind === b.kind &&
  a.size === b.size &&
  a.opacity === b.opacity;
function styleControls(
  parent: HTMLElement,
  prefs: Prefs,
  key: "pen" | "highlighter",
  save: () => void,
) {
  const style = prefs[key];
  const marker = key === "highlighter";
  if (!marker) {
    const kinds = row(parent);
    for (const [kind, label] of [
      ["pen", "Pressure"],
      ["mono", "Uniform"],
    ] as const) {
      pressed(
        button(
          kinds,
          label,
          "",
          () => {
            style.kind = kind;
            save();
          },
          label,
        ),
        style.kind === kind,
      );
    }
  }
  const colors = marker
    ? ["#ffcb23", "#fb884b", "#ee66b9", "#47d689", "#38bdf8", "#a78bfa"]
    : ["#162944", "#2863ce", "#008577", "#a763d5", "#c33943", "#d9641b"];
  const palette = row(parent, "iw-row iw-palette");
  for (const color of colors) {
    const swatch = button(palette, "Use " + color, "", () => {
      style.color = color;
      save();
    });
    swatch.style.setProperty("--iw-swatch", color);
    pressed(swatch, style.color === color);
  }
  const custom = parent.ownerDocument.createElement("input");
  custom.type = "color";
  custom.value = style.color;
  custom.setAttribute("aria-label", "Custom colour");

  custom.onchange = () => {
    style.color = custom.value;
    save();
  };
  palette.append(custom);
  range(parent, "Width", marker ? 6 : 1, marker ? 64 : 16, style.size, (v) => {
    style.size = v;
    save();
  });
  if (marker)
    range(
      parent,
      "Opacity %",
      5,
      100,
      Math.round((style.opacity ?? 0.38) * 100),
      (v) => {
        style.opacity = v / 100;
        save();
      },
    );
  const favs = row(parent, "iw-row iw-favourites");
  const saved = prefs.favourites.some((f) => same(f, style));
  const label = saved ? "Unpin" : "Pin style";
  pressed(
    button(
      favs,
      label,
      "star",
      () => {
        prefs.favourites = saved
          ? prefs.favourites.filter((f) => !same(f, style))
          : [{ ...style }, ...prefs.favourites].slice(0, 4);
        save();
      },
      label,
    ),
    saved,
  );
  for (const f of prefs.favourites) {
    if ((f.kind === "highlighter") !== marker) continue;
    const fav = button(
      favs,
      f.kind + ", width " + f.size + ", " + f.color,
      marker ? "highlighter" : "pen-tool",
      () => {
        prefs[key] = { ...f };
        save();
      },
      String(f.size),
    );
    fav.style.setProperty("--iw-swatch", f.color);
    pressed(fav, same(style, f));
  }
}
export function toolbar(
  root: HTMLElement,
  title: string,
  prefs: Prefs,
  disabled: string[],
  action: (name: Action) => void,
  paper: (p: Paper) => void,
) {
  let state: State;
  let panel: Panel | null = null;
  const head = row(root, "iw-head");
  root.prepend(head);
  const name = row(head, "iw-title");
  name.textContent = title;
  const strip = row(head, "iw-strip");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "Ink tools");
  const right = row(head, "iw-end");
  const selection = row(root, "iw-selection");
  const popup = row(head, "iw-popup");
  selection.hidden = popup.hidden = true;
  function close() {
    panel = null;
    popup.hidden = true;
    settings.setAttribute("aria-expanded", "false");
    sheets.setAttribute("aria-expanded", "false");
  }
  function perform(command: Action) {
    close();
    action(command);
  }
  function show(next: Panel) {
    panel = next;
    popup.hidden = false;
    settings.setAttribute("aria-expanded", String(next !== "Paper"));
    sheets.setAttribute("aria-expanded", String(next === "Paper"));
    popup.replaceChildren();
    const header = row(popup, "iw-row iw-panel-title");
    header.append(next);
    button(header, "Close options", "x", close);
    const save = () => {
      action("settings");
      show(next);
    };
    if (next === "Eraser") {
      const kinds = row(popup);
      for (const whole of [false, true]) {
        const label = whole ? "Whole stroke" : "Area";
        pressed(
          button(
            kinds,
            label,
            "",
            () => {
              prefs.whole = whole;
              save();
            },
            label,
          ),
          prefs.whole === whole,
        );
      }
      range(popup, "Radius", 2, 60, prefs.radius, (v) => {
        prefs.radius = v;
        save();
      });
      const filter = "Highlights only";
      pressed(
        button(
          popup,
          filter,
          prefs.highlightsOnly ? "check-square" : "square",
          () => {
            prefs.highlightsOnly = !prefs.highlightsOnly;
            save();
          },
          filter,
        ),
        prefs.highlightsOnly,
      );
    } else if (next === "Shape") {
      const grid = row(popup, "iw-choices");
      for (const [value, label, icon] of [
        ["auto", "Auto", "wand"],
        ["line", "Line", "minus"],
        ["arrow", "Arrow", "arrow-up-right"],
        ["rectangle", "Rectangle", "square"],
        ["ellipse", "Ellipse", "circle"],
        ["triangle", "Triangle", "triangle"],
      ] as const)
        pressed(
          button(
            grid,
            label,
            icon,
            () => {
              prefs.shape = value;
              perform("settings");
            },
            label,
          ),
          prefs.shape === value,
        );
    } else if (next === "Paper") {
      const grid = row(popup, "iw-choices");
      for (const [value, label, icon] of [
        ["plain", "Plain", "file"],
        ["dots", "Dots", "grip"],
        ["ruled", "Ruled", "align-justify"],
        ["grid", "Grid", "grid"],
      ] as const)
        pressed(
          button(
            grid,
            label,
            icon,
            () => {
              close();
              paper(value);
            },
            label,
          ),
          state.paper === value,
        );
    } else if (next === "Lasso") {
      popup.append(
        "Tap a stroke or circle several. Drag inside the selection to move it. Drag the handle to resize.",
      );
    } else
      styleControls(popup, prefs, next === "Pen" ? "pen" : "highlighter", save);
  }
  function toggle(value: Panel) {
    if (panel === value) close();
    else show(value);
  }
  const tools = modes
    .filter(([mode]) => !disabled.includes(mode))
    .map(([mode, icon]) => {
      const b = button(strip, mode, icon, () => {
        if (prefs.mode === mode) {
          toggle(mode);
          return;
        }
        prefs.mode = mode;
        perform("settings");
      });
      return { mode, b };
    });
  const settings = button(strip, "Tool options", "sliders-horizontal", () =>
    toggle(prefs.mode),
  );
  const sheets = button(strip, "Paper", "book-open", () => toggle("Paper"));
  const undo = button(strip, "Undo", "undo-2", () => perform("undo"));
  const redo = button(strip, "Redo", "redo-2", () => perform("redo"));
  const launch = button(right, "Tour", "help-circle", () => {}, "Tour");
  const dispose = guide(root, launch, () => {
    close();
    const regions = root.querySelector<HTMLElement>(".iw-regions");
    if (regions) regions.hidden = true;
  });
  const links = button(right, "Linked equations", "link", () =>
    perform("links"),
  );
  const count = right.ownerDocument.createElement("span");
  links.append(count);
  button(
    right,
    root.closest(".iw-inline") ? "Save" : "Save & close",
    "check",
    () => perform("save"),
    "Save",
  ).className = "iw-save";

  for (const [command, label, icon] of [
    ["link", "Link note", "link"],
    ["duplicate", "Duplicate", "copy"],
    ["delete", "Delete", "trash-2"],
    ["deselect", "Deselect", "x"],
  ] as const)
    button(selection, label, icon, () => perform(command), label);

  // Dismiss without swallowing the first pen stroke after a settings change.
  root.addEventListener(
    "pointerdown",
    (e) => {
      if (panel && !head.contains(e.target as Node)) close();
    },
    { capture: true },
  );
  root.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && panel) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    },
    { capture: true },
  );
  function update(s: State) {
    state = s;
    undo.disabled = !s.undo;
    redo.disabled = !s.redo;
    links.disabled = !s.links;
    count.textContent = String(s.links);
    selection.hidden = !s.selection;
    for (const { b, mode } of tools) {
      pressed(b, prefs.mode === mode);
      if (mode === "Pen" || mode === "Highlighter")
        b.style.setProperty(
          "--iw-swatch",
          (mode === "Pen" ? prefs.pen : prefs.highlighter).color,
        );
    }
  }
  return { update, dispose };
}
