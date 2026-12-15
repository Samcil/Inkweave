// The note's own Markdown, shown above the pages, as the pieces a person
// sees: a paragraph, an equation, a quote, a list. Pieces are positions in
// the text, so changing one leaves every other character as it was.

export type NoteBlock = { from: number; to: number };

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ITEM = /^\s*([-*+]|\d+[.)])\s/;
/** Footnotes and link definitions: text that only means something beside the text that uses it. */
const DEFINITION = /^ {0,3}\[[^\]]+\]:/m;

/** Split Markdown at its blank lines, but never inside maths, code or a spaced-out list. */
export function noteBlocks(body: string): NoteBlock[] {
  const text = body.trimEnd();
  if (!text) return [];
  if (DEFINITION.test(text)) return [{ from: 0, to: text.length }];
  const out: NoteBlock[] = [];
  let open: NoteBlock | undefined; // the piece being read
  let list = false; // it is a list, so it may go on after a blank line
  let until: ((line: string) => boolean) | undefined; // inside maths or code, to the line that ends it
  let at = 0;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const from = at,
      to = at + line.length;
    at += raw.length + 1;
    if (until) {
      open!.to = to;
      if (until(line)) until = undefined;
      continue;
    }
    if (!line.trim()) {
      if (open) out.push(open);
      open = undefined;
      continue;
    }
    if (!open) {
      const last = out[out.length - 1];
      if (last && list && (ITEM.test(line) || /^\s/.test(line))) open = out.pop()!;
      else {
        open = { from, to };
        list = ITEM.test(line);
      }
    }
    open.to = to;
    const fence = FENCE.exec(line)?.[1];
    if (fence) until = (l) => l.trim().startsWith(fence) && !l.trim().slice(fence.length).replaceAll(fence[0], "");
    else if ((line.split("$$").length - 1) % 2) until = (l) => l.includes("$$");
  }
  if (open) out.push(open);
  return out;
}

/** The text with one piece changed. Empty Markdown removes the piece and the gap it leaves. */
export function replaceBlock(body: string, block: NoteBlock, markdown: string): string {
  const before = body.slice(0, block.from),
    after = body.slice(block.to),
    text = markdown.trim();
  if (text) return before + text + after;
  const rest = after.replace(/^\s+/, "");
  return rest ? before + rest : before.trimEnd();
}

/** The text with a new piece at its end. */
export function appendBlock(body: string, markdown: string): string {
  const text = markdown.trim();
  return !text ? body : body.trim() ? `${body.trimEnd()}\n\n${text}` : text;
}

/** The LaTeX of a piece that is display maths and nothing else. */
export function soleMath(markdown: string): string | undefined {
  const m = /^\$\$([^$]+)\$\$$/.exec(markdown.trim());
  return m?.[1].trim() || undefined;
}
