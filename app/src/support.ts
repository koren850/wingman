// Is a line to say backed by the user's own material, and by which line of it? The guards look at figures, dates, promises and "included". A plain claim
// ("card data never touches our servers") passes them, and the user cannot see that nothing in the notes says so. This file only labels: it never blocks a card.
//
// How it works, without a model and the same for every language:
//   1. The line to say is cut into sentences. A sentence that ends as a question, and one with almost no content words, claims nothing.
//   2. The user's material is cut into single lines. One line must hold most of the content words of the claim: words spread over ten lines prove nothing.
//      A rare word of the material counts more than one that is in every line, and a word the material does not have counts the most.
//   3. Every figure of the claim must be in that same line, and a "not" on one side only never backs the other side.
// The words that carry no content come from src/lang/ (the lists that grounding.ts uses). A paraphrase in other words is not found: so "missing" means
// "no line found", never "false".
import { contentOf, digitWords, isWithdrawnBefore, sameWord } from "./grounding.ts";
import { asciiDigits, numbersIn, signed } from "./guards.ts";
import { SOURCE_BREAK } from "./headings.ts";
import { SCALES } from "./lang/index.ts";

/** Where a text of the user comes from: typed or planned notes, a background file, a prepared card, their profile, or what they said in this call. */
export type SourceKind = "notes" | "file" | "card" | "profile" | "said";
export type Source = { kind: SourceKind; /** the name of the file or the title of the card */ name?: string; text: string };
/** What a card row carries when a line was found: where it is from, and the line itself, so the user can check the claim against it. */
export type BackedBy = { from: SourceKind; name?: string; line: string };
/** `backed`: one line of the material says it. `missing`: a claim, and no line was found. `none`: not a claim (a question, an acknowledgement), so no source is needed. */
export type Support = { verdict: "backed"; kind: SourceKind; name?: string; line: string } | { verdict: "missing" } | { verdict: "none" };

/** The share of the claim (by weight of its words) that one line of the material must hold. Measured on invented calls, see docs/DECISIONS.md. */
export const MIN_COVER = 0.7;
/** A line of two sentences is backed when the sentences that a line was found for make up this share of it. */
export const MIN_SHARE = 0.8;
/** A claim with fewer content words and figures than this says too little to look for ("Good point"). */
const MIN_TERMS = 2;

type Line = { text: string; words: string[]; figures: Set<string>; not: boolean };
const SENTENCE = /\n+|(?<=[.!?؟;…])\s+/u;
const QUESTION = /[?؟]["'”’)\]]*$/u;
/** "18 thousand" is 18000. */
const inFull = (s: string) => SCALED.reduce((t, [factor, re]) => t.replace(re, (_all, n: string) => String(Math.round(Number(n) * factor))), s);
const SCALED = SCALES.map(([factor, names]) => [factor, new RegExp(`(?<![\\d.,])(\\d+(?:\\.\\d+)?)\\s?(?:${names})(?![\\p{L}\\p{N}])`, "giu")] as const);
function readLine(raw: string): Line {
  const text = raw.replace(/\s+/g, " ").trim();
  const read = signed(inFull(digitWords(asciiDigits(text)))); // "dollars" and "$" are one
  return { text, words: [...new Set(contentOf(read).filter((w) => !/\p{Nd}/u.test(w)))], figures: new Set(numbersIn(read)), not: isWithdrawnBefore(read) };
}
const linesOf = (text: string): Line[] =>
  text
    .replaceAll(SOURCE_BREAK, "\n")
    .split(SENTENCE)
    .map(readLine)
    .filter((l) => l.text && !QUESTION.test(l.text));

/** The lines of a text, read once: the notes are the same for every card of a call. */
const read = new Map<string, Line[]>();
const MAX_READ = 500;
function cachedLines(text: string): Line[] {
  let lines = read.get(text);
  if (!lines) {
    if (read.size >= MAX_READ) read.clear();
    read.set(text, (lines = linesOf(text)));
  }
  return lines;
}

type Found = { source: Source; line: Line; score: number };
/** The best single line for one sentence of the line to say, and how much of the sentence it holds. */
function bestLine(claim: Line, material: readonly { source: Source; line: Line }[], asked: Line): Found | undefined {
  const figures = [...claim.figures];
  const has = material.map(({ line }) => [...claim.words.map((w) => line.words.some((x) => sameWord(w, x))), ...figures.map((f) => line.figures.has(f))]);
  const weight = [...claim.words, ...figures].map((w, i) => {
    const inLines = has.filter((h) => h[i]).length;
    // a word that only repeats the question is no new claim, so it counts less when the material does not have it
    const repeats = !inLines && asked.words.some((x) => sameWord(w, x)) ? 0.5 : 1;
    return repeats * Math.log(1 + (material.length + 1) / (inLines + 0.5));
  });
  const whole = weight.reduce((a, b) => a + b, 0);
  let best: Found | undefined;
  for (const [n, { source, line }] of material.entries()) {
    const missing = figures.filter((f) => !line.figures.has(f));
    // "It is three hours, not five": the five is the figure of the question, and the line has the other one
    const corrects = missing.length > 0 && missing.length < figures.length && missing.every((f) => asked.figures.has(f));
    if ((missing.length || claim.not !== line.not) && !corrects) continue;
    if (has[n]!.filter(Boolean).length < MIN_TERMS) continue;
    const score = weight.reduce((a, x, i) => a + (has[n]![i] ? x : 0), 0) / whole;
    if (!best || score > best.score) best = { source, line, score };
  }
  return best;
}

/** Looks for the line of the user's material that says what `say` says. `asked` is the question or the line that caused the card. */
export function supportOf(say: string, sources: readonly Source[], asked = "", minCover = MIN_COVER, minShare = MIN_SHARE): Support {
  const size = (l: Line) => l.words.length + l.figures.size;
  const claims = linesOf(say).filter(size); // questions are gone here
  const total = claims.reduce((a, c) => a + size(c), 0);
  if (total < MIN_TERMS) return { verdict: "none" };
  const material = sources.flatMap((source) => cachedLines(source.text).map((line) => ({ source, line })));
  const question = readLine(asked);
  const found = claims.map((c) => ({ size: size(c), hit: bestLine(c, material, question) }));
  const held = found.filter((f) => f.hit && f.hit.score >= minCover);
  const main = held.sort((a, b) => b.size - a.size)[0]?.hit;
  if (!main || held.reduce((a, f) => a + f.size, 0) < minShare * total) return { verdict: "missing" };
  return { verdict: "backed", kind: main.source.kind, ...(main.source.name ? { name: main.source.name } : {}), line: main.line.text };
}

/** Where a text of `ownSources` (engine/moments.ts) comes from. */
const KIND_OF: Record<string, SourceKind> = { background: "file", prepared: "card", profile: "profile", you: "said" };
const MAX_LINE = 160;
/** The label of a card: only for a line that was found. "Not found" is not shown: in the measurement it was wrong too often (ADR 96). */
export function backedBy(say: string, own: readonly { from: string; name?: string; text: string }[], asked = ""): BackedBy | undefined {
  const sources = own.map(({ from, name, text }): Source => ({ kind: KIND_OF[from.split(":")[0]!] ?? "notes", ...(name ? { name } : {}), text }));
  const s = supportOf(say, sources, asked);
  if (s.verdict !== "backed") return undefined;
  const line = s.line.length > MAX_LINE ? `${s.line.slice(0, MAX_LINE).trimEnd()}…` : s.line;
  return { from: s.kind, ...(s.name ? { name: s.name } : {}), line };
}
