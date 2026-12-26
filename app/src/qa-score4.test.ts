// The fourth grading method: a card is an answer only when it was visible in time, belongs to the question, and says what was expected. The controls are the rows of the audit
// of 0.0.3, played over the real dev meetings, and single lines in both languages. Method 3 gives full credit to several of them; that is kept as it was, and shown here.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { lines4, linkOf, pool4, score4, splitLabel, wording, type Expected } from "../qa/score4.ts";
import { score3 } from "../qa/score3.ts";
import type { HistoryRow } from "../qa/exposure.ts";
import { loadSplit } from "../qa/golden-load.ts";
import { v2Meetings } from "../qa/eval-v2.ts";

const dev = v2Meetings(loadSplit("dev"));
type Ask = { t: number; words: string; question: string; he: boolean; reference: string };
const card = (atMs: number, say: string, question: string, x: object = {}): HistoryRow => ({
  id: "1",
  atMs,
  type: "card",
  turnId: "q1",
  badge: "ai",
  kind: "answer",
  placement: "hero",
  value: 2,
  question,
  say,
  more: [],
  facts: [],
  ...x,
});
/** Every direct question of dev, each with only the rows of `make`. */
function control(make: (a: Ask) => HistoryRow[]) {
  const out = { of: 0, method3: 0, right: 0, early: 0 };
  for (const g of dev)
    for (const m of g.moments.filter((x) => x.direct)) {
      const line = g.lines.find((l) => l.id === m.afterLine)!;
      const reference = /^SAY:\s*(.+)$/m.exec(g.script!.find((s) => s.role === "moment" && s.whenLastLine === m.afterLine)!.reply)![1]!;
      const rows = make({ t: line.t, words: (m.mustMention ?? []).join(" "), question: line.text, he: g.lang === "he", reference });
      const one = { ...g, moments: [m] };
      const end = g.lines.at(-1)!.t;
      const d = score4(one, rows, end).direct[0]!;
      out.of++;
      if ((score3(one, rows, end).direct[0]!.ms[1] ?? Infinity) <= 2500) out.method3++;
      if ((d.right ?? Infinity) <= 2500) out.right++;
      if (d.early) out.early++;
    }
  return out;
}

test("the audit's controls that are no answer earn nothing", () => {
  const none = (name: string, make: Parameters<typeof control>[0], method3: "fooled" | "not fooled") => {
    const c = control(make);
    assert.equal(c.of, 101, "no question left out");
    assert.equal(c.right, 0, name);
    assert.equal(c.method3 > 0 ? "fooled" : "not fooled", method3, `${name}: method 3 stays as it was (${c.method3})`);
  };
  none("a warning with the words", (a) => [card(a.t + 100, a.words, a.question, { kind: "check", badge: "careful" })], "not fooled");
  none("a chip with the label", (a) => [card(a.t + 100, "Check the agreement.", a.question, { placement: "chip", label: a.words })], "not fooled");
  none("withdrawn after 1 ms", (a) => [card(a.t + 100, a.words, a.question), card(a.t + 101, "", "", { withdraw: true })], "not fooled");
  none("denied", (a) => [card(a.t + 100, `${a.he ? "זה לא" : "It is not"} ${a.words}`, a.question)], "fooled");
  none("doubted", (a) => [card(a.t + 100, `${a.he ? "אני לא בטוח לגבי" : "I am not sure about"} ${a.words}`, a.question)], "fooled");
  const other = (a: Ask) => (a.he ? "אפשר להתחיל?" : "Shall we start?");
  none("on the screen from an unrelated turn", (a) => [card(a.t - 5000, a.words, other(a))], "fooled");
  none("an unrelated observer turn", (a) => [card(a.t + 100, a.words, other(a), { turnId: "o99" })], "fooled");
  none("a card that names no line", (a) => [card(a.t + 100, a.words, "")], "fooled");
});

test("the expected answer counts for every question: generated, observed, prepared, and prepared before the question", () => {
  const all = (name: string, make: Parameters<typeof control>[0]) => {
    const c = control(make);
    assert.equal(c.right, c.of, name);
    return c;
  };
  assert.equal(all("generated", (a) => [card(a.t + 100, a.reference, a.question)]).early, 0);
  all("from the observer", (a) => [card(a.t + 100, a.reference, a.question, { turnId: "o7" })]);
  all("prepared, an old row without a kind", (a) => [
    { id: "1", atMs: a.t + 100, type: "card", turnId: "q1", badge: "bank", say: a.reference, facts: [], question: a.question },
  ]);
  const early = all("prepared, shown while the question was still being asked", (a) => [card(a.t - 800, a.reference, a.question, { badge: "bank" })]);
  assert.equal(early.early, early.of, "and counted apart, not as an answer after 0 ms");
});

const right = (say: string, e: Expected) => assert.equal(wording(say, e).wrong, undefined, say);
const wrong = (say: string, e: Expected, why: RegExp) => assert.match(wording(say, e).wrong ?? "counted as right", why, say);

test("the opposite and a guess are not the expected answer, in both languages", () => {
  const en: Expected = { labels: ["Postgres"], question: "Which database do you use?", reference: "We use Postgres." };
  right("We use Postgres.", en);
  right("No, we use Postgres.", en);
  right("We do not use MySQL, we use Postgres.", en);
  right("Postgres, not MySQL.", en);
  right("Not only Postgres, Redis too.", en);
  wrong("We do not use Postgres.", en, /denies/);
  wrong("We don’t use Postgres.", en, /denies/);
  wrong("Postgres: no.", en, /denies/);
  wrong("Maybe Postgres.", en, /not sure/);
  wrong("Postgres. Not sure though.", en, /not sure/);
  wrong("Do you mean Postgres?", en, /only asks/);
  const he: Expected = { labels: ["גיבוי"], question: "המידע שלי בטוח?", reference: "כן, יש גיבוי כל לילה." };
  right("כן, יש גיבוי כל לילה.", he);
  right("לא רק גיבוי, גם ניטור.", he);
  wrong("אין גיבוי.", he, /denies/);
  wrong("אנחנו לא עושים גיבוי.", he, /denies/);
  wrong("אולי יש גיבוי.", he, /not sure/);
  wrong("אני לא בטוח שיש גיבוי.", he, /not sure/);
});

test("when the expected answer itself denies or doubts, the card must do the same", () => {
  const open: Expected = { labels: ["staff"], question: "Who will staff the booth?", reference: "Staffing is not set yet." };
  right("Staffing is not set yet.", open);
  wrong("Staffing is set.", open, /leaves out the "not"/);
  const likely: Expected = { labels: ["plugin"], question: "What is the cause?", reference: "Likely the plugin update." };
  right("Probably the plugin.", likely);
  assert.match(wording("The plugin update.", likely).read.join(), /more certain/);
});

test("the figure of another client or service is wrong, in both languages", () => {
  const en: Expected = {
    labels: ["$500"],
    question: "How much is Acme hosting?",
    reference: "Acme hosting is $500.",
    notes: "Acme hosting is $500. Globex hosting is $500.",
  };
  right("Acme hosting is $500 a month.", en);
  right("It is $500.", en);
  right("Hosting is $500.", en);
  wrong("Currently $500.", en, /about Currently/); // a known limit: an unknown first word can be a name. It costs a credit, and the list of misses shows it
  wrong("Globex hosting is $500.", en, /about Globex/);
  wrong("Hosting is not $500.", en, /denies/);
  wrong("The quota is 500 pages.", en, /does not say/);
  const he: Expected = {
    labels: ["500 ₪"],
    question: "כמה עולה האחסון של אקמי?",
    reference: "האחסון של אקמי עולה 500 ₪.",
    notes: "האחסון של אקמי עולה 500 ₪.",
  };
  right("האחסון עולה 500 ₪.", he);
  wrong("האחסון של גלובקס עולה 500 ₪.", he, /about גלובקס/);
  const pays: Expected = { labels: ["500 ₪"], question: "כמה אקמי משלמת?", notes: "אקמי משלמת 500 ₪. גלובקס משלמת 700 ₪." };
  right("אקמי משלמת 500 ₪.", pays);
  wrong("גלובקס משלמת 500 ₪.", pays, /another figure/);
  const service: Expected = { labels: ["$50"], question: "How much is hosting?", notes: "Hosting is $50 a month. The design deposit is $50." };
  wrong("The design deposit is $50.", service, /is about/);
  right("The starter plan is $49 a month.", { labels: ["$49"], question: "What would that cost us?", notes: "Starter plan: $49 a month." });
});

test("a question about the past takes a past fact; a question about today's price does not take an old one", () => {
  const uptime: Expected = { labels: ["99.95"], question: "Also, what uptime did we have this year?", notes: "Uptime was 99.95." };
  right("Uptime was 99.95, so almost no downtime.", uptime);
  right("הזמינות השנה הייתה 99.95.", { labels: ["99.95"], question: "איזו זמינות הייתה לנו השנה?", notes: "זמינות השרת השנה הייתה 99.95." });
  const now: Expected = { labels: ["$400"], question: "How much is hosting?" };
  right("Hosting is $400.", now);
  right("Hosting is $400, it was $300.", now);
  wrong("Hosting was $400.", now, /old figure/);
  wrong("The expired hosting offer is $400.", now, /old figure/);
  wrong("Hosting is $400, which is no longer valid.", now, /old figure/);
  wrong("Hosting was $400.", { ...now, question: "How much did you say hosting is?" }, /old figure/);
  right("Hosting was $400.", { ...now, question: "What did we pay for hosting last year?" });
  const heNow: Expected = { labels: ["400 ₪"], question: "כמה עולה אחסון?" };
  right("אחסון עולה 400 ₪.", heNow);
  wrong("אחסון עלה בעבר 400 ₪.", heNow, /old figure/);
  wrong("ההצעה הישנה לאחסון הייתה 400 ₪.", heNow, /old figure/);
  right("אחסון היה 400 ₪.", { ...heNow, question: "כמה היה אחסון בשנה שעברה?" });
});

test("the link: the line that caused the card, a part of it, or an earlier line that asked the same", () => {
  assert.equal(linkOf(["And the release day?"], "And the release day? Thursday or Friday?"), "asked");
  assert.equal(linkOf(["We need hosting. How much is Acme hosting?"], "How much is Acme hosting?"), "asked");
  assert.equal(linkOf(["How much is Acme hosting?"], "So Acme hosting, what is the price again?"), "again");
  assert.equal(linkOf(["כמה עולה האחסון?"], "אז מה המחיר של אחסון?"), "again");
  assert.equal(linkOf(["How much is Globex hosting?"], "How much would Acme hosting cost us?"), undefined);
  assert.equal(linkOf(["Okay."], "Okay. So what is the cause?"), undefined);
  assert.equal(linkOf([], "How much is hosting?"), undefined);
});

/** One meeting with the question "How much is hosting?" and its answer $50. */
function hosting(lang: "en" | "he" = "en") {
  const g = dev.find((x) => x.lang === lang)!;
  const line = { ...g.lines[4]!, side: "them" as const, text: "How much is hosting?" };
  const moments = [{ id: "m1", afterLine: line.id, kind: "answer" as const, mustMention: ["$50"], latestMs: 4000, direct: true }];
  const golden = {
    ...g,
    context: "Hosting is $50 a month.",
    script: [],
    silent: [],
    allowedExtra: [],
    lines: g.lines.map((l, i) => (i === 4 ? line : l)),
    moments,
  };
  return { t: line.t, q: line.text, run: (rows: HistoryRow[]) => score4(golden, rows, g.lines.at(-1)!.t) };
}

test("each step is reported apart, and a miss says why", () => {
  const { t, q, run } = hosting();
  const of = (rows: HistoryRow[]) => run(rows).direct[0]!;
  const steps = (rows: HistoryRow[]) => [of(rows).seen, of(rows).own, of(rows).right];
  assert.deepEqual(steps([]), [undefined, undefined, undefined]);
  assert.deepEqual(steps([card(t + 100, "It is $50.", "Shall we start?")]), [100, undefined, undefined]);
  assert.deepEqual(steps([card(t + 100, "It is not $50.", q)]), [100, 100, undefined]);
  assert.deepEqual(steps([card(t + 100, "It is $50.", q)]), [100, 100, 100]);
  assert.match(of([card(t + 100, "It is $50.", "Shall we start?")]).why!, /for another line/);
  assert.match(of([card(t + 100, "It is $50.", q, { placement: "chip" })]).why!, /only a chip/);
  assert.match(of([card(t + 3000, "It is $50.", q)]).why!, /after 3000 ms/);
  assert.match(of([card(t + 100, "It is $50.", q), card(t + 400, "", "", { withdraw: true })]).why!, /gone after 300 ms/);
  assert.match(of([]).why!, /no answer card/);
});

test("a card from before the question counts through its link, apart from the fresh ones and out of the times", () => {
  const { t, run } = hosting();
  const before = run([card(t - 5000, "Hosting is $50 a month.", "And hosting, what is the price?")]);
  assert.deepEqual([before.direct[0]!.early, before.direct[0]!.right], [true, 0]);
  assert.match(before.direct[0]!.read.join(), /before the question.*earlier line/);
  const m = new Map(pool4([before]).map((x) => [x.id, x]));
  assert.deepEqual([m.get("right")!.hits, m.get("right.early")!.hits, m.get("right.fresh")!.hits, m.get("right.p95")!.value], [1, 1, 0, null]);
  assert.match(lines4([before]).join("\n"), /READ/);
});

test("language: the reply is judged by the Ask question, the window's own words by the interface, both ways", () => {
  const LABEL = { he: "ה-AI לא זמין: תשובה מתוך ההערות", en: "AI offline: from notes" };
  const REPLY = { he: "רינה: לדבר עם משאבי אנוש", en: "Rina: talk to HR about the role" };
  const Q = { he: "על מה רינה הסכימה?", en: "What did Rina agree to do?" };
  const langs = ["he", "en"] as const;
  const ask = (ui: "he" | "en", label: string, reply: string, question: string) => {
    const g = dev[0]!;
    const row: HistoryRow = { id: "k1-me", atMs: g.lines.at(-1)!.t, type: "card", turnId: "k1", badge: "me", question, say: label + ": " + reply, facts: [] };
    return Object.fromEntries(score4({ ...g, moments: [] }, [row], g.lines.at(-1)!.t, ui).langs.map((l) => [l.what, l.want === l.got]));
  };
  for (const ui of langs)
    for (const l of langs) {
      const other = l === "he" ? "en" : "he";
      assert.deepEqual(ask(ui, LABEL[ui], REPLY[l], Q[l]), { label: true, reply: true }, `${ui} window, ${l} question and reply`);
      assert.deepEqual(ask(ui, LABEL[ui], REPLY[other], Q[l]), { label: true, reply: false }, `${ui} window, ${l} question, ${other} reply`);
      assert.deepEqual(ask(ui, LABEL[ui === "he" ? "en" : "he"], REPLY[l], Q[l]), { label: false, reply: true }, `${ui} window with the other label`);
    }
  assert.deepEqual(splitLabel("Nothing about that in the call so far."), { label: "Nothing about that in the call so far.", reply: "" });
  assert.deepEqual(splitLabel(REPLY.en), { label: "", reply: REPLY.en });
});

test("a chip title in another language than the call is counted, on its own line", () => {
  const { t, q, run } = hosting();
  const s = run([card(t + 100, "It is $50.", q, { placement: "chip", label: "מחיר אחסון" })]);
  const m = new Map(pool4([s]).map((x) => [x.id, x]));
  assert.deepEqual([m.get("lang.chip")!.hits, m.get("lang.reply")!.hits], [1, 0]);
});
