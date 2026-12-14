import {
  mkdtempSync,
  readFileSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
const { version, id } = JSON.parse(readFileSync("manifest.json", "utf8"));
if (
  version !== JSON.parse(readFileSync("package.json", "utf8")).version ||
  id !== "inkweave" ||
  !/^\d+\.\d+\.\d+$/.test(version)
)
  throw Error("Check package and manifest versions");
const tmp = mkdtempSync(resolve(".inkweave-build-"));
const vault = "Inkweave Test " + version;
const config = join(tmp, vault, ".obsidian");
function plugin(folder) {
  mkdirSync(folder, { recursive: true });
  for (const file of ["main.js", "styles.css", "manifest.json"])
    copyFileSync(file, join(folder, file));
}
function archive(name, dir) {
  const zip = name + "-" + version + ".zip";
  execFileSync("zip", ["-qr", zip, dir], { cwd: tmp });
  execFileSync("unzip", ["-t", zip], { cwd: tmp });
  renameSync(join(tmp, zip), resolve(zip));
  console.log(zip);
}
try {
  plugin(join(tmp, id));
  plugin(join(config, "plugins", id));
  writeFileSync(join(config, "community-plugins.json"), JSON.stringify([id]));
  writeFileSync(
    join(tmp, vault, "Calculus practice.md"),
    String.raw`Tap **Write** at the lower right, then **Tour** at the top. Use **Next** or tap any tool to see what it does. Tap **End tour** to start writing.

Hover your S Pen over a button for a quick hint if your tablet supports hover. Lasso some ink and reopen Tour to explore selection tools.

Try differentiating $y=x^3$ with your pen.

1. Hold the S Pen button against the page and erase part of a letter. Release it and keep writing. If Android intercepts the button, select Eraser and tap it again for options.
2. Tap Lasso. Circle your answer, drag it to move it or pull the corner to resize.
3. Choose Link note, select Power rule and tap Save. Follow the link below.
4. Return here and tap Write again. Check your ink, then try Shape and the paper menu.

If Write is missing, check Settings → Community plugins → Inkweave.
`,
  );
  writeFileSync(
    join(tmp, vault, "Power rule.md"),
    String.raw`For a positive integer $n$,

$$\frac{d}{dx} x^n = n x^{n-1}.$$

Look for Calculus practice in the Backlinks pane. To create a direct jump, open its writing pad, tap the link icon and choose **Copy return link**. Paste it here.
`,
  );
  archive(id, id);
  archive("Inkweave-Test", vault);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
