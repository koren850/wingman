// The notes of a plan reach the engine cut into lines, and single lines are copied to the prompt notes and the memory. A heading in them must still count.
import "./test-setup.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setupEngine } from "./testkit/engine-inproc.ts";

const dir = mkdtempSync(join(tmpdir(), "wingman-plan-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("a client named in the plan's notes owns the lines below it, also after the memory took a copy of each line", async () => {
  const brief = join(dir, "brief.yaml");
  writeFileSync(brief, 'goal: "Renew the contract"\nnotes: ["Client: Globex", "Hosting is $500 per month.", "Support is $90 per hour."]\n');
  const e = await setupEngine({}, { brief });
  try {
    e.moments.ensureSeeded();
    assert.ok(
      e.st.m.mem.facts.some((f) => /\$500/.test(f.text)),
      "the memory has its own copy",
    );
    const ok = (q: string, say: string) => e.moments.sayAllowed({ tag: "ANS", say, conf: "high", more: [], value: 3, aim: "me" } as never, q, "en").ok;
    assert.equal(ok("How much is Acme hosting?", "Acme hosting is $500 per month."), false);
    assert.equal(ok("How much is Globex hosting?", "Globex hosting is $500 per month."), true);
    assert.equal(ok("How much is support?", "Support is $90 per hour."), true);
  } finally {
    e.stop();
  }
});
