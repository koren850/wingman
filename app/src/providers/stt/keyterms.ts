// The words the speech service is told to expect ("keyterms"): who is in the meeting, and the product and company names in its notes.
// Deepgram refuses a connection whose terms pass 500 tokens, and advises the 20 to 50 most important ones. So the list is ranked, and cut by an estimate.
// Pure: text in, terms out. Numbers, addresses and anything that looks like a secret are never picked.

/** Deepgram's limit is 500 tokens for all terms together. Measured on 31 Dec 2026: about 487 are left for the terms, and each term costs about 3 on top of its words. The budget keeps a margin. */
export const KEYTERM_TOKENS = 410;
const PER_TERM = 3;
/** At most this many words are taken from the notes of a meeting, so that the user's own list keeps its place. */
export const MAX_NOTE_TERMS = 30;

const HEBREW = /[א-ת]/;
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

// English words that start with a capital, or stand in a Hebrew sentence, without being a name.
const COMMON = new Set(
  (
    "a an and are as at be but by can do for from has have he her his how i if in is it its me my no not of ok okay on or our she so that the their them then there they this to us was we were what when " +
    "where which who why will with yes you your monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december " +
    "am pm eur usd nis ils vat tbd todo fyi asap mr mrs ms dr q a re fw note notes agenda goal goals call meeting client customer price budget next new old all any also about after before"
  ).split(" "),
);
const WORD = /[A-Za-z][A-Za-z0-9]*(?:[.&+/'’-][A-Za-z0-9]+)*[+#]*/g;

/** A key, a token or an id, not a word that people say. */
const looksSecret = (w: string) => w.length > 20 || (w.match(/\d/g)?.length ?? 0) > 2 || (w.match(/[a-z][A-Z]|\d[A-Za-z]|[A-Za-z]\d/g)?.length ?? 0) > 3;
/** HubSpot, DNS, iCount, S3: a name by its shape, wherever it stands. A long word in capitals only is a heading. */
const byShape = (w: string) => /[a-z][A-Z]|[A-Z]{2,}[a-z]|[A-Za-z]\d/.test(w) || (/^[A-Z][A-Z&]+$/.test(w) && w.length <= 5);

/**
 * Product, company and tech names in free text, the most frequent first. In a Hebrew sentence every Latin word counts: those are the words that a
 * Hebrew speaker says in English, and the ones the speech service gets wrong most. In an English line a word counts by its shape, or by a capital inside a sentence.
 */
export function namesInText(texts: readonly string[], max = MAX_NOTE_TERMS): string[] {
  const found = new Map<string, { term: string; n: number; at: number }>();
  const add = (term: string) => {
    const key = term.toLowerCase();
    const f = found.get(key);
    if (f) f.n++;
    else found.set(key, { term, n: 1, at: found.size });
  };
  for (const text of texts) {
    const clean = text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, " | ").replace(/\S+@\S+/g, " | ");
    for (const line of clean.split(/\n+|(?<=[.!?;:])\s+/)) {
      if (!/[A-Za-z]/.test(line)) continue;
      const hebrew = (line.match(/[א-ת]+/g)?.length ?? 0) >= 2; // two Hebrew words: the sentence is Hebrew, however long its English names are
      const all = [...line.matchAll(WORD)];
      // "Quarterly Business Review Notes": in a title every word has a capital, so a capital says nothing.
      const title = !hebrew && all.length > 1 && all.every((m) => /^[A-Z]/.test(m[0]));
      const first = /[\p{L}\p{N}]/u.exec(line)?.index ?? 0;
      let run: string[] = [];
      let end = -1;
      const flush = () => {
        if (run.length) add(run.slice(0, 3).join(" "));
        run = [];
      };
      for (const m of all) {
        const w = m[0].replace(/['’]s$/, "");
        const at = m.index;
        const good =
          w.length > 1 && !looksSecret(w) && !COMMON.has(w.toLowerCase()) && (hebrew || byShape(w) || (!title && at !== first && /^[A-Z][a-z]/.test(w)));
        // Names that stand next to each other are one term: "Google Analytics".
        if (!good || line.slice(end, at) !== " ") flush();
        if (good) run.push(w);
        end = at + m[0].length;
      }
      flush();
    }
  }
  return [...found.values()]
    .sort((a, b) => b.n - a.n || a.at - b.at)
    .slice(0, max)
    .map((f) => f.term);
}

/** The words of people's names: "Dana Levi" -> Dana, Levi. A one-letter word and a word without a capital or a Hebrew letter ("the CFO's office") is no name. */
export const nameParts = (names: readonly string[]): string[] =>
  names
    .flatMap((n) => n.split(/[\s,()/|]+/).map((w) => w.replace(/^[.'"]+|[.'"]+$/g, "")))
    .filter((w) => w.length > 1 && !COMMON.has(w.toLowerCase()) && (/^\p{Lu}/u.test(w) || HEBREW.test(w)));
