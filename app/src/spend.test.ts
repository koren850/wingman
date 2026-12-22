// The monthly total: each call counts once, in the month (and the year) it was spent.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLlmUsd, monthSpend } from "./spend.ts";
import { CostMeter } from "./cost.ts";
import { loadSettings } from "./settings.ts";

const NOW = new Date(2026, 10, 20, 12);
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
function calls(by: Record<string, object[]>) {
  const root = join(mkdtempSync(join(tmpdir(), "wm-spend-")), "calls");
  for (const [id, rows] of Object.entries(by)) {
    mkdirSync(join(root, id), { recursive: true, mode: 0o700 });
    writeFileSync(join(root, id, "usage.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + '\n{"cut');
  }
  return root;
}
const total = (t: number, usd: number) => ({ t, role: "summary", llmUsd: usd / 2, totalUsd: usd });

test("the totals rows of one call are running totals: the last one counts, not their sum", () => {
  near(monthSpend(calls({ A: [total(at(2026, 11, 3), 1), total(at(2026, 11, 3), 1.2)], B: [total(at(2026, 11, 4), 0.5)] }), NOW), 1.7);
});

test("calls/latest is not a second call", () => {
  const root = calls({ A: [total(at(2026, 11, 3), 1)] });
  symlinkSync(join(root, "A"), join(root, "latest"), "junction");
  near(monthSpend(root, NOW), 1);
});

test("the same month of last year does not count, and a summary written later counts in its own month", () => {
  near(monthSpend(calls({ A: [total(at(2025, 11, 3), 9)], B: [total(at(2026, 10, 30), 2), total(at(2026, 11, 2), 2.1)] }), NOW), 0.1);
});

test("a call that crashed before its totals row counts the AI calls it logged", () => {
  near(
    monthSpend(
      calls({
        A: [
          { t: at(2026, 11, 3), role: "moment", usd: 0.02 },
          { t: at(2026, 11, 3), role: "memory", usd: 0.01 },
        ],
      }),
      NOW,
    ),
    0.03,
  );
});

test("work after the call goes on from what the call spent: the cap of the call holds for both", () => {
  const root = calls({ A: [total(at(2026, 11, 3), 3.9)] });
  const S = loadSettings({ env: {}, userFile: "/nonexistent/x.yaml", argv: ["--set", "budget.maxUsdPerCall=1.9"] }).settings;
  const m = new CostMeter(S.budget.prices, S.budget);
  assert.equal(m.llmState(), "ok");
  m.already = callLlmUsd(join(root, "A"));
  assert.equal(m.llmState(), "capped");
  assert.equal(m.llmUsd, 0, "its own spend is still counted alone");
});
