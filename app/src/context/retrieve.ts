// Local search over background text (files the user gave). No dependency, no network, no model.
//   search          BM25 on whole words, over chunks of about 500 tokens (Ask, finished calls, the order of small files)
//   searchPassages  what a live card reads from files that are too large to send whole: short passages that keep their headings ("Client: X", "Pricing"),
//                   BM25 on words mixed with BM25 on three-letter pieces, so another form of a word or a misheard one still matches, and the question
//                   counts for more than the lines before it. It cannot match a question in one language with notes in another.
// Tokens come from Intl.Segmenter, so Hebrew, English and mixed text work. Hebrew one-letter prefixes (ה ו ב כ ל מ ש) also match the bare word.
// Only text above a score threshold comes back: a turn about something else usually returns nothing.
import { estimateTokens, RETRIEVE, truncateToTokens } from "./budget.ts";

/** A piece of text that can be found. */
export type Chunk = { id: string; text: string; source?: string; /** the headings above the text, outermost first */ path?: string[] };
/** `matched`: how many of the words of the query are in the chunk. */
export type Hit = { chunk: Chunk; score: number; matched: number };
/** Word counts for BM25, the usual ranking for word search. */
export type Bm25Index = {
  chunks: Chunk[];
  tf: Map<string, number>[]; // per chunk: term -> count
  len: number[];
  avg: number;
  df: Map<string, number>;
};

const seg = new Intl.Segmenter("und", { granularity: "word" });
const NIQQUD = /[֑-ׇ]/g;
const HEB_PREFIX = "והבכלמש";
const isHeb = (s: string) => /^[א-ת]+$/.test(s);

/** Function words that carry no topic. Used only when reading a QUERY for retrieval (it can never hide or block a card). Small on purpose. */
const STOP = new Set(
  (
    "a an the and or but if so to of in on at by for with from as is are was were be been it its this that these those i you he she we they me my your our their " +
    "do does did not no yes ok okay can will would should could have has had just about there here what when where who how why " +
    "אני אתה את הוא היא אנחנו הם הן של על עם אל מן או אם כי לא כן גם זה זו זאת אלה יש אין היה היו הוא מה מי למה איך מתי איפה כמה אבל רק עוד"
  ).split(" "),
);

/** Lower-case word tokens, plus light variants (Hebrew prefix removed, English plural "s" removed, numbers without separators). */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const t = String(text).normalize("NFKC").replace(NIQQUD, "").toLowerCase();
  for (const s of seg.segment(t)) {
    if (!s.isWordLike) continue;
    const w = s.segment;
    out.push(w);
    if (/^\d[\d.,]*\d$/.test(w)) {
      const plain = w.replace(/[.,]/g, "");
      if (plain !== w) out.push(plain);
    } else if (isHeb(w) && w.length >= 4 && HEB_PREFIX.includes(w[0])) {
      out.push(w.slice(1));
      if (w.length >= 5 && HEB_PREFIX.includes(w[1])) out.push(w.slice(2));
    } else if (/^[a-z]{4,}s$/.test(w) && !w.endsWith("ss")) out.push(w.slice(0, -1));
  }
  return out;
}

/** Cuts text into chunks of at most `chunkTokens` (estimated). Paragraphs stay whole when they can; a long paragraph is cut at sentence ends or by size. */
export function chunkText(text: string, chunkTokens: number = RETRIEVE.chunkTokens): string[] {
  const out: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = "";
  };
  const pieces: string[] = [];
  for (const para of String(text).split(/\n\s*\n/)) {
    if (estimateTokens(para) <= chunkTokens) {
      pieces.push(para);
      continue;
    }
    // sentence-ish split, then a size split for anything still too long
    for (const sent of para.split(/(?<=[.!?׃\n])\s+/)) {
      let rest = sent;
      while (estimateTokens(rest) > chunkTokens) {
        const head = truncateToTokens(rest, chunkTokens) || rest.slice(0, 100);
        pieces.push(head);
        rest = rest.slice(head.length).trimStart();
      }
      if (rest) pieces.push(rest);
    }
  }
  for (const p of pieces) {
    if (cur && estimateTokens(cur + "\n\n" + p) > chunkTokens) flush();
    cur = cur ? cur + "\n\n" + p : p;
  }
  flush();
  return out;
}

export function buildIndex(chunks: Chunk[], read: (c: Chunk) => string[] = (c) => tokenize(c.text)): Bm25Index {
  const tf: Map<string, number>[] = [];
  const len: number[] = [];
  const df = new Map<string, number>();
  for (const c of chunks) {
    const m = new Map<string, number>();
    const toks = read(c);
    for (const w of toks) m.set(w, (m.get(w) ?? 0) + 1);
    for (const w of m.keys()) df.set(w, (df.get(w) ?? 0) + 1);
    tf.push(m);
    len.push(toks.length);
  }
  const avg = len.length ? len.reduce((a, b) => a + b, 0) / len.length : 0;
  return { chunks, tf, len, avg, df };
}

const K1 = 1.2,
  B = 0.75;

/** What one query term adds to chunk `i`. */
function termScore(ix: Bm25Index, i: number, t: string): number {
  const f = ix.tf[i].get(t);
  if (!f) return 0;
  const n = ix.df.get(t) ?? 0;
  const idf = Math.log(1 + (ix.chunks.length - n + 0.5) / (n + 0.5));
  return (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * ix.len[i]) / ix.avg));
}

export type SearchOpts = { topK?: number; maxTokens?: number; minScore?: number };

/** The best chunks for a query, best first. Empty when nothing is above the threshold. */
export function search(ix: Bm25Index, query: string, o: SearchOpts = {}): Hit[] {
  const N = ix.chunks.length;
  if (!N || !ix.avg) return [];
  const topK = o.topK ?? RETRIEVE.topChunks,
    maxTokens = o.maxTokens ?? RETRIEVE.maxTokens;
  // a tiny corpus cannot reach the same absolute score: scale the threshold down
  const minScore = (o.minScore ?? RETRIEVE.minScore) * Math.min(1, Math.log(N + 2) / Math.log(12));
  const terms = [...new Set(tokenize(query))].filter((t) => !STOP.has(t) && (t.length > 1 || /\d/.test(t)) && (N < 4 || (ix.df.get(t) ?? 0) / N <= 0.5));
  if (!terms.length) return [];
  const hits: Hit[] = [];
  for (let i = 0; i < N; i++) {
    let score = 0,
      matched = 0;
    for (const t of terms) {
      const s = termScore(ix, i, t);
      if (!s) continue;
      score += s;
      matched++;
    }
    // one shared word is weak evidence when the query has several words: it must be a strong one
    const strong = score >= minScore * (terms.length >= 3 && matched < 2 ? 2 : 1);
    if (matched && strong) hits.push({ chunk: ix.chunks[i], score, matched });
  }
  hits.sort((a, b) => b.score - a.score || (a.chunk.id < b.chunk.id ? -1 : 1));
  const out: Hit[] = [];
  let left = maxTokens;
  for (const h of hits) {
    if (out.length >= topK || left < 40) break;
    const text = truncateToTokens(h.chunk.text, left);
    if (!text) break;
    left -= estimateTokens(text);
    out.push({ ...h, chunk: { ...h.chunk, text } });
  }
  return out;
}

/** Splits long background files into indexed chunks. `files` is [{source, text}]. */
export function indexFiles(files: { source?: string; text: string }[], chunkTokens: number = RETRIEVE.chunkTokens): Bm25Index {
  const chunks: Chunk[] = [];
  files.forEach((f, fi) => chunkText(f.text, chunkTokens).forEach((t, ci) => chunks.push({ id: `${fi + 1}.${ci + 1}`, text: t, source: f.source })));
  return buildIndex(chunks);
}

// ---------------------------------------------------------------- short passages with their headings
const HEADING_CHARS = 70;
/** Ends like a sentence, so it is not a heading. */
const SENTENCE_END = /[.!?…;,]$/;

/**
 * Cuts a text into passages of about `max` tokens, each with the headings it stands under. A heading is known by its form only, in any language: "# Title", a
 * short line that ends in a colon, or a short line without an end mark after an empty line. Every line of the text is in a passage or in its path.
 */
export function passages(text: string, max: number = RETRIEVE.passageTokens): { text: string; path: string[] }[] {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim());
  const out: { text: string; path: string[] }[] = [];
  // a heading of a lower or the same rank ends the ones below it. Ranks: 1-6 by "#", 7 a line that stands alone, 8 a line right above its text, 9 "Label:" inside a block
  let heads: { rank: number; text: string; used: boolean }[] = [];
  let body: string[] = [];
  const flush = () => {
    if (body.length) out.push({ text: body.join("\n"), path: heads.map((h) => h.text) });
    body = [];
  };
  const close = (rank: number) => {
    flush();
    const gone = heads.filter((h) => h.rank >= rank);
    heads = heads.filter((h) => h.rank < rank);
    // a heading with nothing under it was a line of its own
    for (const h of gone) if (!h.used) out.push({ text: h.text, path: heads.map((x) => x.text) });
  };
  const add = (line: string) => {
    if (body.length && estimateTokens([...body, line].join("\n")) > max) flush();
    body.push(line);
    for (const h of heads) h.used = true;
  };
  lines.forEach((line, i) => {
    const first = i === 0 || !lines[i - 1];
    if (!line) return heads.some((h) => h.rank === 9) ? close(9) : undefined;
    const md = /^(#{1,6})\s+(.+)$/.exec(line);
    const short = line.length <= HEADING_CHARS && !/^[-*•\d]/.test(line);
    const alone = first && !lines[i + 1];
    const rank = md ? md[1].length : !short ? 0 : line.endsWith(":") ? (first ? 8 : 9) : first && !SENTENCE_END.test(line) ? (alone ? 7 : 8) : 0;
    if (rank) {
      close(rank);
      for (const h of heads) h.used = true;
      heads.push({ rank, text: (md ? md[2] : line).replace(/\s*[:#]+$/, ""), used: false });
      return undefined;
    }
    for (const piece of estimateTokens(line) <= max ? [line] : chunkText(line, max)) add(piece);
    return undefined;
  });
  close(0);
  return out;
}

/** Three-letter pieces of a word: "invoices" and "invoice", "חבילה" and "לחבילות" share most of theirs. */
const pieces = (w: string): string[] => (w.length <= 3 ? [w] : Array.from({ length: w.length - 2 }, (_, i) => w.slice(i, i + 3)));
const words = (text: string): string[] => {
  const out: string[] = [];
  for (const s of seg.segment(String(text).normalize("NFKC").replace(NIQQUD, "").toLowerCase())) if (s.isWordLike) out.push(s.segment);
  return out;
};

/** Chosen on the tune part of data/notes-bench. A higher `min` keeps small talk clean and loses answers; the model can ignore a passage, not invent one. */
const P = {
  /** weight of the last line before the question, the one before it, the one before that */
  before: [0.3, 0.2, 0.1],
  /** least score of a passage */
  min: 2,
  /** least share of the best score */
  near: 0.3,
} as const;

export type PassageIndex = { chunks: Chunk[]; words: Bm25Index; pieces: Bm25Index };
/** The files as searchable passages. The name of the file and the headings are searched with the text. */
export function indexPassages(docs: readonly { source?: string; text: string }[], max: number = RETRIEVE.passageTokens): PassageIndex {
  const chunks: Chunk[] = docs.flatMap((d, i) =>
    passages(d.text, max).map((p, k) => ({ id: `${i + 1}.${k + 1}`, text: p.text, path: p.path, ...(d.source ? { source: d.source } : {}) })),
  );
  return indexChunks(chunks);
}
export function indexChunks(chunks: Chunk[]): PassageIndex {
  const whole = (c: Chunk) => [c.source ?? "", ...(c.path ?? []), c.text].join("\n");
  return { chunks, words: buildIndex(chunks, (c) => tokenize(whole(c))), pieces: buildIndex(chunks, (c) => words(whole(c)).flatMap(pieces)) };
}

/** The passages for a question, best first, at most `maxTokens`. `before`: the lines before it, which count for less. Empty when nothing is close enough. */
export function searchPassages(ix: PassageIndex, question: string, before: readonly string[], maxTokens: number): Hit[] {
  const N = ix.chunks.length;
  if (!N || !ix.words.avg) return [];
  const weight = new Map<string, number>();
  const put = (text: string, w: number) => {
    for (const t of words(text)) if (!STOP.has(t) && (t.length > 1 || /\d/.test(t))) weight.set(t, Math.max(weight.get(t) ?? 0, w));
  };
  put(question, 1);
  before.forEach((l, i) => put(l, P.before[before.length - i - 1] ?? 0));
  const terms = [...weight].map(([t, w]) => ({ w, forms: [...new Set(tokenize(t))], cut: pieces(t) }));
  if (!terms.length) return [];
  const hits: Hit[] = [];
  for (let i = 0; i < N; i++) {
    let score = 0,
      matched = 0;
    for (const t of terms) {
      const s = Math.max(...t.forms.map((f) => termScore(ix.words, i, f))) + t.cut.reduce((n, c) => n + termScore(ix.pieces, i, c), 0) / t.cut.length;
      if (!s) continue;
      score += s * t.w;
      matched++;
    }
    if (score >= P.min) hits.push({ chunk: ix.chunks[i], score, matched });
  }
  hits.sort((a, b) => b.score - a.score || (a.chunk.id < b.chunk.id ? -1 : 1));
  const out: Hit[] = [];
  let left = maxTokens;
  for (const h of hits) {
    if (h.score < hits[0].score * P.near) break;
    const cost = estimateTokens(passageText(h.chunk));
    if (cost > left) continue;
    left -= cost;
    out.push(h);
  }
  return out;
}
/** A passage as the model reads it: "[file 1.4 / Client: X]" and the text. */
export const passageText = (c: Chunk): string => `[${[`${c.source ?? "file"} ${c.id}`, ...(c.path ?? [])].join(" / ")}]\n${c.text}\n`;
