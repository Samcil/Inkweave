# Inkweave MCP server

`node dist/inkweave-mcp.mjs <vault-folder> [--read-only]` runs a stdio [MCP](https://modelcontextprotocol.io) server that gives an AI agent the tools to do in that vault what a person does by hand: look at pages, write, draw, erase, move, link ink to notes, handle pages and PDFs, and follow the graph. Build it with `node scripts/build.mjs mcp`. The file is self-contained (SDK, fonts and core bundled), so it runs with plain Node 22 and no `node_modules`.

`--read-only` offers only the eight tools under "Looking". Use it when an agent should answer questions about your notes and change nothing.

## How an agent works with it

The server sends these instructions to the agent when it connects: look (`render_page`, where 1 pixel is 1 page unit at the default scale), aim (`find_ink` gives exact bounds), change one thing, look again, and `undo` if it is wrong. It also asks the agent to leave your ink alone unless you asked, and to look for an existing note before making one.

## Tools

Pages are numbered from 1. Positions and sizes are page units: a page is 1000 × 1414 (A4), ruled lines are 40 apart and start at y = 120, and the ruled margin is at x = 80. An `area` is `{x, y, w, h}`.

### Looking

| Tool | What it does |
| --- | --- |
| `list_notebooks` | Notebook files in the vault (frontmatter `inkweave: notebook`): path, page count, last modified. |
| `read_notebook(path)` | The note's Markdown (recognised text and LaTeX live there), its bookmarks (`contents`) and, per page: paper, tint, size, stroke count, ink bounds, pictures, typeset maths and linked ink, with ids. |
| `render_page(path, page, scale?, area?)` | A PNG of the page. `area` zooms in. Pictures, PDF pages and typeset maths are drawn as grey boxes; the reply lists what each box in view is (file, or LaTeX) and where. |
| `find_ink(path, page, area?)` | The bounds of each word, fraction, figure and highlight, in reading order, with colours and links. Strokes are grouped by closeness, not recognised: reading them is the agent's job. |
| `view_picture(file)` | An image from the vault (PNG, JPEG, GIF, WebP). |
| `search_vault(query, limit?)` | Notes containing every word (name or text) and `#tag`, best first. |
| `read_note(path)` | Any note's Markdown. A notebook comes without its stroke data. |
| `note_links(path)` | Tags, outgoing links, links to notes that don't exist, and backlinks. `ink` marks links made by handwriting. |

### Writing on a page

| Tool | What it does |
| --- | --- |
| `write_handwriting(path, page, text, x?, y?, size?, color?, pen?, width?)` | Text in a handwriting font, wrapped at the right margin; `\n` starts a line. Returns the ink bounds and a suggested `next` position. |
| `write_math(path, page, latex, x?, y?, size?, color?, pen?, width?)` | LaTeX maths written by hand (see below). Reports unknown commands, which are written out by name. |
| `place_math(path, page, latex, x?, y?, size?)` | Typeset maths on the page, stored as LaTeX and shown like the note's own $$…$$ (MathJax in Obsidian). Use it for neat results, `write_math` for a handwritten look. Refuses LaTeX containing `$`. |
| `draw_shape(path, page, kind, x, y, w, h, color?, pen?, width?, dash?)` | `line`, `arrow`, `double_arrow` (from (x, y) to (x + w, y + h)); `rectangle`, `square`, `circle`, `ellipse`, `triangle`, `right_triangle`, `diamond`, `pentagon`, `hexagon`, `star` (filling the box). One stroke each. |
| `draw_strokes(path, page, strokes, smooth?, color?, pen?, width?, dash?)` | Any figure, as lists of `[x, y]` points. `smooth` runs a curve through them. |
| `highlight(path, page, area, color?, pen?)` | One highlighter band beneath the ink. |
| `fill_area(path, page, x, y, color?)` | Shades the closed region around a point, as a highlighter tap does. Refuses an open one. |
| `place_picture(path, page, file, x?, y?, w?)` | An image from the vault, beneath the ink. |

### Changing what is there

`area` picks everything wholly inside it, like a rectangle lasso; `ids` picks links, pictures and maths that `read_notebook` listed.

| Tool | What it does |
| --- | --- |
| `erase_ink(path, page, area? / ids? / along? + radius? / all?, highlights_only?)` | Erases what an area holds, rubs along a path (cutting strokes where it passes), or clears the handwriting. |
| `move_ink(path, page, area? / ids?, dx?, dy?, scale?, rotate?, copy?, to_page?)` | Moves, resizes, turns or copies, on the page or to another. A link goes along with its ink. |
| `style_ink(path, page, area? / ids?, color?, pen?, width?, dash?)` | Changes how ink looks. |
| `link_ink(path, page, area? / ids?, target, create_note?)` | Makes ink a link to a note, as lasso › Link to note does: the graph and backlinks see it and a tap opens the note. Writes the link's preview picture where Obsidian keeps attachments. A missing note is refused unless `create_note` is set. |
| `remove_link(path, link)` | The ink stays; the preview goes to the vault's `.trash`. |
| `undo(path)` | Takes back this server's last change to a file, up to 50 deep while it runs. Refuses if the file has changed since. |

### Pages

| Tool | What it does |
| --- | --- |
| `create_notebook(path, paper?)` | A new notebook with one blank page. Never overwrites. |
| `add_page(path, paper?, after?, template?)` | A blank page or one of your templates, at the end or after page `after` (0 = first). |
| `add_pdf_pages(path, pdf, first?, last?, after?)` | One notebook page per PDF page, with the PDF behind it. The PDF itself never changes. |
| `arrange_page(path, page, action, to?)` | `move`, `duplicate` or `delete`. |
| `style_page(path, page?, paper?, tint?, template?)` | Paper pattern, colour or template, for one page or all. |
| `bookmark_page(path, page, title?, level?, remove?)` | An entry in the contents list. |

### Text

| Tool | What it does |
| --- | --- |
| `append_markdown(path, markdown)` | Adds to a notebook's text, above the handwriting data. |
| `write_note(path, markdown, append?)` | Creates an ordinary note, or adds to the end of one. Never overwrites. |
| `edit_text(path, old_text, new_text)` | Replaces one passage that occurs exactly once, in a note or a notebook's own text. |

### Left out on purpose

- **Renaming, moving and deleting files.** Obsidian updates every link when you rename; an outside program can't do that safely.
- **Seeing a PDF page's print.** The server knows its size, not its content. An agent that can open files (Claude Code, Copilot's Agent) reads the PDF itself.
- **To text and To LaTeX.** The agent reads the page image directly, and `append_markdown` or `place_math` puts down what it read.

Without `x`/`y`, writing goes at the left margin under the lowest ink on the page. Size is the cap height (default 22 for text, 24 for maths). Ink defaults to the ballpoint in `auto` colour (black that follows the theme). Writing that would leave the page is refused with the bounds it would have had, so the agent can move it, shrink it or add a page.

### LaTeX subset

`\frac` (and `\dfrac`, `\tfrac`), `^`, `_`, `\sqrt[n]{}`, `\sum` `\prod` `\int` `\iint` `\oint` with limits, `\lim` `\max` `\min` `\sup` `\inf` with limits underneath, `\sin` `\log` and other function names, all Greek letters, `\cdot` `\times` `\div` `\pm` `\mp` `\le` `\ge` `\ne` `\equiv` `\approx` `\sim` `\propto` `\in` `\to` `\infty` `\partial` `\nabla` `\forall` `\exists` `\therefore`, `\left( \right)` with `( [ \{ |` and `.`, `\binom`, `matrix`/`pmatrix`/`bmatrix`/`vmatrix`/`cases`/`aligned` environments, `\text{}`, `\mathrm{}`, `\operatorname{}`, accents (`\vec \hat \bar \tilde \dot \overline \underline`), spacing (`\, \; \quad \qquad`) and `\\` for new lines. Font-style commands (`\mathbf`, `\mathbb`, …) write their argument plainly. Parsing is lenient: unbalanced braces are closed, and unknown commands are written as their names rather than failing.

## Safety

- Paths resolve inside the vault folder only: `..`, absolute paths and symlinks that lead outside are refused, and so are folders that start with a dot (`.obsidian`, `.trash`, `.git`) and `node_modules`.
- **The agent can read every note in the vault, not only notebooks**, so whatever it reads goes to the AI model you chose. Point the server at a smaller folder if some notes should stay private.
- It writes notebooks and Markdown notes, plus the preview pictures of the links it makes. It never overwrites a file it was asked to create, and never deletes a note.
- Every write parses the file with the plugin's strict parser, changes it with the core functions, serialises it, checks that the result reads back with the same pages, strokes, links and pictures, and writes a temp file that is renamed over the original. A file that does not parse is reported to the agent and left byte for byte.
- If the file changes on disk between the read and the write (Obsidian saving), the change is redone on the new text. Writes to one file from parallel tool calls are queued.
- Obsidian reloads a notebook that changes on disk; if the open view has unsaved strokes, it merges them with the agent's (ARCHITECTURE decision 8).

## Layout

| File | Role |
| --- | --- |
| `src/core/compose.ts` | Hershey handwriting box model (text, fractions, scripts, roots, big operators, fences, matrices) and `writeBox`, which turns a box into core strokes via `makeStroke`. DOM- and Node-free; fonts are passed in. |
| `src/core/latex.ts` | The LaTeX subset → boxes. |
| `src/mcp/raster.ts` | Software rasteriser: fills the same perfect-freehand outlines as the canvas (nonzero rule, 5 sub-scanlines, exact span coverage). |
| `src/mcp/png.ts` | PNG encoder on `node:zlib`. |
| `src/mcp/vault.ts` | Path checks, listing, link lookup, atomic read-change-write and undo. The only file-system code. |
| `src/mcp/common.ts` | What the tools share: pages, styles, choosing ink, and keeping link previews in step. |
| `src/mcp/tools.ts`, `ink.ts`, `pages.ts`, `notes.ts` | What each tool does, as plain functions: reading and writing; changing ink; whole pages; notes and the graph. |
| `src/mcp/pdf.ts`, `image.ts` | Page sizes of a PDF (compressed object streams included) and sizes of images, read without a library. |
| `src/mcp/server.ts`, `main.ts` | MCP schemas and stdio entry point. |

`scripts/handwrite.mjs` is the plain-JavaScript original of `compose.ts`, kept for the tablet scripts that run without a TypeScript loader. It advances each glyph by half its Hershey width (`o` is half the advance), so its letters crowd; `compose.ts` uses the full advance.

## Check it by hand

```sh
node scripts/build.mjs mcp
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node dist/inkweave-mcp.mjs /path/to/vault
```
