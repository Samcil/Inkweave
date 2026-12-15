# Inkweave QA

Run before a release: `npm test`, `npm run build`, `npm run browser`, `npm run obsidian`, `npm run bench`, `npm run package`.

| Suite | What is real | What is simulated |
| --- | --- | --- |
| `npm test` (205) | Core logic, textbook text layer, shape corpus, input state machine, `git merge-file` merges | Pointer events are synthetic objects |
| `npm run browser` (44) | Chrome, canvas painting, trusted pen (pressure, side button as right button) and multi-touch via the DevTools protocol | No Obsidian. Pen hardware is emulated |
| `npm run obsidian` (23) | Obsidian desktop app 1.8.9, its metadata cache, backlinks, embeds, file I/O and pdf.js, in an isolated profile and temporary vault | Pen is DevTools input on Windows, not an S Pen. Obsidian 1.8.9 lacks newer app CSS (1.15 lifts slider thumbs) and has no mobile drawers: the tablet catches those |

## Coverage

| Workflow | Automated | Still needs a device |
| --- | --- | --- |
| Pen ink | Pressure stroke saved as Markdown, visible pixels, survives reload byte for byte | Latency and pressure feel on the S Pen |
| Side button hold (default) | Held: toolbar shows the eraser; touch erases; button released mid-erase keeps erasing until lift (desktop Chrome); on the tablet's text catch, a scrub that went still before its lift lets a touch within 0.8 s carry on erasing, and pressing the button again mid-stroke starts a new stroke instead of a cut across the gap; with the pen helper, erasing goes on from the release to the lift and the next stroke writes (unit; Chrome with a stand-in helper; tablet with the virtual pen, 2026-12-15: button let go half way, 21 of 21 lines cut, a stroke 120 ms after the lift wrote; the user's real S Pen, same day); tool comes back on lift; context menu in the air arms the next touch, mid-stroke turns the rest into an erase | A real S Pen hold without the helper |
| Note text | Insert, undo, redo, edit, delete, move to the page, edit maths on a page; each is one undo step, the ink stays, and only the piece tapped changes (unit; Chrome at 1280 px light and 390 px dark; Obsidian 1.8.9 against the saved file) | Tapping it with the S Pen |
| Side button tap (choice) | Hover tap (button bit on then off, no contact), air press, Android's context menu counted once; eraser and back; Hold / Tap / Off | **A real S Pen hover tap** (the virtual adb pen cannot hover) |
| Fingers and palm | Auto pen mode (remembered once a pen is seen), pan, pinch, 2/3-finger taps (also while fingers draw), palm width, pen-proximity guard, pen cancels a finger stroke | Real palm contact sizes; scroll feel |
| Shapes | Pause snaps a rough box; uncertain strokes stay freehand (ported tests) | Timing feel |
| Lasso | Select, move keeping IDs, resize, rotate by handle, restyle as one undo step, duplicate, delete, recolour, copy and paste | Small handles at tablet zoom |
| Pen panel | Nib cards preview each pen, pencil + dotted stroke stored and drawn, width and opacity, palettes, eyedropper, favourites; tips on pen hover and long press | Whether S Pen hover reaches the WebView |
| Highlighter, eraser, laser | Straight highlighter sized to handwriting; eraser ring; erase all and one undo; laser fades and is never saved | Feel |
| Pages and paper | Thumbnails, ⋮ menu (keyboard: arrows, Escape), bookmark ribbon on every page (empty, then filled, then empty); drag the pages panel wider (two thumbnails to a row, levels on one line); side button: hold-scrub erases, a button-held tap toggles the eraser without erasing, duplicate, reorder, delete, pull past the end to add; toolbar docked left; sideways scrolling; paper colour pixel | Pull gesture feel |
| Templates | Unit: every paper drawn on its page, round-trip, strict parser, apply/scale/PDF rules, recolour. Chrome: gallery adds a Cornell page, all pages squared, one-tap colour, import a PNG, save and delete a template, 390 px dark. Obsidian: import into `Inkweave templates`, apply, save, trash; tablet button styles | Gallery feel on the tablet |
| Contents | Unit: PDF order and nesting, own entries, marks, merge, round-trip. Chrome: add with levels, pin, hide, show hidden, fold, rename, thumbnail shortcut, tap to go, 390 px dark | A long real textbook outline |
| Pictures and PDF | Unit: format round-trip, deleted link line, lasso on pictures, locked PDF pages, merge, clipboard. Chrome: insert, paint, move, delete, undo, PDF pages in order, write on them. Obsidian: real PDF drawn by pdf.js, PNG placed, links indexed, rename rewrites the notebook | Large PDFs on a tablet (memory, render time) |
| Recognition | Prompt clean-up and Markdown shaping (unit) | **A real API call**: needs the user's key, not run automatically |
| Links | Link → `[[...]]` resolved by the metadata cache, backlinks, block-link jump, backlink-match jump, SVG embed in Reading view, link follows erase fragments (also several cuts in one gesture), deleted link line respected | Backlinks pane click on mobile |
| Files | User Markdown kept byte for byte, strict parser, read-only on damage and editable once fixed, external edit reloads, Sync change during unsaved strokes merges, closing the tab right after drawing saves, Open as Markdown and back (Source mode folds the stroke data; the link index shows no embeds), serialiser output always parses | Obsidian Sync between two devices |
| Layout | 390 px toolbar and panels, dark theme paper and ink, no console errors | Rotation, split screen, Samsung DeX |
| Packaging | Both ZIPs written and CRC-verified in Node, cross-checked with `unzip` | Install on the tablet |

## Device session (Samsung tablet)

1. Install the test vault ZIP. Run **Open pen probe**, do each listed step, then **Copy report**. Keep the report.
2. Write a line of equations. Hold the side button: the toolbar should show the eraser. Touch and rub out part of one. Let go of the button while still rubbing. With the pen helper (`npm run tablet -- pen start`) it goes on erasing until you lift, and the next stroke writes. Without it, on Android the page cannot see the rest of that stroke (a Chromium limit), so lift and touch again at once (within about a second): it carries on erasing. Pause, then write: the pen is back. Keep writing and look for stray dots.
3. Rest a palm while writing. Scroll with one finger. Pinch. Two-finger tap to undo.
4. Lasso an equation, link it to Power rule, follow the backlink, then the copied block link.
5. Insert a multi-page PDF and write on it. Rotate a selection with the handle. Try the laser pointer. Long-press a tool for its tip.
6. Fill two pages densely. Watch for lag while writing and while scrolling.
7. Change the theme. Rotate the tablet. Close Obsidian, reopen, and compare.

## Known gaps

- Real S Pen behaviour is only partly verified (writing, the lasso, hold to erase with the helper). The DevTools pen maps the side button to the right mouse button, which is what Chrome does; Samsung's WebView may differ.
- Previews are written to the attachment folder. Removing a link moves its SVG to the trash. Undo regenerates it.
- The check "a Sync change during a long stroke loses nothing" also passes with the save hold removed in Obsidian 1.8.9 (tried on 2026-12-14). The hold is kept because the merge it protects loses saved strokes when its base moves (shown at core level), but this check does not prove the hold is needed in the real app.
- A Sync change that lands between Obsidian reading the file and Inkweave's own save can still be overwritten. This is a property of TextFileView, the same as for ordinary notes.
- Recognition is unit-tested only; its network path needs a real key and was not exercised automatically.
- PDF pages render once at 1800 px wide; very long PDFs render every page that scrolls into view, with no eviction yet.
- Same-page edits on two devices need a union merge. Plain Git reports a conflict, and the notebook then opens read-only until it is resolved.
