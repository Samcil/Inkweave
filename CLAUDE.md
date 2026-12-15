# Inkweave: notes for agents

Obsidian plugin: stylus-first notebooks stored as Markdown. Read AGENTS.md (process), BRIEF.md (goal), ARCHITECTURE.md (decisions), QA.md (checks).

## Commands (Node ≥ 22.6, Windows Git Bash works)

- `npm test`: unit tests in `tests/v1/` (tsx). One test shells out to `git merge-file`.
- `npm run build`: `tsc --noEmit`, then `scripts/build.mjs` builds `main.js` and `dist/harness.html`. `node scripts/build.mjs plugin|harness|mcp` builds one (`mcp` → `dist/inkweave-mcp.mjs`, the agent server; see docs/mcp.md).
- `npm run browser`: Playwright drives Chrome. It finds Chrome or Edge on Windows/macOS/Linux; set `CHROME_PATH` to override. Screenshots go to `dist/shots/`.
- `npm run obsidian`: real Obsidian desktop with `--user-data-dir` in a temp folder. The user's vault list is never touched. Takes ~40 s. Set `OBSIDIAN_PATH` to override.
- `npm run package`: pure-Node ZIP writer with CRC read-back. No `zip` binary needed.
- `npm run tablet -- status|install [vault]|watch [s]|side|shot [name]|eval file.js` (eval runs the file as an async function body in Obsidian's page and prints its return): a real Android tablet over adb. It attaches Playwright to Obsidian's WebView, and `watch` reports pen rate, input lag, frame gaps, pressure and button states while the user writes; `side` walks the user through pressing, holding and releasing the real side button, step by step, and labels the timeline. adb is from winget `Google.PlatformTools`; the script finds it without PATH. The user pairs Wireless debugging in their own terminal; pairing codes never go through chat.
- `node scripts/pen-inject.mjs` / `scripts/maths-topic.mjs`: a virtual S Pen (`adb shell uinput`) that writes the same strokes into any app, e.g. Samsung Notes for side-by-side checks. It only works while the tablet is unlocked and the target app is in front.

## Misleading spots

- **Pen contact is not `buttons & 1`.** A touch made with the side button held arrives as `button=2, buttons=2`. Track contact with pointerdown/up (`InputMachine` and the probe both do).
- **Touches within 400 ms of any pen event are treated as a palm.** Browser tests must wait before finger gestures.
- **Playwright `waitForFunction` with an async predicate does not wait** for the promise. Poll from Node (`until()` in obsidian-check.mjs).
- **The `state(page, fn)` helper in browser.mjs passes no argument to `fn`.** Use `page.evaluate(fn, arg)` when the check needs one.
- **Shell edits on Windows:** an apostrophe inside `node -e '…'` ends the quote; write the script to a file with a quoted heredoc. Some files mix CRLF and LF, which breaks exact-match edits: normalise first.
- **Auto-fix shapes (`autoShape`) leaves strokes under 60 page units alone** so letters survive. Shape tests must draw larger than that.
- **The host creates the editor before the file loads** (empty doc). The view must fit once pages arrive; `layout()` guards empty docs.
- **Enabling plugins in a fresh vault can leave Settings open** over the workspace and swallow pen input. The Obsidian check closes it.
- **`?reset` in the harness URL wipes localStorage.** Navigate without it to test persistence.
- **Obsidian shows tooltips from `aria-label`.** Removing a hovered button strands its tooltip; dispatch `mouseout` first (see `renderSelBar`).
- Routing wraps `WorkspaceLeaf.prototype.setViewState` on purpose (ARCHITECTURE decision 5). On unload it restores only if still outermost, else passes through.
- **`metadataCache.getFileCache()` is null while a just-saved file is re-indexed.** `isNotebook` falls back to a remembered set of notebook paths.
- **`TextFileView` has undocumented fields**: `dirty`, `saving`, `saveAgain`, `lastSavedData`, `data`, `isPlaintext`, `fileBeingRenamed`, `allowNoFile`. A clash crashes the view (`dirty` getter) or silently stops saving (`saving`). View fields are prefixed `iw`; the Obsidian check "overrides only the Obsidian members it means to" guards methods.
- **"Pen seen" lives in localStorage**, not data.json, because plugin data syncs to pen-less devices.
- **Browser and Obsidian checks share state between steps** (current tool, scroll position, inserted PDF pages). Select the tool and aim through `renderer.docLayout` rather than fixed offsets.
- **Tapping the active tool toggles its panel**, and an open panel covers the page. Tests press Escape (closes the panel) before drawing. Buttons are named by hidden `.iw-sr` text, not `aria-label`: find them with `getByRole("button", { name, exact: true })`.
- **`app.fileManager.renameFile` waits on Obsidian's "Update links?" dialog** unless "Automatically update internal links" is on. In automation, start it without awaiting and click "Just once".
- **Pictures paint on the paper canvas.** Changing `page.items` triggers a full render (`Renderer.setDoc`); `invalidate` alone only redraws ink.
- **PDF pages are white by design**, so a dark-theme pixel check must look at a non-PDF page.
- **Highlighter bands are inset by `capReach(style)`**: half the width for the flat tip, less for the chisel ("k"), whose ends are slanted. Measure a flat band by points ± width/2.
- **Pen samples arrive twice** (`pointerrawupdate` and `pointermove`). `bindPointer` keeps only samples newer than the last delivered time, so a move can carry `samples: []`: tools must treat that as "nothing new".
- **The demo loads pdf.js lazily** from cdnjs (3.11.174, SRI) for PDFs chosen from the device; the worker bundle goes first so pdf.js runs on the main thread (a sandboxed frame can't start a cross-origin worker). Browser checks stay offline: they insert images, not device PDFs.
- **File pickers in tests**: start `page.waitForEvent("filechooser")` before clicking "Image from this device", then `setFiles` with a buffer. Works in Obsidian (Electron) too.
- **The PDF text layer loads on highlighter pen-down** (`textOn`). Browser checks call `canvas.textOn(i)` first, because CDP strokes finish faster than the load.
- **The pages panel's "Pages"/"Contents" are `role="tab"`**, so `getByRole("button", { name: "Pages" })` still means the toolbar button.
- **Panel names differ from their buttons.** The Lasso card is "Selection mode", ⋮ › Page template opens "Page template", Insert › New page opens "New page", and pen and highlighter cards have no visible title (the dialog's `aria-label` still names them). Find cards by `.iw-panel` and controls by role.
- **Icon paths carry markers** (`icons.ts`): `*` solid, `#` tool ink (`--tool-ink`), `~` dashed, `!` cut line. A new path that starts with one of these characters by accident changes its look.
- **Obsidian styles every `<button>`** (background, shadow; on tablets `.is-tablet button:not(.clickable-icon)` adds 4px 20px padding). Desktop never shows it. `styles.css` resets those three once; button rules below 0,2,1 must set `--iw-b-pad`, `--iw-b-bg`, `--iw-b-shadow` instead of the properties. The Obsidian check adds `is-tablet` to catch leaks.
- **Obsidian also fixes every button's height** (`--input-height`, 44px on tablets). A button holding something tall (thumbnails) needs `height: auto`, or its content spills over its neighbours and swallows their taps. `.iw-btn` sets `min-width`, which removes flexbox's content floor: put such buttons in rows with `flex-shrink: 0`.
- **Tablet input from adb**: `input stylus tap|swipe` for taps and lines, `input stylus motionevent DOWN|MOVE|UP x y` (in one `adb shell` string) for loops such as a lasso. Coordinates are device pixels: CSS px × `devicePixelRatio` (1.75). adb pressure is fixed, so pressure needs a human.
- **Samsung's side button** opens Air command while hovering (`air_cmd_with_pen_button=1`) and never reaches Obsidian until the user turns that off. The floating pencil at the edge is Air command's icon, not ours.
- **On the tablet, Obsidian must be in front** or its WebView DevTools socket stops answering (Android pauses background apps). `tablet.mjs` brings it forward. Its page URL is `http://localhost/`; find it by `app.vault`.
- **Two "More options" buttons** in a notebook view: Obsidian's ⋮ and Inkweave's. Scope Playwright lookups to `getByRole("toolbar", { name: "Ink tools" })`.
- **Two toolbars.** Pen tools are `role="toolbar"` "Ink tools"; Reading mode, Insert, Pages, Full screen, Guide and More options are in "Page tools" (`.iw-pagebar`), a separate bar above it. Both bars sit in `.iw-work`; dock rules target `.iw-editor[data-dock] > .iw-work`.
- **"Change style" names two buttons**: the A tool in the strip and the selection bar's action. Scope to "Ink tools" or "Selection".
- **Item and stroke ids are 4–24 chars `[a-z0-9]`.** A test fixture id like `m1` fails the parser.
- **Maths items are `Item`s whose `src` starts with `$`** (`isMath`, `mathTex`). They are drawn by the DOM `MathLayer` (`src/engine/maths.ts`), synced from `Renderer.onPaint`, never by the canvas: `paintPictures` skips them (thumbnails draw the LaTeX as text) and no picture loader may see a `$` src. A lasso *tap* selects one; a drag on an unselected one starts a new lasso.
- **Adding a page glides** (~460 ms, `glideToPage`). Wait for `.iw-counter` to read "N / N" rather than checking the view at once.
- **The demo typesets maths with KaTeX 0.19.1** from cdnjs (SRI pinned in `src/harness.ts`); offline it shows the LaTeX as text. The browser check prints which one it saw.
- **Spline smoothing changes open strokes.** With Auto-fix on, a smooth open curve comes back as a fitted spline (24+ points, same ends), so shape tests count "smoothed" separately from "freehand".
- **`dist/` is scratch** (builds, shots, tablet backups); keep reference images under `docs/`.
- **Fills are pen `a`**: their points are a region outline (holes bridged in), made only by a highlighter tap. `HAND_PENS` excludes `fill` from pickers, prefs and the MCP enum; `restyle` gives a fill only its colour.
- **The highlighter setting is `highlightMode`** (auto/straight/free); `highlightStraight` is only read to migrate.
- **Palette pages are one sideways scroll strip**: swatches on other pages are scrolled out of view (the Obsidian cover check skips them).
- **Settings saves are debounced 400 ms** (`main.ts`), flushed on unload. Read prefs from memory, not data.json, right after a change.
- **The status corner (`.iw-info`) is moved into `.iw-work`**, not left in the toolbar, so a floating toolbar does not carry it.
- **Shape corpus seeds depend on each case's index.** Append new cases at the end, or every later case is re-sampled.
- `npm run tablet -- button` probes the side button with the virtual pen; `pen-inject` strokes take `button: "hover" | "touching"` and `hover: true`.
- **Android Chromium swallows a stroke made with the side button held** (pressed in the air, then touch): Obsidian's WebView turns it into a text-selection drag and the page gets no pointer, touch or mouse events, then one `contextmenu` after the lift (at (0, 0) on the workspace when nothing selectable is under the pen). A quick press sends nothing; a press after the nib is down gives a normal stroke with no button bit. The real S Pen also sends no hover. Inkweave's answer is the **text catch** (`button-drag.ts`): an invisible selectable layer `.iw-pen-catch` whose selection caret is replayed as an eraser stroke (pointer id −2), ended by that menu, a pointerdown or 1.2 s idle. Menus in the air no longer arm anything. Browser checks drive it with `caretRangeFromPoint` + `setBaseAndExtent`; the adb pen with `button: "hover"`.
- **The virtual adb pen never hovers in the WebView** (no pointerover until touch-down) **and never sets the button bit** in `buttons`. A side-button *tap* can only be tested with the real S Pen, or with CDP hover events in browser.mjs.
- **Samsung's `air_cmd_with_pen_button` was set to 0 on the test tablet (2026-12-15)**, with the user's go-ahead, so the side button reaches Obsidian. Revert: `adb shell settings put system air_cmd_with_pen_button 1`.
- **The side button setting is `barrel`: hold (default) / tap / none.** `barrelMode()` reads 0.12's `both` and older `eraser` as hold. In tap mode a tap is counted from hover buttons, an air press, or `contextmenu` (only if nothing else counted it).
- **The test tablet's own settings carry over between rounds.** 0.12 QA left `barrel: "tap"` in its data.json, so the user saw the tap toggle, not hold. After testing a non-default mode on the tablet, put it back through the UI (More options) and check `app.plugins.plugins.inkweave.settings`.
- **There is no Add page or Page settings button** (0.13): add with Page tools › Insert › "New page" (the gallery), restyle with More options › "Page template". The gallery reopens on the last tab used, so a test that wants papers clicks the "Basic" `role="tab"` first, then `.iw-panel .iw-card.is-active` for "same again".
- **The desktop Obsidian check runs 1.8.9; the tablet runs 1.15.** 1.15's app.css lifts every slider thumb (`position: relative; top: var(--slider-thumb-y)`) and has mobile drawers that float over the view. Neither shows on desktop: browser.mjs injects the 1.15 thumb rule, and the drawer padding (`watchDrawers` in view.ts) is checked on the tablet.
- **Choice rows (`.iw-row.iw-choice`) wrap.** Five options (Toolbar dock) don't fit a 310 px card beside the label; the browser check fails if any choice button leaves its card.
- **Reading mode** (`InputMachine.reading`) turns pen and mouse into touch (pan); fingers never draw. Browser tests must aim inside the viewport: a pen-down off screen sends nothing.
- **`swipeScroll` handles the mouse only.** Pens and fingers scroll the palette and colour strips natively; Android ends a pen drag with `pointercancel` at clientX ≈ 0, which once made the strip jump backwards.
- **Paper colour goes through `pageColours(theme, tint)`** (paper-colour.ts) everywhere it is painted; a tint is a name or `#rrggbb`.
- **Two-stroke arrows merge in the pen tool's `end()`** (Auto-fix on, previous stroke within 4 s, either order) via `mergeArrowHead`.
- **Page actions are in each thumbnail's ⋮ menu** (0.13.1): click `Page N options`, then the `menuitem` ("Move page N up", "Duplicate page N", "Delete page N", "Bookmark page N") in `role="menu"` "Page N". Only bookmarked pages have a ribbon (`.iw-mark`, "Bookmark on page N: title"); a tap removes it.
- **Edit `styles.css` by exact old text, not by start and end markers.** One feature's rules are spread out (thumbnails near the middle, the 0.13 bookmark block near the end); a start-to-marker cut once deleted 1,250 lines, the text catch's rules with them, and the catch then grew to 2^25 px and crashed Chrome.
- **Gallery chips are `.iw-chips .iw-chip`**: plain `.iw-chip` is the quick bar's. Panel buttons need `.iw-panel` in the selector to beat Obsidian's `button:not(.clickable-icon)` colour.
- **Playwright role names match substrings**: "Section" also finds "Subsection". Use `exact: true`.
- **Escape is heard on the editor element only.** A redraw that removes the focused button drops focus to `<body>`; the gallery puts focus back (`settle`). Do the same in any panel that rebuilds itself.
- **User templates** are one-page notebooks in the vault folder `Inkweave templates` (localStorage `inkweave-harness-templates` in the demo, cleared by `?reset`). The Obsidian check undoes the template it applies, because later steps sample page 1's paper.
- **Contents edits** are an `inkweave-contents` fenced block after the pages: `+` own entries (page id), `=` marks on PDF entries keyed by `tocKey`. 0.11 readers refuse it and the new papers (read-only).
- **Recognition API keys** live in SecretStorage (Obsidian ≥ 1.11.4, feature-detected; ids `inkweave-anthropic-key`, `inkweave-key-<provider>`) or localStorage. Never in `data.json`. To text defaults to Google's keyless handwriting endpoint; browser checks stub it with `page.route` so they stay offline.
- **Never press back (or any key) in Samsung Notes.** It holds the user's real library; only the test note "Title" may be used, and if a library screen appears, stop.

## Rules of the code

- `src/core` must not touch the DOM; `src/engine` must not import `obsidian`.
- Core operations return the same object on a no-op. Strokes are immutable; caches rely on identity.
- The format parser is strict. Never make it skip unknown lines: that would lose data on the next save.
- Changing the codec changes the file format: keep a reader for old lines and add a test.
- `minAppVersion` 1.6.6 comes from `fileManager.trashFile`. Check `@since` in `obsidian.d.ts` before using newer APIs.

## Status (2026-12-15)

Branch `v1` holds 0.5 to 0.13.1, uncommitted until the user asks: the rebuild, Samsung Notes parity, the textbook work, the Insert menu and device files, 0.9.0 shapes and Auto-fix (measured against Samsung Notes in `docs/samsung-notes-comparison-2026-12-15.md`), then 0.10.0: page bar, add-page glide, nib glyphs on the tool buttons, laser beam, Change style tool, spline-smoothed graph curves, more maths shapes, typeset maths on pages (Place on page, MathJax/KaTeX), and the MCP server (`place_math` included). 0.11.0 adds region fill (highlighter tap), highlighter Lines modes, swipeable palette and colour picker, repeat duplicate, draggable bars, parabola fitting for graphs, and the animated Guide. 0.12.0 adds the side-button tap (eraser and back), the template gallery with My templates (import, save), nine new papers, an editable contents list (own entries, pin, hide, fold), and Samsung's page-bar order with Full screen. 0.13.0 makes the side button hold-to-erase as in Samsung Notes (tap is a choice), one Insert button for pages, reading mode, Edit toolbar (drag), bookmarks on thumbnails, any paper colour (codec: hex tint), sine and two-stroke arrows, keyless To text plus Anthropic/OpenAI-compatible/Gemini for LaTeX, and refit when a sidebar or mobile drawer opens. 0.13.1 catches the button-held stroke through a text selection (Android sends no pointer events for it), and moves page actions into a ⋮ per thumbnail with a removable bookmark ribbon. Not yet: a real S Pen hold and hover tap on the tablet, and the redraw on the tablet. PLAN-v1.md tracks progress; `docs/research-notability-maths-ai-2026-12-15.md` and `docs/research-note-apps-2026-12-14.md` rank what to build next; `docs/device-feedback-2026-12-14.md` lists the user's requests (Samsung Notes as reference).
