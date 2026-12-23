// What goes into the packaged app: tools and made-up data for tests and pictures stay out, and nothing that ships needs them at start.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { ROOT } from "./env.ts";

const { DEV_ONLY, ships, loadsFromSrc, brokenLoads } = createRequire(import.meta.url)("../scripts/package-app.cjs") as {
  DEV_ONLY: string[];
  ships: (rel: string) => boolean;
  loadsFromSrc: (text: string, file: string) => string;
  brokenLoads: (stage: string) => string[];
};
const walk = (d: string): string[] => readdirSync(join(ROOT, d)).flatMap((n) => (statSync(join(ROOT, d, n)).isDirectory() ? walk(`${d}/${n}`) : [`${d}/${n}`]));
const files = ["tray", "dashboard", "overlay", "shared"].flatMap(walk);
const shipped = files.filter(ships);

test("developer files are listed, exist and do not ship; a new one must be listed too", () => {
  for (const f of DEV_ONLY) assert.ok(existsSync(join(ROOT, f)), `${f} is gone: take it off the list`);
  assert.deepEqual(
    shipped.filter((f) => /fixture|snap|docshots|clipcheck|focuscheck|qa-check|\.sh$|\.test\.|\.d\.cts$/.test(f)),
    [],
  );
});

test("everything a shipped file loads ships as well; only the preview branches of the window name a developer file", () => {
  const missing: string[] = [];
  for (const f of shipped.filter((x) => /\.c?js$/.test(x)))
    for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/require\("(\.[^"]+)"\)/g)) {
      const rel = posix.join(dirname(f), m[1]!);
      if (files.includes(rel) && !ships(rel)) missing.push(`${f} -> ${rel}`);
    }
  assert.deepEqual([...new Set(missing)].sort(), [
    "dashboard/window.cjs -> dashboard/livefixture.cjs",
    "dashboard/window.cjs -> dashboard/snapshot-fixtures.cjs",
  ]);
  for (const page of shipped.filter((f) => f.endsWith(".html")))
    for (const m of readFileSync(join(ROOT, page), "utf8").matchAll(/(?:src|href)="([^":#]+\.(?:js|css))"/g))
      assert.ok(ships(posix.join(dirname(page), m[1]!)), `${page} loads ${m[1]}`);
});

test("the packaged engine finds the files it loads by path, also from a subfolder of src", () => {
  const load = (to: string) => `const x = createRequire(import.meta.url)("${to}");`;
  assert.equal(loadsFromSrc(load("../../shared/digestkey.cjs"), "session/digest-file.ts"), load("../shared/digestkey.cjs"));
  assert.equal(loadsFromSrc(load("../shared/ics.cjs"), "brief-ics.ts"), load("../shared/ics.cjs"));
  assert.equal(loadsFromSrc(load("./keychain.cjs"), "keychain.ts"), load("./keychain.cjs"));

  const stage = mkdtempSync(join(tmpdir(), "wm-stage-"));
  try {
    for (const d of ["src", "shared"]) mkdirSync(join(stage, d));
    writeFileSync(join(stage, "shared", "a.cjs"), "");
    writeFileSync(join(stage, "src", "run.mjs"), 'r("../shared/a.cjs"); r("../../shared/a.cjs"); r("../shared/gone.json");');
    assert.deepEqual(brokenLoads(stage), ["run.mjs -> ../../shared/a.cjs", "run.mjs -> ../shared/gone.json"]);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
});
