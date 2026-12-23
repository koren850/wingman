"use strict";
// Builds the self-contained Wingman.app and .dmg (macOS) or the Windows installer into app/dist (`pnpm dist`). Needs a normal `pnpm install` (esbuild, electron-builder).
//   1. .stage/   the app folder as the packaged app sees it: tray, dashboard, overlay, shared, config, the example pack, the demo data,
//                the engine (src/*.ts bundled with esbuild into src/*.mjs, run by the app's own Electron: see tray/app-entry.cjs), audiotee.
//   2. electron-builder packs .stage into dist/mac-arm64/Wingman.app and dist/Wingman-<version>-arm64.dmg, or on Windows into
//      dist/win-unpacked/ and dist/Wingman-Setup-<version>-x64.exe (electron-builder.cjs).
//   --stage-only   stop after step 1 (to look at or test the stage).     --dir   build the app folder only, no .dmg / installer.
//   --win / --mac  the platform to stage for (default: this one; building needs the matching system, see scripts/build-target.cjs).
// The dev setup (pnpm, tsx, install.sh) does not use any of this.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const APP = path.join(__dirname, "..");
const STAGE = path.join(APP, ".stage");
const pkg = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8"));
const { PACKED_TOOLS } = require("../shared/bin.cjs");
const { targetPlatform, planFor } = require("./build-target.cjs");
const argv = process.argv.slice(2);

const copy = (rel, filter) => fs.cpSync(path.join(APP, rel), path.join(STAGE, rel), { recursive: true, dereference: true, filter });
/** Folder of an installed package (walks up from its entry file; some packages do not export package.json). */
function packageDir(name) {
  let d = path.dirname(require.resolve(name, { paths: [APP] }));
  while (!fs.existsSync(path.join(d, "package.json")) || JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8")).name !== name) d = path.dirname(d);
  return d;
}
/** The npm packages among the bundled source files (esbuild metafile inputs), as sorted "folder" paths. */
function bundledPackages(inputs) {
  const dirs = new Set();
  for (const f of inputs) {
    const m = f
      .split(path.sep)
      .join("/")
      .match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (m) dirs.add(path.resolve(APP, m[1]));
  }
  return [...dirs].sort();
}
/** THIRD-PARTY-NOTICES.txt: name, version, license and license text of every package that ships inside the app. Electron and Chromium bring their own files. */
function writeNotices(dirs) {
  const seen = new Map();
  for (const d of dirs) {
    const p = JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8"));
    const files = fs.readdirSync(d).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f) && fs.statSync(path.join(d, f)).isFile());
    if (!p.license && !files.length) throw new Error(`package-app: ${p.name} has no license information`);
    const texts = files.map((f) => fs.readFileSync(path.join(d, f), "utf8").trim());
    const author = typeof p.author === "string" ? p.author : p.author?.name;
    if (!files.length) texts.push(`The package has no license file. Its package.json says: ${p.license}${author ? `, author: ${author}` : ""}.`);
    seen.set(`${p.name} ${p.version}`, `${p.name} ${p.version} (${p.license || "see below"})\n\n${texts.join("\n\n")}`);
  }
  const line = "\n\n" + "-".repeat(80) + "\n\n";
  const head =
    "Wingman includes these third-party packages. The licenses of Electron and Chromium are in the files next to the app or in its Resources folder.";
  fs.writeFileSync(path.join(STAGE, "THIRD-PARTY-NOTICES.txt"), [head, ...[...seen.keys()].sort().map((k) => seen.get(k))].join(line) + "\n");
}
/** Tools and made-up data for tests and pictures. The app never loads them in normal use, so they do not ship. A new one belongs here (package-files.test.ts looks for more). */
const DEV_ONLY = [
  "overlay/fixtures.cjs",
  "overlay/fixtures-v2.cjs",
  "overlay/snap2.cjs",
  "overlay/qa-check.js",
  "overlay/snapshot.sh",
  "dashboard/clipcheck.js",
  "dashboard/docshots.cjs",
  "dashboard/docshots.sh",
  "dashboard/focuscheck.js",
  "dashboard/livefixture.cjs",
  "dashboard/setupdrive.js",
  "dashboard/snapcheck.cjs",
  "dashboard/snapshot-fixtures.cjs",
  "dashboard/snapshot.sh",
  "tray/prompt-snapshot.cjs",
];
/** Whether a file of the app folder (path with "/" from app/) goes into the package. */
const ships = (rel) => !DEV_ONLY.includes(rel) && !/\.test\.[cm]?[jt]s$/.test(rel) && !/\.d\.cts$/.test(rel) && !rel.endsWith(".DS_Store");
const skip = (f) => ships(path.relative(APP, f).split(path.sep).join("/"));

/** Every engine file is bundled into one folder (src/), so a file of a subfolder (src/session/x.ts) that loads "../../shared/y.cjs" by path would look
 *  one folder too high. Writes the path as seen from src/. `file` is the source file, with "/" from src/. */
const loadsFromSrc = (text, file) =>
  text.replace(/(createRequire\(import\.meta\.url\)\(\s*)"(\.\.?\/[^"]+)"/g, (_all, call, to) => {
    const rel = path.posix.join(path.posix.dirname(file), to);
    return `${call}"${rel.startsWith(".") ? rel : "./" + rel}"`;
  });
/** The files that the bundled engine loads by path and that are not in the stage: such an app starts, and fails at the first call. */
function brokenLoads(stage) {
  const out = [];
  const dir = path.join(stage, "src");
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".mjs")))
    for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/\(\s*["'](\.\.?\/[^"'\n]+\.(?:[cm]?js|json))["']\s*\)/g))
      if (!fs.existsSync(path.join(dir, m[1]))) out.push(`${f} -> ${m[1]}`);
  return [...new Set(out)].sort();
}

async function bundleEngine() {
  const esbuild = require("esbuild");
  // The bundle is ESM, but some packages and our own .cjs files use require / __dirname. Globals, so a module that declares its own name is not in conflict.
  const banner = [
    'import { createRequire as __wmCreateRequire } from "node:module";',
    'import { fileURLToPath as __wmFileURLToPath } from "node:url";',
    'import { dirname as __wmDirname } from "node:path";',
    "globalThis.require ??= __wmCreateRequire(import.meta.url);",
    "globalThis.__filename ??= __wmFileURLToPath(import.meta.url);",
    "globalThis.__dirname ??= __wmDirname(globalThis.__filename);",
  ].join("\n");
  // One source pattern does not survive bundling and is rewritten while it reads the files. Several files run themselves only when started directly: `if (process.argv[1] === fileURLToPath(import.meta.url)) main()`.
  // In a bundle that test is wrong (a file can be inside another entry or a shared chunk), so it becomes: the tool the app was asked
  // to run (globalThis.__wmTool, set by tray/app-entry.cjs) is this file.
  const GUARD = /process\.argv\[1\]\s*===\s*fileURLToPath\(import\.meta\.url\)/g;
  const selfRun = {
    name: "self-run-guard",
    setup(b) {
      b.onLoad({ filter: /[\\/]src[\\/].*\.ts$/ }, (a) => {
        const file = path.relative(path.join(APP, "src"), a.path).split(path.sep).join("/");
        const src = loadsFromSrc(fs.readFileSync(a.path, "utf8"), file).replace(
          GUARD,
          `globalThis.__wmTool === ${JSON.stringify(path.basename(a.path, ".ts"))}`,
        );
        return { contents: src, loader: "ts" };
      });
    },
  };
  const built = await esbuild.build({
    metafile: true,
    plugins: [selfRun],
    entryPoints: PACKED_TOOLS.map((t) => path.join(APP, "src", t + ".ts")),
    outdir: path.join(STAGE, "src"),
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: "node24",
    entryNames: "[name]",
    chunkNames: "chunk-[hash]",
    outExtension: { ".js": ".mjs" },
    banner: { js: banner },
    external: ["electron", "bufferutil", "utf-8-validate"], // optional speed-ups of ws, which falls back without them
    legalComments: "none",
    logLevel: "warning",
  });
  for (const f of fs.readdirSync(path.join(STAGE, "src")).filter((n) => n.endsWith(".mjs")))
    if (/argv\[1\]\s*===\s*fileURLToPath/.test(fs.readFileSync(path.join(STAGE, "src", f), "utf8"))) throw new Error(`${f} still has a run-directly test`);
  return bundledPackages(Object.keys(built.metafile.inputs));
}

async function main() {
  const plan = planFor(targetPlatform(argv), argv);
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  for (const d of ["tray", "dashboard", "overlay", "shared", "config"]) copy(d, skip);
  // Shipped data: the example pack, the starter packs (setup step "Starter answers") and the practice-call data. Profiles: the ones a user can pick (practice calls, cautious first call).
  copy(path.join("data", "example-pack"));
  copy(path.join("data", "starter-packs"));
  copy(path.join("data", "demo"));
  for (const need of [
    "example-pack/bank.yaml",
    "starter-packs/sales/bank.yaml",
    "starter-packs/support/bank.yaml",
    "starter-packs/interview/bank.yaml",
    "starter-packs/empty/bank.yaml",
    "demo/demo-call.json",
  ])
    if (!fs.existsSync(path.join(STAGE, "data", need))) throw new Error(`package-app: data/${need} is missing from the stage`);
  fs.mkdirSync(path.join(STAGE, "profiles"));
  for (const p of ["demo", "demo-en", "first-client-call"]) copy(path.join("profiles", p + ".yaml"));
  // Loaded by path at run time (createRequire), so esbuild does not see it.
  fs.mkdirSync(path.join(STAGE, "src"), { recursive: true });
  for (const f of ["keychain.cjs", "securestore.cjs", "keycheck.cjs"]) copy(path.join("src", f)); // the key store of each platform and the key check (keychain.ts requires them by path)
  if (plan.audiotee) {
    // audiotee finds its binary at ../bin/audiotee from the bundled code. macOS only: Windows has no such helper.
    const tee = packageDir("audiotee");
    fs.mkdirSync(path.join(STAGE, "bin"));
    fs.copyFileSync(path.join(tee, "bin", "audiotee"), path.join(STAGE, "bin", "audiotee"));
    fs.chmodSync(path.join(STAGE, "bin", "audiotee"), 0o755);
  }
  const bundled = await bundleEngine();
  const broken = brokenLoads(STAGE);
  if (broken.length) throw new Error(`the packaged engine loads files that are not there: ${broken.join(", ")}`);
  // The menu-bar code reads YAML with the yaml package; it is the only package the stage carries.
  const yamlDir = packageDir("yaml");
  const yamlVersion = JSON.parse(fs.readFileSync(path.join(yamlDir, "package.json"), "utf8")).version;
  fs.cpSync(yamlDir, path.join(STAGE, "node_modules", "yaml"), { recursive: true, dereference: true });
  writeNotices([...bundled, yamlDir, ...(plan.audiotee ? [packageDir("audiotee")] : [])]);
  fs.writeFileSync(path.join(STAGE, "packaged.json"), JSON.stringify({ version: pkg.version }) + "\n"); // marks the packaged app (shared/bin.cjs isPackaged)
  fs.writeFileSync(
    path.join(STAGE, "package.json"),
    JSON.stringify(
      {
        name: "wingman",
        productName: "Wingman",
        version: pkg.version,
        description: pkg.description,
        author: pkg.author,
        homepage: pkg.homepage,
        license: pkg.license,
        main: "tray/app-entry.cjs",
        dependencies: { yaml: yamlVersion },
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`staged ${path.relative(process.cwd(), STAGE) || STAGE}`);
  if (plan.stageOnly) return;

  const cli = require.resolve("electron-builder/cli.js", { paths: [APP] });
  const r = spawnSync(process.execPath, [cli, ...plan.builderArgs, "--config", path.join(APP, "electron-builder.cjs"), "--projectDir", APP], {
    cwd: APP,
    stdio: "inherit",
    env: process.env,
  });
  process.exit(r.status ?? 1);
}

module.exports = { DEV_ONLY, ships, loadsFromSrc, brokenLoads };
if (require.main === module)
  main().catch((e) => {
    console.error("package-app: " + (e && e.message ? e.message : e));
    process.exit(1);
  });
