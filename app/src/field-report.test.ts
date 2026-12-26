// What a field report needs: why a card did not show, with no speech or names; and a log that survives the next call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { safeEvent } from "./diagnose.ts";
import { ROOT } from "./env.ts";

const { createController } = createRequire(import.meta.url)("../tray/controller.cjs");
const SPOKEN = "Quartzfield wants the discount";

test("diagnose keeps the decision rows with codes and numbers only", () => {
  const rows = [
    { type: "moment.decision", turnId: "t1", value: 2, threshold: 3, action: "drop", reason: "below-bar", text: SPOKEN },
    { type: "moment.skip", turnId: "t2", source: "observer", why: SPOKEN },
    { type: "moment.skip", turnId: "t3", source: "observer", why: "model-skip" },
    { type: "moment.dropped", tag: "ANS", reason: "per-minute-cap", why: SPOKEN },
    { type: "detect", isQuestion: true, reason: "about:Quartzfield", text: SPOKEN },
    { type: "guard", turnId: "t4", rule: "price", say: SPOKEN },
    { type: "intake.drop", side: "them", why: "noise-only", text: SPOKEN },
    { type: "ask.error", turnId: "t5", error: `bad reply "${SPOKEN}"` },
  ];
  const kept = rows.map((r) => safeEvent(r)!);
  assert.equal(kept.filter(Boolean).length, rows.length);
  assert.doesNotMatch(JSON.stringify(kept), /Quartzfield|discount/);
  assert.equal(kept[0].value, 2);
  assert.equal(kept[0].turnId, "t1");
  assert.equal(kept[2].why, "model-skip");
  assert.equal(kept[3].reason, "per-minute-cap");
});

test("diagnose drops the text of a health bar, which can name a device", () => {
  for (const text of ["Dana Levi's AirPods is the microphone", "המיקרופון הוא ה-AirPods של דנה"]) {
    const out = safeEvent({ type: "health", id: "bluetooth", level: "amber", text })!;
    assert.deepEqual([out.id, out.level, out.text], ["bluetooth", "amber", undefined]);
  }
});

test("the log of the call before survives a new start and names no client", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-log-")),
    logPath = join(dir, "tray.log");
  const children: (EventEmitter & { stdout: EventEmitter })[] = [];
  const spawn = () => {
    const c = Object.assign(new EventEmitter(), {
      pid: 1,
      stdin: { writable: true, write: () => true, on: () => {} },
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => true,
    });
    children.push(c);
    return c;
  };
  const ctl = createController({ spawn, root: ROOT, env: {}, logPath, tmpDir: dir, setTimeout: () => 0 });
  ctl.start({});
  children[0].stdout.emit("data", Buffer.from('@@wingman {"ev":"waiting","id":"FIRST"}\n@@wingman {"ev":"health","id":"x","text":"Quartzfield"}\n'));
  children[0].emit("exit", 0);
  ctl.start({});
  const before = readFileSync(join(dir, "tray.1.log"), "utf8");
  assert.match(before, /FIRST/);
  assert.match(before, /health/);
  assert.doesNotMatch(before, /Quartzfield/);
});
