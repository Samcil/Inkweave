// Rank the notes offered when linking ink, as Obsidian's own [[ suggestions do:
// fuzzy matches on names and aliases first, an offer to create a note last.
// The matcher is passed in (Obsidian's prepareFuzzySearch) so this stays pure.

export type NoteEntry<F> = { file: F; name: string; aliases: readonly string[]; mtime: number };
/** A note to link to; without `file`, a new note called `name`. */
export type LinkChoice<F> = { file?: F; name: string; alias?: string };
/** Higher is better; null means no match. */
export type Matcher = (query: string) => (text: string) => number | null;

const UNLINKABLE = /[[\]|#^]/;

export function rankLinkTargets<F>(query: string, notes: readonly NoteEntry<F>[], match: Matcher, limit = 50): LinkChoice<F>[] {
  const q = query.trim();
  if (!q) return [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, limit).map(({ file, name }) => ({ file, name }));
  const score = match(q);
  const found: { choice: LinkChoice<F>; score: number; mtime: number }[] = [];
  let exact = false;
  const lower = q.toLowerCase();
  for (const n of notes) {
    let best: { score: number; alias?: string } | undefined;
    for (const [text, alias] of [[n.name, undefined], ...n.aliases.map((a) => [a, a] as const)] as const) {
      if (text.toLowerCase() === lower) exact = true;
      const s = score(text);
      if (s !== null && (!best || s > best.score)) best = { score: s, alias };
    }
    if (best) found.push({ choice: best.alias ? { file: n.file, name: n.name, alias: best.alias } : { file: n.file, name: n.name }, score: best.score, mtime: n.mtime });
  }
  found.sort((a, b) => b.score - a.score || b.mtime - a.mtime);
  const out = found.slice(0, limit).map((f) => f.choice);
  if (!exact && !UNLINKABLE.test(q)) out.push({ name: q });
  return out;
}
