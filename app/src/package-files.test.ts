// What goes into the packaged app: tools and made-up data for tests and pictures stay out, and nothing that ships needs them at start.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { ROOT } from "./env.ts";

const { DEV_ONLY, ships } = createRequire(import.meta.url)("../scripts/package-app.cjs") as { DEV_ONLY: string[]; ships: (rel: string) => boolean };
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
