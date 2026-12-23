// The check of a finished answer to "ask the call", before any of it is shown. A recalled figure must stand in the call, the notes or the files: with its currency,
// and about the thing that was asked. The question is no source: "Is it $999?" does not make "Yes, $999" true. What someone proposed or asked may be recalled, so this
// is not the strict check of a line to say aloud (guards.ts). Local and deterministic: no model.
import { shareWord, statementsOf } from "../grounding.ts";
import { numbersIn, signed, ungroup } from "../guards.ts";

const read = (s: string) => statementsOf(signed(ungroup(s)));
type Said = ReturnType<typeof read>[number];
const signOf = (figure: string) => figure.match(/[\p{Sc}%％٪]/u)?.[0] ?? "";
const isRate = (figure: string) => /[%％٪]/u.test(figure);
const numberOf = (figure: string) => (numbersIn(figure)[0] ?? "").replace(/\.0+$/, "");
/** The figures of a statement: prices and rates with their sign, then the plain numbers. */
const plain = (s: Said) => [...s.numbers, ...s.small];

/** Why the answer may not show, or undefined. `general`: the model says it is common knowledge, so it only must not speak against a price of the call. */
export function recallProblem(answer: string, source: string, question: string, general = false): "number" | "currency" | "subject" | undefined {
  const said = read(source);
  const asked = read(question);
  const askedWords = asked.flatMap((s) => s.words);
  const known = new Set(said.flatMap((s) => [...s.money, ...plain(s)].map(numberOf)));
  const inQuestion = new Set(asked.flatMap((s) => [...s.money, ...plain(s)].map(numberOf)));
  for (const claim of read(answer)) {
    const about = [...new Set([...claim.words, ...askedWords])];
    const closeness = (s: Said) => about.filter((w) => shareWord([w], s.words)).length;
    const closest = (list: Said[]) => Math.max(0, ...list.map(closeness));
    const denied = (n: string) => claim.withdrawn && inQuestion.has(n); // "$40, not $999"
    if (!general && plain(claim).some((f) => !known.has(numberOf(f)) && !denied(numberOf(f)))) return "number";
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
      if (closest(others) > closest(same)) return "subject"; // "The renewal is $50" where the call said: renewal $40, setup $50
    }
  }
  return undefined;
}
