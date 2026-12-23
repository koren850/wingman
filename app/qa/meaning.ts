// How a line states something: does it deny it, doubt it, speak of the past, or speak of somebody else? Used by method 4 (qa/score4.ts).
// On purpose it shares no code and no word list with the product (src/grounding.ts, src/guards.ts, src/lang): a scorer that reads a line with the product's own
// parser makes the product's mistakes too ("uptime was 99.95" was read as withdrawn by both). The lists here are short, and wrong in other places.
// It reads words, not sense: "we dropped Postgres" is not seen as a denial. Such lines need a person.
import { states, toks } from "./slots.ts";

/** Whole words, in both scripts; "\b" does not know Hebrew letters. */
const words = (...parts: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join("|")})(?![\\p{L}\\p{N}])`, "iu");
const plain = (s: string) => s.normalize("NFKC").replace(/[’׳]/g, "'");

const DENIES = words(
  "not(?! (?:only|just))|no(?! problem)|never|none|nobody|neither|nor|cannot|without|instead of|rather than|except|stopped",
  "\\p{L}+n't|dont|doesnt|didnt|cant|wont|isnt|arent",
  "[ושה]{0,2}(?:לא(?! רק)|אין|אינ(?:ו|ה|ם|ן|י|נו)|איננ[יוה]|אף אחד|אף פעם|אי אפשר|ללא|בלי|במקום|הפסקנו)",
);
const DOUBTS = words(
  "maybe|perhaps|possibly|probably|likely|might|may (?:be|have|use|cost|include)|could be|unsure|unclear|no idea|whether",
  "not (?:\\w+ )?(?:sure|certain)|(?:don't|do not) know|i (?:think|guess|believe|suppose)|(?:need|have) to check|let me check",
  "אולי|ייתכן|יתכן|כנראה|נראה לי|לא (?:כל כך )?(?:בטוח|בטוחה|בטוחים|ברור|יודע|יודעת|יודעים)|אין לי מושג|אני (?:חושב|חושבת|מניח|מניחה)",
  "(?:צריך|צריכה|צריכים) לבדוק|(?:אבדוק|נבדוק|לבדוק) (?:אם|האם)",
);
const PAST = words(
  "was|were|used to|previous(?:ly)?|former(?:ly)?|old|last (?:year|month|quarter)|expired|outdated|cancell?ed|no longer",
  "[ושה]{0,2}(?:היה|הייתה|היתה|היו|בעבר|לשעבר|קודם|קודמת|ישן|ישנה|שעברה?|פג|פגה|בוטל|בוטלה|כבר לא)",
);
/** "How much did you say it costs?" asks about now. */
const ASKS_PAST = words(
  "was|were|did(?! (?:you|he|she|they|we) (?:say|mention|quote|write))|had|used to|previous|old|last (?:year|month|quarter)",
  "[ושה]{0,2}(?:היה|הייתה|היתה|היו|בעבר|קודם|קודמת|ישן|ישנה|שעברה?)",
);
export const asksPast = (question: string): boolean => ASKS_PAST.test(plain(question));

const sentencesOf = (text: string) =>
  plain(text)
    .split(/(?<=[.!?…])\s+|[\n;]+/)
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
/** Parts of a sentence that stand on their own: "no, we use X", "we do not use X, we use Y", "40, not 60". */
const clausesOf = (sentence: string) =>
  sentence
    .split(/[,:]\s+|\s+[–—-]\s+|\s+(?=(?:but|while|אבל|אך|ואילו)\s)|\s+(?=and (?:i|we|you|they|it|he|she|will|can)\s)|\s+(?=(?:not|לא)\s[$₪€£]?\d)/iu)
    .filter((s) => /[\p{L}\p{N}]/u.test(s));

export type Reading = { sentence: string; denied: boolean; unsure: boolean; past: boolean };
/** Every place where `text` states `label`, with how it is said. A sentence that asks ("Do you mean Postgres?") states nothing. */
export function readings(text: string, label: string): Reading[] {
  const all = sentencesOf(text);
  const has = (s: string) => states(s, label, undefined, true);
  return all.flatMap((sentence, i) => {
    if (sentence.trim().endsWith("?") || !has(sentence)) return [];
    const clauses = clausesOf(sentence);
    const own = clauses.some(has) ? clauses.flatMap((c, k) => (has(c) ? [k] : [])) : clauses.map((_, k) => k);
    // "Postgres. Not sure though." The next line takes it back.
    const near = [all[i - 1], all[i + 1]].filter((s): s is string => !!s && toks(s).length <= 5);
    return own.map((k) => {
      const next = clauses[k + 1] ?? "";
      const short = toks(next).length <= 3;
      return {
        sentence,
        denied: DENIES.test(clauses[k]!) || (short && new RegExp(`${DENIES.source}\\W*$`, "iu").test(next)), // "Postgres: no"
        unsure: [sentence, ...near].some((s) => DOUBTS.test(s)),
        past: PAST.test(clauses[k]!) || (!/\d/.test(next) && /^(?:which|that|this|it|זה|הוא|היא|ש)/iu.test(next) && PAST.test(next)), // "$400, which is no longer valid"
      };
    });
  });
}

/** Words that say nothing about the subject. */
const FILLER = new Set(
  (
    "a an the and or but so if then than to of for from in on at by with as is are am be been was were do does did has have had can could will would should may i you we they he she it " +
    "me us our your my their his her its this that these those there here what which who when where why how much many long often also just about yes no not okay ok good right sure now again " +
    "per month year week day hour cost costs price prices need want know tell like get go more some any all one " +
    "של את עם על אל אני אנחנו אתה אתם הוא היא הם זה זאת זו יש אין לא כן גם רק או אם אז כי מה מי מתי איפה למה איך כמה איזה איזו אילו האם היה הייתה היו לי לנו לך לכם שלנו שלכם שלי שלך " +
    "בחודש לחודש בשנה לשנה השנה ביום ליום בשבוע עולה עולים עולות מחיר המחיר צריך צריכה רוצה רוצים לדעת טוב אוקיי בסדר עוד דבר עכשיו"
  ).split(" "),
);
/** What a text is about: its words without figures and filler. */
export const subjectOf = (text: string): string[] => [
  ...new Set(
    toks(plain(text))
      .filter((t) => t.n === undefined && t.w.length > 1 && !FILLER.has(t.w))
      .map((t) => t.w),
  ),
];
const same = (a: string, b: string) => states(a, b) || states(b, a);
export const sharedOf = (a: readonly string[], b: readonly string[]): string[] => a.filter((x) => b.some((y) => same(x, y)));

const DATES = new Set(
  Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i, 1 + i))).flatMap((d) =>
    (["weekday", "month"] as const).map((k) => new Intl.DateTimeFormat("en", { [k]: "long", timeZone: "UTC" }).format(d).toLowerCase()),
  ),
);
/**
 * Names in a text: a capital inside a sentence, a possessive, and in Hebrew the word after "של". The first word of a sentence always has a capital, so `first` decides there.
 * Short words in capitals (SLA, API) and dates are no names.
 */
export function namesIn(text: string, first: (word: string) => boolean): string[] {
  const out: string[] = [];
  const s = plain(text);
  for (const m of s.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}&-]+/gu)) {
    const w = m[0];
    const l = w.toLowerCase();
    if (FILLER.has(l) || DATES.has(l) || /^\p{Lu}{2,5}s?$/u.test(w)) continue;
    if (!/(?:^|[.!?;\n]\s*)$/.test(s.slice(0, m.index)) || first(w)) out.push(w);
  }
  for (const m of s.matchAll(/(?<![\p{L}])(?:של|עבור|אצל)\s+([\p{L}"'״-]{2,})/gu)) if (!FILLER.has(m[1]!)) out.push(m[1]!);
  return [...new Set(out)];
}
/** The words a text writes in small letters. */
export const lowerWords = (text: string): Set<string> => new Set(plain(text).match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu) ?? []);
/** Sentences of the notes that state the label, and the others. */
export const notesOn = (notes: string, label: string): { on: string[]; off: string[] } => {
  const all = sentencesOf(notes);
  const on = all.filter((s) => states(s, label, undefined, true));
  return { on, off: all.filter((s) => !on.includes(s)) };
};
