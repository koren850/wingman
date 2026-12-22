// A spoken question to Wingman is answered with what the call has learned, not only with the last lines.
import "./test-setup.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { setupEngine } from "./testkit/engine-inproc.ts";
import { emptyMemory } from "./session/types.ts";

let e: Awaited<ReturnType<typeof setupEngine>> | undefined;
after(() => e?.stop());

test("the own-question request carries a fact that is no longer in the last lines", async () => {
  e = await setupEngine({ "assist.answerMe": "always" });
  e.st.m.mem = { ...emptyMemory(1), ver: 1, facts: [{ id: "f1", text: "the archive runs on the Juniper shelf", at: 1, src: "call" }] };
  for (let i = 0; i < 20; i++) e.say("them", `we went over item ${i} of the plan`);
  await e.vc.advance(5_000);
  e.say("me", "what did they say about where the archive runs?");
  await e.vc.advance(5_000);
  const asked = e.pm.calls.filter((c) => c.view.role !== "memory" && JSON.stringify(c.view).includes("where the archive runs?"));
  assert.ok(asked.length, "the question reached a model");
  assert.ok(
    asked.some((c) => JSON.stringify(c.view).includes("Juniper shelf")),
    "with the call memory",
  );
});
