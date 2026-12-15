// Set up the tutorial demo vault: copy the demo notes and install the pinned
// community plugins, each file checked against its sha256 in the lock file.
//
//   node scripts/demo-vault.mjs <vault-dir> [--no-download]
//
// Copies docs/demo-vault/Tutorial demo to <vault-dir>/Tutorial demo (demo files
// are overwritten, other files are left alone) and puts each plugin's release
// files from docs/demo-vault/plugins.lock.json into <vault-dir>/.obsidian/plugins/<id>/.
// Downloads are cached in dist/plugin-cache/<id>/<version>/; --no-download uses
// only that cache. Any sha256 mismatch stops the run before the file is used.
// The plugin ids are added to .obsidian/community-plugins.json (Obsidian still
// asks you to turn off Restricted mode). If the vault has no daily-notes.json or
// templates.json yet, daily notes go to "Tutorial demo/Daily", made from the template
// "Tutorial demo/Templates/Lecture day", and the Templates folder is "Tutorial demo/Templates".
// Downloaded plugin code is only hashed and copied, never run by this script.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const offline = args.includes("--no-download");
const rest = args.filter((a) => a !== "--no-download");
if (rest.length !== 1 || rest[0].startsWith("-")) {
  console.error("Usage: node scripts/demo-vault.mjs <vault-dir> [--no-download]");
  process.exit(2);
}
const vault = resolve(rest[0]);
const lock = JSON.parse(readFileSync(join(root, "docs/demo-vault/plugins.lock.json"), "utf8"));
const cacheRoot = join(root, "dist/plugin-cache");

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const ID = /^[a-z0-9-]+$/;
const FILES = new Set(["main.js", "manifest.json", "styles.css"]);

/** The asset's bytes, from the cache or the network; throws unless the hash matches. */
async function fetchAsset(plugin, asset) {
  const cached = join(cacheRoot, plugin.id, plugin.version, asset.file);
  if (existsSync(cached)) {
    const buf = readFileSync(cached);
    if (sha256(buf) === asset.sha256) return { buf, from: "cache" };
    if (offline) throw new Error(`${plugin.id} ${asset.file}: cached copy has the wrong sha256. Stopping.`);
    console.warn(`  cached ${asset.file} has the wrong sha256; downloading again`);
  }
  if (offline) throw new Error(`${plugin.id} ${asset.file}: not in the cache (run without --no-download)`);
  const res = await fetch(asset.url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${asset.url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== asset.sha256)
    throw new Error(`${plugin.id} ${asset.file}: sha256 ${got}, expected ${asset.sha256}. Stopping.`);
  mkdirSync(dirname(cached), { recursive: true });
  writeFileSync(cached, buf);
  return { buf, from: "download" };
}

// 1. Fetch and verify every asset before touching the vault.
const ready = [];
for (const plugin of lock.plugins) {
  if (!ID.test(plugin.id)) throw new Error(`Bad plugin id in lock file: ${plugin.id}`);
  console.log(`${plugin.id} ${plugin.version} (${plugin.repo})`);
  for (const asset of plugin.assets) {
    if (!FILES.has(asset.file)) throw new Error(`Unexpected asset name in lock file: ${asset.file}`);
    const { buf, from } = await fetchAsset(plugin, asset);
    if (asset.file === "manifest.json") {
      const m = JSON.parse(buf.toString("utf8"));
      if (m.id !== plugin.id || m.version !== plugin.version)
        throw new Error(`${plugin.id}: manifest says ${m.id} ${m.version}`);
    }
    console.log(`  ${asset.file.padEnd(13)} ${String(buf.length).padStart(8)} B  sha256 ok  (${from})`);
    ready.push({ plugin, asset, buf });
  }
}

// 2. Copy the notes.
const notesFrom = join(root, "docs/demo-vault/Tutorial demo");
mkdirSync(vault, { recursive: true });
cpSync(notesFrom, join(vault, "Tutorial demo"), { recursive: true, force: true });
console.log(`Copied notes to ${join(vault, "Tutorial demo")}`);

// 3. Install the plugins.
for (const { plugin, asset, buf } of ready) {
  const dir = join(vault, ".obsidian/plugins", plugin.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, asset.file), buf);
}
const enabledPath = join(vault, ".obsidian/community-plugins.json");
const enabled = existsSync(enabledPath) ? JSON.parse(readFileSync(enabledPath, "utf8")) : [];
for (const { id } of lock.plugins) if (!enabled.includes(id)) enabled.push(id);
writeFileSync(enabledPath, JSON.stringify(enabled, null, 2) + "\n");
const dailyPath = join(vault, ".obsidian/daily-notes.json");
if (!existsSync(dailyPath))
  writeFileSync(dailyPath, JSON.stringify({ folder: "Tutorial demo/Daily", format: "YYYY-MM-DD", template: "Tutorial demo/Templates/Lecture day" }, null, 2) + "\n");
const templatesPath = join(vault, ".obsidian/templates.json");
if (!existsSync(templatesPath)) writeFileSync(templatesPath, JSON.stringify({ folder: "Tutorial demo/Templates" }, null, 2) + "\n");
console.log(`Installed ${lock.plugins.length} plugins (${ready.length} files) in ${join(vault, ".obsidian/plugins")}`);
