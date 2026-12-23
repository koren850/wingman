// Does a text state what a label asks for? Used by the second grading method (qa/score2.ts). The first method (qa/grade-golden.ts hasAll) looks for letters anywhere:
// "50" is found in "$500" and "five" is not "5". Here a label is read as a short sequence of numbers and words:
//  - a number matches the same number, written in digits or in words, never a part of another one; a currency or percent sign must not contradict;
//  - a word matches from its start (backup, backups), in Hebrew also behind the usual one-letter prefixes and with or without the vowel letters;
//  - the parts of one label stand together ("2 weeks" is not "2 days ... 6 weeks").
// It cannot see a negation: "not 50 percent" matches "50 percent". A person must read a sample.

type Tok = { w: string; n?: number; cur?: string };

const EN_NUM: Record<string, number> = Object.fromEntries(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty"
    .split(" ")
    .map((w, i) => [w, i] as [string, number])
    .concat("thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, (i + 3) * 10] as [string, number]))
    .concat(
      "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth"
        .split(" ")
        .map((w, i) => [w, i + 1] as [string, number])
        .filter(([w]) => w !== "second"), // a unit of time far more often than a rank
    ),
);
const HE_NUM: Record<string, number> = {
  אפס: 0,
  אחד: 1,
  אחת: 1,
  שניים: 2,
  שתיים: 2,
  שני: 2,
  שתי: 2,
  שלוש: 3,
  שלושה: 3,
  ארבע: 4,
  ארבעה: 4,
  חמש: 5,
  חמישה: 5,
  שש: 6,
  שישה: 6,
  שבע: 7,
  שבעה: 7,
  שמונה: 8,
  תשע: 9,
  תשעה: 9,
  עשר: 10,
  עשרה: 10,
  עשרים: 20,
  שלושים: 30,
  ארבעים: 40,
  חמישים: 50,
  שישים: 60,
  שבעים: 70,
  שמונים: 80,
  תשעים: 90,
  מאתיים: 200,
  אלפיים: 2000,
};
const SCALE: Record<string, number> = { hundred: 100, thousand: 1000, million: 1e6, מאה: 100, מאות: 100, אלף: 1000, אלפים: 1000, מיליון: 1e6 };
const CUR: Record<string, string> = {
  $: "$",
  dollar: "$",
  dollars: "$",
  usd: "$",
  דולר: "$",
  דולרים: "$",
  "₪": "₪",
  shekel: "₪",
  shekels: "₪",
  nis: "₪",
  ils: "₪",
  שקל: "₪",
  שקלים: "₪",
  "€": "€",
  euro: "€",
  euros: "€",
  eur: "€",
  יורו: "€",
  אירו: "€",
  "£": "£",
  pound: "£",
  pounds: "£",
  "%": "%",
  percent: "%",
  אחוז: "%",
  אחוזים: "%",
};
const HE = /[א-ת]/;

const PIECE = /\p{Nd}+(?::\p{Nd}{2}|(?:[/.-]\p{Nd}+){2,}|\/\p{Nd}+|(?:,\p{Nd}{3})+(?:\.\p{Nd}+)?|\.\p{Nd}+)?|[\p{L}\p{M}]+(?:['’"״׳][\p{L}\p{M}]+)*|[$₪€£%]/gu;

/** The numbers and words of a text. Number words are joined to one number ("two thousand five hundred" = 2500); a sign or a currency word belongs to its number. */
export function toks(text: string): Tok[] {
  const raw = [
    ...text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\u0591-\u05C7\u200E\u200F\u2066-\u2069]/g, "")
      .matchAll(PIECE),
  ].map((m) => m[0]);
  const out: Tok[] = [];
  let sign: string | undefined; // a currency sign before its number
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]!;
    const num = number(raw, i);
    if (num) {
      const tok: Tok = { w: num.w, n: num.n, ...(sign ? { cur: sign } : {}) };
      sign = undefined;
      i = num.next - 1;
      const after = CUR[raw[i + 1] ?? ""];
      if (after && !tok.cur) {
        tok.cur = after;
        i++;
      }
      out.push(tok);
      continue;
    }
    if (/^[$₪€£%]$/.test(p)) {
      sign = CUR[p];
      continue;
    }
    sign = undefined;
    out.push({ w: p.replace(/['’"״׳]/g, "") });
  }
  return out;
}
const bare = (w: string) =>
  HE.test(w) && !(w in HE_NUM) && !(w in SCALE) && /^[והבלמשכ]/.test(w) && (w.slice(1) in HE_NUM || w.slice(1) in SCALE) ? w.slice(1) : w;
/** A number that starts at raw[i]: digits (with "k" or a scale word after them) or number words. A clock time or a date stays as it is written. */
function number(raw: string[], i: number): { w: string; n?: number; next: number } | undefined {
  const p = raw[i]!;
  if (/^\p{Nd}/u.test(p)) {
    if (/[:/]/.test(p) || /[.-]\p{Nd}+[.-]/u.test(p)) return { w: p, next: i + 1 };
    let n = Number(p.replace(/,/g, ""));
    let next = i + 1;
    if (raw[next] === "k") {
      n *= 1000;
      next++;
    } else if (SCALE[raw[next] ?? ""]) n *= SCALE[raw[next++]!]!;
    return { w: String(n), n, next };
  }
  let total = 0,
    part = 0,
    j = i,
    seen = false;
  for (; j < raw.length; j++) {
    const w = seen && raw[j] === "and" && bare(raw[j + 1] ?? "") in EN_NUM ? undefined : bare(raw[j]!);
    if (w === undefined) continue;
    const v = EN_NUM[w] ?? HE_NUM[w];
    if (v !== undefined) {
      // "five six" is two numbers; "twenty five" and "two hundred six" are one
      if (seen && part % 100 !== 0 && !(part % 100 >= 20 && part % 10 === 0 && v < 10)) break;
      part += v;
      seen = true;
      continue;
    }
    const s = SCALE[w];
    if (s === undefined) break;
    if (s === 100) part = (part || 1) * 100;
    else {
      total += (part || 1) * s;
      part = 0;
    }
    seen = true;
  }
  return seen ? { w: String(total + part), n: total + part, next: j } : undefined;
}

const skeleton = (w: string) => w[0]! + w.slice(1).replace(/[וי]/g, "");
function sameWord(want: string, got: string): boolean {
  if (want === got) return true;
  if (HE.test(want)) {
    const forms = [got];
    for (let k = 1; k <= 3 && /^[והבלמשכ]+$/.test(got.slice(0, k)) && got.length - k >= 2; k++) forms.push(got.slice(k));
    return forms.some(
      (g) => g === want || (want.length >= 3 && g.startsWith(want)) || (want.length >= 4 && g.length >= 4 && skeleton(g).startsWith(skeleton(want))),
    );
  }
  return want.length >= 4 && got.startsWith(want);
}
const sameTok = (want: Tok, got: Tok, strict = false): boolean =>
  want.n !== undefined ? got.n === want.n && (!want.cur || (!strict && !got.cur) || want.cur === got.cur) : got.n === undefined && sameWord(want.w, got.w);

/** Words that may stand between two parts of one label. */
const GAP = 2;
/** `strict`: a label with a currency needs that currency ("50 pages" is not "$50"). */
export function states(text: string, label: string, have = toks(text), strict = false): boolean {
  const want = toks(label);
  if (!want.length) return true;
  const from = (wi: number, start: number, end: number): boolean => {
    if (wi === want.length) return true;
    for (let i = start; i < Math.min(end, have.length); i++) {
      if (sameTok(want[wi]!, have[i]!, strict) && from(wi + 1, i + 1, i + 2 + GAP)) return true;
      // "check out" for "checkout", "wi fi" for "wifi"
      const a = have[i]!,
        b = have[i + 1];
      if (b && a.n === undefined && b.n === undefined && want[wi]!.n === undefined && a.w + b.w === want[wi]!.w && from(wi + 1, i + 2, i + 3 + GAP))
        return true;
    }
    // "checkout" for "check out"
    if (wi + 1 < want.length && want[wi]!.n === undefined && want[wi + 1]!.n === undefined) {
      const joined = want[wi]!.w + want[wi + 1]!.w;
      for (let i = start; i < Math.min(end, have.length); i++) if (have[i]!.w === joined && from(wi + 2, i + 1, i + 2 + GAP)) return true;
    }
    return false;
  };
  return from(0, 0, have.length);
}
export const statesAll = (text: string, labels: string[] = []): boolean => {
  const have = toks(text);
  return labels.every((l) => states(text, l, have));
};

/** Figures of `text` that `source` does not hold (same number, no other currency). Small counts (up to 3, no sign) are ordinary words. */
export function unknownFigures(text: string, source: string): string[] {
  const src = toks(source);
  return toks(text)
    .filter((t) => t.n !== undefined && (t.cur || t.n > 3))
    .filter((t) => !src.some((s) => sameTok(t, s)))
    .map((t) => `${t.cur ?? ""}${t.w}`);
}
