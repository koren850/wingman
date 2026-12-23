// Voices nobody has named: the notes updater tells them apart, and what it noted under a number gets the name later.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext } from "./context/build.ts";
import { MemoryLoop, DEFAULT_MEMORY_CONFIG } from "./engine/memory.ts";
import { applyPatch } from "./session/patch.ts";
import { summarizeCall } from "./session/people.ts";
import { emptyMemory, type SessionMemory } from "./session/types.ts";

test("three voices with no introductions reach the updater as three speakers", async () => {
  const prompts: string[] = [];
  let now = 0;
  const loop = new MemoryLoop(
    { now: () => now, run: async (r) => (prompts.push(r.ctx.messages[0].content), { text: "{}" }), save: () => {}, sendView: () => {}, log: () => {} },
    { ...DEFAULT_MEMORY_CONFIG, enabled: true },
    emptyMemory(0),
  );
  for (const spk of [1, 2, 3])
    loop.addLine({ side: "them", spk, text: `I will send part ${spk} of the plan by Friday and then we can go over it together next week` });
  now = 120_000;
  loop.tick();
  await new Promise((r) => setImmediate(r));
  for (const n of [1, 2, 3]) assert.match(prompts.join(), new RegExp(`them \\(Speaker ${n}\\): I will send part ${n}`));
  assert.match(prompts.join(), /set who to/);
  // a moment call's tail labels them the same way, a named voice keeps its name
  const tail = buildContext({
    role: "moment",
    roleInstructions: "x",
    memory: emptyMemory(0),
    trigger: "t",
    rawLines: [
      { side: "them", spk: 2, text: "hi" },
      { side: "them", spk: 3, name: "Noa", text: "yo" },
    ],
  }).messages[0].content;
  assert.match(tail, /them \(Speaker 2\): hi\nthem \(Noa\): yo/);
});

test("a number is never a person, and takes the name once the voice has one", () => {
  const start = emptyMemory(0);
  const added = applyPatch(
    start,
    {
      add: { commitments: [{ who: "Speaker 2", what: "send the plan" }] },
      roster: [
        { name: "Speaker 2", side: "them" },
        { name: "Noa", side: "them" },
      ],
    },
    { now: 1 },
  ).mem;
  assert.deepEqual(
    added.roster.map((p) => p.name),
    ["Noa"],
  );
  assert.equal(summarizeCall("01A", 1, added)!.call.promises[0].who, "them");
  let saved: SessionMemory | undefined;
  const loop = new MemoryLoop(
    { now: () => 1, run: async () => ({ text: "{}" }), save: (m) => (saved = m), sendView: () => {}, log: () => {} },
    DEFAULT_MEMORY_CONFIG,
    added,
  );
  assert.equal(
    loop.nameVoices(() => undefined),
    false,
  );
  assert.equal(
    loop.nameVoices((n) => (n === 2 ? "Dana" : undefined)),
    true,
  );
  assert.equal(saved!.commitments[0].who, "Dana");
  assert.equal(saved!.ver, added.ver + 1);
});

test("a voice that gets its name late also gets it on the items a long meeting moved to the archive", () => {
  let mem = emptyMemory(0);
  for (let i = 1; i <= 25; i++) mem = applyPatch(mem, { add: { commitments: [{ who: "Speaker 2", what: `send part ${i} of the plan` }] } }, { now: i }).mem;
  assert.ok(mem.archive!.commitments.length > 0);
  let saved: SessionMemory | undefined;
  const loop = new MemoryLoop(
    { now: () => 99, run: async () => ({ text: "{}" }), save: (m) => (saved = m), sendView: () => {}, log: () => {} },
    DEFAULT_MEMORY_CONFIG,
    mem,
  );
  assert.equal(
    loop.nameVoices((n) => (n === 2 ? "Dana" : undefined)),
    true,
  );
  const all = [...saved!.commitments, ...saved!.archive!.commitments];
  assert.equal(all.length, 25);
  assert.ok(all.every((c) => c.who === "Dana"));
});
