// A figure or a date may stay in a line to say only when the user's own material states it about the same thing: same subject, same unit, still valid.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { evidence, uncovered } from "./grounding.ts";
import { guardGrounded } from "./guards.ts";

type Case = [name: string, own: string, say: string, ok: boolean, asked?: string];
const run = (cases: Case[]) => {
  const wrong = cases.filter(([, own, say, ok, asked]) => guardGrounded(say, own, asked).ok !== ok);
  assert.deepEqual(
    wrong.map(([name, , say, ok]) => `${name}: "${say}" should be ${ok ? "allowed" : "blocked"}`),
    [],
  );
};
const EN = "Website design is $500. Hosting is $50 per month.";
const HE = "עיצוב 500 ₪, אחסון 50 ₪ לחודש.";

test("the subject of the figure: a price of one thing is not the price of another", () => {
  run([
    ["en right", EN, "Hosting is $50 per month.", true],
    ["en swapped", EN, "Hosting is $500 per month.", false],
    ["en unknown figure", EN, "Hosting is $555 per month.", false],
    ["he right", HE, "האחסון הוא 50 ₪ לחודש", true],
    ["he swapped", HE, "חבילת האחסון היא 500 ₪ לחודש.", false],
    ["one sentence, two prices", "Design costs $500 and hosting costs $50 per month.", "Hosting costs $500.", false],
    ["one sentence, two prices, right", "Design costs $500 and hosting costs $50 per month.", "Hosting costs $50 per month.", true],
    ["he one sentence", "עיצוב 500 ₪ ואחסון 50 ₪ לחודש", "האחסון עולה 500 ₪", false],
    ["two clients", "Acme pays $500. Globex pays $700.", "Acme pays $700.", false],
    ["two clients, right", "Acme pays $500. Globex pays $700.", "Globex pays $700.", true],
  ]);
});

test("the question names the subject when the line does not", () => {
  run([
    ["right", EN, "It is $50 per month.", true, "How much is hosting?"],
    ["swapped", EN, "It is $500.", false, "How much is hosting?"],
    ["no subject anywhere, two prices", EN, "It is $500.", false],
    ["no subject, one price", "The Pro plan is $49 per month.", "It is $49 per month.", true],
    ["the line's own subject wins over the question", EN, "Hosting is $500.", false, "What does website design cost?"],
  ]);
});

test("unit and currency", () => {
  run([
    ["month for year", "Support is $1200 per year.", "Support is $1200 per month.", false],
    ["right year", "Support is $1200 per year.", "Support is $1200 a year.", true],
    ["unit made up", "Support is $1200.", "Support is $1200 per month.", false],
    ["asked per month, noted per year", "Support is $1200 per year.", "Support is $1200.", false, "What is support per month?"],
    ["he month for year", "תמיכה 1200 ₪ לשנה", "התמיכה היא 1200 ₪ לחודש", false],
    ["other currency", "Hosting is $50.", "Hosting is 50 ₪.", false],
  ]);
});

test("a date belongs to its event", () => {
  run([
    ["meeting is not delivery", "The planning call is by Friday. Delivery is undecided.", "Delivery is by Friday.", false],
    ["right", "Delivery by Friday. The planning call is on Monday.", "Delivery is by Friday.", true],
    ["still open", "The delivery planning call is by Friday. Delivery is undecided.", "Delivery is by Friday.", false],
  ]);
});

test("a figure that was withdrawn, negated or replaced is not support", () => {
  run([
    ["old price", "Do not offer the old price of $500.", "The renewal is $500.", false],
    ["old price, same subject", "Do not offer the old renewal price of $500.", "The renewal is $500.", false],
    ["he old price", "לא להציע את המחיר הישן של החידוש, 500 ₪.", "החידוש הוא 500 ₪", false],
    ["corrected", "Hosting is $50. Correction: hosting is $60.", "Hosting is $50.", false],
    ["corrected, new one", "Hosting is $50. Correction: hosting is $60.", "Hosting is $60.", true],
    ["instead of", "Hosting is $60 instead of $50.", "Hosting is $50.", false],
    ["not including is no negation", "Hosting is $50 not including tax.", "Hosting is $50.", true],
    ["a no in another part", "No setup fee, hosting is $50.", "Hosting is $50.", true],
  ]);
});

test("a quantity that contradicts the user's own material is blocked; a number it says nothing about is not", () => {
  run([
    ["contradiction", "The contract covers 40 licences.", "The contract covers 60 licences.", false],
    ["corrected", "The contract covers 60 licences. Correction: the contract covers 40 licences.", "The contract covers 60 licences.", false],
    ["same", "The contract covers 40 licences.", "The contract covers 40 licences.", true],
    ["nothing known", "Hosting is $50.", "Most sites run 20 plugins.", true],
  ]);
});

test("the only note is about another client, plan, service or event: no support", () => {
  run([
    ["other client", "Globex hosting is $500 per month.", "Acme hosting is $500 per month.", false],
    ["right client", "Globex hosting is $500 per month.", "Globex hosting is $500 per month.", true],
    ["other client, other word order", "Hosting for Globex is $500 per month.", "Acme hosting is $500 per month.", false],
    ["right client, other word order", "Hosting for Acme is $500 per month.", "Acme's hosting is $500 per month.", true],
    ["the question names the client", "Acme hosting is $500 per month.", "Hosting is $500 per month.", false, "How much is Globex hosting?"],
    ["the question names the same client", "Acme hosting is $500 per month.", "Hosting is $500 per month.", true, "How much is Acme hosting?"],
    ["other service", "Acme design is $500 per month.", "Acme hosting is $500 per month.", false],
    ["other tier", "Premium hosting is $500 per month.", "Standard hosting is $500 per month.", false],
    ["business is a tier too", "The business plan costs $180 per month and covers up to 15 sites.", "Yes, the premium plan is $180 per month.", false],
    ["business tier, asked", "The business plan costs $180 per month.", "Yes, it is $180 per month.", false, "Is the premium plan $180 per month?"],
    ["business tier, other service", "Business hosting is $180 per month.", "Premium hosting is $180 per month.", false],
    ["business tier, right", "The business plan costs $180 per month.", "The business plan is $180 per month.", true],
    ["business tier, plan not named", "The business plan costs $180 per month.", "The plan is $180 per month.", true],
    ["team tier", "The team plan costs $25 per user.", "The premium plan costs $25 per user.", false],
    ["he business tier", "החבילה העסקית עולה 640 שקלים לחודש.", "חבילת הפרימיום עולה 640 שקלים לחודש.", false],
    ["same tier", "Premium hosting is $500 per month.", "The premium hosting plan is $500 per month.", true],
    ["a price for everyone", "Hosting is $500 per month.", "Acme hosting is $500 per month.", true],
    ["he other tier", "חבילת אחסון מורחבת עולה 500 ₪ לחודש.", "חבילת אחסון בסיסית עולה 500 ₪ לחודש.", false],
    ["he same tier", "חבילת אחסון מורחבת עולה 500 ₪ לחודש.", "האחסון המורחבת עולה 500 ₪ לחודש.", true],
    ["he other client", "האחסון של גלובקס עולה 500 ₪ לחודש.", "האחסון של אקמי עולה 500 ₪ לחודש.", false],
    ["he price for everyone", "אחסון עולה 500 ₪ לחודש.", "האחסון של אקמי עולה 500 ₪ לחודש.", true],
    ["other event", "The delivery planning call is by Friday.", "Delivery is by Friday.", false],
    ["same event", "The delivery planning call is by Friday.", "The delivery planning call is by Friday.", true],
    ["expired offer", "The expired hosting offer: $400 per month.", "Hosting is $400 per month.", false],
  ]);
});

test("a lowest price is not the price", () => {
  run([
    ["from", "Hosting: from $50 per month.", "Hosting is $50 per month.", false],
    ["from, said so", "Hosting: from $50 per month.", "Hosting starts at $50 per month.", true],
    ["up to", "Discount for Acme: up to 20%.", "The discount for Acme is 20%.", false],
    ["he from", "אחסון החל מ-50 ₪ לחודש.", "אחסון עולה 50 ₪ לחודש.", false],
    ["he from, said so", "אחסון החל מ-50 ₪ לחודש.", "האחסון מתחיל ב-50 ₪ לחודש.", true],
  ]);
});

test("small counts, and a number the other side put in the question", () => {
  const Q = "Does the plan include 60 licenses?";
  run([
    ["small", "We include 3 users.", "We include 5 users.", false],
    ["small right", "We include 3 users.", "We include 3 users.", true],
    ["small, in words", "We include 3 users.", "We include five users.", false],
    ["small, in words, right", "We include three users.", "We include 3 users.", true],
    ["he small", "החבילה כוללת 3 משתמשים.", "החבילה כוללת 5 משתמשים.", false],
    ["he small, in words", "החבילה כוללת 3 משתמשים.", "החבילה כוללת חמישה משתמשים.", false],
    ["he small right", "החבילה כוללת שלושה משתמשים.", "החבילה כוללת 3 משתמשים.", true],
    ["two plans", "Basic includes 3 users. Pro includes 5 users.", "Pro includes 5 users.", true],
    ["two plans, swapped", "Basic includes 3 users. Pro includes 5 users.", "Basic includes 5 users.", false],
    ["number from the question", "The plan includes 40 licenses.", "The plan includes 60 licenses.", false, Q],
    ["short yes", "The plan includes 40 licenses.", "Yes, it includes 60.", false, Q],
    ["correction", "The plan includes 40 licenses.", "It includes 40 licenses, not 60.", true, Q],
    ["taken as given", "The plan includes 40 licenses.", "For 60 licenses we would add a second plan.", true, Q],
    ["another thing", "The plan includes 40 licenses.", "There are 2 options.", true],
    ["time is not a count", "Setup takes 5 days.", "Give me 2 minutes to check.", true],
  ]);
});

test("the line that backs a figure can be named", () => {
  assert.deepEqual(evidence("Hosting is $50 per month.", EN), [{ figure: "$50", line: "Hosting is $50 per month" }]);
  assert.deepEqual(evidence("Acme hosting is $500 per month.", "Globex hosting is $500 per month."), []);
});

test("every way to write a number is read, and none stops the check", () => {
  for (const n of ["7,200", "7.200", "7200", "4.5", "1,234,567", "12,5", "2-3", "24/7", "1.", "7,200,"])
    for (const [a, b] of [
      [`We get ${n} visits.`, `We get ${n} visits.`],
      [`We get 40 visits.`, `About ${n} visits, (and) [more]*+?$`],
      [`יש לנו ${n} כניסות.`, `יש לנו ${n} כניסות.`],
    ] as const)
      assert.doesNotThrow(() => guardGrounded(b, a, `Is it ${n} visits?`), `${n}: ${b}`);
  run([
    ["comma, same", "We get 7,200 visits.", "We get 7,200 visits.", true],
    ["comma against none", "We get 7,200 visits.", "We get 7200 visits.", true],
    ["comma, other", "We get 7,200 visits.", "We get 9,500 visits.", false],
    ["he comma, other", "יש לנו 7,200 כניסות.", "יש לנו 9,500 כניסות.", false],
  ]);
});

test("included, covered or free: only when the notes know the subject, and a free thing does not make another thing free", () => {
  const EN = "The business plan costs $180 per month and covers up to 15 sites.\nThe plan includes daily backups. We keep backups for 30 days.";
  const HE = "החבילה העסקית עולה 640 שקלים לחודש.\nהחבילה כוללת גיבוי יומי.";
  const ask = "And if something breaks, is the restore free?";
  assert.equal(uncovered("Restore is included with the plan; confirm the details.", EN, ask), "restore");
  assert.ok(uncovered("Restores are covered by the plan; I'll confirm any extra cost.", EN, ask));
  assert.ok(uncovered("כן, השחזור כלול בחבילה.", HE, "השחזור בחינם?"));
  for (const [line, own, asked] of [
    ["Yes, daily backups are included.", EN, "Is backup included?"],
    ["כן, גיבוי יומי כלול.", HE, "האם החבילה כוללת גיבוי יומי?"],
    ["I'll ask if restores are included.", EN, ask],
    ["What does their offer include?", EN, "The other company offered us 150."],
    ["Yes, restores are included.", "", ask],
  ] as const)
    assert.equal(uncovered(line, own, asked), undefined, line);

  const free = (note: string, line: string) => guardGrounded(line, note, "Is the restore free?").ok;
  assert.equal(free("SSL certificates are free of charge.", "Yes, restores are free of charge."), false);
  assert.equal(free("Restores are not free of charge.", "Yes, restores are free of charge."), false);
  assert.equal(free("Restores, migrations and SSL are free of charge.", "Yes, restores are free of charge."), true);
  assert.equal(free("Free of charge:\n- SSL\n- restores", "Yes, restores are free of charge."), true);
});

test("Hebrew: a price before 'a month' is a price, not a day of the month; real dates stay blocked", () => {
  const own = "החבילה העסקית עולה 640 שקלים לחודש, עד 15 אתרים.";
  const ok = (line: string, notes = own) => guardGrounded(line, notes, "כמה עולה החבילה העסקית לחודש?").ok;
  assert.equal(ok("החבילה העסקית עולה 640 לחודש."), true);
  for (const line of [
    "החבילה העסקית עולה 650 לחודש.",
    "החבילה העסקית עולה 1640 לחודש.",
    "החבילה העסקית עולה 640 לשנה.",
    "נתחיל ב-25 לחודש.",
    "נתחיל ב 1.15 לחודש.",
  ])
    assert.equal(ok(line), false, line);
  assert.equal(ok("נתחיל ב-25 לחודש.", "החבילה עולה 25 שקלים."), false);
});
