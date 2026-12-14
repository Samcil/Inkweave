// The same explanation is used for quick hints and the guided walkthrough.
const hints: Record<string, string> = {
  Tour: "Explore each highlighted tool. During the tour, tap any toolbar icon to jump to its explanation.",
  Pen: "Write on the sheet with your pen or mouse. Tap Pen again to pick a colour, change width or pin a favourite.",
  "Tool options":
    "Open settings for the selected tool. Try Brush for a natural stroke or Fineliner for constant width.",
  Highlighter:
    "Sweep over a word or equation. Tap again to adjust colour, width and opacity.",
  Eraser:
    "Rub out part of a line with Area, or switch to Whole stroke. Hold the side button to erase temporarily. Look for “Button held” below the sheet. Release to resume writing.",
  Lasso:
    "Tap one stroke or circle several. Tap Lasso again for a rectangular selection or to include partial strokes. Drag inside to move, pull the corner to resize, or choose Link note to connect an equation.",
  "Link note":
    "Choose an existing note. Save to add a highlighted excerpt and an Obsidian link below your writing.",
  Duplicate:
    "Make a separate copy of the selected ink. Drag it to a new position. Links stay with the original.",
  Delete:
    "Remove the selected strokes. Unlink linked equations first. Undo restores a deletion.",
  Deselect: "Clear the selection and leave your ink in place.",
  Shape:
    "Sketch a line, rectangle, ellipse or triangle in Auto. Tap Shape again to choose a specific shape or arrow, then drag to draw it.",
  Paper:
    "Use Default for the note background or choose plain, dotted, ruled or grid paper. Try Grid for plotting coordinates.",
  Undo: "Reverse the last edit in this session. In full screen, use Ctrl or ⌘ with Z.",
  Redo: "Restore the last edit you undid. In full screen, use Ctrl or ⌘ with Shift and Z.",
  "Linked equations":
    "After linking ink, open this list to find an equation, copy a return link or unlink it. The number shows how many are linked.",
  Save: "Save the ink in this note now and keep writing here. Changes also save automatically. Check the status below your writing.",
  "Save & close":
    "Save your ink and links in this note. Use the full-screen command to return. Undo history ends when the pad closes.",
  "Copy return link":
    "Copy a link to this exact equation. Paste it into another note to jump back here.",
  Unlink:
    "Remove the generated link and excerpt when you save. Your strokes stay on the page.",
  "Move tools":
    "Drag the grip to move the palette or use arrow keys. Home returns the palette to the top.",
  "Move toolbar to bottom":
    "Tap or drag down to dock the controls below the paper.",
  "Move toolbar to top": "Tap or drag up to dock the controls above the paper.",
  "Add page":
    "Append a new writing page at the end of this note, using the same paper.",
  Freeform: "Circle your selection with the pen.",
  "Include partial strokes":
    "Include strokes that cross the selection boundary.",
  "Snap closed shapes":
    "Straighten large triangles and boxes when you lift the pen. Turn this off for freehand writing.",
  Pressure: "Press harder with a supported pen to make a thicker line.",
  Uniform: "Keep line width constant as you write.",
  "Pin style":
    "Keep this style in your favourites. You can pin up to four pen and marker styles.",
  Unpin: "Remove this favourite without changing any ink.",
  Area: "Erase only the parts of strokes you touch.",
  "Whole stroke": "Remove each entire stroke the eraser touches.",
  "Highlights only": "Protect your pen strokes while erasing marker ink.",
  Auto: "Recognise simple shapes when you lift the pen. Uncertain sketches stay freehand.",
  Line: "Drag between two points to draw a straight line.",
  Arrow: "Drag towards the point you want the arrow to indicate.",
  Rectangle: "Drag from one corner to the opposite corner.",
  Ellipse: "Drag across a box to fit an oval inside it.",
  Triangle:
    "Drag from the top corner of the bounding box to the opposite corner.",
  Default: "Show the note background behind your ink.",
  Plain: "Use a blank sheet without guides.",
  Dots: "Use light dots to align writing and diagrams.",
  Ruled: "Add horizontal lines for handwriting.",
  Grid: "Add a square grid for graphs and diagrams.",
  "Custom colour": "Choose a colour outside the preset palette.",
  Width: "Change the thickness of new strokes.",
  Radius: "Change the size of the eraser.",
  "Opacity %":
    "Lower this value to see more of the writing under your highlights.",
};
const order = [
  "Pen",
  "Tool options",
  "Highlighter",
  "Eraser",
  "Lasso",
  "Link note",
  "Duplicate",
  "Delete",
  "Deselect",
  "Shape",
  "Paper",
  "Undo",
  "Redo",
  "Linked equations",
  "Move tools",
  "Move toolbar to bottom",
  "Move toolbar to top",
  "Add page",
  "Save",
  "Save & close",
];

function label(el: HTMLElement) {
  return el.getAttribute("aria-label") || el.textContent?.trim() || "";
}
function description(name: string) {
  if (name.startsWith("Equation ")) return "Select this equation on the sheet.";
  if (name.startsWith("Use #")) return "Set the colour for new strokes.";
  return hints[name] ?? "";
}

export function guide(
  root: HTMLElement,
  launch: HTMLButtonElement,
  prepare: () => void,
) {
  const doc = root.ownerDocument;
  const native = root.closest(".iw-floating");
  const help = (name: string) => {
    if (native && (name.startsWith("Favourite ") || name.startsWith("Quick ")))
      return (
        "Switch to " +
        name.toLowerCase() +
        ". Pin a style in Options to keep it here."
      );
    if (native && name === "Pen")
      return "Write over the note, then use the review panel to insert your work. Tap Pen again to change colour or width.";
    if (native && name === "Lasso")
      return "Select strokes by circling them. Drag the selection to move it or pull its corner to resize.";
    if (native && name === "Eraser")
      return "Use Area for part of a line or Whole stroke for complete strokes. Hold a supported pen button to erase temporarily.";
    if (native && name === "Delete")
      return "Remove the selected ink. Undo restores your strokes.";
    return description(name);
  };
  const tip = root.createDiv("iw-hint");
  tip.id = "iw-hint-" + crypto.randomUUID();
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  const layer = root.createDiv("iw-tour");
  layer.hidden = true;
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-label", "Inkweave tour");
  layer.setAttribute("aria-modal", "true");
  const spot = layer.createDiv("iw-spot");
  const card = layer.createDiv("iw-card");
  const content = card.createDiv("iw-message");
  content.setAttribute("aria-live", "polite");
  content.setAttribute("aria-atomic", "true");
  const progress = content.createDiv("iw-step");
  const jump = card.createEl("select", {
    cls: "iw-jump",
    attr: { "aria-label": "Jump to tool" },
  });
  card.prepend(jump);
  jump.onchange = () => show(jump.selectedIndex);
  const heading = content.createEl("strong");
  const body = content.createEl("p");
  const nav = card.createDiv("iw-nav");
  function control(name: string, run: () => void) {
    const b = nav.createEl("button", { text: name });
    b.type = "button";
    b.onclick = run;
    return b;
  }
  control("End tour", stop);
  const back = control("Back", () => show(index - 1));
  const next = control("Next", () =>
    index + 1 === steps.length ? stop() : show(index + 1),
  );
  next.className = "iw-save";
  let index = 0,
    steps: HTMLElement[] = [];
  let current: HTMLElement | undefined, timer: number | undefined;
  const win = doc.defaultView!;
  function hide() {
    win.clearTimeout(timer);
    current?.classList.remove("iw-hinted");
    current?.removeAttribute("aria-describedby");
    current = undefined;
    tip.hidden = true;
  }
  function place(el: HTMLElement, target: HTMLElement) {
    // Canvas scales the entire card. Project viewport coordinates back into
    // the local CSS pixels used by absolute positioning and offsetWidth.
    const bounds = root.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const sx = root.offsetWidth / bounds.width;
    const sy = root.offsetHeight / bounds.height;
    const b = target.getBoundingClientRect();
    const center = (b.left + b.width / 2 - bounds.left) * sx;
    // Leave the entire toolbar tappable when it wraps to two rows.
    const row = target.closest(".iw-head")?.getBoundingClientRect();
    const anchor = el === card && row ? row : b;
    const above = (anchor.top - bounds.top) * sy,
      below = (bounds.bottom - anchor.bottom) * sy;
    const under = below >= above;
    const available = Math.max(0, Math.max(above, below) - 24);
    el.style.maxHeight = available + "px";
    const x = Math.max(
      8,
      Math.min(
        center - el.offsetWidth / 2,
        root.offsetWidth - el.offsetWidth - 8,
      ),
    );
    el.style.left = x + "px";
    el.style.top =
      (under
        ? (anchor.bottom - bounds.top) * sy + 14
        : above - el.offsetHeight - 14) + "px";
    if (el === card) {
      spot.style.left = (b.left - bounds.left) * sx - 3 + "px";
      spot.style.top = (b.top - bounds.top) * sy - 3 + "px";
      spot.style.width = b.width * sx + 6 + "px";
      spot.style.height = b.height * sy + 6 + "px";
    }
  }
  function hint(el: HTMLElement, delay: number) {
    if (!layer.hidden || current === el) return;
    hide();
    const name = label(el);
    if (!name) return;
    current = el;
    timer = win.setTimeout(() => {
      if (!el.isConnected || !el.getClientRects().length) return hide();
      tip.replaceChildren();
      tip.createEl("strong", { text: name });
      const detail = help(name);
      if (detail) tip.createDiv().textContent = detail;
      el.classList.add("iw-hinted");
      el.setAttribute("aria-describedby", tip.id);
      tip.hidden = false;
      place(tip, el);
    }, delay);
  }
  const target = (e: Event) =>
    (e.target as Element).closest<HTMLElement>("button,input");
  function hover(e: PointerEvent) {
    const el = target(e);
    if (el && e.pointerType !== "touch" && !e.buttons) hint(el, 220);
  }
  root.addEventListener("pointerover", hover);
  root.addEventListener("pointermove", hover);
  root.addEventListener("pointerout", (e) => {
    if (current && !current.contains(e.relatedTarget as Node | null)) hide();
  });
  root.addEventListener("focusin", (e) => {
    const el = target(e);
    if (el?.matches(":focus-visible")) hint(el, 0);
  });
  root.addEventListener("focusout", hide);
  root.addEventListener("pointerdown", hide, true);
  root.addEventListener("scroll", hide, true);
  function show(i: number) {
    if (i < 0 || i >= steps.length) return;
    index = i;
    jump.selectedIndex = i;
    const name = label(steps[i]);
    progress.textContent = "INKWEAVE   ·   " + (i + 1) + " / " + steps.length;
    heading.textContent = name;
    body.textContent =
      help(name) +
      (i === 0
        ? " Tap any toolbar icon during the tour to explore it safely."
        : "");
    back.disabled = i === 0;
    next.textContent = i === steps.length - 1 ? "Finish" : "Next";
    card.scrollTop = 0;
    place(card, steps[i]);
    if (back.disabled && doc.activeElement === back) next.focus();
  }
  function stop() {
    layer.hidden = true;
    launch.setAttribute("aria-expanded", "false");
    launch.focus({ preventScroll: true });
    hide();
  }
  launch.setAttribute("aria-haspopup", "dialog");
  launch.setAttribute("aria-expanded", "false");
  launch.onclick = () => {
    hide();
    prepare();
    const buttons = Array.from(
      root.querySelectorAll<HTMLElement>(
        ".iw-head button, .iw-selection button, .iw-add-page",
      ),
    );
    steps = order.flatMap((name) =>
      buttons.filter((b) => label(b) === name && b.getClientRects().length),
    );
    if (!steps.length) return;
    jump.replaceChildren();
    steps.forEach((el, i) =>
      jump.createEl("option", { text: i + 1 + " · " + label(el) }),
    );
    launch.setAttribute("aria-expanded", "true");
    layer.hidden = false;
    show(0);
    next.focus({ preventScroll: true });
  };
  // The layer intercepts taps, even on disabled tools. Never activate the
  // underlying control or send demonstration strokes to the notebook.
  layer.onclick = (e) => {
    if (card.contains(e.target as Node)) return;
    const hit = (el: HTMLElement) => {
      const b = el.getBoundingClientRect();
      return (
        e.clientX >= b.left &&
        e.clientX <= b.right &&
        e.clientY >= b.top &&
        e.clientY <= b.bottom
      );
    };
    const destination = steps.findIndex(hit);
    if (destination < 0) stop();
    else show(destination);
  };
  function key(e: KeyboardEvent) {
    if (layer.hidden) {
      if (e.key === "Escape" && !tip.hidden) {
        hide();
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    e.stopPropagation();
    if (e.key === "Escape") stop();
    else if (e.target === jump && e.key !== "Tab") return;
    else if (e.key === "ArrowRight") show(index + 1);
    else if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "Tab") {
      if (e.shiftKey && doc.activeElement === jump) next.focus();
      else if (!e.shiftKey && doc.activeElement === next) jump.focus();
      else return;
    } else return;
    e.preventDefault();
  }
  doc.addEventListener("keydown", key, true);
  const resize = new ResizeObserver(() => {
    hide();
    if (!layer.hidden) place(card, steps[index]);
  });
  resize.observe(root);
  return () => {
    hide();
    resize.disconnect();
    doc.removeEventListener("keydown", key, true);
  };
}
