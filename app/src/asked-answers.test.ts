// An answer the user asked for appears: the whole question is taken, nothing else the user says cancels it, quiet mode does not hide it, the window
// says it is looking, and a key pressed with no live call says so. Real engine modules on the virtual clock with the policy fake model.
import "./test-setup.ts";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";
import { capDecision } from "./engine/cards-v2.ts";

let e: Engine;
let me: typeof import("./engine/me.ts");
before(async () => {
  e = await setupEngine();
  me = await import("./engine/me.ts");
});
after(() => e?.stop());
beforeEach(async () => {
  await e.reset();
  e.st.call.quiet = false;
});

const events = () => (existsSync(e.boot.log.dir + "/events.jsonl") ? readFileSync(e.boot.log.dir + "/events.jsonl", "utf8") : "");
const asks = () =>
  events()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((x) => x.type === "me.detect" && x.forced)
    .map((x) => x.text as string);
const meCards = () => e.screen().filter((c) => c.badge === "me");

test("ask key: fragments with a breath between them are one question; a sentence finished before the press is not it", async () => {
  const before = asks().length;
  e.say("me", "we will move on now");
  await e.vc.advance(2000);
  const stale = Date.now() - 2000;
  me.armAsk();
  me.handleMe({ channel: "me", text: "as I was telling them", isFinal: true, speechFinal: true, words: [], arrivedAt: Date.now(), speechEndWall: stale });
  e.say("me", "um so");
  await e.vc.advance(500);
  e.say("me", "what did they quote");
  await e.vc.advance(500);
  e.say("me", "for the migration");
  await e.vc.advance(3000);
  assert.deepEqual(asks().slice(before), ["um so what did they quote for the migration"]);
});

test("ask key: fillers alone do not use it up, and a one-word question counts", async () => {
  const before = asks().length;
  me.armAsk();
  e.say("me", "um");
  await e.vc.advance(3000);
  assert.equal(asks().length, before);
  e.say("me", "Pricing?");
  await e.vc.advance(3000);
  assert.equal(asks().length, before + 1);
});

test("a second question to the other side does not cancel the answer that was asked for", async () => {
  e.pm.reply({ role: "classify" }, "OTHER");
  e.pm.reply({ user: /Tokyo/ }, "ANS\nThe flight to Tokyo takes about twelve hours.\n", { ms: 4000 });
  e.say("them", "We are happy with the proposal so far.");
  await e.vc.advance(10_000);
  me.armAsk();
  e.say("me", "how long is the flight to Tokyo?");
  await e.vc.advance(500);
  e.say("me", "one second, okay?");
  await e.vc.advance(20_000);
  assert.ok(
    meCards().some((c) => String(c.say).includes("Tokyo")),
    JSON.stringify(e.screen()),
  );
});

test("the window says it is looking at once, and stops when the answer is there", async () => {
  e.pm.reply({ user: /Tokyo/ }, "ANS\nAbout twelve hours.\n", { ms: 5000 });
  const at = Date.now();
  me.armAsk();
  e.say("me", "how long is the flight to Tokyo?");
  await e.vc.advance(100);
  const looking = e.rows.find((r) => r.type === "ask" && r.looking);
  assert.ok(looking && looking.t - at <= 100);
  await e.vc.advance(20_000);
  const last = e.rows.filter((r) => r.type === "ask").at(-1)!;
  assert.equal(last.on, false);
  assert.ok(meCards().length);
});

test("quiet mode shows what was asked for and still hides an unasked answer", async () => {
  e.st.call.quiet = true;
  e.pm.reply({ user: /Tokyo/ }, "ANS\nAbout twelve hours.\n");
  me.askTyped("how long is the flight to Tokyo?");
  await e.vc.advance(10_000);
  assert.ok(meCards().length, "the typed ask shows");
  e.rows.length = 0;
  e.say("me", "what is 17 percent of 2400?");
  await e.vc.advance(10_000);
  assert.equal(meCards().length, 0, "the unasked answer stays hidden");
  assert.ok(e.rows.some((r) => r.type === "card" && r.hidden));
});

test("quiet exempts only asked cards", () => {
  const base = { now: 0, quiet: true, special: false, forMe: true, badge: "me", capMax: 3, capWindowMs: 60_000, shown: [] };
  assert.equal(capDecision(base).hidden, true);
  assert.equal(capDecision({ ...base, asked: true }).hidden, false);
});
