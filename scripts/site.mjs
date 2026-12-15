// The public site (GitHub Pages): the landing page, the tutorial and the tour.
// Only these three are published, not the working notes beside them in docs/.
//   node scripts/site.mjs            builds dist/site to look at
//   node scripts/site.mjs --publish  also commits it to the gh-pages branch and pushes that
// The branch is written without a checkout, so the working tree is never touched.
import { execFileSync } from "node:child_process";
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

if (process.argv.includes("--publish")) {
  const index = resolve("dist/site.index");
  rmSync(index, { force: true });
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const git = (...args) => execFileSync("git", args, { env, encoding: "utf8" }).trim();
  const gitDir = resolve(git("rev-parse", "--git-dir"));
  git("fetch", "-q", "origin", "+refs/heads/gh-pages*:refs/remotes/origin/gh-pages*");
  execFileSync("git", ["--git-dir", gitDir, "--work-tree", site, "-c", "core.autocrlf=false", "add", "-A", "-f", "."], { env, cwd: site });
  const tree = git("write-tree");
  rmSync(index, { force: true });
  let parent;
  try {
    parent = execFileSync("git", ["rev-parse", "--verify", "-q", "origin/gh-pages"], { encoding: "utf8" }).trim();
  } catch {
    parent = undefined; // the first time
  }
  if (parent && git("rev-parse", `${parent}^{tree}`) === tree) console.log("The site is already up to date.");
  else {
    const from = git("rev-parse", "--short", "HEAD");
    const commit = git("commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `Publish the site from ${from}`);
    git("push", "-q", "origin", `${commit}:refs/heads/gh-pages`);
    console.log(`Published ${commit.slice(0, 7)} to gh-pages`);
  }
}
