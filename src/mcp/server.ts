// The MCP surface: tool names, input schemas and descriptions, mapped onto
// the handlers beside it (tools, ink, pages, notes). Every result is JSON
// text (plus a picture for render_page and view_picture); every refusal or
// parse failure comes back as isError.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DASHES, HAND_PENS, PAPERS } from "../core/types";
import * as inkTools from "./ink";
import * as notes from "./notes";
import * as pages from "./pages";
import * as tools from "./tools";
import type { Vault } from "./vault";

export const VERSION = "0.13.2";

const json = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    return { isError: true, content: [{ type: "text", text: (e as Error).message }] };
  }
}

const INSTRUCTIONS = `Inkweave notebooks are Markdown notes with handwritten pages. These tools do what a person does with a pen, and connect the writing to the rest of the vault.

Work in this order:
1. Look. read_notebook gives the text, links, pictures and maths; render_page shows the handwriting itself. At the default scale of 1, a pixel in the picture is a page unit, so positions can be read straight off it.
2. Aim. find_ink gives exact bounds of each word or figure. Pass those bounds as an area to erase_ink, move_ink, style_ink, highlight or link_ink.
3. Change one thing at a time, then render_page again to check it. undo takes back your last change to a file.

Handwriting you read can be added to the note's text with append_markdown, so search finds it. To connect ideas, search_vault for a note that already exists before making a new one; then link_ink (the ink itself becomes the link) or write [[Note name]] in the text.
Leave the person's own ink alone unless they asked you to change it: write beside it, in another colour.`;

const path = z.string().describe('Vault-relative path of the notebook, e.g. "Maths/Calculus.md".');
const notePath = z.string().describe('Vault-relative path of the note, e.g. "Maths/Chain rule.md" (.md may be left off).');
const page = z.number().int().min(1).describe("Page number, from 1.");
const paper = z.enum(PAPERS as [string, ...string[]]).describe("Paper pattern.");
const pen = z.enum(HAND_PENS as [string, ...string[]]);
const dash = z.enum(DASHES as [string, ...string[]]).optional().describe("Line style (default solid).");
const ink = {
  color: z.string().optional().describe('Ink colour: "auto" (black, follows the theme; default) or "#rrggbb".'),
  pen: pen.optional().describe("Pen type (default ballpoint)."),
  width: z.number().positive().max(200).optional().describe("Pen width in page units (default scales with size)."),
};
const place = {
  x: z.number().optional().describe("Left edge in page units (default: the left margin, 80)."),
  y: z.number().optional().describe("Top edge in page units (default: just below the lowest ink on the page)."),
};
const rect = z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() });
const pick = {
  area: rect.optional().describe("Everything wholly inside this box, as a rectangle lasso would pick it (bounds from find_ink work as they are)."),
  ids: z.array(z.string()).optional().describe("Instead of area: ids of links, pictures or maths from read_notebook."),
};
const point = z.array(z.number()).length(2);
const UNITS = "Pages are 1000 × 1414 units (A4); ruled lines are 40 units apart.";

export function createServer(vault: Vault, { readOnly = false }: { readOnly?: boolean } = {}): McpServer {
  const server = new McpServer({ name: "inkweave", version: VERSION }, { instructions: INSTRUCTIONS });
  const read = { readOnlyHint: true, openWorldHint: false };
  const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
  /** Removes or overwrites something the person may have made (undo can take it back). */
  const destroy = { ...write, destructiveHint: true };

  // --- looking -------------------------------------------------------------------

  server.registerTool(
    "list_notebooks",
    { title: "List notebooks", description: "List the Inkweave notebooks in the vault: path, page count and last modified time.", annotations: read },
    () => run(async () => json(await tools.listNotebooks(vault))),
  );

  server.registerTool(
    "read_notebook",
    {
      title: "Read a notebook",
      description:
        "Describe a notebook without images: its Markdown text (which holds recognised handwriting as text or LaTeX), its bookmarks and, per page, " +
        `the paper, size, stroke count, ink bounds, pictures, typeset maths and linked ink regions, with ids. ${UNITS}`,
      inputSchema: { path },
      annotations: read,
    },
    ({ path }) => run(async () => json(await tools.readNotebook(vault, path))),
  );

  server.registerTool(
    "render_page",
    {
      title: "Render a page",
      description:
        "Render a page as a PNG image to see the handwriting. Pictures and typeset maths appear as grey boxes, and the reply says what each one is (see a picture with view_picture). " +
        "Pass an area (page units) to zoom in on part of the page.",
      inputSchema: {
        path,
        page,
        scale: z.number().positive().max(4).optional().describe("Pixels per page unit (default 1 for a whole page)."),
        area: rect.optional().describe("Part of the page to render, in page units."),
      },
      annotations: read,
    },
    ({ path, page, scale, area }) =>
      run(async () => {
        const r = await tools.renderPage(vault, path, page, { scale, area });
        return {
          content: [
            { type: "image", data: r.png.toString("base64"), mimeType: "image/png" },
            { type: "text", text: `Page ${page} of ${path}: ${r.width} × ${r.height} px at ${r.scale} px per page unit.${r.boxes.length ? `\nGrey boxes: ${r.boxes.join("; ")}.` : ""}` },
          ],
        };
      }),
  );

  server.registerTool(
    "find_ink",
    {
      title: "Find ink",
      description: `The exact bounds of each word, figure and highlight on a page, in reading order, with colours and links. Pass a group's bounds as an area to act on it. ${UNITS}`,
      inputSchema: { path, page, area: rect.optional().describe("Only groups touching this box.") },
      annotations: read,
    },
    ({ path, page, area }) => run(async () => json(await inkTools.findInk(vault, path, page, area))),
  );

  server.registerTool(
    "view_picture",
    {
      title: "View a picture",
      description: "See an image file from the vault (PNG, JPEG, GIF or WebP), such as a picture placed on a page: pass the src read_notebook gives.",
      inputSchema: { file: z.string().describe("The image's path or link text.") },
      annotations: read,
    },
    ({ file }) =>
      run(async () => {
        const r = await inkTools.viewPicture(vault, file);
        return { content: [{ type: "image", data: r.data.toString("base64"), mimeType: r.mime }, { type: "text", text: r.path }] };
      }),
  );

  server.registerTool(
    "search_vault",
    {
      title: "Search the vault",
      description: "Find notes and notebooks containing every word (in the name or text), or a #tag, best match first, with matching lines. Handwriting is found only where its text was added to the note.",
      inputSchema: { query: z.string().min(1).describe('Words and tags, e.g. "chain rule #maths".'), limit: z.number().int().min(1).max(100).optional().describe("Most results (default 20).") },
      annotations: read,
    },
    ({ query, limit }) => run(async () => json(await notes.searchVault(vault, query, limit))),
  );

  server.registerTool(
    "read_note",
    {
      title: "Read a note",
      description: "The Markdown of any note in the vault. For a notebook, its text and ink links without the handwriting data.",
      inputSchema: { path: notePath },
      annotations: read,
    },
    ({ path }) => run(async () => json(await notes.readNote(vault, path))),
  );

  server.registerTool(
    "note_links",
    {
      title: "Follow links",
      description: "A note's place in the graph: its tags, the notes it links to, links to notes that do not exist yet, and its backlinks. ink marks links made by handwriting.",
      inputSchema: { path: notePath },
      annotations: read,
    },
    ({ path }) => run(async () => json(await notes.noteLinks(vault, path))),
  );

  if (readOnly) return server;

  // --- writing on a page -----------------------------------------------------------

  server.registerTool(
    "write_handwriting",
    {
      title: "Write text by hand",
      description:
        "Append handwritten strokes that spell the text, in a handwriting font, wrapping at the right margin. " +
        `"\\n" starts a new line. (x, y) is the top-left of the first line. ${UNITS} ` +
        "Returns the ink bounds and a suggested position for the next line. Refuses writing that would run off the page.",
      inputSchema: { path, page, text: z.string().min(1), ...place, size: z.number().min(4).max(200).optional().describe("Cap height in page units (default 22)."), ...ink },
      annotations: write,
    },
    ({ path, page, text, ...o }) => run(async () => json(await tools.writeHandwriting(vault, path, page, text, o as tools.Placement))),
  );

  server.registerTool(
    "write_math",
    {
      title: "Write maths by hand",
      description:
        "Handwrite LaTeX maths (no $ needed): \\frac, ^ and _, \\sqrt[n]{}, \\sum \\int \\prod \\lim with limits, Greek letters, " +
        "\\cdot \\pm \\times \\le \\ge \\ne \\approx \\infty \\partial \\nabla \\to, \\left( \\right), matrices and cases, \\text{}, accents, and \\\\ for new lines. " +
        `Unknown commands are written as their names. (x, y) is the top-left. ${UNITS}`,
      inputSchema: { path, page, latex: z.string().min(1), ...place, size: z.number().min(4).max(200).optional().describe("Cap height in page units (default 24)."), ...ink },
      annotations: write,
    },
    ({ path, page, latex, ...o }) => run(async () => json(await tools.writeMath(vault, path, page, latex, o as tools.Placement))),
  );

  server.registerTool(
    "place_math",
    {
      title: "Place typeset maths",
      description:
        "Put typeset maths (LaTeX, no $ needed) on a page, rendered like the note's own $$…$$ (MathJax in Obsidian). " +
        "Use it for neat results; use write_math when it should look handwritten. Several lines are joined into one. " +
        `(x, y) is the top-left. ${UNITS}`,
      inputSchema: { path, page, latex: z.string().min(1), ...place, size: z.number().min(4).max(200).optional().describe("Text size in page units (default 24).") },
      annotations: write,
    },
    ({ path, page, latex, x, y, size }) => run(async () => json(await tools.placeMath(vault, path, page, latex, { x, y, size }))),
  );

  server.registerTool(
    "draw_shape",
    {
      title: "Draw a shape",
      description:
        "Draw a clean shape as one stroke. Closed shapes fill the box (x, y, w, h); line and arrow run from (x, y) to (x + w, y + h), " +
        `so w and h may be negative for them. ${UNITS}`,
      inputSchema: { path, page, kind: z.enum(tools.SHAPES), x: z.number(), y: z.number(), w: z.number(), h: z.number(), ...ink, dash },
      annotations: write,
    },
    ({ path, page, kind, x, y, w, h, ...o }) => run(async () => json(await tools.drawShape(vault, path, page, kind, x, y, w, h, o as never))),
  );

  server.registerTool(
    "draw_strokes",
    {
      title: "Draw freely",
      description:
        "Draw any figure as pen strokes: a graph's curve, a diagram, an annotation mark. Each stroke is a list of [x, y] points in the order the pen visits them; " +
        `smooth puts a curve through them (about one point per 40 units is enough), otherwise they are joined by straight lines. ${UNITS}`,
      inputSchema: {
        path,
        page,
        strokes: z.array(z.array(point).min(1).max(2000)).min(1).max(200).describe("One list of [x, y] points per stroke."),
        smooth: z.boolean().optional().describe("A smooth curve through the points (default false)."),
        ...ink,
        dash,
      },
      annotations: write,
    },
    ({ path, page, strokes, ...o }) => run(async () => json(await inkTools.drawStrokes(vault, path, page, strokes, o as never))),
  );

  server.registerTool(
    "highlight",
    {
      title: "Highlight",
      description: "Lay a highlighter band over an area, beneath the ink, as one swipe over a line of writing. Call it once per line; find_ink gives the bounds.",
      inputSchema: {
        path,
        page,
        area: rect.describe("The band, in page units."),
        color: z.string().optional().describe('"#rrggbb" (default yellow, #ffd43b).'),
        pen: z.enum(["highlighter", "chisel"]).optional().describe("Flat tip (default) or slanted chisel tip."),
      },
      annotations: write,
    },
    ({ path, page, area, color, pen }) => run(async () => json(await inkTools.highlight(vault, path, page, area, { color, pen }))),
  );

  server.registerTool(
    "fill_area",
    {
      title: "Shade a closed shape",
      description: "Shade the closed region around a point, up to the ink that encloses it: a circle, a box, the part of a diagram between lines. Refuses when the region is open.",
      inputSchema: { path, page, x: z.number(), y: z.number(), color: z.string().optional().describe('"#rrggbb" (default yellow, #ffd43b).') },
      annotations: write,
    },
    ({ path, page, x, y, color }) => run(async () => json(await inkTools.fillArea(vault, path, page, x, y, color))),
  );

  server.registerTool(
    "place_picture",
    {
      title: "Place a picture",
      description: "Put an image from the vault on a page, beneath the ink, at its own proportions. (x, y) is the top-left; the default is below what is already there.",
      inputSchema: { path, page, file: z.string().describe("The image's path or link text."), ...place, w: z.number().positive().optional().describe("Width in page units (default its own, up to 600).") },
      annotations: write,
    },
    ({ path, page, file, x, y, w }) => run(async () => json(await inkTools.placePicture(vault, path, page, file, { x, y, w }))),
  );

  // --- changing what is on a page ----------------------------------------------------

  server.registerTool(
    "erase_ink",
    {
      title: "Erase",
      description:
        "Erase part of a page: everything wholly inside an area, whatever an eraser rubbed along a path touches (cutting strokes where it passes), or all the handwriting. " +
        "highlights_only leaves the writing under a highlight.",
      inputSchema: {
        path,
        page,
        ...pick,
        along: z.array(point).min(1).max(2000).optional().describe("Rub along these [x, y] points instead."),
        radius: z.number().positive().max(200).optional().describe("The eraser's radius for along (default 12)."),
        all: z.boolean().optional().describe("Erase all handwriting on the page (pictures and PDF pages stay)."),
        highlights_only: z.boolean().optional().describe("Only highlights and shading."),
      },
      annotations: destroy,
    },
    ({ path, page, ...o }) => run(async () => json(await inkTools.eraseInk(vault, path, page, o))),
  );

  server.registerTool(
    "move_ink",
    {
      title: "Move, resize, turn or copy",
      description: "Move ink, pictures and maths on a page or to another page, resize them from their top-left corner, turn ink about its centre, or copy them. Links go along with their ink.",
      inputSchema: {
        path,
        page,
        ...pick,
        dx: z.number().optional().describe("Units to the right."),
        dy: z.number().optional().describe("Units down."),
        scale: z.number().positive().optional().describe("1 is the same size, 2 twice as large."),
        rotate: z.number().optional().describe("Degrees clockwise (ink only)."),
        copy: z.boolean().optional().describe("Leave the original and move a copy."),
        to_page: z.number().int().min(1).optional().describe("Put it on this page instead, at the same position plus dx, dy."),
      },
      annotations: write,
    },
    ({ path, page, ...o }) => run(async () => json(await inkTools.moveInk(vault, path, page, o))),
  );

  server.registerTool(
    "style_ink",
    {
      title: "Change how ink looks",
      description: "Give ink another colour, pen, width or line style. Highlights take only the colour when a pen is chosen.",
      inputSchema: { path, page, ...pick, color: ink.color, pen: pen.optional().describe("Pen type."), width: z.number().positive().max(200).optional().describe("Width in page units."), dash },
      annotations: write,
    },
    ({ path, page, ...o }) => run(async () => json(await inkTools.styleInk(vault, path, page, o as never))),
  );

  server.registerTool(
    "link_ink",
    {
      title: "Link ink to a note",
      description:
        "Make handwriting a link to a note, as lasso › Link to note does: Obsidian's graph and backlinks see it, and tapping it opens the note. " +
        "A heading or alias may follow the name (Note#Heading, Note|alias).",
      inputSchema: {
        path,
        page,
        ...pick,
        target: z.string().min(1).describe('The note to open, e.g. "Chain rule" or "Maths/Chain rule".'),
        create_note: z.boolean().optional().describe("Make the note if it does not exist (at the target's path)."),
      },
      annotations: write,
    },
    ({ path, page, target, ...o }) => run(async () => json(await inkTools.linkInk(vault, path, page, target, o))),
  );

  server.registerTool(
    "remove_link",
    {
      title: "Remove an ink link",
      description: "Stop a piece of handwriting being a link. The ink stays; its preview picture goes to the vault's trash.",
      inputSchema: { path, link: z.string().describe("The link's id from read_notebook, find_ink or link_ink.") },
      annotations: destroy,
    },
    ({ path, link }) => run(async () => json(await inkTools.removeLink(vault, path, link))),
  );

  // --- pages ---------------------------------------------------------------------

  server.registerTool(
    "create_notebook",
    {
      title: "Create a notebook",
      description: "Create a new notebook (a Markdown file with one blank page). Refuses to overwrite an existing file.",
      inputSchema: { path, paper: paper.optional() },
      annotations: write,
    },
    ({ path, paper }) => run(async () => json(await tools.createNotebook(vault, path, paper as never))),
  );

  const template = z.string().optional().describe('One of the person\'s own templates, by name (the notes in "Inkweave templates").');

  server.registerTool(
    "add_page",
    {
      title: "Add a page",
      description: "Add a page, at the end or after a given page: blank, or made from one of the person's templates. The paper defaults to the previous page's.",
      inputSchema: { path, paper: paper.optional(), after: z.number().int().min(0).optional().describe("Insert after this page (0 = first). Default: at the end."), template },
      annotations: write,
    },
    ({ path, ...o }) => run(async () => json(await pages.addPage(vault, path, o as never))),
  );

  server.registerTool(
    "add_pdf_pages",
    {
      title: "Add a PDF's pages",
      description: "Add one notebook page per page of a PDF in the vault, with the PDF page as its background, to write on. The PDF itself is never changed.",
      inputSchema: {
        path,
        pdf: z.string().describe("The PDF's path or link text."),
        first: z.number().int().min(1).optional().describe("First PDF page (default 1)."),
        last: z.number().int().min(1).optional().describe("Last PDF page (default the last)."),
        after: z.number().int().min(0).optional().describe("Insert after this notebook page (0 = first). Default: at the end."),
      },
      annotations: write,
    },
    ({ path, pdf, ...o }) => run(async () => json(await pages.addPdfPages(vault, path, pdf, o))),
  );

  server.registerTool(
    "arrange_page",
    {
      title: "Move, duplicate or delete a page",
      description: "Move a page to another position, copy it after itself, or delete it with everything on it. Links stay with the original of a duplicated page.",
      inputSchema: { path, page, action: z.enum(["move", "duplicate", "delete"]), to: z.number().int().min(1).optional().describe("For move: the page number it should have.") },
      annotations: destroy,
    },
    ({ path, page, action, to }) => run(async () => json(await pages.arrangePage(vault, path, page, action, to))),
  );

  server.registerTool(
    "style_page",
    {
      title: "Change the paper",
      description: "Change the paper pattern, paper colour or template of one page, or of every page when none is given. The ink stays.",
      inputSchema: {
        path,
        page: page.optional().describe("Page number, from 1 (default: every page)."),
        paper: paper.optional(),
        tint: z.string().optional().describe('Paper colour: "#rrggbb", cream, mint, sky, rose, slate, or "none".'),
        template,
      },
      annotations: write,
    },
    ({ path, ...o }) => run(async () => json(await pages.stylePage(vault, path, o as never))),
  );

  server.registerTool(
    "bookmark_page",
    {
      title: "Bookmark a page",
      description: "Name a page in the notebook's contents list, rename its entry, or remove it.",
      inputSchema: {
        path,
        page,
        title: z.string().optional().describe('The entry\'s name (default "Page N").'),
        level: z.number().int().min(0).max(5).optional().describe("0 is a chapter (default), 1 a section, 2 a subsection."),
        remove: z.boolean().optional().describe("Take the bookmark off."),
      },
      annotations: write,
    },
    ({ path, page, ...o }) => run(async () => json(await pages.bookmarkPage(vault, path, page, o))),
  );

  // --- text and the rest of the vault --------------------------------------------------

  server.registerTool(
    "append_markdown",
    {
      title: "Append Markdown to a notebook",
      description: "Append Markdown to the notebook's text, above the handwriting data, as its own paragraph. Use it for typed notes, transcriptions, LaTeX ($$…$$), [[links]] and #tags.",
      inputSchema: { path, markdown: z.string().min(1) },
      annotations: write,
    },
    ({ path, markdown }) => run(async () => json(await tools.appendMarkdown(vault, path, markdown))),
  );

  server.registerTool(
    "write_note",
    {
      title: "Write a note",
      description: "Create an ordinary Markdown note, or add to the end of one with append. Never overwrites. Use [[Note name]] to link notes and #tag to tag them.",
      inputSchema: { path: notePath, markdown: z.string().min(1), append: z.boolean().optional().describe("Add to an existing note instead of creating one.") },
      annotations: write,
    },
    ({ path, markdown, append }) => run(async () => json(await notes.writeNote(vault, path, markdown, append))),
  );

  server.registerTool(
    "edit_text",
    {
      title: "Edit a note's text",
      description: "Replace one passage in a note or in a notebook's own text (frontmatter included). old_text must occur exactly once. Handwriting data can't be reached.",
      inputSchema: { path: notePath, old_text: z.string().min(1).describe("The passage as it is now, copied exactly."), new_text: z.string().describe("What to put in its place (empty deletes it).") },
      annotations: destroy,
    },
    ({ path, old_text, new_text }) => run(async () => json(await notes.editText(vault, path, old_text, new_text))),
  );

  server.registerTool(
    "undo",
    {
      title: "Undo",
      description: "Take back this server's last change to a note or notebook; call again to go further back. Refuses if the file has changed since, so nobody else's work is lost.",
      inputSchema: { path: notePath },
      annotations: write,
    },
    ({ path }) => run(async () => json({ undone: true, ...(await vault.undo(path)) })),
  );

  return server;
}
