// pnpm tag on an invented call folder: what it asks, what it keeps and what it prints.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import { tsx } from "./test-platform.ts";

const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + "\n").join("");

function tag(input: string, earlier: object[]) {
  const calls = mkdtempSync(join(tmpdir(), "wm-tag-"));
  const dir = join(calls, "c1");
  mkdirSync(dir);
  writeFileSync(
    join(dir, "cards.jsonl"),
    jsonl([
      { id: "a", badge: "ai", question: "Q a", say: "Say a" },
      { id: "b", badge: "ai", question: "Q b", say: "Say b" },
      { id: "c", badge: "tip", question: "Q c", say: "Say c" },
    ]),
  );
  writeFileSync(join(dir, "tags.jsonl"), jsonl(earlier));
  const [cmd, args] = tsx([join(ROOT, "src/tag.ts"), "c1"]);
  const r = spawnSync(cmd, args, { input, encoding: "utf8", env: { ...process.env, WINGMAN_CALLS_DIR: calls } });
  assert.equal(r.status, 0, r.stderr);
  const rows = readFileSync(join(dir, "tags.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, string>);
  return { out: r.stdout, rows };
}

test("pnpm tag: quitting early keeps every rating that was given in the app", () => {
  const inApp = { id: "c", useful: "n", badge: "tip", cardId: "c", rating: "fewer" };
  const { out, rows } = tag("y\nq\n", [inApp]);
  assert.deepEqual(rows, [inApp, { id: "a", useful: "y", badge: "ai" }]);
  assert.match(out, /Useful 1\/2 rated/);
});

test("pnpm tag: asks only for cards with no rating, and prints which kinds of card helped", () => {
  const { out, rows } = tag("n\ny\n", [{ id: "a", useful: "y", badge: "ai" }]);
  assert.doesNotMatch(out, /Say a/);
  assert.equal(rows.length, 3);
  assert.match(out, /ai: 1 of 2 useful/);
  assert.match(out, /tip: 1 of 1 useful/);
});
