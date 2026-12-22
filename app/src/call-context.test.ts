// The summary, the own-question prompt and the kind come from the call memory, and only the user or a plan can set "interview".
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPatch, setMode } from "./session/patch.ts";
import { saveMemory } from "./session/store.ts";
import { buildPrompt, frameFromMemory, kindGuidance, loadCallData, parseSummary } from "./summary.ts";
import { missedMust } from "./frame.ts";
import { emptyMemory, type SessionMemory } from "./session/types.ts";

test("a model patch cannot set interview; the user can", () => {
  const guess = applyPatch(emptyMemory(1), { kind: "interview", topic: "roles" }, { now: 2 });
  assert.equal(guess.mem.kind, "other");
  assert.equal(guess.mem.topic.now, "roles");
  assert.equal(applyPatch(emptyMemory(1), { kind: "interview" }, { now: 2 }).applied, false);
  assert.equal(setMode(emptyMemory(1), "interview", 2)?.kind, "interview");
});

test("a summary rebuilt from a saved team call names the person and lists what was not covered", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-ctx-"));
  const mem: SessionMemory = {
    ...emptyMemory(1),
    kind: "team",
    roster: [{ id: "p1", name: "Noa", side: "them" }],
    mustCover: [{ id: "m1", text: "the release date", done: false }],
  };
  saveMemory(dir, mem);
  writeFileSync(join(dir, "transcript.jsonl"), JSON.stringify({ ch: "them", text: "let us look at the board" }) + "\n");
  const d = loadCallData(dir);
  assert.equal(d.frame?.kind, "team");
  assert.ok(kindGuidance(d.frame?.kind));
  const prompt = buildPrompt(d, "en");
  assert.match(prompt, /Noa: let us look at the board/);
  assert.ok(!prompt.includes("לקוח:"));
  assert.deepEqual(
    missedMust(d.frame).map((m) => m.item),
    ["the release date"],
  );
  assert.equal(parseSummary({ nextSteps: [{ who: "client", what: "reply" }] }, { frame: d.frame })?.nextSteps[0].who, "Noa");
});

test("an unknown kind is left as before", () => {
  assert.equal(frameFromMemory(emptyMemory(1)), undefined);
});
