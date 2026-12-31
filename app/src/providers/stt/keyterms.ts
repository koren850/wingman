// How many of the words that the speech service is told to expect ("keyterms") fit in one request.
// Deepgram refuses a request whose terms pass 500 tokens, and then nothing of the list helps. So the end of a long list is left out.

/** Deepgram's limit is 500 tokens for all terms together. Measured on 31 Dec 2026: about 487 are left for the terms, and each term costs about 3 on top of its words. The budget keeps a margin. */
export const KEYTERM_TOKENS = 410;
const PER_TERM = 3;

/** Tokens of one term with its fixed cost. The tokenizer is not published, so words are estimated high: 3 Latin letters to a token (2 for capitals), 4 for 3 letters of another script. */
export function estimateTokens(term: string): number {
  let n = PER_TERM;
  for (const w of term.split(/\s+/).filter(Boolean)) {
    if (!/^[\x20-\x7e]+$/.test(w)) n += Math.ceil((Array.from(w).length * 4) / 3);
    else n += Math.ceil(w.length / (w === w.toUpperCase() ? 2 : 3));
  }
  return n;
}

/** The terms in order, without repeats (also not in another case), cut at `max` terms and at the token budget. A term too long for the rest of the budget is skipped. */
export function fitKeyterms(terms: readonly string[], max: number, budget = KEYTERM_TOKENS): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const raw of terms) {
    if (out.length >= max) break;
    const t = raw.replace(/\s+/g, " ").trim();
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    const cost = estimateTokens(t);
    if (used + cost > budget) continue;
    seen.add(key);
    used += cost;
    out.push(t);
  }
  return out;
}
