import { drawStroke } from "./render";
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
export type State = {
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
  preview?: (v: number) => void,
) {
  const label = parent.ownerDocument.createElement("label");
  const input = parent.ownerDocument.createElement("input");
  const number = parent.ownerDocument.createElement("span");
  input.type = "range";
  input.setAttribute("aria-label", name);
  input.min = String(start);
  input.max = String(end);
  input.value = number.textContent = String(value);
  input.oninput = () => {
    number.textContent = input.value;
    preview?.(input.valueAsNumber);
  };
  // Touch WebViews may handle swipes outside the slider as sidebar drags.
  // Capture the pointer locally, leaving keyboard range input native.
  label.className = "iw-slider";
  let pointer: number | null = null;
  let initial = value;
  function slide(e: PointerEvent) {
    const bounds = input.getBoundingClientRect();
    if (!bounds.width) return;
    const ratio = (e.clientX - bounds.left) / bounds.width;
    input.valueAsNumber = Math.round(start + (end - start) * ratio);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  input.onpointerdown = (e) => {
    if (pointer !== null || e.button !== 0) return;
    e.preventDefault();
    initial = input.valueAsNumber;
    input.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    slide(e);
  };
  input.onpointermove = (e) => {
    if (pointer === e.pointerId) slide(e);
  };
  input.onpointerup = (e) => {
    if (pointer !== e.pointerId) return;
    slide(e);
    pointer = null;
    if (input.valueAsNumber !== initial)
      input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  input.onpointercancel = input.onlostpointercapture = (e) => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    input.valueAsNumber = initial;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "mousedown",
    "mousemove",
    "mouseup",
    "touchstart",
    "touchmove",
    "touchend",
    "touchcancel",
  ])
    label.addEventListener(
      type,
      (e) => {
        e.stopPropagation();
        if (type.startsWith("touch") && e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
  input.onchange = () => apply(input.valueAsNumber);
  label.append(name, input, number);
  parent.append(label);
}
const same = (a: Style, b: Style) =>
  a.color === b.color &&
  a.kind === b.kind &&
  a.size === b.size &&
  a.opacity === b.opacity;
// Render the same pressure curve and opacity as the writing surface.
function sample(parent: HTMLElement, label: string, small = false) {
  const canvas = parent.ownerDocument.createElement("canvas");
  canvas.className = small ? "iw-nib" : "iw-sample";
  if (small) canvas.setAttribute("aria-hidden", "true");
  else canvas.setAttribute("aria-label", label);
  const w = small ? 48 : 360,
    h = small ? 22 : 76;
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(2, 2);
  parent.append(canvas);
  return (style: Style) => {
    const marker = style.kind === "highlighter";
    const inset = marker ? 38 : small ? 5 : 18;
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, w, h);
    if (marker) {
      ctx.fillStyle = "#162944";
      ctx.font = "italic 30px serif";
      ctx.textAlign = "center";
      ctx.fillText("x² + y² = r²", w / 2, h / 2 + 10);
    }
    const points = Array.from({ length: 79 }, (_, i) => {
      const t = i / 78;
      return {
        x: inset + (w - 2 * inset) * t,
        y: h / 2 - Math.sin(t * Math.PI * 2) * (marker ? 3 : h * 0.22),
        p: Math.sin(Math.PI * t) ** 2,
      };
    });
    drawStroke(ctx, points, style);
  };
}

function option(
  parent: HTMLElement,
  prefs: Prefs,
  key: "autoShape" | "partial",
  label: string,
  save: () => void,
) {
  const toggle = button(parent, label, "", () => {
    prefs[key] = !prefs[key];
    paint();
    save();
  });
  function paint() {
    toggle.replaceChildren();
    setIcon(toggle, prefs[key] ? "check-square" : "square");
    toggle.append(label);
    pressed(toggle, prefs[key]);
  }
  paint();
}
function styleControls(
  parent: HTMLElement,
  prefs: Prefs,
  key: "pen" | "highlighter",
  save: () => void,
) {
  const style = prefs[key];
  const marker = key === "highlighter";
  const draw = sample(parent, "Stroke preview");
  const kinds = row(parent, "iw-row iw-kinds");
  kinds.hidden = marker;
  const nibs: {
    kind: "pen" | "mono";
    b: HTMLButtonElement;
    swatch: ReturnType<typeof sample>;
  }[] = [];
  if (!marker) {
    for (const [kind, id, title] of [
      ["pen", "Pressure", "Brush"],
      ["mono", "Uniform", "Fineliner"],
    ] as const) {
      const b = button(
        kinds,
        id,
        "",
        () => {
          style.kind = kind;
          commit();
        },
        title,
      );
      const swatch = sample(b, "", true);
      nibs.push({ kind, b, swatch });
    }
  }
  const colors = marker
    ? ["#ffcb23", "#fb884b", "#ee66b9", "#47d689", "#38bdf8", "#a78bfa"]
    : ["#162944", "#2863ce", "#008577", "#a763d5", "#c33943", "#d9641b"];
  const palette = row(parent, "iw-row iw-palette");
  const swatches = colors.map((color) => {
    const swatch = button(palette, "Use " + color, "", () => {
      style.color = color;
      commit();
    });
    swatch.style.setProperty("--iw-swatch", color);
    return swatch;
  });
  const custom = parent.ownerDocument.createElement("input");
  custom.type = "color";
  custom.setAttribute("aria-label", "Custom colour");
  custom.oninput = () => draw({ ...style, color: custom.value });
  custom.onchange = () => {
    style.color = custom.value;
    commit();
  };
  palette.append(custom);
  range(
    parent,
    "Width",
    marker ? 6 : 1,
    marker ? 64 : 16,
    style.size,
    (size) => {
      style.size = size;
      commit();
    },
    (size) => draw({ ...style, size }),
  );
  if (marker)
    range(
      parent,
      "Opacity %",
      5,
      100,
      Math.round((style.opacity ?? 0.38) * 100),
      (v) => {
        style.opacity = v / 100;
        commit();
      },
      (v) => draw({ ...style, opacity: v / 100 }),
    );
  const favs = row(parent, "iw-row iw-favourites");
  if (!parent.closest(".iw-floating"))
    option(parent, prefs, "autoShape", "Snap closed shapes", save);
  function refresh() {
    draw(style);
    for (const { kind, b, swatch } of nibs) {
      pressed(b, kind === style.kind);
      swatch({ ...style, kind, size: 4 });
    }
    custom.value = style.color;
    custom.classList.toggle("iw-chosen", !colors.includes(style.color));
    swatches.forEach((b, i) => pressed(b, style.color === colors[i]));
    favs.replaceChildren();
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
          commit();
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
          Object.assign(style, f);
          style.opacity = f.opacity;
          for (const control of parent.querySelectorAll<HTMLInputElement>(
            'input[type="range"]',
          )) {
            control.value = String(
              control.getAttribute("aria-label") === "Width"
                ? style.size
                : Math.round((style.opacity ?? 0.38) * 100),
            );
            control.dispatchEvent(new Event("input"));
          }
          commit();
        },
        String(f.size),
      );
      fav.style.setProperty("--iw-swatch", f.color);
      pressed(fav, same(style, f));
    }
  }
  function commit() {
    refresh();
    save();
  }
  refresh();
}
export function toolbar(
  root: HTMLElement,
  title: string,
  prefs: Prefs,
  disabled: string[],
  action: (name: Action) => void,
  paper?: (p: Paper) => void,
) {
  const native = !paper;
  let state: State;
  let panel: Panel | null = null;
  const head = row(root, "iw-head");
  root.prepend(head);
  if (!native) row(head, "iw-title").textContent = title;
  const strip = row(head, "iw-strip");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "Ink tools");
  const right = native ? strip : row(head, "iw-end");
  const selection = row(native ? head : root, "iw-selection");
  const popup = row(head, "iw-popup");
  if (!native) {
    let dragged = false;
    const dock = button(right, "Move toolbar to bottom", "panel-bottom", () => {
      if (!dragged) toggleDock();
    });
    function toggleDock() {
      close();
      const bottom = root.classList.toggle("iw-dock-bottom");
      dock.setAttribute(
        "aria-label",
        bottom ? "Move toolbar to top" : "Move toolbar to bottom",
      );
      dock.replaceChildren();
      setIcon(dock, bottom ? "panel-top" : "panel-bottom");
    }
    dock.className = "iw-dock";
    // For fixed sheets a drag snaps to an edge, keeping all the ink clear.
    // Capture keeps ordinary taps and keyboard clicks on the same action.
    let origin: number | undefined;
    dock.onpointerdown = (e) => {
      if (e.button || origin !== undefined) return;
      dock.setPointerCapture(e.pointerId);
      origin = e.clientY;
      dragged = false;
    };
    dock.onpointermove = (e) => {
      if (origin === undefined || !dock.hasPointerCapture(e.pointerId)) return;
      const rect = root.getBoundingClientRect();
      const delta = e.clientY - origin;
      if (Math.abs(delta) > 6)
        head.style.transform =
          "translateY(" +
          Math.max(
            -head.offsetTop,
            Math.min(
              (delta * root.clientHeight) / rect.height,
              root.clientHeight - head.offsetTop - head.offsetHeight,
            ),
          ) +
          "px)";
    };
    dock.onkeydown = () => {
      dragged = false;
    };
    dock.onpointerup = (e) => {
      if (origin === undefined || !dock.hasPointerCapture(e.pointerId)) return;
      dragged = Math.abs(e.clientY - origin) > 6;
      if (!dragged) return;
      const rect = root.getBoundingClientRect();
      if (
        e.clientY > rect.top + rect.height / 2 !==
        root.classList.contains("iw-dock-bottom")
      )
        toggleDock();
    };
    dock.onlostpointercapture = () => {
      origin = undefined;
      head.style.removeProperty("transform");
    };
  }
  selection.hidden = popup.hidden = true;
  function close() {
    panel = null;
    popup.hidden = true;
    settings.setAttribute("aria-expanded", "false");
    sheets?.setAttribute("aria-expanded", "false");
  }
  function perform(command: Action) {
    close();
    action(command);
  }
  function show(next: Panel) {
    panel = next;
    popup.hidden = false;
    settings.setAttribute("aria-expanded", String(next !== "Paper"));
    sheets?.setAttribute("aria-expanded", String(next === "Paper"));
    popup.replaceChildren();
    popup.scrollTop = 0;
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
    } else if (next === "Paper" && paper) {
      const grid = row(popup, "iw-choices");
      for (const [value, label, icon] of [
        ["default", "Default", "palette"],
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
      const kinds = row(popup);
      for (const rectangle of [false, true]) {
        const name = rectangle ? "Rectangle" : "Freeform";
        pressed(
          button(
            kinds,
            name,
            rectangle ? "square" : "lasso",
            () => {
              prefs.rectangle = rectangle;
              save();
            },
            name,
          ),
          rectangle === prefs.rectangle,
        );
      }
      option(popup, prefs, "partial", "Include partial strokes", () =>
        action("settings"),
      );
      popup.append(
        "Tap to select a stroke. Drag inside the selection to move it or pull the handle to resize.",
      );
    } else
      styleControls(popup, prefs, next === "Pen" ? "pen" : "highlighter", () =>
        action("settings"),
      );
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
  // Keep the common pen colours and pinned nibs directly reachable.
  const shortcuts = native ? row(strip, "iw-quick") : null;
  let lastQuick = "";
  function quickStyles() {
    if (!shortcuts) return;
    const marker = prefs.mode === "Highlighter";
    const key = marker ? "highlighter" : "pen";
    const style = prefs[key];
    const next = JSON.stringify([prefs.mode, style, prefs.favourites]);
    if (next === lastQuick) return;
    lastQuick = next;
    shortcuts.replaceChildren();
    const saved = prefs.favourites.filter(
      (f) =>
        !disabled.includes(f.kind === "highlighter" ? "Highlighter" : "Pen"),
    );
    const colors = marker
      ? ["#ffcb23", "#ee66b9", "#38bdf8"]
      : ["#162944", "#c33943", "#2863ce"];
    const values = [
      ...saved,
      ...colors
        .map((color) => ({ ...style, color }))
        .filter((candidate) => !saved.some((f) => same(candidate, f))),
    ].slice(0, Math.max(3, saved.length));
    for (const [i, f] of values.entries()) {
      const penKey = f.kind === "highlighter" ? "highlighter" : "pen";
      const label =
        (i < saved.length ? "Favourite " : "Quick ") +
        f.kind +
        " " +
        f.color +
        " · " +
        f.size;
      const b = button(shortcuts, label, "", () => {
        prefs[penKey] = { ...f };
        prefs.mode = penKey === "highlighter" ? "Highlighter" : "Pen";
        perform("settings");
      });
      b.title = label;
      b.style.setProperty("--iw-quick-color", f.color);
      b.style.setProperty(
        "--iw-quick-width",
        Math.max(8, Math.min(21, f.size + 9)) + "px",
      );
      pressed(b, (prefs.mode === "Pen" || marker) && same(style, f));
    }
  }
  const settings = button(
    strip,
    "Tool options",
    "sliders-horizontal",
    () => toggle(prefs.mode),
    native ? "Options" : "",
  );
  const sheets =
    paper && button(strip, "Paper", "book-open", () => toggle("Paper"));
  const undo = button(strip, "Undo", "undo-2", () => perform("undo"));
  const redo = button(strip, "Redo", "redo-2", () => perform("redo"));
  const launch = button(right, "Tour", "help-circle", () => {}, "Tour");
  const disposeGuide = guide(root, launch, () => {
    close();
    const regions = root.querySelector<HTMLElement>(".iw-regions");
    if (regions) regions.hidden = true;
  });
  const links =
    !native &&
    button(right, "Linked equations", "link", () => perform("links"));
  const count = right.ownerDocument.createElement("span");
  if (links) {
    links.append(count);
    button(
      right,
      root.closest(".iw-inline") ? "Save" : "Save & close",
      "check",
      () => perform("save"),
      "Save",
    ).className = "iw-save";
  }

  for (const [command, label, icon] of [
    ["link", "Link note", "link"],
    ["duplicate", "Duplicate", "copy"],
    ["delete", "Delete", "trash-2"],
    ["deselect", "Deselect", "x"],
  ] as const)
    if (!native || command !== "link")
      button(selection, label, icon, () => perform(command), label);

  // Dismiss without swallowing the first pen stroke after a settings change.
  const owner = root.closest<HTMLElement>(".iw-editor") ?? root;
  const outside = (e: PointerEvent) => {
    if (panel && !head.contains(e.target as Node)) close();
  };
  owner.addEventListener("pointerdown", outside, true);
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
    quickStyles();
    undo.disabled = !s.undo;
    redo.disabled = !s.redo;
    if (links) links.disabled = !s.links;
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
  const detach = native
    ? moveTools(root, head, strip, popup, close)
    : undefined;
  return {
    update,
    dispose() {
      owner.removeEventListener("pointerdown", outside, true);
      detach?.();
      disposeGuide();
    },
  };
}

// Keep one copy of the toolbar controls and help in both editors. Native
// editing owns placement, saving and links via the review panel.
export function floating(
  host: HTMLElement,
  prefs: Prefs,
  disabled: string[],
  action: (a: Action) => void,
) {
  const wrapper = row(host, "iw-pad iw-floating");
  host.prepend(wrapper);
  const root = row(wrapper, "modal-content");
  const tools = toolbar(root, "", prefs, disabled, action);
  return {
    update: tools.update,
    dispose() {
      tools.dispose();
      wrapper.remove();
    },
  };
}

function moveTools(
  root: HTMLElement,
  head: HTMLElement,
  strip: HTMLElement,
  popup: HTMLElement,
  close: () => void,
) {
  const host = root.closest<HTMLElement>(".iw-editor")!;
  let x: number | undefined,
    y = 8;
  let drag: { id: number; dx: number; dy: number } | undefined;
  const grip = button(strip, "Move tools", "grip-vertical", () => {});
  grip.className = "iw-grip";
  strip.prepend(grip);
  const position = (e: PointerEvent) => {
    const rect = root.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * root.clientWidth) / rect.width,
      y: ((e.clientY - rect.top) * root.clientHeight) / rect.height,
    };
  };
  function place() {
    const w = root.clientWidth,
      h = root.clientHeight;
    if (!w || !h) return;
    const review = host.querySelector<HTMLElement>(".iw-review");
    const rect = root.getBoundingClientRect();
    const edge =
      review && review.offsetHeight
        ? ((review.getBoundingClientRect().top - rect.top) * h) / rect.height
        : h;
    const available = Math.max(0, Math.min(h, edge));
    const left = Math.max(
      4,
      Math.min(x ?? (w - head.offsetWidth) / 2, w - head.offsetWidth - 4),
    );
    const top = Math.max(4, Math.min(y, available - head.offsetHeight - 6));
    head.style.left = left + "px";
    head.style.top = top + "px";
    const below = available - top - head.offsetHeight;
    const up = top > below;
    head.classList.toggle("iw-up", up);
    popup.style.maxHeight = Math.max(0, Math.max(top, below) - 12) + "px";
  }
  grip.onpointerdown = (e) => {
    if (drag || e.button !== 0) return;
    close();
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const p = position(e);
    drag = {
      id: e.pointerId,
      dx: p.x - head.offsetLeft,
      dy: p.y - head.offsetTop,
    };
  };
  grip.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = position(e);
    x = p.x - drag.dx;
    y = p.y - drag.dy;
    place();
  };
  grip.onpointerup =
    grip.onpointercancel =
    grip.onlostpointercapture =
      (e) => {
        if (e.pointerId === drag?.id) {
          x = head.offsetLeft;
          y = head.offsetTop;
          drag = undefined;
        }
      };
  grip.onkeydown = (e) => {
    if (
      !["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home"].includes(
        e.key,
      )
    )
      return;
    e.stopPropagation();
    e.preventDefault();
    if (e.key === "Home") {
      x = undefined;
      y = 8;
    } else {
      x =
        head.offsetLeft +
        (e.key === "ArrowRight" ? 32 : e.key === "ArrowLeft" ? -32 : 0);
      y =
        head.offsetTop +
        (e.key === "ArrowDown" ? 32 : e.key === "ArrowUp" ? -32 : 0);
    }
    place();
  };
  const observer = new ResizeObserver(place);
  observer.observe(root);
  observer.observe(head);
  const review = host.querySelector<HTMLElement>(".iw-review");
  if (review) observer.observe(review);
  place();
  return () => observer.disconnect();
}
