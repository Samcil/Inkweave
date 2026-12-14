import type { Shape } from "./shapes";
import { Style, validStyle } from "./model";
export type Prefs = {
  mode: "Pen" | "Highlighter" | "Eraser" | "Lasso" | "Shape";
  pen: Style;
  highlighter: Style;
  radius: number;
  whole: boolean;
  rectangle: boolean;
  partial: boolean;
  autoShape: boolean;
  highlightsOnly: boolean;
  shape: Shape;
  favourites: Style[];
};
export const defaults = (): Prefs => ({
  mode: "Pen",
  pen: { kind: "pen", color: "#162944", size: 4 },
  highlighter: { kind: "highlighter", color: "#ffcb23", size: 28 },
  radius: 12,
  whole: false,
  rectangle: false,
  partial: false,
  autoShape: true,
  highlightsOnly: false,
  shape: "auto",
  favourites: [],
});
export function readPrefs(data: Partial<Prefs> = {}): Prefs {
  const prefs = defaults();
  if (validStyle(data.pen!) && data.pen!.kind !== "highlighter")
    prefs.pen = data.pen!;
  if (validStyle(data.highlighter!) && data.highlighter!.kind === "highlighter")
    prefs.highlighter = data.highlighter!;
  if (Array.isArray(data.favourites))
    prefs.favourites = data.favourites.filter(validStyle).slice(0, 4);
  if (typeof data.radius === "number" && data.radius >= 2 && data.radius <= 60)
    prefs.radius = data.radius;
  prefs.rectangle = data.rectangle === true;
  prefs.partial = data.partial === true;
  prefs.autoShape = data.autoShape !== false;
  prefs.whole = data.whole === true;
  prefs.highlightsOnly = data.highlightsOnly === true;
  if (
    data.shape &&
    ["auto", "rectangle", "line", "ellipse", "triangle", "arrow"].includes(
      data.shape,
    )
  )
    prefs.shape = data.shape;
  return prefs;
}
