# Inkweave project brief

Build an open-source Obsidian community plugin that lets someone write math naturally on a Samsung tablet with an S Pen and connect the handwriting to their vault. Inkweave is the working name.

# First working prototype

1. Open a note called Calculus practice and write an equation with the pen. Support undo and keep the original strokes editable.
2. Circle the equation with a lasso and link the selected strokes to a note such as Power rule.
3. Follow the link. From the target note’s backlinks, reopen Calculus practice and locate the highlighted equation. Close and reopen the vault to verify that both ink and links survive.
   Use a native Markdown link such as `[[Power rule]]` alongside a stable block ID. Obsidian’s graph connects notes. Inkweave maps the block to the selected strokes and handles precise navigation. Test what the native backlinks pane opens and provide a block link for the exact return jump if needed.

# Architecture and experience

Follow SOLID principles. Separate the notebook model and stroke selection from rendering, device input, storage and Obsidian integration. Keep the core independent of Obsidian. Provide small interfaces so developers can add tools and users can choose which to enable.
Keep data local, offline and portable. A proposed starting format is versioned JSON for editable strokes with an SVG preview embedded in Markdown. Preserve user edits to surrounding text. Keep storage and recognition work outside the drawing loop.
Prioritize responsive writing, battery life and palm rejection. Detect available pressure and eraser events. Verify behavior on real Samsung hardware before claiming support. Plan for Apple Pencil, touch, mouse and keyboard.

# Later modules

Support inline handwriting between paragraphs, full notebook pages and infinite canvases. Explore diagrams, highlighting, searchable handwriting, optional equation recognition to LaTeX, graphing, tags and embeds. Consider Samsung Notes, Notability, Goodnotes and OneNote as references. Review [Ink](https://github.com/daledesilva/obsidian_ink), [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) and [Quill](https://github.com/semiquant/obsidian-quill) for reuse opportunities and licensing.

# Validation

Build and test the plugin, document installation in a test vault, and distinguish automated checks from device testing. License choice is open.
