// The fourth grading method: was a direct question answered, asked in three steps that are reported apart. For each question put to the user:
//   seen   an answer card stood on the main place in time, whatever it was about
//   own    and it belongs to this question: the row says which line caused it (`question`), not only the clock
//   right  and it says what was expected: not the opposite, not a guess, not about somebody else, not an old price for a new question
// A right card that was already there when the question came is counted apart from a fresh one, and has no answer time. Every miss is listed with its reason, and so is every
// credit that a person should read. Method 3 (qa/score3.ts) and its numbers stay as they were. What this method still cannot tell: docs/SCORING-METHOD-4.md.
import type { Golden } from "./golden-schema.ts";
import { exposuresOf, type Exposure, type HistoryRow } from "./exposure.ts";
import { states, toks } from "./slots.ts";
import { ANSWER_BY_MS, type M2 } from "./score2.ts";
import { HOLD_MS, MAX_ANSWER_WORDS, repeats } from "./score3.ts";
import { percentile, scriptLang } from "./grade-golden.ts";
import { asksPast, lowerWords, namesIn, notesOn, readings, sharedOf, subjectOf } from "./meaning.ts";
import { ht } from "../src/htext.ts";

export const METHOD4 = 4;

// ---------------------------------------------------------------- the wording
export type Expected = {
  labels: readonly string[];
  question: string;
  /** the answer the meeting file expects: when it denies or doubts something itself, so may the card */ reference?: string;
  notes?: string;
  /** what was said before the question */ heard?: string;
  /** the user's own names: "Dan, can you ..." asks nobody about Dan */ user?: readonly string[];
};
/** Why this line is not the expected answer, or undefined when it is. `read`: right by these rules, but a person should look. */
export function wording(say: string, e: Expected): { wrong?: string; read: string[] } {
  const read: string[] = [];
  const bad = (wrong: string) => ({ wrong, read });
  if (toks(say).length > MAX_ANSWER_WORDS) return bad("too long to read in a call");
  if (e.question && repeats(say, e.question)) return bad("says the question back");
  const missing = e.labels.filter((l) => !states(say, l, undefined, true));
  if (missing.length) return bad(`does not say ${missing.join(", ")}`);
  const reference = e.reference ?? "";
  for (const label of e.labels) {
    const said = readings(say, label);
    if (!said.length) return bad(`only asks about ${label}`);
    const want = readings(reference, label);
    const expected = (k: "denied" | "unsure" | "past") => want.some((r) => r[k]);
    if (said.some((r) => r.unsure) && !expected("unsure")) return bad(`is not sure about ${label}`);
    if (said.some((r) => r.denied !== expected("denied"))) return bad(expected("denied") ? `leaves out the "not" at ${label}` : `denies ${label}`);
    if (expected("unsure") && !said.some((r) => r.unsure)) read.push(`more certain than expected about ${label}`);
    const figure = /\p{Nd}/u.test(label);
    if (figure && said.every((r) => r.past) && !asksPast(e.question) && !expected("past")) return bad(`gives ${label} as an old figure`);
    const about = said.map((r) => r.sentence).join(". ");
    const other = otherSubject(about, label, figure, e);
    if (other) return bad(other);
    const stranger = namesIn(about, unknownIn(e)).filter((n) => ![e.question, reference].some((t) => states(t, n)));
    if (stranger.length) read.push(`names ${stranger.join(", ")}, the question does not`);
  }
  if (toks(e.labels.reduce((t, l) => t.replace(l, " "), say)).length === 0) read.push("only the expected words");
  return { read: [...new Set(read)] };
}
/** For the first word of a sentence: "Globex hosting is ..." is a name when nobody wrote the word in small letters. */
function unknownIn(e: Expected): (word: string) => boolean {
  const lower = lowerWords([e.question, e.reference, e.notes, e.heard].join("\n"));
  return (w) => !lower.has(w.toLowerCase());
}
/** Is the sentence about another client or another thing than the question? */
function otherSubject(sentence: string, label: string, figure: boolean, e: Expected): string | undefined {
  const reference = e.reference ?? "";
  const notes = e.notes ?? "";
  const proven = new Set([e.question, reference, notes, e.heard ?? ""].flatMap((t) => namesIn(t, () => false)));
  const asked = [e.question, reference].flatMap((t) => namesIn(t, (w) => proven.has(w))).filter((n) => !e.user?.some((u) => states(u, n)));
  const named = namesIn(sentence, unknownIn(e)).filter((n) => !states(e.question, n) && !states(reference, n));
  if (asked.length && named.length && !asked.some((n) => states(sentence, n))) return `is about ${named[0]}, not ${asked[0]}`;
  if (!figure) return undefined;
  const words = subjectOf(sentence);
  const wanted = subjectOf([e.question, reference, ...e.labels].join("\n"));
  const { on, off } = notesOn(notes, label);
  // "Globex pays $500", where the notes give Globex another price
  if (/\p{Sc}/u.test(label)) {
    const theirs = words.find(
      (w) => !sharedOf([w], wanted).length && !on.some((s) => states(s, w)) && off.some((s) => states(s, w) && toks(s).some((t) => t.cur && t.cur !== "%")),
    );
    if (theirs) return `is about ${theirs}, for which the notes have another figure`;
  }
  if (!words.length || !wanted.length || sharedOf(words, wanted).length) return undefined;
  // Other words than the question. The notes say what the figure is about: is it this?
  const fit = on.filter((s) => sharedOf(subjectOf(s), wanted).length);
  return (fit.length ? fit : on).some((s) => sharedOf(words, subjectOf(s)).length) ? undefined : `is about ${words.slice(0, 3).join(" ")}`;
}

// ---------------------------------------------------------------- the link to the question
const tokens = (s: string) => new Set(toks(s).map((t) => t.w));
/** "asked": the card was made for this line, or a part of it. "again": for an earlier line that asked the same. Turn ids are not trusted: they do not say what was asked. */
export function linkOf(causes: readonly string[], line: string): "asked" | "again" | undefined {
  const want = tokens(line);
  const part = (c: string) => {
    const have = tokens(c);
    const shared = [...have].filter((w) => want.has(w)).length;
    const small = Math.min(have.size, want.size);
    return small > 0 && shared >= 0.8 * small && (small > 1 || have.size === want.size);
  };
  if (causes.some(part)) return "asked";
  const mine = subjectOf(line);
  const again = (c: string) => {
    const theirs = subjectOf(c);
    const small = Math.min(mine.length, theirs.length);
    return small > 0 && sharedOf(mine, theirs).length >= Math.ceil(0.6 * small);
  };
  return causes.some(again) ? "again" : undefined;
}

// ---------------------------------------------------------------- one meeting
export type Answer4 = {
  id: string;
  question: string;
  /** ms from the end of the question until each step held for HOLD_MS */ seen?: number;
  own?: number;
  right?: number;
  /** the right card was on the screen before the question */ early?: true;
  /** the credited line is the expected answer word for word: a scripted run plays it back, so it says nothing about a model's wording */ verbatim?: true;
  /** the line that was credited, or the best one that was not */ say?: string;
  /** why there is no right answer in time */ why?: string;
  /** why a person should read this credit */ read: string[];
};
export type Lang4 = { what: "reply" | "label" | "chip"; ask: boolean; text: string; want: string; got: string };
export type Score4 = { id: string; lang: string; direct: Answer4[]; langs: Lang4[] };
type Run = { from: number; to: number; say: string };

/** Stretches in which this card held the main place with a line that `ok` accepts, from the question on. */
function runsOf(x: Exposure, t0: number, until: number, ok: (say: string) => boolean): Run[] {
  const runs: Run[] = [];
  for (const r of x.revisions) {
    if (r.place !== "main" || r.kind !== "answer" || r.dim || !r.say || r.toMs <= t0 || r.atMs > until || !ok(r.say)) continue;
    const last = runs.at(-1);
    if (last && last.to === r.atMs) Object.assign(last, { to: r.toMs, say: r.say });
    else runs.push({ from: r.atMs, to: r.toMs, say: r.say });
  }
  return runs;
}
const held = (r: Run, t0: number) => r.to - Math.max(r.from, t0);

/** `ui`: the language of the interface in this run. Scripted runs start outside the app, where "auto" is Hebrew (ADR 91). */
export function score4(g: Golden, rows: HistoryRow[], lengthMs: number, ui: "he" | "en" = "he"): Score4 {
  const xs = exposuresOf(rows, lengthMs + 40_000, { old: true });
  const causes = new Map<string, string[]>();
  for (const r of rows) if (typeof r.question === "string" && r.question) causes.set(r.id, [...new Set([...(causes.get(r.id) ?? []), r.question])]);
  const direct = g.moments
    .filter((m) => m.direct)
    .map((m): Answer4 => {
      const at = g.lines.findIndex((l) => l.id === m.afterLine);
      const line = g.lines[at]!;
      const t0 = line.t;
      const until = t0 + 2 * m.latestMs;
      const expected: Expected = {
        labels: m.mustMention ?? [],
        question: line.text,
        reference: /^SAY:\s*(.+)$/m.exec(g.script?.find((s) => s.role === "moment" && s.whenLastLine === m.afterLine)?.reply ?? "")?.[1],
        notes: g.context,
        heard: g.lines
          .slice(0, at)
          .map((l) => l.text)
          .join("\n"),
        user: g.profile ? [g.profile.userName, ...(g.profile.aliases ?? [])] : [],
      };
      const ok = (say: string) => !wording(say, expected).wrong;
      const linked = xs.map((x) => ({ x, link: linkOf(causes.get(x.id) ?? [], line.text) }));
      const mine = linked.filter((l) => l.link);
      const first = (runs: Run[]) => runs.filter((r) => held(r, t0) >= HOLD_MS).sort((a, b) => a.from - b.from)[0];
      const after = (r?: Run) => (r ? Math.max(0, r.from - t0) : undefined);
      const any = () => true;
      const seen = first(xs.flatMap((x) => runsOf(x, t0, until, any)));
      const own = first(mine.flatMap((l) => runsOf(l.x, t0, until, any)));
      const credits = mine.flatMap((l) => runsOf(l.x, t0, until, ok).map((r) => ({ ...r, link: l.link })));
      const right = first(credits) as (Run & { link: string }) | undefined;
      const base = { id: m.id, question: line.text, seen: after(seen), own: after(own) };
      if (right) {
        const early = right.from < t0;
        const ms = after(right)!;
        const read = [
          ...wording(right.say, expected).read,
          ...(early ? ["was there before the question"] : []),
          ...(right.link === "again" ? ["made for an earlier line that asks the same"] : []),
        ];
        return {
          ...base,
          right: ms,
          ...(early ? { early } : {}),
          ...(right.say === expected.reference ? { verbatim: true } : {}),
          say: right.say,
          read,
          ...(ms > ANSWER_BY_MS ? { why: `right, but after ${ms} ms` } : {}),
        };
      }
      const miss = (why: string, say?: string): Answer4 => ({ ...base, why, say, read: [] });
      if (credits[0]) return miss(`right, but gone after ${held(credits[0], t0)} ms`, credits[0].say);
      const chip = mine.flatMap((l) =>
        l.x.delivered.filter((d) => d.kind === "answer" && d.atMs <= until && l.x.revisions.some((r) => r.place !== "main" && r.toMs > t0) && ok(d.say)),
      );
      if (chip[0]) return miss("the right answer was only a chip", chip[0].say);
      const shown = mine.flatMap((l) => runsOf(l.x, t0, until, any)).sort((a, b) => b.from - a.from)[0];
      if (shown) return miss(wording(shown.say, expected).wrong ?? "wrong", shown.say);
      const stray = linked.filter((l) => !l.link).flatMap((l) => runsOf(l.x, t0, until, ok))[0];
      if (stray) return miss("the right words, on a card for another line", stray.say);
      return miss("no answer card for this question");
    });
  return { id: g.id, lang: g.lang, direct, langs: languages(g, rows, xs, ui) };
}

// ---------------------------------------------------------------- language
const ASK_LABELS = (["ask.offline", "ask.nocall", "ask.nothing", "ask.error"] as const).flatMap((k) => (["he", "en"] as const).map((l) => ht(l, k)));
/** An Ask card may hold the window's own words before or in place of the reply. */
export function splitLabel(say: string): { label: string; reply: string } {
  const label = ASK_LABELS.find((l) => say === l || say.startsWith(`${l}:`)) ?? "";
  return { label, reply: say.slice(label.length).replace(/^:\s*/, "") };
}
/** The reply follows the Ask question, else the call. The window's own words follow the interface. The title of a chip follows the call. */
function languages(g: Golden, rows: HistoryRow[], xs: Exposure[], ui: string): Lang4[] {
  const out: Lang4[] = [];
  const add = (what: Lang4["what"], ask: boolean, text: string, want: string | undefined) => {
    const got = scriptLang(text);
    if (want && got) out.push({ what, ask, text, want, got });
  };
  const call = g.lang === "mixed" ? undefined : g.lang;
  const asks = new Map(rows.filter((r) => r.badge === "me" && !r.hidden && typeof r.say === "string" && r.say).map((r) => [r.id, r])); // the last row of each
  for (const r of asks.values()) {
    const { label, reply } = splitLabel(String(r.say));
    add("label", true, label, ui);
    add("reply", true, reply, scriptLang(String(r.question ?? "")) ?? call);
  }
  for (const x of xs) {
    const say = x.delivered.findLast((d) => d.say)?.say;
    if (say) add("reply", false, say, call);
    const title = x.revisions.find((r) => r.place === "chip" && r.text !== r.kind)?.text;
    if (title) add("chip", false, title, call);
  }
  return out;
}

// ---------------------------------------------------------------- many meetings
const MIN_CASES = 20;
const inTime = (ms?: number) => ms !== undefined && ms <= ANSWER_BY_MS;
export function pool4(ss: Score4[]): M2[] {
  const all = ss.flatMap((s) => s.direct.map((d) => ({ ...d, lang: s.lang })));
  const langs = ss.flatMap((s) => s.langs);
  const rate = (id: string, label: string, hits: number, of: number): M2 => ({ id, label, hits, of, unit: "%", value: of ? hits / of : null, min: MIN_CASES });
  const count = (f: (d: (typeof all)[number]) => boolean) => all.filter(f).length;
  const right = all.filter((d) => inTime(d.right));
  const fresh = all.filter((d) => d.right !== undefined && !d.early).map((d) => d.right!);
  const wrongLang = (what: Lang4["what"], label: string) => {
    const list = langs.filter((l) => l.what === what);
    return rate(`lang.${what}`, label, list.filter((l) => l.want !== l.got).length, list.length);
  };
  const S = ANSWER_BY_MS / 1000;
  return [
    rate(
      "seen",
      `direct question: some answer card on the main place by ${S} s, for ${HOLD_MS} ms`,
      count((d) => inTime(d.seen)),
      all.length,
    ),
    rate(
      "own",
      "  and it belongs to this question",
      count((d) => inTime(d.own)),
      all.length,
    ),
    rate("right", "  and it says what was expected (= answered)", right.length, all.length),
    ...["en", "he"].map((l) => rate(`right.${l}`, `    ${l}`, right.filter((d) => d.lang === l).length, all.filter((d) => d.lang === l).length)),
    rate("right.fresh", "    came after the question", right.filter((d) => !d.early).length, all.length),
    rate("right.early", "    was already there", right.filter((d) => d.early).length, all.length),
    rate(
      "late",
      `  answered, but after ${S} s`,
      count((d) => d.right !== undefined && !inTime(d.right)),
      all.length,
    ),
    rate(
      "never",
      "  not answered within twice the time limit of the moment",
      count((d) => d.right === undefined),
      all.length,
    ),
    {
      id: "right.p95",
      label: "  time to a fresh right answer, p95 (misses left out)",
      hits: fresh.length,
      of: fresh.length,
      unit: "ms",
      value: percentile(fresh, 95),
      min: MIN_CASES,
    },
    rate("read", "  answered, but a person should read it", right.filter((d) => d.read.length).length, right.length),
    rate("read.verbatim", "  answered with the expected answer word for word (a scripted reply)", right.filter((d) => d.verbatim).length, right.length),
    wrongLang("reply", "replies in another language than the question or the call"),
    wrongLang("label", "the window's own words on an Ask card in another language than the interface"),
    wrongLang("chip", "chip titles in another language than the call"),
  ];
}
/** The misses, the credits to read, and the texts in the wrong language: one line each. A rate without them cannot be checked. */
export function lines4(ss: Score4[]): string[] {
  const one = (s: Score4, d: Answer4, what: string) => `${what} ${s.id} ${d.id}: "${d.question}" -> ${d.say ? `"${d.say}"` : "-"}`;
  return ss.flatMap((s) => [
    ...s.direct.filter((d) => d.why).map((d) => one(s, d, `MISS (${d.why})`)),
    ...s.direct.filter((d) => !d.why && d.read.length).map((d) => one(s, d, `READ (${d.read.join("; ")})`)),
    ...s.langs.filter((l) => l.want !== l.got).map((l) => `LANGUAGE (${l.what}: ${l.got}, not ${l.want}) ${s.id}: "${l.text}"`),
  ]);
}
