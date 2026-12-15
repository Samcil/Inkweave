// Entry point: node dist/inkweave-mcp.mjs <vault-folder>
// stdout carries the MCP protocol, so diagnostics go to stderr only.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";
import { Vault } from "./vault";

async function main() {
  const folder = process.argv[2];
  if (!folder || folder === "--help" || folder === "-h") {
    console.error("Usage: node inkweave-mcp.mjs <vault-folder>\nAn MCP server (stdio) that reads and writes Inkweave notebooks in the vault.");
    process.exit(folder ? 0 : 2);
  }
  const vault = await Vault.open(folder);
  await createServer(vault).connect(new StdioServerTransport());
  console.error(`Inkweave MCP server ready for ${vault.root}`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
