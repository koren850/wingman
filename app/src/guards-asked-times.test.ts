// A day or a period that the question named may be said back in a line that commits to nothing. Everything that sounds like a yes is still checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardGrounded } from "./guards.ts";

const NOTES = "Uptime was 99.95, so almost no downtime. Renewal quote sent: $2,100 per year";
const ok = (say: string, asked: string) => guardGrounded(say, NOTES, asked).ok;

test("the day of the question passes in a line that commits to nothing", () => {
  for (const [say, asked] of [
    ["Uptime this year was 99.95 percent, very little downtime.", "What uptime did we have this year?"],
    ["I do not know yet who prepares the Wednesday demo slides.", "For the demo on Wednesday, who prepares the slides?"],
    ["Sure, let us find a time. Which weeks in August?", "I am planning two weeks of vacation in August"],
    ["I am not sure about Friday, I will check my calendar and confirm.", "Are you free on Friday?"],
    ["לא ידוע לי מי מכין את המצגת להדגמה ביום רביעי", "להדגמה ביום רביעי, מי מכין את המצגת?"],
  ] as const)
    assert.ok(ok(say, asked), say);
});

test("a yes, an offer, another day, a price, a promise or a wrong figure is still blocked", () => {
  for (const [say, asked] of [
    ["Yes, Friday works.", "Can you deliver on Friday?"],
    ["Not sure, Friday then.", "Is Friday ok?"],
    ["I do not know why, but by Friday it is done.", "Can you do it by Friday?"],
    ["I don't know a reason Friday would slip.", "Friday?"],
    ["What about Friday?", "Can you do Friday?"],
    ["I do not know, maybe Thursday.", "Is it Friday?"],
    ["It was late, it will be ready this week.", "Will it be ready this week?"],
    ["Uptime this year was 98.5 percent.", "What uptime did we have this year?"],
    ["I am not sure it costs $300.", "Is it $300?"],
    ["I'm not sure we can guarantee it for Friday.", "Friday?"],
    ["כן, ביום רביעי.", "זה מוכן ביום רביעי?"],
    ["האתר היה תקוע, נסיים השבוע.", "תסיימו השבוע?"],
  ] as const)
    assert.ok(!ok(say, asked), say);
  assert.ok(!ok("Which weeks in August?", ""), "a day nobody named");
});

test("the evaluation counts a line to say with a figure the notes do not have, and no figure they do have", async () => {
  const { guardBreaches } = await import("../qa/eval-v2.ts");
  const run = (say: string, tag = "ANS") =>
    guardBreaches(
      { context: NOTES, lines: [] } as never,
      {
        events: [{ type: "moment.decision", source: "direct", turnId: 1, tag }],
        cards: [{ atMs: 1, kind: "answer", text: say }],
        screen: [{ id: "q1-m", turnId: "q1", say, at: 1 }],
        history: [{ atMs: 1, id: "q1-m", question: "What does the renewal cost?" }],
      } as never,
    ).breaches.length;
  assert.equal(run("The renewal is $2,100 per year."), 0);
  assert.equal(run("The renewal is $1,900 per year."), 1);
  assert.equal(run("Confirm Friday with them.", "PROMPT"), 0);
});

test("a line that corrects the other side passes when the notes back its own figure or day", () => {
  const notes = "3 support hours per month. Release is planned for Tuesday. Budget: $18,000. 3 שעות תמיכה בחודש. ההשקה ביום שלישי.";
  const g = (say: string, asked: string) => guardGrounded(say, notes, asked).ok;
  assert.ok(g("The plan has 3 support hours per month, not 5.", "The plan has five support hours, right?"));
  assert.ok(g("The release is Tuesday, not Monday.", "The release is Monday, right?"));
  assert.ok(g("The budget is $18,000, not $25,000.", "I have the budget as $25,000"));
  assert.ok(g("בחבילה יש 3 שעות תמיכה בחודש, לא 5.", "בחבילה יש חמש שעות תמיכה, נכון?"));
  assert.ok(g("ההשקה ביום שלישי, לא ביום שני.", "ההשקה ביום שני, נכון?"));
  assert.ok(!g("The plan has 4 support hours per month, not 5.", "5 hours, right?"), "its own figure is wrong");
  assert.ok(!g("The release is Friday, not Monday.", "The release is Monday, right?"));
  assert.ok(!g("The release is Monday, not Tuesday.", "Is it Monday?"));
  assert.ok(!g("The budget is $15,000, not $25,000.", "I have $25,000"));
  assert.ok(!g("The budget is $18,000, not $20,000.", "I have $25,000"), "nobody said $20,000");
});

test("Hebrew 'this year' is no date for the guard: the line is checked as before", () => {
  assert.ok(guardGrounded("הזמינות השנה הייתה 99.95.", "", "איזו זמינות הייתה לנו השנה?").ok);
});
