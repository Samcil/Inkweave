// The vault folder: notebooks, ordinary notes and attachments. The only module
// here that touches the file system. Every path is resolved inside the vault
// (symlinks included) and outside its hidden folders, only Markdown and the
// previews of linked ink are written, and writes go to a temp file that is
// renamed over the original, so Obsidian never sees half a file. Each change
// is remembered while the server runs, so an agent can take its own back.
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { dataSpan, newNotebookText, parseNotebook, serializeNotebook, type Parsed } from "../core/format";
import type { Doc, Paper } from "../core/types";

/** A refusal or failure the agent should see as a tool error. */
export class VaultError extends Error {}

/** Folders Obsidian never shows: settings, the trash, git. */
const hidden = (name: string) => name.startsWith(".") || name === "node_modules";
/** Changes kept for undo, per file. */
const UNDO_DEPTH = 50;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** True when the text's frontmatter says `inkweave: notebook`. */
export function isNotebookText(text: string): boolean {
  const fm = FRONTMATTER.exec(text.replace(/^﻿/, ""));
  return !!fm && /^inkweave:[ \t]*["']?notebook["']?[ \t]*$/m.test(fm[1]);
}

export type NotebookInfo = { path: string; pages: number; modified: string };

/** A preview to write beside a change, or (without `text`) to put in the vault's trash. */
export type SideFile = { path: string; text?: string };
type Changed = { head: string; doc: Doc; files?: SideFile[] };
type Change = { before: string; after: string; files: { path: string; before?: string }[] };

export class Vault {
  /** Per-file queues: agents call tools in parallel, and two writes must not interleave. */
  private queues = new Map<string, Promise<unknown>>();
  /** This server's own changes to each file, oldest first. */
  private changes = new Map<string, Change[]>();
  private constructor(readonly root: string) {}

  private key(abs: string): string {
    return process.platform === "win32" || process.platform === "darwin" ? abs.toLowerCase() : abs;
  }

  private serial<T>(abs: string, job: () => Promise<T>): Promise<T> {
    const key = this.key(abs);
    const run = (this.queues.get(key) ?? Promise.resolve()).then(job, job);
    const tail = run.catch(() => undefined);
    this.queues.set(key, tail);
    void tail.then(() => this.queues.get(key) === tail && this.queues.delete(key));
    return run;
  }

  static async open(folder: string): Promise<Vault> {
    let root: string;
    try {
      root = await fs.realpath(path.resolve(folder));
    } catch {
      throw new VaultError(`No such folder: ${folder}`);
    }
    if (!(await fs.stat(root)).isDirectory()) throw new VaultError(`Not a folder: ${folder}`);
    return new Vault(root);
  }

  // --- paths ---------------------------------------------------------------------

  /** Vault-relative path with forward slashes, as Obsidian shows it. */
  relative(abs: string): string {
    return path.relative(this.root, abs).split(path.sep).join("/");
  }

  private inside(abs: string): boolean {
    const rel = path.relative(this.root, abs);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  }

  /** Absolute path of a vault-relative Markdown path; `.md` may be left off, as in a link. */
  async resolve(rel: string): Promise<string> {
    if (typeof rel !== "string" || !rel.trim()) throw new VaultError("A note path is required.");
    const ext = path.extname(rel.trim()).toLowerCase();
    if (ext !== ".md" && /^\.[a-z0-9]{1,5}$/.test(ext)) {
      await this.within(rel); // "outside the vault" is the more useful thing to say
      throw new VaultError(`Refused: ${rel} is not a Markdown (.md) file.`);
    }
    return this.within(ext === ".md" ? rel : `${rel.trim()}.md`);
  }

  /**
   * Absolute path of any vault-relative path. Refuses anything that resolves
   * outside the vault, through `..`, an absolute path or a symlink, and
   * anything in a hidden folder (Obsidian's settings, the trash).
   */
  private async within(rel: string): Promise<string> {
    if (rel.includes("\0")) throw new VaultError("Invalid path.");
    const abs = path.resolve(this.root, rel.trim());
    if (!this.inside(abs)) throw new VaultError(`Refused: ${rel} is outside the vault.`);
    if (this.relative(abs).split("/").some(hidden)) throw new VaultError(`Refused: ${rel} is in a hidden folder.`);
    // Follow symlinks on the deepest part that exists.
    let probe = abs;
    for (;;) {
      try {
        const real = await fs.realpath(probe);
        if (!this.inside(real)) throw new VaultError(`Refused: ${rel} resolves outside the vault.`);
        break;
      } catch (e) {
        if (e instanceof VaultError) throw e;
        const up = path.dirname(probe);
        if (up === probe) break;
        probe = up;
      }
    }
    return abs;
  }

  /** Every file Obsidian shows, as vault-relative paths in order. */
  async files(): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string) => {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        if (hidden(e.name)) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) await walk(abs);
        else if (e.isFile()) out.push(this.relative(abs));
      }
    };
    await walk(this.root);
    return out.sort((a, b) => a.localeCompare(b));
  }

  /**
   * The file a link opens, as Obsidian finds it: the exact path, else the
   * shortest path ending in it. Aliases, headings and a missing `.md` are fine.
   */
  static find(link: string, files: readonly string[]): string | undefined {
    return Vault.finder(files)(link);
  }

  /** `find` for many links: the files are indexed by name once. */
  static finder(files: readonly string[]): (link: string) => string | undefined {
    const byName = new Map<string, { path: string; lower: string }[]>();
    for (const path of files) {
      const lower = path.toLowerCase();
      const name = lower.slice(lower.lastIndexOf("/") + 1);
      byName.set(name, [...(byName.get(name) ?? []), { path, lower }]);
    }
    return (link) => {
      const want = link.split("|")[0].split("#")[0].trim().replace(/\\/g, "/").replace(/^\//, "").toLowerCase();
      if (!want) return undefined;
      const hits = [want, `${want}.md`].flatMap((full) =>
        (byName.get(full.slice(full.lastIndexOf("/") + 1)) ?? [])
          .filter((f) => f.lower === full || f.lower.endsWith(`/${full}`))
          .map((f) => ({ path: f.path, exact: f.lower === full })),
      );
      return (hits.find((h) => h.exact) ?? hits.sort((a, b) => a.path.length - b.path.length)[0])?.path;
    };
  }

  // --- attachments -----------------------------------------------------------------

  /** An attachment's path and bytes, found by path or link text. */
  async attachment(link: string): Promise<{ path: string; data: Buffer }> {
    const found = Vault.find(link, await this.files());
    if (!found) throw new VaultError(`No such file in the vault: ${link}`);
    return { path: found, data: await fs.readFile(await this.within(found)) };
  }

  /** Where Obsidian puts this note's attachments ("" or a folder ending in "/"), from the vault's own settings. */
  async attachmentFolder(note: string): Promise<string> {
    let set: unknown;
    try {
      const app = JSON.parse(await fs.readFile(path.join(this.root, ".obsidian", "app.json"), "utf8")) as { attachmentFolderPath?: unknown };
      set = app.attachmentFolderPath;
    } catch {
      // No settings yet: Obsidian's default, the vault's top folder.
    }
    const s = typeof set === "string" ? set.trim().replace(/\/+$/, "") : "";
    const beside = path.posix.dirname(this.relative(await this.resolve(note)));
    const folder = s === "." || s.startsWith("./") ? path.posix.join(beside, s) : s;
    return folder === "" || folder === "." ? "" : `${folder}/`;
  }

  // --- ordinary notes --------------------------------------------------------------

  /** A note as a person reads it: everything but a notebook's stroke data. */
  async note(rel: string): Promise<{ path: string; text: string; notebook: boolean }> {
    const abs = await this.resolve(rel);
    let text: string;
    try {
      text = await fs.readFile(abs, "utf8");
    } catch {
      throw new VaultError(`No such note: ${rel}`);
    }
    const notebook = isNotebookText(text);
    const data = notebook ? dataSpan(text) : undefined;
    return { path: this.relative(abs), text: data ? text.slice(0, data.from) : text, notebook };
  }

  async createNote(rel: string, text: string): Promise<string> {
    const abs = await this.resolve(rel);
    return this.serial(abs, () => this.writeNew(abs, text));
  }

  /** Change a note's text. In a notebook only the person's own text is offered, never the stroke data. */
  async updateText<T>(rel: string, change: (text: string, notebook: boolean) => { text: string; result: T }): Promise<T> {
    const abs = await this.resolve(rel);
    if ((await this.note(rel)).notebook)
      return this.update(rel, ({ head, doc }) => {
        const next = change(head, true);
        if (!isNotebookText(next.text)) throw new VaultError(`Refused: that would remove the "inkweave: notebook" line that makes ${rel} a notebook.`);
        return { head: next.text, doc, result: next.result };
      });
    return this.serial(abs, async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = await fs.readFile(abs, "utf8");
        const next = change(before, false);
        if ((await fs.readFile(abs, "utf8")) !== before) continue;
        await this.commit(abs, before, next.text, []);
        return next.result;
      }
      throw new VaultError(`${rel} kept changing while it was being written; try again.`);
    });
  }

  // --- notebooks ---------------------------------------------------------------------

  async list(): Promise<NotebookInfo[]> {
    const out: NotebookInfo[] = [];
    for (const rel of await this.files()) {
      if (!/\.md$/i.test(rel)) continue;
      const abs = path.join(this.root, rel);
      const text = await fs.readFile(abs, "utf8");
      if (!isNotebookText(text)) continue;
      const pages = text.split(/\r?\n/).filter((l) => l === "```inkweave-page").length;
      out.push({ path: rel, pages: Math.max(1, pages), modified: (await fs.stat(abs)).mtime.toISOString() });
    }
    return out;
  }

  /** The notebook's text, refusing files that are not notebooks. */
  private async text(rel: string): Promise<{ abs: string; text: string }> {
    const abs = await this.resolve(rel);
    let text: string;
    try {
      text = await fs.readFile(abs, "utf8");
    } catch {
      throw new VaultError(`No such notebook: ${rel}`);
    }
    if (!isNotebookText(text)) throw new VaultError(`Refused: ${rel} is not an Inkweave notebook (no "inkweave: notebook" frontmatter).`);
    return { abs, text };
  }

  async read(rel: string): Promise<Parsed> {
    const { text } = await this.text(rel);
    return parse(rel, text);
  }

  /**
   * Parse, change, serialise, write atomically. `change` returns the new head
   * and doc. If the file changes on disk while we work, start again from the
   * new text rather than overwrite it.
   */
  async update<T>(rel: string, change: (parsed: Parsed) => Changed & { result: T }): Promise<T> {
    return this.serial(await this.resolve(rel), () => this.apply(rel, change));
  }

  private async apply<T>(rel: string, change: (parsed: Parsed) => Changed & { result: T }): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { abs, text } = await this.text(rel);
      const next = change(parse(rel, text));
      const out = serializeNotebook(next.head, next.doc);
      // Never write what does not read back as the same pages, strokes, links and pictures.
      const back = parse(rel, out).doc;
      const shape = (d: Doc) =>
        d.pages.map((p) => `${p.id}:${p.strokes.filter((s) => s.points.length).length}:${p.regions.length}:${p.items?.length ?? 0}`).join(",");
      if (shape(back) !== shape(next.doc)) throw new VaultError(`Refused: the change to ${rel} would not read back intact.`);
      if ((await fs.readFile(abs, "utf8")) !== text) continue;
      await this.commit(abs, text, out, next.files ?? []);
      return next.result;
    }
    throw new VaultError(`${rel} kept changing while it was being written; try again.`);
  }

  /** Create a new notebook with one blank page. Refuses to overwrite. */
  async create(rel: string, paper: Paper): Promise<string> {
    const abs = await this.resolve(rel);
    return this.serial(abs, () => this.writeNew(abs, newNotebookText(paper)));
  }

  // --- writing and undo --------------------------------------------------------------

  private async writeNew(abs: string, text: string): Promise<string> {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    try {
      await fs.writeFile(abs, text, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new VaultError(`Refused: ${this.relative(abs)} already exists.`);
      throw e;
    }
    return this.relative(abs);
  }

  /** Write a change with its side files, and remember how to take it back. */
  private async commit(abs: string, before: string, after: string, files: readonly SideFile[]) {
    if (before === after && !files.length) return;
    const was: Change["files"] = [];
    for (const f of files) was.push({ path: f.path, before: await this.side(f) });
    await writeAtomic(abs, after, before);
    const key = this.key(abs);
    this.changes.set(key, [...(this.changes.get(key) ?? []), { before, after, files: was }].slice(-UNDO_DEPTH));
  }

  /** Write one preview, or put it in the vault's trash. Returns what it held before. */
  private async side(f: SideFile): Promise<string | undefined> {
    const abs = await this.within(f.path);
    const before = await fs.readFile(abs, "utf8").catch(() => undefined);
    if (f.text !== undefined) {
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await writeAtomic(abs, f.text);
    } else if (before !== undefined) {
      const trash = path.join(this.root, ".trash");
      await fs.mkdir(trash, { recursive: true });
      await fs.rename(abs, path.join(trash, path.basename(abs)));
    }
    return before;
  }

  /** Take back this server's last change to a file, unless something else has changed it since. */
  async undo(rel: string): Promise<{ remaining: number }> {
    const abs = await this.resolve(rel);
    return this.serial(abs, async () => {
      const list = this.changes.get(this.key(abs)) ?? [];
      const last = list.at(-1);
      if (!last) throw new VaultError(`Nothing to undo in ${rel}: this server has not changed it since it started.`);
      if ((await fs.readFile(abs, "utf8").catch(() => undefined)) !== last.after)
        throw new VaultError(`Refused: ${rel} has changed since, so undoing would lose that. Change it back with the other tools.`);
      await writeAtomic(abs, last.before, last.after);
      for (const f of last.files) await this.side({ path: f.path, text: f.before });
      list.pop();
      return { remaining: list.length };
    });
  }
}

function parse(rel: string, text: string): Parsed {
  try {
    return parseNotebook(text);
  } catch (e) {
    throw new VaultError(`Could not read ${rel}, so it was left untouched. ${(e as Error).message}`);
  }
}

/** Windows won't replace a file another program has open, as Obsidian does for a moment while it reads a change. */
const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
const BUSY_WAITS_MS = [20, 50, 100, 200, 400, 800];

/** Replace a file whole. `expected` is what it should still hold: if it changes while we wait for it, refuse. */
async function writeAtomic(abs: string, text: string, expected?: string) {
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${randomBytes(4).toString("hex")}.tmp`);
  await fs.writeFile(tmp, text, "utf8");
  try {
    for (let i = 0; ; i++) {
      try {
        return await fs.rename(tmp, abs);
      } catch (e) {
        if (i === BUSY_WAITS_MS.length || !BUSY.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      }
      await new Promise((r) => setTimeout(r, BUSY_WAITS_MS[i]));
      if (expected !== undefined && (await fs.readFile(abs, "utf8")) !== expected)
        throw new VaultError(`${path.basename(abs)} changed while it was being written; try again.`);
    }
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
}
