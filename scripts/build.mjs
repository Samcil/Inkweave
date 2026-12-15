// Builds the Obsidian plugin bundle (main.js) and a single-file harness page
// (dist/harness.html) with the editor, styles and script inlined, and the
// MCP server for AI agents (dist/inkweave-mcp.mjs).
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const common = { bundle: true, target: "es2021", logLevel: "warning" };
const targets = process.argv.slice(2);
const all = targets.length === 0;

if (all || targets.includes("plugin")) {
  await build({
    ...common,
    entryPoints: ["src/host/main.ts"],
    external: ["obsidian", "electron", "@codemirror/*"],
    format: "cjs",
    outfile: "main.js",
    // The Claude SDK is most of the bundle; minifying keeps the plugin small
    // to download and parse on a tablet.
    minify: true,
  });
}

if (all || targets.includes("mcp")) {
  // The MCP server for AI agents: one self-contained ES module, so
  // `node dist/inkweave-mcp.mjs <vault>` needs no node_modules. Bundled CJS
  // dependencies call require() for Node built-ins, hence the shim.
  await build({
    ...common,
    entryPoints: ["src/mcp/main.ts"],
    platform: "node",
    target: "node22",
    format: "esm",
    outfile: "dist/inkweave-mcp.mjs",
    banner: { js: '#!/usr/bin/env node\nimport { createRequire as __iwRequire } from "node:module";\nconst require = __iwRequire(import.meta.url);' },
  });
}

if (all || targets.includes("harness")) {
  const out = await build({ ...common, entryPoints: ["src/harness.ts"], format: "iife", write: false, minify: true });
  const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const css = readFileSync("styles.css", "utf8");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>Inkweave tablet demo</title>
<meta name="claude:search" content="A handwriting notebook for a stylus or finger, like a tablet note-taking app: fountain, pencil, calligraphy and marker pens, a highlighter, an eraser on the pen's side button, a lasso to move, rotate and restyle ink, and a laser pointer. Pages have thumbnails, paper colours and sample pictures or PDF pages to write on. Includes a pen probe that reports what a tablet's stylus sends.">
<style>
html, body { margin: 0; height: 100%; overscroll-behavior: none; }
body { background: #ecebe7; }
body.theme-dark { background: #1b1b1d; color-scheme: dark; }
#app { position: fixed; inset: 0; }
.harness-modal { position: fixed; inset: 0; z-index: 50; background: rgba(0,0,0,.4); display: flex; align-items: center; justify-content: center; }
.harness-modal-box { width: min(560px, 94vw); max-height: 92vh; overflow: auto; padding: 16px; border-radius: 14px; background: #fff; color: #1e1e1e; font-family: system-ui, sans-serif; }
.theme-dark .harness-modal-box { background: #262628; color: #e6e6e6; }
.harness-link { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.harness-link label { flex: 1 1 220px; display: grid; gap: 6px; font-size: 14px; }
.harness-link input { font: inherit; font-size: 16px; padding: 10px; border-radius: 8px; border: 1px solid #8888; background: transparent; color: inherit; }
${css}
</style>
</head>
<body>
<div id="app"></div>
<script>${js}</script>
</body>
</html>
`;
  mkdirSync("dist", { recursive: true });
  writeFileSync("dist/harness.html", html);
}
