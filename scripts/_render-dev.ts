import { readFileSync, writeFileSync } from "node:fs";
import { parseNotebook } from "../src/core/format";
import { strokeOutline, svgPath, strokeOpacity } from "../src/core/outline";
const dir = process.argv[2];
const parsed = parseNotebook(readFileSync(`${dir}/notebook.md`, "utf8"));
const doc = (parsed as any).doc;
console.log("pages", doc.pages.length, doc.pages.map((p: any) => p.strokes.length));
doc.pages.forEach((page: any, n: number) => {
  const body = page.strokes.map((s: any, i: number) => {
    const c = s.style.color === "auto" ? "#1e1e1e" : s.style.color;
    const lab = `<text x="${s.points[0].x}" y="${s.points[0].y}" font-size="11" fill="red">${i}</text>`;
    return `<path d="${svgPath(strokeOutline(s))}" fill="${c}" fill-opacity="${strokeOpacity(s.style)}"/>` + lab;
  }).join("");
  writeFileSync(`${dir}/page${n}.html`, `<html><body style="margin:0;background:#fff"><svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}" viewBox="0 0 ${page.width} ${page.height}">${body}</svg></body></html>`);
});
