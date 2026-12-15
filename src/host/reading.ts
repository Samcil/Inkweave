// A notebook outside its own view (Reading view, an embed in another note, a
// hover preview): its pages drawn where the hidden data sits. Obsidian renders
// that `%%` comment as one empty section; this fills it with the pages,
// painted as the pages panel paints its thumbnails (paper, pictures, PDF
// pages, ink), with placed maths typeset over them as in the notebook view.
// A tap opens the notebook at that page.
import { MarkdownRenderChild, finishRenderMath, loadMathJax, renderMath, type App, type Plugin } from "obsidian";
import { dataSpan, isNotebookFrontmatter, parseNotebook } from "../core/format";
import { TINTS, isMath, type NamedTint, type Page } from "../core/types";
import { MathLayer } from "../engine/maths";
import { pageColours, type PaperTheme } from "../engine/paper-colour";
import { Pictures } from "../engine/pictures";
import { paintPage } from "../engine/renderer";
import type { Layout } from "../engine/viewport";
import { VaultPictures } from "./pictures";

/** The device pixels a page is drawn with, at most (keeps a long notebook light). */
const MAX_DPR = 2;

export function registerReading(plugin: Plugin, open: (path: string, page: number) => void) {
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (!isNotebookFrontmatter(ctx.frontmatter)) return;
    const info = ctx.getSectionInfo(el);
    if (!info) return;
    const span = dataSpan(info.text);
    if (!span) return;
    if (info.lineStart === span.startLine) ctx.addChild(new ReadingPages(plugin.app, el, info.text, ctx.sourcePath, open));
    else if (info.lineStart > span.markerLine && info.lineEnd < span.startLine) tidyIndex(el);
  });
}

/**
 * The index lines between the marker and the data (links, maths, attachments)
 * exist for the graph and search; the pages drawn below already show what they
 * point to. Keep the links to notes, as one row, and hide the rest.
 */
function tidyIndex(el: HTMLElement) {
  el.addClass("iw-read-index");
  let links = 0;
  for (const li of Array.from(el.querySelectorAll("li"))) {
    const words = li.textContent?.trim() ?? "";
    if (/^(math|attachment)\b/.test(words)) li.addClass("iw-read-hidden");
    else links++;
  }
  if (!links) el.addClass("iw-read-hidden");
}

class ReadingPages extends MarkdownRenderChild {
  private vault?: VaultPictures;

  constructor(
    private app: App,
    el: HTMLElement,
    private text: string,
    private path: string,
    private open: (path: string, page: number) => void,
  ) {
    super(el);
  }

  onload() {
    let pages: readonly Page[];
    try {
      pages = parseNotebook(this.text).doc.pages;
    } catch {
      this.containerEl.createDiv({ cls: "iw-read-error", text: "Inkweave could not read this notebook's pages. Open it to see the problem." });
      return;
    }
    const box = this.containerEl.createDiv({ cls: "iw-read-pages" });
    const vault = (this.vault = new VaultPictures(this.app, () => this.path));
    const pictures = new Pictures(vault.load);
    const canvases = new Map<HTMLCanvasElement, Page>();
    pages.forEach((page, i) => {
      const fig = box.createEl("figure", { cls: "iw-read-page" });
      const button = fig.createEl("button", { cls: "iw-read-open", attr: { type: "button", "aria-label": `Open page ${i + 1} of ${pages.length} in the notebook` } });
      const sheet = button.createDiv({ cls: "iw-read-sheet" });
      const canvas = sheet.createEl("canvas");
      canvas.style.aspectRatio = `${page.width} / ${page.height}`;
      if (page.items?.some(isMath)) this.typesetMaths(sheet, page);
      if (pages.length > 1) fig.createEl("figcaption", { text: `${i + 1} / ${pages.length}` });
      this.registerDomEvent(button, "click", () => this.open(this.path, i));
      canvases.set(canvas, page);
    });

    const theme = (): PaperTheme & { pattern: string } => {
      const css = getComputedStyle(box);
      const v = (name: string) => css.getPropertyValue(name).trim();
      return {
        paper: v("--iw-paper"),
        ink: v("--iw-ink"),
        pattern: v("--iw-pattern"),
        tints: Object.fromEntries(TINTS.map((t) => [t, v(`--iw-tint-${t}`)])) as Record<NamedTint, string>,
      };
    };
    const shown = new Set<HTMLCanvasElement>();
    const paint = (canvas: HTMLCanvasElement) => {
      const page = canvases.get(canvas);
      const width = canvas.getBoundingClientRect().width;
      if (!page || !width) return;
      const t = theme();
      const scale = (width / page.width) * Math.min(MAX_DPR, window.devicePixelRatio || 1);
      canvas.width = Math.round(page.width * scale);
      canvas.height = Math.round(page.height * scale);
      const ctx = canvas.getContext("2d");
      // Maths is typeset over the page (typesetMaths), not drawn as its LaTeX.
      const plain = page.items?.some(isMath) ? { ...page, items: page.items.filter((i) => !isMath(i)) } : page;
      if (ctx) paintPage(ctx, plain, { scale, ...pageColours(t, page.tint), pictures, pattern: t.pattern });
    };
    // Pages are drawn as they come into view: a long notebook costs nothing until scrolled to.
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const canvas = e.target as HTMLCanvasElement;
        if (e.isIntersecting) {
          if (!shown.has(canvas)) paint(canvas);
          shown.add(canvas);
        }
      }
    });
    for (const canvas of canvases.keys()) seen.observe(canvas);
    this.register(() => seen.disconnect());
    // A picture or PDF page that lands later: redraw the pages already shown.
    this.register(pictures.subscribe(() => shown.forEach(paint)));
    // A theme switch repaints in the new colours.
    this.registerEvent(this.app.workspace.on("css-change", () => shown.forEach(paint)));
  }

  /** Placed maths over one page, typeset by Obsidian's MathJax and kept to the page's width. */
  private typesetMaths(sheet: HTMLElement, page: Page) {
    const layer = new MathLayer(sheet, null, async (tex, into) => {
      await loadMathJax();
      into.appendChild(renderMath(tex, true));
      await finishRenderMath();
    });
    const layout: Layout = { origins: [{ x: 0, y: 0 }], width: page.width, height: page.height, pageWidth: page.width, direction: "vertical" };
    const fit = () => layer.sync({ pages: [page] }, layout, { x: 0, y: 0, scale: sheet.clientWidth / page.width });
    const ro = new ResizeObserver(fit);
    ro.observe(sheet);
    this.register(() => {
      ro.disconnect();
      layer.destroy();
    });
  }

  onunload() {
    this.vault?.destroy();
  }
}
