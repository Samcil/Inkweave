import type { TFile, Vault } from "obsidian";
import { Page, decode, blank } from "./model";
import { folder, board, update, wrapPreview } from "./markdown";
import { svg } from "./render";

const dataPath = (id: string) => `${folder}/${id}.json`;
const conflict = () => Error("Ink changed elsewhere. Reopen the note.");

// Each process callback is atomic for one vault file. If a later write
// fails, restore existing files only while their contents are still ours.
// Leave new assets in place for retry instead of deleting a synced file.
class Writes {
  private undo: (() => Promise<unknown>)[] = [];
  constructor(private vault: Vault) {}

  async put(path: string, body: string, expected?: string | null) {
    const file = this.vault.getFileByPath(path);
    if (!file) {
      if (expected != null) throw Error("Missing ink file");
      await this.vault.create(path, body);
      return;
    }
    let old: string | undefined;
    await this.vault.process(file, (text) => {
      if (expected !== undefined && text !== expected && text !== body)
        throw conflict();
      old = text;
      return body;
    });
    if (old !== undefined && old !== body) {
      const previous = old;
      this.undo.push(() =>
        this.vault.process(file, (current) => {
          if (current !== body) throw conflict();
          return previous;
        }),
      );
    }
  }

  async rollback() {
    const results = await Promise.allSettled(
      this.undo.map(async (undo) => undo()),
    );
    if (results.some((result) => result.status === "rejected"))
      throw Error("Partial save. Check vault sync and reopen the note.");
  }
}

export class Storage {
  original: Page | null = null;
  isInline = false;
  raw: string | null = null;
  links = new Map<string, string>();
  constructor(
    private vault: Vault,
    public file: TFile,
  ) {}
  async load() {
    const text = await this.vault.read(this.file);
    const id = board(text);
    this.isInline = /^```inkweave\s*$/m.test(text);
    if (!id) return blank();
    const data = this.vault.getFileByPath(dataPath(id));
    if (!data) throw Error("Ink data missing. Check vault sync.");
    this.raw = await this.vault.read(data);
    return (this.original = decode(this.raw, id));
  }

  async save(page: Page, inline = false) {
    const { vault, original } = this;
    if (original && original.id !== page.id) throw conflict();
    const patch = (text: string) => {
      const updated = update(text, original, page, this.links);
      return inline ? wrapPreview(updated) : updated;
    };
    const note = await vault.read(this.file);
    const changed = patch(note) !== note;
    if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
    const raw = JSON.stringify(page);
    const writes = new Writes(vault);
    try {
      if (raw !== this.raw) {
        await writes.put(dataPath(page.id), raw, this.raw);
        if (this.raw === null) this.raw = raw; // First save can resume after failure.
      } else {
        const data = vault.getFileByPath(dataPath(page.id));
        if (!data || (await vault.read(data)) !== raw) throw conflict();
      }
      await this.previews(page, writes);
      // Patch the latest text, including edits made during preview generation.
      if (changed) await vault.process(this.file, patch);
    } catch (error) {
      await writes.rollback();
      throw error;
    }
    this.raw = raw;
    this.original = page;
  }

  private async previews(page: Page, writes: Writes) {
    const previous = this.original;
    const path = `${folder}/iw-page-${page.id}.svg`;
    if (
      previous?.strokes !== page.strokes ||
      previous.paper !== page.paper ||
      !this.vault.getFileByPath(path)
    )
      await writes.put(path, svg(page.strokes, undefined, page.paper));

    // Notebook edits replace only changed strokes. Region identity alone
    // doesn't indicate whether a linked equation has moved or resized.
    if (!page.regions.length) return;
    const old = new Map(previous?.strokes.map((s) => [s.id, s]));
    const current = new Map(page.strokes.map((s) => [s.id, s]));
    const regions = new Map(previous?.regions.map((r) => [r.id, r]));
    for (const region of page.regions) {
      const excerpt = `${folder}/iw-region-${region.id}.svg`;
      if (
        regions.get(region.id) === region &&
        region.ids.every((id) => old.get(id) === current.get(id)) &&
        this.vault.getFileByPath(excerpt)
      )
        continue;
      await writes.put(excerpt, svg(page.strokes, region.ids));
    }
  }
}
