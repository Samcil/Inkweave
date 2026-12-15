// The template gallery: Samsung Notes' page templates and Notability's
// "My templates" in one panel. Categories along the top, a paper colour row,
// live previews, and the person's own templates with import and "save this
// page". Used for adding a page and for changing the page in view.
import { PAPER_GROUPS, PAPER_NAMES } from "../core/paper";
import { paperTemplate, type Template } from "../core/template";
import { TINTS, type NamedTint, type Page, type Tint } from "../core/types";
import { colourEditor } from "./colour-picker";
import { Tips, el, iconButton, toggle } from "./ui";

/** Where the person's own templates live (the host's vault folder, or the demo's storage). */
export type TemplateStore = {
  list(): Promise<Template[]>;
  /** Keep `page` as a template called `name`. */
  save(name: string, page: Page): Promise<Template>;
  remove(id: string): Promise<void>;
  /** Keep an image or PDF chosen on this device as a template (a PDF gives its first page). */
  importFile?(file: File): Promise<Template | undefined>;
};

export type GalleryHost = {
  /** The page in view: its look is what the gallery starts from. */
  page(): Page;
  store?: TemplateStore;
  /** Draw a page's preview (paper colour, pattern, background, ink) into a canvas `cssWidth` wide. */
  preview(canvas: HTMLCanvasElement, page: Page, cssWidth: number): void;
  /** Add a page made from the template. */
  add?(t: Template, tint: Tint | null, where: "after" | "end"): void;
  /** Give the page in view, or every page, the template's look. */
  apply?(t: Template, tint: Tint | null, scope: "page" | "all"): void;
  /** Change only the paper colour of the page in view, or of every page. */
  recolour?(tint: Tint | null, scope: "page" | "all"): void;
  /** Make a template from the page in view. */
  saveCurrent?(name: string, keepInk: boolean): Promise<void>;
  status(text: string): void;
};

const TINT_NAMES: Record<NamedTint, string> = { cream: "Cream", mint: "Mint", sky: "Sky", rose: "Rose", slate: "Slate" };
/** Samsung-like paper colours beyond the theme's named ones: white, pastels, then dark pages for light ink. */
export const PAPER_COLOURS: [Tint, string][] = [
  ["#ffffff", "White"],
  ["#fff9db", "Lemon"],
  ["#fff4e6", "Peach"],
  ["#ffe3e3", "Blush"],
  ["#f3d9fa", "Lilac"],
  ["#e5dbff", "Lavender"],
  ["#dbe4ff", "Periwinkle"],
  ["#d0ebff", "Ice"],
  ["#c5f6fa", "Aqua"],
  ["#d3f9d8", "Green"],
  ["#e9ecef", "Grey"],
  ["#495057", "Graphite"],
  ["#1b2a41", "Navy"],
  ["#14281d", "Forest"],
  ["#212529", "Black"],
];
const colourName = (t: Tint | null) =>
  t === null ? "Plain" : t.startsWith("#") ? (PAPER_COLOURS.find(([c]) => c === t)?.[1] ?? `Colour ${t}`) : TINT_NAMES[t as NamedTint];
const MINE = "My templates";
const CARD_WIDTH = 84;

/** Remembered while the editor is open, so the gallery opens where it was left. */
let lastGroup: string | undefined;

/**
 * Fill `panel` with the gallery. In "add" mode a tap adds a page; in "page"
 * mode it restyles this page (or all pages). Returns a refresh function.
 */
export function templateGallery(panel: HTMLElement, host: GalleryHost, tips: Tips, mode: "add" | "page", close: () => void) {
  const d = panel.ownerDocument;
  panel.classList.add("iw-gallery");
  const now = host.page();
  let tint: Tint | null = now.tint ?? null;
  let where: "after" | "end" = "after";
  let scope: "page" | "all" = "page";
  const groupOf = (p: Page) => PAPER_GROUPS.find((g) => g.papers.includes(p.paper))?.name ?? "Basic";
  let group = lastGroup ?? (now.items?.some((i) => i.locked) ? MINE : groupOf(now));

  // Where the page goes, or which pages change.
  const seg = (label: string, options: [string, string][], get: () => string, set: (v: string) => void) => {
    const row = el(d, "div", "iw-row", panel);
    el(d, "span", "iw-row-label", row, label);
    const s = el(d, "div", "iw-seg", row);
    s.setAttribute("role", "radiogroup");
    s.setAttribute("aria-label", label);
    for (const [v, text] of options) {
      const b = el(d, "button", get() === v ? "is-active" : "", s, text);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(get() === v));
      b.addEventListener("click", () => {
        set(v);
        for (const o of Array.from(s.children)) {
          o.classList.toggle("is-active", o === b);
          o.setAttribute("aria-checked", String(o === b));
        }
      });
    }
  };
  if (mode === "add") seg("Add", [["after", "After this page"], ["end", "At the end"]], () => where, (v) => (where = v as "after" | "end"));
  else seg("Apply to", [["page", "This page"], ["all", "All pages"]], () => scope, (v) => (scope = v as "page" | "all"));

  // Categories, as chips that scroll sideways on a narrow screen.
  const chips = el(d, "div", "iw-chips", panel);
  chips.setAttribute("role", "tablist");
  chips.setAttribute("aria-label", "Template categories");
  const groups = [...PAPER_GROUPS.map((g) => g.name), MINE];
  const chipButtons = groups.map((name) => {
    const b = el(d, "button", "iw-chip", chips, name);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => {
      group = lastGroup = name;
      draw();
    });
    return b;
  });

  // Paper colour, Samsung's row of backgrounds: a strip that swipes sideways,
  // and the round colour wheel at its end for any colour at all.
  const colourRow = el(d, "div", "iw-tint-row", panel);
  const colours = el(d, "div", "iw-colours iw-gallery-tints", colourRow);
  colours.setAttribute("role", "radiogroup");
  colours.setAttribute("aria-label", "Paper colour");
  const wheel = el(d, "button", "iw-wheel", colourRow);
  wheel.type = "button";
  el(d, "span", "iw-sr", wheel, "Any paper colour");
  tips.attach(wheel, "Any paper colour", "Pick any colour on the spectrum, or type its hex code.");
  const pickerBox = el(d, "div", "iw-tint-picker", panel);
  pickerBox.hidden = true;
  const choose = (t: Tint | null) => {
    tint = t;
    // Changing a page's colour takes one tap, as in Samsung Notes; for a new page it only picks.
    if (mode === "page") host.recolour?.(t, scope);
    draw();
  };
  let swatches: { t: Tint | null; b: HTMLButtonElement }[] = [];
  const buildColours = () => {
    const keep = colours.scrollLeft;
    colours.replaceChildren();
    const list: (Tint | null)[] = [null, ...TINTS, ...PAPER_COLOURS.map(([c]) => c)];
    if (tint && !list.includes(tint)) list.push(tint);
    swatches = list.map((t) => {
      const b = el(d, "button", "iw-swatch iw-tint", colours);
      b.type = "button";
      b.style.setProperty("--swatch", t === null ? "var(--iw-paper)" : t.startsWith("#") ? t : `var(--iw-tint-${t})`);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", `${colourName(t)} paper`);
      b.addEventListener("click", () => choose(t));
      return { t, b };
    });
    colours.scrollLeft = keep;
  };
  buildColours();
  wheel.addEventListener("click", () => {
    if (!pickerBox.hidden) {
      pickerBox.hidden = true;
      return;
    }
    pickerBox.hidden = false;
    pickerBox.replaceChildren();
    const start = tint && tint.startsWith("#") ? tint : "#ffffff";
    const editor = colourEditor(pickerBox, start, {
      onDone: (hex) => {
        pickerBox.hidden = true;
        tint = hex.toLowerCase() as Tint;
        buildColours();
        choose(tint);
      },
      onCancel: () => (pickerBox.hidden = true),
    });
    editor.el.scrollIntoView?.({ block: "nearest" });
  });

  const grid = el(d, "div", "iw-cards", panel);
  const foot = el(d, "div", "iw-gallery-foot", panel);
  let mine: Template[] | undefined;
  let token = 0;

  const card = (t: Template, active: boolean, removable: boolean) => {
    const wrap = el(d, "div", "iw-card-wrap", grid);
    const b = el(d, "button", "iw-card" + (active ? " is-active" : ""), wrap);
    b.type = "button";
    b.setAttribute("aria-pressed", String(active));
    const canvas = el(d, "canvas", "", b);
    const look = tint ? { ...t.page, tint } : (() => {
      const { tint: _t, ...plain } = t.page;
      return plain as Page;
    })();
    host.preview(canvas, look, CARD_WIDTH);
    el(d, "span", "iw-card-name", b, t.name);
    b.addEventListener("click", () => {
      if (mode === "add" && host.add) {
        close();
        host.add(t, tint, where);
      } else if (host.apply) {
        host.apply(t, tint, scope);
        host.status(scope === "all" ? `Every page is now ${t.name}` : `This page is now ${t.name}`);
        draw();
      }
    });
    if (removable && host.store) {
      const x = iconButton(wrap, tips, "x", `Delete template ${t.name}`, async () => {
        await host.store!.remove(t.id);
        mine = undefined;
        host.status(`Deleted the template ${t.name}`);
        draw();
      }, { cls: "iw-card-x" });
      x.title = "";
    }
  };

  // A redraw replaces the cards; if one had focus, focus would fall to the
  // body and keys (Escape) would no longer reach the editor.
  let refocus = false;
  const settle = () => {
    if (!refocus || !panel.isConnected) return;
    refocus = false;
    const to = grid.querySelector<HTMLElement>(".iw-card.is-active") ?? chipButtons[groups.indexOf(group)];
    to?.focus({ preventScroll: true });
  };

  function draw() {
    const active = d.activeElement;
    refocus ||= !!active && (grid.contains(active) || foot.contains(active));
    const page = host.page();
    for (const [i, b] of chipButtons.entries()) {
      b.classList.toggle("is-active", groups[i] === group);
      b.setAttribute("aria-selected", String(groups[i] === group));
    }
    // The chosen category may sit past the end of the strip (My templates, last).
    const chip = chipButtons[groups.indexOf(group)];
    if (chip) chips.scrollLeft = Math.max(0, chip.offsetLeft + chip.offsetWidth - chips.clientWidth + 14);
    for (const { t, b } of swatches) {
      b.classList.toggle("is-active", t === tint);
      b.setAttribute("aria-checked", String(t === tint));
    }
    // The chosen colour may sit further along the strip.
    const on = swatches.find((s) => s.t === tint)?.b;
    if (on && (on.offsetLeft < colours.scrollLeft || on.offsetLeft + on.offsetWidth > colours.scrollLeft + colours.clientWidth))
      colours.scrollLeft = Math.max(0, on.offsetLeft - colours.clientWidth / 2);
    grid.replaceChildren();
    foot.replaceChildren();
    const g = PAPER_GROUPS.find((x) => x.name === group);
    if (g) {
      // Marked: the page in view's paper (in Add page, "the same as this page").
      const hasBack = !!page.items?.some((i) => i.locked);
      for (const p of g.papers) card(paperTemplate(p, PAPER_NAMES[p]), !hasBack && page.paper === p, false);
      return settle();
    }
    // My templates: loaded once per opening, then kept.
    if (!host.store) {
      el(d, "p", "iw-help", grid, "Your own templates need a notebook in the vault.");
      return settle();
    }
    const mineFoot = () => {
      const store = host.store!;
      if (store.importFile)
        iconButton(foot, tips, "upload", "Import PDF or image", () => {
          // The chooser must open inside the tap, or Android refuses it.
          const input = d.createElement("input");
          input.type = "file";
          input.accept = "application/pdf,.pdf,image/*";
          input.addEventListener("change", async () => {
            const file = input.files?.[0];
            if (!file) return;
            host.status(`Importing ${file.name}…`);
            const t = await store.importFile!(file).catch((e: Error) => {
              host.status(`Could not import ${file.name}: ${e.message}`);
              return undefined;
            });
            if (!t) return;
            mine = undefined;
            host.status(`Template ${t.name} added`);
            if (panel.isConnected) draw();
          });
          input.click();
        }, { text: "Import PDF or image", cls: "iw-wide iw-menu", desc: "A picture or the first page of a PDF becomes a template, saved in your vault so it syncs." });
      if (host.saveCurrent) {
        const form = el(d, "div", "iw-save-template", foot);
        const input = el(d, "input", "iw-input", form);
        input.type = "text";
        input.placeholder = "Name for this page as a template";
        input.setAttribute("aria-label", "Template name");
        let keepInk = false;
        toggle(form, "Keep the ink on it", keepInk, (v) => (keepInk = v), "On for planners and forms you have drawn; off keeps only the paper and background.");
        iconButton(form, tips, "save", "Save this page as a template", async () => {
          const name = input.value.trim();
          if (!name) {
            input.focus();
            host.status("Give the template a name first");
            return;
          }
          await host.saveCurrent!(name, keepInk).catch((e: Error) => host.status(`Could not save: ${e.message}`));
          mine = undefined;
          draw();
        }, { text: "Save this page as a template", cls: "iw-wide iw-menu" });
      }
    };
    if (mine) {
      if (!mine.length) el(d, "p", "iw-help", grid, "No templates of your own yet. Import a PDF or a picture, or save a page you like.");
      for (const t of mine) card(t, false, true);
      mineFoot();
      return settle();
    }
    el(d, "p", "iw-help", grid, "Loading your templates…");
    const mineToken = ++token;
    void host.store.list().then(
      (list) => {
        if (mineToken !== token) return;
        mine = list;
        draw();
      },
      () => {
        mine = [];
        draw();
      },
    );
  }
  draw();
  return draw;
}

