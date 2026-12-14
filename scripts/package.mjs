import model from "../src/model.ts";
import render from "../src/render.ts";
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
  for (const file of [
    "main.js",
    "styles.css",
    "manifest.json",
    "THIRD_PARTY.md",
  ])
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
    join(tmp, vault, "Start here.md"),
    [
      "Open this ordinary note in Editing view. Place the cursor after the next sentence.",
      "",
      "My handwritten answer goes here.",
      "",
      "1. Tap **Write** at the lower right. Print Hi with a gap between letters. Wait for the proposed text below.",
      "2. Check the result. Tap after a letter to see alternatives or type a correction. Tap **Insert text**.",
      "3. Scroll with a finger. Drag the grip at the left of the tool row. Tap **Tour** to explore.",
      "4. Try another phrase. Check the text, tap **Link note** and choose Power rule. Tap **Done**, then edit the words or check Backlinks in Power rule.",
      "5. Try **Change note layout** from the note menu. Select Grid, Ruled or Default.",
      "",
      "For a drawing sheet with saved ink instead of text, open [[Calculus practice]] in Reading view.",
      "",
    ].join("\n"),
  );
  const page = model.blank();
  const assets = join(tmp, vault, "Inkweave");
  mkdirSync(assets);
  writeFileSync(join(assets, page.id + ".json"), JSON.stringify(page));
  writeFileSync(
    join(assets, "iw-page-" + page.id + ".svg"),
    render.svg(page.strokes),
  );
  writeFileSync(
    join(tmp, vault, "Calculus.canvas"),
    JSON.stringify(
      {
        nodes: [
          {
            id: "21b001b2cd71b8f1",
            type: "file",
            file: "Calculus practice.md",
            x: 0,
            y: 0,
            width: 1000,
            height: 1110,
          },
          {
            id: "10a7b92804b0bbe6",
            type: "file",
            file: "Power rule.md",
            x: 1100,
            y: 355,
            width: 370,
            height: 400,
          },
        ],
        edges: [
          {
            id: "9804ac93062d00d3",
            fromNode: "21b001b2cd71b8f1",
            fromSide: "right",
            toNode: "10a7b92804b0bbe6",
            toSide: "left",
          },
        ],
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(tmp, vault, "Calculus practice.md"),
    [
      "Differentiate $y=x^3$. Write directly below or tap **Tour**.",
      "",
      "```inkweave",
      "![[Inkweave/iw-page-" + page.id + ".svg]]",
      "```",
      "",
      "With **Pen** selected, hold the S Pen button and rub across part of a letter. Look for **Button held · Eraser**. Release and keep writing.",
      "",
      "If you only see **Pen detected**, tap **Eraser**. Tap it again for **Area** or **Whole stroke**.",
      "",
      "Drag with one finger to scroll when the pen is away. Tap **Add page** for another sheet. Tap **Save** to check the vault.",
      "",
      "Circle your answer with **Lasso**, choose **Link note** and select **Power rule**. Wait for **Saved**. Open [[Calculus.canvas|Calculus]] to see both notes on one board.",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(tmp, vault, "Power rule.md"),
    String.raw`For a positive integer $n$,

$$\frac{d}{dx} x^n = n x^{n-1}.$$

Look for Calculus practice in the Backlinks pane. To create a direct jump, tap the link icon in its ink toolbar and choose **Copy return link**. Paste it here.
`,
  );
  archive(id, id);
  archive("Inkweave-Test", vault);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
