// The pen helper's report (scripts/pen-helper.sh), read line by line. The
// helper runs on the tablet and follows the pen's driver, so it knows where
// the pen is after the side button is let go, when Android's WebView tells
// the page nothing until the lift. Numbers are hex, in the driver's units:
//   r MAXX MAXY MAXP      the pen's range, first
//   d X Y P | m X Y P     nib down (with the button held), moved
//   u                     nib lifted
// Positions come out as fractions of the tablet's screen held its natural
// way up; turned() puts them the way the screen is turned now.

export type PenReport = { phase: "down" | "move"; x: number; y: number; pressure: number } | { phase: "up" };

export class PenStream {
  private rest = "";
  private range?: number[];
  private down = false;

  /** Read the next piece of the stream, which may end mid-line. */
  feed(text: string): PenReport[] {
    const lines = (this.rest + text).split("\n");
    this.rest = lines.pop()!;
    return lines.flatMap((l) => this.line(l.trim()) ?? []);
  }

  /** The stream is over: a pen still down is lifted, so no stroke is left hanging. */
  end(): PenReport[] {
    this.rest = "";
    if (!this.down) return [];
    this.down = false;
    return [{ phase: "up" }];
  }

  private line(line: string): PenReport | undefined {
    if (line === "u") return this.end()[0];
    const m = /^([rdm]) ([0-9a-f]+) ([0-9a-f]+) ([0-9a-f]+)$/.exec(line);
    if (!m) return undefined;
    const n = m.slice(2).map((h) => parseInt(h, 16));
    if (m[1] === "r") {
      this.range = n.every((v) => v > 0) ? n : undefined;
      return undefined;
    }
    if (!this.range || (m[1] === "m" && !this.down)) return undefined;
    this.down = true;
    const [x, y, pressure] = n.map((v, i) => Math.min(1, v / this.range![i]));
    return { phase: m[1] === "d" ? "down" : "move", x, y, pressure };
  }
}

/** A place on the tablet held its natural way up, on the screen turned by `angle` (screen.orientation.angle). Fractions. */
export function turned(x: number, y: number, angle: number): { x: number; y: number } {
  if (angle === 90) return { x: y, y: 1 - x };
  if (angle === 180) return { x: 1 - x, y: 1 - y };
  if (angle === 270) return { x: 1 - y, y: x };
  return { x, y };
}
