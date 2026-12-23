// A memory result counts only while its recording, the code and the calls are the ones it was made with, and its summary is counted again.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryInputs, readMemoryResult, writeMemoryResult } from "../qa/evidence.ts";
import { runMemoryEval, CLASSES, type MemoryEvalResult } from "../qa/memory-eval.ts";

test("a memory result is read only when it can be checked, and its totals are computed from the counts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wm-ev-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rec = join(dir, "memory.cassette.json");
  const file = join(dir, "result.json");
  writeFileSync(rec, "{}");
  const run = { ...(await runMemoryEval({ mode: "fake" })), mode: "model" } as MemoryEvalResult; // the shape of a model run; its numbers are not the point here
  const good = writeMemoryResult(file, run, rec);
  assert.equal(good.inputs, memoryInputs());
  assert.ok(Math.abs(good.worstF1 - Math.min(...CLASSES.filter((c) => run.byClass[c].expected).map((c) => run.byClass[c].f1))) < 1e-9);
  assert.equal(readMemoryResult(file).worstF1, good.worstF1);
  const edit = (x: object) => writeFileSync(file, JSON.stringify({ ...JSON.parse(JSON.stringify(good)), ...x }));
  edit({ worstF1: 0.99, facts: 999 });
  assert.deepEqual([readMemoryResult(file).worstF1, readMemoryResult(file).facts], [good.worstF1, good.facts], "a typed summary is not trusted");
  edit({ inputs: "0" });
  assert.throws(() => readMemoryResult(file), /changed since/);
  edit({ cases: 1 });
  assert.throws(() => readMemoryResult(file), /covers 1 of/);
  edit({ cassette: undefined });
  assert.throws(() => readMemoryResult(file), /names no recording/);
  edit({ byClass: { ...good.byClass, promises: { ...good.byClass.promises, tp: 10_000 } } });
  assert.throws(() => readMemoryResult(file), /not possible/);
  writeFileSync(file, JSON.stringify(good));
  writeFileSync(rec, readFileSync(rec, "utf8") + " ");
  assert.throws(() => readMemoryResult(file), /has changed since/);
  rmSync(rec);
  assert.throws(() => readMemoryResult(file), /cannot be checked/);
});
