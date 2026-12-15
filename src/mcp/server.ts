// The MCP surface: tool names, input schemas and descriptions, mapped onto
// the handlers in tools.ts. Every result is JSON text (plus a PNG for
// render_page); every refusal or parse failure comes back as isError.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { HAND_PENS, PAPERS } from "../core/types";
import * as tools from "./tools";
import type { Vault } from "./vault";

export const VERSION = "0.13.1";

const json = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    return { isError: true, content: [{ type: "text", text: (e as Error).message }] };
  }
}

const path = z.string().describe('Vault-relative path of the notebook, e.g. "Maths/Calculus.md".');
const page = z.number().int().min(1).describe("Page number, from 1.");
const paper = z.enum(PAPERS as [string, ...string[]]).describe("Paper pattern.");
const ink = {
  color: z.string().optional().describe('Ink colour: "auto" (black, follows the theme; default) or "#rrggbb".'),
  pen: z.enum(HAND_PENS as [string, ...string[]]).optional().describe("Pen type (default ballpoint)."),
  width: z.number().positive().max(200).optional().describe("Pen width in page units (default scales with size)."),
};
const place = {
  x: z.number().optional().describe("Left edge in page units (default: the left margin, 80)."),
  y: z.number().optional().describe("Top edge in page units (default: just below the lowest ink on the page)."),
};
const UNITS = "Pages are 1000 × 1414 units (A4); ruled lines are 40 units apart.";

export function createServer(vault: Vault): McpServer {
  const server = new McpServer({ name: "inkweave", version: VERSION });
  const read = { readOnlyHint: true, openWorldHint: false };
  const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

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
        "Describe a notebook without images: its Markdown text (which holds recognised handwriting as text or LaTeX) and, per page, " +
        `the paper, size, stroke count, ink bounds, pictures and linked ink regions. ${UNITS}`,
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
        "Render a page as a PNG image to see the handwriting. Pictures appear as placeholder boxes. " +
        "Pass an area (page units) to zoom in on part of the page.",
      inputSchema: {
        path,
        page,
        scale: z.number().positive().max(4).optional().describe("Pixels per page unit (default 1 for a whole page)."),
        area: z
          .object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() })
          .optional()
          .describe("Part of the page to render, in page units."),
      },
      annotations: read,
    },
    ({ path, page, scale, area }) =>
      run(async () => {
        const r = await tools.renderPage(vault, path, page, { scale, area });
        return {
          content: [
            { type: "image", data: r.png.toString("base64"), mimeType: "image/png" },
            { type: "text", text: `Page ${page} of ${path}: ${r.width} × ${r.height} px at ${r.scale} px per page unit.` },
          ],
        };
      }),
  );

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
      inputSchema: { path, page, kind: z.enum(tools.SHAPES), x: z.number(), y: z.number(), w: z.number(), h: z.number(), ...ink },
      annotations: write,
    },
    ({ path, page, kind, x, y, w, h, ...o }) => run(async () => json(await tools.drawShape(vault, path, page, kind, x, y, w, h, o as tools.InkOptions))),
  );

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

  server.registerTool(
    "add_page",
    {
      title: "Add a page",
      description: "Add a blank page, at the end or after a given page. The paper defaults to the previous page's.",
      inputSchema: { path, paper: paper.optional(), after: z.number().int().min(0).optional().describe("Insert after this page (0 = first). Default: at the end.") },
      annotations: write,
    },
    ({ path, paper, after }) => run(async () => json(await tools.addPage(vault, path, paper as never, after))),
  );

  server.registerTool(
    "append_markdown",
    {
      title: "Append Markdown",
      description: "Append Markdown to the note's text, above the handwriting data, as its own paragraph. Use it for typed notes, transcriptions and LaTeX ($$…$$).",
      inputSchema: { path, markdown: z.string().min(1) },
      annotations: write,
    },
    ({ path, markdown }) => run(async () => json(await tools.appendMarkdown(vault, path, markdown))),
  );

  return server;
}
