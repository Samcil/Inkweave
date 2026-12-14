import { Page } from "./model";
export const folder = "Inkweave";
export function board(text: string) {
  const matches = [
    ...text.matchAll(
      /!\[\[(?:[^\]\n]*\/)?iw-page-([a-f0-9-]{36})\.svg(?:\|[^\]]*)?\]\]/g,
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
  const append = (line: string) => {
    text += (text ? "\n\n" : "") + line + "\n";
  };
  if (!before) append("![[Inkweave/iw-page-" + page.id + ".svg]]");
  for (const r of before?.regions ?? []) {
    if (page.regions.some((other) => other.id === r.id)) continue;
    const line = text.split(/\r?\n/).find((l) => l.endsWith(" " + block(r.id)));
    if (!line) continue;
    if (
      !line.includes("iw-region-" + r.id + ".svg|260]]") ||
      !/^!\[\[(?:[^\]\n]*\/)?iw-region-[a-f0-9-]+\.svg\|260\]\] \[\[[^\]]+\]\] \^iw-[a-f0-9-]+$/.test(
        line,
      )
    )
      throw Error("Edited equation block. Remove its line manually to unlink.");
    text = text
      .split("\n")
      .filter((l) => l.trimEnd() !== line)
      .join("\n");
  }
  for (const r of page.regions) {
    if (before?.regions.some((old) => old.id === r.id)) continue;
    const link = links.get(r.id);
    if (!link) throw Error("Missing target");
    append(
      "![[Inkweave/iw-region-" +
        r.id +
        ".svg|260]] " +
        link +
        " " +
        block(r.id),
    );
  }
  return text;
}
