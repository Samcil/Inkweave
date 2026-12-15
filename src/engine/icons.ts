// Small icons (24 x 24). Most are strokes in the style of Lucide (ISC
// licence); the tool icons copy Samsung Notes' solid look. A path may start
// with a marker: "*" fills it with the icon colour, "#" fills it with the
// tool's ink (--tool-ink), "~" dashes the stroke, "!" cuts a line in the
// strip's background colour. Built with createElementNS: no innerHTML.
const PATHS: Record<string, string[]> = {
  // Tools, after Samsung's strip: the pen's body and the highlighter wear
  // the ink colour, the eraser is solid, the lasso is a dashed loop.
  pen: ["#M7 15.6 15.8 6.8a2.1 2.1 0 0 1 3 3L10 18.6Z", "M3.6 20.4 5 16l10.8-10.8a2.1 2.1 0 0 1 3 3L8 19Z", "M5.4 15.6l3 3"],
  highlighter: ["#M9.2 12.4 15.6 6a2 2 0 0 1 2.8 0l1.6 1.6a2 2 0 0 1 0 2.8l-6.4 6.4Z", "#M4 20.5l1.6-4.3 2.7 2.7Z", "M9.2 12.4 15.6 6a2 2 0 0 1 2.8 0l1.6 1.6a2 2 0 0 1 0 2.8l-6.4 6.4Z", "M6.5 15.1l2.7-2.7 4.4 4.4-2.7 2.7Z"],
  eraser: ["*M8.4 20 3.8 15.4a1.6 1.6 0 0 1 0-2.3l9.3-9.3a1.6 1.6 0 0 1 2.3 0l4.8 4.8a1.6 1.6 0 0 1 0 2.3L12.4 20Z", "!M8 9l7 7"],
  lasso: ["~M7.2 18.5a4 4 0 0 1-.9-7.9A5.6 5.6 0 0 1 17 8.7a4.6 4.6 0 0 1 .4 9.8Z"],
  sparkle: ["*M10 3.5 11.6 8 16 9.6 11.6 11.2 10 15.7 8.4 11.2 4 9.6 8.4 8Z", "*M17.5 13l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9Z", "*M17 3.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"],
  help: ["M12 21.5a9.5 9.5 0 1 0 0-19 9.5 9.5 0 0 0 0 19Z", "M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.5-2.7 4.1", "*M13.1 17.6a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0Z"],
  // Six dots: something you can pick up and move.
  grip: ["*M10.4 6a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z", "*M16.4 6a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z", "*M10.4 12a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z", "*M16.4 12a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z", "*M10.4 18a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z", "*M16.4 18a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z"],
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
  "page-add": ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M12 18v-6", "M9 15h6"],
  paper: ["M6 2.5h8.5l4.5 4.5v14.5H6z", "M14.5 2.5V7H19", "M9 12h7", "M9 15.5h7", "M9 19h4"],
  link: ["M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  pencil: ["M4 20l1-4.5L16.5 4a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19z", "M14.5 6l3.5 3.5"],
  trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  x: ["M18 6 6 18", "m6 6 12 12"],
  more: ["M12 12h.01", "M19 12h.01", "M5 12h.01"],
  open: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
  // Samsung's "Change style": a letter A over a bar in the chosen colour.
  restyle: ["M5.5 16.5 11 3.5h2l5.5 13", "M7.8 11.5h8.4", "#M4 19h16v3H4z"],
  laser: ["M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3", "m4.9 4.9 2.1 2.1", "m17 17 2.1 2.1", "m4.9 19.1 2.1-2.1", "m17 7 2.1-2.1"],
  pages: ["M3 3h7v9H3z", "M14 3h7v5h-7z", "M14 12h7v9h-7z", "M3 16h7v5H3z"],
  cut: ["M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M20 4 8.1 15.9", "M14.5 14.5 20 20", "M8.1 8.1 12 12"],
  paste: ["M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2", "M9 2h6v4H9z"],
  star: ["M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"],
  pipette: ["m2 22 1-1h3l9-9", "M3 21v-3l9-9", "m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z"],
  style: ["M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2a2 2 0 0 0-1.5 3.3A1.7 1.7 0 0 1 12 22z", "M7.5 10.5h.01", "M12 7.5h.01", "M16.5 10.5h.01"],
  text: ["M4 7V4h16v3", "M9 20h6", "M12 4v16"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  check: ["M20 6 9 17l-5-5"],
  grid: ["M7 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M17 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M7 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M17 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  lock: ["M6 11h12v10H6z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3"],
  clock: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 7v5l3 2"],
  settings: ["M5 19 15.5 8.5a2.1 2.1 0 0 0-3-3L2 16v3z", "M17 13l1 2.2 2.4.3-1.8 1.6.5 2.4-2.1-1.2-2.1 1.2.5-2.4-1.8-1.6 2.4-.3z"],
  vertical: ["M7 3h10v18H7z", "M12 8v8", "m9.5 13.5 2.5 2.5 2.5-2.5"],
  horizontal: ["M3 7h18v10H3z", "M8 12h8", "m13.5 9.5 2.5 2.5-2.5 2.5"],
  rect: ["~M4 5h16v14H4z"],
  dot: ["*M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"],
  trail: ["M3 17c3-1 4-7 8-7s4 5 10 3"],
  insert: ["M12 8.5v7", "M8.5 12h7", "M7 3.5h10a3.5 3.5 0 0 1 3.5 3.5v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5z"],
  pdf: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M8 13h1.5a1.5 1.5 0 0 1 0 3H8v-3zm0 3v2", "M13 13v5h1a2 2 0 0 0 2-2v-1a2 2 0 0 0-2-2z"],
  camera: ["M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z", "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"],
  mic: ["M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z", "M19 11a7 7 0 0 1-14 0", "M12 18v3"],
  vault: ["M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  shapes: ["M8 4a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z", "M16 10l5 5-5 5-5-5z"],
  marker: ["#M10 12.5 15.8 6.7a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L13.5 16Z", "M10 12.5 15.8 6.7a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L13.5 16Z", "M8.2 14.3l1.8-1.8 3.5 3.5-1.8 1.8z", "M4 20.5l4.2-6.2 3.5 3.5z"],
  palette: ["M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2a2 2 0 0 0-1.5 3.3A1.7 1.7 0 0 1 12 22z", "M7.5 10.5h.01", "M12 7.5h.01", "M16.5 10.5h.01"],
  minimise: ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M3 21l7-7"],
  image: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"],
  up: ["m18 15-6-6-6 6"],
  down: ["m6 9 6 6 6-6"],
  rotate: ["M21 12a9 9 0 1 1-3-6.7L21 8", "M21 3v5h-5"],
  // Page bar, after Samsung Notes' top right: page view, add, pages, full screen, more.
  fullscreen: ["M3 8V3h5", "M16 3h5v5", "M21 16v5h-5", "M8 21H3v-5"],
  "fullscreen-exit": ["M8 3v5H3", "M21 8h-5V3", "M16 21v-5h5", "M3 16h5v5"],
  kebab: ["*M12 4a1.6 1.6 0 1 0 0 3.2A1.6 1.6 0 0 0 12 4z", "*M12 10.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z", "*M12 16.8a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"],
  book: ["M2.5 5.5C5 4.5 8.5 4.5 12 6.5v13c-3.5-2-7-2-9.5-1z", "M21.5 5.5c-2.5-1-6-1-9.5 1v13c3.5-2 7-2 9.5-1z"],
  pin: ["M9 3h6", "M10 3v6l-3 4h10l-3-4V3", "M12 13v8"],
  bookmark: ["M6.5 3.5h11v17l-5.5-4-5.5 4z"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  "eye-off": ["M9.9 5.2A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2", "M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6", "M9.9 9.9a3 3 0 0 0 4.2 4.2", "M2 2l20 20"],
  right: ["m9 6 6 6-6 6"],
  list: ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"],
  upload: ["M12 15V3", "m7 8 5-5 5 5", "M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"],
  save: ["M5 3h11l3 3v13a2 2 0 0 1-2 2H5z", "M8 3v5h7V3", "M8 21v-7h8v7"],
  unlink: ["m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71", "m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71", "M8 2v3", "M2 8h3", "M16 22v-3", "M22 16h-3"],
};

export function icon(doc: Document, name: keyof typeof PATHS | string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("iw-icon");
  const marks: Record<string, string> = { "*": "iw-fill", "#": "iw-ink-fill", "~": "iw-dashed", "!": "iw-cut" };
  for (const spec of PATHS[name] ?? []) {
    const p = doc.createElementNS(ns, "path");
    const cls = marks[spec[0]];
    p.setAttribute("d", cls ? spec.slice(1) : spec);
    if (cls) p.setAttribute("class", cls);
    svg.appendChild(p);
  }
  return svg;
}
