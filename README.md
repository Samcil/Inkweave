# Inkweave

Write with a stylus in a regular Obsidian Markdown note. Version 0.5.0 is a tablet prototype for Obsidian 1.8.7 or later. The default **Write** action reads separated printed letters and digits offline. You can review the result before it changes the note. Text and links continue working with the plugin disabled.

## Write in the editor

1. Open an ordinary note in Editing view. Put the cursor where the text belongs. Tap **Write** at the lower right or run **Inkweave → Handwriting to text**. From Reading view, Write switches the note to Editing. If the cursor falls inside note properties, the plugin moves insertion to the end.
2. Print a short phrase with gaps between letters. Leave a larger space between words. Lift the pen and drag vertically with one finger to continue lower down, including on an empty note. You can drag the toolbar by the six dots on its left. Tap **Tour** for a walkthrough. Tap an active tool again or choose **Options** for its settings.
3. Pause briefly. Check the proposed text at the bottom. Tap immediately after a letter to see alternatives, or edit the field directly with your keyboard. A manual correction stays tied to the original strokes even if you write more. Tap **↻** to replace the correction with a fresh reading of the current selection or all pen strokes.
4. Choose **Insert text** to insert ordinary Markdown at the cursor. Or choose **Link note** and pick an existing note. For example, linking “derivatives” to Power rule inserts `[[Power rule|derivatives]]`. This creates the connection for Obsidian's graph and backlinks. You can also enter a new `[[Note title]]`, a tag or a formula such as `$y=x^3$` in the field and tap **Insert text**.
5. Keep writing at the new cursor or tap **Done** to return to normal editing. Use Obsidian's editing, deletion and undo for inserted words. The eraser and palette Undo operate on draft strokes. After insertion, the accepted strokes are removed from the draft. No image or ink file is required to read, search or edit those words.

**Ink draft** pauses recognition. Lasso a word, then tap **Convert to text** to review that selection. Without a selection, all pen strokes are read. Marker strokes remain in the draft. Use the eraser or Lasso → Delete for marks you no longer need. Only the text is inserted. Colours, line widths and spatial arrangements stay in the draft while you work.

**Done** keeps unfinished writing and corrections on this device. Reopen **Write** in the same note to resume. Local drafts use the note path and follow file renames while Inkweave is running. They do not sync. Insert important work before renaming folders, switching devices or removing the plugin. A concurrent text change blocks insertion. Tap Done, check the note, place the cursor and reopen Write.

### Recognition limits

The small offline classifier covers A–Z, a–z and digits. Layout rules group separated print into words and lines and handle simple signs such as +, − and =. Joined handwriting, fractions, superscripts, diagrams and automatic conversion of equations to LaTeX are unreliable or unsupported. Review each result. For connected handwriting, you can use the handwriting panel of a supported keyboard in the review field or the regular editor. Inkweave cannot access Samsung Notes' internal recognition engine.

On 2,480 isolated letters and digits from 20 held-out writers, the first choice matched exactly 75.93% of the time. The correct answer appeared among the first three 94.23% of the time. This experiment did not test complete words, maths, or a Samsung tablet. See [training, attribution and measurements](THIRD_PARTY.md).

### Layout and drawing

Change just the background from the note menu or **Change note layout** command. Choose Default, Dots, Ruled or Grid. This updates the note's `cssclasses` property while preserving unrelated classes.

To deliberately save a picture with editable strokes, use **Insert an ink drawing as an SVG at cursor** in the command palette. This is the previous Ink tool with a separate compact toolbar. Existing SVG snippets still work. Place the cursor at an embed and run **Edit ink at cursor**. The command keeps previous files available for undo and other embeds. To keep a whole page of drawings with ink links, use the optional drawing sheets described below.

## Try the test vault

Extract **Inkweave-Test-0.5.0.zip** into a fresh folder. In Obsidian, open **Inkweave Test 0.5.0** as a vault. Enable community plugins for this test vault and check that Inkweave is switched on.

1. Open **Start here** to try the normal text editor. Then open **Calculus practice** in Reading view. Write directly on the dotted paper. Lift the pen away and drag vertically with a finger to scroll.
2. Try the side button with **Pen** selected. Hold the button, touch down and erase the middle of a line. Look below the sheet for **Button held · Eraser**. Release and keep writing. A hover circle by itself does not confirm that Obsidian received the button event.
3. Wait for **Saved**, then open **Calculus.canvas**. The board has two regular Markdown file cards connected by an edge. Zoom in and select **Calculus practice**. Where Obsidian renders interactive blocks, you can write on the card. If the host only selects or moves the card, open its note in Reading view. The board background has no freehand tool in Obsidian’s public API.

## Optional drawing sheets

For a full sheet, use the **Add a drawing sheet** command. This adds one writing area at the end of the note. If the note already has an Inkweave preview on its own line, the command wraps that preview in an `inkweave` code block and keeps the same ink. Switch to Reading view if the source is visible. In Live Preview move the cursor outside the block. On subsequent visits write directly in the block. **Add page** appends another independent sheet at the end of the same note. Use Paper → Default to let the note background show through. Earlier pages keep their paper.

To put that note on an existing Obsidian Canvas, use Canvas’s **Add note from vault** control. Choose the note and resize the card to fit. Use a note card for shared ink. Pasting an ink block into a plain text card is unsupported. Canvas controls placement, zoom and connections. Inkweave renders handwriting inside the note.

The command **Open full-screen pad for a non-inline note** keeps the older preview workflow available. Use **Add a drawing sheet** to convert later.

## Explore the tools

Tap **Tour** in the sheet toolbar. The highlighted button matches the explanation on the card. Use **Next** and **Back**, tap a toolbar icon, or choose a numbered step from the dropdown. Tap blank space on the sheet to leave. The tour leaves your ink and tool choice alone. Tap **End tour** or **Finish** to return to the sheet. Select some ink with Lasso and reopen the tour to include Link note, Duplicate, Delete and Deselect.

Outside the tour, pause a mouse or a hover-capable S Pen over a control for a quick hint. Keyboard users can focus a button with Tab, navigate the tour with the arrow keys and dismiss help with Escape. If Android does not send pen hover events, use the Tour button and tap the controls instead.

## Upgrade an existing vault

Back up the vault first. Close Obsidian, extract the plugin ZIP, then copy `main.js`, `manifest.json`, `styles.css` and `THIRD_PARTY.md` from its `inkweave` folder into `.obsidian/plugins/inkweave/` in your vault. Enable hidden files in your file manager if necessary. Leave `data.json`, your notes and the vault's top-level `Inkweave/` folder in place. Restart Obsidian and enable Inkweave under Settings → Community plugins. The new reader accepts version 0.1 ink. Earlier plugin builds cannot display the new styles faithfully.

## Draw and edit on sheets

- Tap an active tool again or use the sliders icon for options. Choose Brush for pressure-sensitive ink or Fineliner for constant width. Watch the stroke sample while dragging a slider. Use the dock icon to move the toolbar above or below the page. Change colour, width or highlighter opacity. Pin up to four favourite styles across both tools.
- Hold the S Pen side button while the tip touches the page to erase temporarily. Release it to resume the previous tool. This depends on the device forwarding pointer events. If the button opens a system menu or has no effect, select **Eraser**. Choose Area for partial cuts, Whole stroke for complete strokes, or filter to highlights only. Finger strokes are ignored.
- Select **Lasso**, then tap one stroke or circle several. Tap Lasso again for Rectangle or Include partial strokes. Full containment is the default. Drag inside the selection to move, pull the round handle to resize, or duplicate, delete or link the selection. Unlink before erasing or deleting linked strokes. Duplicates are independent.
- Pen and Highlighter snap large, closed triangles and boxes by default. Switch off **Snap closed shapes** for freehand work. Choose **Shape** to sketch a line, rectangle, triangle, circle or ellipse. Auto keeps uncertain gestures freehand. Choose a specific shape or arrow to drag between two points.
- Change paper from the book icon. Use the arrows to undo or redo. Full-screen keyboard shortcuts include Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. Optional tools can be hidden in plugin settings.
- Inline ink autosaves after a pause. **Save** checks the vault, confirms with **Ink saved** and keeps the note open. In full screen **Save** closes the pad. Closing it normally also saves. Save before switching apps. A crash can lose unsaved work. Undo history lasts up to 80 edits in the current session.

## Link an equation

1. In Calculus practice, lasso the handwritten answer. Tap **Link note** and select Power rule or another existing note.
2. Tap the chain icon to review linked equations. Choose an equation to select it or **Copy return link** to copy a precise block jump.
3. Save, open the highlighted excerpt's note link and check the native Backlinks pane. Paste the copied block link into the target if you want a direct jump. Inkweave leaves the target note untouched.
4. Restart the vault, open Calculus practice and verify the strokes and their links.

Keep the vault's `Inkweave/` directory of JSON and SVG files in backups and sync. Native links and equation excerpts work without the plugin. An inline block displays its source when Inkweave is off. To show a static SVG instead, remove just the opening and closing code fences around its preview embed. Keep the embed itself. Obsidian may treat the preview inside a code block as an unlinked attachment. Keep generated embed and link lines intact. Copying them to other notes can share ink across notes. Unlinked SVGs are retained. Writes are atomic per file only. A failed save attempts to restore existing files without overwriting concurrent changes. Orphan files can remain after interruption. If saving a sheet fails when the last view closes, Inkweave tries to preserve the local page and link targets in `Inkweave/Recovery-….json`. A forced close of a text-editor draft also attempts this backup if local storage fails. Recovery files are manual backups. There is no automatic merge or restore. Keep both versions until reviewed.

## Development

Use Node 24 and npm. The plugin runs on Obsidian's JavaScript host with no additional runtime dependencies.

```sh
npm ci
npm test
npm run build
npm run browser
npm run bench
npm run package
```

The browser test uses a local Chromium executable at `/usr/bin/chromium` or `CHROME_PATH`. Packaging requires zip and unzip. The test vault ZIP includes a fresh configuration and example notes. Never extract the test vault over an existing vault.

The Chromium check exercises the compiled plugin with simulated Obsidian APIs. Interactive rendering in real Canvas cards, Android pen events, palm rejection, battery use, native backlinks and Obsidian's mobile theme still require device checks. See [QA](QA.md), [architecture and measurements](ARCHITECTURE.md) and [the brief](BRIEF.md). License choice remains open.
