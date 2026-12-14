import type { Page } from "./model";
export const folder = "Inkweave";
const preview =
  /!\[\[(?:[^\]\n]*\/)?iw-page-([a-f0-9-]{36})\.svg(?:\|[^\]\n]*)?\]\]/g;

type Reference = {
  id: string;
  index: number;
  inline: boolean;
  fenced: boolean;
};

// Legacy notes may have one bare preview. Multiple pages must each have
// a distinct, standalone inkweave fence, never a nested example or copy.
export function reference(
  text: string,
  requested?: string,
): Reference | undefined {
  const lines = text.split("\n");
  const refs = new Map<string, Reference>();
  let fence = "",
    start = -1;
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) {
        start = index;
        fence = marker[1];
      } else if (marker[1].startsWith(fence) && line.trim() === marker[1])
        fence = "";
    }
    for (const match of line.matchAll(preview)) {
      const id = match[1];
      if (refs.has(id))
        throw Error("Only one writing area per page ID is supported.");
      const inline =
        !!fence &&
        start === index - 1 &&
        lines[start].trim() === "```inkweave" &&
        lines[index + 1]?.trim() === "```" &&
        line.trim() === match[0];
      refs.set(id, { id, index, inline, fenced: !!fence });
    }
  }
  if (refs.size > 1 && [...refs.values()].some((ref) => !ref.inline))
    throw Error("Only one writing area is supported outside inline blocks.");
  if (requested === undefined) return refs.values().next().value;
  const ref = refs.get(requested);
  if (!ref) throw Error("Writing area changed. Reopen the note.");
  return ref;
}

export const board = (text: string) => reference(text)?.id;
export const block = (id: string) => "^iw-" + id;

// The wiki link in the note is authoritative. Preserve aliases, folder paths
// and subpaths exactly, including edits Obsidian makes after a note rename.
function equation(line: string) {
  const match =
    /^!\[\[(?:[^\]\n]*\/)?iw-region-([a-f0-9-]{36})\.svg\|260\]\] (\[\[[^\]\n]+\]\]) \^iw-\1$/.exec(
      line.trimEnd(),
    );
  return match && { id: match[1], target: match[2] };
}

export function readLinks(text: string) {
  const links = new Map<string, string>();
  for (const line of text.split("\n")) {
    const item = equation(line);
    if (item) links.set(item.id, item.target);
  }
  return links;
}

export function update(
  text: string,
  before: Page | null,
  page: Page,
  links: Map<string, string>,
  mode: "append" | "inline" | "default" = "default",
) {
  const ref = reference(text, before?.id);
  if (mode === "append") {
    if (ref && !ref.inline)
      throw Error(
        "Run Add a drawing sheet to convert the existing preview before adding a page.",
      );
  } else if (ref?.id !== before?.id || (mode === "inline" && !ref?.inline)) {
    throw Error("Writing area changed. Reopen the note.");
  }
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const append = (line: string) => {
    if (text) {
      if (!text.endsWith("\n")) text += newline;
      if (!text.endsWith(newline + newline)) text += newline;
    }
    text += line + newline;
  };
  if (!before) {
    const embed = `![[${folder}/iw-page-${page.id}.svg]]`;
    if (mode === "append") {
      append(["```inkweave", embed, "```"].join(newline));
      if (!reference(text, page.id)?.inline)
        throw Error("Close the code sample before adding a new page.");
    } else append(embed);
  }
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
    const item = equation(matches[0]);
    if (matches.length !== 1 || item?.id !== r.id)
      throw Error("Edited equation block. Remove its line manually to unlink.");
    // This also runs on the latest text inside Vault.process. Undo after
    // autosave must restore the link actually removed, not a stale target.
    links.set(r.id, item.target);
    lines.splice(lines.indexOf(matches[0]), 1);
    text = lines.join("\n");
  }
  const existing = new Set(before?.regions.map((r) => r.id));
  for (const r of page.regions) {
    if (existing.has(r.id)) continue;
    if (text.includes(" " + block(r.id)))
      throw Error("Equation block already exists. Reopen the note.");
    const link = links.get(r.id);
    if (!link) throw Error("Missing target");
    append(`![[${folder}/iw-region-${r.id}.svg|260]] ${link} ${block(r.id)}`);
  }
  return text;
}

// Keep the original preview reference intact so older pages keep their identity.
export function wrapPreview(text: string) {
  const ref = reference(text);
  if (!ref) throw Error("No ink preview in this note.");
  if (ref.inline) return text;
  if (ref.fenced)
    throw Error("Move the ink preview outside the code sample first.");
  const lines = text.split("\n");
  const line = lines[ref.index].trimEnd();
  if (!/^!\[\[[^\]\n]+\]\]$/.test(line))
    throw Error("Place the ink preview on its own line first.");
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  lines[ref.index] =
    ["```inkweave", line, "```"].join(nl) +
    (lines[ref.index].endsWith("\r") ? "\r" : "");
  return lines.join("\n");
}
