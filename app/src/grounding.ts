// Is a figure or a date in a line to say backed by the user's own material? The same number somewhere in the notes is not enough ("design is $500" does not back
// "hosting is $500"). A statement backs a claim when it is about the same thing, in the same unit, and was not withdrawn, replaced or left open. Local and deterministic:
// no model. When two statements fit equally well the claim is not backed: the user then gets the neutral "let me check" line, which is always safe to say.
import { LANGUAGES, SHARED_DATE } from "./lang/index.ts";
import type { ClaimWords } from "./lang/index.ts";

const DATE = [...SHARED_DATE, ...LANGUAGES.flatMap((l) => l.guards.date)].map((r) => new RegExp(r.source, r.flags.replace(/[gy]/g, "") + "g"));
const CLAIMS: ClaimWords[] = LANGUAGES.map((l) => l.claims);
const STOP = new Set(CLAIMS.flatMap((c) => [...c.stop]));
const LINK = new Set(CLAIMS.flatMap((c) => [...c.link]));
const GENERIC = new Set(CLAIMS.flatMap((c) => [...c.generic]));
const DIGITS = new Map(CLAIMS.flatMap((c) => Object.entries(c.digits)));
const any = (pick: (c: ClaimWords) => RegExp) => {
  const res = CLAIMS.map(pick);
  return (s: string) => res.some((r) => r.test(s));
};
const isWithdrawnBefore = any((c) => c.withdrawnBefore);
const isWithdrawnAfter = any((c) => c.withdrawnAfter);
const isOpen = any((c) => c.open);
const isCurrent = any((c) => c.current);
const isEvent = any((c) => c.events);
const isAtLeast = any((c) => c.atLeast);
const isAtMost = any((c) => c.atMost);
const isGiven = any((c) => c.given);
const isTime = any((c) => c.time);
const JOIN = new RegExp(`,\\s+|\\s+[–—]\\s+|${CLAIMS.map((c) => c.joins.source).join("|")}`, "iu");
const UNITS = CLAIMS.flatMap((c) => Object.entries(c.units));

const NUMBER = /(?:\p{Sc}\s?)?\p{Nd}[\p{Nd}.,]*(?:\s?[\p{Sc}%％٪])?/gu;
const MONEY = /[\p{Sc}%％٪]/u;
const trimFig = (s: string) => s.replace(/[.,]+$/, "").replace(/\s+/g, "");

type Statement = {
  text: string;
  /** What it is about: the content words, without figures, units and filler. */
  words: string[];
  /** The names in it, word by word ("premium hosting", "hosting for Acme" = hosting acme). */
  names: string[][];
  money: string[];
  /** "from $50" is a lowest price, "up to $50" a highest one. */
  bound?: "least" | "most";
  numbers: string[];
  /** One-digit counts ("3 users"). Only a contradiction is looked for: most of them mean nothing ("2 options"). */
  small: string[];
  dates: string[];
  unit?: string;
  withdrawn: boolean;
  open: boolean;
  current: boolean;
};

const unitOf = (s: string): string | undefined => UNITS.find(([, re]) => re.test(s))?.[0];
const wordsOf = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}'’]+/u)
    .map((w) => w.replace(/['’]s?$|^['’]/gu, ""))
    .filter(Boolean);
const isContent = (w: string) => w.length > 1 && !/^\p{Nd}+$/u.test(w) && !STOP.has(w);
const tokens = (s: string) => wordsOf(s).filter(isContent);
/** Runs of content words. A filler word, a figure or punctuation ends a run; a joining word ("for", "of") does not. */
function namesOf(s: string): string[][] {
  const out: string[][] = [];
  for (const part of s.split(/[^\p{L}\p{N}'’\s\-־]+/u)) {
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
/** "five users" -> "5 users", so a number word can be compared. */
const digitWords = (s: string) => s.replace(/(?<!\p{L})\p{L}{2,5}(?=\s+\p{L})/gu, (w) => DIGITS.get(w.toLowerCase()) ?? w);

function parsePiece(text: string): Statement {
  const spans: [number, number][] = [];
  const dates: string[] = [];
  for (const re of DATE)
    for (const m of text.matchAll(re)) {
      const a = m.index;
      const b = a + m[0].length;
      if (spans.some(([x, y]) => x <= a && y >= b)) continue;
      for (let i = spans.length - 1; i >= 0; i--)
        if (spans[i]![0] >= a && spans[i]![1] <= b) {
          spans.splice(i, 1);
          dates.splice(i, 1);
        }
      spans.push([a, b]);
      dates.push(m[0].toLowerCase().trim());
    }
  const money: string[] = [];
  const numbers: string[] = [];
  const small: string[] = [];
  let bound: Statement["bound"];
  let first = text.length;
  let last = 0;
  for (const m of text.matchAll(NUMBER)) {
    const fig = trimFig(m[0]);
    const sign = MONEY.test(fig);
    if (!sign && spans.some(([x, y]) => x <= m.index && y >= m.index + fig.length)) continue; // a part of a date
    if (sign) {
      money.push(fig);
      const before = text.slice(0, m.index);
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
  let bare = text;
  for (const [a, b] of spans) bare = bare.slice(0, a) + " ".repeat(b - a) + bare.slice(b);
  bare = bare.replace(NUMBER, " | ");
  for (const [, re] of UNITS) bare = bare.replace(re, " | ");
  return {
    text,
    words: [...new Set(tokens(bare))],
    names: namesOf(bare),
    money,
    ...(bound ? { bound } : {}),
    numbers,
    small,
    dates,
    unit: unitOf(text),
    withdrawn: isWithdrawnBefore(text.slice(0, first)) || (last > 0 && isWithdrawnAfter(text.slice(last))),
    open: isOpen(text),
    current: isCurrent(text),
  };
}
const hasFigure = (s: Statement) => s.money.length + s.numbers.length + s.dates.length > 0;

/** Splits a text into statements: one figure (or one set of figures about one thing) each. A part with a figure and no subject takes the subject of the parts before it. */
export function statementsOf(text: string): Statement[] {
  const out: Statement[] = [];
  for (const sentence of digitWords(text).split(/[\n;!?]+|\.(?=\s|$)/)) {
    if (!sentence.trim()) continue;
    let lead: Statement[] = [];
    let prev: Statement | undefined;
    for (const piece of sentence.split(JOIN)) {
      if (!piece?.trim()) continue;
      const s = parsePiece(piece.trim());
      if (!hasFigure(s)) {
        if (prev && s.open) prev.open = true; // "by Friday, not confirmed yet"
        if (prev && !s.words.length) {
          prev.unit ??= s.unit; // "$50, per month"
          continue;
        }
        lead.push(s);
        out.push(s);
        continue;
      }
      if (!s.words.length) {
        const from = lead.length ? lead : prev ? [prev] : [];
        s.words = [...new Set(from.flatMap((x) => x.words))];
        s.names = from.flatMap((x) => x.names);
        if (lead.some((x) => x.withdrawn || isWithdrawnBefore(x.text))) s.withdrawn = true;
      }
      out.push(s);
      prev = s;
      lead = [];
    }
  }
  return out;
}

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
const sameWord = (a: string, b: string) => forms(a).some((x) => forms(b).some((y) => alike(x, y)));
/** Do the two lists have a word in common, in any of its forms? */
export const shareWord = (a: readonly string[], b: readonly string[]): boolean => a.some((x) => b.some((y) => sameWord(x, y)));
const shared = (subject: readonly string[], s: Statement) => subject.filter((w) => s.words.some((x) => sameWord(w, x))).length;

const figKey = (f: string) =>
  f
    .replace(/(?<=\p{Nd})[,.](?=\p{Nd}{3}(?!\p{Nd}))/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
const amount = (f: string) => {
  const sign = f.match(MONEY)?.[0] ?? "";
  return sign + figKey(f).replace(MONEY, "").trim(); // "₪500" and "500 ₪" are one amount
};

type Family = "money" | "dates" | "numbers";
const figures = (s: Statement, family: Family) => (family === "numbers" ? [...s.numbers, ...s.small] : s[family]);
const holds = (s: Statement, family: Family, fig: string) =>
  figures(s, family).some((x) => (family === "dates" ? sameDate(x, fig) : amount(x) === amount(fig)));
const sameDate = (a: string, b: string) => {
  const x = figKey(a);
  const y = figKey(b);
  return x === y || x.includes(y) || y.includes(x);
};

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
function otherScope(claimNames: readonly string[][], claimWords: readonly string[], s: Statement): boolean {
  if (s.names.some((run) => run.some((x) => claimWords.some((w) => sameWord(w, x))) && run.some((x) => isEvent(x) && !claimWords.some((w) => sameWord(w, x)))))
    return true;
  return claimWords.some(
    (w) => s.words.some((x) => sameWord(w, x)) && qualifiers(claimNames, w, s.words).length > 0 && qualifiers(s.names, w, claimWords).length > 0,
  );
}

function backed(claim: Statement, family: Family, fig: string, own: readonly Statement[], asked: Statement[]): Statement | undefined {
  const askedWords = [...new Set(asked.flatMap((a) => a.words))];
  const subject = claim.words.length ? claim.words : askedWords;
  const all = [...new Set([...subject, ...askedWords])];
  const unit = family === "money" ? (claim.unit ?? asked.map((a) => a.unit).find(Boolean)) : undefined;
  const valid = own.filter((s) => !s.withdrawn && !s.open);
  const names = [...claim.names, ...asked.flatMap((a) => a.names)];
  const fits = valid.filter(
    (s) => holds(s, family, fig) && (!unit || s.unit === unit) && (family !== "money" || !s.bound || s.bound === claim.bound) && !otherScope(names, all, s),
  );
  if (!fits.length) return undefined;
  const rivals = valid.filter((s) => figures(s, family).length && !holds(s, family, fig) && !(unit && s.unit && s.unit !== unit));
  if (!subject.length) return rivals.length ? undefined : fits[0];
  const cover = (s: Statement) => shared(all, s) / Math.max(1, s.words.length);
  return fits.find((s) => {
    if (!shared(subject, s)) return false;
    const mine = shared(all, s);
    const beaten = rivals.some((r) => {
      const theirs = shared(all, r);
      if (theirs !== mine) return theirs > mine;
      if (r.current !== s.current) return r.current;
      return cover(r) >= cover(s);
    });
    const undecided = own.some((o) => o.open && !o[family].length && shared(subject, o) >= mine);
    return !beaten && !undecided;
  });
}

// The user's material is long (background files) and grows by a line at a time during a call, so each line is read once.
const MAX_LINES = 5000;
const lines = new Map<string, Statement[]>();
function parsedOwn(text: string): Statement[] {
  return text.split("\n").flatMap((line) => {
    if (!line.trim()) return [];
    let list = lines.get(line);
    if (!list) {
      if (lines.size >= MAX_LINES) lines.clear();
      lines.set(line, (list = statementsOf(line)));
    }
    return list;
  });
}
/** Reads the user's material before the call, so the first answer does not wait for it. */
export const readAhead = (own: string): void => void parsedOwn(own);

/** The first figure or date of `text` that the user's own material does not back, or undefined when all of them are backed. `asked`: the question, which names the subject when the line does not. */
export function unbacked(text: string, own: string, asked = ""): { family: Family; figure: string } | undefined {
  const mine = parsedOwn(own);
  const q = asked ? statementsOf(asked) : [];
  for (const claim of statementsOf(text)) {
    if (claim.withdrawn) continue; // "it is no longer $500" does not state the figure
    for (const family of ["money", "dates"] as const)
      for (const figure of claim[family]) if (!backed(claim, family, figure, mine, q)) return { family, figure };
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
        const s = claim.withdrawn ? undefined : backed(claim, family, figure, mine, q);
        return s ? [{ figure, line: s.text }] : [];
      }),
    ),
  );
}

/**
 * A count that contradicts the user's own material: it states another number of the same thing. A count the material says nothing about is not judged here.
 * A number the other side said is no support ("does it include 60?"), but a number only taken as given ("for 60 people") is not a claim.
 */
export function contradicted(text: string, own: string, asked = ""): string | undefined {
  const mine = parsedOwn(own);
  const q = asked ? statementsOf(asked) : [];
  const said = new Set(q.flatMap((s) => figures(s, "numbers").map(amount)));
  const counted = (s: Statement, figure: string) => {
    const at = s.text.search(new RegExp(`(?<![\\p{Nd}.,])${figure.replaceAll(".", "\\.")}(?![\\p{Nd}])`, "u"));
    return at < 0 ? undefined : { before: s.text.slice(0, at), noun: tokens(s.text.slice(at + figure.length))[0] };
  };
  for (const claim of statementsOf(text)) {
    if (claim.withdrawn) continue; // "40, not 60" does not state 60
    for (const figure of figures(claim, "numbers")) {
      const c = counted(claim, figure);
      if (!c || (said.has(amount(figure)) && isGiven(c.before))) continue;
      // "Yes, it includes 60": the question says 60 of what
      const noun = c.noun ?? (said.has(amount(figure)) ? q.map((s) => counted(s, figure)?.noun).find(Boolean) : undefined);
      if (!noun) continue;
      const rest = claim.words.filter((w) => !sameWord(w, noun));
      const other = mine.some(
        (s) =>
          !s.withdrawn &&
          figures(s, "numbers").some((f) => shared([noun], { ...s, words: [counted(s, f)?.noun ?? ""] }) > 0) &&
          !holds(s, "numbers", figure) &&
          (!isTime(noun) || shared(rest, s) > 0),
      );
      if (other && !backed(claim, "numbers", figure, mine, q)) return figure;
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
const subjectOf = (s: string) => tokens(s).filter((w) => !NOT_SUBJECT.has(w) && !forms(w).some((f) => GENERIC.has(f)) && !/^\p{Nd}/u.test(w));

/**
 * "Yes, restores are included" when the notes never mention a restore: there is no figure for the other checks to look at. Returns the subject that the notes
 * do not know. Only for a question that asks whether something is free, included or covered, and only for notes in the language of the line.
 */
export function uncovered(text: string, own: string, asked = ""): string | undefined {
  if (endOf((c) => c.asksCovered, asked) < 0) return undefined;
  const mine = parsedOwn(own);
  const hebrew = /[א-ת]/;
  const same = (s: string) => hebrew.test(s) === hebrew.test(text);
  if (!mine.some((s) => same(s.text)) || mine.some((s) => !same(s.text) && endOf((c) => c.covered, s.text) >= 0)) return undefined;
  const known = mine.flatMap((s) => s.words);
  const q = subjectOf(asked);
  for (const c of statementsOf(text)) {
    const end = endOf((w) => w.covered, c.text);
    if (end < 0 || c.money.length + c.numbers.length || endOf((w) => w.unsure, c.text.slice(0, end)) >= 0) continue; // a hedge counts only before the claim
    const w = subjectOf(c.text);
    const both = w.filter((x) => shareWord([x], q));
    const subject = both.length ? both : w;
    if (subject.length && !shareWord(subject, known)) return subject.join(" ");
  }
  return undefined;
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
