// The release check: both installers of the tag's version, whole, and the same bytes GitHub lists.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import YAML from "yaml";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ROOT } from "./env.ts";

const { check, expected } = createRequire(import.meta.url)(join(ROOT, "..", ".github", "scripts", "check-release.cjs"));
const assetName = ["Wingman-1.2.3-arm64.dmg", "Wingman-Setup-1.2.3-x64.exe"];

test("release check: complete is fine; missing, cut, extra or different files are named", () => {
  assert.deepEqual(expected("v1.2.3"), assetName);
  const dir = mkdtempSync(join(tmpdir(), "wm-rel-"));
  const body = Buffer.alloc(100, 7);
  const digest = `sha256:${createHash("sha256").update(body).digest("hex")}`;
  for (const n of assetName) writeFileSync(join(dir, n), body);
  const list = assetName.map((name) => ({ name, size: 100, digest, state: "uploaded" }));
  const ok = check("v1.2.3", dir, list, 50);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.sums[0], `${digest.slice(7)}  ${assetName[0]}`);
  assert.equal(check("v1.2.3", dir, list, 500).problems.length, 2, "cut files");
  assert.match(check("v1.2.3", dir, [{ ...list[0], digest: "sha256:00" }, list[1]], 50).problems[0], /differs/);
  for (const bad of [{ digest: "" }, { state: "starter" }])
    assert.deepEqual(check("v1.2.3", dir, [{ ...list[0], ...bad }, list[1]], 50).problems, ["darwin arm64: the update button would not offer this release"]);
  writeFileSync(join(dir, "Wingman-1.2.2-arm64.dmg"), body);
  rmSync(join(dir, assetName[1]!));
  assert.deepEqual(check("v1.2.3", dir, list, 50).problems, ["Wingman-1.2.2-arm64.dmg: not a file of v1.2.3", "Wingman-Setup-1.2.3-x64.exe: missing"]);
});

test("release workflow: the write token is only in the job that installs and builds nothing, and the builds wait for CI", () => {
  const wf = YAML.parse(readFileSync(join(ROOT, "..", ".github", "workflows", "release.yml"), "utf8"));
  assert.deepEqual(wf.permissions, { contents: "read" });
  const jobs = Object.entries(wf.jobs) as [string, { needs?: string | string[]; permissions?: { contents?: string }; steps?: { run?: string }[] }][];
  const writers = jobs.filter(([, j]) => j.permissions?.contents === "write");
  assert.deepEqual(
    writers.map(([n]) => n),
    ["publish"],
  );
  for (const s of writers[0]![1].steps!) assert.doesNotMatch(String(s.run), /^\s*(pnpm|npm|npx|corepack)\b/m);
  assert.equal(wf.jobs.ci.uses, "./.github/workflows/ci.yml");
  for (const build of ["dmg", "exe"]) assert.ok([wf.jobs[build].needs].flat().includes("ci"), build);
  assert.equal(wf.jobs.ci.with.release, true);
  const ci = YAML.parse(readFileSync(join(ROOT, "..", ".github", "workflows", "ci.yml"), "utf8"));
  assert.ok(ci.on.workflow_call, "ci.yml can be called");
  // a pull request runs on Linux only; a release must still run on all three systems
  assert.ok(
    String(ci.jobs.test.strategy.matrix.os).includes(
      `(inputs.release || github.event_name == 'workflow_dispatch') && '["macos-latest", "ubuntu-latest", "windows-latest"]'`,
    ),
  );
});
