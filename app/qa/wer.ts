// How many words did the speech service get right? Word error rate, for English, Hebrew and lines that mix them. Used by scripts/stt-compare.ts.
// Numbers count as their value ("twenty three" = "23"), as in qa/slots.ts; punctuation, case and niqqud do not count.
import { normalize } from "../src/normalize.ts";
import { toks } from "./slots.ts";

/** The words to compare. A Hebrew prefix in front of an English word stands alone, however it was written ("ב-DNS", "בDNS"). */
export const werWords = (text: string): string[] =>
  toks(text.replace(/([א-ת])([A-Za-z])/g, "$1 $2"))
    .map((t) => (t.n !== undefined ? `#${t.n}` : normalize(t.w)))
    .filter(Boolean);

export type Wer = { errors: number; words: number };
/** Smallest number of wrong, missing and extra words between what was said and what was heard. */
export function wer(said: string, heard: string): Wer {
  const a = werWords(said);
  const b = werWords(heard);
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return { errors: row[b.length]!, words: a.length };
}
/** Words right, in percent, over many clips. */
export function wordsRight(all: readonly Wer[]): number {
  const words = all.reduce((n, w) => n + w.words, 0);
  return words ? 100 * (1 - all.reduce((n, w) => n + w.errors, 0) / words) : NaN;
}
