# Inkweave

Write an equation in Obsidian, circle it and connect it to another note. This early prototype gives each Markdown note one fixed writing area. All ink stays in the vault.

## Install in a test vault

1. Extract the plugin ZIP into the vault's hidden `.obsidian/plugins/` directory. Check that `.obsidian/plugins/inkweave/` directly contains `main.js`, `manifest.json` and `styles.css`. To build from source, use the commands below and copy those three files into that folder.
2. Restart Obsidian. In Settings → Community plugins, enable community plugins and switch on Inkweave.
3. Open a Markdown note and run **Inkweave: Write or edit ink** from the command palette or use the pen icon. Use a pen or mouse. Finger input on the canvas is ignored.

## Try the round trip

1. Create **Power rule** and **Calculus practice**. In Calculus practice open Inkweave and write a derivative. Try Undo (Ctrl/Cmd+Z), then write again.
2. Choose **Lasso** and circle the equation. Any stroke with a sampled point inside the loop is selected. Choose **Link note** and pick Power rule. Choose **Equation 1** to highlight the linked strokes again.
3. Choose **Copy return link**, then **Save & close**. In Reading view, look below the page preview for the yellow excerpt and follow the Power rule link. Paste the copied link in Power rule for an exact jump back.
4. Check the Backlinks pane in Power rule. Open Calculus practice from it and see where Obsidian lands. If it opens only the note, try the pasted block link. Check the graph edge too.
5. Restart the vault, reopen the pad and check the ink and selection. Use **Unlink** before erasing linked strokes. Lasso and eraser can each be disabled in plugin settings.

## Storage and limits

The source note contains SVG embeds and ordinary wiki links with stable block IDs. The target note is left untouched. Keep the vault's `Inkweave/` folder with the note, including versioned JSON stroke files. Include JSON and SVG in sync and backups. Moving or copying generated embeds between notes can break the association or share ink across notes. Leave generated lines intact. Edits to other paragraphs are preserved.

Closing the pad saves changes. Save before switching apps. A crash can lose unsaved work. Writes to multiple files are separate, so a failed save may leave partial updates. Retry after resolving the error. Unlinked SVG files are retained. Undo history lasts for the current editing session.

## Development

Use Node 24 and npm.

```sh
npm ci
npm test
npm run build
```

Tests cover the model, pointer handling, previews, Markdown and simulated vault operations. Real Obsidian navigation, mobile layout, S Pen pressure, eraser events, palm rejection, latency and battery use still need device checks. See [the project brief](BRIEF.md) for the roadmap. No license has been chosen yet.
