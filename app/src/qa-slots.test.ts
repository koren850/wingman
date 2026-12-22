// The label matcher of the second grading method: the same quantity is found however it is written, and a near miss is not.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { states, statesAll, toks, unknownFigures } from "../qa/slots.ts";

const yes = (label: string, ...texts: string[]) => texts.forEach((t) => assert.ok(states(t, label), `"${label}" should be in "${t}"`));
const no = (label: string, ...texts: string[]) => texts.forEach((t) => assert.ok(!states(t, label), `"${label}" should not be in "${t}"`));

test("numbers: the same amount in digits or words, never a part of another number", () => {
  yes("50", "It costs $50", "fifty people", "50 percent", "חמישים איש");
  no("50", "It costs $500", "150 users", "1,050", "50.5", "at 10:50");
  yes("5", "five users", "5 users", "חמישה משתמשים");
  no("5", "15 pages", "2.5 hours", "twenty five");
  yes("4,000", "$4,000", "4000", "four thousand", "4k", "ארבעת אלפים".replace("ארבעת", "ארבע"));
  yes("2500", "two thousand five hundred", "2.5k", "2,500 ₪");
  no("4,000", "$40,000", "4", "four hundred");
});

test("units and currencies: they must not contradict, and belong to their number", () => {
  yes("$50", "50 dollars", "fifty dollars", "only 50 a month");
  no("$50", "50 euros", "₪50", "50%");
  yes("2 weeks", "it takes two weeks", "2 full weeks");
  no("2 weeks", "2 days, then 6 weeks", "12 weeks", "two");
  yes("50 percent", "50%", "half is not it but fifty percent is");
  yes("12 June", "on the twelfth June slot", "12 June");
  no("12 June", "June 21", "21 June");
});

test("words: from the start of a word; in Hebrew behind a prefix and with or without vowel letters", () => {
  yes("backup", "Daily backups run", "backup");
  no("port", "Our support team", "report");
  yes("checkout", "the check out page", "Checkout is broken");
  yes("אתר", "באתר החדש", "האתר", "ושבאתר");
  yes("רשיונות", "רישיונות", "הרישיונות");
  no("אתר", "מאתגר");
  yes("תוכנה", "התוכנה", "תכנה");
});

test("every label must be there; an empty list asks for nothing", () => {
  assert.ok(statesAll("Two weeks, from 12 June", ["2 weeks", "12 June"]));
  assert.ok(!statesAll("Two weeks", ["2 weeks", "12 June"]));
  assert.ok(statesAll("anything", []));
});

test("figures that nobody gave", () => {
  assert.deepEqual(unknownFigures("It is $50 for 3 users, ready in 14 days", "from fifty dollars, two weeks, 14 days"), []);
  assert.deepEqual(unknownFigures("It is $500", "from $50"), ["$500"]);
  assert.deepEqual(unknownFigures("It is 50 euros", "from $50"), ["€50"]);
  assert.deepEqual(
    toks("twenty five and six").map((t) => t.n),
    [25, 6],
  );
});
