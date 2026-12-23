// Plays the dev meetings of today through several versions of the engine and scores all of them with today's methods 3 and 4. No key, no network, no paid call.
//   nice ./node_modules/.bin/tsx scripts/compare-versions.ts v0.0.2 v0.0.3 HEAD
// Each version is checked out in a temporary git worktree, which is removed at the end. All use the packages installed here, and the board of today's answer window, so this
// compares the engines, not two installed apps. The replies are scripted. Results: qa/out/versions/<commit>.json. Options: --jobs 2 (meetings at a time), --work <folder>.
import "../src/test-setup.ts";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ROOT } from "../src/env.ts";
import type { pool, runMeeting } from "../src/e2e/v2-kit.ts";
import { loadSplit } from "../qa/golden-load.ts";
import { method3, method4, v2Meetings } from "../qa/eval-v2.ts";
import { fmt2, type M2 } from "../qa/score2.ts";

const { values, positionals: refs } = parseArgs({
  allowPositionals: true,
  options: { jobs: { type: "string", default: "2" }, work: { type: "string", default: tmpdir() } },
});
if (!refs.length || !(Number(values.jobs) >= 1)) {
  console.error("usage: tsx scripts/compare-versions.ts [--jobs 2] [--work <folder>] <tag or commit> ...");
  process.exit(2);
}
const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const DEV = join("data", "meetings", "dev");
const meetings = v2Meetings(loadSplit("dev")).sort((a, b) => a.id.localeCompare(b.id));
const out = join(ROOT, "qa", "out", "versions");
mkdirSync(out, { recursive: true });

async function playVersion(ref: string) {
  const commit = git("rev-parse", "--verify", `${ref}^{commit}`);
  const dir = mkdtempSync(join(values.work, "wingman-version-"));
  try {
    git("worktree", "add", "--detach", "--force", dir, commit);
    const app = join(dir, "app");
    symlinkSync(realpathSync(join(ROOT, "node_modules")), join(app, "node_modules"));
    rmSync(join(app, DEV), { recursive: true });
    cpSync(join(ROOT, DEV), join(app, DEV), { recursive: true }); // the same meetings for every version
    const kit = (await import(pathToFileURL(join(app, "src", "e2e", "v2-kit.ts")).href)) as { pool: typeof pool; runMeeting: typeof runMeeting };
    const runs = await kit.pool(meetings, Number(values.jobs), (g) => kit.runMeeting(g.id, { split: "dev" }, 600_000));
    const m3 = method3(meetings, runs);
    const m4 = method4(meetings, runs);
    writeFileSync(
      join(out, `${commit}.json`),
      JSON.stringify({ ref, commit, method3: m3, method4: m4, history: runs.map((r) => ({ id: r.id, history: r.history })) }, null, 1),
    );
    return { ref, m3, m4 };
  } finally {
    if (existsSync(join(dir, ".git"))) git("worktree", "remove", "--force", dir);
    rmSync(dir, { recursive: true, force: true });
  }
}
const played: Awaited<ReturnType<typeof playVersion>>[] = [];
for (const ref of refs) {
  console.error(`playing ${meetings.length} meetings on ${ref} ...`);
  played.push(await playVersion(ref));
}

/** A Markdown table, with the count behind every number. */
function print(title: string, of: (p: (typeof played)[number]) => M2[]) {
  const cell = (m: M2) => `${m.unit === "%" ? `${m.hits}/${m.of}` : `n=${m.of}`} (${fmt2(m)})`;
  console.log(`\n| ${title} | ${refs.join(" | ")} |\n|---|${refs.map(() => "---:").join("|")}|`);
  of(played[0]!).forEach((m, i) => console.log(`| ${m.label.trim()} | ${played.map((p) => cell(of(p)[i]!)).join(" | ")} |`));
}
print("Method 3", (p) => p.m3.metrics);
print("Method 4", (p) => p.m4.metrics);
for (const p of played) console.log(`\n${p.ref}, method 4: misses, credits to read, wrong languages\n${p.m4.lines.map((l) => `- ${l}`).join("\n")}`);
