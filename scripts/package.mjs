// Builds the release archives with Node only (no zip/unzip binaries):
//   inkweave-<version>.zip                 plugin folder for .obsidian/plugins/
//   Inkweave-Test-<version>.zip            a ready-to-open test vault
// Each archive is read back and every entry's CRC-32 verified.
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { newNotebookText } from "../src/core/format.ts";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const { version } = manifest;
if (version !== pkg.version || manifest.id !== "inkweave" || !/^\d+\.\d+\.\d+$/.test(version))
  throw new Error("manifest.json and package.json versions differ");

/** Minimal ZIP writer (deflate, no zip64): enough for a few small files. */
function zip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  // Fixed timestamp (1 Jan 2025) keeps archives byte-reproducible.
  const time = 0,
    date = ((2025 - 1980) << 9) | (1 << 5) | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(8, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(body.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBuf.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

/** Read an archive back and check every entry's size and CRC. */
function verify(buf, expected) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const names = [];
  for (let i = 0; i < count; i++) {
    const crc = buf.readUInt32LE(p + 16),
      csize = buf.readUInt32LE(p + 20),
      size = buf.readUInt32LE(p + 24),
      nlen = buf.readUInt16LE(p + 28),
      local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    const lnlen = buf.readUInt16LE(local + 26),
      lxlen = buf.readUInt16LE(local + 28);
    const data = inflateRawSync(buf.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize));
    if (data.length !== size || crc32(data) !== crc) throw new Error(`corrupt entry ${name}`);
    names.push(name);
    p += 46 + nlen;
  }
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error(`unexpected entries ${names}`);
}

function write(file, entries) {
  const buf = zip(entries);
  verify(buf, entries.map((e) => e.name));
  writeFileSync(file, buf);
  console.log(`${file}  ${entries.length} files, ${buf.length} bytes, verified`);
}

const pluginFiles = ["main.js", "manifest.json", "styles.css"].map((f) => ({ f, data: readFileSync(f) }));
write(
  `inkweave-${version}.zip`,
  pluginFiles.map(({ f, data }) => ({ name: `inkweave/${f}`, data })),
);

const vault = `Inkweave Test ${version}`;
const text = (s) => Buffer.from(s, "utf8");
const notebook = newNotebookText("dots").replace("---\n\n", "---\n\n# Calculus practice\n\nWrite here with your pen. Lasso an equation and tap Link to connect it to [[Power rule]].\n");
write(`Inkweave-Test-${version}.zip`, [
  ...pluginFiles.map(({ f, data }) => ({ name: `${vault}/.obsidian/plugins/inkweave/${f}`, data })),
  { name: `${vault}/.obsidian/community-plugins.json`, data: text('["inkweave"]') },
  {
    name: `${vault}/Start here.md`,
    data: text(
      [
        "# Start here",
        "",
        "1. Run **Inkweave: Open pen probe** from the command palette. Try each step and tap **Copy report**.",
        "2. Open [[Calculus practice]]. It opens as a notebook because its properties say `inkweave: notebook`.",
        "3. Write. Hold the pen's side button to erase. Two-finger tap to undo.",
        "4. Lasso an equation, tap **Link**, choose Power rule. Open [[Power rule]] and check its backlinks.",
        "5. Run **Inkweave: New notebook** to start your own.",
        "",
      ].join("\n"),
    ),
  },
  { name: `${vault}/Calculus practice.md`, data: text(notebook) },
  { name: `${vault}/Power rule.md`, data: text("# Power rule\n\nThe derivative of xⁿ is n·xⁿ⁻¹.\n") },
]);
