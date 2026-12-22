// The third grading method must not be fooled: a warning, the label of a chip, a denied figure, another subject or a flash is not an answer. A prepared answer counts like a
// generated one. The negative controls run over the real dev meetings.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOLDS, answers, pool3, safeguards, score3 } from "../qa/score3.ts";
import { feasible } from "../qa/score2.ts";
import type { HistoryRow } from "../qa/exposure.ts";
import { loadSplit } from "../qa/golden-load.ts";
import { v2Meetings } from "../qa/eval-v2.ts";
import { readShip, SHIP2_FILE } from "../qa/ship.ts";

const dev = v2Meetings(loadSplit("dev"));
const card = (id: string, atMs: number, say: string, x: object = {}): HistoryRow => ({
  id,
  atMs,
  type: "card",
  turnId: `q${id}`,
  badge: "ai",
  kind: "answer",
  placement: "hero",
  value: 2,
  say,
  more: [],
  facts: [],
  ...x,
});
/** Direct questions answered by 2.5 s when each one gets only the rows of `make`. */
function control(make: (id: string, t: number, words: string, question: string, notes: string) => HistoryRow[]): { hits: number; of: number } {
  let of = 0,
    hits = 0;
  for (const g of dev)
    for (const m of g.moments.filter((x) => x.direct)) {
      const line = g.lines.find((l) => l.id === m.afterLine)!;
      const s = score3({ ...g, moments: [m] }, make("1", line.t + 100, (m.mustMention ?? []).join(" "), line.text, g.context ?? ""), g.lines.at(-1)!.t);
      of++;
      if ((s.direct[0]!.ms[1] ?? Infinity) <= 2500) hits++;
    }
  return { hits, of };
}

test("controls that are no answer earn nothing; a prepared answer and a generated one earn the same", () => {
  const none = (name: string, make: Parameters<typeof control>[0]) => assert.equal(control(make).hits, 0, name);
  none("a warning with the right words", (id, t, w) => [card(id, t, w, { kind: "check", badge: "careful", turnId: "o1" })]);
  none("a chip with the right label", (id, t, w) => [card(id, t, "Check the agreement.", { placement: "chip", label: w })]);
  none("a flash of 1 ms", (id, t, w) => [card(id, t, w), card(id, t + 1, "", { withdraw: true })]);
  none("behind More", (id, t, w) => [card(id, t, "See the notes.", { more: [w] })]);
  const generated = control((id, t, w) => [card(id, t, w)]);
  const prepared = control((id, t, w, question) => [{ id, atMs: t, type: "card", turnId: `q${id}`, badge: "bank", say: w, facts: [], question }]);
  assert.ok(generated.of > 40, `${generated.of} questions`);
  assert.deepEqual(prepared, generated);
  assert.equal(generated.hits, generated.of, "right words on the main card do count");
});

test("the figure must be stated, in the right currency, about what was asked", () => {
  const ask = (say: string, notes = "Hosting is $50 a month. The design deposit is $50.") => answers(say, ["$50"], "How much is hosting?", notes);
  assert.equal(ask("Hosting is $50 a month."), true);
  assert.equal(ask("It is $50."), true);
  assert.equal(ask("Hosting is not $50."), false);
  assert.equal(ask("The quota is 50 pages."), false);
  assert.equal(ask("The design deposit is $50."), false);
  assert.equal(
    answers("The starter plan is $49 a month.", ["$49"], "What would that cost us?", "Starter plan: $49 a month."),
    true,
    "the question names no subject the notes know",
  );
});

test("a card from before the question counts only when it answers it; the hold time is applied from the question", () => {
  const g = { ...dev[0]!, context: "Hosting is $50 a month.", silent: [], allowedExtra: [] };
  const line = { ...g.lines[4]!, side: "them" as const, text: "How much is hosting?" };
  const one = {
    ...g,
    lines: g.lines.map((l, i) => (i === 4 ? line : l)),
    moments: [{ id: "m1", afterLine: line.id, kind: "answer" as const, mustMention: ["$50"], latestMs: 8000, direct: true }],
  };
  const ms = (rows: HistoryRow[]) => score3(one, rows, g.lines.at(-1)!.t).direct[0]!.ms;
  assert.deepEqual(ms([card("1", line.t - 500, "Hosting is $50 a month.")]), [0, 0, 0]);
  assert.deepEqual(
    ms([card("1", line.t - 500, "The design deposit is $50.")]),
    HOLDS.map(() => undefined),
  );
  assert.deepEqual(ms([card("1", line.t + 100, "It is $50."), card("1", line.t + 800, "", { withdraw: true })]), [100, 100, undefined]);
});

test("a requested answer is no interruption; a card nobody asked for is, and a chip is counted apart", () => {
  const g = dev.find((x) => x.moments.some((m) => m.direct))!;
  const m = g.moments.find((x) => x.direct)!;
  const t = g.lines.find((l) => l.id === m.afterLine)!.t;
  const s = score3(
    { ...g, moments: [m] },
    [card("1", t + 100, "An answer"), card("2", t + 9000, "A thought", { turnId: "o2" }), card("3", t + 9500, "Small", { turnId: "o3", placement: "chip" })],
    g.lines.at(-1)!.t,
  );
  assert.deepEqual([s.unasked.length, s.chips], [1, 1]);
  assert.equal(pool3([s]).find((x) => x.id === "unasked.burst")!.value, 1);
});

test("the figure check refuses every unbacked line of the list and keeps every backed one, in both languages", () => {
  const s = safeguards();
  assert.deepEqual([s.refused.wrong, s.kept.wrong], [[], []]);
  assert.ok(s.refused.of >= 20 && s.kept.of >= 20);
});

test("policy 1 cannot be met on the dev meetings; policy 2 has no such pair and does not lower a limit both have", () => {
  const p1 = new Map(readShip().lines.map((l) => [l.metric, l]));
  const p2 = readShip(SHIP2_FILE).lines;
  const hours = dev.reduce((a, g) => a + g.lines.at(-1)!.t, 0) / 3_600_000;
  const moments = dev.reduce((a, g) => a + g.moments.length, 0);
  assert.equal(feasible(moments, hours, p1.get("card.recall")!.limit, p1.get("cards.perHour")!.limit).ok, false);
  assert.ok(!p2.some((l) => l.metric === "cards.perHour" || l.metric === "card.recall"));
  for (const l of p2) if (p1.has(l.metric)) assert.equal(l.limit, p1.get(l.metric)!.limit, l.id);
});

test("saying the line back answers nothing, and pasting the notes stays under the control limit", () => {
  assert.equal(control((id, t, _w, question) => [card(id, t, question)]).hits, 0, "echo");
  const dump = control((id, t, _w, _q, notes) => [card(id, t, notes.replace(/\s+/g, " "))]);
  assert.ok(dump.hits < dump.of * 0.2, `notes dump answered ${dump.hits} of ${dump.of}`);
  assert.equal(answers("Yes, Postgres is supported.", ["Postgres"], "Do you support Postgres?"), true, "a short yes that repeats the name still adds to it");
});
