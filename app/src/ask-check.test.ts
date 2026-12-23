// The check of a finished answer to "ask the call": its figures come from the call, not from the question, with their currency and about the right thing.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { recallProblem } from "./session/askcheck.ts";

const EN = "The renewal price is $40. Setup costs $50.\nThe plan covers 15 sites.\nCan you do hosting for $300?\nMoving takes about 3 weeks.";
const HE = "מחיר החידוש הוא 40 ₪. ההקמה עולה 50 ₪.\nהחבילה מתאימה ל-15 אתרים.";

test("right recall passes: prices, counts, what someone proposed, and a corrected number of the question", () => {
  for (const [source, question, answer] of [
    [EN, "What is the renewal price?", "The renewal price is $40."],
    [EN, "What is the renewal price?", "$40."],
    [EN, "How much is setup?", "Setup costs $50."],
    [EN, "What prices did we mention?", "Renewal is $40 and setup is $50."],
    [EN, "What did they offer for hosting?", "They asked for hosting for $300."],
    [EN, "Is the renewal price $999?", "No, the renewal price is $40, not $999."],
    [EN, "How many sites?", "The plan covers 15 sites."],
    [EN, "How long is the move?", "About 3 weeks."],
    [EN, "Who asked about hosting?", "Dana did."],
    ["the renewal is 40 a year", "What is the renewal price?", "The renewal is $40 a year."],
    [HE, "מה מחיר החידוש?", "מחיר החידוש הוא 40 ₪."],
    [HE, "כמה עולה ההקמה?", "ההקמה עולה 50 שקלים."],
    [HE, "לכמה אתרים?", "החבילה מתאימה ל-15 אתרים."],
  ] as const)
    assert.equal(recallProblem(answer, source, question), undefined, `${question} ${answer}`);
});

test("wrong recall is stopped: another subject, another currency, a number only the question holds", () => {
  for (const [source, question, answer, why] of [
    [EN, "What is the renewal price?", "The renewal price is $50.", "subject"],
    [EN, "What is the renewal price?", "It is $50.", "subject"],
    [EN, "What is the renewal price?", "The renewal price is €40.", "currency"],
    [EN, "Is the renewal price $999?", "Yes, the price is $999.", "number"],
    [EN, "Does the plan cover 20 sites?", "Yes, it covers 20 sites.", "number"],
    [HE, "מה מחיר החידוש?", "מחיר החידוש הוא 50 ₪.", "subject"],
    [HE, "מה מחיר החידוש?", "מחיר החידוש הוא 40$.", "currency"],
    [HE, "המחיר הוא 999 ₪?", "כן, 999 ₪.", "number"],
  ] as const)
    assert.equal(recallProblem(answer, source, question), why, `${question} ${answer}`);
});

test("general knowledge keeps its own numbers, but never speaks against a price of the call", () => {
  assert.equal(recallProblem("Paris has about 2 million people.", EN, "How big is Paris?", true), undefined);
  assert.equal(recallProblem("A domain is often about $12 a year.", EN, "What does a domain cost?", true), undefined);
  assert.equal(recallProblem("The renewal price is $999.", EN, "What is the renewal price?", true), "subject");
});

const CALL = `The renewal is $40 a month and the setup is $250 one time.
We want to launch on March 10. The review call is on Tuesday at 14:30.
They want delivery by April 2. Support hours are 9:00 to 17:00.
We have 3 users today. Our budget is around $9,000.`;
const CALL_HE = "אנחנו רוצים לעלות לאוויר ב-10 במרץ. שיחת הבדיקה ביום שלישי ב-14:30. יש לנו 3 משתמשים.";

test("dates, times and years are checked like every other number", () => {
  for (const [source, question, answer, ok] of [
    [CALL, "When is the launch?", "The launch is on March 10.", true],
    [CALL, "When is the launch?", "The launch is on March 17.", false],
    [CALL, "When is the launch?", "The launch is on 17/3.", false],
    [CALL, "When is the launch?", "The launch is in 2028.", false],
    [CALL, "When is the launch?", "The launch is on March 9.", false],
    [CALL, "When is the launch?", "The launch is on April 10.", false],
    [CALL, "When is the review call?", "On Monday at 14:30.", false],
    [CALL, "When is the review call?", "Tuesday at 14:30.", true],
    [CALL, "When is the review call?", "Tuesday at 16:45.", false],
    [CALL, "When do they want delivery?", "Delivery is by April 22.", false],
    [CALL, "What are the support hours?", "From 9 to 17.", true],
    [CALL, "What are the support hours?", "9:00 to 18:00.", false],
    [CALL_HE, "מתי עולים לאוויר?", "ב-10 במרץ.", true],
    [CALL_HE, "מתי עולים לאוויר?", "ב-17 במרץ.", false],
    [CALL_HE + " יש 12 אתרים.", "מתי עולים לאוויר?", "ב-12 במרץ.", false],
    [CALL_HE, "מתי שיחת הבדיקה?", "ביום שלישי ב-16:45.", false],
  ] as const)
    assert.equal(recallProblem(answer, source, question) === undefined, ok, `${question} ${answer}`);
});

test("the number of a list is no claim about the call; a wrong count of something is", () => {
  for (const [source, question, answer, ok] of [
    [CALL, "What did they ask for?", "They asked for two things: a launch on March 10 and delivery by April 2.", true],
    [CALL, "What prices did we say?", "Two prices: $40 for the renewal and $250 for the setup.", true],
    [CALL, "What is open?", "There are 2 open points: the launch and the delivery.", true],
    [CALL, "What did we agree?", "1. Launch on March 10.\n2. Delivery by April 2.", true],
    [CALL, "What did we agree?", "You agreed on two things. The launch and the delivery.", true],
    [CALL, "What is the budget?", "About $9k.", true],
    [CALL, "What is the budget?", "About $8k.", false],
    [CALL, "How many users?", "They have three users.", true],
    [CALL, "How many users?", "They have five users.", false],
    [CALL, "How many users?", "They have 5 users.", false],
    [CALL_HE, "מה פתוח?", "שני דברים פתוחים: העלייה לאוויר ושיחת הבדיקה.", true],
    [CALL_HE, "כמה משתמשים?", "יש להם 5 משתמשים.", false],
    ["The renewal is $50 a month.\nHow about $45?", "What is the renewal price?", "The renewal is $45.", true],
  ] as const)
    assert.equal(recallProblem(answer, source, question) === undefined, ok, `${question} ${answer}`);
});

test("the day of another thing with a one-word name, and a price for another length of time", () => {
  const call = "We launch on March 10. Design is due on March 3. The renewal is $40 a month.";
  const he = "ההשקה ב-10 במרץ. העיצוב מוכן ב-3 במרץ. החידוש עולה 40 ₪ לחודש.";
  for (const [source, question, answer, ok] of [
    [call, "When is the launch?", "The launch is on March 10.", true],
    [call, "When is the launch?", "The launch is on March 3.", false],
    [call, "When is the design due?", "The design is due on March 3.", true],
    [call, "How much is the renewal?", "The renewal is $40 a month.", true],
    [call, "How much is the renewal?", "The renewal is $40.", true],
    [call, "How much is the renewal?", "The renewal is $40 a year.", false],
    ["How about launching? March 10.", "When is the launch?", "The launch is on March 10.", true],
    [he, "מתי ההשקה?", "ההשקה ב-10 במרץ.", true],
    [he, "מתי ההשקה?", "ההשקה ב-3 במרץ.", false],
    [he, "כמה עולה החידוש?", "החידוש עולה 40 ₪ לשנה.", false],
  ] as const)
    assert.equal(recallProblem(answer, source, question) === undefined, ok, `${question} ${answer}`);
});

test("the unit of a sentence with two amounts, a replaced date, and one date in two ways to write it", () => {
  const widget = "The booking widget is €2,400 one time plus €95 a month for support.";
  const he = "הווידג'ט עולה 2,400 ₪ חד פעמי פלוס 95 ₪ לחודש לתמיכה. ההדגמה נדחתה ל-9 באפריל מ-2 באפריל.";
  const dates = "Tutoring in spring 2027. The mock exam is on 12-05-2027. The demo was pushed to April 9 from April 2.";
  for (const [source, question, answer, ok] of [
    [widget, "How much is support?", "Support is €95 a month.", true],
    [widget, "How much is support?", "Support is €90 a month.", false],
    ["Support is €95 a month.", "How much is support?", "Support is €95 a year.", false],
    [he, "כמה עולה התמיכה?", "התמיכה עולה 95 ₪ לחודש.", true],
    [he, "כמה עולה התמיכה?", "התמיכה עולה 90 ₪ לחודש.", false],
    [he, "מתי ההדגמה?", "ההדגמה ב-9 באפריל.", true],
    [he, "מתי ההדגמה?", "ההדגמה ב-2 באפריל.", false],
    [he, "מתי ההדגמה היתה לפני הדחייה?", "ההדגמה היתה ב-2 באפריל.", true],
    [dates, "When is the mock exam?", "The mock exam is on 12 May 2027.", true],
    [dates, "When is the mock exam?", "The mock exam is on 13 May 2027.", false],
    [dates, "When is the demo?", "The demo is on April 9.", true],
    [dates, "When is the demo?", "The demo is on April 2.", false],
    ["Phase 1: Jan 4 -> Jan 15", "When is phase 1?", "Phase 1 is Jan 4 to Jan 15.", true],
    ["Phase 1: Jan 4 -> Jan 15", "When is phase 1?", "Phase 1 is on Jan 4.", false],
    [dates, "Was the demo moved?", "Yes, it was on April 2 before.", true],
  ] as const)
    assert.equal(recallProblem(answer, source, question) === undefined, ok, `${question} ${answer}`);
});
