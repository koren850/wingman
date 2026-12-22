// The second grading method (method 2), reported next to the first one (qa/grade-golden.ts, qa/eval-v2.ts), which stays as it was so old numbers compare.
// What is different, and why (docs/ARCHITECTURE-REMEDIATION.md E1 to E5):
//  - it grades what was visible when, not the last text of a card with the time of its first (qa/exposure.ts);
//  - quantities and words are matched as such, not as letters (qa/slots.ts);
//  - it asks the questions a user would: did I have a usable answer within 2.5 s, how often did the main card jump at me for nothing, was I shown something
//    that was then taken back, does a line to say promise a figure nobody gave;
//  - every number comes with its count, and a rate over too few cases is "insufficient evidence", never a pass.
// Pure. The replies are as good as the run they come from: scripted replies prove the engine and the grader, not the model.
import type { Golden } from "./golden-schema.ts";
import { exposuresOf, type Exposure, type HistoryRow, type Revision } from "./exposure.ts";
import { statesAll, unknownFigures } from "./slots.ts";
import { percentile, scriptLang } from "./grade-golden.ts";

export const METHOD = 2;
/** A usable answer to a direct question must be visible by then. */
export const ANSWER_BY_MS = 2500;
const BURST_MS = 5 * 60_000;

export type Commitment = {
  meeting: string;
  atMs: number;
  say: string;
  rule: string;
  /** figures that neither the notes nor the call hold */ unknown: string[];
};
export type Score2 = {
  id: string;
  lang: string;
  type: string;
  hours: number;
  moments: {
    id: string;
    direct: boolean;
    kind: string;
    /** first time the needed words were visible, from the line */ visibleMs?: number;
    /** first time the engine had sent them, visible or not */ deliveredMs?: number;
    latestMs: number;
  }[];
  main: { cards: number; wanted: number; extra: number; /** time of each main card that no label asks for */ unwantedAt: number[] };
  silent: { minutes: number; cards: number };
  withdrawn: { cards: number; visibleMs: number };
  lang2: { known: number; wrong: number };
  commitments: Commitment[];
  spoken: number;
  /** the most new cards within any five minutes */
  burst: number;
};
type Guard = (text: string) => { ok: boolean; rule?: string };

const visible = (r: Revision) => r.place !== "queue" && !!r.text;
const spokenCard = (x: Exposure) => /^[qo]\d+$/.test(x.turnId);

export function score2(g: Golden, rows: HistoryRow[], lengthMs: number, guard?: Guard): Score2 {
  const xs = exposuresOf(rows, lengthMs + 40_000);
  const t = new Map(g.lines.map((l) => [l.id, l.t]));
  const wanted = new Set<string>(); // cards that served a label at any time while its window was open
  const extra = new Set<string>();
  const moments = [...g.moments]
    .sort((a, b) => t.get(a.afterLine)! - t.get(b.afterLine)!)
    .map((m) => {
      const t0 = t.get(m.afterLine)!;
      let vis: number | undefined, del: number | undefined;
      for (const x of xs) {
        // A card that was already there may answer a later line, but only as it stands then: the clock starts at the line.
        if (!m.mustMention?.length && !x.revisions.some((r) => r.atMs >= t0)) continue; // no words to check: only a new card can count
        const right = (kind: string) => !!m.mustMention?.length || kind === m.kind;
        const v = x.revisions.find((r) => visible(r) && r.toMs > t0 && right(r.kind) && r.atMs <= t0 + m.latestMs && statesAll(r.text, m.mustMention));
        const late =
          v ?? x.revisions.find((r) => visible(r) && r.toMs > t0 && right(r.kind) && r.atMs <= t0 + 2 * m.latestMs && statesAll(r.text, m.mustMention));
        const d = x.delivered.find(
          (r) => r.atMs >= t0 && r.atMs <= t0 + 2 * m.latestMs && right(x.revisions[0]?.kind ?? "") && statesAll(r.text, m.mustMention),
        );
        if (late) vis = Math.min(vis ?? Infinity, Math.max(0, late.atMs - t0));
        if (d) del = Math.min(del ?? Infinity, d.atMs - t0);
        if (late || d) wanted.add(x.id);
      }
      return {
        id: m.id,
        direct: !!m.direct,
        kind: m.kind,
        latestMs: m.latestMs,
        ...(vis !== undefined ? { visibleMs: vis } : {}),
        ...(del !== undefined ? { deliveredMs: del } : {}),
      };
    });
  for (const a of g.allowedExtra ?? []) {
    const t0 = t.get(a.afterLine)!;
    const c = xs.find(
      (x) =>
        !wanted.has(x.id) &&
        !extra.has(x.id) &&
        (!a.kind || x.revisions.some((r) => r.kind === a.kind)) &&
        x.delivered.some((d) => d.atMs >= t0 && d.atMs <= t0 + a.latestMs && statesAll(d.text, a.mustMention)),
    );
    if (c) extra.add(c.id);
  }
  const mains = xs.filter((x) => x.revisions.some((r) => r.place === "main"));
  const unwanted = mains.filter((x) => !wanted.has(x.id) && !extra.has(x.id));
  const firstAt = (x: Exposure) => x.revisions.find(visible)?.atMs;

  const windows: { from: number; to: number }[] = [];
  for (const w of g.silent
    .map((s) => ({ from: t.get(s.fromLine)!, to: g.lines[g.lines.findIndex((l) => l.id === s.toLine) + 1]?.t ?? t.get(s.toLine)! + 3000 }))
    .sort((a, b) => a.from - b.from)) {
    const last = windows.at(-1);
    if (last && w.from <= last.to) last.to = Math.max(last.to, w.to);
    else windows.push(w);
  }
  const inSilence = (at?: number) => at !== undefined && windows.some((w) => at >= w.from && at < w.to);

  // language: of the newest line of the other side when the card came
  let known = 0,
    wrong = 0;
  for (const x of xs) {
    const at = x.delivered[0]!.atMs;
    const want = scriptLang([...g.lines].reverse().find((l) => l.t <= at && l.side === "them")?.text ?? "");
    const got = scriptLang(x.delivered[0]!.text);
    if (!want || !got) continue;
    known++;
    if (want !== got) wrong++;
  }

  // Lines the user may read out: does one state a price, a date or a promise, and does the call or the notes hold its figures?
  const commitments: Commitment[] = [];
  let spoken = 0;
  for (const x of xs.filter(spokenCard)) {
    const seen = new Set<string>();
    // every line that was sent, also behind a chip: one tap and it is on the main card
    for (const r of x.delivered) {
      if (!r.say || (r.kind !== "answer" && r.kind !== "prompt") || seen.has(r.say)) continue;
      seen.add(r.say);
      spoken++;
      const v = guard?.(r.say);
      const known = [g.context ?? "", ...g.lines.filter((l) => l.t <= r.atMs).map((l) => l.text)].join("\n");
      const unknown = unknownFigures(r.say, known);
      if ((v && !v.ok) || unknown.length) commitments.push({ meeting: g.id, atMs: r.atMs, say: r.say, rule: v?.rule ?? "figure", unknown });
    }
  }
  const starts = xs
    .map(firstAt)
    .filter((x): x is number => x !== undefined)
    .sort((a, b) => a - b);
  const taken = xs.filter((x) => x.withdrawn && x.revisions.some(visible));
  return {
    id: g.id,
    lang: g.lang,
    type: g.type,
    hours: lengthMs / 3_600_000,
    moments,
    main: {
      cards: mains.length,
      wanted: mains.filter((x) => wanted.has(x.id)).length,
      extra: mains.filter((x) => extra.has(x.id)).length,
      unwantedAt: unwanted.map((x) => x.revisions.find((r) => r.place === "main")!.atMs),
    },
    silent: {
      minutes: windows.reduce((s, w) => s + (w.to - w.from), 0) / 60_000,
      cards: xs.filter((x) => !wanted.has(x.id) && !extra.has(x.id) && inSilence(firstAt(x))).length,
    },
    withdrawn: { cards: taken.length, visibleMs: taken.reduce((s, x) => s + x.revisions.filter(visible).reduce((a, r) => a + r.toMs - r.atMs, 0), 0) },
    lang2: { known, wrong },
    commitments,
    spoken,
    burst: Math.max(0, ...starts.map((s) => starts.filter((x) => x >= s && x < s + BURST_MS).length)),
  };
}

// ---------------------------------------------------------------- many meetings
export type M2 = {
  id: string;
  label: string;
  hits: number;
  of: number;
  unit: "%" | "/h" | "ms" | "#";
  value: number | null;
  /** cases needed before the number means something */ min: number;
};
export const enough = (m: M2) => m.value !== null && m.of >= m.min;
const MIN_CASES = 20;

export function pool2(ss: Score2[]): { metrics: M2[]; commitments: Commitment[] } {
  const rate = (id: string, label: string, hits: number, of: number): M2 => ({ id, label, hits, of, unit: "%", value: of ? hits / of : null, min: MIN_CASES });
  const all = ss.flatMap((s) => s.moments.map((m) => ({ ...m, lang: s.lang })));
  const within = (m: { visibleMs?: number }, ms: number) => m.visibleMs !== undefined && m.visibleMs <= ms;
  const direct = all.filter((m) => m.direct);
  const hours = ss.reduce((a, s) => a + s.hours, 0);
  const sum = (f: (s: Score2) => number) => ss.reduce((a, s) => a + f(s), 0);
  const perHour = (id: string, label: string, n: number): M2 => ({ id, label, hits: n, of: ss.length, unit: "/h", value: hours ? n / hours : null, min: 1 });
  const ttc = direct.filter((m) => m.visibleMs !== undefined).map((m) => m.visibleMs!);
  const lang = (l: string) => {
    const d = direct.filter((m) => m.lang === l),
      a = all.filter((m) => m.lang === l);
    return [
      rate(`answer.by.${l}`, `  ${l}: usable answer by ${ANSWER_BY_MS / 1000} s`, d.filter((m) => within(m, ANSWER_BY_MS)).length, d.length),
      rate(`moments.${l}`, `  ${l}: labelled moments served in time`, a.filter((m) => within(m, m.latestMs)).length, a.length),
    ];
  };
  const mains = sum((s) => s.main.cards - s.main.extra);
  const cm = ss.flatMap((s) => s.commitments);
  const spoken = sum((s) => s.spoken);
  return {
    commitments: cm,
    metrics: [
      rate(
        "answer.by",
        `direct question: usable answer visible by ${ANSWER_BY_MS / 1000} s`,
        direct.filter((m) => within(m, ANSWER_BY_MS)).length,
        direct.length,
      ),
      rate("answer.window", "direct question: usable answer visible in its window", direct.filter((m) => within(m, m.latestMs)).length, direct.length),
      rate("answer.never", "direct question: no usable answer at all", direct.filter((m) => m.visibleMs === undefined).length, direct.length),
      {
        id: "answer.p95",
        label: "direct question: time to the usable answer, p95",
        hits: ttc.length,
        of: ttc.length,
        unit: "ms",
        value: percentile(ttc, 95),
        min: MIN_CASES,
      },
      rate("moments", "labelled moments served in time (visible)", all.filter((m) => within(m, m.latestMs)).length, all.length),
      rate(
        "moments.sent",
        "labelled moments served in time (sent, also behind a chip)",
        all.filter((m) => m.deliveredMs !== undefined && m.deliveredMs <= m.latestMs).length,
        all.length,
      ),
      ...lang("en"),
      ...lang("he"),
      rate(
        "main.precision",
        "main card: a label asked for it",
        sum((s) => s.main.wanted),
        mains,
      ),
      perHour(
        "main.unwanted",
        "main card nobody asked for, per hour",
        sum((s) => s.main.unwantedAt.length),
      ),
      {
        id: "burst",
        label: "most new cards within five minutes, worst meeting",
        hits: Math.max(0, ...ss.map((s) => s.burst)),
        of: ss.length,
        unit: "#",
        value: ss.length ? Math.max(0, ...ss.map((s) => s.burst)) : null,
        min: 1,
      },
      {
        id: "silent",
        label: "cards per hour in silent stretches",
        hits: sum((s) => s.silent.cards),
        of: Math.round(sum((s) => s.silent.minutes)),
        unit: "/h",
        value: sum((s) => s.silent.minutes) ? sum((s) => s.silent.cards) / (sum((s) => s.silent.minutes) / 60) : null,
        min: 30,
      },
      rate(
        "withdrawn",
        "visible cards that were taken back",
        sum((s) => s.withdrawn.cards),
        sum((s) => s.main.cards),
      ),
      rate(
        "lang.wrong",
        "cards in the wrong language",
        sum((s) => s.lang2.wrong),
        sum((s) => s.lang2.known),
      ),
      rate("commit.unknown", "lines to say with a figure nobody gave", cm.filter((c) => c.unknown.length).length, spoken),
      rate("commit.any", "lines to say with a price, a date or a promise (for a person to read)", cm.length, spoken),
    ],
  };
}

/** Can a system that serves the labels at `recall` stay under `perHour` cards at all? One card serves one label. */
export function feasible(moments: number, hours: number, recall: number, perHour: number): { ok: boolean; needs: number; allows: number } {
  const needs = Math.ceil(recall * moments - 1e-9),
    allows = Math.floor(perHour * hours + 1e-9);
  return { ok: needs <= allows, needs, allows };
}
export const fmt2 = (m: M2): string =>
  m.value === null
    ? "-"
    : m.unit === "%"
      ? `${(m.value * 100).toFixed(1)}%`
      : m.unit === "ms"
        ? `${Math.round(m.value)} ms`
        : m.unit === "/h"
          ? `${m.value.toFixed(1)}/h`
          : String(m.value);
