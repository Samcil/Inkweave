// The page sizes of a PDF, read from the file itself: enough to put each page
// under a notebook page at the right shape, without a PDF library. Objects are
// scanned in file order (a later copy replaces an earlier one, as PDF updates
// work), including those packed in compressed object streams, then the page
// tree is walked from the catalogue.
import { inflateSync } from "node:zlib";

export type PageSize = { w: number; h: number };
type PdfBox = [number, number, number, number];

const SIZE_LIMIT = 400e6;

export function pdfPageSizes(file: Buffer): PageSize[] {
  if (file.length > SIZE_LIMIT) throw new Error("the PDF is too large to read");
  if (!file.subarray(0, 1024).includes("%PDF-")) throw new Error("that file is not a PDF");
  const text = file.toString("latin1");
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(text)) throw new Error("the PDF is encrypted (password-protected), so its pages can't be read");
  const objects = readObjects(file, text);
  const roots = [...text.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
  const catalogue = objects.get(Number(roots.at(-1)?.[1])) ?? [...objects.values()].find((o) => /\/Type\s*\/Catalog\b/.test(o));
  const top = catalogue ? ref(catalogue, "Pages") : undefined;
  const out: PageSize[] = [];
  if (top !== undefined) walk(objects, top, {}, new Set(), out);
  if (!out.length) throw new Error("no pages could be found in the PDF");
  return out;
}

/** Object number -> its text (a stream's dictionary only). */
function readObjects(file: Buffer, text: string): Map<number, string> {
  const objects = new Map<number, string>();
  const start = /(\d+)\s+\d+\s+obj\b/g;
  for (let m = start.exec(text); m; m = start.exec(text)) {
    const from = start.lastIndex;
    const end = text.indexOf("endobj", from);
    const body = text.slice(from, end < 0 ? text.length : end);
    const s = /\bstream\r?\n/.exec(body);
    const dict = s ? body.slice(0, s.index) : body;
    objects.set(Number(m[1]), dict);
    if (!s) {
      start.lastIndex = end < 0 ? text.length : end;
      continue;
    }
    // Skip the stream's bytes: they may hold anything, "obj" and "endobj" included.
    const data = from + s.index + s[0].length;
    const length = Number(/\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict)?.[1]);
    const stated = Number.isFinite(length) && /^\s*endstream/.test(text.slice(data + length, data + length + 20));
    const found = text.indexOf("endstream", data);
    const stop = stated ? data + length : found < 0 ? text.length : found;
    start.lastIndex = stop;
    if (/\/Type\s*\/ObjStm\b/.test(dict)) unpack(file.subarray(data, stop), dict, objects);
  }
  return objects;
}

function unpack(data: Buffer, dict: string, objects: Map<number, string>) {
  let text: string;
  try {
    text = (/\/FlateDecode\b/.test(dict) ? inflateSync(data, { maxOutputLength: SIZE_LIMIT }) : data).toString("latin1");
  } catch {
    return; // damaged: the pages it held are reported missing, or come from another copy
  }
  const first = Number(/\/First\s+(\d+)/.exec(dict)?.[1] ?? 0);
  const index = text.slice(0, first).trim().split(/\s+/).map(Number);
  for (let i = 0; i + 1 < index.length; i += 2) {
    const next = index[i + 3];
    objects.set(index[i], text.slice(first + index[i + 1], next === undefined ? undefined : first + next));
  }
}

const ref = (body: string, key: string): number | undefined => {
  const m = new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`).exec(body);
  return m ? Number(m[1]) : undefined;
};

/** An array entry's inside, written in place or in an object of its own. */
function array(objects: Map<number, string>, body: string, key: string): string | undefined {
  const inline = new RegExp(`/${key}\\s*\\[([^\\]]*)\\]`).exec(body);
  if (inline) return inline[1];
  const at = ref(body, key);
  return at === undefined ? undefined : /\[([^\]]*)\]/.exec(objects.get(at) ?? "")?.[1];
}

function box(objects: Map<number, string>, body: string, key: string): PdfBox | undefined {
  const n = array(objects, body, key)?.trim().split(/\s+/).map(Number);
  if (!n || n.length !== 4 || !n.every(Number.isFinite)) return undefined;
  return [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])];
}

type Inherited = { media?: PdfBox; crop?: PdfBox; rotate?: number };

function walk(objects: Map<number, string>, id: number, from: Inherited, seen: Set<number>, out: PageSize[]) {
  const body = objects.get(id);
  if (body === undefined || seen.has(id)) return;
  seen.add(id);
  const turn = /\/Rotate\s+(-?\d+)/.exec(body);
  const here: Inherited = {
    media: box(objects, body, "MediaBox") ?? from.media,
    crop: box(objects, body, "CropBox") ?? from.crop,
    rotate: turn ? Number(turn[1]) : from.rotate,
  };
  const kids = array(objects, body, "Kids");
  if (kids !== undefined) {
    for (const k of kids.matchAll(/(\d+)\s+\d+\s+R/g)) walk(objects, Number(k[1]), here, seen, out);
    return;
  }
  const m = here.media ?? [0, 0, 612, 792];
  const c = here.crop ?? m;
  const w = Math.min(m[2], c[2]) - Math.max(m[0], c[0]),
    h = Math.min(m[3], c[3]) - Math.max(m[1], c[1]);
  const size = w > 0 && h > 0 ? { w, h } : { w: m[2] - m[0], h: m[3] - m[1] };
  out.push(Math.abs((here.rotate ?? 0) % 180) === 90 ? { w: size.h, h: size.w } : size);
}
