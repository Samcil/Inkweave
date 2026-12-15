// Standalone page: the editor without Obsidian. Used by the browser tests
// and as a tablet demo. Notebook text is kept in localStorage.
import { soleMath } from "./core/note-text";
import { parseNotebook, serializeNotebook, newNotebookText } from "./core/format";
import { connectPenHelper } from "./engine/pen-helper";
import { InkCanvas, type Imported } from "./engine/ink-canvas";
import type { TextLayer } from "./core/textbook";
import { pdfOutline, pdfSizes, pdfText, renderPdfPage, type PdfDoc } from "./engine/pdf";
import { PenProbe } from "./engine/probe";
import type { TemplateStore } from "./engine/templates";
import { backgroundTemplate, type Template } from "./core/template";
import { HANDWRITING_URL, handwritingLanguage, handwritingReply, handwritingRequest } from "./core/handwriting";

const KEY = "inkweave-harness";
const TEMPLATES_KEY = "inkweave-harness-templates";
const params = new URLSearchParams(location.search);

// Storage can be missing or throw in sandboxed frames: the page still works,
// it just forgets the notebook on reload.
const store = {
  get(): string | null {
    try { return localStorage.getItem(KEY); } catch { return null; }
  },
  set(value: string): boolean {
    try { localStorage.setItem(KEY, value); return true; } catch { return false; }
  },
  clear() {
    try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
  },
};

// Theme: ?theme=dark (tests), a host's data-theme on <html>, else the OS setting.
function isDark(): boolean {
  if (params.has("theme")) return params.get("theme") === "dark";
  const forced = document.documentElement.dataset.theme;
  if (forced === "dark" || forced === "light") return forced === "dark";
  return matchMedia("(prefers-color-scheme: dark)").matches;
}
document.body.classList.toggle("theme-dark", isDark());
if (params.has("reset")) {
  store.clear();
  try { localStorage.removeItem(TEMPLATES_KEY); } catch { /* nothing stored */ }
}

const text = store.get() ?? newNotebookText("dots");
const parsed = parseNotebook(text);
const host = document.getElementById("app")!;

// In-page dialog: window.prompt is blocked in sandboxed frames.
function askLink(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const shade = document.createElement("div");
    shade.className = "harness-modal";
    const form = document.createElement("form");
    form.className = "harness-modal-box harness-link";
    const label = document.createElement("label");
    label.textContent = "Link to note";
    const input = document.createElement("input");
    input.value = "Power rule";
    input.setAttribute("aria-label", "Note name");
    label.appendChild(input);
    const ok = document.createElement("button");
    ok.className = "iw-btn";
    ok.textContent = "Link";
    const cancel = document.createElement("button");
    cancel.className = "iw-btn";
    cancel.type = "button";
    cancel.textContent = "Cancel";
    form.append(label, ok, cancel);
    shade.appendChild(form);
    const done = (value: string | undefined) => {
      shade.remove();
      resolve(value);
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      done(input.value.trim() || undefined);
    });
    cancel.addEventListener("click", () => done(undefined));
    shade.addEventListener("keydown", (e) => { if (e.key === "Escape") done(undefined); });
    document.body.appendChild(shade);
    input.select();
  });
}

function openProbe() {
  const shade = document.createElement("div");
  shade.className = "harness-modal";
  const box = document.createElement("div");
  box.className = "harness-modal-box";
  shade.appendChild(box);
  const close = document.createElement("button");
  close.textContent = "Close";
  close.className = "iw-btn";
  close.addEventListener("click", () => {
    probe.destroy();
    shade.remove();
  });
  box.appendChild(close);
  const probe = new PenProbe(box);
  document.body.appendChild(shade);
}

// Stand-in vault files, drawn on canvases: the harness has no vault, but the
// engine's picture path (load, place, select, move, PDF pages) is the same.
const DEMO_PHOTO = "demo/photo.png";
const DEMO_PDF = "demo/worksheet.pdf";
const PDF_PAGES = [
  { w: 612, h: 792 },
  { w: 792, h: 612 },
];
// The worksheet's printed text, in PDF points from the top left. The page is
// drawn from this table and the stand-in text layer is measured from it, so
// highlights, quotes and links are exercised as with a real PDF.
const PDF_TEXT: { text: string; x: number; y: number; size: number; link?: number }[][] = [
  [
    { text: "Worksheet, page 1", x: 45, y: 40, size: 30 },
    { text: "The derivative of x squared is two x.", x: 45, y: 120, size: 16 },
    { text: "Differentiate each term, then add the results.", x: 45, y: 150, size: 16 },
    { text: "The chain rule handles functions inside functions.", x: 45, y: 180, size: 16 },
    { text: "Go to page 2", x: 45, y: 230, size: 16, link: 2 },
  ],
  [
    { text: "Worksheet, page 2", x: 45, y: 40, size: 30 },
    { text: "Integration reverses differentiation.", x: 45, y: 120, size: 16 },
  ],
];
const fontFor = (size: number, scale: number) => `${size >= 24 ? "bold " : ""}${size * scale}px sans-serif`;

function demoText(src: string): Promise<TextLayer | undefined> {
  const page = /^demo\/worksheet\.pdf#page=(\d+)$/.exec(src);
  const n = page ? Number(page[1]) : 0;
  const size = PDF_PAGES[n - 1];
  if (!size) return Promise.resolve(undefined);
  const m = document.createElement("canvas").getContext("2d")!;
  const runs: TextLayer["runs"] = [];
  const links: TextLayer["links"] = [];
  for (const t of PDF_TEXT[n - 1] ?? []) {
    m.font = fontFor(t.size, 1);
    const box = { x: t.x / size.w, y: t.y / size.h, w: m.measureText(t.text).width / size.w, h: (t.size * 1.15) / size.h };
    runs.push({ text: t.text, ...box });
    if (t.link) links.push({ ...box, page: t.link });
  }
  return new Promise((resolve) => setTimeout(() => resolve({ runs, links }), 60));
}

function demoPicture(src: string): Promise<HTMLCanvasElement> {
  const page = /^demo\/worksheet\.pdf#page=(\d+)$/.exec(src);
  if (src !== DEMO_PHOTO && !page) return Promise.reject(new Error("not found"));
  const c = document.createElement("canvas");
  const x = c.getContext("2d")!;
  if (page) {
    const size = PDF_PAGES[Number(page[1]) - 1] ?? PDF_PAGES[0];
    c.width = size.w * 2;
    c.height = size.h * 2;
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
    x.textBaseline = "top";
    for (const t of PDF_TEXT[Number(page[1]) - 1] ?? []) {
      x.font = fontFor(t.size, 2);
      x.fillStyle = t.link ? "#1c64d6" : "#1d3557";
      x.fillText(t.text, t.x * 2, t.y * 2);
      if (t.link) x.fillRect(t.x * 2, (t.y + t.size + 1) * 2, x.measureText(t.text).width, 2);
    }
    x.strokeStyle = "#a8b3c4";
    x.lineWidth = 3;
    for (let y = 560; y < c.height - 80; y += 90) {
      x.beginPath();
      x.moveTo(90, y);
      x.lineTo(c.width - 90, y);
      x.stroke();
    }
  } else {
    c.width = 800;
    c.height = 500;
    const g = x.createLinearGradient(0, 0, 0, 500);
    g.addColorStop(0, "#7fb8e6");
    g.addColorStop(1, "#e9f3fb");
    x.fillStyle = g;
    x.fillRect(0, 0, 800, 500);
    x.fillStyle = "#f4b942";
    x.beginPath();
    x.arc(620, 140, 70, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#3a7d44";
    x.beginPath();
    x.moveTo(0, 500);
    x.lineTo(260, 250);
    x.lineTo(520, 500);
    x.fill();
  }
  // A short wait, like a real file read, so the loading state is exercised.
  return new Promise((resolve) => setTimeout(() => resolve(c), 120));
}

// Files from this device. The demo has no vault, so they stay in memory
// until the page reloads. PDFs read through pdf.js, loaded only when first
// needed, pinned to one version and checked against its published hashes.
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
const PDFJS_FILES: [string, string][] = [
  // The worker bundle first: it defines globalThis.pdfjsWorker, which pdf.js
  // then runs on the main thread (a sandboxed frame cannot start a worker
  // from another site).
  ["pdf.worker.min.js", "sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2"],
  ["pdf.min.js", "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e"],
];
type PdfLib = { getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc> }; GlobalWorkerOptions: { workerSrc: string } };
let pdfLib: Promise<PdfLib> | undefined;
function loadPdfLib(): Promise<PdfLib> {
  pdfLib ??= (async () => {
    for (const [file, integrity] of PDFJS_FILES)
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement("script");
        s.src = PDFJS + file;
        s.integrity = integrity;
        s.crossOrigin = "anonymous";
        s.onload = () => resolve();
        s.onerror = () => reject(new Error("the PDF reader could not load (offline?)"));
        document.head.appendChild(s);
      });
    const lib = (window as unknown as { pdfjsLib: PdfLib }).pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
    return lib;
  })();
  pdfLib.catch(() => (pdfLib = undefined)); // a failed load is retried next time
  return pdfLib;
}

// Maths placed on pages is typeset with KaTeX, loaded on first use from the
// same pinned CDN with its published hashes. Offline, the LaTeX shows as text.
const KATEX = "https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.19.1/";
const KATEX_JS = "sha384-a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE";
const KATEX_CSS = "sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG";
type Katex = { render(tex: string, into: HTMLElement, o: { displayMode: boolean; throwOnError: boolean }): void };
let katexLib: Promise<Katex> | undefined;
function loadKatex(): Promise<Katex> {
  katexLib ??= new Promise<Katex>((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = KATEX + "katex.min.css";
    css.integrity = KATEX_CSS;
    css.crossOrigin = "anonymous";
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = KATEX + "katex.min.js";
    js.integrity = KATEX_JS;
    js.crossOrigin = "anonymous";
    js.onload = () => resolve((window as unknown as { katex: Katex }).katex);
    js.onerror = () => reject(new Error("KaTeX could not load (offline?)"));
    document.head.appendChild(js);
  });
  katexLib.catch(() => (katexLib = undefined));
  return katexLib;
}
async function typesetMath(tex: string, into: HTMLElement) {
  try {
    (await loadKatex()).render(tex, into, { displayMode: true, throwOnError: false });
  } catch {
    into.textContent = tex;
  }
}

const deviceFiles = new Map<string, Blob>();
const devicePdfs = new Map<string, Promise<PdfDoc>>();
const isDevice = (src: string) => src.startsWith("device/");
const devicePath = (src: string) => src.replace(/#page=\d+$/, "");
const devicePage = (src: string) => Number(/#page=(\d+)$/.exec(src)?.[1] ?? 1);

function devicePdf(path: string): Promise<PdfDoc> {
  let p = devicePdfs.get(path);
  if (!p) {
    const blob = deviceFiles.get(path);
    if (!blob) return Promise.reject(new Error("not found"));
    p = (async () => (await loadPdfLib()).getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise)();
    p.catch(() => devicePdfs.delete(path));
    devicePdfs.set(path, p);
  }
  return p;
}

async function deviceImage(path: string): Promise<HTMLImageElement> {
  const blob = deviceFiles.get(path);
  if (!blob) throw new Error("not found");
  const img = new Image();
  img.src = URL.createObjectURL(blob); // kept: the page redraws from it
  await img.decode();
  if (!img.naturalWidth || !img.naturalHeight) {
    img.width = 300;
    img.height = 300;
  }
  return img;
}

async function importFile(file: File): Promise<Imported | undefined> {
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!pdf && !file.type.startsWith("image/")) throw new Error("only images and PDFs can go on a page");
  // A link cannot hold these characters; a PDF's name must end in .pdf.
  let name = file.name.replace(/[\\/:*?"<>|#^[\]]+/g, " ").trim() || "file";
  if (pdf && !/\.pdf$/i.test(name)) name += ".pdf";
  let src = `device/${name}`;
  for (let n = 2; deviceFiles.has(src); n++) src = `device/${name.replace(/(\.[^.]*)?$/, (ext) => ` ${n}${ext}`)}`;
  deviceFiles.set(src, file);
  if (pdf) return { kind: "pdf", file: src, sizes: await pdfSizes(await devicePdf(src)) };
  const img = await deviceImage(src);
  return { kind: "picture", src, w: img.width, h: img.height };
}

/**
 * The demo's own templates, kept in localStorage as one-page notebook text.
 * Pictures chosen from the device last only until the page reloads.
 */
const templates: TemplateStore = {
  async list() {
    let raw: { id: string; name: string; text: string }[] = [];
    try { raw = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? "[]"); } catch { raw = []; }
    return raw.flatMap((t): Template[] => {
      try { return [{ id: t.id, name: t.name, page: parseNotebook(t.text).doc.pages[0] }]; } catch { return []; }
    });
  },
  async save(name, page) {
    const all = await this.list();
    const t: Template = { id: `demo-${Date.now().toString(36)}`, name: name.trim() || "Template", page };
    const out = [...all, t].map((x) => ({ id: x.id, name: x.name, text: serializeNotebook("", { pages: [x.page] }) }));
    try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(out)); } catch { throw new Error("storage unavailable"); }
    return t;
  },
  async remove(id) {
    const out = (await this.list()).filter((x) => x.id !== id).map((x) => ({ id: x.id, name: x.name, text: serializeNotebook("", { pages: [x.page] }) }));
    try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(out)); } catch { /* nothing stored */ }
  },
  async importFile(file) {
    const got = await importFile(file);
    if (!got) return undefined;
    const page = got.kind === "picture" ? backgroundTemplate(got.src, got) : backgroundTemplate(`${got.file}#page=1`, got.sizes[0] ?? { w: 595, h: 842 });
    if (!page) throw new Error("that file cannot be a template");
    return this.save(file.name.replace(/\.[^.]*$/, ""), page);
  },
};

/** The note's text. The demo starts without any and does not store it. */
let note = "";
const canvas = new InkCanvas(host, parsed.doc, {
  typesetMath,
  penHelper: connectPenHelper(window),
  onChange(doc) {
    const out = serializeNotebook(parsed.head, doc);
    canvas.setStatus(store.set(out) ? "Saved" : "Not saved: storage unavailable");
  },
  async pickLink() {
    return askLink();
  },
  openLink(target) {
    canvas.setStatus(`Would open ${target}`);
  },
  copyBlockLink(id) {
    void navigator.clipboard?.writeText(`[[Notebook#^iw-${id}]]`).catch(() => undefined);
    canvas.setStatus(`Copied ^iw-${id}`);
  },
  probe: openProbe,
  // The demo reads text with the free stroke recogniser (no key); LaTeX needs
  // an AI key, which only the plugin keeps (in Obsidian's secret storage).
  async recognize({ lines }, kind) {
    if (kind === "math") throw new Error("To LaTeX needs an AI provider key: in Obsidian, add one in Settings → Inkweave → Handwriting recognition.");
    let r: Response;
    try {
      r = await fetch(HANDWRITING_URL, { method: "POST", headers: { "content-type": "application/json" }, body: handwritingRequest(lines, handwritingLanguage(navigator.language)) });
    } catch {
      throw new Error("Could not reach the handwriting service. It needs an internet connection.");
    }
    if (!r.ok) throw new Error(`The handwriting service is not answering (${r.status}).`);
    return { text: handwritingReply(await r.json()), by: "Google handwriting (free)" };
  },
  async loadPicture(src) {
    if (!isDevice(src)) return demoPicture(src);
    const path = devicePath(src);
    return /\.pdf$/i.test(path) ? renderPdfPage(await devicePdf(path), devicePage(src)) : deviceImage(path);
  },
  async loadText(src) {
    if (!isDevice(src)) return demoText(src);
    const path = devicePath(src);
    return /\.pdf$/i.test(path) ? pdfText(await devicePdf(path), devicePage(src)) : undefined;
  },
  importFile,
  templates,
  fullscreen: {
    active: () => !!document.fullscreenElement || document.body.classList.contains("iw-fullscreen"),
    toggle: () => {
      // A sandboxed frame may refuse real full screen: fall back to hiding the demo's chrome.
      const on = !(document.fullscreenElement || document.body.classList.contains("iw-fullscreen"));
      document.body.classList.toggle("iw-fullscreen", on);
      if (on) void document.documentElement.requestFullscreen?.().catch(() => undefined);
      else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
  },
  async outline(file) {
    if (isDevice(file)) return pdfOutline(await devicePdf(file));
    if (file !== DEMO_PDF) return [];
    return [
      { title: "1 Differentiation", page: 1, depth: 0 },
      { title: "1.1 The chain rule", page: 1, depth: 1 },
      { title: "2 Integration", page: 2, depth: 0 },
    ];
  },
  openUrl(url) {
    canvas.setStatus(`Would open ${url}`);
  },
  onNote(body) {
    note = body;
  },
  // Enough Markdown for the demo: maths is typeset, the rest shows as written.
  renderMarkdown(markdown, into) {
    into.style.whiteSpace = "pre-wrap";
    const tex = soleMath(markdown);
    into.textContent = markdown;
    if (tex === undefined) return;
    const out = document.createElement("div");
    typesetMath(tex, out).then(() => into.replaceChildren(out), () => undefined);
  },
  async pickPicture() {
    return { src: DEMO_PHOTO, w: 800, h: 500 };
  },
  async pickPdf() {
    return { file: DEMO_PDF, sizes: PDF_PAGES };
  },
});
canvas.setStatus("Ready");

// Test hooks: read-only views of state for the browser checks.
Object.assign(window, {
  inkweave: {
    canvas,
    text: () => serializeNotebook(parsed.head, canvas.doc),
    note: () => note,
    openProbe,
  },
});
