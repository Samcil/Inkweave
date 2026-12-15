# Inkweave 0.6 architecture

The pen edits ordinary Markdown notes. Obsidian indexes only Markdown, so anything that should join the graph (links, block IDs, preview embeds) is written as Markdown text. Stroke data is hidden in a `%%` comment in the same file.

## Layers

```
src/host/    Obsidian only: view, routing, commands, settings, link picker, SVG preview files,
             vault pictures (pdf.js), Claude recognition
   │ callbacks (pickLink, openLink, copyBlockLink, onChange, recognize, insertText,
   │            loadPicture, pickPicture, pickPdf)
src/engine/  DOM, no Obsidian: input state machine, renderer, tools, toolbar, panels,
             pages sidebar, picture cache, probe
   │ pure functions
src/core/    No DOM: types, codec, file format, page operations, history, spatial index,
             lasso/eraser geometry, shape fitting, stroke outlines, SVG export
```

`src/harness.ts` mounts the engine in a plain page (browser tests, tablet demo). Only `src/host` imports `obsidian`.

| Module | Responsibility |
| --- | --- |
| core/types | Immutable `Doc → Page → Stroke/Region/Item`. A4 pages, 1000 × 1414 units. `Item` is a picture (image or PDF page) |
| core/codec | One stroke per line: id, pen, colour, width, start time, base64url varint deltas (0.1 unit, 1/255 pressure, ms). Pen field `f`, `b`, `p`, `c`, `m`, `h`, `k` (chisel), `a` (a region fill, 0.11: its points are the region's outline), optional `d`/`o` (dashed/dotted) and `@nn` (opacity %) |
| core/format | Parse and serialise the notebook Markdown. Strict: unknown lines are an error, never dropped |
| core/notebook | Pure page edits. Same object returned on a no-op. Regions follow erase fragments. Selection ids may name strokes or pictures |
| core/edit | 0.6 edits: erase all, rotate, restyle, clipboard, page duplicate/move, straighten, highlighter fit, place picture, import PDF |
| core/recognize | Prompt and clean-up for handwriting → text or LaTeX. No network |
| core/history | Snapshot undo (shared structure, so cheap). A snapshot is the pages and the note's text together |
| core/note-text | The note's Markdown as pieces (positions in the text), so editing one leaves every other character alone |
| core/spatial | Uniform 128-unit grid keyed by ink footprint |
| core/outline, svg | perfect-freehand outlines shared by canvas and SVG |
| engine/input | `InputMachine`: pointer events → actions. `bindPointer` is the thin DOM adapter |
| engine/renderer | Paper, dry, overlay and wet canvases |
| engine/note-panel | The note's text above the pages: tap a piece to edit it. The canvas owns the text (for undo); the host saves it through `onNote` and pushes file changes in with `setNote` |
| engine/pen-helper | Connects to the optional pen helper on the tablet (`scripts/pen-helper.sh`), which sees a button-held stroke to its end when Android hides it from the page. `core/pen-stream` parses and rotates its reports |
| engine/tools | `Tool` interface. Pen/highlighter (hold to snap, straighten, fit to text), eraser, lasso (move, resize, rotate), laser |
| engine/toolbar, ui, pages | Samsung-style tool panels, tips, docking; page thumbnails |
| engine/pictures | Picture cache: the host loads, the renderer only draws what is ready |
| engine/ink-canvas | Composition root. One gesture = one undo step; cancel restores the snapshot |
| host/view | `TextFileView`. Obsidian handles reading, debounced saving and external reloads |
| host/main | Routes notebook files to the view; commands; theme changes |
| host/pictures | Vault file pickers; images via `getResourcePath`, PDF pages via `loadPdfJs` |
| host/recognizer | `@anthropic-ai/sdk` over `requestUrl`; key in SecretStorage or local storage |

## Decisions

1. **Line per stroke instead of an operation log.** Different-page edits merge with plain Git. Same-page edits touch adjacent lines, which plain Git marks as a conflict. A union merge keeps both sides: added ink wins, so an erase on one device can return. `tests/v1/core.test.ts` runs `git merge-file` to check both behaviours. The parser keeps the later copy of a duplicated stroke line and warns.
2. **Byte-identical re-saves.** Decoded stroke lines are cached by object identity, so opening and saving changes nothing. This avoids spurious sync diffs. Checked in the Obsidian run.
3. **Link lines are the source of truth for targets; the data block is the source of truth for which strokes.** Obsidian rewrites `[[...]]` on rename and Inkweave picks the new text up. A deleted link line removes that link.
4. **Previews are real SVG attachments** beside the link, so `![[Notebook#^iw-x]]` embeds show ink everywhere Obsidian renders images. They are written about 1.2 s after an edit, and only when the ink signature changed. The result is applied only if the document did not change meanwhile.
5. **Routing wraps `WorkspaceLeaf.setViewState`.** Switching view types on `file-open` would drop the navigation state Obsidian passes in the same call, such as a backlink match or a `#^block` subpath, and jumping to the exact excerpt needs it. The Kanban and Excalidraw plugins use the same wrapper. It is restored on unload. The view handles `subpath`, `line` and backlink `match` offsets.
6. **Contact is tracked by pointerdown/pointerup, not by `buttons & 1`.** Chrome reports a touch made with the side button held as `button=2, buttons=2` with no tip bit. The side button also fires `contextmenu`, which the stage suppresses.
7. **Wet ink uses a `desynchronized` 2D context** with `getPredictedEvents` drawn but never stored. Chrome on Windows grants it; the probe reports whether the tablet WebView does.
8. **External changes merge.** The view keeps the document and text it last read or wrote. If the file changes on disk while there are unsaved strokes, `mergeDocs` replays local additions, deletions and edits (matched by page, stroke and region id) on top of the disk version, then saves. Its own write echoing back is ignored by comparing text. A change that arrives mid-stroke waits until the stroke ends, and saves are held meanwhile so the merge base does not move. Mid-gesture saves write the document as it was before the gesture.
   Limits: fragments do not record where they came from in the file, so a link made on one device to a stroke the other device partly erased is dropped; when both devices erase the same stroke, both erasures can come back; a page we deleted takes the other device's new ink on it with it. Undo history is cleared on every external reload.
9. **Adaptive pan/zoom.** If the last full render took over 12 ms, the paper and dry canvases are moved with a CSS transform during the gesture and redrawn 140 ms after it stops.
10. **Format 0.6 adds lines, never changes old ones.** Old stroke lines read exactly as before; the new pen codes, `@opacity`, the page tint word and picture lines are only written when used, so a 0.5 notebook re-saves byte for byte. A 0.5 reader rejects the new lines (strict parser) and opens the file read-only, which is safer than dropping them.
11. **Pictures are linked, not embedded.** A visible `- attachment [[file#page=N]] ^iw-id` line names the file, so Obsidian's rename updater, backlinks and unused-attachment checks see it (the Obsidian check renames a PDF and watches the notebook follow). The hidden block holds only geometry: `! id x y w h [locked]`. As with region links, deleting the visible line deletes the picture. PDF pages are pictures with `locked`, which the lasso skips. Pictures paint on the paper canvas, so changing them triggers a full repaint.
12. **Recognition: To text is free; maths uses the person's own AI provider.** To text sends the selected strokes (coordinates grouped into lines, `inkLines`) to Google's handwriting input endpoint, which needs no key and allows CORS, so it works in the demo too; the request and reply are pure functions in `src/core/handwriting.ts`. It is unofficial, so settings can route To text to the AI provider instead. LaTeX (and To text, if chosen) goes to Anthropic (the SDK, pinned at 1.20.0, `claude-opus-5-5`, effort `low`, server-side refusal fallback), any OpenAI-compatible `/chat/completions` (key optional, so a local Ollama works) or Gemini `generateContent`; request and reply shapes are pure (`src/core/providers.ts`), and all of them run over Obsidian's `requestUrl`, which avoids CORS. Only Anthropic has a default model: the others' model names change too often to pin, so the person types one. Keys never go in `data.json`, because plugin data syncs. Results are Markdown in the person's own text, so search sees them.

13. **Tool chrome is dark in every theme.** The strip, cards, tooltips and selection bar share `--iw-chrome*` variables instead of the theme's, as Samsung Notes does, so ink colours look the same in light and dark. The page itself keeps the theme's colours. Controls keep accessible names in hidden text, so the checks find them by role.
14. **Textbook text is a layer, not part of the notebook.** `VaultPictures.text` reads a PDF page's text runs and link annotations with Obsidian's pdf.js and returns them in page fractions; `placeLayer` maps them through the page item's rectangle. Nothing about it is saved: highlights are ordinary highlighter strokes, and a quote is plain Markdown appended to the note. Runs are split into words by Helvetica glyph widths, a close-enough estimate that avoids measuring each PDF font. A highlighter swipe only snaps when its path is not much longer than its reach, so circling a figure stays freehand.
15. **The side button works as in Samsung Notes: hold to erase until the pen lifts.** While the button is held the toolbar shows the eraser; a touch erases; letting go of the button mid-stroke keeps erasing until the nib lifts, then the tool comes back (a stroke never changes kind halfway, which also avoids stray dots). Contact is tracked by pointerdown/up (decision 6), the button from `buttons` bit 2. Android's WebView sometimes reports the button only as `contextmenu`: in the air that arms the eraser for the next touch (1.5 s), and during a pen stroke it turns the rest of that stroke into an erase. **Tap to switch** (0.12's toggle) is kept as a choice, counted from three signals: the hover bit going on and off with no contact within 600 ms, an air press (button-2 `pointerdown`, no tip bit, pressure 0), or `contextmenu` when neither saw anything. Settings: hold (default), tap, off; 0.12's `both` and `eraser` read as hold.
16. **Templates are one-page notebooks.** A template is a `Page`, so the parser, renderer and MCP raster need nothing new. In Obsidian they live in the vault folder `Inkweave templates`, where they sync and can be opened and edited like any notebook; picture links are rewritten between the template's path and the notebook's on the way in and out. Applying one keeps the page's ink and size, replaces an earlier template background, and puts the template's own ink beneath, scaled. Paper geometry is one pure function (`src/core/paper.ts`) shared by the canvas, the thumbnails, the gallery previews and the MCP raster.
17. **Contents edits never touch the PDF.** A PDF entry is keyed by a hash of file, page, title and depth (`tocKey`); a mark line (`= key flags [title]`) pins, hides or renames it. The person's own entries (`+ id pageId depth flags title`) point at a page id, so they follow the page when pages move. A PDF entry whose key no longer matches (the PDF changed) loses its mark and shows as the PDF has it.
18. **A paper colour is a name or any `#rrggbb`.** The page header's tint token accepts `[a-z]+` (the old named tints) or a hex code; `isTint` validates both, so the parser stays strict and 0.12 readers open such a notebook read-only. One pure function, `pageColours(theme, tint)`, gives the paper and the automatic ink colour for every painter (canvas, thumbnails, gallery, MCP raster): in a dark theme a custom colour is blended 22% towards the dark paper, and "auto" ink flips per page by luminance, so black ink stays readable on navy paper.
19. **Which tools the strip shows is two lists: order and hidden.** `toolOrder` (every bar item, in order) and `hiddenTools` are both kept, so a tool put away and brought back returns where it was. `arrangeTool` (pure, in `prefs.ts`) moves one item to a zone and index; the pen can never be hidden. The Edit toolbar's trays are its only caller, by tap, keys or drag.
20. **The view makes room for Obsidian mobile's floating drawers.** Unpinned drawers overlay the view, so a page under one is half hidden. The view watches `.workspace-drawer` (class and style changes, and workspace resize), pads itself by the width an open drawer covers (`coveredSides`, pure, in `viewport.ts`), and the editor's ResizeObserver refits the page (`refit` keeps the zoom relative to fit-width and the top-centre point). A drawer covering more than half the view is a phone's full-screen sheet and is ignored. Desktop sidebars and pinned drawers already resize the view and cover nothing.

## Measurements

`npm run bench` on a page of 500 strokes × 50 samples. Windows x64, Node 22. Tablet CPUs are slower, so re-measure on the device.

| Operation | p50 ms | p95 ms |
| --- | ---: | ---: |
| Append stroke at pen-up | 0.008 | 0.014 |
| Live erase, per pointer move | 0.299 | 0.492 |
| Lasso select, 100-point loop | 1.15 | 1.73 |
| Move 40 selected strokes | 0.11 | 0.38 |
| Serialise notebook (cached lines) | 0.15 | 0.39 |
| Parse and validate notebook | 2.73 | 5.24 |
| Region SVG, 40 strokes | 4.56 | 9.30 |

Measured 2026-12-14 for 0.6; single runs vary by about ±50% on this laptop.

The page stores as 146 KiB of Markdown. The 0.4 format needed about 2.3 MB of JSON and SVG, and its save took about 38 ms on the main thread.

## Extending

- **New tool**: implement `Tool` (`begin/move/end/cancel`) in `engine/tools.ts`, then add it to `ToolName`, the toolbar and the `tools` map in `ink-canvas.ts`. Tools change the page live through `ToolHost.updatePage`. The controller records undo.
- **New stroke property** (for example tilt): add a field to the codec payload. That is a format change: bump the codec, keep the reader for old lines.
- **Audio, other recognisers**: keep them outside the pointer path. Recognition is one `recognize(png, kind)` callback, so another provider is a host change only. Store results as Markdown in the user's text, so search and the graph see them.
- **New picture source** (clipboard image, camera): save the file to the vault, then `placePicture`. The engine only ever sees link text.
