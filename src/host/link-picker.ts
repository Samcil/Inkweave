// Choose a note to link lassoed ink to. Notes match fuzzily by name or alias;
// typing a name that does not exist offers a new note last, as Obsidian's [[ does.
import { SuggestModal, parseFrontMatterAliases, prepareFuzzySearch, type App, type TFile } from "obsidian";
import { rankLinkTargets, type LinkChoice } from "../core/link-targets";

type Item = LinkChoice<TFile>;

export class LinkPicker extends SuggestModal<Item> {
  private resolve?: (target: string | undefined) => void;
  private chosen = false;

  constructor(app: App, private sourcePath: string) {
    super(app);
    this.setPlaceholder("Link the selected ink to a note…");
  }

  pick(): Promise<string | undefined> {
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.open();
    });
  }

  getSuggestions(query: string): Item[] {
    const notes = this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path !== this.sourcePath)
      .map((file) => ({
        file,
        name: file.basename,
        aliases: parseFrontMatterAliases(this.app.metadataCache.getFileCache(file)?.frontmatter ?? null) ?? [],
        mtime: file.stat.mtime,
      }));
    return rankLinkTargets(query, notes, (q) => {
      const search = prepareFuzzySearch(q);
      return (text) => search(text)?.score ?? null;
    });
  }

  renderSuggestion(item: Item, el: HTMLElement) {
    el.createDiv({ text: item.file ? item.name : `Link to new note "${item.name}"` });
    if (item.alias) el.createEl("small", { text: `Alias: ${item.alias}`, cls: "iw-muted" });
    if (item.file?.parent && item.file.parent.path !== "/") el.createEl("small", { text: item.file.parent.path, cls: "iw-muted" });
  }

  onChooseSuggestion(item: Item) {
    this.chosen = true;
    const text = item.file ? this.app.metadataCache.fileToLinktext(item.file, this.sourcePath) : item.name;
    this.resolve?.(text);
  }

  onClose() {
    // onChooseSuggestion runs after close in some versions: wait a tick.
    window.setTimeout(() => {
      if (!this.chosen) this.resolve?.(undefined);
    }, 0);
  }
}
