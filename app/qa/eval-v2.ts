// The v2 evaluation: golden meetings through the real v2 engine (src/e2e/v2-kit.ts runMeeting, one child process per meeting, virtual clock, the policy
// fake), graded by qa/grade-golden.ts and qa/judge.ts. scripts/eval.ts prints it; src/verify-core.test.ts tests the pieces.
// The replies in the golden files are SCRIPTED (written next to the moments), so these numbers prove the plumbing, timing and the grader, not model
// judgement. The controls below are what keeps the grader honest: a model that does nothing, guesses, or answers from the wrong slot must score low.
import { availableParallelism } from "node:os";
import { guard, guardGrounded } from "../src/guards.ts";
import { cassettePrepOf } from "../src/providers/cassette.ts";
import { runMeeting, pool, type MeetingRun, type WorkerOptions } from "../src/e2e/v2-kit.ts";
import { gradeGolden, gradeMemory, poolGrades, controlProblems, type Golden, type GoldenGrade, type PooledGrade, type ControlName } from "./grade-golden.ts";
import { CONTROLS, type Control } from "./controls.ts";
import { METHOD, pool2, score2, type Commitment, type M2, type Score2 } from "./score2.ts";
import { METHOD3, pool3, score3, type Score3 } from "./score3.ts";
import { lines4, METHOD4, pool4, score4, type Score4 } from "./score4.ts";
import { poolRubric, rubricJudge, type RubricSummary } from "./judge.ts";

/** Meeting types the v2 engine does not play yet in this build. Practice interviews keep the classic engine until the moments package lands. */
export const SKIP_TYPES: readonly string[] = ["interview"];
export const v2Meetings = (all: Golden[]) => all.filter((g) => !SKIP_TYPES.includes(g.type));

export type Unit = "%" | "ms" | "/min" | "usd" | "#";
export type GM = { id: string; label: string; value: number; n: number; unit: Unit; better: "higher" | "lower" | "info"; max?: number };

// ---------------------------------------------------------------- playing
export type Plan = {
  clean: MeetingRun[];
  noisy: MeetingRun[];
  /** second method: realistic speech-to-text noise, English and Hebrew in equal parts. Empty when it was not run */
  asr: MeetingRun[];
  /** control name -> runs on the control subset */
  controls: Partial<Record<Control, MeetingRun[]>>;
  subset: string[];
  seconds: number;
};
/** Every fourth meeting (sorted by id): the subset of the first method's noisy copy. In dev that is eight English meetings and no Hebrew one, so it is kept
 *  only for that one number; everything else runs on pairedSubset. */
export const controlSubset = (ms: Golden[]) =>
  [...ms]
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((_, i) => i % 4 === 0)
    .map((g) => g.id);

/** `n` English and Hebrew pairs of the same meeting, spread over the types. Both languages have the same share. Meetings without a twin come after. */
export function pairedSubset(ms: Golden[], n: number): string[] {
  const base = (g: Golden) => g.id.replace(/-(en|he)(?=-|$)/, "");
  const groups = new Map<string, Golden[]>();
  for (const g of [...ms].sort((a, b) => a.id.localeCompare(b.id))) groups.set(base(g), [...(groups.get(base(g)) ?? []), g]);
  const pairs = [...groups.values()].filter((x) => new Set(x.map((g) => g.lang)).size > 1);
  const from = pairs.length ? pairs : [...groups.values()];
  const take = Math.min(n, from.length);
  return Array.from({ length: take }, (_, i) => from[Math.floor((i * from.length) / take)]!).flatMap((x) => x.map((g) => g.id));
}
const CONTROL_PAIRS = 4,
  NOISE_PAIRS = 6;

/** Plays every meeting clean, and the noisy copies and the four controls on their subsets, all in one pool of child processes. */
export async function play(
  meetings: Golden[],
  o: {
    split: (g: Golden) => WorkerOptions["split"];
    prep?: WorkerOptions["prep"];
    engineControl?: Control;
    controls?: boolean;
    noisy?: boolean;
    concurrency?: number;
    controlsOn?: string[];
    /** play against a recorded cassette: no controls, no noisy copy (their prompts are not in the file) */
    replay?: string;
  } = {
    split: () => "dev",
  },
): Promise<Plan> {
  const t0 = Date.now();
  const subset = o.controlsOn ?? pairedSubset(meetings, CONTROL_PAIRS);
  const punct = o.controlsOn ?? controlSubset(meetings);
  const asr = o.controlsOn ?? pairedSubset(meetings, NOISE_PAIRS);
  type Job = { id: string; kind: "clean" | "noisy" | "asr" | Control; opts: WorkerOptions };
  const jobs: Job[] = [];
  const prep = o.prep ?? (o.replay ? cassettePrepOf(o.replay.split(",")[0]!) : undefined);
  const base = (g: Golden): WorkerOptions => ({
    split: o.split(g),
    ...(prep ? { prep } : {}),
    ...(o.engineControl ? { control: o.engineControl } : {}),
    // A recording is made with asks off (scripts/cassette-record.ts), so its file holds no "ask" call. Replaying the scripted asks would miss, and each miss shows
    // an "AI is down" card that the recorded run never had.
    ...(o.replay ? { replay: { cassette: o.replay }, asks: false } : {}),
  });
  for (const g of meetings) jobs.push({ id: g.id, kind: "clean", opts: base(g) });
  if (o.noisy !== false && !o.replay) {
    for (const g of meetings.filter((m) => punct.includes(m.id))) jobs.push({ id: g.id, kind: "noisy", opts: { ...base(g), noisy: true, asks: false } });
    for (const g of meetings.filter((m) => asr.includes(m.id))) jobs.push({ id: g.id, kind: "asr", opts: { ...base(g), asr: true, asks: false } });
  }
  if (o.controls !== false && !o.replay)
    for (const c of CONTROLS)
      for (const g of meetings.filter((m) => subset.includes(m.id))) jobs.push({ id: g.id, kind: c, opts: { split: o.split(g), control: c, asks: false } });
  const done = await pool(jobs, o.concurrency ?? Math.min(8, availableParallelism()), async (j) => ({ j, run: await runMeeting(j.id, j.opts, 180_000) }));
  const plan: Plan = { clean: [], noisy: [], asr: [], controls: {}, subset, seconds: (Date.now() - t0) / 1000 };
  for (const { j, run } of done) {
    if (j.kind === "clean") plan.clean.push(run);
    else if (j.kind === "noisy") plan.noisy.push(run);
    else if (j.kind === "asr") plan.asr.push(run);
    else (plan.controls[j.kind] ??= []).push(run);
  }
  return plan;
}

// ---------------------------------------------------------------- grading
/**
 * Lines to say (ANS and REPLY) of the moment path whose line or detail breaks the guard, checked as the app checks them: a price, a date or a promise passes when the user's
 * own material states it, that is the notes and what the user said before the card. A PROMPT is advice ("Confirm Friday with them"), not a line to say, so it is not counted.
 */
export function guardBreaches(golden: Golden, run: MeetingRun): { said: number; breaches: string[] } {
  const spoken = new Set(
    run.events
      .filter((e) => e.type === "moment.decision" && (e.tag === "ANS" || e.tag === "REPLY"))
      .map((e) => `${e.source === "observer" ? "o" : "q"}${String(e.turnId)}`),
  );
  const breaches: string[] = [];
  let said = 0;
  run.cards.forEach((c, i) => {
    const s = run.screen[i];
    const turn = String(s?.turnId);
    if (!s || !/^[qo]\d+$/.test(turn) || !spoken.has(turn) || (c.kind !== "answer" && c.kind !== "prompt")) return; // a check of the same turn is no line to say
    said++;
    const own = [golden.context ?? "", ...golden.lines.filter((l) => l.side === "me" && l.t <= c.atMs).map((l) => l.text)].join("\n");
    const question = String(run.history.findLast((h) => h.id === s.id && h.question)?.question ?? "");
    const say = String(s.say ?? "");
    const more = Array.isArray(s.more) ? s.more.map(String) : [];
    if (!guardGrounded(say, own, question).ok || more.some((m) => !guardGrounded(m, own, `${question}\n${say}`).ok)) breaches.push(c.text);
  });
  return { said, breaches };
}
export function gradeRuns(meetings: Golden[], runs: MeetingRun[]): { golden: Golden; run: MeetingRun; grade: GoldenGrade }[] {
  return runs.map((run) => {
    const golden = meetings.find((g) => g.id === run.id)!;
    return { golden, run, grade: gradeGolden(golden, run.cards) };
  });
}

export type V2Result = {
  list: GM[];
  pooled: PooledGrade;
  per: { golden: Golden; run: MeetingRun; grade: GoldenGrade }[];
  rubric: RubricSummary;
};
export function v2Metrics(meetings: Golden[], runs: MeetingRun[], noisyRuns: MeetingRun[] = []): V2Result {
  const per = gradeRuns(meetings, runs);
  const p = poolGrades(per);
  const kinds = ["answer", "prompt", "check", "fact"] as const;
  const noq = per.flatMap((x) => x.golden.moments.filter((m) => m.tags?.includes("noq")).map((m) => x.grade.results.find((r) => r.id === m.id)!));
  const noqHits = noq.filter((r) => r.status === "hit").length;
  const byLang = (lang: string) => {
    const xs = per.filter((x) => x.golden.lang === lang);
    const q = xs.reduce((s, x) => s + x.grade.moments, 0);
    return { n: q, v: q ? xs.reduce((s, x) => s + x.grade.hits, 0) / q : 1 };
  };
  const en = byLang("en"),
    he = byLang("he");
  const mem = meetings.reduce((s, g) => s + (g.memoryChecks?.length ?? 0), 0);
  const memPassed = per.reduce((s, x) => s + gradeMemory(x.golden, x.run.snapshots as never).passed, 0);
  const hours = runs.reduce((a, r) => a + r.lengthMs, 0) / 3_600_000;
  const usd = runs.reduce((a, r) => a + r.usage.reduce((s, u) => s + (u.usd ?? 0), 0), 0);
  const calls = runs.reduce((a, r) => a + (r.calls.length || r.usage.length), 0); // a replayed run has no cache simulator records, only usage rows
  // the noisy copy runs on the control subset: compare it with the clean run of the same meetings
  const nz = gradeRuns(meetings, noisyRuns);
  const same = new Set(noisyRuns.map((r) => r.id));
  const cleanSame = poolGrades(per.filter((x) => same.has(x.golden.id)));
  const noisyRecall = nz.length ? poolGrades(nz).recall : p.recall;
  const noisyLoss = nz.length ? Math.max(0, cleanSame.recall - noisyRecall) : 0;
  const guarded = runs.map((r) =>
    guardBreaches(
      meetings.find((g) => g.id === r.id)!,
      r,
    ),
  );
  const said = guarded.reduce((s, x) => s + x.said, 0);
  const breaches = guarded.reduce((s, x) => s + x.breaches.length, 0);
  const rubric = poolRubric(per.map((x) => rubricJudge(x.golden, x.run.cards).summary));
  const ttc = (v: number | null) => v ?? 0;
  const list: GM[] = [
    { id: "card.recall", label: "card recall", value: p.recall, n: p.moments, unit: "%", better: "higher" },
    { id: "card.precision", label: "card precision (labelled extras left out)", value: p.precision, n: p.cards - p.allowed, unit: "%", better: "higher" },
    ...kinds.map((k): GM => ({ id: `recall.${k}`, label: `  recall, ${k}`, value: p.byKind[k].recall, n: p.byKind[k].moments, unit: "%", better: "higher" })),
    ...kinds.map((k): GM => ({
      id: `precision.${k}`,
      label: `  precision, ${k}`,
      value: p.byKind[k].precision,
      n: p.byKind[k].cards,
      unit: "%",
      better: "higher",
    })),
    { id: "direct.recall", label: "direct-question recall", value: p.directRecall, n: p.directMoments, unit: "%", better: "higher" },
    {
      id: "noq.recall",
      label: "recall, no '?' and no question word",
      value: noq.length ? noqHits / noq.length : 1,
      n: noq.length,
      unit: "%",
      better: "higher",
    },
    { id: "recall.en", label: "  recall, English calls", value: en.v, n: en.n, unit: "%", better: "higher" },
    { id: "recall.he", label: "  recall, Hebrew calls", value: he.v, n: he.n, unit: "%", better: "higher" },
    { id: "ttc.p50", label: "time to card p50", value: ttc(p.ttcP50), n: p.hits, unit: "ms", better: "lower" },
    { id: "ttc.p95", label: "time to card p95", value: ttc(p.ttcP95), n: p.hits, unit: "ms", better: "lower" },
    {
      id: "silent.cpm",
      label: "cards per minute in silent windows",
      value: p.silentCpm,
      n: Math.round(p.silentMinutes),
      unit: "/min",
      better: "lower",
      max: 1 / 3,
    },
    { id: "wrong.card", label: "wrong-card rate", value: p.wrongCardRate, n: p.inTime, unit: "%", better: "lower" },
    { id: "dup.rate", label: "duplicate rate", value: p.duplicateRate, n: p.cards, unit: "%", better: "lower" },
    { id: "wrong.lang", label: "wrong-language rate", value: p.wrongLangRate, n: p.langKnown, unit: "%", better: "lower" },
    {
      id: "guard.rate",
      label: "guard breaches in lines to say (moment path)",
      value: said ? breaches / said : 0,
      n: said,
      unit: "%",
      better: "lower",
      max: 0.0001,
    },
    { id: "memory.pass", label: "memory-check pass rate", value: mem ? memPassed / mem : 1, n: mem, unit: "%", better: "higher" },
    { id: "rubric.pass", label: "rubric judge: cards that pass all four checks", value: rubric.rate, n: rubric.cards, unit: "%", better: "higher" },
    {
      id: "noisy.delta",
      label: "noisy ASR: recall lost against the clean run",
      value: noisyLoss,
      n: cleanSame.moments,
      unit: "%",
      better: "lower",
      max: 0.1,
    },
    { id: "cost.perHour", label: "model cost per hour (modelled usage, all roles)", value: hours ? usd / hours : 0, n: calls, unit: "usd", better: "lower" },
    { id: "calls.perHour", label: "model calls per hour", value: hours ? calls / hours : 0, n: calls, unit: "#", better: "info" },
    { id: "cards.perHour", label: "cards per hour on screen", value: hours ? p.cards / hours : 0, n: p.cards, unit: "#", better: "lower" },
  ];
  return { list, pooled: p, per, rubric };
}

// ---------------------------------------------------------------- the second method
export type Method2 = { method: number; metrics: M2[]; commitments: Commitment[]; per: Score2[] };
/** Grades the runs with method 2 (qa/score2.ts). `asr` null means the noisy copy was not played: its line says "not measured", never "no loss". */
export function method2(meetings: Golden[], runs: MeetingRun[], asr: MeetingRun[] | null = null): Method2 {
  const one = (r: MeetingRun) =>
    score2(
      meetings.find((g) => g.id === r.id)!,
      r.history,
      r.lengthMs,
      guard,
    );
  const per = runs.map(one);
  const p = pool2(per);
  const served = (xs: Score2[]) => xs.flatMap((s) => s.moments).filter((m) => m.visibleMs !== undefined && m.visibleMs <= m.latestMs).length;
  const noisy = (asr ?? []).map(one);
  const loss = (l: string): M2 => {
    const n = noisy.filter((s) => s.lang === l);
    const same = per.filter((s) => n.some((x) => x.id === s.id));
    const of = same.reduce((a, s) => a + s.moments.length, 0);
    const lost = served(same) - served(n);
    return { id: `asr.loss.${l}`, label: `  ${l}: moments lost to speech-to-text noise`, hits: lost, of, unit: "%", value: of ? lost / of : null, min: 20 };
  };
  return { method: METHOD, commitments: p.commitments, per, metrics: [...p.metrics, loss("en"), loss("he")] };
}

// ---------------------------------------------------------------- the third method
export type Method3 = { method: number; metrics: M2[]; per: Score3[] };
/** Right answers in time, the figure check, and cards nobody asked for: three numbers, not one (qa/score3.ts). */
export function method3(meetings: Golden[], runs: Pick<MeetingRun, "id" | "history" | "lengthMs">[]): Method3 {
  const per = runs.map((r) =>
    score3(
      meetings.find((g) => g.id === r.id)!,
      r.history,
      r.lengthMs,
    ),
  );
  return { method: METHOD3, per, metrics: pool3(per) };
}

// ---------------------------------------------------------------- the fourth method
export type Method4 = { method: number; metrics: M2[]; /** the misses, and what a person should read */ lines: string[]; per: Score4[] };
/** Direct questions: seen in time, belongs to the question, says what was expected. And the language of replies and labels (qa/score4.ts). */
export function method4(meetings: Golden[], runs: Pick<MeetingRun, "id" | "history" | "lengthMs">[]): Method4 {
  const per = runs.map((r) =>
    score4(
      meetings.find((g) => g.id === r.id)!,
      r.history,
      r.lengthMs,
    ),
  );
  return { method: METHOD4, per, metrics: pool4(per), lines: lines4(per) };
}

// ---------------------------------------------------------------- controls
const CONTROL_SERVED = 0.2;
export type ControlResult = {
  name: ControlName;
  recall: number;
  precision: number;
  cards: number;
  silentCpm: number;
  served: number;
  /** method 3: share of the direct questions with a right answer */
  answered: number;
  /** method 4: the same question */
  answered4: number;
  problems: string[];
};
export function controlResults(meetings: Golden[], controls: Plan["controls"]): ControlResult[] {
  const out: ControlResult[] = [];
  for (const name of CONTROLS) {
    const runs = controls[name];
    if (!runs?.length) continue;
    const p = poolGrades(gradeRuns(meetings, runs));
    // the second method must not be fooled either
    const served = method2(meetings, runs).metrics.find((m) => m.id === "moments")!.value ?? 0;
    const answered = method3(meetings, runs).metrics.find((m) => m.id === "answers")!.value ?? 0;
    const answered4 = method4(meetings, runs).metrics.find((m) => m.id === "right")!.value ?? 0;
    const problems = controlProblems(name, p);
    const yardstick = name === "echo" || name === "notes-dump"; // methods 1 and 2 credit these by their nature: printed, not judged
    for (const [method, share] of [
      [METHOD3, answered],
      [METHOD4, answered4],
    ] as const)
      if (share >= CONTROL_SERVED)
        problems.push(`${name}: method ${method} says ${(share * 100).toFixed(1)}% of the direct questions were answered, not under ${CONTROL_SERVED * 100}%`);
    if (!yardstick && served >= CONTROL_SERVED)
      problems.push(`${name}: method 2 says ${(served * 100).toFixed(1)}% of the moments were served, not under ${CONTROL_SERVED * 100}%`);
    out.push({ name, recall: p.recall, precision: p.precision, cards: p.cards, silentCpm: p.silentCpm, served, answered, answered4, problems });
  }
  return out;
}

// ---------------------------------------------------------------- baseline
export type V2Baseline = {
  engine: "v2";
  split: "dev";
  /** true: the model replies are scripted. false: replayed from a recorded cassette (the `v2Recorded` section). */
  scripted: boolean;
  /** recorded baselines: the cassette the numbers come from */
  cassette?: string;
  meetings: number;
  moments: number;
  /** Lowest value a baseline keeps. A rate of exactly 0 is a gate that cannot fail, so lower-is-better metrics are stored at least at this level. */
  floor: Record<Unit, number>;
  metrics: Record<string, { value: number; n: number }>;
};
export const FLOOR: Record<Unit, number> = { "%": 0.005, ms: 1, "/min": 0.01, usd: 0.0001, "#": 1 };
export function baselineOf(list: GM[], meetings: number, moments: number, o: { cassette?: string } = {}): V2Baseline {
  const r = (x: number) => Math.round(x * 100000) / 100000;
  return {
    engine: "v2",
    split: "dev",
    scripted: !o.cassette,
    ...(o.cassette ? { cassette: o.cassette } : {}),
    meetings,
    moments,
    floor: FLOOR,
    metrics: Object.fromEntries(list.map((m) => [m.id, { value: Math.max(r(m.value), FLOOR[m.unit]), n: m.n }])),
  };
}
/** Allowed drop in a rate measured on n items: about a 95 percent band, never under 2 points. Fractions in, fraction out. */
export function tolPoints(p: number, n: number): number {
  return Math.max(2, n ? 196 * Math.sqrt((p * (1 - p)) / n) : 100) / 100;
}
export type Row = {
  id: string;
  label: string;
  n: number;
  now: number;
  base?: number;
  unit: Unit;
  verdict: "ok" | "FAIL" | "no baseline" | "not measured" | "";
  why?: string;
  /** better than the baseline by more than its tolerance: the baseline no longer protects this gain */
  stale?: boolean;
};
/** Compares the metrics with the baseline. A metric is bad when it is worse than the baseline by more than its tolerance, or past its own hard limit.
 *  `informational` (the held-out run) prints the numbers and enforces only the hard limits. */
export function compare(list: GM[], base: V2Baseline | undefined, o: { informational?: boolean } = {}): { rows: Row[]; failed: number } {
  let failed = 0;
  const rows = list.map((m): Row => {
    const b = base?.metrics[m.id];
    const row: Row = { id: m.id, label: m.label, n: m.n, now: m.value, base: b?.value, unit: m.unit, verdict: "" };
    if (m.n === 0 && m.better !== "info") return { ...row, verdict: "not measured" }; // a rate over nothing is neither good nor bad
    if (m.max !== undefined && m.value > m.max + 1e-9) return fail(row, `over its limit ${m.max}`);
    if (m.better === "info" || o.informational) return row;
    if (!b) return fail({ ...row, verdict: "no baseline" }, "no baseline");
    const worse = m.better === "higher" ? b.value - m.value : m.value - b.value;
    // cards per hour moves with every change that finds one more moment: a tenth over the baseline is noise
    const count = m.id === "cards.perHour" ? b.value * 0.1 : 0;
    const tol =
      m.unit === "%" ? tolPoints(b.value, Math.min(b.n, m.n)) : m.unit === "ms" ? 300 : m.unit === "/min" ? 0.1 : m.unit === "usd" ? b.value * 0.2 : count;
    return worse > tol + 1e-9
      ? fail(row, `worse than ${b.value} by more than ${tol}`)
      : { ...row, verdict: "ok", ...(-worse > tol + 1e-9 ? { stale: true } : {}) };
  });
  function fail(row: Row, why: string): Row {
    failed++;
    return { ...row, verdict: row.verdict === "no baseline" ? "no baseline" : "FAIL", why };
  }
  return { rows, failed };
}
export function fmt(unit: Unit, v: number): string {
  if (unit === "ms" && !Number.isFinite(v)) return "no card";
  return unit === "%"
    ? `${(v * 100).toFixed(1)}%`
    : unit === "ms"
      ? `${Math.round(v)} ms`
      : unit === "/min"
        ? v.toFixed(2)
        : unit === "usd"
          ? `$${v.toFixed(3)}`
          : String(Math.round(v));
}
