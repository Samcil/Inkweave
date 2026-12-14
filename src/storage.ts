import { TFile, Vault } from "obsidian";
import { Page, decode, blank } from "./model";
import { folder, board, update } from "./markdown";
import { svg } from "./render";
export class Storage {
  original: Page | null = null;
  raw: string | null = null;
  links = new Map<string, string>();
  constructor(
    private vault: Vault,
    public file: TFile,
  ) {}
  async load() {
    const id = board(await this.vault.read(this.file));
    if (!id) return blank();
    const data = this.vault.getFileByPath(folder + "/" + id + ".json");
    if (!data) throw Error("Ink data missing. Check vault sync.");
    this.raw = await this.vault.read(data);
    return (this.original = decode(this.raw, id));
  }
  async save(page: Page) {
    const vault = this.vault;
    const patch = (text: string) =>
      update(text, this.original, page, this.links);
    patch(await vault.read(this.file));
    if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
    const raw = JSON.stringify(page);
    const path = folder + "/" + page.id + ".json";
    const data = vault.getFileByPath(path);
    if (data) {
      await vault.process(data, (current) => {
        if (current !== this.raw && current !== raw)
          throw Error("Ink changed elsewhere. Reopen the note.");
        return raw;
      });
    } else if (this.raw !== null) throw Error("Missing ink file");
    else await vault.create(path, raw);
    this.raw = raw;
    const write = async (name: string, body: string) => {
      const file = vault.getFileByPath(folder + "/" + name + ".svg");
      if (file) await vault.modify(file, body);
      else await vault.create(folder + "/" + name + ".svg", body);
    };
    await write("iw-page-" + page.id, svg(page.strokes));
    for (const region of page.regions) {
      if (!this.original?.regions.some((r) => r.id === region.id))
        await write("iw-region-" + region.id, svg(page.strokes, region.ids));
    }
    await vault.process(this.file, patch);
    this.original = page;
  }
}
