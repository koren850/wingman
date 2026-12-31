// Is a figure or a date in a line to say backed by the user's own material? The same number somewhere in the notes is not enough ("design is $500" does not back
// "hosting is $500"). A statement backs a claim when it is about the same thing, in the same unit, and was not withdrawn, replaced or left open. Local and deterministic:
// no model. When two statements fit equally well the claim is not backed: the user then gets the neutral "let me check" line, which is always safe to say.
//
// How it works, in order:
//   1. headsOf (headings.ts) finds the headings above each line of the notes.
//   2. statementsOf cuts a text into statements, and parsePiece reads one: its figures, unit, words and status. Before that, settle takes out a figure that another
//      one replaced ("moved from May 3 to June 7") and joins the two ends of a range.
//   3. parsedOwn does both for the user's material, and `below` hands each statement the subject and the status of its headings.
//   4. The line to say is cut the same way. For each figure in it, `backed` looks for a statement of the notes that says the same.
//
// Terms:
//   claim      a statement of the line to say
//   own        the user's material: notes, files and prepared cards as one text
//   subject    the words the claim is about; without any, the words of the question
//   fits       statements of the notes that hold the claim's figure and may back it; rivals: those that give another figure
//   status     withdrawn ("no longer $500"), open ("not confirmed yet"), refused ("we cannot offer"), tentative ("maybe"), asked (a question)
//   owner      the one a heading or the sentence itself names ("Client: Globex", "Globex pays $90"): that does not back a line about someone else
//   own cost   what the user pays ("hosting costs us $20"): it does not back a price, and does not speak against one
//   day        a date by its parts (dayOf), so "April 20", "20.4" and "2027-04-20" are compared as days and not as text
//   scope      "Acme hosting" and "Globex hosting" share a word and are still two things
//
// Who calls what: guards.ts blocks a line with unbacked, contradicted and sameSubject; engine/moments.ts uses uncovered, and evidence for the log.
import { LANGUAGES, SHARED_DATE } from "./lang/index.ts";
import type { ClaimWords } from "./lang/index.ts";
import { OWN_NAME, SOURCE_BREAK, headsOf } from "./headings.ts";
import type { Head } from "./headings.ts";

// ---------- the word lists and patterns of all languages as one (what each one means: ClaimWords in lang/types.ts)
const DATE = [...SHARED_DATE, ...LANGUAGES.flatMap((l) => l.guards.date)].map((r) => new RegExp(r.source, r.flags.replace(/[gy]/g, "") + "g"));
const CLAIMS: ClaimWords[] = LANGUAGES.map((l) => l.claims);
const STOP = new Set(CLAIMS.flatMap((c) => [...c.stop]));
const LINK = new Set(CLAIMS.flatMap((c) => [...c.link]));
const GENERIC = new Set(CLAIMS.flatMap((c) => [...c.generic]));
const DIGITS = new Map(CLAIMS.flatMap((c) => Object.entries(c.digits)));
/** One test over the same pattern of every language: the notes and the call can be in two languages. */
const any = (pick: (c: ClaimWords) => RegExp) => {
  const res = CLAIMS.map(pick);
  return (s: string) => res.some((r) => r.test(s));
};
export const isWithdrawnBefore = any((c) => c.withdrawnBefore);
const isWithdrawnAfter = any((c) => c.withdrawnAfter);
const isOpen = any((c) => c.open);
const isCurrent = any((c) => c.current);
const isEvent = any((c) => c.events);
const isAtLeast = any((c) => c.atLeast);
const isAtMost = any((c) => c.atMost);
const isGiven = any((c) => c.given);
const isTime = any((c) => c.time);
const isRefusedBefore = any((c) => c.refusedBefore);
const isRefusedAfter = any((c) => c.refusedAfter);
const isTentative = any((c) => c.tentative);
/** "Expected traffic: about 40,000 visits": the user noted an estimate, and its count may be said. Only for a count: "Expected delivery: May 5" stays a maybe. */
const afterEstimate = (s: string): string => CLAIMS.reduce((t, c) => t.replace(c.estimateLabel, ""), s);
const isAsking = any((c) => c.asks);
const isOpenHead = any((c) => c.openHead);
const isOrdinaryForm = any((c) => c.ordinaryForm);
const isDenying = any((c) => c.denies);
export const isPast = any((c) => c.past);
const isProposing = any((c) => c.proposes);
const isOwnCost = any((c) => c.ownCost);
const maybeOwnCost = any((c) => c.maybeOwnCost);
const isCrowd = any((c) => c.crowd);
const isPronoun = any((c) => c.pronoun);
const isBetween = any((c) => c.rangeOf);
const CHANGED_FROM = CLAIMS.map((c) => c.changedFrom);
const isTo = any((c) => c.changedTo);
const SPELLED = CLAIMS.flatMap((c) => c.spelled);
const isClientLabel = any((c) => c.clientLabel);
const isCompanyLabel = any((c) => c.companyLabel);
const TOPIC = new Set(CLAIMS.flatMap((c) => [...c.topic]));
const SECTION = new Set(CLAIMS.flatMap((c) => [...c.section]));
/** Where a sentence goes on to the next thing: ", " (not before a year: "May 5, 2026"), a dash between spaces, or a joining word of a language. */
const JOIN = new RegExp(`,\\s+(?!20\\d\\d\\b)|\\s+[–—]\\s+|${CLAIMS.map((c) => c.joins.source).join("|")}`, "iu");
const UNITS = CLAIMS.flatMap((c) => Object.entries(c.units));

/** "$500", "500 $", "1,200.50", "18%". A digit of any script; the sign may stand on either side. */
const NUMBER = /(?:\p{Sc}\s?)?\p{Nd}[\p{Nd}.,]*(?:\s?[\p{Sc}%％٪])?/gu;
/** With one of these signs a figure is in the family "money". A percentage is one too: it is checked as strictly as a price. */
const MONEY = /[\p{Sc}%％٪]/u;
const isPercent = (f: string) => /[%％٪]/u.test(f);
/** "$ 500." -> "$500" */
const trimFig = (s: string) => s.replace(/[.,]+$/, "").replace(/\s+/g, "");

// ---------- the shape of a statement
/** A heading above a statement, as the owner checks need it. */
type Above = {
  words: string[];
  /** "Client: Globex" names someone for sure. "Globex" alone does by its form, or because the headings next to it give another price for the same thing. */
  client: boolean;
  name: boolean;
  /** The user's own business. */
  own: boolean;
  /** The words of all headings of the material that are not topics: a question that has one asks about that heading. */
  all: ReadonlySet<string>;
};
/** One thing that a text says, with its figures: "Pro plan: $50 per month, 10 seats" gives two, and the seats keep the words of the plan. */
export type Statement = {
  text: string;
  /** What it is about: the content words, without figures, units and filler. */
  words: string[];
  /** The names in it, word by word ("premium hosting", "hosting for Acme" = hosting acme). */
  names: string[][];
  /** The words of the parts right before it that have no figure ("Daily backups, kept for 30 days"). */
  lead: string[];
  /** All statements of its sentence. */
  group: Statement[];
  money: string[];
  /** "from $50" is a lowest price, "up to $50" a highest one. */
  bound?: "least" | "most";
  /** "$400 to $900": one end alone is not the price. */
  range?: boolean;
  numbers: string[];
  /** One-digit counts ("3 users"). Only a contradiction is looked for: most of them mean nothing ("2 options"). */
  small: string[];
  dates: string[];
  unit?: string;
  withdrawn: boolean;
  open: boolean;
  current: boolean;
  /** "We cannot offer", "may be", a question: no support for a plain yes, only for a line that says the same. */
  refused: boolean;
  tentative: boolean;
  asked: boolean;
  /** Its figure was replaced by another one ("moved from May 3 to June 7"). `by`: the new one, when only an arrow says so. */
  replaced?: boolean;
  by?: string;
  /** What the user pays for it ("hosting costs us $20"): never the price. "maybe": in words that can also mean the price ("our cost"). */
  ownCost?: boolean | "maybe";
  /** The headings above it ("Client: Globex"), without words that only name a part of the document. */
  heads: Above[];
  /** A line to say: it denies its own figure ("not $500"). */
  denies: boolean;
  /** The heading right above it, as it is written ("Not included"), while it still holds. */
  under?: string;
};

// ---------- words, names and number words
/** The unit that `s` starts with: " per month with daily backups" is a month. */
const unitAt = (s: string): string | undefined => UNITS.find(([, re]) => s.trimStart().search(re) === 0)?.[0];
/** The unit right after the price wins: "$180 per month with daily backups" is a price per month. */
const unitOf = (s: string, afterPrice = ""): string | undefined => unitAt(afterPrice) ?? UNITS.find(([, re]) => re.test(s))?.[0];
/** An abbreviation is one word: מע"מ. */
const oneWord = (s: string) => s.replace(/(?<=[א-ת])["״](?=[א-ת](?![א-ת]))/gu, "");
const wordsOf = (s: string) =>
  oneWord(s)
    .toLowerCase()
    .split(/[^\p{L}\p{N}'’]+/u)
    .map((w) => w.replace(/['’]s?$|^['’]/gu, ""))
    .filter(Boolean);
const isContent = (w: string) => w.length > 1 && !/^\p{Nd}+$/u.test(w) && !STOP.has(w);
const tokens = (s: string) => wordsOf(s).filter(isContent);
/** The content words of a text, also those that name no thing ("yearly plans"). */
export const contentOf = tokens;
/** Runs of content words. A filler word, a figure or punctuation ends a run; a joining word ("for", "of") does not. */
function namesOf(s: string): string[][] {
  const out: string[][] = [];
  for (const part of oneWord(s).split(/[^\p{L}\p{N}'’\s\-־]+/u)) {
    let run: string[] = [];
    for (const w of wordsOf(part)) {
      if (LINK.has(w)) continue;
      if (isContent(w)) run.push(w);
      else {
        if (run.length) out.push(run);
        run = [];
      }
    }
    if (run.length) out.push(run);
  }
  return out;
}
const NUMBER_WORD = [...DIGITS.keys()].join("|");
const IN_WORDS = new RegExp(`(?<![\\p{L}\\p{N}])(${NUMBER_WORD})(?:[ ־-]ו?(${NUMBER_WORD}))?(?=\\s+\\p{L}|\\s*[.,;!?]|\\s*$)`, "giu");
/** "five users" -> "5 users", "twenty-five" -> "25", "Five." -> "5.", so a number word can be compared. */
export const digitWords = (s: string) =>
  SPELLED.reduce((t, [re, to]) => t.replace(re, to), s).replace(IN_WORDS, (all, a: string, b?: string) => {
    const [x, y] = [a, b ?? ""].map((w) => Number(DIGITS.get(w.toLowerCase()) ?? 0)) as [number, number];
    if (!y) return String(x);
    if (x >= 20 && y < 10) return String(x + y);
    return x < 10 && y === 10 ? String(x + y) : all.replace(a, String(x)).replace(b!, String(y)); // Hebrew teens: "חמישה עשר"
  });

// ---------- reading a text: one part, then whole sentences
/** How far from a figure the words are looked for that tell what it is. Keeps the time linear for a very long sentence. */
const NEAR = 80;
/** The dates in a text and where they stand, in order. One inside a longer one is left out. */
function datesIn(text: string): { at: number; end: number; date: string }[] {
  const all = DATE.flatMap((re) => [...text.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length, date: m[0].toLowerCase().trim() })));
  all.sort((a, b) => a.at - b.at || b.end - a.end);
  let reached = -1; // where the dates so far end: one that ends before it stands inside one of them
  return all.filter((d) => d.end > reached && (reached = d.end) > 0);
}
/**
 * Reads one part of a sentence. Dates are looked for first, so the 5 of "May 5" is not also a number.
 * What stands before the first figure and after the last one gives the status: "we no longer offer hosting for" $500, $500 "is not possible".
 */
function parsePiece(text: string): Statement {
  const found = datesIn(text);
  const spans = found.map((d): [number, number] => [d.at, d.end]);
  const dates = found.map((d) => d.date);
  const money: string[] = [];
  const numbers: string[] = [];
  const small: string[] = [];
  let bound: Statement["bound"];
  let at = 0; // the date at or after this figure
  let paid = 0;
  let first = text.length;
  let last = 0;
  for (const m of text.matchAll(NUMBER)) {
    const fig = trimFig(m[0]);
    const sign = MONEY.test(fig);
    while (at < spans.length && spans[at]![1] <= m.index) at++;
    if (!sign && at < spans.length && spans[at]![0] <= m.index && spans[at]![1] >= m.index + fig.length) continue; // a part of a date
    if (sign) {
      money.push(fig);
      paid = m.index + m[0].length;
      const before = text.slice(Math.max(0, m.index - NEAR), m.index);
      bound = isAtLeast(before) ? "least" : isAtMost(before) ? "most" : bound;
    } else if (fig.length >= 2) numbers.push(fig);
    else {
      small.push(fig);
      continue;
    }
    first = Math.min(first, m.index);
    last = Math.max(last, m.index + m[0].length);
  }
  for (const [a, b] of spans) {
    first = Math.min(first, a);
    last = Math.max(last, b);
  }
  // the text without its dates
  let bare = spans.map(([a], i) => text.slice(spans[i - 1]?.[1] ?? 0, a)).join(" ") + text.slice(spans.at(-1)?.[1] ?? 0);
  bare = bare.replace(NUMBER, " | ");
  for (const [, re] of UNITS) bare = bare.replace(re, " | ");
  return {
    text,
    words: [...new Set(tokens(bare))],
    names: namesOf(bare),
    lead: [],
    group: [],
    money,
    ...(bound ? { bound } : {}),
    ...(RANGE.test(text) ? { range: true } : {}),
    numbers,
    small,
    dates,
    unit: unitOf(text, money.length === 1 ? text.slice(paid) : ""),
    refused: isRefusedBefore(text.slice(0, first)) || (last > 0 && isRefusedAfter(text.slice(last))),
    tentative: isTentative(numbers.length && !money.length && !dates.length ? afterEstimate(text) : text),
    denies: isDenying(text.slice(0, first)) || (last > 0 && isWithdrawnAfter(text.slice(last))),
    asked: false,
    heads: [],
    withdrawn: isWithdrawnBefore(text.slice(0, first)) || (last > 0 && isWithdrawnAfter(text.slice(last))),
    open: isOpen(text),
    current: isCurrent(text),
    ...(money.length && (isOwnCost(text) || maybeOwnCost(text)) ? { ownCost: isOwnCost(text) || ("maybe" as const) } : {}),
  };
}
/** Two amounts that settle() has joined with a hyphen. */
const RANGE = /\p{Nd}\s?[\p{Sc}%]?-(?:\p{Sc}\p{Nd}|\p{Nd}[\p{Nd}.,]*%)/u;

/** One figure of a sentence, with its place. `sign` is "" for an amount that has its currency only at the other end of a range ("400 to 900 ₪"). */
type Figure = { at: number; end: number; text: string; date: boolean; sign: string };
/** All dates and amounts of a sentence, in order. Dates come first: the 5 of "May 5" is no amount. */
function figuresIn(text: string): Figure[] {
  const dates = datesIn(text);
  const out = dates.map((d): Figure => ({ at: d.at, end: d.end, text: d.date, date: true, sign: "" }));
  let i = 0;
  for (const m of text.matchAll(NUMBER)) {
    const end = m.index + m[0].trimEnd().replace(/[.,]+$/, "").length;
    while (i < dates.length && dates[i]!.end <= m.index) i++;
    if (i < dates.length && dates[i]!.at < end) continue;
    const figure = trimFig(m[0]);
    out.push({ at: m.index, end, text: figure, date: false, sign: figure.match(MONEY)?.[0] ?? "" });
  }
  return out.sort((a, b) => a.at - b.at);
}
/** An amount as a plain number, to compare the two ends of a range. */
const valueOf = (f: Figure) => Number(figKey(f.text).replace(MONEY, "").replace(",", "."));

/** A figure that another one replaced. `by`: the new one, for a bare arrow ("May 3 -> June 7"), which some people also write for a period. */
type Old = { figure: string; by?: string };
/** What `settle` made of a sentence: `old` are the figures that it says do not count any more, `now` that it told a change. */
type Settled = { text: string; old: Old[]; now: boolean };
const CHANGED = CLAIMS.map((c) => new RegExp(c.changed.source, `${c.changed.flags}g`));
const CHANGED_TO_FROM = CLAIMS.map((c) => c.changedToFrom);
const ARROW = /^\s*(?:[-=–—]+>|[→⇒➔➜])\s*$/u;
/** A change that is told as a fact. One that is only asked for, proposed or refused changes nothing. */
type Verb = { at: number; end: number; cut?: boolean };
function verbsIn(text: string): Verb[] {
  const all = CHANGED.flatMap((re) => [...text.matchAll(re)].map((m): Verb => ({ at: m.index, end: m.index + m[0].length }))).sort((a, b) => a.at - b.at);
  if (!all.length || isAsking(text) || isTentative(text)) return [];
  return all.filter((v) => {
    const lead = text.slice(Math.max(0, v.at - NEAR), v.at);
    return !isRefusedBefore(lead) && !isDenying(lead);
  });
}
/**
 * A sentence with two figures of which one took the place of the other: "moved from May 3 to June 7", "$50 -> $70", "June 7 (was May 3)", "~~$50~~ $70".
 * The old one is taken out, and so is the verb: "was moved to June 7" states June 7. A range ("between $400 and $900") becomes one piece, "$400-$900".
 *
 * No change: a colon or a comma between the verb and "from" ("Prices changed: from $700 to $1,900"), and a chain of arrows ("$19 → $49 → $129").
 * The sentence is read once and the edits are made at the end, so a very long one (notes are untrusted text) takes no longer than its length.
 */
function settle(sentence: string): Settled {
  const old: Old[] = [];
  const text = sentence.replace(/~~([^~]+)~~/gu, (_all, gone: string) => {
    old.push(...figuresIn(gone).flatMap((f) => (f.date || f.sign ? [{ figure: f.text }] : [])));
    return " ";
  });
  const figures = figuresIn(text);
  if (!figures.length) return { text, old, now: false };
  const edits: { at: number; end: number; put: string }[] = [];
  const cut = (at: number, end: number, put = "") => void edits.push({ at, end, put });

  // "June 7 (was May 3)": the figure in the brackets is an old one, when one of its kind stands before them
  const list: Figure[] = [];
  const first = { date: figures.find((f) => f.date)?.at ?? Infinity, amount: figures.find((f) => !f.date)?.at ?? Infinity };
  const brackets = [...text.matchAll(/\([^()]*\)/gu)].map((m) => ({ at: m.index, end: m.index + m[0].length }));
  let b = 0;
  for (const f of figures) {
    while (b < brackets.length && brackets[b]!.end <= f.at) b++;
    const around = brackets[b];
    if (!around || around.at > f.at) list.push(f);
    else if (edits.at(-1)?.at === around.at)
      continue; // the brackets are out already
    else if ((f.date || f.sign) && (f.date ? first.date : first.amount) < around.at && isWithdrawnBefore(text.slice(Math.max(around.at, f.at - NEAR), f.at))) {
      old.push({ figure: f.text });
      cut(around.at, around.end);
    } else list.push(f);
  }

  const verbs = verbsIn(text);
  let v = -1; // the last verb before the figure
  let now = false;
  const change = (verb: Verb) => {
    if (!verb.cut) cut(verb.at, verb.end);
    verb.cut = now = true;
  };
  const gapOf = (i: number): string | undefined => {
    const [x, y] = [list[i], list[i + 1]];
    return x && y && x.date === y.date && y.at - x.end <= NEAR ? text.slice(x.end, y.at) : undefined;
  };
  const isArrow = (i: number) => ARROW.test(gapOf(i) ?? "");
  let done = 0; // up to here the text is used by an edit
  for (const [i, a] of list.entries()) {
    while (v + 1 < verbs.length && verbs[v + 1]!.end <= a.at) v++;
    if (a.at < done) continue;
    const verb = verbs[v];
    const between = verb && a.at - verb.end <= NEAR ? text.slice(verb.end, a.at) : ":";
    const told = verb && !/[:,]/.test(between) ? verb : undefined;
    const [next, written] = [list[i + 1], gapOf(i)];
    if (next && written !== undefined && (a.date || a.sign || next.sign)) {
      const gap = UNITS.reduce((t, [, re]) => t.replace(re, " "), written);
      const start = Math.max(0, a.at - NEAR);
      const shape = `${text.slice(start, a.at)}#${gap}#`;
      const marked = a.date || (!!a.sign && !!next.sign);
      const from = told && marked ? CHANGED_FROM.map((re) => re.exec(shape)).find(Boolean) : undefined;
      const arrow = marked && ARROW.test(gap);
      if (from || (arrow && !isArrow(i - 1) && !isArrow(i + 1))) {
        old.push({ figure: a.text, ...(arrow ? { by: next.text } : {}) });
        cut(from ? start + from.index : a.at, (done = next.at));
        if (from) change(told!);
        continue;
      }
      if (told && marked && CHANGED_TO_FROM.some((re) => re.test(shape))) {
        old.push({ figure: next.text }); // "pushed to April 9 from April 2"
        cut(a.end, (done = next.end));
        change(told);
        continue;
      }
      const dash = /^\s*[-–—]\s*$/u.test(gap);
      if (!a.date && next.sign && (!a.sign || a.sign === next.sign) && (dash || isBetween(shape)) && isRange(a, next, dash, text.slice(start, a.at))) {
        const amountOf = (f: Figure) => f.text.replace(MONEY, "");
        const signed = (f: Figure) => (next.sign === "%" ? `${amountOf(f)}%` : next.sign + amountOf(f));
        cut(a.at, (done = next.end), `${signed(a)}-${signed(next)}`);
        continue;
      }
    }
    if (told && !told.cut && (a.date || a.sign) && isTo(`${between}#`)) change(told);
  }

  let out = "";
  let last = 0;
  for (const e of edits.sort((x, y) => x.at - y.at)) {
    out += text.slice(last, e.at) + e.put;
    last = e.end;
  }
  return { text: out + text.slice(last), old, now };
}
/**
 * Are the two amounts the ends of a range? The first is the lower one. A first number without a sign can also belong to a name ("Room 204 – 540 ₪", "iPhone 14 - 2,800 ₪"):
 * with spaces around the dash it is an end only when no name stands right before it, without them only when the two are of one size.
 */
function isRange(a: Figure, b: Figure, dash: boolean, before: string): boolean {
  if (!(valueOf(a) < valueOf(b))) return false;
  if (a.sign) return true;
  if (/^\p{Sc}/u.test(b.text) && dash) return false; // "Plan 20 - $50"
  const name = /[\p{L}\p{N}'’"״]+\s*$/u.exec(before)?.[0];
  const named = !!name && contentOf(name).length > 0;
  return a.text.length > 1 && valueOf(b) <= 10 * valueOf(a) && !(named && dash && a.end + 1 < b.at);
}

/** Does it state a figure or a date? One-digit counts (`small`) do not count here. */
export const hasFigure = (s: Statement) => s.money.length + s.numbers.length + s.dates.length > 0;
/** The counts in a text with the word after them: "15 sites". */
const countsOf = (text: string) =>
  [...text.matchAll(/(?<![\p{Sc}\p{Nd}.,])(\p{Nd}[\p{Nd}.,]*)(?!\s?[\p{Sc}%％٪])\s+(\p{L}+)/gu)].map((m) => ({ n: figKey(m[1]!), noun: m[2]!.toLowerCase() }));
/** A count that names nothing but the thing counted: "10 seats", "up to 15 sites". */
const isBareCount = (s: Statement) =>
  !s.money.length && !s.dates.length && s.words.length === 1 && s.numbers.length + s.small.length === 1 && tokens(s.text.replace(/^\P{Nd}*/u, "")).length === 1;
/** "Tuesday, 5/1": a day in words and right after it the same day in figures. "Monday, or Tuesday" and "Monday, until 5/2" are two dates. */
const isSameDay = (s: Statement, before: Statement) =>
  before.dates.length === 1 &&
  s.dates.length === 1 &&
  !s.money.length &&
  !s.numbers.length &&
  !/\p{L}/u.test(s.text.toLowerCase().replace(s.dates[0]!, "")) &&
  /\p{Nd}/u.test(s.text) !== /\p{Nd}/u.test(before.dates[0]!);

/** "Maybe" or "probably" on its own: it is about the part next to it. */
const isOnlyMaybe = (s: Statement) => s.tentative && !tokens(CLAIMS.reduce((t, c) => t.replace(c.tentative, " "), s.text)).length;

/** Splits a text into statements: one figure (or one set of figures about one thing) each. A part with a figure and no subject takes the subject of the parts before it. */
export function statementsOf(text: string): Statement[] {
  const out: Statement[] = [];
  let sentenceBefore: Statement | undefined;
  const parts = digitWords(text.replace(/[^\S\n]{4,}/g, "   ")).split(/([\n;!?]+|\.(?=\s|$))/); // a sentence, its end mark, the next sentence ...
  for (let i = 0; i < parts.length; i += 2) {
    if (!parts[i]!.trim()) continue;
    const { text: sentence, old, now } = settle(parts[i]!);
    let lead: Statement[] = [];
    let prev: Statement | undefined;
    const group: Statement[] = [];
    for (const piece of sentence.split(JOIN)) {
      if (!piece?.trim()) continue;
      const s = parsePiece(piece.trim());
      const before = group.at(-1);
      group.push(s);
      s.group = group;
      s.lead = lead.flatMap((x) => x.words);
      const from = lead.length ? lead : prev ? [prev] : [];
      // "Pro plan: $50 per month, 10 seats": the seats are those of the Pro plan
      if (from.length && isBareCount(s)) {
        const counted = from.flatMap((x) => countsOf(x.text));
        s.words = [...new Set([...s.words, ...from.flatMap((x) => x.words).filter((w) => !counted.some((c) => sameWord(c.noun, w)))])];
        s.names = [...s.names, ...from.flatMap((x) => x.names)];
        if (from.some((x) => x.withdrawn)) s.withdrawn = true;
        out.push(s);
        prev = s;
        lead = [];
        continue;
      }
      if (!hasFigure(s)) {
        if (prev && s.open) prev.open = true; // "by Friday, not confirmed yet"
        if (prev && isOnlyMaybe(s)) prev.tentative = true; // "by Friday, maybe"
        if (prev && !s.words.length) {
          prev.unit ??= s.unit; // "$50, per month"
          continue;
        }
        lead.push(s);
        out.push(s);
        continue;
      }
      if (prev && before === prev && isSameDay(s, prev)) {
        prev.dates.push(...s.dates);
        continue;
      }
      if (!s.words.length) {
        s.words = [...new Set(from.flatMap((x) => x.words))];
        s.names = from.flatMap((x) => x.names);
        if (lead.some((x) => x.withdrawn || isWithdrawnBefore(x.text))) s.withdrawn = true;
        if (lead.some((x) => isDenying(x.text))) s.denies = true;
        if (lead.some((x) => x.refused)) s.refused = true;
        // "Hosting costs us $18/month, we sell it for $60": the price is per month too
        if (from.length === 1 && from[0]!.ownCost === true && s.money.length) s.unit ??= from[0]!.unit;
        // "Hosting costs us $20. We sell it for $50.": a price of "it", or one right after our own cost, is about the thing of the sentence before
        if (sentenceBefore && !s.words.length && s.money.length && (sentenceBefore.ownCost || isPronoun(s.text))) {
          s.words = sentenceBefore.words;
          s.names = sentenceBefore.names;
        }
      }
      if (lead.some(isOnlyMaybe)) s.tentative = true; // "Maybe, hosting is $500"
      out.push(s);
      prev = s;
      lead = [];
    }
    markAsked(group, parts[i + 1]?.includes("?") ?? false);
    sentenceBefore = group.findLast((s) => s.words.length) ?? sentenceBefore;
    if (now) for (const s of group) s.current ||= hasFigure(s);
    // the figure that was replaced is a statement of its own, about the same thing
    for (const { figure, by } of old) {
      const family = MONEY.test(figure) ? "money" : "dates";
      const of = group.find((s) => s[family].length) ?? group[0];
      if (of)
        out.push({
          ...of,
          money: [],
          dates: [],
          numbers: [],
          small: [],
          [family]: [figure],
          current: false,
          withdrawn: true,
          replaced: true,
          ...(by ? { by } : {}),
        });
    }
  }
  return out;
}
/** "Can we offer hosting for $500?" asks, all of it. In "Hosting is $500, does that work for you?" only the end asks; a one-word end ("right?") asks about the rest. */
function markAsked(group: readonly Statement[], mark: boolean): void {
  const last = group.at(-1);
  const tag = mark && last && group.length > 1 && !/\s/.test(last.text.trim());
  const from = tag ? 0 : group.findIndex((s) => isAsking(s.text));
  group.forEach((s, i) => (s.asked = (from >= 0 && i >= from) || (mark && s === last)));
}
/** May `s` back what `claim` says? A plain claim needs a plain statement; "we cannot offer it for $500" is backed by a refusal too. */
export const counts = (s: Statement, claim: Statement) =>
  !s.withdrawn &&
  !s.open &&
  (s.ownCost !== true || !!claim.ownCost) &&
  (claim.refused || !s.refused) &&
  (claim.tentative || !s.tentative || isProposing(claim.text)) &&
  (claim.asked || !s.asked);

// ---------- the same word in two forms ("deliver" / "delivery", "אחסון" / "האחסון"), without a dictionary
const forms = (w: string): string[] => {
  const out = [w];
  if (/^[א-ת]/.test(w)) for (let i = 1; i <= 2 && w.length - i >= 3 && /[והבלכמש]/.test(w[i - 1]!); i++) out.push(w.slice(i));
  return out;
};
const alike = (a: string, b: string): boolean => {
  if (a === b) return true;
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n >= 4 && n >= 0.6 * Math.max(a.length, b.length);
};
export const sameWord = (a: string, b: string) => forms(a).some((x) => forms(b).some((y) => alike(x, y)));
const isTopic = (w: string) => [...forms(w), w.replace(/s$/, "")].some((f) => TOPIC.has(f));
/** Do the two lists have a word in common, in any of its forms? */
export const shareWord = (a: readonly string[], b: readonly string[]): boolean => a.some((x) => b.some((y) => sameWord(x, y)));
/** How many words of `subject` the statement has, in any of their forms. The main measure of "about the same thing". */
export const shared = (subject: readonly string[], s: Statement) => subject.filter((w) => s.words.some((x) => sameWord(w, x))).length;
/** The same for the headings above it. It only decides between two statements: "Hosting: $50" under "Setup" does not back a price of the setup. */
export const above = (subject: readonly string[], s: Statement) =>
  s.heads.length ? subject.filter((w) => s.heads.some((h) => h.words.some((x) => sameWord(w, x)))).length : 0;

// ---------- comparing figures
/** "1,200" and "1.200" -> "1200": a separator before three digits is one of thousands. */
const figKey = (f: string) =>
  f
    .replace(/(?<=\p{Nd})[,.](?=\p{Nd}{3}(?!\p{Nd}))/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
const amount = (f: string) => {
  const sign = f.match(MONEY)?.[0] ?? "";
  return sign + figKey(f).replace(MONEY, "").trim(); // "₪500" and "500 ₪" are one amount
};
/** The prices and percentages in a text, each written in one way. */
export const amountsIn = (text: string): string[] => statementsOf(text).flatMap((s) => s.money.map(amount));

/** The three kinds of figures. Percentages are in "money", counts and years in "numbers". */
type Family = "money" | "dates" | "numbers";
const figures = (s: Statement, family: Family) => (family === "numbers" ? [...s.numbers, ...s.small] : s[family]);
/** Does the statement give this very figure? */
const holds = (s: Statement, family: Family, fig: string) =>
  figures(s, family).some((x) => (family === "dates" ? sameDate(x, fig) : amount(x) === amount(fig)));

/** The parts of a date. `pair`: two numbers of which nobody can say which one is the month (5/6). `written`: the two numbers in their order. */
type Day = { year?: number; month?: number; day?: number; weekday?: number; quarter?: number; pair?: string; written?: string };
const MONTHS = CLAIMS.map((c) => c.months);
const WEEKDAYS = CLAIMS.map((c) => c.weekdays);
const isDateFiller = any((c) => c.dateFiller);
/** The parts of a date in figures: 2027-04-20, 20/4/2027, 4/20. With dots, and with dashes and a year, the day comes first. */
function dayInFigures(date: string): Day | undefined {
  const m = /^(\p{Nd}{1,4})([-./\u2010-\u2013])(\p{Nd}{1,2})(?:[-./\u2010-\u2013](\p{Nd}{1,4}))?$/u.exec(date);
  if (!m) return undefined;
  const [a, b] = [Number(m[1]), Number(m[3])];
  if (a > 31) return { year: a, month: b, ...(m[4] ? { day: Number(m[4]) } : {}) };
  const year = m[4] ? { year: Number(m[4]) + (m[4].length < 3 ? 2000 : 0) } : {};
  const written = `${a}/${b}`;
  if (m[2] === "." || a > 12 || (m[4] && m[2] !== "/")) return { day: a, month: b, written, ...year };
  return b > 12 ? { day: b, month: a, written, ...year } : { pair: written, written, ...year };
}
/** Reads a date by its parts, or undefined for one that has other words ("next Friday", "within 5 days"): that one is compared as text. */
function dayOf(date: string): Day | undefined {
  const text = date.toLowerCase().trim();
  const inFigures = dayInFigures(text);
  if (inFigures) return inFigures;
  const out: Day = {};
  const index = (lists: readonly (readonly RegExp[])[], w: string) => lists.map((l) => l.findIndex((re) => re.test(w))).find((i) => i >= 0);
  for (const w of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
    const number = /^(\p{Nd}{1,4})(?:st|nd|rd|th)?$/u.exec(w)?.[1];
    const quarter = /^q([1-4])$/.exec(w)?.[1];
    const month = index(MONTHS, w);
    const weekday = index(WEEKDAYS, w);
    if (number) out[number.length > 2 ? "year" : "day"] = Number(number);
    else if (quarter) out.quarter = Number(quarter);
    else if (month !== undefined) out.month = month + 1;
    else if (weekday !== undefined) out.weekday = weekday;
    else if (!isDateFiller(w)) return undefined;
  }
  return Object.keys(out).length ? out : undefined;
}
/** Do the notes (`noted`) give the day that is said? A day that the notes leave open ("in May") is not backed; a year may be missing on either side. */
function sameDay(noted: Day, said: Day): boolean {
  const { year, written, ...rest } = said;
  if (year && noted.year && year !== noted.year) return false;
  if (written && written === noted.written) return true; // 5/7 and 5.7: whoever wrote them, the order is the same
  const parts = Object.entries(rest) as [keyof Day, number | string][];
  return parts.length ? parts.every(([part, value]) => noted[part] === value) : !!noted.year;
}
/** The same for a check that only looks for clear mistakes: 5/6 can be June 5 and May 6. */
export function mayBeSameDate(a: string, b: string): boolean {
  if (sameDate(a, b)) return true;
  const [x, y] = [dayOf(a), dayOf(b)];
  const other = x?.pair ? y : x;
  const pair = x?.pair ?? y?.pair;
  if (!pair || !other?.day || !other.month || (x?.year && y?.year && x.year !== y.year)) return false;
  return pair === `${other.day}/${other.month}` || pair === `${other.month}/${other.day}`;
}
/**
 * Is this day in the user's material at all, in any way to write it? Which thing it belongs to is for `unbacked` to say. False for a date with other words, and for a
 * weekday or a month that the notes only name as a start ("from Monday, until 5/2").
 */
export function statesDay(date: string, own: string): boolean {
  const said = dayOf(date);
  if (!said) return false;
  const named = said.day === undefined && !said.pair;
  return parsedOwn(own).some((s) =>
    s.dates.some((d) => {
      const noted = dayOf(d);
      return !!noted && sameDay(noted, said) && !(named && isAtLeast(s.text.slice(0, Math.max(0, s.text.toLowerCase().indexOf(d)))));
    }),
  );
}
/** Does the date `a` of the notes give the date `b`, in any way to write it? */
export const sameDate = (a: string, b: string): boolean => {
  const [noted, said] = [dayOf(a), dayOf(b)];
  if (noted && said) return sameDay(noted, said);
  const x = figKey(a);
  const y = figKey(b);
  // "march 1" is not in "march 15", and "2 june" is not in "12 june"
  const inside = (long: string, short: string) =>
    long.split(short).some((after, i, parts) => i > 0 && !/^\p{Nd}/u.test(after) && !/\p{Nd}$/u.test(parts[i - 1]!));
  return x === y || inside(x, y) || inside(y, x);
};

// ---------- whom and what it is about: scope and owner
/** The words next to `w` in the names that hold it, without those that `known` also has. */
function qualifiers(names: readonly string[][], w: string, known: readonly string[]): string[] {
  const out: string[] = [];
  for (const run of names)
    run.forEach((x, i) => {
      if (sameWord(x, w)) for (const n of [run[i - 1], run[i + 1]]) if (n && !GENERIC.has(n) && !known.some((k) => sameWord(k, n))) out.push(n);
    });
  return out;
}
/**
 * The two are about different things: the same word with another client, plan or service next to it ("Acme hosting" / "Globex hosting"), or a call or a review of the thing
 * where the claim is about the thing itself. A source that names nobody is a general statement and still counts.
 */
export function otherScope(claimNames: readonly string[][], claimWords: readonly string[], s: Statement, who?: Strangers): boolean {
  if (who && otherOwner(who, claimWords, s)) return true;
  if (s.names.some((run) => run.some((x) => claimWords.some((w) => sameWord(w, x))) && run.some((x) => isEvent(x) && !claimWords.some((w) => sameWord(w, x)))))
    return true;
  return claimWords.some(
    (w) => s.words.some((x) => sameWord(w, x)) && qualifiers(claimNames, w, s.words).length > 0 && qualifiers(s.names, w, claimWords).length > 0,
  );
}

/** The names a text says something is for: "for Acme", "Acme's". */
export const whomOf = (text: string): string[] =>
  CLAIMS.flatMap((c) => [...text.matchAll(c.forWhom)].flatMap((m) => tokens(m[1] ?? m[2] ?? ""))).filter((w) => !GENERIC.has(w) && !isTopic(w) && !isTime(w));
/** A capital inside a sentence. "SSL" is a thing. */
const CAPITAL = /(?<=[\p{L}\p{N}]['’]?\s)\p{Lu}\p{Ll}[\p{L}\p{N}]*/gu;
/** Whom a line may be about. `names` for sure, `first` perhaps (a capital that opens the line), `words`: all words of the line and its question. */
type Strangers = { names: string[]; first: string[]; words: string[] };
/**
 * Whom a line and its question may be about: real names only. "How much is a quick oil change?" names nobody. `first`: a capital that opens the line can also be
 * an ordinary word ("Managed hosting"), so it counts only against a client that the notes call one.
 */
export function strangersIn(claim: Statement, asked: readonly Statement[]): Strangers {
  const all = [claim, ...asked];
  const real = (w: string) => !GENERIC.has(w) && !isTopic(w) && !isTime(w) && !SECTION.has(w);
  // "אחסון לדנה": the Hebrew "for" is a part of the word
  const hebrew = all.flatMap((s) =>
    s.names.filter((run) => run.length > 1).flatMap((run) => run.filter((w) => /^ל[א-ת]{3,}$/.test(w) && !forms(w).some((f) => !real(f)))),
  );
  // "Hi Tom, how much ...": the one who is spoken to
  const greeting = (s: Statement) => s === s.group[0] && s.group.length > 1 && s.text.split(" ").length <= 3;
  const inside = all
    .filter((s) => !greeting(s))
    .flatMap((s) => [...s.text.matchAll(CAPITAL)].flatMap((m) => tokens(m[0])).filter((w) => real(w) && s.words.includes(w)));
  const opens = /^\P{L}*(\p{Lu}\p{Ll}[\p{L}\p{N}]*)\s+\p{Ll}/u.exec(claim.text)?.[1]?.toLowerCase();
  const first = opens && real(opens) && claim.words.includes(opens) && !asked.some((q) => wordsOf(q.text).includes(opens)) ? [opens] : [];
  return { names: [...new Set([...all.flatMap((s) => whomOf(s.text)), ...hebrew, ...inside])], first, words: all.flatMap((s) => s.words) };
}
/**
 * The claim is about someone else than the heading above the statement ("Client: Globex"). It takes both sides: a name in the claim or its question that neither the
 * statement nor its headings know, and a heading that names someone. A heading of the notes that is asked for by its words ("in Old Town") always counts.
 */
function otherOwner(who: Strangers, claimWords: readonly string[], s: Statement): boolean {
  const others = s.heads.filter((h) => !h.own && !h.words.some((x) => claimWords.some((w) => sameWord(w, x))));
  if (!others.length) return false;
  const known = [...s.words, ...s.heads.flatMap((h) => h.words)];
  const strange = (list: readonly string[]) => list.filter((n) => !known.some((k) => sameWord(k, n)));
  if (strange(who.words.filter((w) => forms(w).some((f) => others[0]!.all.has(f)))).length) return true;
  const names = strange(who.names);
  return others.some((h) => (names.length > 0 && (h.client || h.name)) || (h.client && strange(who.first).length > 0));
}

// ---------- does a statement of the notes back this figure?
/** A range of the notes backs a line with both ends, or "from" its lowest and "up to" its highest one. */
const wholeRange = (s: Statement, fig: string, claim: Statement) =>
  !s.range || s.money.every((m) => holds(claim, "money", m)) || (!!claim.bound && amount(s.money.at(claim.bound === "least" ? 0 : -1)!) === amount(fig));
/**
 * The statement of the notes that backs `fig`, or undefined.
 *   fits    holds the figure, the unit agrees, its status allows it (counts) and it is about the same client and thing (otherScope)
 *   rivals  gives another figure of this family, so it may be the true answer
 * With a subject `pick` compares the two. Without one ("It's $500") the figure must have no rival, or be the one general price for its unit
 * ("Hourly rate: $95").
 */
function backed(claim: Statement, family: Family, fig: string, own: readonly Statement[], asked: Statement[]): Statement | undefined {
  const askedWords = [...new Set(asked.flatMap((a) => a.words))];
  const subject = claim.words.length ? claim.words : askedWords;
  const all = [...new Set([...subject, ...askedWords])];
  const unit = family === "money" ? (claim.unit ?? asked.map((a) => a.unit).find(Boolean)) : undefined;
  const valid = own.filter((s) => counts(s, claim));
  const who = strangersIn(claim, asked);
  const names = [...claim.names, ...asked.flatMap((a) => a.names)];
  const fits = valid.filter(
    (s) =>
      holds(s, family, fig) &&
      (!unit || s.unit === unit) &&
      (family !== "money" || ((s.range || !s.bound || s.bound === claim.bound) && wholeRange(s, fig, claim))) &&
      !otherScope(names, all, s, who),
  );
  if (!fits.length) return undefined;
  // a date that is only likely still puts another date in doubt; a refusal or a question does not
  const rivals = own.filter(
    (s) =>
      (counts(s, claim) || counts(s, { ...claim, tentative: true })) &&
      figures(s, family).length &&
      !(family === "dates" ? s.dates.some((d) => sameDate(d, fig) || sameDate(fig, d)) : holds(s, family, fig)) && // "in May" does not speak against May 5
      !(unit && s.unit && s.unit !== unit),
  );
  if (!subject.length) {
    // "Hourly rate: $95" has no subject either: it is the one general price per hour
    const general = (list: readonly Statement[]) => list.filter((s) => !s.words.length && s.unit === unit);
    return !rivals.length ? fits[0] : unit && !general(rivals).length ? general(fits)[0] : undefined;
  }
  const best = pick(subject, all, family, fits, rivals, own);
  if (best || family !== "money") return best;
  // "It's $180 per month for up to 15 sites" names only a count. The question then names the plan, or it is the only price; the same sentence of the notes must state the count.
  const counted = countsOf(claim.text);
  const naming = (words: readonly string[]) => words.filter((w) => !GENERIC.has(w) && !counted.some((c) => sameWord(c.noun, w)));
  if (!counted.length || naming(claim.words).length || asked.some((a) => a.unit && a.unit !== claim.unit)) return undefined;
  const same = fits.filter((s) => counted.every((c) => s.group.some((o) => countsOf(o.text).some((x) => x.n === c.n && sameWord(x.noun, c.noun)))));
  const topic = naming(askedWords);
  return topic.length ? pick(topic, all, family, same, rivals, own) : rivals.length ? undefined : same[0];
}
/** The statement of `fits` that is clearly about the subject: no rival is as close, and nothing about it is still open. */
function pick(
  subject: readonly string[],
  all: readonly string[],
  family: Family,
  fits: readonly Statement[],
  rivals: readonly Statement[],
  own: readonly Statement[],
): Statement | undefined {
  const cover = (s: Statement) => shared(all, s) / Math.max(1, s.words.length);
  return fits.find((s) => {
    if (!shared(subject, s)) return false;
    const mine = shared(all, s);
    const beaten = rivals.some((r) => {
      const theirs = shared(all, r);
      if (theirs !== mine) return theirs > mine;
      const [ours, his] = [above(all, s), above(all, r)];
      if (ours !== his) return his > ours;
      if (r.current !== s.current) return r.current;
      return cover(r) >= cover(s);
    });
    const undecided = own.some((o) => o.open && !o[family].length && shared(subject, o) >= mine && above(all, o) >= above(all, s));
    return !beaten && !undecided;
  });
}

// ---------- the user's material, read once for each version
// The user's material is long (background files) and grows by a line at a time during a call, so each line is read once.
const MAX_LINES = 5000;
const lines = new Map<string, Statement[]>();
function parsedLine(line: string): Statement[] {
  let list = lines.get(line);
  if (!list) {
    if (lines.size >= MAX_LINES) lines.clear();
    lines.set(line, (list = statementsOf(line)));
  }
  return list;
}
/** What one heading text says by itself. `void`: what is below it does not count ("Old prices"). `named`: it has the form of a name ("Globex"). */
type Heading = { words: string[]; names: string[][]; about: string[]; void: boolean; open: boolean; named: boolean };
const headings = new Map<string, Heading>();
/** A heading, read once. `about`: what it names. "Pricing" or "Our services" names nothing. */
function headingOf(text: string): Heading {
  let h = headings.get(text);
  if (!h) {
    if (headings.size >= MAX_LINES) headings.clear();
    const naming = (t: string) =>
      parsePiece(t).words.filter((w) => !forms(w).some((f) => SECTION.has(f) || GENERIC.has(f) || GENERIC.has(f.replace(/s$/, ""))));
    const about = naming(text);
    const rest = CLAIMS.map((c) => text.replace(c.voidHead, " ")).find((t) => t !== text);
    // by its form: every word that is no topic has a capital, and none looks like an ordinary word
    const special = about.filter((w) => !isTopic(w));
    const capitals = new Set((text.match(/\p{Lu}[\p{L}\p{N}'’]*/gu) ?? []).flatMap(tokens));
    h = {
      words: [...new Set(tokens(text))],
      names: namesOf(text),
      about,
      void: rest !== undefined && !naming(rest).length,
      open: isOpen(text) || isOpenHead(text),
      named: special.length > 0 && special.every((w) => capitals.has(w) && !isOrdinaryForm(w)),
    };
    headings.set(text, h);
  }
  return h;
}
/**
 * The words that the notes use as ordinary words: in lower case in a line that starts with a capital, and never with a capital inside a line. In Hebrew: with
 * "the" before it ("העיצוב"), which a name never has. A part of an address (globex.com) is no word.
 */
function ordinaryWords(lines: readonly string[]): (w: string) => boolean {
  const lower = new Set<string>();
  const capital = new Set<string>();
  for (const line of lines) {
    for (const m of line.matchAll(/(?<=[\p{L}\p{N},]\s+)\p{Lu}[\p{L}\p{N}]+/gu)) capital.add(m[0].toLowerCase());
    if (/^\P{L}*\p{Lu}/u.test(line)) for (const m of line.matchAll(/(?<![\p{L}\p{N}@./_-])\p{Ll}+(?![\p{L}\p{N}@/_-]|\.\p{L})/gu)) lower.add(m[0]);
    for (const m of line.matchAll(/(?<![א-ת])ה[א-ת]{3,}/gu)) lower.add(m[0].slice(1));
  }
  return (w) => lower.has(w) && !capital.has(w);
}
/** Reads the headings of one version of the notes: which of them name someone? */
function headReader(lines: readonly string[], heads: readonly Head[][]): (h: Head) => Above {
  const own = new Set(lines.filter((l) => l.startsWith(OWN_NAME)).map((l) => l.slice(1)));
  const all = new Set<string>();
  for (const h of new Set(heads.flat())) if (h.kind !== "q" && !own.has(h.text)) for (const w of headingOf(h.text).about) if (!isTopic(w)) all.add(w);
  let ordinary: ((w: string) => boolean) | undefined;
  const isName = (text: string) => headingOf(text).named && !headingOf(text).about.every((ordinary ??= ordinaryWords(lines)));
  const seen = new Map<Set<string>, Map<string, Above>>(); // a heading is one place and one text
  return (h) => {
    let texts = seen.get(h.siblings);
    if (!texts) seen.set(h.siblings, (texts = new Map()));
    let a = texts.get(h.text);
    if (!a) {
      const { about, words } = headingOf(h.text);
      const label = isClientLabel(h.kind);
      const mine = own.has(h.text) || h.kind === "q";
      // one "Company:" is most often the user's own business, two are clients
      const company = isCompanyLabel(h.kind);
      a = {
        words: about.length || !label ? about : words,
        client: !mine && (label || (company && h.siblings.size > 1)),
        name: !mine && !company && isName(h.text),
        own: mine || (company && h.siblings.size === 1),
        all,
      };
      texts.set(h.text, a);
    }
    return a;
  };
}
/**
 * Headings next to each other that give the same thing another price ("# גלובקס" hosting 50, "# אורן" hosting 90) are owners, whatever they look like.
 * Topics ("Hosting", "Design") are not.
 */
function markOwners(rows: readonly { s: Statement; head: Head | undefined; above: Above | undefined }[]): void {
  const prices = new Map<Set<string>, Map<string, { above: Set<Above>; money: Set<string> }>>();
  for (const { s, head, above: a } of rows) {
    if (
      !head ||
      !a ||
      a.own ||
      !s.money.length ||
      !s.words.length ||
      headingOf(head.text).about.every((w) => isTopic(w) || (!/[א-ת]/.test(w) && isOrdinaryForm(w)))
    )
      continue;
    const items = prices.get(head.siblings) ?? prices.set(head.siblings, new Map()).get(head.siblings)!;
    const key = [...s.words].sort().join(" ") + (s.unit ?? "");
    const item = items.get(key) ?? items.set(key, { above: new Set(), money: new Set() }).get(key)!;
    item.above.add(a);
    item.money.add(s.money.map(amount).join(" "));
  }
  for (const items of prices.values()) {
    if (![...items.values()].some((x) => x.above.size > 1 && x.money.size > 1)) continue;
    for (const x of items.values()) for (const a of x.above) a.name = true;
  }
}
/** A line below headings: a figure without a subject takes the one of the heading right above it ("Pro plan:" / "- $50 per month"), and so does its status ("Old prices:"). */
function below(s: Statement, heads: readonly Head[], read: (h: Head) => Above): Statement {
  const near = headingOf(heads.at(-1)!.text);
  const live = heads.filter((h) => h.live);
  const under = heads.at(-1)!;
  const bare = !s.words.length && hasFigure(s);
  return {
    ...s,
    ...(under.live && under.kind !== "q" ? { under: under.text } : {}),
    heads: heads.map(read).filter((h) => h.words.length),
    ...(bare ? { words: near.words, names: near.names } : {}),
    withdrawn: s.withdrawn || live.some((h) => !isClientLabel(h.kind) && headingOf(h.text).void),
    open: s.open || (under.live && under.kind !== "q" && near.open),
  };
}
/** "Globex pays $90 for hosting", "hosting for Globex", "Globex: hosting $90": the names of those that a price in a plain sentence is for. */
function ownersIn(s: Statement, line: string): string[] {
  if (!s.money.length) return [];
  const named = [...whomOf(s.text), ...CLAIMS.flatMap((c) => [...s.text.matchAll(c.payer)].flatMap((m) => tokens(m[1]!)))];
  const title = /^\P{L}*(\p{Lu}[\p{L}\p{N}'’&]*(?:\s+\p{Lu}[\p{L}\p{N}'’&]*){0,2})\s*:\s*\S/u.exec(line)?.[1];
  if (title && headingOf(title).named) named.push(...headingOf(title).about);
  return [...new Set(named)].filter(
    (w) => !GENERIC.has(w) && !SECTION.has(w) && !isTopic(w) && !isTime(w) && !isCrowd(w) && !forms(w).some((f) => GENERIC.has(f)),
  );
}
/** Hands each price the names of its own sentence, like a heading above it. The user's own name and ordinary words are nobody else. */
function withOwners(s: Statement, line: string, isNobody: (w: string) => boolean, known: Map<string, string[]>): Statement {
  // the replaced prices of a sentence share its text, so it is read once
  const words = known.get(s.text) ?? ownersIn(s, line).filter((w) => !isNobody(w));
  known.set(s.text, words);
  return words.length ? { ...s, heads: [...s.heads, { words, client: false, name: true, own: false, all: new Set() }] } : s;
}
/** "Our cost for storage: $12" or "we pay $12 for storage" is a cost only next to another price for the storage. Alone it can be the user's way to say the price, or what others get ("we pay $50 for a referral"). */
function settleCosts(mine: readonly Statement[]): Statement[] {
  const prices = mine.filter((s) => s.money.length && !s.ownCost && !s.withdrawn);
  // the same thing: all words of one side are in the other ("hosting", "hosting for small shops")
  const thing = (s: Statement) => s.words.filter((w) => !LINK.has(w) && !forms(w).some((f) => GENERIC.has(f)));
  const covers = (s: Statement, p: Statement) => thing(s).length > 0 && shared(thing(s), p) === thing(s).length;
  const same = (s: Statement, p: Statement) => covers(s, p) || covers(p, s);
  return mine.map((s) => (s.ownCost === "maybe" && prices.some((p) => same(s, p)) ? { ...s, ownCost: true } : s));
}
let latest: { text: string; mine: Statement[] } | undefined; // one answer reads the same material several times
/** The statements of the user's material, each with the headings above it. The last text is kept, so asking again for the same one costs nothing. */
export function parsedOwn(text: string): Statement[] {
  if (latest?.text === text) return latest.mine;
  const all = text.split("\n");
  const heads = headsOf(all);
  const read = headReader(all, heads);
  const mineToo = new Set(all.filter((l) => l.startsWith(OWN_NAME)).flatMap(tokens));
  let ordinary: ((w: string) => boolean) | undefined;
  const isNobody = (w: string) => mineToo.has(w) || (ordinary ??= ordinaryWords(all))(w);
  const owners = new Map<string, Map<string, string[]>>();
  const ownersOf = (line: string) => owners.get(line) ?? owners.set(line, new Map()).get(line)!;
  const rows = all.flatMap((line, i) => {
    if (!line.trim() || line === SOURCE_BREAK || line.startsWith(OWN_NAME)) return [];
    const over = heads[i]!;
    const head = over.at(-1);
    return parsedLine(line).map((s) => ({ line, head, ...(head ? { s: below(s, over, read), above: read(head) } : { s, above: undefined }) }));
  });
  markOwners(rows);
  const mine = settleCosts(rows.map((r) => (r.s.money.length ? withOwners(r.s, r.line, isNobody, ownersOf(r.line)) : r.s)));
  latest = { text, mine };
  return mine;
}
/** Reads the user's material before the call, so the first answer does not wait for it. */
export const readAhead = (own: string): void => void parsedOwn(own);

// ---------- checks of a line to say: a price or a date (unbacked), a count or a percentage (contradicted), "included" (uncovered)
/** "Hosting was $40" is right when the notes say that it used to be $40: only what does not count any more is looked at. */
const wasSo = (claim: Statement, family: Family, figure: string, mine: readonly Statement[], q: Statement[]) =>
  isPast(claim.text) || claim.replaced
    ? backed(
        claim,
        family,
        figure,
        mine.filter((s) => s.withdrawn).map((s) => ({ ...s, withdrawn: false })),
        q,
      )
    : undefined;

/** "Phase 1 is Jan 4 to Jan 15" for the note "Phase 1: Jan 4 -> Jan 15": a line that names both sides of an arrow, in this order, is right for a change and for a period. */
const namesBoth = (claim: Statement, family: Family, figure: string, mine: readonly Statement[], q: Statement[]) => {
  const later = claim[family].slice(claim[family].indexOf(figure) + 1);
  const arrows = later.length ? mine.filter((s) => s.by && later.some((f) => holds({ ...s, [family]: [s.by!] }, family, f))) : [];
  return arrows.length
    ? backed(
        claim,
        family,
        figure,
        arrows.map((s) => ({ ...s, withdrawn: false })),
        q,
      )
    : undefined;
};

/** The first figure or date of `text` that the user's own material does not back, or undefined when all of them are backed. `asked`: the question, which names the subject when the line does not. */
export function unbacked(text: string, own: string, asked = ""): { family: Family; figure: string } | undefined {
  const mine = parsedOwn(own);
  const q = asked ? statementsOf(asked) : [];
  for (const claim of statementsOf(text)) {
    if (claim.denies) continue; // "it is no longer $500" does not state the figure
    for (const family of ["money", "dates"] as const)
      for (const figure of claim[family]) if (![backed, wasSo, namesBoth].some((check) => check(claim, family, figure, mine, q))) return { family, figure };
  }
  return undefined;
}

/** The lines of the user's own material that back the figures of `text`, for the call's log. */
export function evidence(text: string, own: string, asked = ""): { figure: string; line: string }[] {
  const mine = parsedOwn(own);
  const q = asked ? statementsOf(asked) : [];
  return statementsOf(text).flatMap((claim) =>
    (["money", "dates", "numbers"] as const).flatMap((family) =>
      claim[family].flatMap((figure) => {
        const s = claim.denies ? undefined : (backed(claim, family, figure, mine, q) ?? wasSo(claim, family, figure, mine, q));
        return s ? [{ figure, line: s.text }] : [];
      }),
    ),
  );
}

/** "VAT is 10%" where the notes say 18%: another percentage of the same thing (all words of one side are in the other), whatever the time unit. */
function otherPercent(claim: Statement, mine: readonly Statement[], q: Statement[]): string | undefined {
  const about = claim.words.length ? claim.words : q.flatMap((s) => s.words);
  const noUnit = (s: Statement): Statement => ({ ...s, unit: undefined });
  return claim.money.filter(isPercent).find((figure) => {
    const other = mine.some((s) => {
      if (s.withdrawn || !s.money.some(isPercent) || holds(s, "money", figure)) return false;
      const n = shared(about, s);
      return n > 0 && (n === about.length || s.words.every((w) => about.some((x) => sameWord(w, x))));
    });
    return other && !backed(noUnit(claim), "money", figure, mine, q.map(noUnit));
  });
}

/** The unit right after a number of the statement: "90 a month" is a price per month, also without a currency. */
const rateUnit = (s: Statement, n: string) => unitAt(s.text.slice(s.text.indexOf(n) + n.length));
/** "It's 90 a month for 20 sites" without a currency, where the price line of the notes with 20 sites says 180: the count is right, the price is not. */
function otherRate(claim: Statement, mine: readonly Statement[]): string | undefined {
  if (!claim.numbers.some((n) => rateUnit(claim, n))) return undefined;
  const counts = claim.group.flatMap((s) => countsOf(s.text)).filter((c) => isContent(c.noun) && !isTime(c.noun));
  if (!counts.length) return undefined;
  const seen = new Map<Statement[], boolean>(); // once per sentence: a long price list on one line is one sentence
  const hasCount = (group: Statement[]): boolean => {
    if (!seen.has(group))
      seen.set(
        group,
        group.some((o) => countsOf(o.text).some((x) => counts.some((c) => x.n === c.n && sameWord(x.noun, c.noun)))),
      );
    return seen.get(group)!;
  };
  const pricesIn = (s: Statement) => [...s.money.map((m) => m.replace(MONEY, "")), ...s.numbers.filter((n) => rateUnit(s, n))].map(figKey);
  const priceLines = mine.filter((s) => !s.withdrawn && pricesIn(s).length && hasCount(s.group));
  if (!priceLines.length) return undefined;
  return claim.numbers.find((n) => {
    const unit = rateUnit(claim, n);
    return unit && !priceLines.some((s) => pricesIn(s).includes(figKey(n)) && (!s.unit || s.unit === unit));
  });
}

// Seconds up to a week, months up to a year.
const LENGTH = { second: 1, minute: 60, hour: 3600, day: 86_400, week: 604_800, month: -1, quarter: -3, year: -12 };
const TIME_UNITS = CLAIMS.flatMap((c) => Object.entries(c.timeUnits)) as [keyof typeof LENGTH, RegExp][];
/** "2 years" and "24 months" are the same length, "2 months" is another one. */
const lengthOf = (figure: string, noun: string): number | undefined => {
  const unit = TIME_UNITS.find(([, re]) => re.test(noun))?.[0];
  return unit && Number(figKey(figure)) * LENGTH[unit];
};
/** Months are negative. "2 months" is also 60 days, and a year 365: that is how people say it. */
const sameLength = (a: number, b: number): boolean => {
  if (a === b || a * b > 0) return a === b;
  const months = -Math.min(a, b);
  const days = Math.max(a, b) / LENGTH.day;
  return days === months * 30 || (months % 12 === 0 && days === (months / 12) * 365);
};
/** The lengths of time in a text: "30 days", "30 calendar days". "20 per month" is none. */
const lengthsOf = (text: string): number[] =>
  [...text.matchAll(/(?<![\p{Sc}\p{Nd}.,])(\p{Nd}[\p{Nd}.,]*)[\s-]+(\p{L}+)(?:\s+(\p{L}+))?/gu)].flatMap(
    (m) => lengthOf(m[1]!, m[2]!) ?? (m[3] && isContent(m[2]!) ? lengthOf(m[1]!, m[3]) : undefined) ?? [],
  );
/** "Support lasts 2 years" where the notes say 2 months: another length of the same thing, and no statement as close to it that states this one. */
function otherLength(claim: Statement, length: number | undefined, rest: readonly string[], mine: readonly Statement[]): boolean {
  if (length === undefined) return false;
  const near = mine.flatMap((s) => {
    if (s.withdrawn) return [];
    const about = { ...s, words: [...s.words, ...s.lead] };
    const n = shared(
      rest.filter((w) => !isTime(w)),
      about,
    );
    if (!n) return [];
    const lengths = lengthsOf(s.text);
    return lengths.length
      ? [{ n, same: lengths.some((l) => sameLength(l, length)) && counts(s, claim), up: above(rest, s), cover: n / about.words.length, group: s.group }]
      : [];
  });
  // two of one sentence are equally close: "Backups run every 12 hours and we keep them for 30 days"
  const closer = (a: (typeof near)[number], b: (typeof near)[number]) => a.n - b.n || a.up - b.up || (a.group === b.group ? 0 : a.cover - b.cover);
  const others = near.filter((x) => !x.same);
  return others.length > 0 && !near.some((x) => x.same && others.every((o) => closer(x, o) >= 0));
}
/** What the question asks to count ("how many users"). */
const howManyOf = (asked: string): string | undefined => CLAIMS.flatMap((c) => tokens(c.howMany.exec(asked)?.[1] ?? ""))[0];

/**
 * A count or a percentage that contradicts the user's own material: it states another number of the same thing. A count the material says nothing about is not judged here.
 * A number the other side said is no support ("does it include 60?"), but a number only taken as given ("for 60 people") is not a claim.
 */
export function contradicted(text: string, own: string, asked = ""): string | undefined {
  const mine = parsedOwn(own);
  const q = asked ? statementsOf(asked) : [];
  const said = new Set(q.flatMap((s) => figures(s, "numbers").map(amount)));
  const withLead = (s: Statement): Statement => ({ ...s, words: [...s.words, ...s.lead] });
  const counted = (s: Statement, figure: string) => {
    const at = s.text.search(new RegExp(`(?<![\\p{Nd}.,])${figure.replaceAll(".", "\\.")}(?![\\p{Nd}])`, "u"));
    return at < 0 ? undefined : { before: s.text.slice(0, at), noun: tokens(s.text.slice(at + figure.length))[0] };
  };
  for (const claim of statementsOf(text)) {
    if (claim.denies) continue; // "40, not 60" does not state 60
    const other = otherPercent(claim, mine, q) ?? otherRate(claim, mine);
    if (other) return other;
    for (const figure of figures(claim, "numbers")) {
      const c = counted(claim, figure);
      if (!c) continue;
      // "for 20 sites" is only taken as given, unless the words before it just repeat the question about something the notes know ("Yes, the plan works for 20 sites")
      const lead = tokens(c.before);
      const echo = lead.length > 0 && lead.every((w) => q.some((s) => shared([w], s))) && mine.some((s) => !s.withdrawn && shared(lead, withLead(s)) > 0);
      if (said.has(amount(figure)) && isGiven(c.before) && !echo) continue;
      // "Yes, it includes 60": the question says 60 of what
      const noun =
        c.noun ??
        (said.has(amount(figure)) ? q.map((s) => counted(s, figure)?.noun).find(Boolean) : undefined) ??
        (claim.words.length ? undefined : howManyOf(asked)); // "How many users?" "Five."
      if (!noun) continue;
      const about = (words: readonly string[]) => words.filter((w) => !sameWord(w, noun));
      const rest = about(claim.words).length ? about(claim.words) : about(q.flatMap((s) => s.words)); // "Yes, 60 days": the question says of what
      const other = mine.some(
        (s) =>
          !s.withdrawn &&
          figures(s, "numbers").some((f) => shared([noun], { ...s, words: [counted(s, f)?.noun ?? ""] }) > 0) &&
          !(holds(s, "numbers", figure) && counts(s, claim)) &&
          (!isTime(noun) || shared(rest, withLead(s)) > 0),
      );
      if (other && !backed(claim, "numbers", figure, mine, q)) return figure;
      const length = c.noun ? lengthsOf(claim.text.slice(c.before.length)).at(0) : lengthOf(figure, noun);
      if (otherLength(claim, length, rest, mine)) return figure;
    }
  }
  return undefined;
}

/** Where the first match of a pattern ends, in any language; -1 without a match. */
const endOf = (pick: (c: ClaimWords) => RegExp, s: string): number => {
  for (const c of CLAIMS) {
    const m = pick(c).exec(s);
    if (m) return m.index + m[0].length;
  }
  return -1;
};
const NOT_SUBJECT = new Set(CLAIMS.flatMap((c) => [...c.notSubject]));
/** The words of a claim that name the thing: "yes, restores are included" -> restores. */
export const subjectOf = (s: string) => tokens(s).filter((w) => !NOT_SUBJECT.has(w) && !forms(w).some((f) => GENERIC.has(f)) && !/^\p{Nd}/u.test(w));

/**
 * "Yes, restores are included" when the notes never mention a restore: there is no figure for the other checks to look at. Returns the subject that the notes
 * do not know. Only for a question that asks whether something is free, included or covered, and only for notes in the language of the line.
 * Notes in another language that say what is included may well say it about this thing, so a sure line passes; a guess (`strict`) does not.
 * `strict` (the model is not sure): it is not enough that the notes mention the thing, they must say about it that it is included.
 */
export function uncovered(text: string, own: string, asked = "", strict = false): string | undefined {
  if (endOf((c) => c.asksCovered, asked) < 0) return undefined;
  const mine = parsedOwn(own);
  const hebrew = /[א-ת]/;
  const same = (s: string) => hebrew.test(s) === hebrew.test(text);
  if (!mine.some((s) => same(s.text)) || (!strict && mine.some((s) => !same(s.text) && endOf((c) => c.covered, s.text) >= 0))) return undefined;
  /** In any part of its sentence, so a list ("the plan includes backups, updates and SSL") counts for each thing in it. */
  // "Let's Encrypt is a free certificate" does not say that the certificate is part of the hosting
  const plain = (t: string) => (CLAIMS.some((c) => c.free.test(text)) ? t : CLAIMS.reduce((u, c) => u.replace(c.free, " "), t));
  const says = (s: Statement) =>
    [s, ...s.group].some((x) => [(c: ClaimWords) => c.covered, (c: ClaimWords) => c.includes].some((p) => endOf(p, plain(x.text)) >= 0));
  const known = mine.filter((s) => !strict || says(s)).flatMap((s) => s.words);
  const q = subjectOf(asked);
  for (const c of statementsOf(text)) {
    const end = endOf((w) => w.covered, c.text);
    if (end < 0 || c.money.length + c.numbers.length || endOf((w) => w.unsure, c.text.slice(0, end)) >= 0) continue; // a hedge counts only before the claim
    // "SSL is included with the hosting plan": SSL is the thing, the plan is only where it is in
    const thing = strict ? subjectOf(c.text.slice(0, end)) : [];
    const w = thing.length ? thing : subjectOf(c.text);
    const both = w.filter((x) => shareWord([x], q));
    const subject = both.length ? both : w;
    if (subject.length && !shareWord(subject, known)) return subject.join(" ");
  }
  return undefined;
}

/**
 * "We guarantee growth" where the notes guarantee the uptime and refuse to guarantee growth: is the promise in the notes about the same thing? `phrase` stands in
 * the notes, as `squash` writes it. Without a subject on either side there is nothing to compare.
 */
export function samePromise(phrase: string, text: string, own: string, asked: string, squash: (s: string) => string): boolean {
  const verb = phrase.split(" ").at(-1)!;
  const mine = parsedOwn(own);
  /** The words of the promise: its own part and the next ones, up to one that refuses. */
  const thingsOf = (s: Statement) => {
    const rest = s.group.slice(s.group.findIndex((x) => x.text === s.text));
    const end = rest.findIndex((x, i) => i > 0 && (isRefusedBefore(x.text) || isWithdrawnBefore(x.text)));
    return subjectOf((end < 0 ? rest : rest.slice(0, end)).map((x) => squash(x.text).replaceAll(phrase, " ").replaceAll(verb, " ")).join(" "));
  };
  const before = (s: Statement) => squash(s.text).slice(0, squash(s.text).indexOf(verb));
  const refuses = (s: Statement) => isRefusedBefore(before(s)) || isWithdrawnBefore(before(s));
  const about = mine.filter((s) => squash(s.text).includes(verb));
  return statementsOf(text)
    .filter((c) => squash(c.text).includes(phrase))
    .every((c) => {
      const said = thingsOf(c);
      const w = said.length ? said : subjectOf(asked).filter((x) => !verb.includes(x));
      if (!w.length) return true;
      const common = (s: Statement) => w.filter((x) => shareWord([x], thingsOf(s))).length;
      const promised = about.filter((s) => !refuses(s) && !s.asked);
      const yes = Math.max(0, ...promised.map(common));
      const no = Math.max(0, ...about.filter(refuses).map(common));
      return (yes > 0 || promised.some((s) => !thingsOf(s).length)) && yes >= no;
    });
}

/** A price in words ("free of charge") that stands in the notes: is it said there about the same thing, and not with a "not" before it? */
export function sameSubject(phrase: string, text: string, own: string, squash: (s: string) => string): boolean {
  const cut = (s: string) => squash(s).replaceAll(phrase, " ");
  const negated = (s: string) => {
    const t = squash(s);
    return isWithdrawnBefore(t.slice(0, t.indexOf(phrase)).trim().split(" ").slice(-2).join(" "));
  };
  return statementsOf(text)
    .filter((c) => squash(c.text).includes(phrase))
    .every((c) => {
      const w = subjectOf(cut(c.text));
      return own.split("\n").some((l) => {
        if (!squash(l).includes(phrase) || negated(l) !== negated(c.text)) return false;
        const rest = subjectOf(cut(l));
        return !w.length || !rest.length || /:\s*$/.test(l) || shareWord(w, rest); // no subject to compare, or a heading
      });
    });
}
