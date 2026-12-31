// Card guards: AI text may never state prices, dates/deadlines or promises.
// Used by run.ts (reflex answers) and assist.ts (guardMe). A hit replaces the AI text with the stall line.
// Patterns are deliberately broad (a false hit only costs a stall line; a missed price or promise would be spoken to a client).
// Note: JS \b is ASCII-only, so Hebrew patterns use explicit lookaheads/lookbehinds on [א-ת] instead.
//
// What the rule families cover (the patterns are mostly Hebrew and English, with English glosses here):
//   PRICE    any money figure or price statement: ₪ / $ / € amounts, "300 לשעה" (300 per hour), "חמש מאות שקל" (five hundred shekels),
//            "5K a month", "אלף" (a thousand), "עולה / מחיר / תעריף" (costs / price / rate) + number, "בחינם / הנחה" (free / discount), "20% off"
//   DATE     any date or deadline: month names (נובמבר), "יום שני" (Monday), "מחר" (tomorrow), "בעוד שלושה ימים" (in three days), "תוך שעה" (within an hour),
//            clock times (14:30), 5/11 and 12.5.2026, holidays (פסח), years 2020-2049, "next week", "by Friday", "ASAP"
//   PROMISE  first-person promises and certainty: "אני מבטיח" (I promise), "אחריות מלאה" (full guarantee), "בוודאות" (for sure), "אל תדאג" (do not worry),
//            "I guarantee", "100%", "no risk", "rest assured", "I'll make sure". Hedges such as "לא מבטיח" (I do not promise) pass
//   SALARY / SALARY_FIGURE / CLAIMABLE   practice-mode only: no salary figure ("25k", "שלושים אלף") and no tool the user's own profile does not name

import { escapeRe } from "./text-util.ts";
import { contradicted, digitWords, isPast, samePromise, sameSubject, statesDay, unbacked } from "./grounding.ts";
import { denied } from "./coverage.ts";
import { LANGUAGES, ISO_CODES, CURRENCY_NAMES, PERCENT_NAMES, SCALES, SHARED_PRICE, SHARED_DATE, CLAIMABLE } from "./lang/index.ts";

// The patterns live in src/lang/ (he.ts, en.ts, shared.ts). Order inside a family does not matter: only the family name is reported.
const PRICE = [...SHARED_PRICE, ...LANGUAGES.flatMap((l) => l.guards.price)];
const DATE = [...SHARED_DATE, ...LANGUAGES.flatMap((l) => l.guards.date)];
const PROMISE = LANGUAGES.flatMap((l) => l.guards.promise);

/** `rule`: what was hit ("price", "date", "promise", "number", ...). Set only when `ok` is false. */
export type GuardResult = { ok: boolean; rule?: string };

const DID = LANGUAGES.map((l) => l.guards.did);
/** "I checked: the certificate expired" when nobody did: a line to say may tell what the user did only when the user's own words or notes tell it. */
export function guardDid(text: string, mine: string): GuardResult {
  const said = DID.map((r) => r.exec(text)?.[0]).find(Boolean);
  const told = DID.flatMap((r) => [...mine.matchAll(new RegExp(r.source, `${r.flags}g`))].map((m) => m[0]));
  return said && !told.some((x) => sameDeed(x, said)) ? { ok: false, rule: "not-done" } : { ok: true };
}
/** The same verb, whoever did it with the user: "I have checked" and "we checked". */
const sameDeed = (a: string, b: string) => a.toLowerCase().split(/\s+/).at(-1) === b.toLowerCase().split(/\s+/).at(-1);

/** Promises only (a promise is never allowed, even where a price or a date is: guardMe checks this first). */
export function guardPromise(text: string): GuardResult {
  for (const r of PROMISE) if (r.test(text)) return { ok: false, rule: "promise" };
  return { ok: true };
}

/** Full check, in order price, date, promise. Returns the first rule that hit ("price" | "date" | "promise"). */
export function guard(text: string): GuardResult {
  for (const r of PRICE) if (r.test(text)) return { ok: false, rule: "price" };
  for (const r of DATE) if (r.test(text)) return { ok: false, rule: "date" };
  for (const r of PROMISE) if (r.test(text)) return { ok: false, rule: "promise" };
  return { ok: true };
}

/** Interview answers: technical talk about costs, rates, dates and durations is the candidate's own content there ("$0.10 per million
 *  tokens", "2,100 tasks in 4 days"). Only a salary figure is blocked: salary comes from the prepared card, never from the model. */
const SALARY = new RegExp(LANGUAGES.map((l) => l.guards.salaryWords.source).join("|"), "i");
const SALARY_FIGURE = LANGUAGES.flatMap((l) => l.guards.salaryFigure);
const termRe = (w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w)}(?![\\p{L}\\p{N}])`, "u"); // case-sensitive: "go over it" is not Go
/** The first claimable term in `text` that `allowed` does not contain, or undefined. */
export function unclaimedTerm(text: string, allowed: string): string | undefined {
  return CLAIMABLE.find((w) => termRe(w).test(text) && !termRe(w).test(allowed));
}
/** The looser guard of practice mode: only a salary figure, and a skill the user never claimed (when `allowed` is given). */
export function guardInterview(text: string, allowed?: string): GuardResult {
  if (/\d/.test(text) && SALARY.test(text)) return { ok: false, rule: "price" };
  if (SALARY_FIGURE.some((r) => r.test(text))) return { ok: false, rule: "price" };
  if (allowed !== undefined && unclaimedTerm(text, allowed)) return { ok: false, rule: "unclaimed" };
  return { ok: true };
}

/** Strip anything that is not plain text (cards are text only). Keep bidi isolates/marks so mixed Hebrew/English lines still render right. */
export function sanitize(text: string): string {
  return text
    .replace(/[‪-‮]/g, "") // embeddings/overrides out; isolates (2066-2069) and LRM/RLM stay
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(/[*_#`>]+/g, "")
    .trim();
}

// ---------- digit-based over-promise guard (language neutral) ----------
// The word lists above need one file per language. A figure does not: whatever the language of the card, a number the call never said
// (a price, a count, a percent, a day) is a promise the user did not make. These helpers only look at digits and currency/percent signs.
const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0xff10]; // ASCII, Arabic-Indic, Persian, Devanagari, fullwidth
/** Any Unicode decimal digit to ASCII, so "٤٥" and "45" compare equal. */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (ch) => {
    const c = ch.codePointAt(0)!;
    const z = ZEROS.find((b) => c >= b && c < b + 10);
    return z === undefined ? ch : String(c - z);
  });
}
// "5\u00a0000", "1'500": thousands grouped by a narrow or no-break space or an apostrophe. A plain space groups only next to a currency ("5 000 €"), so
// two separate numbers are never merged.
const AMOUNT = "\\p{Nd}{1,3}(?: \\p{Nd}{3})+(?!\\p{Nd})";
const GROUPED = /(?<![\p{Nd}.,])\p{Nd}{1,3}(?:[\u00a0\u2009\u202f'’]\p{Nd}{3})+(?!\p{Nd})/gu;
const SPACED_MONEY = new RegExp(
  `(?<=(?:\\p{Sc}|${ISO_CODES})\\s?)${AMOUNT}|(?<![\\p{Nd}.,])${AMOUNT}(?=\\s?(?:\\p{Sc}|${ISO_CODES}|euros?|dollars?|pounds?))`,
  "gu",
);
/** The same text with grouped thousands written as one number. */
export function ungroup(text: string): string {
  const join = (m: string) => m.replace(/[^\p{Nd}]/gu, "");
  return text.replace(GROUPED, join).replace(SPACED_MONEY, join);
}
/** The numbers in a text as plain strings: "1,500" and "1.500" and "1500" are "1500" when the separator groups three digits; "4.5" stays "4.5". */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of asciiDigits(ungroup(text)).matchAll(/\d+(?:[.,]\d+)*/g)) {
    let n = m[0];
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(n)) n = n.replace(/[.,]/g, "");
    else if (n.includes(".") && n.includes(",")) {
      // Both signs ("12,345.67" or "12.345,67"): the last one is the decimal point, the other one groups thousands.
      const dec = Math.max(n.lastIndexOf("."), n.lastIndexOf(","));
      n = n.slice(0, dec).replace(/[.,]/g, "") + "." + n.slice(dec + 1);
    } else n = n.replace(",", ".");
    out.push(n.replace(/^0+(?=\d)/, ""));
  }
  return out;
}
/** A figure with a currency sign or a percent sign next to it: a price or a rate, in any language. */
export const FIGURE = /[\p{Sc}]\s?\d|\d\s?[\p{Sc}]|\d\s?[%％٪]/u;
/** Numbers in `text` that `allowed` (what was said in the call, the memory, the prepared cards) does not contain. One-digit numbers are not counted (a step number, "2 options"). */
export function unsupportedNumbers(text: string, allowed: string): string[] {
  const have = new Set(numbersIn(allowed));
  return [...new Set(numbersIn(text))].filter((n) => (n.length >= 2 || n.includes(".")) && !have.has(n));
}
/** Digit guard for model text: a figure sign, or a number the context never had, is not allowed. Rule "number". */
export function guardDigits(text: string, allowed: string): GuardResult {
  const nums = unsupportedNumbers(text, allowed);
  if (nums.length) return { ok: false, rule: "number" };
  if (FIGURE.test(text) && !FIGURE.test(allowed)) return { ok: false, rule: "number" };
  return { ok: true };
}

// ---------- figures the user's own material states ----------
// A price, a date or a promise in a card is allowed when the user's own text (notes, brief, background, prepared cards, their own words in this call) holds the
// exact same text. The check works on what each pattern matched, so it is the same for every language that has patterns. Nothing the other side said is passed in.
const squash = (s: string): string =>
  asciiDigits(s)
    .toLowerCase()
    .replace(/[‎‏‪-‮⁦-⁩]/g, "")
    .replace(/(?<=\d)[,.](?=\d{3}(?!\d))/g, "")
    .replace(/[\s ]+/g, " ")
    .trim();
const NAMED = CURRENCY_NAMES.map(([sign, names]) => ({
  sign,
  after: new RegExp(`(?<![\\p{Sc}\\p{Nd}.,])(\\p{Nd}[\\p{Nd}.,]*)\\s?(?:${names})(?![\\p{L}])`, "giu"),
  before: new RegExp(`(?<![\\p{L}])(?:${names})\\s?(?=\\p{Nd})`, "giu"),
}));
/** "1200 ש"ח", "USD 50" and "50 dollars" with the sign of the currency, so the same amount in other words is the same amount. Another currency stays another. */
export const signed = (s: string): string =>
  NAMED.reduce((t, n) => t.replace(n.after, (_m, amount: string) => `${amount} ${n.sign}`).replace(n.before, () => n.sign), s);
const SCALED = SCALES.map(([factor, names]) => ({
  factor,
  amount: new RegExp(
    `(?<=\\p{Sc}\\s?)(\\p{Nd}+(?:[.,]\\p{Nd}+)?)\\s?(?:${names})(?![\\p{L}\\p{N}])|(?<![\\p{Nd}.,])(\\p{Nd}+(?:[.,]\\p{Nd}+)?)\\s?(?:${names})(?=\\s?\\p{Sc})`,
    "giu",
  ),
}));
/** "$18K" is $18000 and "$1.5M" $1500000, so "$18" is another price. Only with a currency sign: "18k" alone can count anything. */
const inFull = (s: string): string =>
  SCALED.reduce(
    (t, { factor, amount }) =>
      t.replace(amount, (all, a?: string, b?: string) => {
        const n = (a ?? b)!;
        return /[.,]\p{Nd}{3}$/u.test(n) ? all : String(Math.round(Number(asciiDigits(n).replace(",", ".")) * factor));
      }),
    s,
  );
/**
 * "3,000-5,000 ₪" with the sign at both ends. "iPhone 14-2,800 ₪" is a name and its price: the first number is much smaller.
 * With spaces around the dash only right after a colon ("Logo: 400 - 900 ₪"): in "Room 204 - 540 ₪" the first number belongs to the name.
 */
const rangeSigns = (s: string): string =>
  s.replace(
    /(?:(?<![\p{Nd}\p{Sc}.,/-]|\p{Sc}\s)(\p{Nd}[\p{Nd}.,]+)([-–])|(?<=:\s?)(\p{Nd}[\p{Nd}.,]{1,15})(\s[-–]\s))(?=(\p{Nd}[\p{Nd}.,]*)\s?(\p{Sc}))/gu,
    (all, a: string | undefined, tight: string, b: string, spaced: string, high: string, sign: string) => {
      const [low, dash] = a === undefined ? [b, spaced] : [a, tight];
      const [x, y] = [low, high].map((n) => Number(numbersIn(n)[0])) as [number, number];
      return x < y && y <= 10 * x ? `${sign}${low}${dash}` : all;
    },
  );
/** "5000 €" and "€5000" are one amount: every sign written before its number. On squashed text. */
const signFirst = (s: string): string => s.replace(/(\p{Sc}) (?=\d)/gu, "$1").replace(/(?<![\d.\p{Sc}])(\d+(?:\.\d+)?) ?(\p{Sc})(?!\s?\d)/gu, "$2$1");
/** `needle` is in `hay` and not inside a longer number ("$45" is not in "$450"). Both squashed. */
function holds(hay: string, needle: string): boolean {
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    const before = hay[i - 1] ?? "";
    const after = hay[i + needle.length] ?? "";
    if (/\d/.test(needle[0]!) && /[\d.]/.test(before)) continue;
    if (/\d/.test(needle[needle.length - 1]!) && /\d/.test(after)) continue;
    return true;
  }
  return false;
}
/** The match widened to the whole number it cuts: "$4" in "$45.50" is "$45.50". */
function widen(text: string, start: number, end: number): string {
  let a = start;
  let b = end;
  const digit = (i: number) => /\p{Nd}/u.test(text[i] ?? "");
  if (digit(b - 1)) while (digit(b) || (/[.,]/.test(text[b] ?? "") && digit(b + 1))) b++;
  if (digit(a)) while (digit(a - 1) || (/[.,]/.test(text[a - 1] ?? "") && digit(a - 2))) a--;
  return text.slice(a, b);
}
const FIGURE_TOKEN = /(?:\p{Sc}\s?)?\p{Nd}[\p{Nd}.,]*(?:\s?[\p{Sc}%％٪])?/gu;
const PERCENT = /\p{Nd}\s?[%％٪]/u;
const PERCENT_WORD = new RegExp(`(\\p{Nd})\\s?(?:${PERCENT_NAMES})(?!\\p{L})`, "giu");
const percentSigns = (s: string): string => s.replace(PERCENT_WORD, "$1%");
const UNITS = LANGUAGES.flatMap((l) => Object.values(l.claims.units));
/**
 * "The basic plan is 640 a month" for a note with "640 ₪": a price without its sign gets the sign, so its subject and unit are checked as well. Only for exactly
 * an amount that the notes or the question write with a sign. In price words ("costs 640") the sign of the notes always counts. A number that only ends the
 * line or stands before a unit ("about 40 a month") can be a count: it stays bare when the notes also use it as a plain number.
 */
function withSign(text: string, own: string, asked: string): string {
  const [mine, theirs] = [own, asked].map((s) => signFirst(squash(s))) as [string, string];
  const signOf = (n: string, s: string) => [...s.matchAll(/(\p{Sc})(\d+(?:\.\d+)?)/gu)].find((m) => m[2] === n)?.[1];
  const plain = new Set([...mine.matchAll(/(?<![\d.\p{Sc}])\d+(?:\.\d+)?(?![\d%])/gu)].map((m) => m[0]));
  const prices = PRICE.flatMap((r) => [...text.matchAll(new RegExp(r.source, r.flags.replace(/[gy]/g, "") + "g"))]);
  return text.replace(/(?<![\p{Nd}.,]|\p{Sc}\s?)\p{Nd}[\p{Nd}.,]*\p{Nd}(?!\p{Nd}|\s?[\p{Sc}%％٪])/gu, (n, at: number) => {
    const key = squash(n);
    const end = at + n.length;
    const rest = text.slice(end);
    const inPrice = prices.some((m) => m.index < end && m.index + m[0].length > at);
    const alone = !/[\p{L}:/-]$/u.test(text.slice(0, at)) && (/^\s*(?:[.,;!?\n]|$)/u.test(rest) || UNITS.some((re) => (rest.match(re)?.index ?? 9) <= 1));
    const sign = (inPrice || (alone && !plain.has(key)) ? signOf(key, mine) : undefined) ?? (alone && !plain.has(key) ? signOf(key, theirs) : undefined);
    return sign ? sign + n : n;
  });
}
/**
 * The line without the days and periods that commit to nothing. A time word passes only when the question named it, and only in a part of the line that
 *   - says the speaker does not know ("I do not know yet who prepares the Wednesday slides"),
 *   - asks back for a detail ("Which weeks in August?"), or
 *   - tells about the past in the running period ("Uptime this year was 99.95 percent").
 * "Yes, Friday works" keeps its day and is checked. Prices, promises and every number are always checked.
 */
export function withoutAskedTimes(text: string, asked: string): string {
  if (!asked) return text;
  const heard = squash(asked);
  // parts end at a sentence end, a comma, a colon or a dash: "I am not sure, Friday then" is two parts. A separator between digits belongs to a number.
  return text.replace(/(?:[^.,;:!?\n–—]|(?<=\p{Nd})[.,:](?=\p{Nd}))+[?]?/gu, (part) => {
    const s = part.trim();
    const some = (pick: (g: (typeof LANGUAGES)[number]["guards"]) => RegExp) => LANGUAGES.some((l) => pick(l.guards).test(s));
    if (some((g) => g.ahead)) return part; // "I do not know a reason Friday would slip" says yes
    const idle = some((g) => g.unknown) || (s.endsWith("?") && some((g) => g.asksBack));
    const past = !idle && isPast(s);
    if (!idle && !past) return part;
    const list = idle ? DATE : LANGUAGES.map((l) => l.guards.period);
    return list.reduce(
      (t, r) =>
        t.replace(new RegExp(r.source, r.flags.replace(/[gy]/g, "") + "g"), (hit) =>
          // only what the guard reads as a date: Hebrew "this year" is none, and the line is then checked as before
          holds(heard, squash(hit)) && DATE.some((d) => d.test(hit)) ? " " : hit,
        ),
      part,
    );
  });
}
/**
 * "3 hours, not 5" without its denied end, when the question gave that figure or day. To deny what the other side just said claims nothing; what is left (the 3 hours) is
 * checked as always. Only a bare figure or day at the end of a sentence, after a comma, and only when the rest still gives a figure or a day of its own.
 */
export function withoutDenied(text: string, asked: string): string {
  if (!asked) return text;
  const heard = squash(digitWords(asked));
  return text.replace(DENIED, (all, thing: string, at: number) => {
    const sq = squash(digitWords(thing));
    const before = digitWords(
      text
        .slice(0, at)
        .split(/[.!?]\s/)
        .at(-1)!,
    );
    const bare = !sq.replace(/[\p{Nd}.,\s\p{Sc}%"״]+/gu, "") || DATE.some((r) => r.exec(thing)?.[0].trim() === thing.trim());
    return bare && holds(heard, sq) && (/\p{Nd}/u.test(before) || DATE.some((r) => r.test(before))) ? "" : all;
  });
}
const DENIED = /,\s*(?:not|לא)\s+([^.,;:!?]*(?:\p{Nd}[.,]\p{Nd}+)*[^.,;:!?]*)(?=[.!?]|$)/gu;
/** Like `guard`, but a hit passes when the user's own text holds the matched text. A hit with digits: the same text, or (with a currency or percent sign) every figure of it with its sign. A hit with words only: two words or more, or a part of a hit that passed (so "tomorrow" alone never passes). Every number in `text` must also be in `own`. A near miss ($45 for a note with $49) still fails. */
export function guardGrounded(said: string, mine: string, asked = ""): GuardResult {
  const read = (s: string) => rangeSigns(inFull(signed(ungroup(s))));
  const own = read(mine);
  const line = withoutDenied(said, asked);
  const timeless = withoutAskedTimes(line, asked);
  const text = withSign(read(timeless), own, read(asked));
  const first = guard(text);
  // The day that was taken out no longer stops the line, so its figures are looked at here: "Uptime this year was 98.5 percent" for a note with 99.95
  if (timeless !== line && unsupportedNumbers(text, own).length) return { ok: false, rule: "number" };
  // "Yes, we can do 20%" to a question about a price or a discount: the line itself has no price word
  if (first.ok && PERCENT.test(percentSigns(text)) && PRICE.some((r) => r.test(asked)) && unbacked(percentSigns(text), percentSigns(own), asked))
    return { ok: false, rule: "price" };
  // "Support is included" where the notes say it is not: no figure and no price word, so it is looked at for every line
  if (denied(text, own, asked)) return { ok: false, rule: "uncovered" };
  if (first.ok) return contradicted(text, own, asked) ? { ok: false, rule: "number" } : first;
  const ownSq = squash(own);
  const families: [string, RegExp[]][] = [
    ["price", PRICE],
    ["date", DATE],
    ["promise", PROMISE],
  ];
  const hits: { rule: string; start: number; end: number; sq: string }[] = [];
  for (const [rule, list] of families)
    for (const r of list) {
      const re = new RegExp(r.source, r.flags.replace(/[gy]/g, "") + "g");
      for (const m of text.matchAll(re)) {
        const start = m.index ?? 0;
        const wide = widen(text, start, start + m[0].length);
        const end = Math.max(start + m[0].length, text.indexOf(wide, Math.max(0, start - wide.length)) + wide.length);
        hits.push({ rule, start, end, sq: squash(wide) });
      }
    }
  if (!ownSq) return { ok: false, rule: first.rule };
  const grounded = (h: (typeof hits)[number]): boolean => {
    // the same day in other words, or a weekday or month on its own ("Delivery: Friday"): `unbacked` below asks whether it is the day of this thing
    if (h.rule === "date" && statesDay(h.sq, own)) return true;
    if (h.sq.length < 3) return false;
    if (/\d/.test(h.sq)) {
      if (holds(ownSq, h.sq) || holds(signFirst(ownSq), signFirst(h.sq))) return true;
      if (!/[\p{Sc}%]/u.test(h.sq)) return false;
      const tokens = [...signFirst(h.sq).matchAll(FIGURE_TOKEN)].map((t) => t[0]);
      return tokens.length > 0 && tokens.every((t) => /[\p{Sc}%]/u.test(t) && holds(signFirst(ownSq), t));
    }
    if (h.sq.split(" ").filter(Boolean).length < 2 || !holds(ownSq, h.sq)) return false;
    if (h.rule === "promise") return samePromise(h.sq, text, own, asked, squash);
    return h.rule !== "price" || sameSubject(h.sq, text, own, squash);
  };
  const ok = hits.map(grounded);
  for (const [i, h] of hits.entries()) {
    if (ok[i]) continue;
    const inside = !/\d/.test(h.sq) && hits.some((o, j) => ok[j] && o.start <= h.start && o.end >= h.end && o !== h);
    // "It costs 1200" inside "it costs 1200 ₪": the price with its currency is backed, and the verb adds no figure.
    const from = h.start + text.slice(h.start, h.end).search(/\p{Nd}/u);
    const to = h.start + text.slice(h.start, h.end).search(/\p{Nd}\P{Nd}*$/u) + 1;
    const priced = h.rule === "price" && /\d/.test(h.sq) && hits.some((o, j) => ok[j] && o.rule === "price" && o.start <= from && o.end >= to);
    if (!inside && !priced) return { ok: false, rule: h.rule };
  }
  // the day and month of a date that is backed are not looked for one by one ("15/3/2027" for the note "15.3.2027"); its year is
  const blank = (date: string) => date.replace(/(?<!\p{Nd})\p{Nd}{1,2}(?!\p{Nd})/gu, (n) => " ".repeat(n.length));
  const undated = hits.reduce((t, h, i) => (ok[i] && h.rule === "date" ? t.slice(0, h.start) + blank(t.slice(h.start, h.end)) + t.slice(h.end) : t), text);
  const years = [...own.matchAll(/(?<=\p{Nd}\.)20\p{Nd}{2}(?!\p{Nd})/gu)].map((m) => m[0]); // "15.3.2027" is read as one number
  if (unsupportedNumbers(undated, `${own} ${years.join(" ")}`).length) return { ok: false, rule: first.rule };
  // The words are there. Now: are they said about the same thing, and do they still count? (grounding.ts)
  const bad = unbacked(text, own, asked);
  if (bad) return { ok: false, rule: bad.family === "dates" ? "date" : "price" };
  return contradicted(text, own, asked) ? { ok: false, rule: "number" } : { ok: true };
}
