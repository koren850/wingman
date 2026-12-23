// Attached files reach the model: small ones whole, every chunk under its own file name, and Prepare says when it read only part.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backgroundChunks } from "./attachments.ts";
import { buildContext } from "./context/build.ts";
import { runDigest } from "./digest.ts";
import { DEFAULT_ASK_CFG, runAsk } from "./session/ask.ts";
import { emptyMemory } from "./session/types.ts";

const ctxFor = (files: { name: string; text: string }[], trigger: string, role: "moment" | "ask" | "observer" = "moment") =>
  buildContext({
    role,
    roleInstructions: "Answer.",
    memory: emptyMemory(0),
    rawLines: [{ side: "them", text: trigger }],
    trigger,
    shared: { filesWhole: true, digest: { roster: [], agenda: [], facts: [], likelyQuestions: [], chunks: backgroundChunks(files) } },
  });

const PRICE = { name: "price list", text: "Hosting plan: 120 dollars per month. Setup fee: 300 dollars." };
const NOTES = { name: "meeting notes", text: "The contract ends in March. Support answers within one day." };
const HE = { name: "מחירון", text: "אחסון: 450 שקלים בחודש. דמי הקמה: 900 שקלים." };

test("one, two or three small files are all sent, whatever the question shares with them", () => {
  for (const files of [[PRICE], [PRICE, NOTES], [PRICE, NOTES, HE]])
    for (const role of ["moment", "ask"] as const) {
      const c = ctxFor(files, "how much is the hosting plan", role);
      for (const f of files) assert.ok(c.messages[0].content.includes(f.text), `${files.length} files, ${role}: ${f.name}`);
    }
  assert.match(ctxFor([HE], "כמה עולה האחסון בחודש?").messages[0].content, /450 שקלים/);
});

test("a line that is no direct question also sees small files, and searches nothing in a large set", () => {
  assert.ok(ctxFor([PRICE], "we also need the setup", "observer").messages[0].content.includes(PRICE.text));
  const big = Array.from({ length: 40 }, (_, i) => ({ name: `file ${i}`, text: `Setup ${i}. ${"word ".repeat(400)}` }));
  assert.deepEqual(ctxFor(big, "we also need the setup", "observer").record.chunks, []);
});

test("every chunk carries its own file name, in the prompt and in the card record", () => {
  const long = { name: "offer", text: Array.from({ length: 40 }, (_, i) => `Line ${i}: the offer covers migration step ${i} and testing.`).join("\n\n") };
  const chunks = backgroundChunks([long, PRICE]);
  assert.ok(chunks.length > 2);
  for (const c of chunks) assert.equal(c.source, c.text.includes("Hosting plan") ? "price list" : "offer");
  const c = ctxFor([PRICE, NOTES], "when does the contract end");
  assert.match(c.messages[0].content, /\[meeting notes 2\.1\]/);
  assert.deepEqual(c.record.sources?.map((s) => s.src).sort(), ["meeting notes", "price list"]);
});

test("a large set of files is still searched: unrelated text stays out", () => {
  const big = {
    name: "manual",
    text: Array.from({ length: 200 }, (_, i) => `Section ${i}: the warehouse scanner prints a label for shelf ${i}.`).join("\n\n"),
  };
  assert.doesNotMatch(ctxFor([big], "did you see the football yesterday").messages[0].content, /<background_files>/);
});

test("Prepare reports the texts that were too long to read in one go", async () => {
  const env = { registry: { resolve: async () => ({}) } as never, models: ["anthropic:x"], generate: (async () => ({ text: "{}" })) as never };
  const he = "שלום לכולם, זו שורה ארוכה על הפרויקט. ".repeat(300);
  const all = await runDigest({ text: "Goal: price", files: [{ name: "a", text: he }] }, env);
  assert.equal(all.cut, undefined);
  const over = await runDigest({ files: ["a", "b", "c"].map((name) => ({ name, text: he })) }, env);
  assert.ok(over.cut?.includes("c") && !over.cut.includes("a"), String(over.cut));
});

test("a typed question reads the attached files, and may state their figures", async () => {
  let prompt = "";
  const env = {
    registry: {} as never,
    models: ["anthropic:x"],
    cfg: DEFAULT_ASK_CFG,
    memory: emptyMemory(0),
    lines: [{ side: "them" as const, text: "So what about hosting?" }],
    shared: { filesWhole: true, digest: { roster: [], agenda: [], facts: [], likelyQuestions: [], chunks: backgroundChunks([PRICE]) } },
    labels: { offline: "offline", noCall: "not said", nothing: "nothing" },
  };
  const r = await runAsk(
    {
      ...env,
      registry: { resolve: async () => ({}) } as never,
      stream: ((o: { messages: unknown }) => {
        prompt = JSON.stringify(o.messages);
        return {
          textStream: (async function* () {
            yield "SRC: call\nANSWER: Hosting is 120 dollars a month.";
          })(),
          usage: Promise.resolve({}),
          providerMetadata: Promise.resolve({}),
        };
      }) as never,
    },
    "what is the hosting price?",
  );
  assert.match(prompt, /Setup fee: 300/);
  assert.equal(r.text, "Hosting is 120 dollars a month.");
});

test("a typed question reads the notes typed during the call, and may state their figures", async () => {
  let prompt = "";
  const r = await runAsk(
    {
      registry: { resolve: async () => ({}) } as never,
      models: ["anthropic:x"],
      memory: emptyMemory(0),
      lines: [{ side: "them", text: "So what about the budget?" }],
      notes: ["the budget is 40000"],
      labels: { offline: "offline", noCall: "not said", nothing: "nothing" },
      stream: ((o: unknown) => {
        prompt = JSON.stringify(o);
        return {
          textStream: (async function* () {
            yield "SRC: call\nANSWER: The budget is 40000.";
          })(),
          usage: Promise.resolve({}),
          providerMetadata: Promise.resolve({}),
        };
      }) as never,
    },
    "what is the budget?",
  );
  assert.match(prompt, /the budget is 40000/);
  assert.equal(r.text, "The budget is 40000.");
});
