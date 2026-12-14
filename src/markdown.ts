import type { Page } from "./model";
export const folder = "Inkweave";
export function board(text: string) {
  const matches = [
    ...text.matchAll(
      /!\[\[(?:[^\]\n]*\/)?iw-page-([a-f0-9-]{36})\.svg(?:\|[^\]\n]*)?\]\]/g,
    ),
  ];
  if (matches.length > 1)
    throw Error("Only one writing area per note is supported.");
  return matches[0]?.[1];
}
export const block = (id: string) => "^iw-" + id;

export function update(
  text: string,
  before: Page | null,
  page: Page,
  links: Map<string, string>,
) {
  if (board(text) !== before?.id)
    throw Error("Writing area changed. Reopen the note.");
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const append = (line: string) => {
    if (text) {
      if (!text.endsWith("\n")) text += newline;
      if (!text.endsWith(newline + newline)) text += newline;
    }
    text += line + newline;
  };
  if (!before) append(`![[${folder}/iw-page-${page.id}.svg]]`);
  const keep = new Set(page.regions.map((r) => r.id));
  for (const r of before?.regions ?? []) {
    if (keep.has(r.id)) continue;
    const lines = text.split("\n");
    const matches = lines.filter(
      (line) =>
        line.includes(" " + block(r.id)) ||
        line.includes("![[Inkweave/iw-region-" + r.id + ".svg|260]]"),
    );
    if (!matches.length) continue;
    const line = matches[0].trimEnd();
    if (
      matches.length !== 1 ||
      !line.endsWith(" " + block(r.id)) ||
      !line.includes("iw-region-" + r.id + ".svg|260]]") ||
      !/^!\[\[(?:[^\]\n]*\/)?iw-region-[a-f0-9-]+\.svg\|260\]\] \[\[[^\]]+\]\] \^iw-[a-f0-9-]+$/.test(
        line,
      )
    )
      throw Error("Edited equation block. Remove its line manually to unlink.");
    lines.splice(lines.indexOf(matches[0]), 1);
    text = lines.join("\n");
  }
  const existing = new Set(before?.regions.map((r) => r.id));
  for (const r of page.regions) {
    if (existing.has(r.id)) continue;
    const link = links.get(r.id);
    if (!link) throw Error("Missing target");
    append(`![[${folder}/iw-region-${r.id}.svg|260]] ${link} ${block(r.id)}`);
  }
  return text;
}
