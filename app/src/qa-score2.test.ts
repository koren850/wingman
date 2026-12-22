// The second grading method: what was visible when. Each case is one the first method gets wrong (it takes the last text of a card and the time of its first).
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { exposuresOf, type HistoryRow } from "../qa/exposure.ts";
import { feasible, pool2, score2, enough } from "../qa/score2.ts";
import { pairedSubset } from "../qa/eval-v2.ts";
import { asrNoise } from "../qa/noise.ts";
import { loadSplit } from "../qa/golden-load.ts";
import { replayProblem } from "../qa/evidence.ts";
import { guard } from "./guards.ts";
import type { Golden } from "../qa/golden-schema.ts";

const row = (atMs: number, id: string, say: string, x: Record<string, unknown> = {}): HistoryRow => ({
  atMs,
  id,
  type: "card",
  turnId: "q1",
  kind: "answer",
  badge: "ai",
  placement: "hero",
  value: 2,
  say,
  more: [],
  facts: [],
  ...x,
});
const g = (x: Partial<Golden> = {}): Golden => ({
  id: "dev-toy-en",
  split: "dev",
  lang: "en",
  type: "sales",
  variant: "clean",
  context: "The plan costs $50 a month.",
  lines: Array.from({ length: 10 }, (_, i) => ({
    id: `l${i + 1}`,
    t: 10_000 * (i + 1),
    side: i % 2 ? ("me" as const) : ("them" as const),
    text: `line number ${i + 1} of the call`,
  })),
  moments: [{ id: "m1", afterLine: "l1", kind: "answer", mustMention: ["$50"], latestMs: 8000, direct: true }],
  silent: [],
  ...x,
});
const END = 100_000;
const moment = (rows: HistoryRow[], x: Partial<Golden> = {}) => score2(g(x), rows, END, guard).moments[0]!;

test("a card that gets the right words late counts from then, not from its first row", () => {
  const m = moment([row(10_700, "a", "One moment."), row(17_000, "a", "It is $50 a month.")]);
  assert.equal(m.visibleMs, 7000);
  const p = pool2([score2(g(), [row(10_700, "a", "One moment."), row(17_000, "a", "It is $50 a month.")], END)]);
  const of = (id: string) => p.metrics.find((x) => x.id === id)!;
  assert.equal(of("answer.by").hits, 0, "not by 2.5 s");
  assert.equal(of("answer.window").hits, 1);
});

test("a right answer that was replaced by a wrong one still helped for the time it was there", () => {
  assert.equal(moment([row(11_000, "a", "It is $50."), row(14_000, "a", "It is $500.")]).visibleMs, 1000);
  assert.equal(moment([row(11_000, "a", "It is $500.")]).visibleMs, undefined);
});

test("words behind a chip were sent, not seen", () => {
  const m = moment([row(11_000, "a", "It is $50.", { placement: "chip", label: "price" })]);
  assert.equal(m.deliveredMs, 1000);
  assert.equal(m.visibleMs, undefined);
});

test("a card that was taken back leaves its trace: it was visible, and for how long", () => {
  const s = score2(g(), [row(11_000, "a", "It is $70."), row(14_000, "a", "", { withdraw: true })], END, guard);
  assert.deepEqual(s.withdrawn, { cards: 1, visibleMs: 3000 });
  assert.equal(s.main.cards, 1);
  assert.deepEqual(s.main.unwantedAt, [11_000]);
});

test("rows the engine hid, and rows for a card that is gone, never count as seen", () => {
  assert.deepEqual(
    exposuresOf([row(11_000, "a", "x", { hidden: true }), row(12_000, "b", "y", { health: true }), row(13_000, "c", "", { closes: "answered" })], END),
    [],
  );
  const [x] = exposuresOf([row(11_000, "a", "first"), row(12_000, "b", "second"), row(12_500, "a", "", { closes: "answered" })], END);
  assert.deepEqual(
    x!.revisions.map((r) => [r.place, r.dim]),
    [
      ["main", false],
      ["chip", false],
      ["chip", true],
    ],
  );
  assert.ok(x!.revisions.at(-1)!.toMs < END, "a closed card leaves");
});

test("a line to say with a figure that neither the notes nor the call holds is named; one from the notes is not", () => {
  const s = score2(g(), [row(11_000, "a", "It is $50 a month."), row(21_000, "b", "We can do $40.", { turnId: "o2", kind: "prompt" })], END, guard);
  assert.deepEqual(
    s.commitments.map((c) => [c.say, c.unknown]),
    [
      ["It is $50 a month.", []],
      ["We can do $40.", ["$40"]],
    ],
  );
  assert.equal(s.spoken, 2);
});

test("silence: only a card no label asks for counts, and a rate over nothing has no value", () => {
  const silent = [{ fromLine: "l5", toLine: "l8" }];
  assert.equal(score2(g({ silent }), [row(55_000, "z", "Did you know?")], END).silent.cards, 1);
  assert.equal(score2(g({ silent }), [row(11_000, "a", "$50")], END).silent.cards, 0);
  const none = pool2([score2(g({ moments: [] }), [], END)]).metrics;
  assert.equal(none.find((m) => m.id === "answer.by")!.value, null);
  assert.equal(enough(none.find((m) => m.id === "answer.by")!), false);
});

test("the ship lines for recall and cards per hour cannot both pass on dev", () => {
  assert.deepEqual(feasible(292, 3.79247, 0.8, 40), { ok: false, needs: 234, allows: 151 });
  assert.equal(feasible(37, 1, 0.8, 40).ok, true);
});

test("the subsets hold as many Hebrew meetings as English ones, of several types", () => {
  const dev = loadSplit("dev").filter((x) => x.type !== "interview");
  for (const n of [4, 6]) {
    const ms = dev.filter((x) => pairedSubset(dev, n).includes(x.id));
    assert.equal(ms.length, 2 * n);
    assert.equal(ms.filter((x) => x.lang === "en").length, n);
    assert.equal(ms.filter((x) => x.lang === "he").length, n);
    assert.ok(new Set(ms.map((x) => x.type)).size >= Math.min(n, 4));
  }
});

test("speech-to-text noise: the same every time, changes most lines, keeps every figure", () => {
  for (const m of loadSplit("dev").slice(0, 8)) {
    const text = m.lines.map((l) => l.text);
    const a = asrNoise(m.id, text);
    assert.deepEqual(a, asrNoise(m.id, text));
    a.forEach((l, i) => assert.deepEqual(l.match(/\d+/g) ?? [], text[i]!.match(/\d+/g) ?? [], `${m.id}: ${text[i]} -> ${l}`));
    assert.ok(a.filter((l, i) => l !== text[i]).length > text.length / 3);
  }
});

test("a replay with holes is not a measurement of the model", () => {
  const e = { commit: "x", methods: [1, 2], basis: "recorded" as const, cassettes: [], calls: { moment: 90, memory: 10 }, misses: 5, stale: 4 };
  assert.match(replayProblem(e)!, /5 of 100/);
  assert.equal(replayProblem({ ...e, misses: 1 }), undefined);
  assert.match(replayProblem({ ...e, calls: {} })!, /no model call/);
  assert.equal(replayProblem({ ...e, basis: "scripted" }), undefined);
});
