// Reading must never destroy: saved memory, the people list and call.json survive readers, newer versions and failed writes.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CallLog } from "./log.ts";
import { loadMemory, SESSION_FILE } from "./session/store.ts";
import { buildExport } from "./session/export.ts";
import { followupForCall } from "./session/followup.ts";
import { docsOfCall } from "./session/past.ts";
import { forgetPast, indexFinishedCalls, loadIndex, resetPast } from "./session/people.ts";
import { emptyMemory, type SessionMemory } from "./session/types.ts";

const mem = (extra: Record<string, unknown> = {}) => ({
  ...emptyMemory(1),
  roster: [{ id: "p1", name: "Dana Levi", side: "them" }],
  topic: { now: "backups", history: [] },
  decisions: [{ id: "d1", text: "Keep backups for a month", at: 1 }],
  ...extra,
});
const callIn = (calls: string, id: string, m: unknown) => {
  const dir = join(calls, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "call.json"), JSON.stringify({ id, mode: "live", startedAt: "2026-05-01T10:00:00Z", endedAt: "2026-05-01T11:00:00Z" }));
  writeFileSync(join(dir, SESSION_FILE), JSON.stringify(m));
  return dir;
};

test("no read path renames or rewrites a memory it does not fully understand", () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `d${i + 1}`, text: `decision ${i + 1}`, at: 1 }));
  for (const m of [mem({ v: 2 }), mem({ kind: "workshop" }), mem({ decisions: many }), "not json"]) {
    const calls = mkdtempSync(join(tmpdir(), "wm-read-"));
    const dir = callIn(calls, "01AAAAAAAAAA", m);
    const file = join(dir, SESSION_FILE),
      before = readFileSync(file, "utf8");
    loadMemory(dir);
    try {
      buildExport(dir);
    } catch {
      /* nothing to export is fine */
    }
    followupForCall(dir);
    docsOfCall(dir, "01AAAAAAAAAA", 1);
    indexFinishedCalls({ callsDir: calls, file: join(calls, "..", `${Math.random()}.people.json`) });
    assert.equal(readFileSync(file, "utf8"), before);
    assert.deepEqual(readdirSync(dir).sort(), ["call.json", SESSION_FILE]);
    rmSync(calls, { recursive: true });
  }
});

test("an unknown kind or a larger cap still shows what the call learned", () => {
  const dir = callIn(mkdtempSync(join(tmpdir(), "wm-read-")), "01AAAAAAAAAA", mem({ kind: "workshop" }));
  const r = loadMemory(dir);
  assert.equal(r.status, "ok");
  assert.equal((r.mem as SessionMemory).kind, "other");
  assert.equal(r.mem.decisions.length, 1);
});

test("a people list that cannot be read is never written over, and a reset does not bring deleted people back", () => {
  for (const damage of [(s: string) => s.slice(0, -1), (s: string) => s.replace('"v":1', '"v":2'), (s: string) => s + " ".repeat(4_000_000)]) {
    const root = mkdtempSync(join(tmpdir(), "wm-people-"));
    const calls = join(root, "calls"),
      file = join(root, "people.json");
    callIn(calls, "01AAAAAAAAAA", mem());
    indexFinishedCalls({ callsDir: calls, file });
    assert.ok(forgetPast(file, "dana levi"));
    const broken = damage(readFileSync(file, "utf8"));
    writeFileSync(file, broken);
    callIn(calls, "01BBBBBBBBBB", mem());
    assert.equal(indexFinishedCalls({ callsDir: calls, file }), 0);
    assert.equal(forgetPast(file, "dana levi"), false);
    assert.equal(readFileSync(file, "utf8"), broken);
    assert.ok(resetPast(file, calls));
    assert.equal(readFileSync(join(root, "people.bad"), "utf8"), broken);
    indexFinishedCalls({ callsDir: calls, file });
    assert.equal(loadIndex(file).state, "ok");
    assert.deepEqual(loadIndex(file).idx.people, {});
    assert.equal(resetPast(file, calls), false, "a good list is left alone");
    rmSync(root, { recursive: true });
  }
});

test("call.json stays whole when its next write fails", () => {
  const log = new CallLog({ title: "kickoff" });
  const file = join(log.dir, "call.json");
  mkdirSync(`${file}.${process.pid}.tmp`); // the temp file cannot be written
  log.update({ title: "changed" });
  assert.equal(JSON.parse(readFileSync(file, "utf8")).title, "kickoff");
  rmSync(`${file}.${process.pid}.tmp`, { recursive: true });
  log.update({ title: "changed" });
  assert.equal(JSON.parse(readFileSync(file, "utf8")).title, "changed");
});

test("a write failure warns once per episode and reports recovery after the kept rows are on disk", () => {
  const log = new CallLog({ a: 1 });
  const seen: string[] = [];
  log.onWriteFail = () => seen.push("fail");
  log.onWriteRecover = () => seen.push(`ok:${readFileSync(join(log.dir, "transcript.jsonl"), "utf8").trim().split("\n").length}`);
  for (let episode = 0; episode < 2; episode++) {
    rmSync(log.dir, { recursive: true });
    writeFileSync(log.dir, "a file where the folder should be");
    log.write("transcript", { text: "one" });
    log.write("transcript", { text: "two" });
    rmSync(log.dir);
    log.write("transcript", { text: "three" });
  }
  assert.deepEqual(seen, ["fail", "ok:3", "fail", "ok:3"]);
});
