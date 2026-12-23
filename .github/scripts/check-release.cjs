"use strict";
// Checks the files attached to a release: node check-release.cjs <tag> <folder> <assets.json of `gh release view --json assets`>
// Prints one "sha256  name" line per file. Exits 1 when a file is missing, extra, too small, or not the one GitHub has.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pickRelease } = require("../../app/tray/updates.cjs"); // the rule of the update button itself

const MIN_BYTES = 20 * 1024 * 1024; // a real build is well over 50 MB: this only catches an empty or cut file
const expected = (tag) => [
  `Wingman-${tag.replace(/^v/, "")}-arm64.dmg`,
  `Wingman-Setup-${tag.replace(/^v/, "")}-x64.exe`,
];

/** @returns {{ sums: string[], problems: string[] }} */
function check(tag, dir, assets, minBytes = MIN_BYTES) {
  const problems = [],
    sums = [];
  const want = expected(tag);
  for (const f of fs.readdirSync(dir))
    if (!want.includes(f)) problems.push(`${f}: not a file of ${tag}`);
  for (const name of want) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      problems.push(`${name}: missing`);
      continue;
    }
    const body = fs.readFileSync(file);
    const sum = crypto.createHash("sha256").update(body).digest("hex");
    if (body.length < minBytes)
      problems.push(`${name}: only ${body.length} bytes`);
    const a = assets.find((x) => x.name === name);
    if (!a) problems.push(`${name}: not in the release's list`);
    else if (
      a.size !== body.length ||
      (a.digest && a.digest !== `sha256:${sum}`)
    )
      problems.push(`${name}: differs from the one GitHub lists`);
    sums.push(`${sum}  ${name}`);
  }
  // Would the update button offer it? The same rule as in the app. A draft has other addresses until it is published, so the final address is filled in.
  const r = {
    tag_name: tag,
    assets: assets.map((a) => ({
      ...a,
      browser_download_url: `https://github.com/koren850/wingman/releases/download/${tag}/${a.name}`,
    })),
  };
  for (const [platform, arch] of [
    ["darwin", "arm64"],
    ["win32", "x64"],
  ])
    if (!pickRelease(r, { current: "0.0.0", platform, arch }))
      problems.push(
        `${platform} ${arch}: the update button would not offer this release`,
      );
  return { sums, problems };
}

module.exports = { check, expected };
if (require.main === module) {
  const [tag, dir, list] = process.argv.slice(2);
  const { sums, problems } = check(
    String(tag),
    String(dir),
    JSON.parse(fs.readFileSync(String(list), "utf8")).assets,
  );
  for (const p of problems) console.error(p);
  if (problems.length) process.exit(1);
  console.log(sums.join("\n"));
}
