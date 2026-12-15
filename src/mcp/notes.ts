// The tools for the rest of the vault: search, ordinary notes, and the graph
// (links, backlinks and tags), so an agent can connect handwriting to what
// the vault already holds. A notebook reads here as its text and its links.
import { Vault, VaultError } from "./vault";

const MARKER_LINE = /^%% Inkweave: .*%%[ \t]*$/m;
/** The link lines a notebook keeps for its ink: `- [[Note]] ![[preview.svg]] ^iw-id`. */
const INK_LINK = /^- \[\[.*\^iw-[a-z0-9]{4,24}\s*$/;
const OWN_PREVIEW = /iw-[a-z0-9]{4,24}\.svg$/;

type Note = { path: string; text: string; notebook: boolean };

async function notes(vault: Vault): Promise<{ files: string[]; notes: Note[] }> {
  const files = await vault.files();
  const out: Note[] = [];
  for (const f of files) if (/\.md$/i.test(f)) out.push(await vault.note(f));
  return { files, notes: out };
}

/** Text without code, where [[ and # are not links and tags. Line count is kept. */
const prose = (text: string) =>
  text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, (m) => m.replace(/[^\n]/g, "")).replace(/`[^`\n]*`/g, "");

type Link = { target: string; ink?: boolean };

/** Where a note's links point, each target once, in order. */
export function linksIn(text: string): Link[] {
  const out = new Map<string, Link>();
  for (const line of prose(text).split("\n")) {
    const ink = INK_LINK.test(line);
    const wiki = [...line.matchAll(/\[\[([^\]\n]+)\]\]/g)].map((m) => m[1].split("|")[0].split("#")[0].trim());
    const markdown = [...line.matchAll(/\]\(<?([^)>\s]+\.(?:md|pdf|canvas|base|png|jpe?g|svg))(?:#[^)>]*)?>?\)/gi)]
      .filter((m) => !/^[a-z][a-z0-9+.-]*:/i.test(m[1]))
      .map((m) => unescape(m[1]));
    for (const target of [...wiki, ...markdown]) {
      if (!target || OWN_PREVIEW.test(target)) continue;
      // Both typed and handwritten: still a link made by hand.
      if (ink || !out.has(target)) out.set(target, { target, ...(ink ? { ink } : {}) });
    }
  }
  return [...out.values()];
}

function unescape(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** A note's tags without #, from its frontmatter and its text, in order. */
export function tagsIn(text: string): string[] {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const own = fm ? /^tags?:[ \t]*(.*(?:\r?\n[ \t]*-[ \t]*.+)*)/m.exec(fm[1])?.[1] ?? "" : "";
  const listed = own.split(/[\s,[\]"']+/).map((t) => t.replace(/^#/, "")).filter((t) => t && t !== "-");
  const body = prose(fm ? text.slice(fm[0].length) : text);
  const inline = [...body.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gmu)].map((m) => m[1]).filter((t) => /[^\p{N}/]/u.test(t));
  return [...new Set([...listed, ...inline])].sort((a, b) => a.localeCompare(b));
}

const title = (path: string) => path.replace(/^.*\//, "").replace(/\.md$/i, "");

export async function searchVault(vault: Vault, query: string, limit = 20) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) throw new VaultError("Nothing to search for.");
  const results = (await notes(vault)).notes.flatMap((n) => {
    const text = n.text.toLowerCase(),
      path = n.path.toLowerCase(),
      name = title(path);
    const tags = terms.some((t) => t.startsWith("#")) ? tagsIn(n.text).map((t) => t.toLowerCase()) : [];
    let score = 0;
    for (const t of terms) {
      if (t.length > 1 && t.startsWith("#")) {
        if (!tags.some((tag) => tag === t.slice(1) || tag.startsWith(`${t.slice(1)}/`))) return [];
        score += 3;
        continue;
      }
      const hits = text.split(t).length - 1;
      if (!hits && !path.includes(t)) return [];
      score += Math.min(hits, 5) + (name.includes(t) ? 10 : 0);
    }
    const words = terms.filter((t) => !t.startsWith("#"));
    const lines = n.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !MARKER_LINE.test(l) && words.some((t) => l.toLowerCase().includes(t)));
    return [{ score, path: n.path, ...(n.notebook ? { notebook: true } : {}), lines: lines.slice(0, 3).map((l) => (l.length > 200 ? `${l.slice(0, 200)}…` : l)) }];
  });
  results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return { found: results.length, results: results.slice(0, limit).map(({ score: _score, ...r }) => r) };
}

export async function readNote(vault: Vault, path: string) {
  const n = await vault.note(path);
  return { path: n.path, ...(n.notebook ? { notebook: true } : {}), markdown: n.text };
}

export async function noteLinks(vault: Vault, path: string) {
  const me = await vault.note(path);
  const all = await notes(vault);
  const links: (Link & { path: string })[] = [];
  const unresolved: string[] = [];
  const find = Vault.finder(all.files);
  for (const l of linksIn(me.text)) {
    const to = find(l.target);
    if (to) links.push({ target: l.target, path: to, ...(l.ink ? { ink: true } : {}) });
    else unresolved.push(l.target);
  }
  const backlinks = all.notes.flatMap((n) => {
    if (n.path === me.path) return [];
    const here = linksIn(n.text).filter((l) => find(l.target) === me.path);
    return here.length ? [{ path: n.path, ...(here.some((l) => l.ink) ? { ink: true } : {}) }] : [];
  });
  return { path: me.path, tags: tagsIn(me.text), links, unresolved, backlinks };
}

// --- writing ------------------------------------------------------------------------

export async function writeNote(vault: Vault, path: string, markdown: string, append = false) {
  if (!markdown.trim()) throw new VaultError("Nothing to write.");
  const body = `${markdown.replace(/\s+$/, "")}\n`;
  if (!append) return { path: await vault.createNote(path, body), created: true };
  return vault.updateText(path, (text, notebook) => {
    if (notebook) throw new VaultError(`${path} is a notebook: add to its text with append_markdown.`);
    const before = text.replace(/\s+$/, "");
    return { text: before ? `${before}\n\n${body}` : body, result: { path, appended: body.length } };
  });
}

/** Replace one passage, which must occur exactly once so the change lands where it was meant. */
export async function editText(vault: Vault, path: string, oldText: string, newText: string) {
  if (!oldText) throw new VaultError("old_text must not be empty.");
  if (MARKER_LINE.test(newText)) throw new VaultError("Refused: the text contains Inkweave's data marker line.");
  return vault.updateText(path, (text) => {
    // Agents write \n; a note saved on Windows may hold \r\n.
    const crlf = text.includes("\r\n") && !text.includes(oldText);
    const was = crlf ? oldText.replace(/\r?\n/g, "\r\n") : oldText,
      now = crlf ? newText.replace(/\r?\n/g, "\r\n") : newText;
    const times = text.split(was).length - 1;
    if (!times) throw new VaultError(`old_text was not found in ${path}. Read it first and copy the passage exactly.`);
    if (times > 1) throw new VaultError(`old_text occurs ${times} times in ${path}: include more of the text around it.`);
    const at = text.indexOf(was);
    return { text: text.slice(0, at) + now + text.slice(at + was.length), result: { path, replaced: true } };
  });
}
