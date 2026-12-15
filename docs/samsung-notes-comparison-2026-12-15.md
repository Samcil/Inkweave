# Samsung Notes and Inkweave, side by side (2026-12-15)

Same tablet (Galaxy Tab S11 Ultra, Android 16), same strokes. A virtual S Pen
(`scripts/pen-inject.mjs`, Android's `uinput` command) drew identical input into
both apps: the maths topic from `scripts/maths-topic.mjs` (22 lines of calculus,
series, algebra, analysis and probability notation) and a sheet of 15 shapes.
The screenshots taken for this comparison were deleted in a cleanup on 2026-12-15 (they lived in `dist/`, which is scratch). Retake them with `npm run tablet -- shot <name>` and keep reference images under `docs/`.

## How Samsung organises the note

One dark strip, left to right: Text, Pen, Highlighter, Eraser, Selection, Note
assist | three colours, thickness, Undo, Redo | Clean up handwriting,
Handwriting help, S Pen to text, Tape, Laser pointer, Change style, Easy writing
pad, Auto-fix shapes, Lock canvas | customise. The header holds Reading mode,
Insert, Page sorter, Full screen and More. Tapping the active tool opens its
card, and the card covers the page until it is closed. Inkweave already follows
this layout; the gaps are listed below.

## The maths topic

- Both apps kept every stroke; fractions, limits, integrals with limits, sums,
  products, matrices and Greek letters all came through.
- **Ink weight.** Inkweave's default fountain pen at fit-to-width zoom drew about
  14 device px wide against Samsung's 7 px (size 18), so small symbols filled in.
  Part of that is the "Light touch" pressure curve set on this tablet. Pen width
  is in page units, so a big screen magnifies it. A finer default nib, or a
  width that follows zoom, is worth a decision.
- **Samsung "Align handwriting"** (under Clean up handwriting) pulls each line
  onto the ruling. It broke 2D maths: the power rule's exponent, the fraction
  bars and the integral limits collapsed. It was cancelled; the note is as
  written. Any Inkweave tidy-up must treat a fraction or a limit as one block.
- **Change style** is a mode; tapping ink with the same pen showed no visible
  change, so what it restyles was not confirmed.

## The shapes (15 drawn, one stroke each)

| Shape | Samsung, hold | Samsung, Auto-fix | Inkweave 0.8.1, hold | Inkweave 0.9.0 |
|---|---|---|---|---|
| line, rectangle, square, circle, ellipse, triangle, right triangle | right | right | right | right |
| arrow | line, head lost | right, filled head | freehand | right |
| diamond | right | right | **wrong: square on its corner** | right (74°/106°) |
| parallelogram | right | right | **wrong: rectangle** | right (71°/109°) |
| trapezoid | right | right | freehand | right |
| pentagon | freehand | right | freehand | right |
| hexagon | **wrong: circle** | right | freehand | right |
| star | right | right | freehand | right |
| arc | right | right | freehand | right |
| **Score** | 12/15 | 15/15 | 7/15, 2 wrong | 15/15 |

Inkweave 0.9.0 was scored on the exact strokes from the tablet run, offline, and
in Chrome by the browser check; the tablet locked before a second on-device run.

## What changed in 0.9.0

- The recogniser learned arrows (one stroke, either barb first), arcs, stars,
  diamonds, parallelograms, even trapezoids, pentagons and hexagons. Corpus test:
  star 99%, arrow and arc 100%, pentagon 89%, hexagon 85%; quadrilaterals 36-52%
  by design. Precision comes first: no class snaps to the wrong kind more than 6%
  of the time, and scribbles and handwriting stay freehand (each class 90% or
  more; the bowed-box class is back to its old 92.5%).
- **Auto-fix shapes** now means what Samsung means: the toolbar button snaps
  shape-sized strokes when the pen lifts, with no pause. Strokes under 60 page
  units (about 12 mm) are never touched, so an "o" or a zero stays a letter.
  Pausing to snap is still "Hold to draw shapes" in the pen card. Off by default.

## What to build next, best of Samsung and Notability, for Obsidian

1. **Ink weight that suits maths:** a fine default nib, or width that follows
   zoom (decision needed).
2. **Tidy that respects 2D maths:** straighten a line of writing but move a
   fraction, limit or exponent group as one block (Samsung's Align breaks them).
3. **Easy writing pad / Zoom view** (Samsung, Notability, GoodNotes): research
   recommendation 20.
4. **Tape with spaced repetition** (Samsung Tape, Notability flashcards):
   recommendation 15, a codec change.
5. **Handwritten headings become Markdown headings** (Notability's outline):
   recommendation 6; it feeds Obsidian's Outline, links and search.
6. **Notebook library on Bases** with covers (Notability's library):
   recommendation 13.
7. **Shape fill** (Notability's Ink Fill: hold inside a closed shape).

## Page sorter and bookmarks (seen on the tablet, 0.13.2)

Samsung's page pane (the icon at the top right of a note):

- A two-column grid of thumbnails, page numbers centred below, the current
  page outlined in blue, and a "+" tile at the end. Header: "7/7", Select, a
  bookmark filter, search.
- **Every thumbnail has a ribbon** at its top-right edge: dark grey when the
  page has no bookmark, filled blue once it has. A tap toggles it. Inkweave
  0.13.2 copies the model: an empty grey outline, filled orange.
- **Every thumbnail has a ⋮ in a grey circle** on its bottom-right corner,
  over the page. Its menu: Add page, Copy, Cut, Delete, Share, Save as.
  Inkweave's ⋮ sits under the thumbnail beside the page number, and its menu
  is Bookmark (or Name and level, Remove bookmark), Move up, Move down,
  Duplicate, Delete. Samsung moves pages by Cut and paste (or a drag);
  Inkweave by Move up and down.
- Not copied yet: the two-column grid, a bookmark filter, "Add page" in the
  menu (Inkweave adds pages from Insert › New page).
