// The notebook file is ordinary Markdown:
//
//   ---
//   inkweave: notebook
//   ---
//   ...anything the user writes (kept byte for byte)...
//   %% Inkweave: handwriting data below. Edit above this line. %%
//
//   - [[Power rule]] ![[Calculus iw-r1.svg]] ^iw-r1     <- indexed by Obsidian
//   - attachment [[Papers/a.pdf#page=3]] ^iw-p1          <- a picture's file
//   - math $\frac{dy}{dx} = 2x$ ^iw-m1                   <- typeset maths (Obsidian renders it)
//
//   %%
//   ```inkweave-page                                     <- hidden data
//   page <id> <paper> <w>x<h> [tint]      (tint: a name, or #rrggbb since 0.13)
//   ! <picture or maths> <x> <y> <w> <h> [locked]
//   @ <region> <stroke,stroke,...>
//   <one stroke per line>
//   ```
//   ```inkweave-contents                                 <- the person's contents (0.12)
//   + <id> <page id> <depth> <flags> <title>              <- an entry they added
//   = <key> <flags> [title]                               <- their change to a PDF entry
//   ```
//   %%
//
// Link lines sit outside the comment so the graph, backlinks and block
// references see them. Stroke data sits inside it, so it never renders.
// A picture's file is named on a visible link line too, so renaming or moving
// the file updates it, and the file counts as used.
import { decodeStroke, encodeStroke } from "./codec";
import { MAX_DEPTH, cleanTitle } from "./toc";
import {
  ID_PATTERN,
  PAPERS,
  isTint,
  MATH_PREFIX,
  blankPage,
  isMath,
  mathTex,
  validTex,
  type Doc,
  type Item,
  type Page,
  type Paper,
  type Region,
  type Stroke,
  type Tint,
  type TocEntry,
  type TocMark,
} from "./types";

export const MARKER =
  "%% Inkweave: handwriting data below. Edit above this line. %%";
const MARKER_TEST = /^%% Inkweave: .*%%[ \t]*$/;
const LINK =
  /^- (?:\[\[([^\]\n]+)\]\]|ink excerpt)(?: !\[\[([^\]\n]+)\]\])? \^iw-([a-z0-9]{4,24})[ \t]*$/;
const ATTACHMENT = /^- attachment \[\[([^\]\n]+)\]\] \^iw-([a-z0-9]{4,24})[ \t]*$/;
// Maths placed on a page: its LaTeX in a visible line, so the note shows it
// typeset and search finds it. Placed like a picture inside the page block.
const MATH_LINE = /^- math \$([^$\n]+)\$ \^iw-([a-z0-9]{4,24})[ \t]*$/;
const NUM = "(-?\\d{1,6}(?:\\.\\d{1,2})?)";
const PLACEMENT = new RegExp(`^! ([a-z0-9]{4,24}) ${NUM} ${NUM} ${NUM} ${NUM}( locked)?$`);
const FENCE_OPEN = "```inkweave-page";
const TOC_OPEN = "```inkweave-contents";
// Flags: p pinned, h hidden, "-" neither.
const TOC_ADD = /^\+ ([a-z0-9]{4,24}) ([a-z0-9]{4,24}) (\d) (-|p|h|ph) (.+)$/;
const TOC_MARK = /^= ([a-z0-9]{4,24}) (-|p|h|ph)(?: (.+))?$/;
const flagsOf = (f: string) => ({ ...(f.includes("p") ? { pin: true as const } : {}), ...(f.includes("h") ? { hide: true as const } : {}) });
const flagText = (x: { pin?: true; hide?: true }) => (x.pin ? "p" : "") + (x.hide ? "h" : "") || "-";

export class FormatError extends Error {
  constructor(
    message: string,
    /** 1-based line number in the file. */
    readonly line: number,
  ) {
    super(`Line ${line}: ${message}`);
  }
}

export type Parsed = {
  /** Everything before the marker, verbatim (frontmatter included). */
  head: string;
  doc: Doc;
  /** Recoverable oddities, for example duplicate stroke IDs from a text merge. */
  warnings: string[];
  /** Line (0-based) of each region's link line, for backlink navigation. */
  linkLines: Map<string, number>;
};

export const FRONTMATTER_KEY = "inkweave";
export const FRONTMATTER_VALUE = "notebook";

export function newNotebookText(paper: Paper = "dots"): string {
  return serializeNotebook(
    `---\n${FRONTMATTER_KEY}: ${FRONTMATTER_VALUE}\n---\n\n`,
    { pages: [blankPage(paper)] },
  );
}

type RawPage = {
  header: { id: string; paper: Paper; width: number; height: number; tint?: Tint };
  regions: { id: string; ids: string[] }[];
  strokes: Stroke[];
  items: Omit<Item, "src">[];
};

export function parseNotebook(text: string): Parsed {
  const lines = text.split(/\r?\n/);
  const markerIndex = lines.findIndex((l) => MARKER_TEST.test(l));
  const warnings: string[] = [];
  const linkLines = new Map<string, number>();
  if (markerIndex < 0)
    return { head: text, doc: { pages: [blankPage()] }, warnings, linkLines };

  // Slice the head from the original text so CRLF and trailing spaces survive.
  let offset = 0;
  for (let i = 0; i < markerIndex; i++) {
    offset = text.indexOf("\n", offset) + 1;
  }
  const head = text.slice(0, offset);

  const links = new Map<string, { target?: string; preview?: string }>();
  const attachments = new Map<string, string>();
  const pages: RawPage[] = [];
  let inComment = false;
  let page: RawPage | undefined;
  let expectHeader = false;
  let inToc = false;
  const added = new Map<string, TocEntry>();
  const marks = new Map<string, TocMark>();

  for (let i = markerIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const fail = (m: string): never => {
      throw new FormatError(m, lineNo);
    };
    if (inToc) {
      if (line === "```") {
        inToc = false;
        continue;
      }
      const a = TOC_ADD.exec(line);
      if (a) {
        if (Number(a[3]) > MAX_DEPTH || cleanTitle(a[5]) !== a[5]) fail("bad contents entry");
        added.delete(a[1]); // a merge's repeat: the later copy wins
        added.set(a[1], { id: a[1], page: a[2], depth: Number(a[3]), title: a[5], ...flagsOf(a[4]) });
        continue;
      }
      const m = TOC_MARK.exec(line);
      if (m) {
        if (m[3] !== undefined && cleanTitle(m[3]) !== m[3]) fail("bad contents mark");
        marks.delete(m[1]);
        marks.set(m[1], { key: m[1], ...(m[3] !== undefined ? { title: m[3] } : {}), ...flagsOf(m[2]) });
        continue;
      }
      fail("bad contents line");
    }
    if (page || expectHeader) {
      if (line === "```") {
        if (expectHeader) fail("page block without a header");
        pages.push(page!);
        page = undefined;
        continue;
      }
      if (expectHeader) {
        const m = /^page ([a-z0-9]{4,24}) ([a-z]+) (\d{2,6})x(\d{2,6})(?: ([a-z]+|#[0-9a-f]{6}))?$/.exec(
          line,
        );
        if (!m || !PAPERS.includes(m[2] as Paper) || (m[5] !== undefined && !isTint(m[5])))
          fail("bad page header");
        page = {
          header: {
            id: m![1],
            paper: m![2] as Paper,
            width: Number(m![3]),
            height: Number(m![4]),
            ...(m![5] ? { tint: m![5] as Tint } : {}),
          },
          regions: [],
          strokes: [],
          items: [],
        };
        expectHeader = false;
        continue;
      }
      if (line.startsWith("! ")) {
        const m = PLACEMENT.exec(line);
        const [x, y, w, h] = m ? m.slice(2, 6).map(Number) : [];
        if (!m || !(w > 0) || !(h > 0)) fail("bad picture");
        page!.items.push({ id: m![1], x, y, w, h, ...(m![6] ? { locked: true } : {}) });
        continue;
      }
      if (line.startsWith("@ ")) {
        const [, id, list] = line.split(" ");
        const ids = (list ?? "").split(",");
        if (!ID_PATTERN.test(id) || !ids.every((s) => ID_PATTERN.test(s)))
          fail("bad region");
        page!.regions.push({ id, ids });
        continue;
      }
      try {
        page!.strokes.push(decodeStroke(line));
      } catch (e) {
        fail(`bad stroke (${(e as Error).message})`);
      }
      continue;
    }
    if (line.trim() === "") continue;
    if (line.trim() === "%%") {
      inComment = !inComment;
      continue;
    }
    if (inComment && line === FENCE_OPEN) {
      expectHeader = true;
      continue;
    }
    if (inComment && line === TOC_OPEN) {
      inToc = true;
      continue;
    }
    const attachment = !inComment && ATTACHMENT.exec(line);
    if (attachment) {
      attachments.set(attachment[2], attachment[1]);
      continue;
    }
    const math = !inComment && MATH_LINE.exec(line);
    if (math) {
      if (!validTex(math[1])) fail("bad maths");
      attachments.set(math[2], MATH_PREFIX + math[1]);
      continue;
    }
    const link = !inComment && LINK.exec(line);
    if (link) {
      links.set(link[3], { target: link[1], preview: link[2] });
      linkLines.set(link[3], i);
      continue;
    }
    fail(
      "unexpected text in the Inkweave section. Move your own notes above the Inkweave line.",
    );
  }
  if (page || expectHeader || inToc)
    throw new FormatError(inToc ? "unterminated contents block" : "unterminated page block", lines.length);
  if (inComment) throw new FormatError("unterminated %% comment", lines.length);

  // Resolve pages, de-duplicate stroke IDs (a text merge can repeat a line:
  // keep the later copy, which is the newer edit in a line-ordered merge).
  // A merge can also repeat a whole page block: fold the copies together so
  // neither device's ink is lost.
  const byPage = new Map<string, RawPage>();
  for (const raw of pages) {
    const first = byPage.get(raw.header.id);
    if (!first) {
      byPage.set(raw.header.id, { header: raw.header, strokes: [...raw.strokes], regions: [...raw.regions], items: [...raw.items] });
      continue;
    }
    warnings.push(`Page ${raw.header.id} appeared twice: combined the copies`);
    first.header = raw.header;
    first.strokes.push(...raw.strokes);
    const ids = new Set(raw.regions.map((r) => r.id));
    first.regions = [...first.regions.filter((r) => !ids.has(r.id)), ...raw.regions];
    const pics = new Set(raw.items.map((p) => p.id));
    first.items = [...first.items.filter((p) => !pics.has(p.id)), ...raw.items];
  }
  const out: Page[] = [];
  for (const raw of byPage.values()) {
    const byId = new Map<string, Stroke>();
    let repeats = 0;
    for (const s of raw.strokes) {
      if (byId.has(s.id)) {
        repeats++;
        byId.delete(s.id);
      }
      byId.set(s.id, s);
    }
    if (repeats) warnings.push(`${repeats} repeated stroke line(s) on page ${raw.header.id}: kept the later copy`);
    const strokes = [...byId.values()];
    const regions: Region[] = [];
    for (const r of raw.regions) {
      const link = links.get(r.id);
      // A deleted link line means the user removed the link: respect that.
      if (!link) continue;
      const ids = r.ids.filter((id) => byId.has(id));
      if (!ids.length) continue;
      regions.push({ id: r.id, ids, ...link });
    }
    // As with links, a deleted attachment line means the picture was removed.
    const items: Item[] = [];
    for (const p of raw.items) {
      const src = attachments.get(p.id);
      if (src !== undefined) items.push({ ...p, src });
    }
    out.push({ ...raw.header, strokes, regions, ...(items.length ? { items } : {}) });
  }
  const toc = added.size || marks.size ? { toc: { added: [...added.values()], marks: [...marks.values()] } } : {};
  return {
    head,
    doc: { pages: out.length ? out : [blankPage()], ...toc },
    warnings,
    linkLines,
  };
}

/** Line number (0-based) of each region's link line in notebook text. */
export function findLinkLines(text: string): Map<string, number> {
  const out = new Map<string, number>();
  text.split("\n").forEach((line, i) => {
    const m = LINK.exec(line.replace(/\r$/, ""));
    if (m) out.set(m[3], i);
  });
  return out;
}

/**
 * A link target the LINK pattern reads back. Aliases (`Note|alias`) and
 * headings (`Note#Heading`) are fine; `]` and line breaks are not.
 */
export function validTarget(target: string): boolean {
  return /^[^\]\n\r]+$/.test(target);
}

export function linkLine(r: Region): string {
  // A target that cannot be written as a wikilink stays an excerpt rather
  // than producing a line the parser would reject.
  const link = r.target && validTarget(r.target) ? `[[${r.target}]]` : "ink excerpt";
  const preview = r.preview && validTarget(r.preview) ? ` ![[${r.preview}]]` : "";
  return `- ${link}${preview} ^iw-${r.id}`;
}

export function serializeNotebook(head: string, doc: Doc): string {
  const out: string[] = [];
  const start = head === "" || head.endsWith("\n") ? head : head + "\n";
  out.push(MARKER, "");
  const regions = doc.pages.flatMap((p) => p.regions);
  if (regions.length) out.push(...regions.map(linkLine), "");
  // A src the link pattern cannot read back is dropped rather than written
  // as a line that would make the file unreadable.
  const items = doc.pages.flatMap((p) => p.items ?? []).filter(writable);
  if (items.length) out.push(...items.map((i) => (isMath(i) ? `- math $${mathTex(i)}$ ^iw-${i.id}` : `- attachment [[${i.src}]] ^iw-${i.id}`)), "");
  out.push("%%");
  for (const p of doc.pages) {
    out.push(FENCE_OPEN, `page ${p.id} ${p.paper} ${p.width}x${p.height}${p.tint ? ` ${p.tint}` : ""}`);
    for (const i of p.items ?? [])
      if (writable(i)) out.push(`! ${i.id} ${num(i.x)} ${num(i.y)} ${num(i.w)} ${num(i.h)}${i.locked ? " locked" : ""}`);
    for (const r of p.regions) out.push(`@ ${r.id} ${r.ids.join(",")}`);
    for (const s of p.strokes) if (s.points.length) out.push(encodeStroke(s)); // an empty stroke is unreadable
    out.push("```");
  }
  const toc = doc.toc;
  if (toc && (toc.added.length || toc.marks.length)) {
    out.push(TOC_OPEN);
    // Lines the parser would refuse are left out rather than making the file unreadable.
    for (const e of toc.added)
      if (ID_PATTERN.test(e.id) && ID_PATTERN.test(e.page) && cleanTitle(e.title) === e.title && e.depth >= 0 && e.depth <= MAX_DEPTH)
        out.push(`+ ${e.id} ${e.page} ${e.depth} ${flagText(e)} ${e.title}`);
    for (const m of toc.marks)
      if (ID_PATTERN.test(m.key) && (m.title === undefined || cleanTitle(m.title) === m.title))
        out.push(`= ${m.key} ${flagText(m)}${m.title !== undefined ? ` ${m.title}` : ""}`);
    out.push("```");
  }
  out.push("%%", "");
  return start + out.join("\n");
}

/** An item whose line the parser reads back: a linkable file, or one-line maths. */
function writable(i: Item): boolean {
  return isMath(i) ? validTex(mathTex(i)) : validTarget(i.src);
}

/** Picture geometry with at most two decimals, as PLACEMENT reads it. */
function num(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/**
 * Where the hidden page data sits: the `%%` comment after the marker that
 * holds the page blocks, and the marker above the visible index lines
 * (`markerLine`). Lines are 0-based and inclusive; `from`/`to` are
 * character offsets (`to` just past the closing `%%`). Reading view renders
 * this comment as one empty section and the editor folds it, so both need it
 * exactly. Undefined when the text is not a notebook or the comment is open.
 */
export function dataSpan(text: string): { markerLine: number; startLine: number; endLine: number; from: number; to: number; pages: number } | undefined {
  const starts: number[] = [];
  const lines: string[] = [];
  for (let at = 0; at <= text.length; ) {
    const nl = text.indexOf("\n", at);
    const end = nl < 0 ? text.length : nl;
    starts.push(at);
    lines.push(text.slice(at, end).replace(/\r$/, ""));
    if (nl < 0) break;
    at = nl + 1;
  }
  const marker = lines.findIndex((l) => MARKER_TEST.test(l));
  if (marker < 0) return undefined;
  const open = lines.findIndex((l, i) => i > marker && l === "%%" && (lines[i + 1]?.startsWith(FENCE_OPEN) || lines[i + 1]?.startsWith(TOC_OPEN)));
  if (open < 0) return undefined;
  let fenced = false;
  for (let i = open + 1; i < lines.length; i++) {
    // Inside a page or contents block a lone %% is data, not the comment's end.
    if (lines[i] === "```") fenced = false;
    else if (lines[i].startsWith("```")) fenced = true;
    else if (!fenced && lines[i] === "%%") {
      const pages = lines.slice(open, i).filter((l) => l.startsWith(FENCE_OPEN)).length;
      return { markerLine: marker, startLine: open, endLine: i, from: starts[open], to: starts[i] + 2, pages };
    }
  }
  return undefined;
}

/** True when a file's frontmatter marks it as a notebook. */
export function isNotebookFrontmatter(fm: unknown): boolean {
  return (
    !!fm &&
    typeof fm === "object" &&
    (fm as Record<string, unknown>)[FRONTMATTER_KEY] === FRONTMATTER_VALUE
  );
}

/** Add Markdown at the end of the user's text, as its own paragraph. */
export function appendToHead(head: string, markdown: string): string {
  const body = markdown.trim();
  if (!body) return head;
  const base = head.replace(/\s+$/, "");
  // Directly after frontmatter, one newline is enough; elsewhere a blank line.
  const sep = base === "" ? "" : /(^|\n)---$/.test(base) && base.startsWith("---") ? "\n" : "\n\n";
  return `${base}${sep}${body}\n\n`;
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;

/** The user's text without its frontmatter, for showing above the pages. */
export function headBody(head: string): string {
  return head.replace(FRONTMATTER, "").trim();
}

/** The head with the user's text changed: its frontmatter, and the space round the text, stay as they were. */
export function withBody(head: string, body: string): string {
  const old = headBody(head),
    text = body.trim();
  if (text === old) return head;
  const matter = FRONTMATTER.exec(head)?.[0] ?? "";
  if (!old || !text) return appendToHead(matter, text);
  const at = head.indexOf(old, matter.length);
  return head.slice(0, at) + text + head.slice(at + old.length);
}
