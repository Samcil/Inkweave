// The public site (GitHub Pages): the landing page, the tutorial and the tour.
// Only these three are published, not the working notes beside them in docs/.
//   node scripts/site.mjs   builds dist/site to look at
// A push to main that changes them publishes them (.github/workflows/site.yml).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const site = resolve("dist/site");
rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });
cpSync("docs/index.html", join(site, "index.html"));
for (const part of ["tutorial", "tour"]) cpSync(join("docs", part), join(site, part), { recursive: true });
writeFileSync(join(site, ".nojekyll"), "");

// Every local file a page points at must be there.
const missing = ["index.html", "tutorial/index.html", "tour/index.html"].flatMap((page) => {
  const html = readFileSync(join(site, page), "utf8");
  return [...html.matchAll(/(?:src|href)="([^"#:$]+)(?:#[^"]*)?"/g)]
    .map((m) => join(site, page, "..", m[1]))
    .filter((f) => !existsSync(f))
    .map((f) => `${page} -> ${f}`);
});
if (missing.length) throw new Error(`Broken links:\n${missing.join("\n")}`);
console.log(`Built ${site}`);
