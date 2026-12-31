// A figure or a date may stay in a line to say only when the user's own material states it about the same thing: same subject, same unit, still valid.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { evidence, uncovered } from "./grounding.ts";
import { guardGrounded } from "./guards.ts";
import { SOURCE_BREAK } from "./headings.ts";
import { LANGUAGES } from "./lang/index.ts";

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

const ENP = "The business plan costs $180 per month and covers up to 15 sites. Daily backups are kept for 30 days.";
const HEP = "החבילה העסקית עולה 640 שקלים לחודש ומתאימה לעד 15 אתרים.\nאנחנו שומרים גיבויים 30 יום.";

test("a number of the question is no support when the line only repeats the question; a line about what we would do is no claim", () => {
  const Q = "Does the business plan work for 20 sites?";
  run([
    ["echo", ENP, "Yes, the business plan works for 20 sites.", false, Q],
    ["echo of a duration", ENP, "Yes, backups are kept for 60 days.", false, "Are backups kept for 60 days?"],
    ["short yes", ENP, "Yes, 60 days.", false, "Do you keep backups 60 days?"],
    ["short yes, right", ENP, "Yes, 30 days.", true, "Do you keep backups 30 days?"],
    ["a duration of something the notes do not know", ENP, "Yes, 20 days.", true, "Can you extend the trial to 20 days?"],
    ["subject before the comma", "Daily backups, kept for 30 days.", "We keep backups for 60 days.", false],
    ["subject before the comma, right", "Daily backups, kept for 30 days.", "We keep backups for 30 days.", true],
    ["another plan", ENP, "We would need a custom quote for 20 sites.", true, Q],
    ["check first", ENP, "The business plan covers up to 15 sites, so I'll check options for 20 sites.", true, Q],
    ["he echo", HEP, "כן, החבילה מתאימה ל-20 אתרים.", false, "החבילה מתאימה ל-20 אתרים?"],
    ["he short yes", HEP, "כן, 60 יום.", false, "שומרים גיבויים 60 יום?"],
    ["he short yes, right", HEP, "כן, 30 יום.", true, "שומרים גיבויים 30 יום?"],
    ["he another plan", HEP, "נצטרך חבילה נוספת ל-20 אתרים.", true, "החבילה מתאימה ל-20 אתרים?"],
  ]);
});

test("a price without its currency is checked like one with it; a count that looks the same is not", () => {
  const MATCH = "Hostly offers me $150. Can you match that?";
  run([
    ["the price of the other side", ENP, "Yes, we can do 150.", false, MATCH],
    ["the price of the other side, per month", ENP, "Yes, we can do 150 a month.", false, MATCH],
    ["after a comma", ENP, "Yes, 150 a month.", false, MATCH],
    ["another unit", ENP, "It's 180 a year.", false],
    ["right", ENP, "It's 180 a month.", true],
    ["another plan", ENP, "The basic plan is 180 per month.", false, "How much is the basic plan?"],
    ["he another plan", HEP, "החבילה הבסיסית עולה 640.", false, "כמה עולה החבילה הבסיסית?"],
    ["he another plan, per month", HEP, "הפרימיום 640 לחודש.", false, "כמה עולה הפרימיום?"],
    ["he another unit", HEP, "העסקית עולה 640 לשנה.", false, "כמה עולה העסקית?"],
    ["he right", HEP, "העסקית עולה 640.", true, "כמה עולה העסקית?"],
    ["a count", "Hosting is $50 per month. We have 50 clients.", "About 50.", true, "How many clients do you have?"],
    ["a count per month", "Hosting is $50 per month. We answer 40 tickets a month.", "About 40 a month.", true, "How many tickets?"],
    ["in price words the sign counts, also when the number is a count too", "Hosting is $50 per month. We have 50 clients.", "Design costs 50.", false],
    ["he both ways in the notes", "חבילה עסקית: 640 ₪ לחודש.\nבסיסית 250 ₪ לחודש. העסקית היא 640 לחודש.", "640 לחודש.", false, "כמה עולה הבסיסית?"],
  ]);
});

test("Hebrew: '₪640 לחודש' is a price; a day of the month and an unknown bare number stay blocked", () => {
  run([
    ["sign before", HEP, "₪640 לחודש.", true, "כמה עולה החבילה העסקית?"],
    ["without a sign", HEP, "640 לחודש.", true, "כמה עולה החבילה העסקית?"],
    ["other price", HEP, "₪650 לחודש.", false, "כמה עולה החבילה העסקית?"],
    ["a day", HEP, "נסיים ב-20 לחודש.", false, "מתי?"],
    ["a day that is a price elsewhere", "אחסון 15 ₪ לחודש.", "המסירה ב-15 לחודש.", false, "מתי המסירה?"],
  ]);
});

test("English dates with a month: the day and the year count, the notes' own date passes", () => {
  run([
    ["month first", "Launch is planned for March 5.", "The launch is planned for March 5.", true],
    ["day first", "Launch is 25 March.", "The launch is on 25 March.", true],
    ["with a year", "The contract ends on June 30, 2027.", "The contract ends on June 30, 2027.", true],
    ["other year", "The contract ends on June 30, 2027.", "The contract ends on June 30, 2028.", false],
    ["year made up", "The contract ends on June 30.", "The contract ends on June 30, 2027.", false],
    ["other day", "Launch is March 15.", "The launch is March 1.", false],
    ["other day, longer", "Launch is March 1.", "The launch is March 15.", false],
    ["other event", "Launch is March 5. The contract ends June 30.", "The launch is June 30.", false],
    ["2 May is not in 12 May", "Meeting on 12 May. Launch 2 May.", "The launch is 12 May.", false],
    ["may, the verb", "All 5 plugins are old.", "All 5 may need an update.", true],
  ]);
});

test("a price with only a count next to it: the question names the plan, and the same line of the notes states the count", () => {
  const Q = "How much is the business plan?";
  const SAY = "It's $180 per month for up to 15 sites.";
  run([
    ["right", ENP, SAY, true, Q],
    ["right, no plan asked", ENP, SAY, true, "What's the price per month?"],
    ["other plan", ENP, SAY, false, "How much is the premium plan?"],
    ["other unit asked", ENP, SAY, false, "What about the yearly plan?"],
    ["other count", ENP, "It's $180 per month for up to 20 sites.", false, Q],
    ["other thing counted", ENP, "It's $180 per month for 15 mailboxes.", false, Q],
    ["one digit", "A logo costs $500.", "It's $500 for 5 banners.", false, "How much for 5 banners?"],
    ["he right", HEP, "640 ₪ לחודש לעד 15 אתרים.", true, "כמה עולה העסקית?"],
    ["he other plan", HEP, "640 ₪ לחודש לעד 15 אתרים.", false, "כמה עולה הבסיסית?"],
    ["he other count", HEP, "640 ₪ לחודש לעד 50 אתרים.", false, "כמה עולה העסקית?"],
  ]);
});

test("a price list: each count belongs to its own plan", () => {
  const EN = "Starter plan: $20 per month, 3 seats.\nPro plan: $50 per month, 10 seats, 5 projects.\nMax plan: $120 per month, 50 seats.";
  const HE = "חבילה בסיסית: 250 ₪ לחודש, עד 3 אתרים.\nחבילה עסקית: 640 ₪ לחודש, עד 15 אתרים.\nחבילת פרימיום: 1,200 ₪ לחודש, עד 50 אתרים.";
  const MAIL = "Hosting is $50, migration covers 10 mailboxes. Support covers 20 mailboxes.";
  run([
    ["right", EN, "Pro has 10 seats.", true],
    ["right, one digit", EN, "Starter has 3 seats.", true],
    ["right, short", EN, "10 seats.", true, "How many seats in Pro?"],
    ["right, with the price", EN, "The Pro plan is $50 per month with 10 seats.", true],
    ["other plan's seats", EN, "Pro has 50 seats.", false],
    ["other plan's seats, small", EN, "Pro has 3 seats.", false],
    ["another thing of the same plan", EN, "Pro has 5 seats.", false],
    ["right count, wrong price without a currency", EN, "It's 90 per month for 10 seats.", false, "How much is Pro?"],
    ["right count, price of another plan", EN, "It's $120 per month for 10 seats.", false, "How much is Pro?"],
    ["a count with its own subject", MAIL, "Hosting includes 10 mailboxes.", false],
    ["he right", HE, "העסקית: 640 ₪ לחודש, עד 15 אתרים.", true],
    ["he right, short", HE, "עד 15 אתרים.", true, "כמה אתרים בחבילה העסקית?"],
    ["he other plan's sites", HE, "הבסיסית היא עד 15 אתרים.", false],
  ]);
});

test("percentages: another one for the same thing is blocked, and a discount needs the notes", () => {
  const VAT = "VAT is 18%. Yearly payment gets a 10% discount.";
  const DISCOUNT = "Can we get a 20% discount?";
  run([
    ["other", VAT, "VAT is 10%.", false],
    ["other, short", VAT, "It's 10%.", false, "VAT?"],
    ["right", VAT, "VAT is 18%.", true],
    ["unit in the line only", "Uptime is 99.9%.", "Uptime is 99.9% every month.", true],
    ["not the same thing", "Hosting uptime 99.9%.", "Hosting CPU usage is about 40%.", true],
    ["discount agreed to", VAT, "Yes, we can do 20%.", false, DISCOUNT],
    ["discount in words", VAT, "We can do 15 percent.", false, DISCOUNT],
    ["discount of the notes", VAT, "10% with yearly payment.", true, "Is there a discount?"],
    ["a percentage of something else", "Uptime is 20%.", "Yes, 20%.", false, "Is there a discount?"],
    ["percent in words stays a count", "Uptime is 99 percent.", "Uptime is 95 percent.", false],
    ["he other", "המקדמה היא 30%.", "המקדמה היא 50%.", false],
    ["he right", "המקדמה היא 30%.", "המקדמה היא 30%.", true],
    ["he discount agreed to", HEP, "נוכל לתת 15 אחוז.", false, "אפשר הנחה?"],
    ["he deposit is no discount", "המקדמה היא 20%.", "נוכל לתת 20%.", false, "אפשר הנחה?"],
    ["he discount of the notes", "מקדמה 20%. הנחה שנתית 10%.", "נוכל לתת 10%.", true, "אפשר הנחה?"],
  ]);
});

test("the unit right after the price is its unit", () => {
  const Q = "How much is support?";
  run([
    ["daily backups", ENP, "The business plan is $180 per month with daily backups.", true],
    ["he daily backup", HEP, "החבילה העסקית עולה 640 שקלים לחודש כולל גיבוי יומי.", true],
    ["monthly reports", "Support is $1200 per year with monthly reports.", "Support is $1200 per month.", false, Q],
    ["monthly reports, right", "Support is $1200 per year with monthly reports.", "Support is $1200 per year.", true, Q],
    ["unit before the price", "Support: monthly price $180 with a yearly review.", "Support is $180 per year.", false, Q],
    ["two prices", "Support is $180 per month or $10 daily.", "Support is $10 per month.", false, Q],
    ["he per day", HEP, "החבילה העסקית עולה 640 שקלים ליום כולל דוח חודשי.", false],
  ]);
});

test("a weekday and its day in figures are one date; a correction or a choice is two", () => {
  const NOTE = "The launch is on Tuesday, 5/1.";
  run([
    ["weekday", NOTE, "The launch is on Tuesday.", true],
    ["figures", NOTE, "The launch is on 5/1.", true],
    ["other weekday", NOTE, "The launch is on Wednesday.", false],
    ["other day", NOTE, "The launch is on Tuesday, 6/1.", false],
    ["corrected", "The launch is on Monday, no, Tuesday.", "The launch is on Monday.", false],
    ["a choice", "The launch is on Monday, or Tuesday.", "The launch is on Monday.", false],
    ["a range", "The sale is from Monday, until 5/2.", "The sale ends on Monday.", false],
    ["he weekday", "ההשקה ביום שלישי, 5/1.", "ההשקה ביום שלישי.", true],
    ["he other weekday", "ההשקה ביום שלישי, 5/1.", "ההשקה ביום רביעי.", false],
    ["he corrected", "ההשקה ביום שני, לא, ביום שלישי.", "ההשקה ביום שני.", false],
  ]);
});

test("a long price list on one line is checked quickly", () => {
  const own = Array.from({ length: 400 }, (_, i) => `Plan ${i} costs $${100 + i} per month for ${10 + i} sites`).join(", ");
  const t0 = performance.now();
  guardGrounded("It's 90 a month for 20 sites.", own, "How much for 20 sites?");
  assert.ok(performance.now() - t0 < 5000);
});

// ---------- what stands above a line, and the status of a statement
const HOSTING = "How much is Acme hosting?";
test("a heading or a label stays with the lines below it: a price of one client is not the price of another", () => {
  const G = "Client: Globex\nHosting is $500 per month.";
  const Y = "לקוח: יוסי\nהאחסון עולה 500 ₪ לחודש.";
  const MD = "# Globex\n\nHosting is $500 per month.\n\n# Acme\n\nHosting is $700 per month.";
  const FAR = "Client: Globex\n\nHosting is $500 per month.\n\nSupport is $90 per hour.";
  const NESTED = "- Globex\n  - Hosting: $500 per month\n- Acme\n  - Hosting: $700 per month";
  run([
    ["label", G, "Acme hosting is $500 per month.", false, HOSTING],
    ["label, short line", G, "It's $500 per month.", false, HOSTING],
    ["label, for whom", G, "Hosting is $500 per month.", false, "What does hosting cost for Acme?"],
    ["label, same client", G, "Globex hosting is $500 per month.", true, "How much is Globex hosting?"],
    ["label, nobody named", G, "Hosting is $500 per month.", true, "How much is hosting?"],
    ["label on the same line", "Client: Globex. Hosting is $500 per month.", "Acme hosting is $500 per month.", false, HOSTING],
    ["he label", Y, "האחסון לדנה עולה 500 ₪ לחודש.", false, "כמה עולה האחסון לדנה?"],
    ["he label, for whom", Y, "האחסון עולה 500 ₪ לחודש.", false, "כמה עולה האחסון של דנה?"],
    ["he label, same client", Y, "האחסון ליוסי עולה 500 ₪ לחודש.", true, "כמה עולה האחסון ליוסי?"],
    ["he label, nobody named", Y, "האחסון עולה 500 ₪ לחודש.", true, "כמה עולה האחסון?"],
    ["Markdown", MD, "Acme hosting is $500 per month.", false, HOSTING],
    ["Markdown, right", MD, "Acme hosting is $700 per month.", true, HOSTING],
    ["Markdown, right, short line", MD, "It's $500 per month.", true, "How much is Globex hosting?"],
    ["Markdown, no client named", MD, "It's $500 per month.", false, "How much is hosting?"],
    ["across an empty line", FAR, "Support is $90 per hour.", false, "How much is support for Acme?"],
    ["across an empty line, right", FAR, "Support is $90 per hour.", true, "How much is support for Globex?"],
    ["a name alone on its line", "Globex\nHosting is $500 per month.", "Acme hosting is $500 per month.", false, HOSTING],
    ["a name over indented lines", NESTED, "Acme hosting is $500 per month.", false, HOSTING],
    ["a name over indented lines, right", NESTED, "Acme hosting is $700 per month.", true, HOSTING],
    ["another source", `Client: Globex\n${SOURCE_BREAK}\nHosting is $500 per month.`, "Acme hosting is $500 per month.", true, HOSTING],
    ["a heading that names nobody", "# Prices\nHosting is $500 per month.", "Acme hosting is $500 per month.", true, HOSTING],
    ["he heading that names nobody", "המחירון שלנו\nהאחסון עולה 500 ₪ לחודש.", "האחסון לדנה עולה 500 ₪ לחודש.", true, "כמה עולה האחסון לדנה?"],
    ["a heading does not lend its name to another subject", "# Hosting\nSetup is $50.", "Hosting is $50.", false, "How much is hosting?"],
  ]);
});

test("two clients in one file: each has its own prices and counts", () => {
  const EN =
    "Client: Acme\nHosting: $50 per month\nSupport: $90 per hour\nThe plan includes 3 users.\n\nClient: Globex\nHosting: $70 per month\nSupport: $120 per hour\nThe plan includes 5 users.";
  const HE = "לקוח: יוסי\nהאחסון עולה 500 ₪ לחודש.\nהחבילה כוללת 3 משתמשים.\n\nלקוח: דנה\nהאחסון עולה 700 ₪ לחודש.\nהחבילה כוללת 5 משתמשים.";
  const FIX = "Client: Globex\nHosting is $500 per month.\nCorrection: hosting is $600 per month.";
  run([
    ["right", EN, "Acme's hosting is $50 per month.", true, "How much is Acme's hosting?"],
    ["swapped", EN, "Acme's hosting is $70 per month.", false, "How much is Acme's hosting?"],
    ["client in the question", EN, "Support is $120 per hour.", true, "What's the support rate for Globex?"],
    ["client in the question, swapped", EN, "Support is $90 per hour.", false, "What's the support rate for Globex?"],
    ["a third client", EN, "Hosting is $50 per month.", false, "How much is hosting for Initech?"],
    ["count", EN, "Globex gets 5 users.", true, "How many users does Globex get?"],
    ["count, swapped", EN, "Globex gets 3 users.", false, "How many users does Globex get?"],
    ["he right", HE, "האחסון לדנה עולה 700 ₪ לחודש.", true, "כמה עולה האחסון לדנה?"],
    ["he swapped", HE, "האחסון עולה 500 ₪ לחודש.", false, "כמה עולה האחסון לדנה?"],
    ["he count", HE, "לדנה יש 5 משתמשים.", true, "כמה משתמשים יש לדנה?"],
    ["he count, swapped", HE, "לדנה יש 3 משתמשים.", false, "כמה משתמשים יש לדנה?"],
    ["corrected price", FIX, "Globex hosting is $600 per month.", true, "How much is Globex hosting?"],
    ["corrected price, old one", FIX, "Globex hosting is $500 per month.", false, "How much is Globex hosting?"],
  ]);
});

test("an ordinary price list with headings still answers", () => {
  const EN =
    "Price list\n\nHosting\n- Basic: $20 per month, 1 site\n- Pro: $50 per month, 10 sites\n\nDesign\n- Logo: $300\n- Website: from $2,000\n\nSupport is $90 per hour.";
  const HE = "מחירון\n\nאחסון:\n- בסיסי: 20 ₪ לחודש\n- מורחב: 50 ₪ לחודש\n\nעיצוב:\n- לוגו: 300 ₪\n- אתר: החל מ-2,000 ₪\n\nתמיכה: 90 ₪ לשעה";
  const PLANS = "Pro plan:\n- $50 per month\n- 10 seats\nMax plan:\n- $120 per month\n- 50 seats";
  run([
    ["item", EN, "Pro hosting is $50 per month.", true, "How much is Pro hosting?"],
    ["item with its count", EN, "It's $50 per month for 10 sites.", true, "How much is Pro hosting?"],
    ["other item", EN, "Pro hosting is $20 per month.", false, "How much is Pro hosting?"],
    ["second list", EN, "A logo is $300.", true, "How much is a logo?"],
    ["from", EN, "A website starts at $2,000.", true, "How much is a website?"],
    ["from, as a fixed price", EN, "A website is $2,000.", false, "How much is a website?"],
    ["after the lists, for a client", EN, "Support is $90 per hour.", true, "How much is support for Acme?"],
    ["he item", HE, "אחסון מורחב עולה 50 ₪ לחודש.", true, "כמה עולה אחסון מורחב?"],
    ["he other item", HE, "אחסון מורחב עולה 20 ₪ לחודש.", false, "כמה עולה אחסון מורחב?"],
    ["he from", HE, "אתר מתחיל ב-2,000 ₪.", true, "כמה עולה אתר?"],
    ["he after the lists", HE, "התמיכה עולה 90 ₪ לשעה.", true, "כמה עולה התמיכה?"],
    ["the heading is the subject", PLANS, "Pro is $50 per month.", true, "How much is Pro?"],
    ["the heading is the subject, other plan", PLANS, "Pro is $120 per month.", false, "How much is Pro?"],
    ["seats", PLANS, "Pro has 10 seats.", true, "How many seats in Pro?"],
    ["seats of the other plan", PLANS, "Pro has 50 seats.", false, "How many seats in Pro?"],
    ["a heading over what does not count", "Old prices:\n- Hosting $400 per month", "Hosting is $400 per month.", false, "How much is hosting?"],
    ["extras keep their price", "Not included:\n- Backup: $20 per month", "Backup is $20 per month.", true, "How much is backup?"],
  ]);
});

test("a refusal, a question, a proposal or a maybe does not back a plain yes; it backs a line that says the same", () => {
  const NO = "We cannot offer hosting for $500.";
  const HE_NO = "אי אפשר להציע אחסון ב-500 ₪.";
  const MAY = "Delivery may be on Friday.";
  const Q = "How much is hosting?";
  run([
    ["refusal", NO, "Hosting is $500.", false, Q],
    ["refusal, said so", NO, "We cannot offer it for $500.", true, "Can you do hosting for $500?"],
    ["he refusal", HE_NO, "האחסון עולה 500 ₪.", false, "כמה עולה האחסון?"],
    ["he refusal, said so", HE_NO, HE_NO, true, "אפשר אחסון ב-500 ₪?"],
    ["refused count", "We cannot include 3 users.", "The plan includes 3 users.", false],
    ["question", "Can we offer hosting for $500?", "Hosting is $500.", false, Q],
    ["he question", "אפשר להציע אחסון ב-500 ₪?", "האחסון עולה 500 ₪.", false, "כמה עולה האחסון?"],
    ["a question after the price", "Hosting is $500, does that work for you?", "Hosting is $500.", true, Q],
    ["an open question does not touch the price", "Hosting is $500. Can we do $400 for hosting?", "Hosting is $500.", true, Q],
    ["maybe", MAY, "Delivery is on Friday.", false, "When is delivery?"],
    ["maybe, said so", MAY, "Delivery may be on Friday.", true, "When is delivery?"],
    ["maybe at the end", "Launch is on March 5, probably.", "Launch is on March 5.", false, "When is launch?"],
    ["he maybe", "ההשקה אולי ביום שלישי.", "ההשקה ביום שלישי.", false, "מתי ההשקה?"],
    ["he maybe, said so", "ההשקה אולי ביום שלישי.", "ההשקה אולי ביום שלישי.", true, "מתי ההשקה?"],
    ["May is a month", "Launch is 25 May.", "Launch is 25 May.", true, "When is launch?"],
    ["may as a permission", "You may cancel within 30 days.", "You can cancel within 30 days.", true, "Can we cancel?"],
    ["proposal", "The deposit is 30%. We could offer a 10% discount.", "We can give a 10% discount.", false, "Is there a discount?"],
    ["the plain part next to a proposal", "The deposit is 30%. We could offer a 10% discount.", "The deposit is 30%.", true, "What's the deposit?"],
    ["a list of open questions", "Open questions:\n- hosting for $400", "Hosting is $400.", false, Q],
  ]);
});

test("the unit of a length of time counts, and number words count like digits", () => {
  const S = "Support lasts 2 months.";
  const HE = "התמיכה היא לחודשיים.";
  const USERS = "The plan includes 3 users.";
  const Q = "How long is support?";
  const HM = "How many users?";
  const TWO = "Notice period 30 days. Contract is 12 months.";
  run([
    ["years for months", S, "Support lasts 2 years.", false, Q],
    ["years for months, short", S, "Two years.", false, Q],
    ["right", S, "Support lasts 2 months.", true, Q],
    ["right, short", S, "Two months.", true, Q],
    ["the same length in another unit", "Support lasts 24 months.", "Support lasts 2 years.", true, Q],
    ["one year", "The warranty is 12 months.", "The warranty is one year.", true, "How long is the warranty?"],
    ["he years for months", HE, "התמיכה היא לשנתיים.", false, "כמה זמן התמיכה?"],
    ["he right", HE, "התמיכה היא ל-2 חודשים.", true, "כמה זמן התמיכה?"],
    ["he days for weeks", "הפרויקט לוקח שבועיים.", "הפרויקט לוקח יומיים.", false, "כמה זמן הפרויקט?"],
    ["he right, weeks", "הפרויקט לוקח שבועיים.", "הפרויקט לוקח 2 שבועות.", true, "כמה זמן הפרויקט?"],
    ["the length of another thing", TWO, "The notice period is 12 months.", false],
    ["its own length", TWO, "The contract is 12 months.", true],
    [
      "two lengths in one sentence",
      "Backups run every 12 hours, and we keep them for 30 days.",
      "We keep backups for 30 days.",
      true,
      "How long do you keep backups?",
    ],
    ["number word alone", USERS, "Five.", false, HM],
    ["number word alone, right", USERS, "Three.", true, HM],
    ["larger number word", USERS, "Twelve users.", false, HM],
    ["two number words", "The plan includes 25 users.", "Twenty-five users.", true, HM],
    ["he number word alone", "התוכנית כוללת 3 משתמשים.", "חמישה.", false, "כמה משתמשים?"],
    ["he number word alone, right", "התוכנית כוללת 3 משתמשים.", "שלושה.", true, "כמה משתמשים?"],
    ["a price is no length", "The Basic plan costs $20 per month. Backups are kept for 20 days.", "The Basic plan is 20 per month with daily backups.", true],
    ["two prices, two units", "Hosting is $50 a month or $500 a year.", "Hosting is $500 a month.", false],
    ["two prices, two units, right", "Hosting is $50 a month or $500 a year.", "Hosting is $500 a year.", true],
  ]);
});

test("included, covered or free is judged against a 'not' in the notes", () => {
  const PLANS = "Pro plan: $50 per month, support included.\nBasic plan: $20 per month, support not included.";
  const HE = "החבילה כוללת גיבוי אבל לא תמיכה.";
  const LIST = "Not included:\n- Support\n- Training\n\nIncluded:\n- Backup";
  const Q = "Is support included?";
  run([
    ["excluded", "Support is excluded.", "Support is included.", false, Q],
    ["excluded, said so", "Support is excluded.", "Support is not included.", true, Q],
    ["excluded, checked first", "Support is excluded.", "I'll check if support is included.", true, Q],
    ["he does not include", "האחסון אינו כולל תמיכה.", "התמיכה כלולה.", false, "התמיכה כלולה?"],
    ["he extra payment", "החבילה כוללת גיבוי יומי. הדרכה בתוספת תשלום.", "כן, ההדרכה כלולה.", false, "ההדרכה כלולה?"],
    ["he without extra payment", "התמיכה כלולה ללא תוספת תשלום.", "כן, התמיכה כלולה.", true, "התמיכה כלולה?"],
    ["he but not", HE, "כן, התמיכה כלולה.", false, "תמיכה כלולה?"],
    ["he but not, the other thing", HE, "כן, הגיבוי כלול.", true, "גיבוי כלול?"],
    ["he VAT", 'המחיר לא כולל מע"מ.', 'המע"מ כלול.', false, 'המע"מ כלול?'],
    ["a list after not", "The plan does not include support, training or migration.", "Yes, training is included.", false, "Is training free?"],
    ["short yes", "The plan includes backup but not support.", "Yes, it is included.", false, Q],
    ["except", "Everything is included except migration.", "Migration is included.", false, "Is migration included?"],
    ["VAT", "Hosting is $50 excluding VAT.", "VAT is included.", false, "Is VAT included?"],
    ["not free", "Support isn't free.", "Support is free.", false, "Is support free?"],
    ["no extra cost", "Support is included at no extra cost.", "Support is included.", true, Q],
    ["heading", LIST, "Training is included.", false, "Is training included?"],
    ["heading, right", LIST, "Backup is included.", true, "Is backup included?"],
    ["in one plan only", PLANS, "Yes, support is included in Pro.", true, "Is support included in Pro?"],
    ["not in the other plan", PLANS, "Yes, support is included in Basic.", false, "Is support included in Basic?"],
    ["maybe", "Backup may be included.", "Backup is included.", false, "Is backup included?"],
    ["another kind", "Phone support is not included.", "Yes, email support is included.", true, "Is email support included?"],
    ["their offer", "We do not include migration.", "Their plan includes migration.", true, "What does the other company include?"],
    ["a question about their offer", "We do not include migration.", "Does their offer include migration?", true],
  ]);
});

test("long notes with headings stay fast", () => {
  const own = Array.from(
    { length: 450 },
    (_, i) => `# Client ${i}\n\nHosting is $${100 + i} per month and lasts ${i} months.\n- support is not included in plan ${i}\n`,
  ).join("\n");
  assert.ok(own.length > 45_000);
  const t0 = process.cpuUsage(); // the time of this process: a busy machine does not make the check slow
  guardGrounded("Hosting is $300 per month for 2 years and support is included.", own, "Is support included in hosting?");
  assert.ok(process.cpuUsage(t0).user / 1000 < 3000);
});

test("a heading that is a topic, not a name, does not hide a price when the question names a client", () => {
  const LOGO = "How much is a logo for Acme?";
  const DANA = "כמה עולה לוגו לדנה?";
  const ACME = "How much is hosting for Acme?";
  run([
    ["short line over a list", "Design\n- Logo: $400\n- Website: $2000", "A logo is $400.", true, LOGO],
    ["Markdown", "# Design\nA logo is $400.", "A logo for Acme is $400.", true, LOGO],
    ["two words", "## Logo and branding\n- Logo: $400", "A logo is $400.", true, LOGO],
    ["two words, colon", "Web design:\nA logo is $400.", "A logo is $400.", true, LOGO],
    ["several topics", "# Hosting\nHosting is $50 per month.\n\n# Design\nA logo is $400.", "A logo is $400.", true, LOGO],
    ["bold", "**Maintenance**\nSupport is $90 per hour.", "Support is $90 per hour.", true, "How much is support for Acme?"],
    [
      "one company, most often the user's own",
      "Company: Rocket Studio\nHosting is $50 per month.",
      "Hosting is $50 per month.",
      true,
      "How much is hosting for Dana's shop?",
    ],
    ["an ordinary word of the notes", "Stationery\n- Logo: $400\n\nWe print stationery in house.", "A logo is $400.", true, LOGO],
    ["he short line over a list", "עיצוב\n- לוגו: 400 ₪", "לוגו עולה 400 ₪.", true, DANA],
    ["he two words", "עיצוב ומיתוג:\nלוגו עולה 400 ₪.", "לוגו עולה 400 ₪.", true, DANA],
    ["he Markdown", "# פיתוח ותחזוקה\nהתמיכה עולה 90 ₪ לשעה.", "התמיכה עולה 90 ₪ לשעה.", true, "כמה עולה התמיכה לדנה?"],
    ["he one company", "חברה: סטודיו רקטה\nהאחסון עולה 50 ₪ לחודש.", "האחסון עולה 50 ₪ לחודש.", true, "כמה עולה האחסון לדנה?"],
    ["he ordinary word", "שילוט\n- לוגו: 400 ₪\n\nאת השילוט אנחנו מדפיסים.", "לוגו עולה 400 ₪.", true, DANA],
    ["unknown name over a list", "Globex\n- Logo: $400\n- Website: $2000", "A logo is $400.", false, LOGO],
    ["unknown name, Markdown", "# Globex\nA logo is $400.", "A logo for Acme is $400.", false, LOGO],
    ["unknown name with a topic", "## Globex design\n- Logo: $400", "A logo is $400.", false, LOGO],
    ["unknown name, colon", "Globex:\nHosting is $50 per month.", "Hosting is $50 per month.", false, ACME],
    ["unknown name, also in an address", "Globex\nHosting is $50 per month.\nMail to info@globex.com.", "Hosting is $50 per month.", false, ACME],
    ["a client label over a topic word", "Client: Design\nA logo is $400.", "A logo is $400.", false, LOGO],
    ["a topic next to a client", "# Globex\nHosting is $50 per month.\n\n# Design\nA logo is $400.", "A logo is $400.", true, LOGO],
    ["another plan", "Pro plan:\nHosting is $50 per month.", "Basic hosting is $50 per month.", false, "How much is Basic hosting?"],
    ["a topic inside a client", "# Globex\n## Design\nA logo is $400.", "A logo is $400.", false, LOGO],
    ["two companies", "Company: Globex\nHosting is $50 per month.\n\nCompany: Initech\nHosting is $70 per month.", "Hosting is $50 per month.", false, ACME],
    // no capitals in Hebrew: a heading alone does not show that it is a client
    ["he unknown name over a list", "גלובקס\n- לוגו: 400 ₪", "לוגו עולה 400 ₪.", true, DANA],
    ["he unknown name with a topic", "עיצוב גלובקס:\nלוגו עולה 400 ₪.", "לוגו עולה 400 ₪.", true, DANA],
    ["he client label", "לקוח: יוסי\nלוגו עולה 400 ₪.", "לוגו עולה 400 ₪.", false, DANA],
  ]);
});

test("a heading that only looks old, refused or tentative does not take away the prices below it", () => {
  const Q = "How much is hosting?";
  const A = "Hosting is $50 per month.";
  const HQ = "כמה עולה אחסון?";
  const HA = "אחסון עולה 50 ₪ לחודש.";
  const OLD = "Client: Old Mill Bakery\nHosting: $50 per month\n\nClient: Globex\nHosting: $90 per month";
  const TOWN = "# Old Town branch\n- Haircut: $40\n# Harbor branch\n- Haircut: $55";
  const NOW = "Old prices:\nHosting: $40 per month\n\nHosting is now $50 per month.";
  run([
    ["a client called Old", OLD, "Hosting is $50 per month.", true, "How much is hosting for Old Mill Bakery?"],
    ["a client called Old, the other price", OLD, "Hosting is $90 per month.", false, "How much is hosting for Old Mill Bakery?"],
    ["a branch called Old", TOWN, "A haircut is $40.", true, "How much is a haircut in Old Town?"],
    ["a branch called Old, the other price", TOWN, "A haircut is $55.", false, "How much is a haircut in Old Town?"],
    ...(
      [
        "Don't forget:",
        "Not negotiable:",
        "# Previous work",
        "# Expired domains",
        "Suggested price list",
        "# Expected questions",
        "# Likely questions",
      ] as const
    ).map((h): Case => [h, `${h}\n- Hosting: $50 per month`, A, true, Q]),
    ...(["לא לשכוח:", "# לא למיקוח", "# שאלות צפויות"] as const).map((h): Case => [h, `${h}\n- אחסון: 50 ₪ לחודש`, HA, true, HQ]),
    ...(["Old prices:", "## Previous rates", "Rejected:", "Expired offers", "Open questions:"] as const).map((h): Case => [
      h,
      `${h}\n- Hosting: $50 per month`,
      A,
      false,
      Q,
    ]),
    ...(["מחירים ישנים:", "# תעריפים קודמים"] as const).map((h): Case => [h, `${h}\n- אחסון: 50 ₪ לחודש`, HA, false, HQ]),
    ["an empty line ends it", NOW, A, true, Q],
    ["the old price stays out", NOW, "Hosting is $40 per month.", false, Q],
    ["he an empty line ends it", "מחירים ישנים:\nאחסון: 40 ₪ לחודש\n\nאחסון עכשיו 50 ₪ לחודש", HA, true, HQ],
    ["he the old price stays out", "מחירים ישנים:\nאחסון: 40 ₪ לחודש\n\nאחסון עכשיו 50 ₪ לחודש", "אחסון עולה 40 ₪ לחודש.", false, HQ],
    [
      "not included ends too",
      "Not included:\nStock photos\nTranslations\n\nSupport for 3 months",
      "Support is included for 3 months.",
      true,
      "Is support included?",
    ],
    [
      "still not included",
      "Not included:\nStock photos\nTranslations\n\nSupport for 3 months",
      "Translations are included.",
      false,
      "Are translations included?",
    ],
    ["a proposal, said so", "Proposal: new website for $4,000.", "Our proposal is $4,000 for the new website.", true, "How much is the website?"],
  ]);
});

test("another client needs a real name in the question and a sign of a client in the notes", () => {
  const FAQ = (h: string) => `${h}\n- Hosting: $50 per month\n- Website: $3,000`;
  const HE = (h: string) => `${h}\n- אחסון: 50 ₪ לחודש\n- עיצוב: 500 ₪`;
  const SITE: [string, true, string] = ["A website is $3,000.", true, "How much is a restaurant website?"];
  const RATES = "Client: Globex\nHosting: $70 per month\n\nMy rates:\nHourly: $95\nLogo: $300";
  const ONE = "# Globex\nHosting: $50 per month\nSEO: $700 per month\n# Initech\nHosting: $90 per month";
  const HE_ONE = "# גלובקס\nאחסון: 50 ₪ לחודש\nקידום: 700 ₪ לחודש\n# אורן\nאחסון: 90 ₪ לחודש";
  const HOST = "Hosting is $50 per month.";
  run([
    ...["# Frequently asked questions", "Cheat sheet", "Key points", "# Good to know", "# Sales script", "Important:", "# Spring 2026", "# Repairs"].flatMap(
      (h): Case[] => [
        [`${h}, a qualifier`, FAQ(h), ...SITE],
        [`${h}, a name`, FAQ(h), HOST, true, "How much is hosting for Dana?"],
        [`${h}, another price`, FAQ(h), "Hosting is $3,000.", false, "How much is hosting for Dana?"],
      ],
    ),
    ...["# תעריפים", "# נקודות לשיחה", "# שאלות נפוצות"].flatMap((h): Case[] => [
      [`${h}, a name`, HE(h), "האחסון עולה 50 ₪ לחודש.", true, "כמה עולה האחסון של דנה?"],
      [`${h}, another price`, HE(h), "האחסון עולה 500 ₪ לחודש.", false, "כמה עולה האחסון של דנה?"],
    ]),
    ["a brand in the question", "# Tires\n- Oil change: $60", "An oil change is $60.", true, "How much is an oil change for a Toyota?"],
    ["a qualifier under a client", "Client: Globex\nHosting: $50 per month", HOST, true, "How much is managed hosting?"],
    ["the one who is spoken to", "Client: Globex\nHosting: $50 per month", HOST, true, "Hi Tom, how much is hosting?"],
    ["a name alone", FAQ("Globex"), HOST, false, "How much is hosting for Acme?"],
    ["a name alone, a qualifier", FAQ("Globex"), ...SITE],
    ["my rates end the client", RATES, "A logo is $300.", true, "How much is a logo for Dana?"],
    ["my rates end the client, its price", RATES, "Hosting is $70 per month.", false, "How much is hosting for Dana?"],
    ["only the other client has it", ONE, "SEO is $700 per month.", false, "What does Initech pay for SEO?"],
    ["only the other client has it, nobody named", ONE, "SEO is $700 per month.", true, "How much is SEO?"],
    ["he only the other client has it", HE_ONE, "הקידום עולה 700 ₪ לחודש.", false, "כמה אורן משלמים על קידום?"],
    ["he the prices next to each other show clients", HE_ONE, "הקידום עולה 700 ₪ לחודש.", false, "כמה הקידום של דנה?"],
    ["he right", HE_ONE, "אורן משלמים 90 ₪ לחודש על האחסון.", true, "כמה אורן משלמים על אחסון?"],
  ]);
});

test("common equal lengths, prices in the past tense, questions with answers, and a price for some only", () => {
  const N = "Design: $500\nHosting: $50 per month\nSetup: $90";
  const HE = "עיצוב: 500 ₪\nאחסון: 50 ₪ לחודש";
  const RATE = "Hourly rate: $95\nEmergency support: $150 per hour";
  const FREE = "Migration is free for yearly customers, otherwise $200.";
  run([
    ["60 days", "Cancellation: 60 days notice.", "Cancellation needs 2 months notice.", true, "How much notice?"],
    ["45 days", "Cancellation: 45 days notice.", "Cancellation needs 2 months notice.", false, "How much notice?"],
    ["one month", "The trial is 1 month.", "The trial is 30 days.", true, "How long is the trial?"],
    ["a year", "The warranty is 365 days.", "The warranty is one year.", true, "How long is the warranty?"],
    ["he 60 days", "ביטול בהודעה של 60 יום מראש.", "ביטול בהודעה של חודשיים מראש.", true, "איך מבטלים?"],
    ["he 90 days", "ביטול בהודעה של 90 יום מראש.", "ביטול בהודעה של חודשיים מראש.", false, "איך מבטלים?"],
    ["was", N, "The setup was $500.", false, "What did you charge for setup?"],
    ["was, right", N, "The setup was $90.", true, "What did you charge for setup?"],
    ["a no about something else", N, "No setup fee on hosting, it's $500 per month.", false, "Is hosting expensive?"],
    ["don't worry", N, "Don't worry, hosting is $500 per month.", false, "How much is hosting?"],
    ["was, and it was so", "Hosting used to be $40. Hosting is now $50.", "Hosting was $40.", true, "What was hosting before?"],
    ["the line denies it", N, "Hosting is not $500, it's $50 per month.", true, "Is hosting $500?"],
    ["he was", HE, "האחסון היה 500 ₪ לחודש.", false, "כמה היה האחסון?"],
    ["he was, right", HE, "האחסון היה 50 ₪ לחודש.", true, "כמה היה האחסון?"],
    ["he no problem", HE, "אין בעיה, האחסון 500 ₪ לחודש.", false, "כמה עולה אחסון?"],
    [
      "question and answer",
      "Q: How much is hosting?\nA: $50 per month.\nQ: How much is a logo?\nA: $300.",
      "Hosting is $50 per month.",
      true,
      "How much is hosting?",
    ],
    [
      "the answer to another question",
      "Q: How much is hosting?\nA: $50 per month.\nQ: How much is a logo?\nA: $300.",
      "Hosting is $300.",
      false,
      "How much is hosting?",
    ],
    ["he question and answer", "ש: כמה עולה אחסון?\nת: 50 ₪ לחודש.", "אחסון עולה 50 ₪ לחודש.", true, "כמה עולה אחסון?"],
    ["hourly rate", RATE, "It's $95 an hour.", true, "What's your hourly rate?"],
    ["hourly rate, another one", RATE, "It's $150 an hour.", false, "What's your hourly rate?"],
    ["free for some", FREE, "Yes, migration is free.", false, "Is migration free?"],
    ["free for some, said so", FREE, "Migration is free for yearly customers, otherwise it's $200.", true, "Is migration free?"],
  ]);
});

test("a very long run of one letter or of spaces does not stop the check", () => {
  for (const run of [" ", "a", "ו", "not ", "Aa ", "- "]) {
    const text = `Hosting ${run.repeat(20_000 / run.length)} $50`;
    const t0 = process.cpuUsage();
    for (const l of LANGUAGES) text.split(l.claims.joins);
    guardGrounded("Hosting is $50 per month.", text, "How much is hosting?");
    assert.ok(process.cpuUsage(t0).user / 1000 < 1500, JSON.stringify(run));
  }
});

test("a count that the notes state as an estimate may be said; another count, a real maybe and an expected date may not", () => {
  const EN = "Budget: $400 per month. Expected traffic: about 40,000 visits per month. Current setup: one virtual server.";
  const HE = 'תקציב: 1,500 ש"ח בחודש. תנועה צפויה: בערך 40,000 כניסות בחודש. המצב היום: שרת אחד.';
  const Q = "Tell me what traffic you expect on the site.";
  for (const [say, own, ok] of [
    ["About 40,000 visits per month.", EN, true],
    ["בערך 40,000 כניסות בחודש.", HE, true],
    ["About 45,000 visits per month.", EN, false],
    ["בערך 45,000 כניסות בחודש.", HE, false],
    ["We have 60 users.", "Maybe 60 users.", false],
    ["We have 60 users.", "Expected users: maybe 60 users.", false],
    ["Delivery is on May 5.", "Expected delivery: May 5.", false],
    ["Hosting is $50.", "Expected price: hosting $50.", false],
  ] as const)
    assert.equal(guardGrounded(say, own, Q).ok, ok, `${say} | ${own}`);
});

test("an unsure answer needs a note that says the thing is included; that the notes mention the thing is not enough", () => {
  const ask = "What about the SSL certificate? Is it included?";
  const own = "We do hosting, DNS and SSL.\nBackups are included in every plan.";
  assert.equal(uncovered("Yes, SSL is included with the hosting plan.", own, ask), undefined, "a sure answer: as before");
  assert.ok(uncovered("Yes, SSL is included with the hosting plan.", own, ask, true));
  assert.equal(uncovered("Yes, backups are included.", own, "Are backups included?", true), undefined);
  // the note about another thing in the same plan does not vouch for SSL
  const plan = "A hosting plan usually covers updates, backups and support.\nSSL encrypts the connection.";
  assert.ok(uncovered("Yes, SSL is included with the hosting plan, I'll confirm the details.", plan, "Is it included?", true));
  for (const thing of ["Updates", "Backups", "Support"]) assert.equal(uncovered(`${thing} is included.`, plan, "Is it included?", true), undefined, thing);
  const he = "חבילת התחזוקה כוללת עדכונים, גיבויים ותמיכה.\nSSL מצפין את החיבור.";
  assert.ok(uncovered("כן, תעודת SSL כלולה בחבילת התחזוקה.", he, "זה כלול?", true));
  assert.equal(uncovered("כן, גיבויים כלולים בחבילה.", he, "גיבויים כלולים?", true), undefined);
});

test("an unsure 'included' is no more allowed because notes in the other language say what is included in something", () => {
  const own = "We do hosting and SSL.\nחבילת תחזוקה: עדכונים וגיבויים כלולים בחבילה.";
  assert.ok(uncovered("Yes, SSL is included with the hosting; I'll confirm the details.", own, "Is it included?", true));
  assert.equal(uncovered("Yes, SSL is included with the hosting.", own, "Is it included?"), undefined, "a sure line: the Hebrew note may say it");
  const free = "SSL: Let's Encrypt is a common free certificate.";
  assert.ok(uncovered("Yes, SSL is included with the hosting.", free, "Is it included?", true), "free is not the same as part of our plan");
  assert.equal(uncovered("Yes, the SSL certificate is free.", free, "Is it free?", true), undefined);
});
