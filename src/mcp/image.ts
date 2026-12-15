// What kind of picture a file is and its natural size, from its first bytes.

/** File types Obsidian shows as pictures; `seen` ones can also be sent to an agent. */
const MIME: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };
const VIEWABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function imageType(path: string): string | undefined {
  return MIME[/\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? ""];
}
export const viewable = (mime: string | undefined): mime is string => !!mime && VIEWABLE.has(mime);

/** Natural size in pixels, or undefined when the file can't be read as that type. */
export function imageSize(data: Buffer, mime: string): { w: number; h: number } | undefined {
  try {
    const s = read(data, mime);
    return s && s.w > 0 && s.h > 0 ? s : undefined;
  } catch {
    return undefined; // cut short
  }
}

function read(d: Buffer, mime: string): { w: number; h: number } | undefined {
  switch (mime) {
    case "image/png":
      return d.toString("latin1", 12, 16) === "IHDR" ? { w: d.readUInt32BE(16), h: d.readUInt32BE(20) } : undefined;
    case "image/gif":
      return d.toString("latin1", 0, 3) === "GIF" ? { w: d.readUInt16LE(6), h: d.readUInt16LE(8) } : undefined;
    case "image/jpeg":
      return jpeg(d);
    case "image/webp": {
      const kind = d.toString("latin1", 12, 16);
      if (kind === "VP8X") return { w: d.readUIntLE(24, 3) + 1, h: d.readUIntLE(27, 3) + 1 };
      if (kind === "VP8 ") return { w: d.readUInt16LE(26) & 0x3fff, h: d.readUInt16LE(28) & 0x3fff };
      if (kind !== "VP8L") return undefined;
      const bits = d.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    case "image/svg+xml": {
      const tag = /<svg\b[^>]*>/i.exec(d.toString("utf8", 0, 4096))?.[0] ?? "";
      const view = /\bviewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(tag);
      if (view) return { w: Number(view[1]), h: Number(view[2]) };
      const side = (name: string) => Number(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, "i").exec(tag)?.[1]);
      return { w: side("width"), h: side("height") };
    }
  }
}

function jpeg(d: Buffer): { w: number; h: number } | undefined {
  if (d.readUInt16BE(0) !== 0xffd8) return undefined;
  let sideways = false;
  for (let at = 2; at < d.length; ) {
    if (d[at] !== 0xff) return undefined;
    const marker = d[at + 1];
    const length = d.readUInt16BE(at + 2);
    if (marker === 0xe1 && d.toString("latin1", at + 4, at + 8) === "Exif") sideways = exifTurn(d.subarray(at + 10, at + 2 + length)) >= 5;
    // Start-of-frame markers, except the three in that range that are tables.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const h = d.readUInt16BE(at + 5),
        w = d.readUInt16BE(at + 7);
      return sideways ? { w: h, h: w } : { w, h };
    }
    at += 2 + length;
  }
}

/** A phone photo's orientation: 5 to 8 are shown on their side. */
function exifTurn(t: Buffer): number {
  const le = t.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (le ? t.readUInt16LE(at) : t.readUInt16BE(at));
  const dir = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
  if (dir + 2 > t.length) return 1;
  for (let i = 0, n = u16(dir); i < n; i++) {
    const at = dir + 2 + i * 12;
    if (at + 12 > t.length) return 1;
    if (u16(at) === 0x0112) return u16(at + 8);
  }
  return 1;
}
