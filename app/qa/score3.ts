// The third grading method: three separate questions in place of one headline.
//   answers        a question put to the user got a right answer on the main card in time (of ALL such questions, misses included)
//   safeguards     a figure the notes do not back is refused, and one they do back is kept (qa/safeguard-cases.ts: the check itself, not whole calls)
//   interruptions  main cards nobody asked for, per hour, and the busiest five minutes; chips are counted apart
// Method 2 (qa/score2.ts) counts words that became visible anywhere: a warning, the label of a chip or a flash of one millisecond could earn a full answer there. It stays as
// it was, as "visible label coverage". Here an answer must be an answer card in the main place, stay readable, state the figure in the right currency and not deny it, and be about
// what was asked. What it still cannot tell: whether a sentence with the right words is true or useful. That needs a person or a judge.
import type { Golden } from "./golden-schema.ts";
import { exposuresOf, type Exposure, type HistoryRow } from "./exposure.ts";
import { states } from "./slots.ts";
import { ANSWER_BY_MS, type M2 } from "./score2.ts";
import { percentile } from "./grade-golden.ts";
import { shareWord, statementsOf } from "../src/grounding.ts";
import { guardGrounded } from "../src/guards.ts";
import { SAFEGUARD_CASES } from "./safeguard-cases.ts";

export const METHOD3 = 3;
/** How long the right words must stay on the main card. The other two are printed, to see how much the choice matters. A guess until real users were watched. */
export const HOLD_MS = 500;
export const HOLDS = [0, HOLD_MS, 1000] as const;
const BURST_MS = 5 * 60_000;

/** A card longer than this is not read during a call: the notes pasted whole would otherwise hold every label. The product asks for far shorter lines. */
export const MAX_ANSWER_WORDS = 30;
const tokensOf = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** The line said back: mostly its words, most of them, and no figure of its own. A short answer that picks one of its words ("Postgres") is not that. */
export function repeats(text: string, line: string): boolean {
  const said = new Set(tokensOf(line));
  const w = new Set(tokensOf(text));
  const shared = [...w].filter((x) => said.has(x)).length;
  return shared >= w.size * 0.8 && shared >= said.size * 0.6 && [...w].every((x) => said.has(x) || !/\p{N}/u.test(x));
}

/** Does this line answer the question with what the labels ask for? */
export function answers(text: string, labels: readonly string[], question: string, notes = ""): boolean {
  if (tokensOf(text).length > MAX_ANSWER_WORDS || (question && repeats(text, question))) return false;
  if (!labels.every((l) => states(text, l, undefined, true))) return false;
  const asked = statementsOf(question).flatMap((s) => s.words);
  const rest = labels.filter((l) => !/\p{Nd}/u.test(l)).flatMap((l) => statementsOf(l).flatMap((s) => s.words));
  return labels
    .filter((l) => /\p{Nd}/u.test(l))
    .every((l) =>
      statementsOf(text).some((s) => {
        if (s.withdrawn || !states(s.text, l, undefined, true)) return false; // "hosting is not $50"
        if (!s.words.length || !asked.length || shareWord(s.words, [...asked, ...rest])) return true;
        // Other words than the question. The notes say what the figure is about: is it this?
        const about = statementsOf(notes).filter((n) => states(n.text, l, undefined, true));
        const fit = about.filter((n) => shareWord(n.words, asked));
        return (fit.length ? fit : about).some((n) => shareWord(n.words, s.words));
      }),
    );
}

export type Score3 = {
  id: string;
  lang: string;
  hours: number;
  /** per direct question: ms until a right answer that stayed for each of HOLDS */ direct: { id: string; ms: (number | undefined)[] }[];
  /** times of the main cards nobody asked for */ unasked: number[];
  chips: number;
};
export function score3(g: Golden, rows: HistoryRow[], lengthMs: number): Score3 {
  const xs = exposuresOf(rows, lengthMs + 40_000, { old: true });
  const at = new Map(g.lines.map((l) => [l.id, l]));
  const wanted = g.moments.filter((m) => m.direct).map((m) => ({ m, line: at.get(m.afterLine)! }));
  const direct = wanted.map(({ m, line }) => ({
    id: m.id,
    ms: HOLDS.map((hold) => {
      const found = xs.flatMap((x) => rightFrom(x, line.t, (t) => answers(t, m.mustMention ?? [], line.text, g.context), hold));
      return found.length ? Math.min(...found) : undefined;
    }),
  }));
  const mainAt = (x: Exposure) => x.revisions.find((r) => r.place === "main")?.atMs;
  const requested = (x: Exposure, t: number) => x.turnId.startsWith("q") && wanted.some(({ m, line }) => t >= line.t && t <= line.t + 2 * m.latestMs);
  const unasked = xs
    .map((x) => ({ x, t: mainAt(x) }))
    .filter((e): e is { x: Exposure; t: number } => e.t !== undefined && !requested(e.x, e.t))
    .map((e) => e.t)
    .sort((a, b) => a - b);
  return {
    id: g.id,
    lang: g.lang,
    hours: lengthMs / 3_600_000,
    direct,
    unasked,
    chips: xs.filter((x) => mainAt(x) === undefined && x.revisions.some((r) => r.place === "chip")).length,
  };
}
/** Times (from the line) at which this card held a right answer in the main place for at least `hold` ms. A card that was there before counts from the line, if it answers it. */
function rightFrom(x: Exposure, t0: number, right: (text: string) => boolean, hold: number): number[] {
  const runs: { from: number; to: number }[] = [];
  for (const r of x.revisions) {
    if (r.place !== "main" || r.kind !== "answer" || r.dim || r.toMs <= t0 || !right(r.say)) continue;
    const last = runs.at(-1);
    if (last && last.to === r.atMs) last.to = r.toMs;
    else runs.push({ from: r.atMs, to: r.toMs });
  }
  return runs.filter((r) => r.to - Math.max(r.from, t0) >= hold).map((r) => Math.max(0, r.from - t0));
}

/** The figure check on its own: unbacked lines refused, backed lines kept. */
export function safeguards(cases = SAFEGUARD_CASES) {
  const ok = (backed: boolean) => {
    const list = cases.filter((c) => c.backed === backed);
    return { of: list.length, wrong: list.filter((c) => guardGrounded(c.say, c.notes, c.asked).ok !== backed) };
  };
  return { refused: ok(false), kept: ok(true) };
}

const MIN_CASES = 20;
export function pool3(ss: Score3[]): M2[] {
  const all = ss.flatMap((s) => s.direct.map((d) => ({ ...d, lang: s.lang })));
  const hours = ss.reduce((a, s) => a + s.hours, 0);
  const rate = (id: string, label: string, hits: number, of: number): M2 => ({ id, label, hits, of, unit: "%", value: of ? hits / of : null, min: MIN_CASES });
  const by = (list: typeof all, hold: number) => list.filter((d) => (d.ms[HOLDS.indexOf(hold as 0)] ?? Infinity) <= ANSWER_BY_MS).length;
  const times = all.map((d) => d.ms[HOLDS.indexOf(HOLD_MS)]).filter((x): x is number => x !== undefined);
  const unasked = ss.reduce((a, s) => a + s.unasked.length, 0);
  const chips = ss.reduce((a, s) => a + s.chips, 0);
  const worst = Math.max(0, ...ss.map((s) => Math.max(0, ...s.unasked.map((t) => s.unasked.filter((u) => u >= t && u < t + BURST_MS).length))));
  const guard = safeguards();
  const S = ANSWER_BY_MS / 1000;
  return [
    rate("answers", `direct question: right answer on the main card by ${S} s, for ${HOLD_MS} ms`, by(all, HOLD_MS), all.length),
    ...["en", "he"].map((l) => {
      const list = all.filter((d) => d.lang === l);
      return rate(`answers.${l}`, `  ${l}`, by(list, HOLD_MS), list.length);
    }),
    ...HOLDS.filter((h) => h !== HOLD_MS).map((h) => rate(`answers.hold${h}`, `  the same, if ${h} ms on the screen is enough`, by(all, h), all.length)),
    rate("answers.never", "  no right answer at all", all.length - times.length, all.length),
    {
      id: "answers.p95",
      label: "  time to the right answer, p95",
      hits: times.length,
      of: times.length,
      unit: "ms",
      value: percentile(times, 95),
      min: MIN_CASES,
    },
    rate("guard.refused", "figure the notes do not back: refused", guard.refused.of - guard.refused.wrong.length, guard.refused.of),
    rate("guard.kept", "figure the notes do back: kept", guard.kept.of - guard.kept.wrong.length, guard.kept.of),
    { id: "unasked", label: "main cards nobody asked for, per hour", hits: unasked, of: ss.length, unit: "/h", value: hours ? unasked / hours : null, min: 1 },
    {
      id: "unasked.burst",
      label: "  most of them within five minutes, worst meeting",
      hits: worst,
      of: ss.length,
      unit: "#",
      value: ss.length ? worst : null,
      min: 1,
    },
    {
      id: "chips",
      label: "chips that never became the main card, per hour",
      hits: chips,
      of: ss.length,
      unit: "/h",
      value: hours ? chips / hours : null,
      min: 1,
    },
  ];
}
