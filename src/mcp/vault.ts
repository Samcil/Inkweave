// Notebook files in a vault folder. The only module here that touches the
// file system. Every path is resolved inside the vault (symlinks included),
// only notebook Markdown files are read or written, and writes go to a temp
// file that is renamed over the original, so Obsidian never sees half a file.
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { newNotebookText, parseNotebook, serializeNotebook, type Parsed } from "../core/format";
import type { Doc, Paper } from "../core/types";

/** A refusal or failure the agent should see as a tool error. */
export class VaultError extends Error {}

const SKIP_DIRS = new Set([".obsidian", ".trash", ".git", "node_modules"]);
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** True when the text's frontmatter says `inkweave: notebook`. */
export function isNotebookText(text: string): boolean {
  const fm = FRONTMATTER.exec(text.replace(/^﻿/, ""));
  return !!fm && /^inkweave:[ \t]*["']?notebook["']?[ \t]*$/m.test(fm[1]);
}

export type NotebookInfo = { path: string; pages: number; modified: string };

export class Vault {
  /** Per-file queues: agents call tools in parallel, and two writes must not interleave. */
  private queues = new Map<string, Promise<unknown>>();
  private constructor(readonly root: string) {}

  private serial<T>(abs: string, job: () => Promise<T>): Promise<T> {
    const key = process.platform === "win32" || process.platform === "darwin" ? abs.toLowerCase() : abs;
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
      throw new VaultError(`Vault folder not found: ${folder}`);
    }
    if (!(await fs.stat(root)).isDirectory()) throw new VaultError(`Not a folder: ${folder}`);
    return new Vault(root);
  }

  /** Vault-relative path with forward slashes, as Obsidian shows it. */
  relative(abs: string): string {
    return path.relative(this.root, abs).split(path.sep).join("/");
  }

  private inside(abs: string): boolean {
    const rel = path.relative(this.root, abs);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  }

  /**
   * Absolute path of a vault-relative Markdown path. Refuses anything that
   * resolves outside the vault, through `..`, an absolute path or a symlink.
   */
  async resolve(rel: string): Promise<string> {
    if (typeof rel !== "string" || !rel.trim()) throw new VaultError("A notebook path is required.");
    if (rel.includes("\0")) throw new VaultError("Invalid path.");
    const abs = path.resolve(this.root, rel.trim());
    if (!this.inside(abs)) throw new VaultError(`Refused: ${rel} is outside the vault.`);
    if (path.extname(abs).toLowerCase() !== ".md") throw new VaultError(`Refused: ${rel} is not a Markdown (.md) file.`);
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

  async list(): Promise<NotebookInfo[]> {
    const out: NotebookInfo[] = [];
    const walk = async (dir: string) => {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!SKIP_DIRS.has(e.name)) await walk(abs);
        } else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) {
          const text = await fs.readFile(abs, "utf8");
          if (!isNotebookText(text)) continue;
          const stat = await fs.stat(abs);
          const pages = text.split(/\r?\n/).filter((l) => l === "```inkweave-page").length;
          out.push({ path: this.relative(abs), pages: Math.max(1, pages), modified: stat.mtime.toISOString() });
        }
      }
    };
    await walk(this.root);
    return out.sort((a, b) => a.path.localeCompare(b.path));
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
   * and doc, or undefined for no change. If the file changes on disk while we
   * work, start again from the new text rather than overwrite it.
   */
  async update<T>(rel: string, change: (parsed: Parsed) => { head: string; doc: Doc; result: T }): Promise<T> {
    return this.serial(await this.resolve(rel), () => this.apply(rel, change));
  }

  private async apply<T>(rel: string, change: (parsed: Parsed) => { head: string; doc: Doc; result: T }): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { abs, text } = await this.text(rel);
      const next = change(parse(rel, text));
      const out = serializeNotebook(next.head, next.doc);
      // Never write what does not read back as the same pages and strokes.
      const back = parse(rel, out).doc;
      const shape = (d: Doc) => d.pages.map((p) => `${p.id}:${p.strokes.filter((s) => s.points.length).length}`).join(",");
      if (shape(back) !== shape(next.doc)) throw new VaultError(`Refused: the change to ${rel} would not read back intact.`);
      if ((await fs.readFile(abs, "utf8")) !== text) continue;
      await writeAtomic(abs, out);
      return next.result;
    }
    throw new VaultError(`${rel} kept changing while it was being written; try again.`);
  }

  /** Create a new notebook with one blank page. Refuses to overwrite. */
  async create(rel: string, paper: Paper): Promise<string> {
    const abs = await this.resolve(rel);
    return this.serial(abs, async () => {
      await fs.mkdir(path.dirname(abs), { recursive: true });
      try {
        await fs.writeFile(abs, newNotebookText(paper), { flag: "wx" });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new VaultError(`Refused: ${rel} already exists.`);
        throw e;
      }
      return this.relative(abs);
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

async function writeAtomic(abs: string, text: string) {
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${randomBytes(4).toString("hex")}.tmp`);
  await fs.writeFile(tmp, text, "utf8");
  try {
    await fs.rename(tmp, abs);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
}
