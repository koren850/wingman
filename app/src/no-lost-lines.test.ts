// Nothing is lost on the way into the call memory: a backlog is read oldest first, a bad item costs only itself, and owners stay apart.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MEMORY_CONFIG, MemoryLoop, type MemoryDeps, type MemoryRequest } from "./engine/memory.ts";
import { modelMessages } from "./context/build.ts";
import { applyPatch } from "./session/patch.ts";
import { mergeWrapFields } from "./summary-wrapup.ts";
import { emptyMemory, withArchive } from "./session/types.ts";

function loop(run: (req: MemoryRequest) => string) {
  let now = 1_000_000;
  const events: Record<string, unknown>[] = [];
  const deps: MemoryDeps = {
    now: () => now,
    run: async (req) => ({ text: run(req) }),
    save: () => {},
    sendView: () => {},
    log: (_s, row) => void events.push(row),
  };
  const m = new MemoryLoop(deps, DEFAULT_MEMORY_CONFIG, emptyMemory(now));
  const pass = async (ms: number) => {
    now += ms;
    m.tick();
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return { m, events, pass };
}
const said = (req: MemoryRequest): string[] => JSON.stringify(modelMessages(req.ctx)).match(/marker\d+(?= and then)/g) ?? [];
const speak = (m: MemoryLoop, n: number) => {
  for (let i = 0; i < n; i++) m.addLine({ side: i % 2 ? "me" : "them", text: `marker${i} and then we talked about the storage plan for the north office` });
};

test("after an outage every line is in exactly one successful request, oldest first", async () => {
  let down = true;
  const seen: string[] = [];
  const t = loop((req) => {
    if (req.role !== "memory") return "{}";
    if (down) throw new Error("offline");
    seen.push(...said(req));
    return "{}";
  });
  speak(t.m, 300);
  for (let i = 0; i < 10; i++) await t.pass(60_000);
  down = false;
  for (let i = 0; i < 60; i++) await t.pass(9_000);
  assert.deepEqual(
    seen,
    Array.from({ length: 300 }, (_, i) => `marker${i}`),
  );
});

test("the last pass at Stop reads the whole backlog", async () => {
  const seen: string[] = [];
  const t = loop((req) => (seen.push(...said(req)), "{}"));
  speak(t.m, 300);
  await t.m.finalPass(60_000);
  assert.equal(seen.length, 300);
});

test("a cut-off answer gets more room the second time, a good one does not", async () => {
  const long: (boolean | undefined)[] = [];
  const t = loop((req) => (long.push(req.long), long.length === 1 ? '{"add":{"decisions":[{"text":"we go' : "{}"));
  speak(t.m, 5);
  await t.pass(30_000);
  await t.pass(30_000);
  speak(t.m, 5);
  await t.pass(30_000);
  assert.deepEqual(long, [undefined, true, undefined]);
});

test("a bad item, field or key costs only itself; 14 promises and a decision all apply", () => {
  const commitments = Array.from({ length: 14 }, (_, i) => ({ who: "Dana", what: `task ${i}` }));
  const r = applyPatch(emptyMemory(1), { add: { commitments, decisions: [{ text: "ship in May" }] } }, { now: 2 });
  assert.equal(r.mem.commitments.length, 14);
  assert.equal(r.mem.decisions.length, 1);
  const bad = applyPatch(
    emptyMemory(1),
    {
      add: { numbers: [{ what: "seats", value: "40" }, { what: "no value" }], commitments: [{ who: "me", what: "send it", to: "Dana" }], people: [] },
      add_x: 1,
    },
    { now: 2 },
  );
  assert.equal(bad.mem.numbers.length, 1);
  assert.equal(bad.mem.commitments.length, 1);
  assert.equal(bad.notes.length, 4);
  assert.equal(applyPatch(emptyMemory(1), { add: { numbers: [{ what: "x" }] } }, { now: 2 }).applied, false);
  assert.equal(withArchive(r.mem).commitments.length, 14);
});

test("the same task for different people stays several next steps", () => {
  let m = emptyMemory(1);
  m = applyPatch(
    m,
    {
      add: {
        commitments: [
          { who: "Dana Levi", what: "send the report" },
          { who: "Yossi", what: "send the report" },
        ],
      },
    },
    { now: 2 },
  ).mem;
  const model = (who: string, what: string) => ({ summary: [], decisions: [], openQuestions: [], followUpEmail: "", nextSteps: [{ who, what }] });
  assert.deepEqual(
    mergeWrapFields(model("Noa", "send the report to the board"), m, "en").nextSteps.map((n) => n.who),
    ["Noa", "Dana Levi", "Yossi"],
  );
  assert.deepEqual(
    mergeWrapFields(model("Dana", "send the report to the board"), m, "en").nextSteps.map((n) => n.who),
    ["Dana", "Yossi"],
  );
  assert.equal(mergeWrapFields(model("לקוח", "send the report"), m, "en").nextSteps.length, 2, "an unnamed step stands for one of them only");
});

test("wrap-up: a question or task the model wrote in other words is listed once, and none of the memory's is lost", () => {
  const m = applyPatch(
    emptyMemory(1),
    {
      add: {
        openQuestions: [
          "How much does the business plan cost per month?",
          "Does the business plan include daily backups?",
          "Can you match the competitor's $99 offer?",
          "What is the price of the basic plan?",
          "What is the price of the premium plan?",
        ].map((text) => ({ asker: "Dana", to: "me", text })),
        commitments: [
          { who: "them", what: "Dana sends the passwords for the sites" },
          { who: "me", what: "send the contract to Levi" },
        ],
      },
    },
    { now: 2 },
  ).mem;
  const base = { summary: ["x"], decisions: [], followUpEmail: "" };
  const w = mergeWrapFields(
    {
      ...base,
      openQuestions: [
        "Monthly cost of the business plan.",
        "Whether the business plan includes daily backups.",
        "Whether we can match the competitor's $99 offer.",
        "Whether we can match the competitor's $89 offer.",
        "Who owns the domain names",
      ],
      nextSteps: [
        { who: "Dana", what: "Send the passwords for the sites." },
        { who: "אני", what: "send the contract to Dana" },
      ],
    },
    m,
    "en",
  );
  for (const q of m.openQuestions) assert.ok(w.openQuestions.includes(q.text), q.text);
  assert.equal(w.openQuestions.length, 7, w.openQuestions.join("\n")); // the five, the other price and the domain names
  assert.deepEqual(
    w.nextSteps.map((n) => n.what),
    ["Send the passwords for the sites.", "send the contract to Dana", "send the contract to Levi"],
  );
});
