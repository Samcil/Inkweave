# Inkweave

Handwrite equations in Obsidian, edit individual strokes and link selected ink to another note. Version 0.3 is a tablet prototype. It uses one 1200 × 800 writing area per Markdown note. Ink stays in the vault.

## Try the test vault

Extract **Inkweave-Test-0.3.0.zip** into a fresh folder. In Obsidian, open **Inkweave Test 0.3.0** as a vault. Enable community plugins for this test vault and check that Inkweave is switched on.

1. Open **Calculus practice** in Reading view. Write directly on the dotted paper. Use the margins to scroll the note.
2. Try the side button with **Pen** selected. Hold the button, touch down and erase the middle of a line. Look below the sheet for **Button held · Eraser**. Release and keep writing. A hover circle by itself does not confirm that Obsidian received the button event.
3. Wait for **Saved**, then open **Calculus.canvas**. The board has two regular Markdown file cards connected by an edge. Zoom in and select **Calculus practice**. Where Obsidian renders interactive blocks, you can write on the card. If the host only selects or moves the card, open its note in Reading view. The board background has no freehand tool in Obsidian’s public API.

## Write in your own note

In a Markdown note, tap **Write here** at the lower right or use the command by that name. This adds one writing area at the end of the note. If the note already has an Inkweave preview on its own line, the command wraps that preview in an `inkweave` code block and keeps the same ink. Switch to Reading view if the source is visible. In Live Preview move the cursor outside the block. On subsequent visits write directly in the block.

To put that note on an existing Obsidian Canvas, use Canvas’s **Add note from vault** control. Choose the note and resize the card to fit. Use a note card for shared ink. Pasting an ink block into a plain text card is unsupported. Canvas controls placement, zoom and connections. Inkweave renders handwriting inside the note.

The command **Open full-screen pad for a non-inline note** keeps the older preview workflow available. Use **Write here** to convert later.

## Explore the tools

Tap **Tour** above the paper. The highlighted button matches the explanation on the card. Use **Next** and **Back**, or tap a toolbar icon to jump to it. The tour leaves your ink and tool choice alone. Tap **End tour** or **Finish** to return to the sheet. Select some ink with Lasso and reopen the tour to include Link note, Duplicate, Delete and Deselect.

Outside the tour, pause a mouse or a hover-capable S Pen over a control for a quick hint. Keyboard users can focus a button with Tab, navigate the tour with the arrow keys and dismiss help with Escape. If Android does not send pen hover events, use the Tour button and tap the controls instead.

## Upgrade an existing vault

Back up the vault first. Close Obsidian, extract the plugin ZIP, then copy just `main.js`, `manifest.json` and `styles.css` from its `inkweave` folder into `.obsidian/plugins/inkweave/` in your vault. Enable hidden files in your file manager if necessary. Leave `data.json`, your notes and the vault's top-level `Inkweave/` folder in place. Restart Obsidian and enable Inkweave under Settings → Community plugins. The new reader accepts version 0.1 ink. Earlier plugin builds cannot display the new styles faithfully.

## Write and edit

- Tap an active tool again or use the sliders icon for options. Choose pressure-sensitive or uniform ink. Change colour, width or highlighter opacity. Pin up to four favourite styles across both tools.
- Hold the S Pen side button while the tip touches the page to erase temporarily. Release it to resume the previous tool. This depends on the device forwarding pointer events. If the button opens a system menu or has no effect, select **Eraser**. Choose Area for partial cuts, Whole stroke for complete strokes, or filter to highlights only. Finger strokes are ignored.
- Select **Lasso**, then tap one stroke or circle several. Drag inside the selection to move, pull the round handle to resize, or duplicate, delete or link the selection. Unlink before erasing or deleting linked strokes. Duplicates are independent.
- Choose **Shape** to sketch a line, rectangle, triangle, circle or ellipse. Auto keeps uncertain gestures freehand. Choose a specific shape or arrow to drag between two points.
- Change paper from the book icon. Use the arrows to undo or redo. Full-screen keyboard shortcuts include Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. Optional tools can be hidden in plugin settings.
- Inline ink autosaves after a pause. **Save** writes immediately and keeps the note open. In full screen **Save** closes the pad. Closing it normally also saves. Save before switching apps. A crash can lose unsaved work. Undo history lasts up to 80 edits in the current session.

## Link an equation

1. In Calculus practice, lasso the handwritten answer. Tap **Link note** and select Power rule or another existing note.
2. Tap the chain icon to review linked equations. Choose an equation to select it or **Copy return link** to copy a precise block jump.
3. Save, open the highlighted excerpt's note link and check the native Backlinks pane. Paste the copied block link into the target if you want a direct jump. Inkweave leaves the target note untouched.
4. Restart the vault, open Calculus practice and verify the strokes and their links.

Keep the vault's `Inkweave/` directory of JSON and SVG files in backups and sync. Native links and equation excerpts work without the plugin. An inline block displays its source when Inkweave is off. To show a static SVG instead, remove just the opening and closing code fences around its preview embed. Keep the embed itself. Obsidian may treat the preview inside a code block as an unlinked attachment. Keep generated embed and link lines intact. Copying them to other notes can share ink across notes. Unlinked SVGs are retained. Writes are atomic per file only. A failed save attempts to restore existing files without overwriting concurrent changes. Orphan files can remain after interruption.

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

The Chromium check exercises the compiled plugin with simulated Obsidian APIs. Interactive rendering in real Canvas cards, Android pen events, palm rejection, battery use, native backlinks and Obsidian's mobile theme still require device checks. See [architecture and measurements](ARCHITECTURE.md) and [the brief](BRIEF.md). License choice remains open.
