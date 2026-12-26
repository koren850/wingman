// The invented notes of data/notes-bench: the text that answers a question must be in the prompt. The numbers are floors under what was measured, so a change
// that loses answers fails here. `pnpm exec tsx qa/notes-bench.ts --misses` shows which.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BUDGETS } from "./context/budget.ts";
import { loadMeetings, reach, runBench } from "../qa/notes-bench.ts";

test("every answer in the bench is really in its notes", () => {
  for (const split of ["tune", "held"] as const)
    for (const m of loadMeetings(split))
      for (const q of m.questions)
        if (q.answer)
          assert.ok(
            m.files.some((f) => f.text.includes(q.answer)),
            `${m.id}: ${q.answer}`,
          );
});

test("files that fit are whole in the prompt: every answer is there, also for a question in another language", () => {
  const rows = runBench("tune");
  assert.equal(reach(rows), 1);
});

test("files that must be searched: most answers are found, for direct questions and for the observer, inside the budget", () => {
  const rows = runBench("tune", { searchOnly: true });
  for (const role of ["moment", "observer"] as const) {
    const xs = rows.filter((r) => r.role === role);
    assert.ok(reach(xs) >= 0.65, `${role}: ${reach(xs)}`);
    assert.ok(xs.every((r) => r.bg <= DEFAULT_BUDGETS[role].retrieved));
  }
});
