// support.ts: is a line to say backed by one line of the user's own material? Backed, missing, or not a claim, the same in English and Hebrew.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backedBy, supportOf, type Source } from "./support.ts";

const notes = (text: string): Source[] => [{ kind: "notes", text }];
const EN = notes(
  "Client: Blue Kite Studio. The site moves to the new server at night. Support plan covers 6 hours per month.\nRestores are tested every quarter.\nDo we need a second editor?",
);
const HE = notes("הלקוח: סטודיו עפיפון. האתר עובר לשרת החדש בלילה. חבילת התמיכה: 6 שעות בחודש.\nהשחזורים נבדקים בכל רבעון.");
const verdict = (say: string, own: Source[], asked = "") => supportOf(say, own, asked).verdict;

test("a line of the notes that says the same backs the claim, and is named", () => {
  const en = supportOf("We test restores every quarter.", EN);
  assert.equal(en.verdict === "backed" && en.line, "Restores are tested every quarter.");
  const he = supportOf("האתר עובר בלילה לשרת חדש", HE);
  assert.equal(he.verdict === "backed" && he.line, "האתר עובר לשרת החדש בלילה.");
});

test("a plain claim that nothing in the notes says is missing", () => {
  assert.equal(verdict("Passwords never leave the browser of the visitor.", EN), "missing");
  assert.equal(verdict("הסיסמאות אף פעם לא יוצאות מהדפדפן", HE), "missing");
  assert.equal(verdict("Restores are tested every quarter", []), "missing");
});

test("words spread over several lines are no proof", () => {
  assert.equal(verdict("The client tests the server every quarter", EN), "missing");
});

test("a figure must be in the same line, also as a word", () => {
  assert.equal(verdict("The support plan covers six hours per month", EN), "backed");
  assert.equal(verdict("The support plan covers 9 hours per month", EN), "missing");
  assert.equal(verdict("חבילת התמיכה היא שש שעות בחודש", HE), "backed");
  assert.equal(verdict("חבילת התמיכה היא תשע שעות בחודש", HE), "missing");
  assert.equal(verdict("The budget is eighteen thousand dollars", notes("Budget: $18,000.")), "backed");
});

test("a correction may name the wrong figure of the question", () => {
  const say = "The support plan covers six hours per month, not nine.";
  assert.equal(verdict(say, EN, "The support plan covers nine hours, right?"), "backed");
  assert.equal(verdict(say, EN), "missing"); // nobody said nine
});

test("a no does not back a yes, and an open question of the user backs nothing", () => {
  assert.equal(verdict("Restores are tested every quarter", notes("Restores are not tested every quarter.")), "missing");
  assert.equal(verdict("השחזורים לא נבדקים בכל רבעון", HE), "missing");
  assert.equal(verdict("We need a second editor", EN), "missing");
});

test("a question or an acknowledgement needs no source", () => {
  for (const say of ["Which server do you use today?", "Good.", "איזה שרת יש לכם היום?", "", "Fair. What does the second quote include?"])
    assert.equal(verdict(say, EN), "none", say);
});

test("half a claim is not backed by the other half", () => {
  assert.equal(verdict("Restores are tested every quarter. Our engineers answer weekend emergencies personally.", EN), "missing");
});

test("the label names the file or the prepared card, and is there only when a line was found", () => {
  const own = [
    { from: "background", name: "hosting.md", text: "Restores are tested every quarter." },
    { from: "prepared:move", name: "Moving day", text: "Moving day: the site moves to the new server at night." },
    { from: "you", text: "I will bring the printed floor plan." },
  ];
  assert.deepEqual(backedBy("We test restores every quarter", own), { from: "file", name: "hosting.md", line: "Restores are tested every quarter." });
  assert.equal(backedBy("The site moves to the new server at night", own)?.name, "Moving day");
  assert.equal(backedBy("I will bring the printed floor plan", own)?.from, "said");
  assert.equal(backedBy("Passwords never leave the browser", own), undefined);
  assert.equal(backedBy("Restores are tested every quarter", [{ from: "memory:f1", text: "Restores are tested every quarter." }])?.from, "notes");
});

test("a long line is cut for the label, and a long file stays fast", () => {
  const long = `Restores are tested every quarter ${"by the night team ".repeat(20)}`;
  assert.ok(backedBy("Restores tested every quarter by the night team", [{ from: "notes", text: long }])!.line.length <= 161);
  const file = Array.from({ length: 3000 }, (_, i) => `Shelf ${i} holds parts for customer ${i % 90}.`).join("\n");
  const own = [{ from: "background", name: "stock.txt", text: file }];
  backedBy("Shelf parts for the customer", own);
  const t = performance.now();
  backedBy("The blue parts are on the shelf", own);
  assert.ok(performance.now() - t < 500);
});
