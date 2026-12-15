# Device feedback, 2026-12-14

Two screen recordings from the Samsung tablet (OneDrive `inkweave/` folder and OneDrive root, `Screen_Recording_20261214_*_Samsung Notes.mp4`). Both test **Inkweave 0.4**, then show Samsung Notes as the reference. Transcribed locally with faster-whisper; frames sampled every 6 s.

## What the tablet showed about the stylus

| Observation | Evidence | Meaning |
| --- | --- | --- |
| Obsidian on Android reports the S Pen as `pointerType: "pen"` | 0.4 status chip reads "Pen detected" | Pen-only drawing and palm rejection can rely on pointer type |
| Pressing the side button while hovering opens **Air Command** (Create note, AI select, Screen write…) over Obsidian | Recording B, 00:28–00:35 and frames around 16:20 | Samsung takes the hover press before Obsidian. Whether a press *while touching* reaches Obsidian is still unknown |
| Holding the button shows Samsung's circle cursor | Recording B, 01:30 | Same OS-level hover feature |
| A stroke continued outside the 0.4 canvas | Recording B frames at 16:19 and 16:26 | Probably Samsung "Screen write" or a pen-up missed by 0.4; recheck on 0.5 |

Still to measure with the pen probe (0.5): `buttons` while touching with the button held, pressure range, tilt, hover events, `pointerrawupdate`, `desynchronized` canvas, touch contact sizes.

## Requests, and where 0.5 stands

| Request (from the narration) | 0.5 |
| --- | --- |
| Canvas lives in Obsidian, scrolls naturally, no command-palette steps to start writing | Done: notebooks open straight in the ink view; one finger scrolls |
| Side button held = eraser, back to pen on release, using the chosen eraser mode | Built; needs the device check (Air Command) |
| Erase part of a stroke, not the whole thing; stroke vs area eraser; highlighter-only | Done (partial, whole stroke, highlighter only) |
| "Erase all handwriting"; tape-only | Missing (no tape yet) |
| Draw a shape and it snaps, triangles included, without picking a mode first | Done: pause at the end of a stroke (line, rectangle, triangle, ellipse) |
| Add a page easily; drag past the end to add one | Add-page button done; pull-to-add and page thumbnails missing |
| Hover tooltips that say what each tool does | Partly: tooltips exist for mouse; pen hover needs testing |
| Pen panel like Samsung's: nib previews (fountain, calligraphy, pen, pencil with texture, marker), live preview of width and opacity, solid/dashed/dotted, favourites, colour palettes in pages, colour picker and eyedropper | Partly: fountain/ballpoint, width, colour, custom colour. Rest missing |
| "Straighten lines" toggle | Missing (hold-to-snap only) |
| Highlighter: straight by default, follows shapes (box → highlighted box), "adjust thickness to text", visible opacity | Highlighter exists; these options missing |
| Lasso and rectangle selection; "include partially selected objects" toggle; cut, copy, change style, convert to text; rotate | Lasso move/resize/duplicate/delete/recolour/link done; rectangle mode, partial toggle, cut/copy/paste, rotate, convert to text missing |
| Toolbar movable and customisable, never colliding with Obsidian | Missing (fixed top bar) |
| Dragging a slider must not drag Obsidian | Fixed in 0.5 (panels stop propagation); recheck on device |
| Laser pointer (dot or trail, rainbow or single colour) | Missing |
| Insert PDF (annotate, keep page order), images, camera, document scan, audio recording, sticky notes, tables | Missing |
| Page settings: vertical or horizontal scrolling, background colour, dark-mode colour adjustment | Paper type and theme-aware colours done; the rest missing |
| Recognise handwritten maths as LaTeX and move it into the note; maths solver; handwriting to text | Missing (largest item) |
| Nested folders, links, graph | Comes from Obsidian; links done |
| Easy writing pad (zoomed strip at the bottom) | Missing |

## Suggested order

1. **Device check of 0.5** (pen probe report). Every input feature depends on it.
2. **Samsung-style tool panels**: pen nibs with previews, live width/opacity preview, palettes and favourites, straighten lines, dashed lines, highlighter options, eraser "erase all", lasso rectangle and partial toggle, cut/copy/paste, rotate. Hover tooltips. Movable toolbar.
3. **Pages**: thumbnails, pull to add, horizontal scrolling.
4. **Maths recognition** to LaTeX, kept as Markdown in the note so search and the graph see it.
5. **PDF annotation**, then images, audio and tables.

## First live device session (2026-12-14, 22:30)

Galaxy Tab S11 Ultra (SM-X930), Android 16, Obsidian 1.15.1, WebView Chrome 158, over USB (`npm run tablet`). Auto Blocker had to be turned off to allow USB debugging.

- Installed 0.8.0 over 0.5.0 (backup in `dist/tablet-backup-*`).
- `watch 240`, 20 pen-downs, 797 moves: 121 moves/s (one per 120 Hz frame; coalesced lists hold one sample), `pointerrawupdate` fires for every move, input delay p50 11.1 ms / p95 14.1 ms / max 30 ms, handler to frame 0.2 ms, frame gaps 8.3 ms with none over 50 ms, no long tasks. Tilt reported, twist not.
- Pressure: the user's three strokes peaked at 0.19, 0.44 and 0.50 (session max 0.60). Normal writing uses under half the range, so pressure-thinned pens draw thin. A pressure curve is the open question.
- Bug found and fixed: Obsidian's tablet button rule turned the colour dots into grey ovals and padded every button by 20 px. Not visible on desktop. Fixed in styles.css; regression check in obsidian-check.mjs.
- Side button not exercised yet.

## Second device session: QA (2026-12-14, 22:45–23:15)

- The user's report "drawing sideways opens the side panels" reproduced with `adb shell input stylus swipe`: fixed (touch events stay on the page). A finger swipe on the page no longer opens a sidebar either; the tab-bar buttons still do.
- "Can't add or delete pages": the thumbnails covered the page buttons (Obsidian's 44 px button height). Fixed; Add, Duplicate, Move and Delete all worked by stylus tap afterwards. Deleting the last page also stranded the view below the pages: fixed.
- Graph: lasso drawn with `input stylus motionevent`, Link → Power rule. The note gained `- [[Power rule]] ![[QA tablet iw-….svg]] ^iw-…`; Obsidian resolved it, Power rule's backlinks list the notebook, and the local graph joins them.
- Device settings read with `adb shell settings list`: `air_cmd_with_pen_button=1` (S Pen → Air command → "Open Air command with Pen button") explains why the side button never reached Obsidian; `navigation_bar_block_gestures_with_spen=0`. "S Pen to text" and "Quick notes" (button held + double tap) are also on.
- Pen pressure on this tablet set to Light touch for the user.

## Third device session: Samsung Notes side by side (2026-12-14, 23:30 – 2026-12-15)

- A virtual S Pen (`adb shell uinput`) wrote the maths topic and the shape sheet into a new Samsung Notes note (left in place, titled "Title") and into an Inkweave notebook. Results: `docs/samsung-notes-comparison-2026-12-15.md`.
- Samsung's Auto-fix shapes and Change style were switched on for the test and back off afterwards; Align handwriting was cancelled.
- Inkweave 0.9.0 was installed on the tablet (backup in `dist/tablet-backup-1797293357422`). The tablet then locked, so the 0.9.0 shapes were scored offline and in Chrome, not yet on the device.
- Inkweave 0.10.0 was installed on the tablet (backup in `dist/tablet-backup-1797307314450`). A screenshot in dark theme shows the page bar apart from the pen strip, the nib glyph in the pen colour and the split "auto" swatch. Shapes, graphs and Place on page still need drawing by hand on the device.
