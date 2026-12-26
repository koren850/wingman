// An answer the user is reading stays: a check-in does not cancel it, an observer card does not push it off at once, and a guess is a chip
// beside the prepared card, not instead of it.
import "./test-setup.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";
import { DEFAULT_SCHEDULER, decide, newSchedulerState, recordShown, type ScheduledMoment } from "./moments/scheduler.ts";

let e: Engine;
before(async () => {
  e = await setupEngine();
});
after(() => e?.stop());

const reply = (say: string, extra = "") => `ANS\nVALUE: 3\nAIM: me\n${extra}SAY: ${say}\nWHY: test`;
const Q = "Which databases can the reporting tool connect to?";

test("a check-in while the answer is still being written does not cancel it", async () => {
  await e.reset();
  e.pm.reply({ role: "moment", lastLine: "Does that make sense?" }, "SKIP\nWHY: a check-in", { ms: 300 });
  e.pm.reply({ role: "moment", lastLine: "databases" }, reply("Postgres and MySQL are both supported"), { ms: 3000 });
  e.say("them", Q);
  await e.vc.advance(500);
  e.say("them", "Does that make sense?");
  await e.vc.advance(10_000);
  assert.ok(
    e.screen().some((c) => String(c.say).includes("Postgres")),
    JSON.stringify(e.screen()),
  );
});

test("a short follow-up with a real answer still replaces the older one", async () => {
  await e.reset();
  e.pm.reply({ role: "moment", lastLine: "And the backups?" }, reply("Backups run every night"), { ms: 300 });
  e.pm.reply({ role: "moment", lastLine: "databases" }, reply("Postgres and MySQL are both supported"), { ms: 3000 });
  e.say("them", Q);
  await e.vc.advance(500);
  e.say("them", "And the backups?");
  await e.vc.advance(10_000);
  const says = e.screen().map((c) => String(c.say));
  assert.ok(says.some((s) => s.includes("Backups")) && !says.some((s) => s.includes("Postgres")), JSON.stringify(says));
});

test("a low-confidence answer is a chip beside the prepared card, which stays", async () => {
  await e.reset();
  const dns = "איך DNS עובד?";
  e.pm.reply({ role: "moment", lastLine: dns }, reply("זה ספר הטלפונים של האינטרנט, מתרגם שמות לכתובות", "CONF: low\n"), { ms: 400 });
  e.say("them", dns);
  await e.vc.advance(3000);
  const bank = e.screen().find((c) => c.badge === "bank");
  assert.ok(bank, JSON.stringify(e.rows));
  assert.equal(e.screen().filter((c) => c.placement === "chip").length, 1);
  assert.ok(!e.rows.some((r) => r.id === bank.id && r.withdraw));
});

test("an unsure answer takes the main place when nothing else is there for the question, and says that it is unsure", async () => {
  await e.reset();
  const q = "Which vendor runs the warehouse scanners?";
  e.pm.reply({ role: "moment", lastLine: q }, reply("I think it is the old vendor, I will check", "CONF: low\n"), { ms: 400 });
  e.say("them", q);
  await e.vc.advance(3000);
  const card = e.screen().find((c) => String(c.say).includes("old vendor"));
  assert.equal(card?.placement, "hero", JSON.stringify(e.screen()));
  assert.equal(card?.conf, "low", "the window marks it by this");
});

test("a suggested reply to a direct question is an answer card", async () => {
  await e.reset();
  const q = "Can you review the scanner contract today?";
  e.pm.reply({ role: "moment", lastLine: q }, reply("Yes, I will read it after this call").replace(/^ANS/, "REPLY"), { ms: 400 });
  e.say("them", q);
  await e.vc.advance(3000);
  assert.equal(e.screen().find((c) => String(c.say).includes("read it"))?.kind, "answer", JSON.stringify(e.screen()));
});

test("an observer card waits as a chip while a direct answer is fresh; a check may take its place", () => {
  const m = (o: Partial<ScheduledMoment> & { tag: ScheduledMoment["tag"] }): ScheduledMoment => ({
    value: 3,
    aim: "me",
    say: "Say it",
    why: "w",
    more: [],
    source: "direct",
    ...o,
  });
  const first = { ...newSchedulerState(1000) };
  const direct = m({ tag: "ANS" });
  const state = recordShown(first, direct, "q1-m", decide(direct, first));
  const at = (ms: number, o: Parameters<typeof m>[0]) => decide(m({ source: "observer", say: "Something else", ...o }), { ...state, now: 1000 + ms });
  assert.equal(at(3000, { tag: "REPLY" }).action, "chip");
  assert.equal(at(3000, { tag: "CHECK" }).reason !== "hold-direct", true);
  assert.equal(at(DEFAULT_SCHEDULER.holdDirectMs + 1000, { tag: "REPLY" }).replaces, "q1-m");
});

test("an answer from the observer takes the main card from an older card, as a direct answer does; other cards of the same rank do not", () => {
  const m = (o: Partial<ScheduledMoment> & { tag: ScheduledMoment["tag"] }): ScheduledMoment => ({
    value: 3,
    aim: "me",
    say: "Say it",
    why: "w",
    more: [],
    source: "observer",
    ...o,
  });
  const first = { ...newSchedulerState(1000) };
  const reply = m({ tag: "REPLY" }); // ranks above an answer
  const state = recordShown(first, reply, "o1", decide(reply, first));
  const at = (ms: number, o: Parameters<typeof m>[0]) => decide(m({ say: "Something else", ...o }), { ...state, now: 1000 + ms });
  const later = DEFAULT_SCHEDULER.holdDirectMs + 1000;
  assert.equal(at(3000, { tag: "ANS" }).reason, "hero-holds", "the older card is still being read");
  assert.equal(at(later, { tag: "ANS" }).action, "show");
  assert.equal(at(later, { tag: "ANS" }).replaces, undefined, "the older card waits as a chip, it is not closed");
  assert.equal(at(later, { tag: "ANS", conf: "low" }).action, "chip", "a guess stays a chip");
  assert.equal(at(later, { tag: "ANS", aim: "unclear" }).reason, "hero-holds");
  assert.equal(at(later, { tag: "PROMPT" }).reason, "hero-holds");
});
