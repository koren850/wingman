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
