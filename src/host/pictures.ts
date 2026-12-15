// Pictures from the vault: pick an image or a PDF, and load either one for
// the engine. PDFs render through Obsidian's own pdf.js (loadPdfJs), so the
// plugin ships no PDF code of its own.
import { FuzzySuggestModal, loadPdfJs, type App, type TFile } from "obsidian";
import type { TextLayer } from "../core/textbook";
import { validTarget } from "../core/format";
import type { Picture } from "../engine/pictures";
import type { Imported } from "../engine/ink-canvas";
import { pdfOutline, pdfSizes, pdfText, renderPdfPage, type ContentsEntry, type PdfDoc } from "../engine/pdf";

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

/** `Papers/a.pdf#page=3` -> path and page. */
function splitSrc(src: string): { path: string; page?: number } {
  const m = /^(.*)#page=(\d+)$/.exec(src);
  return m ? { path: m[1], page: Number(m[2]) } : { path: src };
}

class FilePicker extends FuzzySuggestModal<TFile> {
  private resolve?: (f: TFile | undefined) => void;
  private chosen = false;

  constructor(app: App, private kinds: (f: TFile) => boolean, placeholder: string) {
    super(app);
    this.setPlaceholder(placeholder);
  }

  pick(): Promise<TFile | undefined> {
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.open();
    });
  }

  getItems(): TFile[] {
    return this.app.vault
      .getFiles()
      .filter(this.kinds)
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  getItemText(f: TFile): string {
    return f.path;
  }

  onChooseItem(f: TFile) {
    this.chosen = true;
    this.resolve?.(f);
  }

  onClose() {
    // onChooseItem runs after close in some versions: wait a tick.
    window.setTimeout(() => {
      if (!this.chosen) this.resolve?.(undefined);
    }, 0);
  }
}

/** Vault pictures for one notebook view. Call `destroy` when the view closes. */
export class VaultPictures {
  private pdfs = new Map<string, Promise<PdfDoc>>();

  constructor(private app: App, private sourcePath: () => string) {}

  private resolve(path: string): TFile | undefined {
    return this.app.metadataCache.getFirstLinkpathDest(path, this.sourcePath()) ?? undefined;
  }

  private pdf(file: TFile): Promise<PdfDoc> {
    let p = this.pdfs.get(file.path);
    if (!p) {
      p = (async () => {
        const lib = await loadPdfJs();
        const data = await this.app.vault.readBinary(file);
        return (await lib.getDocument({ data: new Uint8Array(data) }).promise) as PdfDoc;
      })();
      // A failed load is not cached: the next attempt retries.
      p.catch(() => this.pdfs.delete(file.path));
      this.pdfs.set(file.path, p);
    }
    return p;
  }

  /** The engine's loader: an image element, or a canvas with the PDF page drawn. */
  load = async (src: string): Promise<Picture> => {
    const { path, page } = splitSrc(src);
    const file = this.resolve(path);
    if (!file) throw new Error(`not found: ${path}`);
    if (file.extension.toLowerCase() === "pdf") return renderPdfPage(await this.pdf(file), page ?? 1);
    const img = new Image();
    img.src = this.app.vault.getResourcePath(file);
    await img.decode();
    // An SVG without a size decodes as 0 x 0: give it a usable box.
    if (!img.naturalWidth || !img.naturalHeight) {
      img.width = 300;
      img.height = 300;
    }
    return img;
  };

  /** The engine's text loader: printed words and links of one PDF page, in page fractions. */
  text = async (src: string): Promise<TextLayer | undefined> => {
    const { path, page } = splitSrc(src);
    const file = this.resolve(path);
    if (!file || file.extension.toLowerCase() !== "pdf") return undefined;
    return pdfText(await this.pdf(file), page ?? 1);
  };

  /** A PDF's table of contents, flattened with depth, for the pages panel. */
  async outline(file: string): Promise<ContentsEntry[]> {
    const f = this.resolve(file);
    if (!f) return [];
    return pdfOutline(await this.pdf(f));
  }

  /** Choose an image; its link text is relative to the notebook, like a normal link. */
  async pickPicture(): Promise<{ src: string; w: number; h: number } | undefined> {
    const file = await new FilePicker(this.app, (f) => IMAGE.has(f.extension.toLowerCase()), "Insert a picture from the vault…").pick();
    if (!file) return undefined;
    const src = this.app.metadataCache.fileToLinktext(file, this.sourcePath(), false);
    if (!validTarget(src)) throw new Error("its name contains ], which a link cannot hold. Rename the file first");
    const img = await this.load(src);
    return { src, w: img.width, h: img.height };
  }

  /** Choose a PDF and measure its pages (in PDF points; only the shape matters). */
  async pickPdf(): Promise<{ file: string; sizes: { w: number; h: number }[] } | undefined> {
    const file = await new FilePicker(this.app, (f) => f.extension.toLowerCase() === "pdf", "Insert the pages of a PDF…").pick();
    if (!file) return undefined;
    if (!validTarget(this.app.metadataCache.fileToLinktext(file, this.sourcePath(), false)))
      throw new Error("its name contains ], which a link cannot hold. Rename the file first");
    const sizes = await pdfSizes(await this.pdf(file));
    return { file: this.app.metadataCache.fileToLinktext(file, this.sourcePath(), false), sizes };
  }

  /**
   * Save a file from this device into the vault, where Obsidian's attachment
   * setting puts new attachments, and describe it like a vault pick.
   */
  async importFile(file: File): Promise<Imported | undefined> {
    const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? (file.type === "application/pdf" ? "pdf" : file.type.split("/")[1] ?? "")).toLowerCase();
    const isPdf = ext === "pdf";
    if (!isPdf && !IMAGE.has(ext)) throw new Error("only images and PDFs can go on a page");
    // A link cannot hold ] or the other characters Obsidian forbids in names.
    const base = file.name.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|#^[\]]+/g, " ").trim() || (isPdf ? "Document" : "Image");
    const path = await this.app.fileManager.getAvailablePathForAttachment(`${base}.${ext}`, this.sourcePath());
    const saved = await this.app.vault.createBinary(path, await file.arrayBuffer());
    const src = this.app.metadataCache.fileToLinktext(saved, this.sourcePath(), false);
    if (isPdf) return { kind: "pdf", file: src, sizes: await pdfSizes(await this.pdf(saved)) };
    const img = await this.load(src);
    return { kind: "picture", src, w: img.width, h: img.height };
  }

  /** Save a recording next to the notebook's attachments; returns its link text. */
  async saveRecording(blob: Blob, ext: string): Promise<string> {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const name = `Recording ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
    const path = await this.app.fileManager.getAvailablePathForAttachment(name, this.sourcePath());
    const saved = await this.app.vault.createBinary(path, await blob.arrayBuffer());
    return this.app.metadataCache.fileToLinktext(saved, this.sourcePath(), false);
  }

  /** The srcs among `srcs` that point at `file`, so only they reload when it changes. */
  usersOf(file: TFile, srcs: Iterable<string>): string[] {
    return [...srcs].filter((src) => this.resolve(splitSrc(src).path)?.path === file.path);
  }

  /** Forget one PDF document so its pages re-read the file. */
  drop(file: TFile) {
    void this.pdfs.get(file.path)?.then((d) => d.destroy()).catch(() => undefined);
    this.pdfs.delete(file.path);
  }

  /** Drop cached PDF documents (the view closed). */
  destroy() {
    for (const p of this.pdfs.values()) void p.then((d) => d.destroy()).catch(() => undefined);
    this.pdfs.clear();
  }
}
