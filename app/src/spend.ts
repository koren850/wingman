// What was spent, read back from the saved calls (calls/<id>/usage.jsonl). A totals row (role "summary") holds the whole call so far, and a call can have several
// (before the summary, after it, and one more each time the summary is written again), so they are never added up: only what a row adds to the one before it counts.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Row = { t?: unknown; role?: unknown; totalUsd?: unknown; llmUsd?: unknown; usd?: unknown };
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

/** The rows of usage.jsonl of one call. A broken line is skipped, no file means no rows. */
export function usageRows(dir: string): Row[] {
  const f = join(dir, "usage.jsonl");
  if (!existsSync(f)) return [];
  const out: Row[] = [];
  for (const line of readFileSync(f, "utf8").split("\n")) {
    try {
      const r = JSON.parse(line) as Row | null;
      if (r && typeof r === "object") out.push(r);
    } catch {
      /* an empty or cut line */
    }
  }
  return out;
}

/** One call's spend as [time, usd] steps that add up to its total. A call with no totals row (it crashed) counts the AI calls it logged. */
export function spendSteps(rows: Row[]): [number, number][] {
  const totals = rows.filter((r) => r.role === "summary" && typeof r.totalUsd === "number");
  if (!totals.length) return rows.filter((r) => num(r.usd)).map((r) => [Number(r.t), num(r.usd)]);
  let seen = 0;
  const steps: [number, number][] = [];
  for (const r of totals) {
    const usd = num(r.totalUsd) - seen;
    if (usd <= 0) continue;
    seen += usd;
    steps.push([Number(r.t), usd]);
  }
  return steps;
}

/** AI spend of one call so far (its last totals row), for work that goes on after the call ended. */
export const callLlmUsd = (dir: string): number => num(usageRows(dir).findLast((r) => r.role === "summary")?.llmUsd);

/** Spend of all saved calls in the calendar month of `now` (local time). calls/latest is a link to a call that is already counted. */
export function monthSpend(callsDir: string, now = new Date()): number {
  if (!existsSync(callsDir)) return 0;
  let sum = 0;
  for (const d of readdirSync(callsDir)) {
    const dir = join(callsDir, d);
    try {
      if (!lstatSync(dir).isDirectory()) continue;
      for (const [t, usd] of spendSteps(usageRows(dir))) {
        const at = new Date(t);
        if (at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth()) sum += usd;
      }
    } catch {
      /* a call that cannot be read is skipped */
    }
  }
  return sum;
}
