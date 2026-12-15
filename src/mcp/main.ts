// Entry point: node dist/inkweave-mcp.mjs <vault-folder>
// stdout carries the MCP protocol, so diagnostics go to stderr only.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";
import { Vault } from "./vault";

async function main() {
  const args = process.argv.slice(2);
  const readOnly = args.includes("--read-only");
  const folder = args.find((a) => a !== "--read-only");
  if (!folder || folder === "--help" || folder === "-h") {
    console.error("Usage: node inkweave-mcp.mjs <vault-folder> [--read-only]\nAn MCP server (stdio) that reads and writes the Inkweave notebooks and notes in the vault.");
    process.exit(folder ? 0 : 2);
  }
  const vault = await Vault.open(folder);
  await createServer(vault, { readOnly }).connect(new StdioServerTransport());
  console.error(`Inkweave MCP server ready for ${vault.root}${readOnly ? " (read only)" : ""}`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
