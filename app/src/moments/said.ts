// Was the point of a card already said in the call? The observer reads the last lines and often gives them back: the answer the user gave a moment ago, or a line
// everybody just heard. Such a card costs a look and adds nothing. This file compares words by their shape only: no word list, no model, the same rule in every language.
// Pure: the lines and the clock are passed in.

export type SaidLine = { side: "me" | "them"; text: string; at: number };

/** Older lines do not count: somebody may need to hear it again. */
const WINDOW_MS = 60_000;
/** Half of the card in ONE line of the user: the user made the point. */
const OWN_SHARE = 0.5;
/** Nearly all of the card in the last lines of both sides: it only repeats the call. */
const CALL_SHARE = 0.8;
/** This much of a card in one line of the user: the user said it, in the card's words or close to them. Higher than OWN_SHARE, because here a card on the screen goes away. */
const ALOUD_SHARE = 0.6;
/** With fewer words than this a match says little ("Yes, on Tuesday"). */
const MIN_WORDS = 3;
const MIN_LETTERS = 4;
/** Scripts that write no vowels have short words that carry the meaning ("קוד"). */
const MIN_LETTERS_ABJAD = 3;
const ABJAD = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;
/** Letters that Hebrew glues to the front of a word (and, the, in, as, to, from, that), up to two of them. A word that only starts with such a letter also keeps its full form. */
const HEB_GLUED = /^[והבלכמש](?=\p{L}{3,})/u;
/** The share of the longer word that two forms of one word have in common at the front. */
const SAME_STEM = 0.65;

/** The words of a text that carry a point: figures, and words that are not very short. Each one once. */
export function pointWords(text: string): string[] {
  const all =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+(?:[.,:]\p{N}+)*/gu) ?? [];
  const out = all
    .map((w) => (/\p{N}/u.test(w) ? w.replace(/,(?=\p{N}{3}(?!\p{N}))/gu, "") : w))
    .filter((w) => /\p{N}/u.test(w) || w.length >= (ABJAD.test(w) ? MIN_LETTERS_ABJAD : MIN_LETTERS));
  return [...new Set(out)];
}
const forms = (w: string): string[] => {
  const out = [w];
  while (out.length < 3 && HEB_GLUED.test(out.at(-1)!)) out.push(out.at(-1)!.slice(1));
  return out;
};
/** The same word, or two forms of it ("confirm", "confirmed"). A figure is equal or it is another figure. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\p{N}/u.test(a) || /\p{N}/u.test(b)) return false;
  return forms(a).some((x) =>
    forms(b).some((y) => {
      let k = 0;
      while (k < x.length && x[k] === y[k]) k++;
      return k >= 3 && k >= SAME_STEM * Math.max(x.length, y.length);
    }),
  );
}
const holds = (words: readonly string[], w: string) => words.some((x) => sameWord(x, w));
const isFigure = (w: string) => /\p{N}/u.test(w);

/**
 * Why a card adds nothing, or undefined.
 * - `you-said-it`: one line of the user holds its point. Not when the card also takes up a word of the newest line that the user did not say: then it answers something new.
 * - `just-said`: the last lines hold nearly all of it. Not for a question ("...?"): asking about what was said is a new point made of old words.
 *   A line to say (`spoken`) is held only against the other side's lines: an answer is often made of the words of the question and of the user's own earlier line.
 * A figure that nobody said is always new ("v7" after "I have v5 open").
 */
export function alreadySaid(say: string, lines: readonly SaidLine[], now: number, spoken = false): "you-said-it" | "just-said" | undefined {
  const point = pointWords(say);
  if (point.length < MIN_WORDS) return undefined;
  const recent = lines.filter((l) => now - l.at <= WINDOW_MS).map((l) => ({ side: l.side, words: pointWords(l.text) }));
  const all = recent.flatMap((l) => l.words);
  if (point.some((w) => isFigure(w) && !holds(all, w))) return undefined;
  const newest = recent.findLast((l) => l.side === "them")?.words ?? [];
  for (const l of recent) {
    if (l.side !== "me") continue;
    const rest = point.filter((w) => !holds(l.words, w));
    if (rest.length <= point.length * (1 - OWN_SHARE) && !rest.some((w) => holds(newest, w))) return "you-said-it";
  }
  if (/[?؟]["'”’)]*\s*$/u.test(say)) return undefined;
  const heard = spoken ? recent.filter((l) => l.side === "them").flatMap((l) => l.words) : all;
  return point.filter((w) => holds(heard, w)).length >= point.length * CALL_SHARE ? "just-said" : undefined;
}

/** The user just said this card: its figures are all in the line, and most of its words. */
export function saidAloud(say: string, line: string): boolean {
  const point = pointWords(say);
  const words = pointWords(line);
  if (point.length < MIN_WORDS || point.some((w) => isFigure(w) && !holds(words, w))) return false;
  return point.filter((w) => holds(words, w)).length >= point.length * ALOUD_SHARE;
}
