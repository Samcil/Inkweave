# Inkweave v1 (0.5.0) rebuild: plan and progress

Branch `v1`. Goal: the pen is a first-class editor of ordinary Markdown notes, with Samsung Notes / Notability / Goodnotes ergonomics and full Obsidian integration (graph, backlinks, search, embeds, sync).

## Decisions (and why)

1. **A notebook is a `.md` file** with frontmatter `inkweave: notebook`. Obsidian only indexes Markdown, so links/tags must be Markdown text to join the graph.
2. **Layout of the file**: user Markdown (byte-preserved) → `%% inkweave %%` marker → generated link list `- [[Target]] ![[region.svg]] ^iw-<region>` → stroke data in a `%%`-hidden ```` ```inkweave-page ```` block per page.
3. **One stroke per line.** Edits to different pages merge cleanly with plain git. Edits to the *same* page are adjacent lines, which plain git calls a conflict; a union merge (git `merge=union`, patch-based sync) keeps both devices' ink (an erase can be undone by the union: "add wins"). Verified with `git merge-file` in tests. This replaces the op-log idea: simpler, and the parser de-duplicates repeated stroke lines.
4. **Region previews are real SVG attachments** embedded in the link line. Block embeds (`![[Note#^iw-x]]`) then show handwriting natively, in Live Preview, Reading view, Publish and with the plugin disabled. Obsidian's own rename handling keeps those links correct.
5. **Strokes are immutable**; page state `{strokes, regions}` is an immutable snapshot. Undo stores snapshots (shared references, cheap). Erase fragments get fresh IDs and regions follow their fragments.
6. **Rendering**: paper / dry / wet canvases. Wet is `desynchronized` and draws the live stroke + predicted points. Dry is a viewport cache drawn from cached `Path2D`s via a grid spatial index. During pan/zoom use CSS transform if a full render is slow (adaptive, measured).
7. **Input** is a pure state machine (`classify`) plus a thin DOM binder. Pen barrel (buttons&2) / eraser end (buttons&32) = temporary eraser. Once a pen is seen, fingers navigate (auto pen mode). 2-finger tap = undo, 3-finger tap = redo.
8. **Public APIs where possible**: `TextFileView`, `SuggestModal`, `fileManager.getAvailablePathForAttachment`/`trashFile`. Exception: routing wraps `WorkspaceLeaf.setViewState` (Kanban/Excalidraw pattern) because switching on `file-open` loses the backlink match / `#^block` navigation state.
9. Reuse: ported 0.4 geometry (lasso), eraser (capsule sweeps) and shape fitting; perfect-freehand 1.2.3 (MIT) for pressure outlines.

## Checklist

- [x] 0 Pen probe (Obsidian command + standalone page)
- [x] 1 Core: types, codec, format, geometry/eraser/shapes port, notebook ops, history, spatial index + Node tests
- [x] 2 Engine: viewport math, input state machine, outline, renderer, tools, toolbar, InkCanvas + browser harness
- [x] 3 Obsidian: notebook view, auto-open, create command, link modal, backlink/block navigation, region SVGs, settings
- [x] 4 Packaging without `zip` CLI; exact dependency pins; engines field
- [x] 5 Real Obsidian desktop check (isolated profile), browser checks at 390 px and dark theme, zero console errors
- [x] 6 Independent review, fixes, docs (README, ARCHITECTURE, QA, CLAUDE.md), tablet demo artifact

## Deferred (documented, not built)

Handwriting recognition to text, audio sync playback UI, PDF annotation, infinite canvas, text boxes, import of 0.4 sheets.

## Results (2026-12-14)

37 unit tests, 13 Chrome checks, 11 real-Obsidian 1.8.9 checks, all passing, zero console errors. Bugs found by the real-host runs: empty-doc fit (-Infinity layout), selection bar taps starting gestures, stranded Obsidian tooltips, probe misreading barrel contact.

Independent review (15 findings) fixed: multi-cut erase dropping links, unsaved strokes lost on close or on external change (now a three-way merge), preview writes cancelling a stroke or overwriting non-SVG files, read-only state that never cleared and was not enforced for undo, preview races, serialiser writing unparseable lines, duplicate page blocks dropped, finger-mode two-finger tap, pen memory across notebooks, setViewState unload order, frontmatter rewrite, pending-pan stroke placement. Real-Obsidian runs then found two more: a `dirty` getter colliding with TextFileView internals, and notebooks reopening as Markdown while the metadata cache re-indexes. 43 unit, 13 Chrome, 14 Obsidian checks pass.

Second review (12 findings) fixed: merge base moving while a disk change waits (saves now held), unsaved ink lost when the file broke, cancelled gestures saved, old ink after a file switch, overlapping saves, cycle guard, page placement, marker matching user comments, NaN and empty strokes, pen memory syncing to other devices, deleted notebooks remembered. A `saving` field collided with TextFileView internals and silently stopped all saves; fields are now prefixed. Merge limits are documented in ARCHITECTURE. 46 unit, 13 Chrome, 16 Obsidian checks pass.

## 0.6: Samsung Notes parity (started 2026-12-14)

Source: docs/device-feedback-2026-12-14.md. Each step: tests first where there is logic, then Chrome (desktop + 390 px, light + dark) and Obsidian checks.

- [x] A1 Format: pen kinds pencil/calligraphy/marker, dashed/dotted lines, optional opacity; codec reader keeps 0.5 lines
- [x] A2 Pen panel: nib cards with live stroke preview, width/opacity preview, palettes (pages) + recent + custom + eyedropper, favourite presets, straighten lines
- [x] A3 Highlighter: straight by default, follows shapes, adjust thickness to handwriting underneath
- [x] A4 Eraser: erase-all (undoable), visible eraser ring
- [x] A5 Lasso: lasso/rectangle, include-partial toggle, cut/copy/paste, rotate, change style
- [x] A6 Tooltips with descriptions (pen hover + long press); toolbar dock top/bottom/left/right + customise tools
- [x] B Pages: thumbnails sidebar (jump, reorder, delete, duplicate), pull past the end to add, horizontal scrolling, paper colours
- [x] C Laser pointer (dot / trail, single / rainbow), never saved
- [x] D Recognition: handwriting → text and maths → LaTeX (provider interface; Claude API with the user's key), captions stored as Markdown so search sees them; insert into the note
- [x] E PDF annotation (Obsidian's pdf.js, pages keep order) and images on pages
- [x] F Show the note's Markdown text above the pages in the ink view
- [ ] G Tablet: adb wireless + Chrome remote debugging; probe report; fix what the device shows

### 0.6 results (2026-12-14)

A1–F built; G waits on the tablet. 73 unit tests, 23 Chrome checks (desktop and 390 px, light and dark, zero console errors) and 17 real-Obsidian 1.8.9 checks pass. Version bumped to 0.6.0 because 0.5 readers reject the new lines.

Found on the way: the calligraphy outline had no area along the nib (hairline added); closing a panel dropped keyboard focus (undo stopped working); the 390 px selection bar overflowed by 2 px (border-box); a merge dropped a local paper colour change (fixed with pictures); `renameFile` in automation waits forever on Obsidian's "Update links?" dialog (the check answers it).

Recognition uses the pinned Anthropic SDK; `main.js` is 574 KB minified, about 470 KB of it the SDK. Its network path has not been exercised (needs the user's key).


## 0.7: look and feel of Samsung Notes, textbooks, maths (started 2026-12-14)

User feedback on 0.6: the editor "doesn't look anywhere like" Samsung Notes. Frames from the recordings (A 152532 at 2:38–4:32, B 162715 at 3:05–4:32) show:
- **Toolbar**: slim dark strip, centred, small white line icons (~20 px); highlighter icon yellow, laser green, change style blue. Order: text mode | pen, highlighter, eraser, lasso, auto-fix | 3 recent colour dots, thickness bar | undo, redo | clean up, handwriting help, S Pen to text, tape, laser, change style, easy writing pad, auto-fix shapes, lock canvas | more. "Customise toolbar" reorders tools by drag.
- **Pen panel**: compact dark card, radius ~12. Header: pen-settings icon, star (favourite) | minimise, close. Five upright pen illustrations (fountain, calligraphy, ballpoint, pencil, marker), the chosen one raised. `− slider +` with a dotted track and a value bubble; for pencil a second "Variable opacity" slider with a checker gradient. Line pills: solid, pressure, dashed, dotted. "Straighten lines" switch. Colour dots + eyedropper + palette grid icon; page dots below.
- **Highlighter panel**: two nibs (chisel, marker), size and opacity sliders, "Straighten lines" (on), "Adjust thickness to text".
- **Eraser panel**: "Handwriting eraser"; Stroke/Area radios; size; "Erase highlighter only", "Erase tape only"; "Erase all handwriting".
- **Shapes**: rough ellipse, circle, square, triangle become clean; a wobbly quadrilateral stays freehand. User: shapes should be recognised "even if not accurate", from enough information, by holding.

Steps:
- [x] L1 Samsung look: dark strip and dark cards in every theme (`--iw-chrome`), upright pen drawings (`pen-art.ts`) with the chosen one raised, `− dotted slider +` with the value on the thumb, checker opacity track, line pills, switches, colour dots with a tick, eyedropper, rainbow custom colour, palette page dots, "Handwriting eraser" card, status as floating pills. Not done: drag-to-reorder toolbar ("Show tools" checkboxes remain), Samsung's floating pen button.
- [x] L2 Shapes (background agent, verified): corpus of 3,800 synthetic strokes; 96–100% per shape type, 0.75% false shapes. Circle/ellipse, square/rectangle, right/other triangles. Not done: arrows, rhombus/trapezoid, axes.
- [x] L3 Textbooks: pdf.js text + links per page (`core/textbook.ts`, host `VaultPictures.text`); the highlighter snaps to printed words in reading order (glyph-width word split, round caps inset) and offers "Quote in note" (`> text` + `[[file.pdf#page=N|name, p. N]]` via `appendToHead`, no format change); a lasso tap follows links (in-PDF pages and web); a Contents tab lists the PDF outline and marks the chapter in view. Not done: copy a figure as an image; selecting printed text without highlighting.
- [x] L4 Maths: recognition already returns LaTeX; its dialog now shows the rendered maths (Obsidian's renderer) live while you correct it. Not done: maths rendered onto the page itself.

0.7 results (2026-12-14): `npm test` 90 pass (incl. 10 textbook, shape corpus); `node scripts/browser.mjs` 24 pass; `node scripts/obsidian-check.mjs` 17 pass in Obsidian 1.8.9, now asserting real pdf.js text and link positions.

## 0.7.1: toolbar and panels item by item (2026-12-14)

Compared against full-resolution frames of the Samsung Notes recordings, and Notability's favourites idea (a pen case of up to eight presets, which its 14.0 redesign removed and users missed).

- [x] Strip: round buttons, the tool in use on a grey circle; solid Samsung-style icons (pen body and highlighter in the ink colour, solid eraser, dashed-cloud lasso, hook undo/redo, 2×2 circle grid); a sparkle that switches shape assist; three plain colour dots; one size line instead of three width buttons.
- [x] Card head: pen and highlighter cards show icons only, star left (orange when this pen is a favourite, tap again to remove), × in a grey circle.
- [x] Pens: shaded (cylinder gradient), larger, standing in a darker case that runs edge to edge; the chosen one has a bubble with a sample squiggle in its ink.
- [x] Sliders: dark pill with dots, round thumb carrying the value; the opacity thumb is filled with the colour and its number picks a contrasting colour (browser check).
- [x] Colours: eyedropper and palette (coloured dots) in dark circles; a clock page of recent colours before the palettes.
- [x] Selection mode (lasso), Eraser, Laser pointer (pills, Rainbow / Single colour) and Page settings (scrolling direction rows, pattern, background colour) use Samsung's radio rows: radio, label, icon, chosen row on a lighter band.
- Not done: a minimise button and pen-settings icon in the card head, two highlighter nibs, "T" text-size pills, the floating round pen button. Each needs a feature behind it first.

0.7.1 results: `npm test` 90 pass; `node scripts/browser.mjs` 24 pass (new: opacity number contrast in dark theme, shown failing without the fix); `node scripts/obsidian-check.mjs` 17 pass.

## 0.8: what the recordings and users ask for (2026-12-14)

From the user's notes on the recordings, Samsung Notes frames (Insert menu, highlighter card, eraser card, toolbar customisation) and a survey of what Samsung Notes and Notability users say is missing.

- [x] Two highlighter tips: flat (the old "h", unchanged) and chisel (new pen letter "k"). Codec test: old lines keep their text; the chisel band is the set width across text, about 0.65 of it going down.
- [x] The strip no longer shifts when the eraser, lasso or laser is chosen: the colour row stays and switches back to the pen (browser check written first, failed, then passed).
- [x] Hover tips on every button, faster (280 ms), and instant once one is showing.
- [x] Insert menu like Samsung's: PDF / Image from this device, Camera (touch devices), PDF / picture from vault, Voice recording. Plugin: saved to the attachments folder. Demo: in memory, pdf.js 3.11.174 from cdnjs with SRI.
- [x] Voice recording (MediaRecorder) saved to attachments and embedded in the note text.
- [x] Eraser card in Samsung's words: Handwriting eraser, Stroke eraser / Area eraser, Erase all handwriting under a dotted rule.
- [x] Toolbar icons: laser pointer as Samsung's rainbow marker, Auto-fix shapes as a circle and diamond.
- [x] Lock canvas (Samsung toolbar item; a common complaint: a resting hand scrolls the page).
- [x] Lag: measured the engine at 4× CPU slowdown (live stroke ~1 ms a frame, flat at 120 strokes, no long tasks); added `pointerrawupdate` to take pen samples up to a frame sooner, de-duplicated by time.
- Deferred: sticky notes, tables, document scan, audio file import (each needs a format change); layers; stroke stabilisation setting; toolbar reordering; searchable handwriting in Obsidian search.

0.8 results: `npm test` 93 pass; `node scripts/browser.mjs` 29 pass; `node scripts/obsidian-check.mjs` 18 pass (new: an image from the device is saved to the vault and placed). Manual: a two-page PDF chosen from the device renders in the demo with pdf.js from cdnjs, no console errors.

## 0.8.1: tablet QA on the Galaxy Tab S11 Ultra (2026-12-14)

Found by writing on the real tablet (`npm run tablet`, `adb shell input stylus …`), each fixed after a failing check:

- [x] A sideways pen or finger stroke opened Obsidian's sidebars: the page now stops `touchstart/move/end` from reaching the workspace (browser check; verified on the tablet).
- [x] Page thumbnails covered their own move/duplicate/delete buttons: Obsidian fixes every button's height (44 px on tablets), so the 158 px thumbnail spilled over them. `.iw-thumb { height: auto }`; the Obsidian check now adds and deletes a page with real clicks and hit-tests every button.
- [x] Deleting the last pages left the view past the end (an empty grey stage): `commit` re-clamps the view when the layout changes (browser check).
- [x] Selection bar buttons squashed into each other in a narrow pane (split view): `.iw-btn`'s `min-width` disables flexbox's content floor, so bar items no longer shrink; the bar scrolls (browser check at 390 px).
- [x] Link picker: fuzzy match on names and aliases, existing notes before "Link to new note" (`src/core/link-targets.ts`, unit tests; the Obsidian check types "power" and gets Power rule).
- [x] Pen pressure setting (Light touch / Normal / Firm / Off), from the measured 0.19–0.50 peaks; applied to pen samples on the way in, so stored ink looks the same everywhere (unit tests).
- [x] Page tools are 40 px on touch screens.
- Verified on the tablet: lasso by stylus, Link → `[[Power rule]]` in the Markdown, `resolvedLinks`, Power rule's backlinks and the local graph.
- Not Inkweave: the floating pencil is Samsung's Air command icon; the side button goes to "Open Air command with Pen button" (both on by default; README says where).
- Research: `docs/research-note-apps-2026-12-14.md` (Notability, Samsung Notes, GoodNotes and others; 33 ranked ideas). Next from it: searchable handwriting in the Markdown, handwritten headings and tags, copy link to page, new note from selection, Send to Canvas, a visible ⋯ per thumbnail with Select mode, focus mode.

## 0.9.0: shapes measured against Samsung Notes (2026-12-15)

The same 15-shape sheet and a 22-line maths topic were drawn into Samsung Notes and Inkweave on the tablet with a virtual S Pen (`scripts/pen-inject.mjs`, `scripts/maths-topic.mjs`). Write-up: `docs/samsung-notes-comparison-2026-12-15.md`.

- Before: Samsung 12/15 (hold), 15/15 (Auto-fix); Inkweave 0.8.1 7/15 with 2 wrong (diamond → square, parallelogram → rectangle).
- [x] Recogniser learned arrows, arcs, stars, diamonds, parallelograms, isosceles trapezoids, pentagons and hexagons (`src/core/shapes.ts`); quadrilaterals that are not boxes no longer snap to one. The tablet strokes now score 15/15.
- [x] Shape corpus extended with those classes (`tests/v1/shapes-corpus.test.ts`); wrong-kind snaps stay at 6% or less, and every original negative class keeps its rate.
- [x] Auto-fix shapes means Samsung's: snap at pen-up, no pause, for strokes over 60 page units (`autoShape`, pref `autoShape`, toolbar button). Hold to draw shapes moved into the pen card.
- [x] Browser check: a wobbly star snaps at pen-up with Auto-fix on, a small "o" stays.
- Open: Inkweave ink is about twice Samsung's weight at fit-to-width on this tablet (decide: finer default nib or width that follows zoom). Samsung's "Align handwriting" breaks 2D maths; any tidy-up we build must move fractions and limits as blocks.
- Not yet: the 0.9.0 redraw on the tablet itself (it locked mid-session).

## 0.10.0: page bar, Change style, smooth graphs, typeset maths, MCP (2026-12-15)

The user's asks: a Samsung-style page bar apart from the pen strip, a felt add-page animation, nib symbols on the tool buttons, a laser that looks like one, Samsung's "A" Change style, smooth graphs and more maths shapes, handwritten maths shown as LaTeX, and all of it open to AI agents.

- [x] Page bar (`role="toolbar"` "Page tools"): count, Pages, Add page, Insert, Page settings, More. Add page and pull-to-add glide to the new page and pulse the count; the pull shows a filling ring.
- [x] Pen and highlighter buttons draw the chosen nib in its ink (`toolGlyph`); the laser button is a red beam.
- [x] Change style tool (key S): pick a look, swipe over ink (`restyleOn`); highlights take only the colour; one swipe, one undo.
- [x] Shapes: rounded boxes, semicircles, sectors, kites, hearts, curved arrows, angles, parabolas. Smooth open curves become least-squares cubic B-splines (`src/core/spline.ts`). Corpus rates are in the shape test; octagons mostly snap to circles (tolerated).
- [x] Typeset maths on pages: `- math $…$ ^iw-id` (codec addition, old files still read). Place on page after To LaTeX; MathJax in Obsidian, KaTeX 0.19.1 (SRI) in the demo; lasso moves it. Browser and Obsidian checks cover it.
- [x] MCP server (`dist/inkweave-mcp.mjs`): read, render, handwrite text and maths, shapes, pages, Markdown, `place_math`.
- [x] Ink Fill: done in 0.11.0 (a highlighter tap fills the region).
- [ ] Redraw shapes, graphs and maths on the tablet with 0.10.0 and compare with Samsung Notes.


## 0.11.0: fill, highlighter modes, palette, repeat duplicate, movable bars, guide (2026-12-15)

The user's asks: shade inside any shape (tap to fill or by hand), more than one highlighter straightening option, a swipeable palette and a real colour picker, smooth sliders, draggable bars, hover tips everywhere, parabolas and common shapes that snap, copy-rotate-repeat patterns, and tutorials. `docs/gap-study-2026-12-15.md` compares Samsung Notes and Notability.

- [x] Region fill (`src/core/fill.ts`): flood fill on a grid of the page's ink, widening search, gaps under ~6 units bridged, holes kept. Stored as pen `a` (old readers refuse it: read-only). Highlighter tap inside a closed region fills it.
- [x] Highlighter Lines: Auto (straightens near-straight swipes only, `swipeLine` tolerates jitter), Always straight, Freehand. Old `highlightStraight` migrates (off → Freehand).
- [x] Palette pages swipe sideways (pen and mouse too, `swipeScroll`); custom colour picker (`src/core/colour.ts`, `colour-picker.ts`).
- [x] Sliders: settings writes are debounced (400 ms), so dragging no longer writes data.json on every step.
- [x] Duplicate repeats the copy's measured step (`src/core/repeat.ts`: best similarity transform, refused off the page).
- [x] Bars: grips on the ink toolbar (dock any edge or float) and the page bar (top or bottom); arrow keys on a grip dock.
- [x] Parabolas as drawn for graphs (uneven arms, axis searched): corpus 3.5% → 67% parabola (94% parabola or arc).
- [x] Guide: ten animated lessons (`src/engine/guide.ts`), from the page bar's ? or the command.
- [ ] Side button: still blocked by Samsung's "Open Air command with Pen button" (see CLAUDE.md). Retest with `npm run tablet -- button` once it is off.
- [ ] Hover tips with a real S Pen: `npm run tablet -- watch` while hovering counts hover events.
- [ ] Notability's tap-and-hold to fill with the pen (solid fill), Mirror Ink, Convert › Graph.

## 0.12.0: side button tap, templates, contents, Samsung's page bar (2026-12-15)

The user's asks: a tap of the S Pen side button switches to the eraser and back, as in Samsung Notes ("the most important"); a template gallery with imports instead of a bare choice; a contents list that keeps a PDF's order and sections, with added, pinned and hidden entries; the top-right page bar laid out like Samsung's.

- [x] Side button tap (three signals, ARCHITECTURE decision 15); setting Tap + hold / Tap / Hold / Off; old `eraser` setting migrates. Samsung's "Open Air command with Pen button" turned off on the test tablet with the user's go-ahead.
- [x] Nine new papers (`src/core/paper.ts`): narrow lined, Cornell, graph, axes, isometric, checklist, weekly planner, storyboard, music. Old readers refuse them (read-only).
- [x] Template gallery for Add page and Page settings: categories, colour row, live previews, this page / all pages, one-tap recolour.
- [x] My templates: import a PDF or picture, save the page (with or without ink), delete; vault folder `Inkweave templates` (decision 16); localStorage in the demo.
- [x] Contents: PDF order and nesting, own entries with levels, pin, hide, fold, rename, indent; `inkweave-contents` block (decision 17); thumbnail shortcut.
- [x] Page bar order as Samsung's: Page settings, Add page, Pages, Insert, Full screen, Guide, ⋯.
- [ ] Real S Pen hover tap on the tablet (the virtual pen cannot hover).
- [ ] Notability's "Create template" across several pages; GoodNotes-style nested outline drag.

## 0.13.0: Samsung's side button, one way to add a page, any paper colour, sine and arrows (2026-12-15)

The user's asks: hold the side button for the eraser exactly as Samsung Notes does (erase until the pen lifts, then the tool comes back; the 0.12 tap toggle was not it); no duplicated page-bar buttons; sine curves and two-stroke arrows snap clean; any paper colour from a wheel; palette swipes follow the finger; slimmer pen-panel sliders; handwriting to text without a key, and any AI provider for LaTeX; the page fits again when Obsidian's sidebar opens or closes; bookmark pages from the thumbnail corner; drag-to-arrange toolbar instead of "Show tools" boxes.

- [x] Side button: `hold` (default) / `tap` / `none`; release mid-erase keeps erasing until lift; toolbar shows the eraser while held; context-menu fallback arms the next touch. `both`/`eraser` migrate to `hold`.
- [x] Page bar: Reading mode · Insert (New page first) · Pages · Full screen · Guide · ⋮. No separate Add page / Page settings; ⋮ holds Page template.
- [x] ⋮ cleanup; Edit toolbar (drag between "In the toolbar" and "More tools").
- [x] Shapes: sine fit; two-stroke arrow (line + head) merges into one clean arrow.
- [x] Paper colour: any `#rrggbb` tint (codec), colour wheel, swipeable strip, white.
- [x] Palette swipe follows the finger with momentum and snap.
- [x] Pen panel sliders: thin track, small thumb, value beside. Obsidian 1.15 lifts every slider thumb (`top: --slider-thumb-y`); reset, with a browser check that injects that rule.
- [x] Recognition: keyless handwriting to text; provider choice (Anthropic, OpenAI-compatible, Gemini, Ollama) for LaTeX.
- [x] Refit on resize (sidebar open/close) keeping zoom ratio and top point. Obsidian mobile's unpinned drawer floats over the view: the view pads itself by the width it covers (`coveredSides`), so the page fits beside it and back when it closes (checked on the tablet).
- [x] Page bookmarks on thumbnails (level: chapter, section, subsection).
- [x] Choice rows in cards wrap instead of spilling ("Float" was cut off): browser check on every ⋮ choice.
- [x] Reading mode: the pen and mouse pan; fingers never draw.
- [x] QA: 205 unit, 44 browser (desktop, 390 px, dark), 22 Obsidian, tablet install and screenshots; 0.13.0; package; artifact. Still needs the user's hand: a real S Pen hold-to-erase on the tablet.

## 0.13.1: the side button for real, bookmarks that come off, a ⋮ per page (2026-12-15)

The user's report from the tablet: holding the button and touching needed a lift before erasing, and the tool never came back; a bookmark could not be taken off; the row of tools under every thumbnail was cluttered (Samsung and Notability use a menu).

- [x] Cause found (`npm run tablet -- side`, Chrome probe, Chromium source): Android Chromium turns a button-held stroke into a text-selection drag, so the page gets no pointer events, then a context menu after the lift. The **text catch** (`button-drag.ts`) follows the selection caret as an eraser stroke; the tool comes back at the lift. Menu arming removed (it caused "can't go back"). Checked with the virtual pen on the tablet: the line was cut mid-stroke, the pen came back, no selection handles, a finger long press does nothing.
- [x] Bookmarks: a tap on the ribbon takes it off at once (optimistic, then confirmed by the contents load; a load started before the tap is ignored). All of the page's own entries go, so older duplicates clear too.
- [x] ⋮ on every thumbnail: Bookmark / Name and level / Remove bookmark, Move up, Move down, Duplicate, Delete. Opens in place, focus moves in, arrows and Escape work. Unbookmarked pages show no ribbon.
- [ ] Real S Pen: hold-to-erase on the tablet (the user's hand).

## 0.13.2: erasing stays fast on full pages, a ribbon on every page (2026-12-15)

The user's report: erasing with the side button works but lags; they would like the bookmark ribbon to stay on every page, empty when off and orange when on (Samsung Notes does this: grey ribbon on every thumbnail, filled when bookmarked).

- [x] Erase lag found: `eraseOn` re-copied every fragment cut earlier in the same gesture at each step, so cached outlines were rebuilt, the spatial index re-synced and the dirty box grew with the scrub (quadratic). Only this step's fragments are snapped now (unit test: earlier fragments keep their identity). Measured: desktop Chrome at 4× CPU, 1,500 strokes: redraw per step 24 → 2.3 ms p50, 30 → 60 fps; 4,000 strokes: 58 → 5 ms. Tablet, 1,500 strokes, virtual pen with the button held: 2.9 / 6.7 / 14.7 → 0.4 / 0.6 / 1.3 ms (p50 / p90 / max), no frames over 34 ms; the button path now costs the same as the Eraser tool.
- [x] The text catch holds at most 400,000 characters, and the browser check fails if the layer is not its host's size (a missing stylesheet once grew it until Chrome crashed).
- [x] Ribbon on every thumbnail: empty grey outline, orange when bookmarked; a tap toggles it. The ⋮ menu keeps Bookmark / Name and level / Remove bookmark.
- [ ] Not fixable from a page: Chromium starts the button's selection only if the button is held when the nib touches, and only after the touch slop (~50 ms). A press after touching draws normally (Samsung Notes reads the button at any time).
- [ ] Real S Pen on the tablet (the user's hand): hold-to-erase on a full page.

### Same day, later: letting go of the button mid-stroke; tidy-up

The user: erasing stops when the button is let go mid-stroke; it should last until the pen lifts.

- [x] Measured with the virtual pen (`release: i` in pen-inject): after the release the page hears nothing until the lift (no pointer, touch or mouse events; the text catch's selection stops), then one context menu at a fixed spot. A stroke held with the button but paused looks the same. So the rest of the stroke cannot be followed from a web page; Samsung Notes reads the pen natively.
- [x] Tap mode checked on the tablet: a button tap on the page switches to the eraser, a normal stroke then erases to the lift, a second tap brings the pen back.
- [x] `npm run tablet -- side` now merges the pen's kernel events (button, nib, range) into the timeline, so a real-pen run shows exactly when the button was let go.
- [x] The user's real S Pen: `npm run tablet -- side`, step 4 (`dist/tablet-side-1797340474125.json`). The pen's kernel reported "button let go" and "nib lifts" in the same millisecond (19251 ms), then one menu: the page never had a moment with the nib down and the button up, so nothing shows erasing can continue. Tap mode stays the way to erase without holding.
- [x] No modes (user, same day): the side button holds *and* taps. Tap the page with the button held (or a quick air press, on pens that report it) to pick up the eraser, tap again to put it down; the touch is taken back so nothing under it is erased; holding and scrubbing still erases and gives the tool back at the lift. Settings: On / Off. Checked in unit tests, the browser (catch selection), and on the tablet with the virtual pen (tap on a line: eraser, 1 stroke; plain stroke: cut; tap: pen; button scrub: cut, pen stays).
- [x] Pages panel resizes by its right edge (mouse, pen, finger, arrow keys; double tap resets), kept per device. Thumbnails flow into a grid (2 to a row from about 280 px, 3 on the tablet at 380 px), and an open menu or bookmark editor spans the row, so Chapter / Section / Subsection fit on one line.
- [ ] Note: the tablet's Obsidian runs its light theme under Samsung's "Dark mode for apps", which darkens the page canvas but not the thumbnails. Choosing Obsidian's dark theme would make them match (the user's call).
- [x] Pages panel › ⋮ › Name and level: "Subsection" ran past the thumbnail column (390 px: 154–237 px in a 12–187 px editor) and the list scrolled sideways by 46 px, so a selected name's highlight ran past the edge. The levels now wrap onto a second line, and use the panel's colours (light theme had white labels on a white panel). The browser check measures every control with tablet styles on, desktop light and phone dark; checked on the tablet too.
- [x] Removed the settings migrations (`highlightStraight`, side button `eraser`/`both`): the only install is already on the new keys. File-format readers stay.
- [x] Cleaned `dist/` (old zips, 12 tablet backups, shots, recordings): 25 MB to 3 MB. The real S Pen recording moved to `docs/`.
- [x] Versions stay at 0.13.2 from now on (the user is the only user).

### Same day, later: the tablet tutorial

The user: a tutorial of every workflow, recorded on their tablet, with LaTeX from handwriting; later, "your text keep overlapping".

- [x] `scripts/tutorial.mjs` records nine scenes on the tablet (write, erase, shapes, highlight, lasso, text, latex, pages, views) into `dist/tutorial/`; copies and the player page are in `docs/tutorial/`, also published as a claude.ai artifact. Each scene uses a temp notebook, puts the prefs back, and stops if Obsidian loses focus.
- [x] Lift menus on the tablet come as `pointerType: "mouse"` aimed at `.iw-editor`, and a tap's menu can come before its selection: `catchOpen` stayed set and swallowed the next button tap, and the tap's trailing catch stroke erased. Fixed with `lifted()` and `tapTail` (two failing tests first).
- [x] Overlapping handwriting: `scripts/handwrite.mjs` advanced each Hershey glyph by `o`, half its width (`src/core/compose.ts` already used `2o`). Every scripted word on the tablet had its letters on top of each other.
- [x] The recognition card sat at the top centre and covered writing under it. It now takes the first clear slot (top centre, below the selection bar, above the rotate handle, right, left): `clearSlot` in `dock.ts`, unit-tested, and a browser check that the card is clear of the writing, also with the writing at the top of the view.
- [x] Tutorial fixes: lasso with a rounded rectangle (an ellipse missed a square root's bar in the corner, so To LaTeX read the formula without it), Done before lassoing again (the loop caught the rotate handle), the duplicate dragged clear, the shape sheet beside the graph so its labels are legible.
- [ ] A virtual button tap is often lost on Android, and then every later one until a plain contact. The script works round it; the real S Pen still needs a check (tap right after a hold-scrub).

### Same day, later: erasing on after letting go of the button

The user: hold the button, scrub, let go while scrubbing: erasing should last until the lift, neatly, with no extra buttons.

- [x] Research: Samsung Notes is a native app and reads the button from `MotionEvent` per stroke. In Obsidian's WebView, Chromium's `StylusTextSelector` takes any touch that starts with the button held (decided at touch-down, browser side, no page opt-out) and stops reporting once the button is let go, until the lift: Chromium bug 40241490, open since 2022.
- [x] `stylus_buttons_enabled=0` tested on the tablet with the user's go-ahead: the stroke then reaches the page but with no button information and no key event, so hold-to-erase would stop working. Reverted. (A first reading that blamed a 36 ms `pointercancel` on it was Samsung's bottom-edge gesture zone; the test stroke ran through it.)
- [x] Carry on erasing (`input.ts` `BLIND_MS`/`RESUME_MS`): a button-held scrub that went still before its lift keeps the eraser for a touch within 0.8 s of the lift, and each erasing touch keeps it for the next; a scrub held to the lift gives the pen back at once. Unit tests first (red, then green).
- [x] Pressing the button again mid-stroke: the catch joined the old and new selections with a straight erase line across the blind gap. Now a new stroke (`button-drag.ts` watches the anchor). Browser check red (the line was cut), then green.
- [x] Tablet, virtual pen (`press: j` added to pen-inject): lift menu 19 ms after the last step when held; blind stretch kept; re-touch 250 ms after the lift erased; after a pause the pen wrote; re-press kept the line in the gap and cut the one after.
- [ ] Real S Pen: let go mid-scrub, lift, touch again at once.

### Same day, later: the vault tour for the public docs

The user: show Inkweave with the rest of Obsidian (graph, tags, Tasks, Calendar, Excalidraw, Dataview/Bases, rendered equations, PDF annotation, maths/science/medicine), what Notability and Samsung Notes users would find, then Templates and Copilot (agents driving the graph through Inkweave). Recorded both on the desktop (throwaway vault) and the tablet ("Tutorial demo" folder in the test vault only).

- [x] Demo vault in `docs/demo-vault/`: typed notes on maths, science and medicine, a 7-page lecture notebook built from code (`scripts/demo-notebook.mjs`, 14 linked regions with previews), a 3-page handout PDF, an Excalidraw diagram, flashcards, Tasks, Bases and Dataview notes, a daily-note template (`Templates/Lecture day.md`, checked: the Daily notes command fills it). Plugins pinned with sha256 (`plugins.lock.json`).
- [x] Source mode showed a full-size preview per link in the notebook's index (Obsidian's own embed rule). The index lines are marked and their embeds hidden; Obsidian check red, then green.
- [x] `scripts/docs-tour.mjs`: eight desktop scenes on Obsidian 1.15.1, 0 console errors; `tutorial.mjs annotate` on the tablet (insert the handout, write, highlight, margin note, link to ECG basics). The tablet was left as found (prefs, side button, recognition, "QA tablet.md").
- [x] `docs/tour/index.html`: player, equations, workflows by subject, Templates (core, Templater 2.27.0, Inkweave papers), agents (Copilot 4.1.2 + Inkweave's MCP server via `claude mcp add` or a Copilot custom connector), a Notability/Samsung Notes table, a privacy note for clinical work. Browser check at 1280 and 390 px, light and dark: all 9 videos and posters load, no sideways overflow, 0 console errors. Published as a private artifact.
- [x] MCP: an agent can link an ink region to a note (`link_ink`, next section).
- [ ] The graph video starts on an empty tab for a moment before the graph opens.

### Same day, later: tools for agents, the eraser hint, a home for the docs

The user: fix the commit email and any other issue found, finish the S Pen eraser, give agents whatever tools let them do what the user does by hand, and put the tutorial wherever it fits best.

- [x] Eraser: when a button-held scrub goes still (the button was let go, or the pen paused: the page can't tell), a tag by the ring says "Lift and touch to keep erasing"; after the lift the eraser stays lit until it runs out. Tablet, virtual pen: 10 lines cut, let go, hint after 0.4 s, lift, 10 more cut without the button, then the pen wrote.
- [x] MCP server: 31 tools (were 10), `--read-only`, instructions to the agent, undo. `docs/mcp.md` lists them and what is left out on purpose (rename and delete, PDF print). `find_ink` groups strokes by a local writing height: letter gaps reach 0.6 of it, word gaps start at 0.95 (measured on the lecture notebook).
- [x] Bug found by the new Obsidian step: a notebook opened before Obsidian had indexed it (Sync, an agent) stayed as Markdown. `routeLate` in `host/main.ts`.
- [x] `pen-inject.mjs` refuses points off the screen or in its bottom 50 px: a stroke clamped to the edge switched the tablet to another app.
- [x] The tutorial and tour live on GitHub Pages (`scripts/site.mjs`); only the landing page, tutorial and tour are published. Since the same night they are published from `main` by `.github/workflows/site.yml`, and the `gh-pages` branch is gone.
- [x] `main` (0.5.0) joined into `v1`, keeping `v1`'s files. 0.5.0's offline recogniser for printed letters is not carried over; it stays in the history (`a9cdbdb`).
- [ ] Real S Pen: let go mid-scrub, lift, touch again at once.

### Same day, evening: the eraser as in Samsung Notes, to the lift

The user: lifting and touching again is close but not it. Hold the button, start erasing, let the button go, keep erasing, lift, and be back in the pen or highlighter.

- [x] Why no page can: Chromium's `StylusTextSelector` keeps the whole touch from pen-down and sends nothing once the button is up (read at the tablet's exact WebView version, 158.0.8127.92); no flag turns it off.
- [x] The pen helper: `scripts/pen-helper.sh` on the tablet, `core/pen-stream.ts` (parse, rotate), `engine/pen-helper.ts` (one connection, window offset, retry), `HELPER_ID` in the input machine. Tests red, then green. Tablet, virtual pen: let go half way, 21 of 21 lines cut, no hint, a stroke 120 ms after the lift wrote.
- [x] A Haiku 5.5 agent used the MCP server on a copy of the demo vault: 14 calls, no errors, about 1.6 cents. It could not tell what a grey box in a render was; `render_page` now lists them.
- [x] Real S Pen with the helper: the user, same evening, "exactly what I wanted".
- [ ] The helper needs a computer after each tablet restart. An Android app of our own around the engine would not (native code reads the button itself).

### Same day, night: note text that can be changed

The user: an equation put into the note could not be undone, tapped, edited or deleted, and it was unclear whether it was part of the document.

- [x] Cause: the note's text belonged to the Obsidian view and undo to the canvas, so undo skipped the equation and took back ink. The canvas now owns both, and an undo step holds both.
- [x] Tap a piece of Note text to edit it, delete it or move its maths to the page; a lasso on maths offers Edit. A new piece opens the panel and lights up, so it is seen to arrive.
- [x] Found on the tablet: a notebook that had just arrived stayed as Markdown when Obsidian indexed it before its tab had finished opening. `routeLate` now waits for both; the Obsidian check makes the view slow in two ways (red, then green).
- [x] Found by the Obsidian check: on Windows an agent's write failed (EPERM) if Obsidian had the file open at that moment. The server waits up to 1.6 s, and refuses if the file changed meanwhile.
- [x] QA: 254 unit, 46 browser, 26 Obsidian (four runs in a row). Tablet, adb stylus on a scratch notebook: tap the equation, Move to page, undo; the file followed each time.
- [ ] The Obsidian check's "image from this device" step once timed out waiting for the file picker; it did not recur in the last four runs. Cause unknown.
