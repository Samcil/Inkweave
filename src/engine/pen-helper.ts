// Listens to the pen helper, a small program on the tablet that follows the
// pen's driver (scripts/pen-helper.sh, started by `npm run tablet -- pen start`).
// It is the only way to go on erasing after the side button is let go: see
// button-drag.ts for what Android's WebView does with such a stroke. Without a
// helper nothing here runs and the text catch does what it can.
//
// One connection serves every open notebook, and only while the window shows:
// the helper hears nothing about other apps and the pen's driver is left alone.
import { PenStream, turned, type PenReport } from "../core/pen-stream";

/** Some of a button-held stroke, in client CSS px. `points` is empty for "up". */
export type HelperStroke = { phase: "down" | "move" | "up"; points: { x: number; y: number; pressure: number }[] };

export type PenHelper = {
  /** "none": never set up on this device. "off": set up, but not answering (the tablet restarted). */
  state(): "none" | "on" | "off";
  watch(listener: (s: HelperStroke) => void): () => void;
};

/** Where this device keeps the helper's "PORT TOKEN". Never in data.json: that syncs to other devices. */
export const PEN_HELPER_KEY = "inkweave-pen-helper";
const FIRST_RETRY_MS = 2000,
  LAST_RETRY_MS = 60_000;

export function connectPenHelper(win: Window): PenHelper {
  const d = win.document;
  const listeners = new Set<(s: HelperStroke) => void>();
  let on = false;
  let link: AbortController | undefined;
  let timer = 0;
  let wait = FIRST_RETRY_MS;
  // Where the page sits on the screen: zero when the app fills it, and otherwise learnt from any touch.
  let corner = { x: 0, y: 0 };

  const key = () => {
    const m = /^(\d{4,5}) ([0-9a-f]{16,64})$/.exec(win.localStorage.getItem(PEN_HELPER_KEY) ?? "");
    return m ? { port: m[1], token: m[2] } : undefined;
  };

  const tell = (reports: PenReport[]) => {
    const out: HelperStroke[] = [];
    const angle = win.screen.orientation?.angle ?? 0;
    for (const r of reports) {
      if (r.phase === "up") {
        out.push({ phase: "up", points: [] });
        continue;
      }
      const at = turned(r.x, r.y, angle);
      const p = { x: at.x * win.screen.width - corner.x, y: at.y * win.screen.height - corner.y, pressure: r.pressure };
      const last = out[out.length - 1];
      // Reports that arrive together are one move with several samples.
      if (r.phase === "move" && last?.phase === "move") last.points.push(p);
      else out.push({ phase: r.phase, points: [p] });
    }
    for (const s of out) for (const l of listeners) l(s);
  };

  const open = async () => {
    win.clearTimeout(timer);
    const k = key();
    if (link || !k || !listeners.size || d.visibilityState !== "visible") return;
    const me = (link = new AbortController());
    const stream = new PenStream();
    try {
      const r = await win.fetch(`http://127.0.0.1:${k.port}/${k.token}`, { signal: me.signal, cache: "no-store" });
      if (r.ok && r.body) {
        on = true;
        wait = FIRST_RETRY_MS;
        const reader = r.body.getReader();
        const text = new TextDecoder();
        for (let part = await reader.read(); !part.done; part = await reader.read()) tell(stream.feed(text.decode(part.value, { stream: true })));
      }
    } catch {
      // Not running, or closed by us: try again below.
    }
    tell(stream.end());
    if (link !== me) return;
    link = undefined;
    on = false;
    timer = win.setTimeout(() => void open(), wait);
    wait = Math.min(LAST_RETRY_MS, wait * 2);
  };
  const close = () => {
    win.clearTimeout(timer);
    link?.abort();
    link = undefined;
    on = false;
  };
  // Coming back to the window is the moment to look again: the helper may have been started meanwhile.
  const look = () => {
    if (d.visibilityState !== "visible") return close();
    wait = FIRST_RETRY_MS;
    void open();
  };
  const learn = (ev: PointerEvent) => {
    if (ev.isTrusted) corner = { x: ev.screenX - ev.clientX, y: ev.screenY - ev.clientY };
  };

  return {
    state: () => (on ? "on" : key() ? "off" : "none"),
    watch(listener) {
      if (!listeners.size) {
        d.addEventListener("visibilitychange", look);
        win.addEventListener("focus", look);
        d.addEventListener("pointerdown", learn, { capture: true, passive: true });
      }
      listeners.add(listener);
      void open();
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        d.removeEventListener("visibilitychange", look);
        win.removeEventListener("focus", look);
        d.removeEventListener("pointerdown", learn, { capture: true });
        close();
      };
    },
  };
}
