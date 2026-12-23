// A call that was cut off with the computer gets its end at a later start of the app: the list says so, and the search of past calls finds it.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectPast } from "./session/past.ts";

const require = createRequire(import.meta.url);
const { closeUnfinished, QUIET_MS } = require("../tray/unfinished-calls.cjs");
const lib = require("../dashboard/lib.cjs");

test("a call that never ended is closed at its last row; one that runs, one that wrote lately and one that ended are left alone", () => {
  const calls = mkdtempSync(join(tmpdir(), "wm-cut-"));
  const now = Date.now(),
    old = new Date(now - QUIET_MS - 60_000);
  const make = (c: string, meta: object, at: Date) => {
    const id = `01KD5V0000${c.repeat(16)}`,
      dir = join(calls, id);
    mkdirSync(dir);
    writeFileSync(join(dir, "call.json"), JSON.stringify({ id, mode: "live", phase: "live", startedAt: new Date(now - 3 * QUIET_MS).toISOString(), ...meta }));
    writeFileSync(join(dir, "transcript.jsonl"), '{"ch":"them","text":"We keep the backups for a year"}\n');
    writeFileSync(
      join(dir, "summary.json"),
      JSON.stringify({ summary: ["They keep the backups for a year"], decisions: [], nextSteps: [], openQuestions: [] }),
    );
    utimesSync(join(dir, "transcript.jsonl"), at, at);
    return id;
  };
  const cut = make("A", {}, old),
    fresh = make("B", {}, new Date(now)),
    running = make("C", {}, old),
    ended = make("D", { endedAt: "2026-12-01T10:00:00.000Z", phase: "ended" }, old);
  mkdirSync(join(calls, "01KD5V0000EEEEEEEEEEEEEEEE")); // no call.json
  const meta = (id: string) => JSON.parse(readFileSync(join(calls, id, "call.json"), "utf8"));
  const before = [fresh, running, ended].map(meta);
  assert.equal(lib.summarize(calls, cut).crashed, false);
  assert.ok(!collectPast(calls).some((d) => d.callId === cut));

  assert.deepEqual(closeUnfinished(calls, running, now), [cut]);
  assert.equal(Date.parse(meta(cut).endedAt), old.getTime());
  assert.equal(meta(cut).mode, "live", "the rest of the file is kept");
  assert.deepEqual([fresh, running, ended].map(meta), before);
  assert.equal(lib.summarize(calls, cut).crashed, true);
  assert.ok(
    collectPast(calls).some((d) => d.callId === cut),
    "found by the search now",
  );
  assert.deepEqual(closeUnfinished(calls, running, now), [], "once");
  assert.deepEqual(closeUnfinished(join(calls, "none")), []);
});
