# Inkweave

Write by hand in Obsidian with a stylus, the way you would in Samsung Notes, Notability or Goodnotes, without leaving your vault.

A notebook is an ordinary Markdown note. Handwriting you link to another note becomes a real `[[link]]`, so Obsidian's graph, backlinks, search, block embeds and sync work with your ink.

> Status: 0.13.2 prototype. Every workflow below passes automated checks in Chrome and in the Obsidian 1.8.9 desktop app, and the main ones were checked on a Galaxy Tab S11 Ultra (Obsidian 1.15 for Android) with a real S Pen: writing, sideways strokes, the pages panel, lasso, Link and the graph. Holding the side button to erase matches Samsung Notes once the pen helper runs; confirmed on the tablet with a real S Pen.
>
> 0.6 notebooks use new lines (pen kinds, paper colours, pictures). Inkweave 0.5 opens such a notebook read-only rather than guess, so update every device that syncs the vault.

**See it working:** [samcil.github.io/Inkweave](https://samcil.github.io/Inkweave/) has a [tablet tutorial](https://samcil.github.io/Inkweave/tutorial/) (each tool in a short recording) and a [vault tour](https://samcil.github.io/Inkweave/tour/) (links, the graph, PDFs, tasks, flashcards and AI agents).

## Quick start

1. Install: copy `main.js`, `manifest.json` and `styles.css` from `inkweave-0.13.2.zip` (made by `npm run package`) into `<vault>/.obsidian/plugins/inkweave/`, then enable **Inkweave** under Settings → Community plugins.
2. Run **Inkweave: Open pen probe** from the command palette. Follow its steps and tap **Copy report**. It shows what your tablet actually sends: pressure, hover, and whether the side button reaches Obsidian.
3. Run **Inkweave: New notebook**, or right-click any note → **Write in this note with Inkweave**.

## Writing

| Do this | Result |
| --- | --- |
| Write with the pen | Fountain, Ballpoint, Pencil, Calligraphy or Marker; solid, dashed or dotted; any opacity |
| Hold the side button | The toolbar shows the eraser; touch the page and drag to erase. Lift the pen and your tool comes back, as in Samsung Notes |
| Let the side button go before lifting the pen | The eraser stays on: the ring says "Lift and touch to keep erasing". Lift, touch again within a second and carry on without the button. Pause for a moment and you are back to your pen. On Android, the stretch between letting go and lifting does not erase, because the system hides the pen from Obsidian until it lifts. **With the [pen helper](#the-pen-helper-android) running there is no gap**: it erases until you lift, and your tool is back at once |
| Tap the page with the side button held | Picks up the eraser and keeps it, so you can erase as long as you like without holding anything; tap again to put it down. Nothing under the tap is erased. ⋮ → **Side button** → **Off** ignores the button |
| Pause at the end of a stroke | Snaps to a line, rectangle, triangle or ellipse |
| Draw a line, then its arrowhead as a second stroke | With Auto-fix shapes on, the two become one clean arrow (either order, within 4 seconds) |
| One finger | Scroll (once a pen has been used; before that, fingers draw) |
| Two fingers | Pinch to zoom |
| Two-finger tap / three-finger tap | Undo / redo |
| Rest your palm | Ignored |
| Write lightly or firmly | Lines follow pressure. If your lines look thin, set Settings → Inkweave → **Pen pressure** to Light touch (or Off for an even width). Only new ink changes. |
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z | Undo, redo. Keys P, H, E, L, S, K pick Pen, Highlighter, Eraser, Lasso, Change style, Laser |
| Ctrl/Cmd+C, X, V | Copy, cut and paste a lasso selection, also between notebooks |
| Escape | Close the open panel, then clear the selection |
| Hover or long-press any toolbar button | A tip names it and says what it does; once one tip is showing, the next appears at once |

Tap the active tool again for its options, as in Samsung Notes:

- **Pen**: nib cards with a live preview, width, opacity, line style, palettes you swipe through sideways (Mine, Basic, Pastel, Deep, recent), a custom colour picker (saturation square, hue strip and hex code), an eyedropper that picks a colour from your ink, and favourite pen presets (star to save, long-press to remove). Optional "straighten lines" and "Hold to draw shapes" (pause at the end of a stroke and it snaps).
- **Highlighter**: two tips, as in Samsung Notes: a flat tip and a chisel tip (full width across a line of text, narrower going down, slanted ends). **Lines**: Auto (a swipe that is nearly straight becomes straight, shading stays as drawn), Always straight, or Freehand. Optionally sized to the handwriting underneath. **Tap once inside a closed shape** (a circle, half of a circle split by a line, a box cell) and the whole region fills with the highlighter colour, up to the ink, holes kept; small gaps in a hand-drawn outline are bridged. A fill erases, recolours and moves like ink.
- **Handwriting eraser**: Stroke eraser or Area eraser, size, highlighter only, and **Erase all handwriting** on this page (pictures and PDF pages stay; one undo brings it back). A ring shows the eraser while you press.
- **Lasso**: free or rectangle, include partly-circled strokes, paste. A selection can be moved, resized, rotated (handle on top, snaps to 15°), restyled in one undo step, recoloured, cut, copied, duplicated or deleted. **Duplicate repeats**: move, turn or resize the copy, tap Duplicate again, and the next copy takes the same step: a row, a grid (duplicate the row), a ring, or a nested spiral.
- **Change style** (the A): choose a pen, width, line style and colour, then swipe over handwriting, shapes or graphs to give them that look, as in Samsung Notes. Highlights take only the colour. To restyle a whole area, lasso it and tap Change style on the selection bar.
- **Laser pointer**: a red beam with a fading trail or a dot, one colour or a rainbow. Never saved.

The Pen and Highlighter buttons show the nib you chose, in its ink colour, so you can see what you are writing with before you touch the page.

The **Auto-fix shapes** button (a circle and a diamond) snaps shapes as soon as the pen lifts: lines, arrows (straight, double and curved), arcs, angles, parabolas, sine waves, circles, semicircles, sectors, ellipses, rectangles, squares, rounded boxes, triangles, diamonds, kites, parallelograms, trapezoids, pentagons, hexagons, stars and hearts. A smooth curve that is none of those (a graph of a function, an S-curve) is redrawn as a least-squares cubic spline: it stays where you drew it but loses the hand's tremor. Zigzags and anything with corners stay as written. Strokes smaller than about 12 mm are never touched, so letters and digits stay as written. Off by default. The **⋯** menu has **Lock canvas** (fingers and the wheel stop scrolling and zooming, so a resting hand never moves the page; a lock appears in the strip, tap it to unlock), and sets what the side button does, whether fingers draw, two-finger tap gestures, where the toolbar docks (top, bottom, left, right or floating) and where the page bar sits (top or bottom). It also opens **Page template** and **Edit toolbar**: drag tools between "In the toolbar" and "More tools", or tap one to move it across; drag within the toolbar tray to reorder. The pen always stays. (The same button sits at the end of the pen strip.) Or drag either bar by its dotted grip, as in Samsung Notes: let go near an edge to dock, elsewhere to float. The **?** in the page bar opens the **Guide**: short animated lessons on maths to LaTeX, handwriting to text, graphs, shapes, shading, Change style, patterns, the side button, pages and AI agents (also the command "Inkweave: Open guide"). Black ink follows the theme, so it stays readable in dark mode.

### The pen helper (Android)

In Samsung Notes you can press the side button, start erasing, let the button go and carry on until you lift the pen. A page inside Obsidian can't do that alone: once the button is let go, Android's WebView tells it nothing until the lift ([Chromium bug 40241490](https://issues.chromium.org/issues/40241490)). The pen helper is a small script that runs on the tablet, reads the pen's own driver and tells Inkweave the rest.

1. Connect the tablet to a computer with USB debugging (or Wireless debugging) on.
2. Run `npm run tablet -- pen start`. **⋯ → Side button** then says "Pen helper is on".
3. The cable can go, but leave debugging on. **The helper stops when the tablet restarts**: run the command again then. Without it, erasing works as before.

It reads the pen only, never the keyboard or the touchscreen, and only while Obsidian is in front with a notebook open. It passes on only strokes that began with the side button held, stays inside the tablet, and answers only Inkweave, which holds a random key. `npm run tablet -- pen stop` ends it and removes it.

## Pages, paper and pictures

Page tools have their own bar above the pen strip, laid out like Samsung Notes' top right, with one button per job: the page count, then **Reading mode** (book), **Insert** (+), **Pages** (list), **Full screen**, **Guide** (?) and **⋯**.

- **Reading mode** hides the pen strip; the pen and fingers scroll and zoom, nothing writes. Tap the book again to write.
- **Insert → New page** opens the template gallery: categories along the top (Basic, Study, Planning, Music, My templates), a paper colour row, and a live preview of each template. Tap one to add the page after this one or at the end; the view glides to it. The card matching the page in view is marked, so "same again" is one tap. Pulling past the last page until the ring fills also adds one like the page before.
- **Templates**: plain, dotted, lined, narrow lined, squared, Cornell notes, graph paper, graph with axes, isometric, checklist, weekly planner, storyboard and music staves.
- **Paper colour**: any colour. Swipe the colour strip (white, lemon, peach, blush, lilac, lavender, periwinkle, ice, aqua, green, grey, graphite, navy, forest, black) or tap the round colour wheel for any colour by hue, shade or hex code. In a dark theme light colours are dimmed, and ink flips to stay readable on dark paper.
- **My templates**: **Import PDF or image** makes a template from a picture or a PDF's first page; **Save this page as a template** keeps the page you're on (with its ink if you switch that on). In Obsidian they are one-page notebooks in the vault folder `Inkweave templates`, so they sync, and you can open one and write on it to change it.
- **⋮ → Page template** applies a template or a colour to **this page** or **all pages** (one tap on a colour recolours), and sets vertical or sideways scrolling. Your ink stays; a template's background goes beneath it. A PDF page keeps its PDF and only takes the paper colour.
- **Pages** opens thumbnails: tap one to jump to it. Each thumbnail has a **ribbon** in its corner, as in Samsung Notes: empty when the page has no bookmark, orange when it has. Tap it to bookmark the page (it appears in **Contents** as a chapter) or to take the bookmark off (Undo brings it back). The **⋮** menu moves the page up or down, duplicates or deletes it, and its Name and level renames a bookmark or makes it a section or subsection.
- **Full screen** hides Obsidian's tabs, header, ribbon and status bar around the notebook; tap again to bring them back.
- **Insert** (+) opens a menu like Samsung's:
  - **PDF from this device** and **Image from this device** open your file picker. In Obsidian the file is saved to your attachments folder (Settings → Files and links) and linked, so it syncs with the vault. On a tablet, **Camera** takes a photo.
  - **Voice recording** records from the microphone; Stop saves an audio file to your attachments and adds `![[Recording ….webm]]` to the note's text, where Obsidian plays it.
  - In the browser demo, device files stay in memory until you reload, and a PDF loads a pinned copy of pdf.js (3.11.174, checked by SRI hash) from cdnjs the first time.
- **Insert → Picture from vault** puts an image in the middle of the page, selected, so the lasso can move, resize or delete it. Pictures sit beneath your ink.
- **Insert → PDF pages from vault** adds one page per PDF page, drawn by Obsidian's own PDF reader, to write on. The PDF stays where it is in the vault; renaming or moving it keeps the notebook working.

## Textbooks

Insert a PDF's pages and study on them:

- **Highlight like text.** On printed text, the highlighter snaps to the words you swipe, one clean band per line, across lines in reading order. Circle a figure and it stays a freehand loop.
- **Quote in note.** After a highlight, tap **Quote in note**. The words go into the note as a quote with a link back to the page (`[[Book.pdf#page=12|Book, p. 12]]`), so search, backlinks and the graph see them.
- **Links work.** With the lasso, tap a link in the PDF: a link inside the book jumps to that page (if you inserted it), a web link opens in the browser.
- **Contents.** **Pages → Contents** lists the PDF's table of contents in the book's own order, nested chapters and sections, and marks the one you're in; tap any entry to go there. **Add** makes your own entry for the page in view (chapter, section or subsection); it sits among the PDF's entries by page. Each entry's **⋯** renames, pins (pinned entries show at the top), hides (the "N hidden" button shows them again, dimmed) and, for your own entries, indents, outdents or deletes. Chevrons fold a chapter. The PDF itself is never changed: renames, pins and hides are kept in the notebook.

## Handwriting to text

Lasso some handwriting and tap **To text** or **To LaTeX**. The selection is read, you can correct the result while the maths renders below it, and **Insert into note** adds it to the note's own Markdown, so Obsidian search finds it. For maths, **Place on page** swaps the handwriting for typeset maths in the same place (Obsidian's own MathJax; KaTeX in the browser demo). It is stored as LaTeX, moves and resizes with the lasso like a picture, and one undo brings the handwriting back. The note's text shows above the pages under **Note text**.

**Note text is part of the note**, not of a page: it is the ordinary Markdown in the file, so it stays when you close the notebook, and the eraser and lasso don't reach it. Tap a paragraph or an equation there (or its pencil) to change or delete it; **Move to page** takes an equation out of the text and typesets it on the page, where the lasso moves and resizes it. **Undo** covers the note's text as well as the ink, until the notebook is closed or its file changes outside it. To change maths already on a page, lasso it and tap **Edit**.

**To text needs no key**, as in Samsung Notes: the selected strokes (their coordinates, not a picture) go to Google's free handwriting input service (the one Google Input Tools uses), only when you tap the button. It needs an internet connection. It is an unofficial endpoint with no key or account, so Google could change it; if it stops working, switch To text to your AI provider in settings. The result says who read it.

**To LaTeX**, and To text if you prefer, use your own AI provider (Settings → Inkweave → Handwriting recognition): **Anthropic**, **OpenAI or any OpenAI-compatible service** (OpenRouter, Groq, Mistral, LM Studio, or a local Ollama with no key), or **Google Gemini**. For OpenAI-compatible and Gemini, type the model name your account offers (one that reads images). The key is kept in Obsidian's secret storage (Obsidian 1.11.4 and later) or, on older versions, in this device's local storage; never in `data.json`, which syncs. Only the selected ink, as a picture, is sent, and only when you tap the button. A paid provider bills each conversion to your account.

## Linking handwriting to your vault

1. Choose **Lasso** and circle an equation.
2. Tap **Link** and pick a note. Typing finds notes by name or alias, letters in order (`pwr` finds Power rule); existing notes come first, and **Link to new note** last.
3. The notebook now contains `- [[Power rule]] ![[… .svg]] ^iw-…`. Obsidian sees an ordinary link: it appears in the graph and in Power rule's backlinks.
4. Click that backlink, or any `[[Notebook#^iw-…]]` block link: the notebook opens and the equation flashes.
5. **Copy link** copies a block link. Paste it with `!` in front (`![[Notebook#^iw-…]]`) to embed the handwriting in another note. It renders as an image, even in Reading view, on Publish, or with the plugin turned off.

Each linked excerpt has a small SVG image saved in your attachment folder. When you remove the link it goes to Obsidian's trash.

## How your notes are stored

```markdown
---
inkweave: notebook
---
# Anything you type here stays exactly as you wrote it.
%% Inkweave: handwriting data below. Edit above this line. %%

- [[Power rule]] ![[Calculus practice iw-r1.svg]] ^iw-r1

- attachment [[Papers/worksheet.pdf#page=1]] ^iw-q7m2x0d4k1

- math $\frac{dy}{dx} = 3x^2$ ^iw-m4thq8z1

%%
```inkweave-page
page p1a2b3 plain 1000x1294 cream
! q7m2x0d4k1 0 0 1000 1294 locked
! m4thq8z1 120 300 300 90
@ r1 k3j9a8x2pq
k3j9a8x2pq f auto 2.6 m4b2k1 BQ…
```
%%
```

- **Open as Markdown** (view menu) shows this text. Edit above the Inkweave line freely. Removing a link line removes that link; removing an `attachment` line removes that picture.
- Pictures are linked, not copied: the `attachment` line is an ordinary link, so the file shows the notebook in its backlinks and Obsidian updates it when you rename the file.
- Each stroke is one line. Edits to different pages on two devices merge cleanly with Git. Edits to the same page need a union merge (`merge=union` in `.gitattributes`), which keeps both devices' ink.
- If the hidden section is damaged (a bad merge, a hand edit), the notebook opens read-only with the line number and is never overwritten. Fix the text and it becomes editable again.
- If Sync changes the file while you have unsaved strokes, Inkweave merges the two by stroke rather than discarding either.
- Contents entries you add, and your renames, pins and hides of a PDF's entries, are kept in an `inkweave-contents` block after the pages, one line each.

## Use with AI agents (MCP)

`dist/inkweave-mcp.mjs` is an [MCP](https://modelcontextprotocol.io) server that gives an AI agent (Claude Desktop, Claude Code, Copilot for Obsidian, any MCP client) the tools to do what you do by hand:

- **Look:** see a page, find each word and figure on it, search the vault, follow links and backlinks.
- **Write and draw:** handwriting, LaTeX maths by hand or typeset, shapes, curves, highlights, shading and pictures.
- **Change:** erase, move, resize, copy and restyle ink, and undo.
- **Connect:** turn ink into a link to a note, so the graph sees it, and write or edit Markdown notes.
- **Organise:** add, order, restyle and bookmark pages, use your templates, and bring in PDF pages to annotate.

It is one self-contained file; build it with `npm run build` (or `node scripts/build.mjs mcp`) and point it at your vault folder. In Claude Desktop's `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "inkweave": {
      "command": "node",
      "args": ["C:/path/to/Inkweave/dist/inkweave-mcp.mjs", "C:/path/to/your/vault"]
    }
  }
}
```

In Claude Code: `claude mcp add inkweave -- node /path/to/dist/inkweave-mcp.mjs /path/to/vault`. Obsidian reloads a notebook when the agent writes to it. Add `--read-only` at the end to let an agent look and change nothing. The server stays inside that folder, but it can read every note there, and what the agent reads goes to the model you chose. It never deletes or overwrites a note, and never writes a notebook it could not read. Tools and details: [docs/mcp.md](docs/mcp.md).

## Limits

- The side button only works if Android passes it to Obsidian. Some Samsung settings (Air Command, Air Actions) take the button first. The pen probe tells you.
- On Samsung tablets (checked on a Galaxy Tab S11 Ultra), open Settings and search **S Pen**, then **Air command**:
  - turn off **Open Air command with Pen button**, or pressing the side button while hovering opens Samsung's menu instead of reaching Obsidian (and Inkweave can't show the eraser);
  - turn off **Show Air command icon** if the floating pencil at the screen edge gets in the way (it is Samsung's, not Inkweave's).
  Also search **Block gestures with S Pen** and turn it on, so a stroke near the screen edge never triggers Android's back gesture (a plugin can't block it).
- Obsidian opens its sidebars when you swipe sideways. Inkweave keeps swipes that start on the page for itself (pen and finger), so open the sidebars from the buttons in the tab bar, or swipe outside the page.
- iPad: Apple Pencil double-tap and squeeze are not available to plugins. Use the Eraser tool, or a finger tap with fingers set to "never draw".
- On a tablet, Obsidian's sidebars are drawers that float over the note unless pinned (the pin at the drawer's foot). While one is open the page shrinks to fit beside it and fits back when it closes; tapping the page closes the drawer, as Obsidian does for every note. Pin the drawer to write with it open.
- PDF pages render at a fixed sharpness (1800 px wide); zooming far in on a PDF page looks soft.
- A 0.10 notebook with typeset maths on a page opens **read-only** in Inkweave 0.9 or older, for the same reason.
- A 0.11 notebook with a highlighter fill opens **read-only** in Inkweave 0.10 or older, for the same reason.
- A 0.12 notebook with one of the new templates (narrow lined and later in the list above) or contents entries opens **read-only** in Inkweave 0.11 or older, for the same reason.
- A 0.13 notebook with a page in a custom paper colour (a hex code) opens **read-only** in Inkweave 0.12 or older, for the same reason.
- A 0.8 notebook that uses the chisel highlighter opens **read-only** in Inkweave 0.7 or older (the parser refuses unknown pens rather than lose them). Update every device.
- Not yet built: audio synced to ink (recordings are saved, not linked to strokes), sticky notes, tables, document scan, layers, infinite canvas (pages are a fixed size; add pages instead), text boxes, pasting an image from the clipboard. Inkweave 0.4 sheets are not imported.

## Development

Node 22.6 or later.

```sh
npm ci
npm test          # unit tests (core, textbook, shape corpus, input state machine, merges via git, MCP server)
npm run build     # type-check, build main.js, dist/harness.html and dist/inkweave-mcp.mjs
npm run browser   # 24 checks in Chrome with trusted pen/touch input (CHROME_PATH to override)
npm run obsidian  # 17 checks in the real Obsidian app, isolated profile (OBSIDIAN_PATH to override)
npm run bench     # core timings on a 500-stroke page
npm run package   # plugin ZIP and test-vault ZIP, verified, no zip binary needed
```

`dist/harness.html` is a single file that runs the editor without Obsidian. Open it on a tablet to try the pen. See [ARCHITECTURE.md](ARCHITECTURE.md), [QA.md](QA.md) and [the brief](BRIEF.md). Licence: not chosen yet.
