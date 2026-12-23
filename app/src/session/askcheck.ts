// The check of a finished answer to "ask the call", before any of it is shown. A recalled figure must stand in the call, the notes or the files: with its currency,
// and about the thing that was asked. The question is no source: "Is it $999?" does not make "Yes, $999" true. What someone proposed or asked may be recalled, so this
// is not the strict check of a line to say aloud (guards.ts). Local and deterministic: no model.
//
// recallProblem goes through the answer in this order, and the first problem ends it:
//   1. "number"    a number that nobody said ("$999", or "five users" where the call said 3 users)
//   2. "number"    a date or a weekday that nobody said; "subject" when it is the date of another thing
//   3. "currency"  the call said $50, the answer says €50
//   4. "subject"   the price of another thing: the call said "the renewal is $40, the setup is $50", the answer says "the renewal is $50"
// `known` numbers and `said` statements come from the material (call, notes, files); `claims` are the statements of the answer.
import { isPast, mayBeSameDate, shareWord, statementsOf } from "../grounding.ts";
import { numbersIn, signed, ungroup } from "../guards.ts";

/** Statements of a text, with currency words as signs and without separators of thousands, so all three texts are compared in one form. */
const read = (s: string) => statementsOf(signed(ungroup(s)));
type Said = ReturnType<typeof read>[number];
const signOf = (figure: string) => figure.match(/[\p{Sc}%％٪]/u)?.[0] ?? "";
const isRate = (figure: string) => /[%％٪]/u.test(figure);
/** "$50.00" -> "50" */
const numberOf = (figure: string) => (numbersIn(figure)[0] ?? "").replace(/\.0+$/, "");
/** The dates, each with its day: a Hebrew date is read as the month alone, with the day as a number before it. */
const datesOf = (s: Said) =>
  s.dates.map((d) => {
    const at = s.text.toLowerCase().indexOf(d);
    const day = /\p{Nd}/u.test(d) ? "" : (/(?<!\p{Nd})\p{Nd}{1,2}(?=\s+$)/u.exec(s.text.slice(0, Math.max(0, at)))?.[0] ?? "");
    return day ? `${day} ${d}` : d;
  });
/** The numbers without a currency or percent sign. */
const plain = (s: Said) => [...s.numbers, ...s.small];
const lettersOf = (s: string) => s.match(/\p{L}{3,}/gu) ?? [];
/** "50.0" -> "50" */
const bare = (n: string) => n.replace(/\.0+$/, "");
/** "$9k" is $9,000, and the Hebrew "on-12 March" is read as a date like "12 March". */
const plainly = (s: string) => s.replace(/(?<![\p{L}\p{Nd}.,])(\p{Nd}{1,3})k(?!\p{L})/giu, "$1000").replace(/(?<=(?<!\p{L})\p{L})[-־](?=\p{Nd})/gu, " ");
/** A number that only orders or announces a list says nothing about the call: "1. Dana sends it", "Two points are open: ..." */
const withoutListNumbers = (s: string) =>
  s.replace(/(^|\n)\s*\p{Nd}{1,2}[.)]\s+/gu, "$1").replace(/(?<![\p{Sc}\p{Nd}.,:/-])\p{Nd}(?=\s\p{L}[^\n.!?;:]*:\s)/gu, " ");
/** The one-digit counts with the word after them ("3 users"). statementsOf has turned number words into digits. */
const countsOf = (list: Said[]) =>
  list.flatMap((s) => [...s.text.matchAll(/(?<![\p{Sc}\p{Nd}.,:/-])(\p{Nd}+)\s+(\p{L}+)/gu)].map((m) => ({ n: m[1]!, noun: m[2]!.toLowerCase() })));

/** Why the answer may not show, or undefined. `general`: the model says it is common knowledge, so it only must not speak against a price of the call. */
export function recallProblem(reply: string, material: string, question: string, general = false): "number" | "currency" | "subject" | undefined {
  const answer = withoutListNumbers(plainly(reply));
  const source = plainly(material);
  const said = read(source);
  const asked = read(question);
  const askedWords = asked.flatMap((s) => s.words);
  const known = new Set([...numbersIn(source).map(bare), ...said.flatMap(plain).map(numberOf)]);
  const inQuestion = new Set(asked.flatMap((s) => [...s.money, ...plain(s)].map(numberOf)));
  const claims = read(answer);
  const refused = new Set(claims.filter((c) => c.withdrawn).flatMap((c) => [...c.money, ...plain(c)].map(numberOf))); // "$40, not $999"

  // ---------- 1. numbers
  // Every number, also inside a date, a time or a year. A number word only when the call counts the same thing: "five users" where it said 3 users.
  if (!general && numbersIn(answer).some((n) => !known.has(bare(n)) && !(refused.has(bare(n)) && inQuestion.has(bare(n))))) return "number";

  // ---------- 2. dates
  const days = said.flatMap(datesOf);
  // "17:00" in the call does not make "March 17" true, nor does "12 users" make it March 12. A weekday that nobody named is a guess.
  const inDays = new Set(numbersIn(source.replace(/\p{Nd}{1,2}:\p{Nd}{2}/gu, " ")).map(bare));
  const dayWasSaid = (day: string) => {
    const figures = numbersIn(day).map(bare);
    const names = lettersOf(day);
    if (!figures.length) return names.some((w) => shareWord([w], lettersOf(source.toLowerCase())));
    if (day.includes(":")) return true; // a time: its numbers are checked above
    const has = (d: string) => figures.every((n) => numbersIn(d).map(bare).includes(n));
    const named = days.filter((d) => /\p{Nd}/u.test(d) && names.length > 0 && lettersOf(d).length > 0);
    const sameMonth = named.filter((d) => shareWord(names, lettersOf(d)));
    if (sameMonth.length) return sameMonth.some(has);
    return !named.some(has) && figures.every((n) => inDays.has(n)); // "April 10" where the call said March 10
  };
  const counts = countsOf(said);
  const other = (c: { n: string; noun: string }) =>
    counts.some((x) => shareWord([x.noun], [c.noun])) && !counts.some((x) => x.n === c.n && shareWord([x.noun], [c.noun]));
  if (!general && countsOf(claims).some((c) => !known.has(c.n) && !inQuestion.has(c.n) && other(c))) return "number";
  /** The call replaced this figure ("moved to April 9 from April 2"): it may only be told as the old one, or with the new one ("Jan 4 to Jan 15"). */
  const onlyReplaced = (list: Said[], claim: Said) => {
    const withNew = (s: Said) => !!s.by && (claim.dates.some((d) => mayBeSameDate(s.by!, d)) || claim.money.some((m) => numberOf(m) === numberOf(s.by!)));
    return list.length > 0 && list.every((s) => s.replaced && !withNew(s));
  };
  for (const claim of claims) {
    const tellsPast = !!claim.replaced || isPast(claim.text) || isPast(question);
    const about = [...new Set([...claim.words, ...askedWords])];
    // how many words of the answer and its question the statement has
    const closeness = (s: Said) => about.filter((w) => shareWord([w], s.words)).length;
    const closest = (list: Said[]) => Math.max(0, ...list.map(closeness));
    const denied = (n: string) => claim.withdrawn && inQuestion.has(n); // "$40, not $999"
    for (const day of datesOf(claim)) {
      if (!general && !denied(bare(numbersIn(day)[0] ?? "")) && !dayWasSaid(day)) return "number";
      const gives = (s: Said) => datesOf(s).some((d) => mayBeSameDate(d, day));
      const same = said.filter(gives);
      const others = said.filter((s) => s.dates.length && !gives(s));
      // The day of another thing. One word more is not enough to say so, unless this day was only said about things that the answer does not name:
      // "The launch is on March 3" where the call said "we launch on March 10, the design is due on March 3".
      const elsewhere = closest(same) === 0 && same.every((s) => s.words.length);
      if (!general && !tellsPast && onlyReplaced(same, claim)) return "subject";
      if (!general && same.length && closest(others) > (elsewhere ? 0 : closest(same) + 1)) return "subject";
    }

    // ---------- 3 and 4. prices and percentages
    for (const figure of claim.money) {
      const n = numberOf(figure);
      if (denied(n)) continue;
      const others = said.filter((s) => !s.withdrawn && s.money.some((m) => isRate(m) === isRate(figure)) && !s.money.some((m) => numberOf(m) === n));
      const holders = said.filter((s) => [...s.money, ...plain(s)].some((f) => numberOf(f) === n));
      if (!holders.length) {
        if (!general) return "number";
        if (closest(others) > 0) return "subject";
        continue;
      }
      // a number the speech service wrote without its currency is no contradiction
      const same = holders.filter((s) => s.money.some((m) => numberOf(m) === n && signOf(m) === signOf(figure)) || plain(s).some((f) => numberOf(f) === n));
      if (!same.length) return "currency";
      if (!tellsPast && onlyReplaced(same, claim)) return "subject";
      // "$40 a year" where the call only said "$40 a month". Of two amounts ("€2,400 one time plus €95 a month") nobody can say whose unit it is.
      if (claim.unit && same.every((s) => s.unit && s.money.length === 1 && s.unit !== claim.unit)) return "subject";
      // "The renewal is $50" where the call said: renewal $40, setup $50. A price said alone ("How about $45?") may be the new one for anything.
      if (closest(others) > closest(same) && same.every((s) => s.words.length)) return "subject";
    }
  }
  return undefined;
}
