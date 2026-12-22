// The menu-bar app counts a prepared meeting as used when the engine says the call memory is on disk, so a call that dies later still counts.
import "./test-setup.ts";
process.env.WINGMAN_CONTROL = "1";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setupEngine } from "./testkit/engine-inproc.ts";

test("the first saved memory of a live call is announced once", async (t) => {
  const lines: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", ((chunk: string | Uint8Array, ...rest: []) => {
    if (String(chunk).includes('"ev":"memory"')) lines.push(String(chunk));
    return write(chunk, ...rest);
  }) as typeof process.stdout.write);
  const e = await setupEngine({ "memory.enabled": true });
  t.after(() => e.vc.uninstall());
  const coach = await import("./engine/coach.ts");
  const loop = coach.memoryLoop();
  assert.ok(loop, "the call has a memory");
  assert.ok(existsSync(join(e.boot.log.dir, "session.json")));
  await coach.flushMemory();
  await coach.flushMemory();
  assert.deepEqual(lines, ['\n@@wingman {"ev":"memory"}\n']);
});
