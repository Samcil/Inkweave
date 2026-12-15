// Pictures on pages are loaded by the host (Obsidian reads vault files and
// renders PDF pages with its own pdf.js) and cached here, so the renderer
// only ever draws what is ready and never waits.

export type Picture = CanvasImageSource & { width: number; height: number };
/** Loads one picture by its link text (`Files/cat.png`, `Papers/a.pdf#page=3`). */
export type PictureLoader = (src: string) => Promise<Picture>;

type State = Picture | "loading" | "missing";
type Entry = { state: State; token: number };

export class Pictures {
  private cache = new Map<string, Entry>();
  private tokens = 0;
  private listeners = new Set<() => void>();

  constructor(private load?: PictureLoader) {}

  /** The picture when ready, "loading" (listeners hear when it lands) or "missing". */
  get(src: string): State {
    const known = this.cache.get(src);
    if (known) return known.state;
    if (!this.load) return "missing";
    // Each load carries a token, so an older load finishing late is ignored.
    const token = ++this.tokens;
    this.cache.set(src, { state: "loading", token });
    this.load(src).then(
      (pic) => this.settle(src, token, pic),
      () => this.settle(src, token, "missing"),
    );
    return "loading";
  }

  /** Forget a picture (its file changed) so the next draw reloads it. */
  forget(src?: string) {
    if (src === undefined) this.cache.clear();
    else this.cache.delete(src);
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private settle(src: string, token: number, state: State) {
    if (this.cache.get(src)?.token !== token) return;
    this.cache.set(src, { state, token });
    this.emit();
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}
