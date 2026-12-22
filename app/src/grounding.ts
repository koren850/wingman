// Is a figure or a date in a line to say backed by the user's own material? The same number somewhere in the notes is not enough ("design is $500" does not back
// "hosting is $500"). A statement backs a claim when it is about the same thing, in the same unit, and was not withdrawn, replaced or left open. Local and deterministic:
// no model. When two statements fit equally well the claim is not backed: the user then gets the neutral "let me check" line, which is always safe to say.
import { LANGUAGES, SHARED_DATE } from "./lang/index.ts";
import type { ClaimWords } from "./lang/index.ts";

const DATE = [...SHARED_DATE, ...LANGUAGES.flatMap((l) => l.guards.date)].map((r) => new RegExp(r.source, r.flags.replace(/[gy]/g, "") + "g"));
const CLAIMS: ClaimWords[] = LANGUAGES.map((l) => l.claims);
const STOP = new Set(CLAIMS.flatMap((c) => [...c.stop]));
const any = (pick: (c: ClaimWords) => RegExp) => {
  const res = CLAIMS.map(pick);
  return (s: string) => res.some((r) => r.test(s));
};
const isWithdrawnBefore = any((c) => c.withdrawnBefore);
const isWithdrawnAfter = any((c) => c.withdrawnAfter);
const isOpen = any((c) => c.open);
const isCurrent = any((c) => c.current);
const JOIN = new RegExp(`,\\s+|\\s+[–—]\\s+|${CLAIMS.map((c) => c.joins.source).join("|")}`, "iu");
const UNITS = CLAIMS.flatMap((c) => Object.entries(c.units));

const NUMBER = /(?:\p{Sc}\s?)?\p{Nd}[\p{Nd}.,]*(?:\s?[\p{Sc}%％٪])?/gu;
const MONEY = /[\p{Sc}%％٪]/u;
const trimFig = (s: string) => s.replace(/[.,]+$/, "").replace(/\s+/g, "");

type Statement = {
  text: string;
  /** What it is about: the content words, without figures, units and filler. */
  words: string[];
  money: string[];
  numbers: string[];
  dates: string[];
  unit?: string;
  withdrawn: boolean;
  open: boolean;
  current: boolean;
};

const unitOf = (s: string): string | undefined => UNITS.find(([, re]) => re.test(s))?.[0];
const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}'’]+/u)
    .map((w) => w.replace(/['’]s?$|^['’]/gu, ""))
    .filter((w) => w.length > 1 && !/^\p{Nd}+$/u.test(w) && !STOP.has(w));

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
  let first = text.length;
  let last = 0;
  for (const m of text.matchAll(NUMBER)) {
    const fig = trimFig(m[0]);
    const sign = MONEY.test(fig);
    if (!sign && spans.some(([x, y]) => x <= m.index && y >= m.index + fig.length)) continue; // a part of a date
    if (sign) money.push(fig);
    else if (fig.length >= 2) numbers.push(fig);
    else continue;
    first = Math.min(first, m.index);
    last = Math.max(last, m.index + m[0].length);
  }
  for (const [a, b] of spans) {
    first = Math.min(first, a);
    last = Math.max(last, b);
  }
  let bare = text;
  for (const [a, b] of spans) bare = bare.slice(0, a) + " ".repeat(b - a) + bare.slice(b);
  bare = bare.replace(NUMBER, " ");
  for (const [, re] of UNITS) bare = bare.replace(re, " ");
  return {
    text,
    words: [...new Set(tokens(bare))],
    money,
    numbers,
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
  for (const sentence of text.split(/[\n;!?]+|\.(?=\s|$)/)) {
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
const holds = (s: Statement, family: Family, fig: string) => s[family].some((x) => (family === "dates" ? sameDate(x, fig) : amount(x) === amount(fig)));
const sameDate = (a: string, b: string) => {
  const x = figKey(a);
  const y = figKey(b);
  return x === y || x.includes(y) || y.includes(x);
};

function backed(claim: Statement, family: Family, fig: string, own: readonly Statement[], asked: Statement[]): boolean {
  const askedWords = [...new Set(asked.flatMap((a) => a.words))];
  const subject = claim.words.length ? claim.words : askedWords;
  const all = [...new Set([...subject, ...askedWords])];
  const unit = family === "money" ? (claim.unit ?? asked.map((a) => a.unit).find(Boolean)) : undefined;
  const valid = own.filter((s) => !s.withdrawn && !s.open);
  const fits = valid.filter((s) => holds(s, family, fig) && (!unit || s.unit === unit));
  if (!fits.length) return false;
  const rivals = valid.filter((s) => s[family].length && !holds(s, family, fig) && !(unit && s.unit && s.unit !== unit));
  if (!subject.length) return !rivals.length;
  const cover = (s: Statement) => shared(all, s) / Math.max(1, s.words.length);
  return fits.some((s) => {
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

/** A count that contradicts the user's own material: it states another number of the same thing. A count the material says nothing about is not judged here. */
export function contradicted(text: string, own: string, asked = ""): string | undefined {
  const mine = parsedOwn(own);
  const q = asked ? statementsOf(asked) : [];
  const said = new Set(q.flatMap((s) => s.numbers.map(amount)));
  for (const claim of statementsOf(text))
    for (const figure of claim.numbers) {
      if (said.has(amount(figure))) continue; // the number came from the question
      const after = tokens(claim.text.slice(claim.text.indexOf(figure) + figure.length))[0];
      if (!after) continue;
      const other = mine.some((s) => !s.withdrawn && s.numbers.length && !holds(s, "numbers", figure) && shared([after], s) > 0);
      if (other && !backed(claim, "numbers", figure, mine, q)) return figure;
    }
  return undefined;
}
