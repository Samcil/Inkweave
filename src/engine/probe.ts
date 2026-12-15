// Pen probe: records what this WebView actually reports for pen, touch and
// buttons, so device support is measured rather than assumed. Host-free.

type Stats = {
  types: Set<string>;
  events: number;
  penMoves: number;
  coalescedTotal: number;
  coalescedMax: number;
  predictedSeen: boolean;
  pressureMin: number;
  pressureMax: number;
  tiltSeen: boolean;
  hoverSeen: boolean;
  barrelHover: boolean;
  barrelContact: boolean;
  barrelDownButton: boolean;
  eraserEnd: boolean;
  downButtons: Set<string>;
  contextMenus: number;
  touchMaxSize: number;
  firstPen: number;
  lastPen: number;
  rawUpdates: number;
};

function fresh(): Stats {
  return {
    types: new Set(),
    events: 0,
    penMoves: 0,
    coalescedTotal: 0,
    coalescedMax: 0,
    predictedSeen: false,
    pressureMin: Infinity,
    pressureMax: 0,
    tiltSeen: false,
    hoverSeen: false,
    barrelHover: false,
    barrelContact: false,
    barrelDownButton: false,
    eraserEnd: false,
    downButtons: new Set(),
    contextMenus: 0,
    touchMaxSize: 0,
    firstPen: 0,
    lastPen: 0,
    rawUpdates: 0,
  };
}

const STEPS = [
  "Hover the pen above the pad without touching.",
  "Write a few strokes, pressing lightly then firmly.",
  "Hover, then hold the side button (watch for Air Command).",
  "Hold the side button, then touch and draw.",
  "Draw, and press the side button mid-stroke.",
  "Rest your palm on the pad while writing.",
  "Scroll with one finger and pinch with two.",
];

export class PenProbe {
  readonly el: HTMLDivElement;
  private stats = fresh();
  private pad: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private live: HTMLPreElement;
  private table: HTMLTableElement;
  private lowLatency = false;
  private disposers: (() => void)[] = [];
  private touching = new Set<number>();

  constructor(parent: HTMLElement) {
    const d = parent.ownerDocument;
    const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, p: HTMLElement, text?: string) => {
      const e = d.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      p.appendChild(e);
      return e;
    };
    this.el = mk("div", "iw-probe", parent);
    mk("h3", "iw-probe-title", this.el, "Pen probe");
    const list = mk("ol", "iw-probe-steps", this.el);
    for (const s of STEPS) mk("li", "", list, s);
    this.pad = mk("div", "iw-probe-pad", this.el);
    this.canvas = mk("canvas", "iw-probe-canvas", this.pad);
    const ctx = this.canvas.getContext("2d", { desynchronized: true });
    this.lowLatency = !!(ctx?.getContextAttributes?.() as { desynchronized?: boolean } | undefined)?.desynchronized;
    this.live = mk("pre", "iw-probe-live", this.el, "Waiting for input…");
    this.live.setAttribute("aria-live", "polite");
    this.table = mk("table", "iw-probe-table", this.el);
    const actions = mk("div", "iw-probe-actions", this.el);
    const copy = mk("button", "iw-btn mod-cta", actions, "Copy report");
    copy.type = "button";
    copy.addEventListener("click", () => void this.copy(copy));
    const reset = mk("button", "iw-btn", actions, "Reset");
    reset.type = "button";
    reset.addEventListener("click", () => {
      this.stats = fresh();
      const c = this.canvas.getContext("2d");
      c?.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.update();
    });
    this.bind();
    this.update();
  }

  private bind() {
    const pad = this.pad;
    const on = (type: string, fn: (e: Event) => void) => {
      pad.addEventListener(type, fn, { passive: false });
      this.disposers.push(() => pad.removeEventListener(type, fn));
    };
    const handle = (phase: string) => (ev: Event) => {
      const e = ev as PointerEvent & { getCoalescedEvents?: () => PointerEvent[]; getPredictedEvents?: () => PointerEvent[] };
      if (phase !== "move" && e.cancelable) e.preventDefault();
      if (phase === "down" && e.pointerType !== "touch") pad.setPointerCapture?.(e.pointerId);
      this.record(e, phase);
    };
    on("pointerdown", handle("down"));
    on("pointermove", handle("move"));
    on("pointerup", handle("up"));
    on("pointercancel", handle("cancel"));
    on("pointerrawupdate", () => this.stats.rawUpdates++);
    on("contextmenu", (e) => {
      e.preventDefault();
      this.stats.contextMenus++;
      this.update();
    });
    const resize = () => {
      const r = this.pad.getBoundingClientRect();
      const dpr = globalThis.devicePixelRatio || 1;
      this.canvas.width = Math.max(1, Math.round(r.width * dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    };
    resize();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(resize);
      ro.observe(this.pad);
      this.disposers.push(() => ro.disconnect());
    }
  }

  private record(e: PointerEvent & { getCoalescedEvents?: () => PointerEvent[]; getPredictedEvents?: () => PointerEvent[] }, phase: string) {
    const s = this.stats;
    s.events++;
    s.types.add(e.pointerType || "unknown");
    // Track contact by down/up, not buttons&1: Chrome reports a touch made
    // with the side button held as buttons=2 with no tip bit.
    if (phase === "down") this.touching.add(e.pointerId);
    const contact = this.touching.has(e.pointerId);
    if (phase === "up" || phase === "cancel") this.touching.delete(e.pointerId);
    if (e.pointerType === "pen") {
      s.lastPen = e.timeStamp;
      if (!s.firstPen) s.firstPen = e.timeStamp;
      if (phase === "move") {
        s.penMoves++;
        const co = e.getCoalescedEvents?.().length ?? 0;
        s.coalescedTotal += co;
        s.coalescedMax = Math.max(s.coalescedMax, co);
        if ((e.getPredictedEvents?.().length ?? 0) > 0) s.predictedSeen = true;
        if (!contact) s.hoverSeen = true;
      }
      if (contact && e.pressure > 0) {
        s.pressureMin = Math.min(s.pressureMin, e.pressure);
        s.pressureMax = Math.max(s.pressureMax, e.pressure);
      }
      if (e.tiltX || e.tiltY) s.tiltSeen = true;
      if (e.buttons & 2) {
        if (contact) s.barrelContact = true;
        else s.barrelHover = true;
      }
      if (phase === "down" && e.button === 2) s.barrelDownButton = true;
      if (e.buttons & 32 || (phase === "down" && e.button === 5)) s.eraserEnd = true;
    }
    if (e.pointerType === "touch") s.touchMaxSize = Math.max(s.touchMaxSize, e.width, e.height);
    if (phase === "down") s.downButtons.add(`${e.pointerType}: button=${e.button} buttons=${e.buttons}`);
    this.dot(e, contact);
    this.live.textContent =
      `${phase} ${e.pointerType} id=${e.pointerId}\n` +
      `buttons=${e.buttons} button=${e.button} pressure=${e.pressure.toFixed(3)}\n` +
      `tilt=${e.tiltX},${e.tiltY} twist=${e.twist ?? 0} size=${Math.round(e.width)}x${Math.round(e.height)}`;
    if (phase !== "move" || s.events % 10 === 0) this.update();
  }

  private dot(e: PointerEvent, contact: boolean) {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const r = this.pad.getBoundingClientRect();
    const dpr = globalThis.devicePixelRatio || 1;
    const x = (e.clientX - r.left) * dpr,
      y = (e.clientY - r.top) * dpr;
    ctx.fillStyle = e.buttons & 2 ? "#e5484d" : e.buttons & 32 ? "#f08c00" : e.pointerType === "touch" ? "#2f9e44" : contact ? "#1971c2" : "rgba(120,120,120,0.35)";
    ctx.beginPath();
    ctx.arc(x, y, (contact ? 1 + e.pressure * 3 : 1) * dpr, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Plain-text report, ready to paste into an issue or a chat. */
  report(): string {
    const s = this.stats;
    const yes = (b: boolean) => (b ? "yes" : "no");
    const secs = (s.lastPen - s.firstPen) / 1000;
    const rows: [string, string][] = [
      ["Pointer types seen", [...s.types].join(", ") || "none"],
      ["Pen hover events", yes(s.hoverSeen)],
      ["Pressure range", s.pressureMax ? `${s.pressureMin.toFixed(3)} – ${s.pressureMax.toFixed(3)}` : "not seen"],
      ["Tilt reported", yes(s.tiltSeen)],
      ["Side button while hovering (buttons&2)", yes(s.barrelHover)],
      ["Side button while touching (buttons&2)", yes(s.barrelContact)],
      ["pointerdown with button=2", yes(s.barrelDownButton)],
      ["Eraser end (buttons&32)", yes(s.eraserEnd)],
      ["contextmenu events (button may trigger)", String(s.contextMenus)],
      ["Coalesced samples per pen move (avg / max)", s.penMoves ? `${(s.coalescedTotal / s.penMoves).toFixed(2)} / ${s.coalescedMax}` : "n/a"],
      ["Pen move events per second", secs > 0 ? (s.penMoves / secs).toFixed(0) : "n/a"],
      ["Predicted events", yes(s.predictedSeen)],
      ["pointerrawupdate events", String(s.rawUpdates)],
      ["Low-latency (desynchronized) canvas", yes(this.lowLatency)],
      ["Largest touch contact (CSS px)", s.touchMaxSize ? s.touchMaxSize.toFixed(0) : "n/a"],
      ["Distinct pointerdown states", [...s.downButtons].join("; ") || "none"],
      ["Device pixel ratio", String(globalThis.devicePixelRatio ?? 1)],
      ["User agent", globalThis.navigator?.userAgent ?? "unknown"],
    ];
    return ["Inkweave pen probe", "", ...rows.map(([k, v]) => `- ${k}: ${v}`)].join("\n");
  }

  private update() {
    const d = this.el.ownerDocument;
    this.table.replaceChildren();
    for (const line of this.report().split("\n").slice(2)) {
      const [k, ...rest] = line.slice(2).split(": ");
      const tr = d.createElement("tr");
      const th = d.createElement("th");
      th.textContent = k;
      const td = d.createElement("td");
      td.textContent = rest.join(": ");
      tr.append(th, td);
      this.table.appendChild(tr);
    }
  }

  private async copy(btn: HTMLButtonElement) {
    const text = this.report();
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied";
    } catch {
      // Clipboard can be blocked: select the text so the user can copy it.
      this.live.textContent = text;
      const range = this.el.ownerDocument.createRange();
      range.selectNodeContents(this.live);
      const sel = this.el.ownerDocument.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      btn.textContent = "Select and copy the text above";
    }
    setTimeout(() => (btn.textContent = "Copy report"), 2500);
  }

  destroy() {
    for (const d of this.disposers) d();
    this.el.remove();
  }
}
