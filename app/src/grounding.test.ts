// A figure or a date may stay in a line to say only when the user's own material states it about the same thing: same subject, same unit, still valid.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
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
