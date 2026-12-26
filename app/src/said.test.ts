// A card the call already holds (moments/said.ts): an observer card that gives back the user's own line, or the line everybody just heard.
import "./test-setup.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { alreadySaid, pointWords, saidAloud, sameWord, type SaidLine } from "./moments/said.ts";
import { createAdmission } from "./moments/admission.ts";
import { DEFAULT_SCHEDULER, newSchedulerState } from "./moments/scheduler.ts";
import type { Moment } from "./moments/types.ts";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";

const NOW = 1_000_000;
const me = (text: string, ago = 5000): SaidLine => ({ side: "me", text, at: NOW - ago });
const them = (text: string, ago = 1000): SaidLine => ({ side: "them", text, at: NOW - ago });

test("the user already made the point, in English and in Hebrew", () => {
  const cases: [string, string][] = [
    ["I will name a backup contact before any holiday.", "I'll name a backup contact before I go on holiday."],
    ["ההזמנות שנכשלו שמורות ביומן, ואשלח לך רשימה.", "ההזמנות שנכשלו נשמרו ביומן, ואני אשלח את הרשימה."],
  ];
  for (const [say, line] of cases) assert.equal(alreadySaid(say, [me(line, 8000), them("Another thing.")], NOW), "you-said-it", say);
});

test("a line that only repeats what was just heard adds nothing; one with a new figure does", () => {
  const heard = [them("We go with Falcon Parcel, it has the lower price and the faster service.")];
  assert.equal(alreadySaid("Falcon Parcel chosen: lower price, faster service", heard, NOW), "just-said");
  assert.equal(alreadySaid("Falcon Parcel was 40 shekels in your notes, Heron Post 32", heard, NOW), undefined);
  const he = [them("בחרנו בנץ משלוחים, המחיר נמוך יותר והשירות מהיר יותר.")];
  assert.equal(alreadySaid("נץ משלוחים נבחרה, מחיר נמוך ושירות מהיר", he, NOW), "just-said");
});

test("a question made of the words of the call is a new point", () => {
  const heard = [them("The freeze of orders happens over a weekend.")];
  assert.equal(alreadySaid("Which weekend is the freeze of orders?", heard, NOW), undefined);
});

test("an answer that takes up the new question is not old, and a figure nobody said is new", () => {
  const mine = me("The response times are in the contract, and I will send them to you.", 8000);
  assert.equal(
    alreadySaid("Night response times are in the contract; I will send them", [mine, them("And how fast do you react at night.")], NOW, true),
    undefined,
  );
  assert.equal(alreadySaid("The response times are in the contract, I will send them", [mine, them("Our director has a wish as well.")], NOW), "you-said-it");
  assert.equal(alreadySaid("The latest design file is v7", [them("I am not sure which design file is the latest. I have v5 open.")], NOW), undefined);
});

test("short cards and lines from long ago are not judged", () => {
  assert.equal(alreadySaid("Tuesday works.", [me("Tuesday works for me.")], NOW), undefined);
  assert.equal(alreadySaid("The backup runs every night at three", [me("The backup runs every night at three.", 90_000)], NOW), undefined);
});

test("a figure is the same figure or another one, never a near one", () => {
  assert.ok(sameWord("confirm", "confirmed"));
  assert.ok(sameWord("מחיר", "המחיר"));
  assert.ok(!sameWord("4000", "400"));
  assert.ok(!sameWord("price", "prize"));
  assert.deepEqual(pointWords("It is $4,000, or 99.95 percent"), ["4000", "99.95", "percent"]);
});

test("a request that names the user keeps its answer, although it has no question mark and the words are from the call", () => {
  const verdict = (line: string) => {
    let state = newSchedulerState(NOW);
    const admission = createAdmission({
      now: () => NOW,
      cfg: DEFAULT_SCHEDULER,
      state: { get: () => state, set: (s) => void (state = s) },
      facts: () => ({
        memVer: 1,
        kind: "other",
        directTurn: 1,
        observerTurn: 1,
        lines: [them("The harbour offices have the training next month.", 6000), them(line)],
        namesUser: (t) => t.includes("Dan"),
      }),
      learned: () => undefined,
    });
    const m: Moment = { tag: "ANS", value: 3, aim: "me", conf: "high", say: "The harbour offices have the training next month", why: "", more: [] };
    return admission.decide(m, { source: "observer", turnId: 1, cardId: "o1-m", lineAt: NOW });
  };
  assert.equal(verdict("Dan can you tell us which offices have the training").action, "show");
  assert.deepEqual([verdict("And the weather is fine there.").action, verdict("And the weather is fine there.").reason], ["drop", "just-said"]);
});

test("the user said the card: most of its words and every figure, in English and in Hebrew", () => {
  const cases: [string, string, boolean][] = [
    ["We expect 40,000 visits a month at first", "Right now we expect about 40,000 visits every month.", true],
    ["We expect 40,000 visits a month at first", "We expect about 30,000 visits every month.", false],
    ["הגיבוי רץ כל לילה ונשמר שלושים יום", "כן, הגיבוי רץ בכל לילה והוא נשמר לשלושים יום.", true],
    ["The backup runs every night and is kept for a month", "Let me look at the invoice first.", false],
    ["Tuesday works.", "Tuesday works for me.", false],
  ];
  for (const [say, line, want] of cases) assert.equal(saidAloud(say, line), want, line);
});

let e: Engine;
before(async () => {
  e = await setupEngine();
});
after(() => e?.stop());
const reply = (say: string) => `ANS\nVALUE: 3\nAIM: me\nCONF: high\nSAY: ${say}\nWHY: test`;

test("the observer gives back the user's own answer: no card, and the reason is in the log", async () => {
  await e.reset();
  e.say("me", "I will send the signed contract and the invoice after our call.");
  await e.vc.advance(3000);
  const line = "Fine, and the photographer comes to the clinic next week as well.";
  e.pm.reply({ role: "observer", lastLine: line }, reply("I will send the signed contract and invoice after the call"), { ms: 200 });
  e.say("them", line);
  await e.vc.advance(6000);
  assert.ok(!e.screen().some((c) => /signed contract/.test(String(c.say))), JSON.stringify(e.screen()));
  assert.ok(!e.st.m.sched.shown.length, "it is not in the history of shown cards");
});

test("a direct question keeps its answer, also when the user said it a moment ago", async () => {
  await e.reset();
  e.say("me", "The backup of the whole site runs every night.");
  await e.vc.advance(3000);
  const q = "Sorry, how often does the backup of the site run?";
  e.pm.reply({ role: "moment", lastLine: q }, reply("The backup of the whole site runs every night"), { ms: 200 });
  e.say("them", q);
  await e.vc.advance(3000);
  assert.ok(e.screen().some((c) => /every night/.test(String(c.say))));
});

test("the user says the answer: the card closes as answered, once, and the main place is free; another line leaves it", async () => {
  await e.reset();
  const q = "How often does the backup of the site run?";
  e.pm.reply({ role: "moment", lastLine: q }, reply("The backup of the whole site runs every night"), { ms: 200 });
  e.say("them", q);
  await e.vc.advance(3000);
  const card = () => e.screen().find((c) => /every night/.test(String(c.say)))!;
  e.say("me", "One second, let me open the plan.");
  await e.vc.advance(1500);
  assert.equal(card().closes, undefined);
  assert.equal(e.st.m.sched.hero?.id, card().id);
  e.say("me", "The backup of the site runs every night.");
  await e.vc.advance(1500);
  assert.equal(card().closes, "answered");
  assert.equal(e.st.m.sched.hero, undefined);
  assert.ok(e.st.m.sched.shown.length, "it stays in the history, so it does not come again");
  const n = e.rows.length;
  e.say("me", "The backup of the site runs every night.");
  await e.vc.advance(1500);
  assert.ok(!e.rows.slice(n).some((r) => r.id === card().id), "no second closing row");
});
