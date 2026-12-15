# Inkweave MCP server

`node dist/inkweave-mcp.mjs <vault-folder>` runs a stdio [MCP](https://modelcontextprotocol.io) server that reads and writes Inkweave notebooks in that folder. Build it with `npm run build` or `node scripts/build.mjs mcp`. The file is self-contained (SDK, fonts and core bundled), so it runs with plain Node 22 and no `node_modules`.

## Tools

Pages are numbered from 1. Positions and sizes are page units: a page is 1000 × 1414 (A4), ruled lines are 40 apart and start at y = 120, and the ruled margin is at x = 80.

| Tool | What it does |
| --- | --- |
| `list_notebooks` | Notebook files in the vault (frontmatter `inkweave: notebook`): path, page count, last modified. Skips `.obsidian`, `.trash`, `.git`. |
| `read_notebook(path)` | The note's Markdown (recognised text and LaTeX live there) and, per page: paper, tint, size, stroke count, ink bounds, pictures (link and rectangle), typeset maths (`maths`: LaTeX and rectangle) and linked ink regions with their targets. |
| `render_page(path, page, scale?, area?)` | A PNG of the page (MCP image content). `area` {x, y, w, h} zooms in. Pictures are drawn as placeholder boxes, typeset maths as a plain frame (its LaTeX is in `read_notebook`). |
| `write_handwriting(path, page, text, x?, y?, size?, color?, pen?, width?)` | Text in a handwriting font, wrapped at the right margin; `\n` starts a line. Returns the ink bounds and a suggested `next` position. |
| `write_math(path, page, latex, x?, y?, size?, color?, pen?, width?)` | LaTeX maths written by hand (see below). Reports unknown commands, which are written out by name. |
| `place_math(path, page, latex, x?, y?, size?)` | Typeset maths on the page, stored as LaTeX and shown like the note's own $$…$$ (MathJax in Obsidian). Use it for neat results, `write_math` for a handwritten look. Refuses LaTeX containing `$`. |
| `draw_shape(path, page, kind, x, y, w, h, color?, pen?, width?)` | `line`, `arrow`, `double_arrow` (from (x, y) to (x + w, y + h)); `rectangle`, `square`, `circle`, `ellipse`, `triangle`, `right_triangle`, `diamond`, `pentagon`, `hexagon`, `star` (filling the box). One stroke each. |
| `create_notebook(path, paper?)` | A new notebook with one blank page. Never overwrites. |
| `add_page(path, paper?, after?)` | A blank page at the end, or after page `after` (0 = first). |
| `append_markdown(path, markdown)` | Markdown appended to the note's text, above the handwriting data. |

Without `x`/`y`, writing goes at the left margin under the lowest ink on the page. Size is the cap height (default 22 for text, 24 for maths). Ink defaults to the ballpoint in `auto` colour (black that follows the theme). Writing that would leave the page is refused with the bounds it would have had, so the agent can move it, shrink it or add a page.

### LaTeX subset

`\frac` (and `\dfrac`, `\tfrac`), `^`, `_`, `\sqrt[n]{}`, `\sum` `\prod` `\int` `\iint` `\oint` with limits, `\lim` `\max` `\min` `\sup` `\inf` with limits underneath, `\sin` `\log` and other function names, all Greek letters, `\cdot` `\times` `\div` `\pm` `\mp` `\le` `\ge` `\ne` `\equiv` `\approx` `\sim` `\propto` `\in` `\to` `\infty` `\partial` `\nabla` `\forall` `\exists` `\therefore`, `\left( \right)` with `( [ \{ |` and `.`, `\binom`, `matrix`/`pmatrix`/`bmatrix`/`vmatrix`/`cases`/`aligned` environments, `\text{}`, `\mathrm{}`, `\operatorname{}`, accents (`\vec \hat \bar \tilde \dot \overline \underline`), spacing (`\, \; \quad \qquad`) and `\\` for new lines. Font-style commands (`\mathbf`, `\mathbb`, …) write their argument plainly. Parsing is lenient: unbalanced braces are closed, and unknown commands are written as their names rather than failing.

## Safety

- Paths resolve inside the vault folder only: `..`, absolute paths and symlinks that lead outside are refused, and so is anything that is not a `.md` file with `inkweave: notebook` frontmatter.
- Every write parses the file with the plugin's strict parser, changes it with the core functions, serialises it, checks that the result reads back with the same pages and strokes, and writes a temp file that is renamed over the original. A file that does not parse is reported to the agent and left byte for byte.
- If the file changes on disk between the read and the write (Obsidian saving), the change is redone on the new text. Writes to one file from parallel tool calls are queued.
- Obsidian reloads a notebook that changes on disk; if the open view has unsaved strokes, it merges them with the agent's (ARCHITECTURE decision 8).

## Layout

| File | Role |
| --- | --- |
| `src/core/compose.ts` | Hershey handwriting box model (text, fractions, scripts, roots, big operators, fences, matrices) and `writeBox`, which turns a box into core strokes via `makeStroke`. DOM- and Node-free; fonts are passed in. |
| `src/core/latex.ts` | The LaTeX subset → boxes. |
| `src/mcp/raster.ts` | Software rasteriser: fills the same perfect-freehand outlines as the canvas (nonzero rule, 5 sub-scanlines, exact span coverage). |
| `src/mcp/png.ts` | PNG encoder on `node:zlib`. |
| `src/mcp/vault.ts` | Path checks, listing, atomic read-change-write. The only file-system code. |
| `src/mcp/tools.ts` | What each tool does, as plain functions (tested directly and through the SDK). |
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
