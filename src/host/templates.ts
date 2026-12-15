// The person's page templates in Obsidian: one-page notebooks in a vault
// folder, so they sync with the vault and can be opened and edited like any
// notebook. Pictures on a template are links, rewritten on the way in and
// out so they resolve from whichever notebook uses the template.
import { loadPdfJs, normalizePath, TFile, type App } from "obsidian";
import { FRONTMATTER_KEY, FRONTMATTER_VALUE, parseNotebook, serializeNotebook, validTarget } from "../core/format";
import { backgroundTemplate, type Template } from "../core/template";
import { isMath, type Page } from "../core/types";
import { pdfSizes, type PdfDoc } from "../engine/pdf";
import type { TemplateStore } from "../engine/templates";

export const TEMPLATE_FOLDER = "Inkweave templates";
const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

/** A name Obsidian accepts as a file name and a link can hold. */
function fileName(name: string): string {
  return name.replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Template";
}

export class VaultTemplates implements TemplateStore {
  constructor(
    private app: App,
    /** The notebook the templates are used from. */
    private notebookPath: () => string,
    private folder = TEMPLATE_FOLDER,
  ) {}

  private files(): TFile[] {
    const root = this.app.vault.getAbstractFileByPath(normalizePath(this.folder));
    if (!root) return [];
    const out: TFile[] = [];
    const walk = (f: unknown) => {
      if (f instanceof TFile) {
        if (f.extension === "md") out.push(f);
      } else if (f && typeof f === "object" && "children" in f) for (const c of (f as { children: unknown[] }).children) walk(c);
    };
    walk(root);
    return out.sort((a, b) => a.basename.localeCompare(b.basename));
  }

  /** Rewrite each picture's link so it resolves from `to` instead of `from`. */
  private relink(page: Page, from: string, to: string): Page {
    if (!page.items?.length) return page;
    const items = page.items.map((i) => {
      if (isMath(i)) return i;
      const hash = i.src.indexOf("#");
      const path = hash < 0 ? i.src : i.src.slice(0, hash);
      const file = this.app.metadataCache.getFirstLinkpathDest(path, from);
      if (!file) return i;
      const src = this.app.metadataCache.fileToLinktext(file, to, false) + (hash < 0 ? "" : i.src.slice(hash));
      return validTarget(src) ? { ...i, src } : i;
    });
    return { ...page, items };
  }

  async list(): Promise<Template[]> {
    const out: Template[] = [];
    for (const f of this.files()) {
      try {
        const { doc } = parseNotebook(await this.app.vault.cachedRead(f));
        out.push({ id: f.path, name: f.basename, page: this.relink(doc.pages[0], f.path, this.notebookPath()) });
      } catch {
        // A note in the folder that is not a notebook is not a template.
      }
    }
    return out;
  }

  private async ensureFolder() {
    const path = normalizePath(this.folder);
    if (!this.app.vault.getAbstractFileByPath(path)) await this.app.vault.createFolder(path);
  }

  private async freePath(base: string, ext: string): Promise<string> {
    for (let n = 1; ; n++) {
      const path = normalizePath(`${this.folder}/${base}${n > 1 ? ` ${n}` : ""}.${ext}`);
      if (!this.app.vault.getAbstractFileByPath(path)) return path;
    }
  }

  async save(name: string, page: Page): Promise<Template> {
    await this.ensureFolder();
    const path = await this.freePath(fileName(name), "md");
    const stored = this.relink(page, this.notebookPath(), path);
    const head = `---\n${FRONTMATTER_KEY}: ${FRONTMATTER_VALUE}\n---\n\nA page template for Inkweave. Write on it to change the template.\n\n`;
    const file = await this.app.vault.create(path, serializeNotebook(head, { pages: [stored] }));
    return { id: file.path, name: file.basename, page };
  }

  async remove(id: string): Promise<void> {
    const f = this.app.vault.getAbstractFileByPath(id);
    if (f instanceof TFile) await this.app.fileManager.trashFile(f);
  }

  async importFile(file: File): Promise<Template | undefined> {
    const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? (file.type === "application/pdf" ? "pdf" : file.type.split("/")[1] ?? "")).toLowerCase();
    const isPdf = ext === "pdf";
    if (!isPdf && !IMAGE.has(ext)) throw new Error("only images and PDFs can be templates");
    const base = fileName(file.name.replace(/\.[^.]*$/, ""));
    await this.ensureFolder();
    const saved = await this.app.vault.createBinary(await this.freePath(base, ext), await file.arrayBuffer());
    const size = isPdf ? await this.pdfFirstPage(saved) : await this.imageSize(saved);
    const from = this.notebookPath();
    const src = this.app.metadataCache.fileToLinktext(saved, from, false) + (isPdf ? "#page=1" : "");
    const page = backgroundTemplate(src, size);
    if (!page) throw new Error("its name contains ], which a link cannot hold");
    return this.save(base, page);
  }

  private async pdfFirstPage(f: TFile): Promise<{ w: number; h: number }> {
    const lib = await loadPdfJs();
    const pdf = (await lib.getDocument({ data: new Uint8Array(await this.app.vault.readBinary(f)) }).promise) as PdfDoc;
    const [first] = await pdfSizes(pdf);
    return first ?? { w: 595, h: 842 };
  }

  private async imageSize(f: TFile): Promise<{ w: number; h: number }> {
    const img = new Image();
    img.src = this.app.vault.getResourcePath(f);
    await img.decode();
    return img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : { w: 1000, h: 1414 };
  }
}
