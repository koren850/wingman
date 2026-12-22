// Practice opens the answer window on a one-screen laptop; a real call never gets that permission.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";

const { createController } = createRequire(import.meta.url)("../tray/controller.cjs");

test("only the practice call may use the one screen", () => {
  const envs: Record<string, string>[] = [];
  const spawn = (_c: string, _a: string[], o: { env: Record<string, string> }) => {
    envs.push(o.env);
    return Object.assign(new EventEmitter(), {
      pid: 1,
      stdin: { writable: true, write: () => true, on: () => {} },
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => true,
    });
  };
  const make = () => createController({ spawn, root: ROOT, env: {}, tmpDir: mkdtempSync(join(tmpdir(), "wm-one-")), setTimeout: () => 0 });
  make().start({});
  make().practice();
  assert.equal(envs[0].WINGMAN_ALLOW_PRIMARY, undefined);
  assert.equal(envs[1].WINGMAN_ALLOW_PRIMARY, "1");
});
