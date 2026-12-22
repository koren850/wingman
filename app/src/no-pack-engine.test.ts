// A user without an answer pack (the default, and the "empty" starter pack) must get AI answers for the whole call. An empty pack was read as a broken one:
// after about a minute the supervisor went to its last rung and every question was dropped. The real engine on the virtual clock; the model is a fake.
import "./test-setup.ts";
delete process.env.WINGMAN_EXAMPLE_PACK; // the tests' own pack: without it the bank is empty, as on a fresh install
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { setupEngine } from "./testkit/engine-inproc.ts";

const e = await setupEngine();
after(() => e.stop());

test("no answer pack: the AI still answers a question three minutes into the call", async () => {
  await e.reset(0);
  e.pm.reply({ role: ["moment", "observer"] }, "TAG: ANS\nVALUE: 3\nAIM: me\nSAY: Backups run every night.\nWHY: Asked.", { ms: 400 });
  assert.equal(e.boot.bank.length, 0, "this test needs an empty bank");
  for (let i = 0; i < 9; i++) {
    e.say(i % 2 ? "me" : "them", `This is line number ${i + 1} of a normal call.`);
    await e.vc.advance(20_000);
  }
  const { currentPause } = await import("./engine/degrade.ts");
  assert.equal(currentPause(), undefined);
  assert.equal((e.boot.sup as unknown as { rung: number }).rung, 0);
  const from = e.say("them", "How often do you make a backup of the site?");
  await e.vc.advance(5000);
  assert.ok(
    e.rows.some((r) => r.type === "card" && r.t >= from && String(r.say).includes("Backups run every night")),
    "the question got its answer",
  );
});
