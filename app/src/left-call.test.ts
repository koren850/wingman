// A call that outlives the app that started it (the app crashed or was killed): how the next app finds it, what it says about it, and how it ends it.
// The real processes are in e2e/left-call.test.ts.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./env.ts";
import running from "../shared/running-call.cjs";
import { RowRelay } from "./relay.ts";

const require = createRequire(import.meta.url);
const { createController } = require("../tray/controller.cjs");
const lib = require("../tray/lib.cjs");

const ID = "01KD5V0000AAAAAAAAAAAAAAAA";
const LEADER = 7700;
const freshFile = () => running.fileIn(mkdtempSync(join(tmpdir(), "wm-left-")));
/** process.kill of a system where only the group of LEADER exists. */
const only = (o: { alive: boolean }) => (pid: number) => {
  if (!o.alive || Math.abs(pid) !== LEADER) throw Object.assign(new Error("no such process"), { code: "ESRCH" });
};

test("the record of a running call counts only while the call touches it and its process is there", () => {
  const file = freshFile();
  const up = only({ alive: true });
  assert.equal(running.find(file, Date.now(), up), null, "no file");
  running.write(file, { leader: LEADER, startedAt: 5, id: "", practice: false });
  assert.deepEqual(running.find(file, Date.now(), up), { leader: LEADER, startedAt: 5, id: "", practice: false });
  assert.equal(running.find(file, Date.now(), only({ alive: false })), null, "the process is gone");
  const old = new Date(Date.now() - running.FRESH_MS - 1000);
  utimesSync(file, old, old);
  assert.equal(running.find(file, Date.now(), up), null, "nobody touched it: that process number may be another program");
  running.beat(file, [1, LEADER], ID);
  assert.equal(running.find(file, Date.now(), up)?.id, ID, "a beat makes it fresh and adds the id");
  running.beat(file, [9], "01KD5V0000BBBBBBBBBBBBBBBB");
  assert.equal(running.find(file, Date.now(), up)?.id, ID, "the beat of another call changes nothing");
  running.clear(file, 9);
  assert.ok(existsSync(file), "nor does its end");
  running.clear(file, LEADER);
  assert.equal(existsSync(file), false);
  running.beat(file, [LEADER], ID);
  assert.equal(existsSync(file), false, "a call does not bring the file back");
  writeFileSync(file, '{"leader":1}');
  assert.equal(
    running.find(file, Date.now(), () => {}),
    null,
    "never process 1, whatever the file says",
  );
});

test("the launcher learns the id of the call from the engine's row", () => {
  const r = new RowRelay();
  assert.equal(r.callId, "");
  r.feed(`{"type":"call","id":"${ID}"}\n`);
  assert.equal(r.callId, ID);
});

function reopened(o: { file?: string; ended?: () => boolean; lang?: string; alive?: boolean } = {}) {
  const file = o.file ?? freshFile();
  if (!o.file) running.write(file, { leader: LEADER, startedAt: 1234, id: ID, practice: false });
  const world = { alive: o.alive ?? true };
  const kills: [number, string][] = [],
    timers: { fn: () => void; ms: number }[] = [],
    notes: string[] = [],
    deleted: string[] = [];
  let spawned = 0;
  const ctl = createController({
    root: ROOT,
    env: {},
    spawn: () => {
      spawned++;
      throw new Error("not in this test");
    },
    platform: "darwin",
    runningFile: file,
    callEnded: o.ended ?? (() => false),
    uiLanguage: () => o.lang ?? "en",
    notify: (t: string) => notes.push(t),
    deleteCall: (id: string) => (deleted.push(id), { ok: true, failed: [] }),
    setTimeout: (fn: () => void, ms: number) => (timers.push({ fn, ms }), 0),
    kill: (pid: number, sig: string | number) => {
      only(world)(pid);
      if (sig !== 0) kills.push([pid, String(sig)]);
    },
  });
  /** Runs the timers of `ms` that are set now. */
  const run = (ms: number) => {
    const now = timers.filter((t) => t.ms === ms);
    for (const t of now) timers.splice(timers.indexOf(t), 1);
    for (const t of now) t.fn();
  };
  return { ctl, world, kills, timers, notes, deleted, run, file, spawned: () => spawned, hide: () => lib.hideState(ctl.getState()) };
}

test("an app opened after a crash takes the call over: it says so, and no second call starts beside it", () => {
  for (const [lang, title] of [
    ["en", "A call is still running"],
    ["he", "שיחה עדיין פועלת"],
  ]) {
    const t = reopened({ lang });
    assert.equal(t.ctl.adopt(), true);
    const s = t.ctl.getState();
    assert.deepEqual([s.phase, s.running, s.callId, s.liveAt], ["live", true, ID, 1234]);
    assert.deepEqual(t.notes, [title]);
    assert.ok(s.health.left.text.startsWith(title));
    assert.ok(lib.view(s, 2000, lang).healthLines.includes(`🟠 ${title}`), "the menu says it in one short line");
    assert.equal(t.ctl.start({}), false);
    assert.equal(t.spawned(), 0);
    assert.equal(t.ctl.askWingman(), false);
  }
});

test("no record, an old call that is gone, or a call already running here: nothing to take over", () => {
  assert.equal(reopened({ file: freshFile() }).ctl.adopt(), false);
  assert.equal(reopened({ alive: false }).ctl.adopt(), false);
  const t = reopened();
  assert.equal(t.ctl.adopt(), true);
  assert.equal(t.ctl.adopt(), false);
});

test("Hide all never says hidden about the answer window of such a call, until the call and its window are gone", () => {
  const t = reopened();
  t.ctl.adopt();
  t.ctl.setHideAll(true);
  assert.equal(t.hide(), "failed", "at once, not after a wait");
  assert.deepEqual(t.notes.slice(1), ["Cannot confirm the answer window is hidden"]);
  t.ctl.stop();
  assert.equal(t.hide(), "failed", "the window is still up while the call is saved");
  t.world.alive = false;
  t.run(1000);
  assert.equal(t.hide(), "failed", "the window closes a moment after its call");
  t.run(3000);
  assert.equal(t.hide(), "hidden");
  assert.equal(t.ctl.isRunning(), false);
  assert.equal(existsSync(t.file), false);
});

test("Stop asks such a call through its file and sends no signal, so that it is saved; a call that hangs is killed after 20 seconds", () => {
  const t = reopened();
  t.ctl.adopt();
  assert.equal(running.beat(t.file, [LEADER], ID), false);
  assert.equal(t.ctl.stop(), true);
  assert.equal(running.beat(t.file, [LEADER], ID), true, "the call sees it at its next beat");
  t.run(12000);
  assert.deepEqual(t.kills, [], "a signal ends the packaged call before it is saved");
  t.run(20000);
  assert.deepEqual(t.kills.at(-1), [-LEADER, "SIGKILL"]);
});

test("Stop and delete removes the call once it has ended, also when it was already stopping by itself", () => {
  for (const self of [false, true]) {
    const t = reopened({ ended: () => self });
    t.ctl.adopt();
    t.run(1000);
    assert.equal(t.ctl.getState().phase, self ? "stopping" : "live");
    t.ctl.stopDelete();
    assert.deepEqual(t.deleted, [], "not while it may still write");
    t.world.alive = false;
    t.run(1000);
    t.run(3000);
    assert.deepEqual(t.deleted, [ID]);
    assert.equal(t.ctl.getState().deleted, true);
  }
});

test("quitting the reopened app stops the call it took over", () => {
  const t = reopened();
  t.ctl.adopt();
  t.ctl.shutdown();
  assert.equal(running.beat(t.file, [LEADER], ID), true);
  assert.deepEqual(t.kills, []);
});

test("the request cannot be written: the signal is the last way to stop the call", () => {
  const t = reopened();
  t.ctl.adopt();
  rmSync(t.file);
  t.ctl.stop();
  assert.deepEqual(t.kills, [[-LEADER, "SIGINT"]]);
});

test("the app writes the record when it starts a call and removes it only when the call's process has ended", () => {
  const { EventEmitter } = require("node:events");
  const file = freshFile();
  const c = Object.assign(new EventEmitter(), {
    pid: LEADER,
    stdin: Object.assign(new EventEmitter(), { writable: true, write: () => true }),
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: () => {},
  });
  const ctl = createController({ root: ROOT, env: {}, spawn: () => c, runningFile: file, setTimeout: () => 0, kill: () => {} });
  ctl.start({});
  assert.equal(JSON.parse(readFileSync(file, "utf8")).leader, LEADER);
  c.stdout.emit("data", Buffer.from(`\n@@wingman {"ev":"ended","id":"${ID}"}\n`));
  assert.ok(existsSync(file), "its answer window is still up for a few seconds");
  c.emit("exit", 0, null);
  assert.equal(existsSync(file), false);
});
