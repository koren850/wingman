// After an update the microphone and system sound are checked again: the card is due until that free check passed or was put off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";

const require = createRequire(import.meta.url);
const { startMarker, soundCheck } = require("../tray/upgrade.cjs");
const { createController } = require("../tray/controller.cjs");

test("an install that was in use is due after the update; a new one is not until the next version", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-sound-"));
  const at = (data: string, version: string, platform = "darwin") => soundCheck({ dataDir: join(dir, data), version, platform });
  mkdirSync(join(dir, "old", "calls", "c1"), { recursive: true });
  writeFileSync(join(dir, "old", "calls", "c1", "call.json"), "{}");
  for (const d of ["old", "new"]) startMarker(join(dir, d), join(dir, "no-settings.yaml"), "0.0.3");
  assert.equal(at("old", "0.0.3").due(), true);
  assert.equal(at("old", "0.0.3", "win32").due(), false);
  assert.equal(at("new", "0.0.3").due(), false);
  assert.equal(at("new", "0.0.4").due(), true);
  at("old", "0.0.3").done();
  assert.equal(at("old", "0.0.3").due(), false);
});

test("the sound check runs doctor --audio, waits for a readiness check and does not replace its result", async () => {
  const runs: { args: string[]; child: EventEmitter & { stdout: EventEmitter } }[] = [];
  const spawn = (_cmd: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      pid: 1,
      stdin: { writable: true, write: () => true, on: () => {} },
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => true,
    });
    runs.push({ args, child });
    return child;
  };
  const ctl = createController({ spawn, root: ROOT, env: {}, setTimeout: () => 0, clearTimeout: () => {}, kill: () => {} });
  const end = (i: number, verdict: string) => {
    runs[i].child.stdout.emit("data", Buffer.from(verdict + "\n"));
    runs[i].child.emit("exit", 0);
  };
  const readiness = ctl.runDoctor({ offline: true }),
    sound = ctl.runDoctor({ audio: true });
  assert.equal(runs.length, 1, "one check at a time");
  end(0, "NOT READY: no key");
  assert.equal((await readiness).ok, false);
  await new Promise((r) => setImmediate(r));
  assert.ok(runs[1].args.includes("--audio"));
  end(1, "READY");
  assert.equal((await sound).ok, true);
  assert.equal(ctl.getState().doctor.ok, false, "the readiness result stays");
});
