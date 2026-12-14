# Inkweave

Handwrite equations in Obsidian, edit individual strokes and link selected ink to another note. Version 0.2 is a tablet prototype. It uses one 1200 × 800 writing area per Markdown note. Ink stays in the vault.

## Try the test vault

Extract the entire Inkweave-Test-0.2.1 ZIP into a fresh folder. In Obsidian, open **Inkweave Test 0.2.1** as a vault. Enable community plugins for this test vault and check that Inkweave is switched on. Open **Calculus practice** and tap **Write** at the lower right. You can also use the ribbon or the command **Inkweave: Write or edit ink**.

## Explore the tools

Tap **Write → Tour**. The highlighted button matches the explanation on the card. Use **Next** and **Back**, or tap a toolbar icon to jump to it. The tour leaves your ink and tool choice alone. Tap **End tour** or **Finish** to return to the sheet. Select some ink with Lasso and reopen the tour to include Link note, Duplicate, Delete and Deselect.

Outside the tour, pause a mouse or a hover-capable S Pen over a control for a quick hint. Keyboard users can focus a button with Tab, navigate the tour with the arrow keys and dismiss help with Escape. If Android does not send pen hover events, use the Tour button and tap the controls instead.

## Upgrade an existing vault

Back up the vault first. Close Obsidian, extract the plugin ZIP, then copy just `main.js`, `manifest.json` and `styles.css` from its `inkweave` folder into `.obsidian/plugins/inkweave/` in your vault. Enable hidden files in your file manager if necessary. Leave `data.json`, your notes and the vault's top-level `Inkweave/` folder in place. Restart Obsidian and enable Inkweave under Settings → Community plugins. The new reader accepts version 0.1 ink. Earlier plugin builds cannot display the new styles faithfully.

## Write and edit

- Tap an active tool again or use the sliders icon for options. Choose pressure-sensitive or uniform ink. Change colour, width or highlighter opacity. Pin up to four favourite styles across both tools.
- Hold the S Pen side button while the tip touches the page to erase temporarily. Release it to resume the previous tool. This depends on the device forwarding pointer events. If the button opens a system menu or has no effect, select **Eraser**. Choose Area for partial cuts, Whole stroke for complete strokes, or filter to highlights only. Finger strokes are ignored.
- Select **Lasso**, then tap one stroke or circle several. Drag inside the selection to move, pull the round handle to resize, or duplicate, delete or link the selection. Unlink before erasing or deleting linked strokes. Duplicates are independent.
- Choose **Shape** to sketch a line, rectangle, triangle, circle or ellipse. Auto keeps uncertain gestures freehand. Choose a specific shape or arrow to drag between two points.
- Change paper from the book icon. Use the arrows to undo or redo. Keyboard shortcuts include Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. Optional tools can be hidden in plugin settings.
- **Save** closes the pad and updates the note. Closing normally also saves. Save before switching apps. A crash can lose unsaved work. Undo history lasts up to 80 edits in the current session.

## Link an equation

1. In Calculus practice, lasso the handwritten answer. Tap **Link note** and select Power rule or another existing note.
2. Tap the chain icon to review linked equations. Choose an equation to select it or **Copy return link** to copy a precise block jump.
3. Save, open the highlighted excerpt's note link and check the native Backlinks pane. Paste the copied block link into the target if you want a direct jump. Inkweave leaves the target note untouched.
4. Restart the vault, open Calculus practice and tap Write again to verify the strokes and their links.

Keep the vault's `Inkweave/` directory of JSON and SVG files in backups and sync. SVG previews and native wiki links work without the plugin. Keep generated embed and link lines intact. Copying them to other notes can share ink across notes. Unlinked SVGs are retained. Writes are atomic per file only. A failed save attempts to restore existing files without overwriting concurrent changes. Orphan files can remain after interruption.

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

The Chromium check exercises the compiled plugin with simulated Obsidian APIs. Real Android pen events, palm rejection, battery use, native backlinks and Obsidian's mobile theme still require device checks. See [architecture and measurements](ARCHITECTURE.md) and [the brief](BRIEF.md). License choice remains open.
