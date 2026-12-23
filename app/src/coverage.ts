// "Support is included": a claim without a figure. The user's notes are read for what they say is included and what is not, and a "not" (or a question, or a
// "maybe") about the same thing blocks the claim, unless another line says yes and is closer to what was asked ("included in Pro, not in Basic").
//
// How `denied` works:
//   1. coverageOf reads a sentence into items: which things, and is it a yes or a no ("backup is included but not support" gives one of each).
//   2. That is done for the user's notes (ownCoverage) and for the line to say (claimed).
//   3. For each thing the line says is included, the items of the notes about the same thing are compared. A no blocks it, unless a yes is closer.
// "Included", "covered" and "free" are one claim here. Used by guards.ts (denied) and engine/moments.ts (elsewhere).
import { LANGUAGES } from "./lang/index.ts";
import type { ClaimWords } from "./lang/index.ts";
import { above, counts, hasFigure, isWithdrawnBefore, otherScope, parsedOwn, strangersIn, shared, shareWord, statementsOf, subjectOf } from "./grounding.ts";
import type { Statement } from "./grounding.ts";

/** One thing (or a few) that a sentence says is included or not. */
type Item = {
  /** The things that are included or not. */
  words: string[];
  no: boolean;
  /** Only for some: "free for yearly customers, otherwise $200". */
  onlyFor?: string[];
  /** The words before the claim ask or check: "I'll check if". */
  hedged: boolean;
  /** The part of the sentence, with the headings above it and the words of the whole sentence. */
  s: Statement;
};
/** The text on both sides of the words that matched. */
type Hit = { before: string; after: string };
const CLAIMS = LANGUAGES.map((l) => l.claims);
/** The first pattern that matches, in any language. The order of `picks` is the order of preference. */
const find = (text: string, ...picks: ((c: ClaimWords) => RegExp)[]): Hit | undefined => {
  for (const pick of picks)
    for (const c of CLAIMS) {
      const m = pick(c).exec(text);
      if (m) return { before: text.slice(0, m.index), after: text.slice(m.index + m[0].length) };
    }
  return undefined;
};

// ---------- reading what a sentence says is included
/** The patterns of a no and of a yes. In both the passive one comes first ("X is not included", then "does not include X"). */
const NO = [(c: ClaimWords) => c.excluded, (c: ClaimWords) => c.excludes];
const YES = [(c: ClaimWords) => c.covered, (c: ClaimWords) => c.includes];
/** "Support is not included" names the thing before the claim, "Not included: support" after it. "It is included in Pro" names none: the question does. */
const thingOf = (h: Hit) => subjectOf(/\p{L}/u.test(h.before) ? h.before : h.after);

/** What one sentence says is included. `top` is a statement of it with its headings: a list under "Not included:" says no without a verb. */
function coverageOf(group: readonly Statement[], top: Statement): Item[] {
  const out: Item[] = [];
  const words = [...new Set([...group.flatMap((s) => s.words), ...top.words])];
  const partly = group.some((s) => find(s.text, (c) => c.otherwise));
  const whole = { heads: top.heads, withdrawn: false };
  const add = (s: Statement, things: string[], no: boolean, before = "") =>
    void out.push({
      words: things,
      no,
      ...(!no && partly ? { onlyFor: subjectOf(group.map((x) => x.text).join(" ")).filter((w) => !things.includes(w)) } : {}),
      hedged: !!find(before, (c) => c.unsure),
      s: { ...s, ...whole, words, open: s.open || top.open, tentative: s.tentative || top.tentative },
    });
  const under = top.under ?? "";
  // the polarity that goes on over a list: "does not include support, training or migration"
  let no = find(under, ...NO) ? true : find(under, ...YES) ? false : undefined;
  const waiting: Statement[] = []; // "Support and training are not included": the verb comes last
  for (const s of group) {
    let text = s.text;
    let said = false;
    const excludes = find(text, (c) => c.excludes);
    if (excludes) {
      const things = subjectOf(excludes.after);
      if (things.length) add(s, things, (no = said = true), excludes.before);
      text = excludes.before;
    }
    const excluded = find(text, (c) => c.excluded);
    const active = excluded ? undefined : find(text, (c) => c.includes);
    const passive = excluded ?? find(text, (c) => c.covered);
    if (active && subjectOf(active.after).length) {
      add(s, subjectOf(active.after), (no = isWithdrawnBefore(active.before)), active.before);
      said = true;
    } else if (passive) {
      const never = !!excluded || isWithdrawnBefore(passive.before);
      add(s, thingOf(passive), never, passive.before);
      for (const w of waiting) add(w, subjectOf(w.text), never);
      no = /\p{L}/u.test(passive.before) ? undefined : never;
      waiting.length = 0;
      said = true;
    }
    if (said) continue;
    if (out.length && isWithdrawnBefore(text))
      add(s, subjectOf(text), (no = true)); // "backup is included but not support"
    else if (no !== undefined) add(s, subjectOf(text), no);
    else if (!hasFigure(s) && s.words.length) waiting.push(s);
  }
  return out;
}

/** Kept for as long as the statements of that version of the notes are (parsedOwn makes a new array for a new text). */
const read = new WeakMap<Statement[], Item[]>();
/** What the user's material says is included, read once for each version of it. */
function ownCoverage(own: string): Item[] {
  const mine = parsedOwn(own);
  let items = read.get(mine);
  if (!items) {
    items = [];
    for (const [i, s] of mine.entries()) if (mine[i - 1]?.group !== s.group) items.push(...coverageOf(s.group, s));
    read.set(mine, items);
  }
  return items;
}
const sentences = (text: string): Statement[][] => [...new Set(statementsOf(text).map((s) => s.group))];
const claimed = (text: string): Item[] => sentences(text).flatMap((g) => coverageOf(g, g[0]!));

// ---------- the checks of a line to say
/** The thing that `text` says is included, covered or free while the user's own material says it is not, or leaves it open. */
export function denied(text: string, own: string, asked = ""): string | undefined {
  // our notes say nothing about what their offer includes
  const claims = claimed(text).filter((c) => !c.no && !c.hedged && !c.s.asked && !find(c.s.text, (l) => l.elsewhere));
  if (!claims.length) return undefined;
  const q = statementsOf(asked);
  const askedThing = claimed(asked).flatMap((c) => c.words);
  for (const c of claims) {
    const things = c.words.length ? c.words : askedThing.length ? askedThing : subjectOf(asked);
    const all = [...new Set([...things, ...c.s.words, ...q.flatMap((s) => s.words)])];
    const names = [things, ...[...c.s.group, ...q].flatMap((s) => s.names).map((run) => subjectOf(run.join(" ")))];
    const who = strangersIn(c.s, q);
    const about = ownCoverage(own)
      .filter((o) => shareWord(things, o.words) && !otherScope(names, all, { ...o.s, names: [o.words] }, who))
      .map((o) => ({
        yes: !o.no && counts(o.s, c.s) && (!o.onlyFor || shareWord(o.onlyFor, c.s.words)),
        n: shared(all, o.s),
        up: above(all, o.s),
        cover: shared(all, o.s) / o.s.words.length,
        now: o.s.current,
        asked: o.s.asked && !o.no,
      }))
      .filter((o, _, list) => o.yes || !o.asked || !list.some((x) => x.yes)); // "Is it included? Yes, it is.": the answer counts
    const yes = about.filter((o) => o.yes);
    const closer = (a: (typeof about)[number], b: (typeof about)[number]) => a.n - b.n || a.up - b.up || Number(a.now) - Number(b.now) || a.cover - b.cover;
    if (about.some((o) => !o.yes && !yes.some((y) => closer(y, o) > 0))) return things.join(" ");
  }
  return undefined;
}

/** "Cloudflare", "WordPress": a capital inside a sentence or inside the word, or a Latin name in Hebrew. "SSL" is a thing, not a name. */
const NAME = /(?<=[\p{L}\p{N}]\s+)\p{Lu}\p{Ll}[\p{L}\p{N}]*|(?<!\p{L})\p{Lu}\p{Ll}+\p{Lu}\p{L}*|(?<=[א-ת][^A-Za-z]*)[A-Z][a-z]\w*/gu;
/**
 * Is a claim that something is included or free about someone else's offer ("their plan includes it", "SSL is included with Cloudflare", "WordPress is free")?
 * The user's notes say nothing about those, and need not.
 */
export function elsewhere(text: string, own: string, asked = ""): boolean {
  if (find(text, (c) => c.elsewhere)) return true;
  const known = parsedOwn(own).flatMap((s) => s.words);
  return [text, asked].some((t) =>
    claimed(t).some((c) => {
      const names = [...c.s.text.matchAll(NAME)].flatMap((m) => subjectOf(m[0])).filter((n) => !shareWord([n], known));
      const other = names.filter((n) => !shareWord([n], c.words));
      return other.length > 0 || (names.length > 0 && c.words.every((w) => names.includes(w)) && !!find(c.s.text, (l) => l.free));
    }),
  );
}
