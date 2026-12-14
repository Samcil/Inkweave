# Inkweave

Write by hand in an ordinary Obsidian note. Inkweave 0.4 is a tablet prototype for Obsidian 1.8.7 or later. You can keep editable strokes at the cursor, use your keyboard to enter handwritten text, or add larger sheets with drawing and linking tools.

## Start in the regular text editor

1. Open a Markdown note in **Editing view**. Live Preview displays the handwriting in the note. Source mode shows the Markdown embed.
2. Place the cursor between words or on a blank line. Tap **Ink** at the lower right, write with the pen and tap **Insert ink**. The handwriting is cropped and inserted at the original cursor, regardless of where you drew it. Continue typing. Obsidian and your theme control text wrapping and image placement.
3. To change those strokes, place the cursor immediately after the embed. Run **Inkweave → Edit ink at cursor**. Erasing all strokes and inserting removes that embed. Older SVG files are kept so another note or an Undo can still use them.
4. For editable words, tap **Handwriting to text**. This focuses the normal editor. Choose **Handwriting** from your keyboard's toolbar or More menu and write in its panel. Availability depends on the installed keyboard and language. Switching with unsaved ink inserts it as ink first. Existing ink and formulas are never automatically transcribed.
5. To change only the note background, open the note menu or command palette and select **Change note layout**. Choose Default, Dots, Ruled or Grid. This uses Obsidian's `cssclasses` property and preserves unrelated classes. Default removes the plugin's layout classes. The command works even without ink.

**Ink** uses the latest pen and eraser settings from the sheet tools. The sheet's Highlights only filter is ignored here. A draft is saved locally after a short pause and on Close. To resume, open Ink again in the same note, or edit the same embed again. Drafts are tied to this device and note path. Insert before renaming, syncing or leaving. A conflicting text change prevents insertion. Close Ink, place the cursor again and resume.

## Try the test vault

Extract **Inkweave-Test-0.4.0.zip** into a fresh folder. In Obsidian, open **Inkweave Test 0.4.0** as a vault. Enable community plugins for this test vault and check that Inkweave is switched on.

1. Open **Start here** to try the normal text editor. Then open **Calculus practice** in Reading view. Write directly on the dotted paper. Lift the pen away and drag vertically with a finger to scroll.
2. Try the side button with **Pen** selected. Hold the button, touch down and erase the middle of a line. Look below the sheet for **Button held · Eraser**. Release and keep writing. A hover circle by itself does not confirm that Obsidian received the button event.
3. Wait for **Saved**, then open **Calculus.canvas**. The board has two regular Markdown file cards connected by an edge. Zoom in and select **Calculus practice**. Where Obsidian renders interactive blocks, you can write on the card. If the host only selects or moves the card, open its note in Reading view. The board background has no freehand tool in Obsidian’s public API.

## Write in your own note

For a full sheet, use **Write here** in Reading view or run that command. This adds one writing area at the end of the note. If the note already has an Inkweave preview on its own line, the command wraps that preview in an `inkweave` code block and keeps the same ink. Switch to Reading view if the source is visible. In Live Preview move the cursor outside the block. On subsequent visits write directly in the block. **Add page** appends another independent sheet at the end of the same note. Use Paper → Default to let the note background show through. Earlier pages keep their paper.

To put that note on an existing Obsidian Canvas, use Canvas’s **Add note from vault** control. Choose the note and resize the card to fit. Use a note card for shared ink. Pasting an ink block into a plain text card is unsupported. Canvas controls placement, zoom and connections. Inkweave renders handwriting inside the note.

The command **Open full-screen pad for a non-inline note** keeps the older preview workflow available. Use **Write here** to convert later.

## Explore the tools

Tap **Tour** in the sheet toolbar. The highlighted button matches the explanation on the card. Use **Next** and **Back**, tap a toolbar icon, or choose a numbered step from the dropdown. Tap blank space on the sheet to leave. The tour leaves your ink and tool choice alone. Tap **End tour** or **Finish** to return to the sheet. Select some ink with Lasso and reopen the tour to include Link note, Duplicate, Delete and Deselect.

Outside the tour, pause a mouse or a hover-capable S Pen over a control for a quick hint. Keyboard users can focus a button with Tab, navigate the tour with the arrow keys and dismiss help with Escape. If Android does not send pen hover events, use the Tour button and tap the controls instead.

## Upgrade an existing vault

Back up the vault first. Close Obsidian, extract the plugin ZIP, then copy just `main.js`, `manifest.json` and `styles.css` from its `inkweave` folder into `.obsidian/plugins/inkweave/` in your vault. Enable hidden files in your file manager if necessary. Leave `data.json`, your notes and the vault's top-level `Inkweave/` folder in place. Restart Obsidian and enable Inkweave under Settings → Community plugins. The new reader accepts version 0.1 ink. Earlier plugin builds cannot display the new styles faithfully.

## Write and edit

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
