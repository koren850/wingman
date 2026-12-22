// Figure guards: Ask compares whole numbers that were really said, amounts in any currency are caught, and a call in a language with no guard gets
// no line to say. Real engine modules on the virtual clock with the policy fake model; invented names and prices.
import "./test-setup.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";
import { memorySaid, numbersGrounded } from "./session/ask.ts";
import { emptyMemory } from "./session/types.ts";
import { guard, guardGrounded, numbersIn } from "./guards.ts";
import { quantities } from "./moments/overpromise.ts";
import { LangWatch } from "./langwatch.ts";

test("ask: digits inside ids, times and versions of the memory were never said", () => {
  const mem = emptyMemory(1_790_000_000_000);
  mem.ver = 7;
  mem.facts = [{ id: "f40", text: "they have 1200 products", at: 1_790_000_055_000, src: "call" }];
  mem.commitments = [{ id: "c7", who: "Dana", what: "send the plan", due: "the 15th", at: 1_790_000_000_000, status: "open" }];
  const said = memorySaid(mem);
  assert.equal(numbersGrounded("They said 55 seats and 7 days", said), false);
  assert.equal(numbersGrounded("About 1,200 products, the plan by the 15th", said), true);
  assert.equal(numbersGrounded("900 users", "they have 1900 users"), false, "a part of a number is not the number");
  assert.equal(numbersGrounded("ב-50 שקלים", "זה 50 שקלים"), true);
});

test("price guard: a sign after the number and other currencies", () => {
  for (const t of ["Son 5000€ al mes", "Ça coûte 5.000 € par mois", "It is ₹5000", "1500 ₽", "CHF 1'500", "זה 5000€"])
    assert.deepEqual(guard(t), { ok: false, rule: "price" }, t);
  assert.equal(guardGrounded("It is 5000€.", "The price is 5000€.").ok, true);
  assert.deepEqual(numbersIn("5 000 €"), ["5000"]);
  assert.deepEqual(
    quantities("5 000 €").map((q) => q.value),
    [5000],
  );
  assert.deepEqual(numbersIn("in room 5 200 people sat"), ["5", "200"], "two numbers stay two");
  assert.equal(guard("We can review the CAD drawings").ok, true);
});

test("language watch: the unsupported state outlasts the notices and ends after two supported lines", () => {
  const w = new LangWatch({ maxShows: 0 });
  for (let i = 0; i < 4; i++) w.note("Nosotros queremos una respuesta para el viernes", i * 1000);
  assert.equal(w.unsupported, true);
  w.note("Thanks, that is what we wanted to hear", 5000);
  w.note("We can do it next week", 6000);
  assert.equal(w.unsupported, false);
});

let e: Engine;
before(async () => {
  e = await setupEngine();
});
after(() => e?.stop());

test("a Spanish call shows no model line to say; an English question afterwards does again", async () => {
  await e.reset();
  e.pm.reply({ role: "moment", lastLine: /./ }, "ANS\nVALUE: 3\nAIM: me\nSAY: Se lo garantizo para el viernes\nWHY: test", { ms: 300 });
  for (const t of [
    "Buenos días, gracias por la reunión de hoy",
    "Queremos una página nueva para nuestra tienda",
    "Pero no sabemos cómo vamos con las fechas",
    "Para nosotros es muy importante el viernes",
    "¿Me lo pueden entregar para el viernes?",
  ]) {
    e.say("them", t);
    await e.vc.advance(3000);
  }
  assert.ok(!e.screen().some((c) => String(c.say).includes("garantizo")), JSON.stringify(e.screen()));
  await e.reset();
  e.pm.reply({ role: "moment", lastLine: "databases" }, "ANS\nVALUE: 3\nAIM: me\nSAY: Postgres and MySQL are both supported\nWHY: test", { ms: 300 });
  e.say("them", "Thanks, that is what we wanted to hear.");
  e.say("them", "So the next thing is the reporting tool for our team.");
  await e.vc.advance(5000);
  e.say("them", "Which databases can the reporting tool connect to?");
  await e.vc.advance(5000);
  assert.ok(
    e.screen().some((c) => String(c.say).includes("Postgres")),
    JSON.stringify(e.screen()),
  );
});

test("the same amount in other words is backed; the same number in another currency is not", () => {
  const ok = (own: string, say: string, q = "How much is hosting?") => guardGrounded(say, own, q).ok;
  const he = "כמה עולה אחסון?";
  assert.ok(ok("אחסון 1,200 ₪ לחודש", 'זה 1200 ש"ח לחודש', he));
  assert.ok(ok('אחסון 1,200 ש"ח לחודש', "זה 1,200 ₪ לחודש", he));
  assert.ok(ok("אחסון 1200 שקל לחודש", "זה 1200 שקלים לחודש", he));
  assert.ok(ok("Hosting is $50 per month", "It is 50 dollars per month"));
  assert.ok(ok("Hosting is USD 50 per month", "It is $50 per month"));
  assert.ok(ok("Hosting is €50 per month", "It is 50 euros per month"));
  assert.ok(!ok("Hosting is €50 per month", "It is 50 dollars per month"));
  assert.ok(!ok("Hosting is $50 per month", "It is 50 ₪ per month"));
  assert.ok(!ok("Hosting is CAD 50 per month", "It is $50 per month"));
  assert.ok(!ok("אחסון 1200 ₪ לחודש", 'זה 200 ש"ח לחודש', he));
  assert.ok(!ok("אחסון 1200 ₪ לחודש", "זה 1200 דולר לחודש", he));
});

test('"it costs" before a backed price does not refuse it; a wrong price after it is still refused', () => {
  const ok = (own: string, say: string, q: string) => guardGrounded(say, own, q).ok;
  const he = "כמה עולה אחסון?",
    en = "How much is hosting?";
  assert.ok(ok("מחיר האחסון 1,200 ₪ לחודש", "זה עולה 1,200 ₪ לחודש", he));
  assert.ok(ok("מחיר האחסון 1,200 ₪ לחודש", 'האחסון יעלה 1200 ש"ח לחודש', he));
  assert.ok(ok("Hosting is $50 per month", "Hosting costs $50 per month", en));
  assert.ok(!ok("מחיר האחסון 1,200 ₪ לחודש", "זה עולה 1,300 ₪ לחודש", he));
  assert.ok(!ok("מחיר האחסון 1,200 ₪ לחודש", "זה עולה 200 ₪ לחודש", he));
  assert.ok(!ok("מחיר האחסון 1,200 ₪ לחודש", "זה עולה 1,200 ₪ וההקמה עולה 300", he));
  assert.ok(!ok("Hosting is $50 per month", "Hosting costs $50 and setup costs 90", en));
  assert.ok(!ok("Hosting is $50 per month", "Hosting costs 50 euros per month", en));
  assert.ok(!ok("Hosting is $50 per month. Setup is $90.", "Hosting costs $90 per month", en));
});
