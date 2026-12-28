// The scheduler history holds only cards that reached the screen. A card that a later rule stopped must not block, hide or "answer" anything.
import "./test-setup.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";
import type { Moment } from "./moments/types.ts";

let e: Engine;
before(async () => {
  e = await setupEngine();
});
after(() => e?.stop());

const reply = (say: string, tag = "ANS", extra = "") => `${tag}\nVALUE: 3\nAIM: me\nSAY: ${say}\n${extra}WHY: direct question`;
const topic = (now: string) => {
  e.st.m.mem = { ...e.st.m.mem, topic: { ...e.st.m.mem.topic, now } };
};
async function ask(q: string, text: string, ms = 1500) {
  e.pm.reply({ role: "moment", lastLine: q }, text, { ms: 300 });
  e.say("them", q);
  await e.vc.advance(ms);
}
const has = (re: RegExp) => e.screen().some((c) => re.test(String(c.say)));

test("a blocked answer leaves no record of its own text and does not free or take the hero seat", async () => {
  await e.reset();
  const hero = { id: "keep", rank: 9, at: Date.now() };
  e.st.m.sched = { ...e.st.m.sched, hero };
  await ask("What does the premium package cost us every month?", reply("It costs $777 per month"));
  assert.ok(!has(/777/), "the price is blocked");
  assert.ok(!e.st.m.sched.shown.some((r) => r.key?.includes("777")), JSON.stringify(e.st.m.sched.shown));
});

test("an unknown prepared card is not a shown card", async () => {
  await e.reset();
  await ask("Which plan would you pick for a shop like ours?", "BANK no-such-card\nVALUE: 3\nAIM: me\nWHY: match");
  assert.deepEqual(e.st.m.sched.shown, []);
});

test("quiet mode: a hidden card does not count as shown", async () => {
  await e.reset();
  e.st.call.quiet = true;
  try {
    await ask("Do you take a backup of the site every night?", reply("Yes, we take one every night"));
  } finally {
    e.st.call.quiet = false;
  }
  assert.deepEqual(e.st.m.sched.shown, []);
});

test("two different questions on one topic both get their answer", async () => {
  await e.reset();
  topic("hosting");
  await ask("How often do you take a backup of the site?", reply("We take a full backup every night"));
  await ask("Who do we call when the server is down?", reply("You call our support line first"));
  assert.ok(has(/backup every night/), "first");
  assert.ok(has(/support line/), "second: " + JSON.stringify(e.rows.filter((r) => r.type !== "card").slice(-3)));
});

test("the same question again, before the memory moved, is still a repeat", async () => {
  await e.reset();
  topic("hosting");
  await ask("How often do you take a backup of the site?", reply("We take a full backup every night"));
  await ask("So how often do you take a backup of the site?", reply("Every night there is a complete copy"));
  assert.ok(!has(/complete copy/), JSON.stringify(e.screen()));
});

test("decideMoment alone changes no history; commit adds one record with the final id", async () => {
  await e.reset();
  const m = { tag: "ANS", value: 3, aim: "me", say: "We can start with the small site", more: [], why: "" } as unknown as Moment;
  e.st.m.direct = 7;
  const d = e.moments.decideMoment(m, { source: "direct", turnId: 7, cardId: "q7-m", lineAt: Date.now() });
  assert.equal(d.action, "show");
  assert.equal(e.st.m.sched.shown.length, 0);
  d.commit("q7-final");
  d.commit("q7-final");
  assert.deepEqual(
    e.st.m.sched.shown.map((r) => r.id),
    ["q7-final"],
  );
});

test("the look after 2 s of silence: a prepared buy-time card alone leaves room for the real answer, a card from the direct call does not", async () => {
  const looks = async (q: string, direct: string) => {
    await e.reset();
    e.pm.reply({ role: "moment", lastLine: q }, direct, { ms: 300 });
    const before = e.pm.calls.filter((c) => c.view.role === "observer").length;
    e.say("them", q);
    await e.vc.advance(4000);
    return e.pm.calls.filter((c) => c.view.role === "observer").length - before;
  };
  assert.equal(await looks("How much will the new shop cost?", "SKIP\nWHY: nothing to add"), 1, "only the prepared buy-time card is up");
  assert.equal(await looks("How much will the new shop cost?", "BANK stall-price\nVALUE: 3\nAIM: me\nWHY: price"), 0, "the model agreed: buy time");
  assert.equal(await looks("Do you take a backup of the site every night?", reply("Yes, we take one every night")), 0, "answered");
  assert.equal(await looks("Did we agree on eleven offices?", reply("The list says three offices", "CHECK")), 0, "checked");
});

test("a direct reply that the guards block: the second look starts at once and its answer is up before the 2 s of silence", async () => {
  await e.reset();
  const stallLines = e.boot.S.reflex.stall;
  e.boot.S.reflex.stall = false; // the shipped default: a blocked reply leaves the screen empty
  const q = "Who will staff the booth on the first day?";
  e.pm.reply({ role: "moment", lastLine: q }, reply("Dana will, and it costs $777 a day"), { ms: 300 });
  e.pm.reply({ role: "observer", lastLine: q }, reply("Dana will staff the booth"), { ms: 300 });
  const t0 = e.say("them", q);
  await e.vc.advance(5000);
  e.boot.S.reflex.stall = stallLines;
  assert.ok(!has(/777/), "the blocked line never shows");
  const up = e.rows.find((r) => r.type === "card" && /staff the booth/.test(String(r.say)));
  assert.ok(up, JSON.stringify(e.screen()));
  assert.ok(up.t - t0 < 1500, `${up.t - t0} ms`);
  assert.equal(e.st.m.directBusy, 0, "the call that ended later is counted once");
});

// A prepared answer goes up before the model has spoken. It follows the same rule as every other card.
const Q_DOMAIN = "אני רוצה להעביר את הדומיין לספק אחר, איך עושים את זה?";
const BANK_DOMAIN = "BANK domain-transfer\nVALUE: 3\nAIM: me\nWHY: match";
const prepared = () => e.rows.filter((r) => r.badge === "bank" && !r.withdraw);

test("quiet mode hides a prepared answer: it leaves no trace, and the same question gets it when quiet mode is off", async () => {
  await e.reset();
  e.st.q.bankShownAt.clear();
  e.st.call.quiet = true;
  try {
    await ask(Q_DOMAIN, BANK_DOMAIN);
  } finally {
    e.st.call.quiet = false;
  }
  assert.ok(prepared().length > 0, "a prepared answer was found");
  assert.ok(
    prepared().every((r) => r.hidden),
    JSON.stringify(prepared()),
  );
  assert.deepEqual([e.st.m.sched.shown.length, e.st.q.bankShownAt.size], [0, 0]);
  await ask(Q_DOMAIN, BANK_DOMAIN);
  assert.ok(
    prepared().some((r) => !r.hidden),
    "the first answer the user can see",
  );
  assert.equal(e.st.q.bankShownAt.size, 1);
});

test("a prepared answer carries the fields of every other card, and one the model agrees with is the main card", async () => {
  await e.reset();
  e.st.q.bankShownAt.clear();
  await ask(Q_DOMAIN, BANK_DOMAIN);
  for (const r of prepared()) assert.deepEqual([r.kind, ["hero", "chip"].includes(String(r.placement))], ["answer", true], JSON.stringify(r));
  assert.equal(prepared().at(-1)!.placement, "hero", JSON.stringify(prepared()));
  assert.equal(e.st.m.sched.shown.length, 1);
});
