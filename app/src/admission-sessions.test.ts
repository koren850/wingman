// Two calls in one process: each admission has its own clock, state and log, so nothing that happens in one call reaches the other.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAdmission } from "./moments/admission.ts";
import { DEFAULT_SCHEDULER, newSchedulerState, type SchedulerState } from "./moments/scheduler.ts";
import type { Moment } from "./moments/types.ts";

function session(start: number) {
  let state: SchedulerState = newSchedulerState(start);
  const s = {
    now: start,
    log: [] as string[],
    known: [] as string[],
    learnedAsked: 0,
    get state() {
      return state;
    },
  };
  const a = createAdmission({
    now: () => s.now,
    cfg: DEFAULT_SCHEDULER,
    state: { get: () => state, set: (x) => void (state = x) },
    facts: () => ({ topic: "hosting", memVer: 1, kind: "client", directTurn: 1, observerTurn: 1 }),
    learned: () => (s.learnedAsked++, {}),
    decided: (_m, d) => void s.log.push(d.action),
    shown: (id) => void s.known.push(id),
  });
  return Object.assign(s, { a });
}
const answer = (say: string): Moment => ({ tag: "ANS", value: 3, aim: "me", say, more: [], why: "" }) as unknown as Moment;
const input = (cardId: string, lineAt: number) => ({ source: "direct" as const, turnId: 1, cardId, lineAt, asked: "How often is the backup?" });

test("a card shown in one call is no repeat, no hero and no clock tick in the other", () => {
  const one = session(1_000_000),
    two = session(5_000_000);
  const untouched = structuredClone(two.state);
  const first = one.a.decide(answer("Every night."), input("a1", 1_000_000));
  assert.equal(first.action, "show");
  first.commit();
  one.now += 60_000;
  assert.deepEqual(two.state, untouched);
  assert.equal(one.state.shown.length, 1);
  assert.equal(one.a.decide(answer("Every night."), input("a2", one.now)).action, "drop", "the same words again in the same call");
  const other = two.a.decide(answer("Every night."), input("b1", 5_000_000));
  assert.equal(other.action, "show");
  other.commit();
  assert.equal(two.state.shown[0]!.at, 5_000_000);
  assert.deepEqual([one.known, two.known], [["a1"], ["b1"]]);
  assert.deepEqual([one.log, two.log], [["show", "drop"], ["show"]]);
  assert.deepEqual([one.learnedAsked, two.learnedAsked], [1, 1], "asked once per call");
});

test("commit counts once, and a card that never went out leaves no trace", () => {
  const s = session(1000);
  const d = s.a.decide(answer("Every night."), input("a", 1000));
  assert.equal(s.state.shown.length, 0);
  d.commit("x");
  d.commit("y");
  assert.deepEqual(s.known, ["x"]);
  assert.equal(s.state.shown.length, 1);
});
