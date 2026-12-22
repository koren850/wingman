// Windows: Stop does not signal the engine at 12 s, and a live call keeps the screen awake.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";

const require = createRequire(import.meta.url);
const { createController } = require("../tray/controller.cjs");
const { createKeepAwake } = require("../tray/awake.cjs");

function stopped(platform: string) {
  const timers: { fn: () => void; ms: number }[] = [],
    kills: string[] = [];
  const spawn = () =>
    Object.assign(new EventEmitter(), {
      pid: 4321,
      stdin: { writable: true, write: () => true, on: () => {} },
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: (sig: string) => kills.push(sig),
    });
  const ctl = createController({
    spawn,
    root: ROOT,
    platform,
    tmpDir: mkdtempSync(join(tmpdir(), "wm-win-")),
    setTimeout: (fn: () => void, ms: number) => timers.push({ fn, ms }),
    kill: (_pid: number, sig: string) => kills.push(sig),
    env: {},
  });
  ctl.start({});
  timers.length = 0;
  ctl.stop();
  for (const t of timers.filter((x) => x.ms <= 12_000)) t.fn();
  const at12 = [...kills];
  for (const t of timers.filter((x) => x.ms > 12_000)) t.fn();
  return { at12, all: kills };
}

test("Stop on Windows: nothing is killed before the 20 s force; elsewhere SIGINT at 12 s as before", () => {
  assert.deepEqual(stopped("win32"), { at12: [], all: ["SIGKILL"] });
  assert.deepEqual(stopped("darwin"), { at12: ["SIGINT"], all: ["SIGINT", "SIGKILL"] });
});

test("keep awake: Windows only, from live until the call is no longer live, and only when the setting allows", async () => {
  const run = async (platform: string, allowed: boolean) => {
    const log: string[] = [];
    const awake = createKeepAwake({
      platform,
      allowed: async () => allowed,
      powerSaveBlocker: { start: (t: string) => (log.push("start " + t), 7), stop: (id: number) => log.push("stop " + id) },
    });
    for (const live of [false, true, true]) awake(live);
    await new Promise((r) => setImmediate(r));
    awake(false); // ended or crashed
    return log;
  };
  assert.deepEqual(await run("win32", true), ["start prevent-display-sleep", "stop 7"]);
  assert.deepEqual(await run("win32", false), []);
  assert.deepEqual(await run("darwin", true), []);
});
