// The single exit for every card (cards.jsonl and the answer window): sanitizing, quiet mode, the per-minute cap, and the latency rows written per question.
import { matchBankFor } from "../bank.ts";
import { isClearQuestion } from "../detector.ts";
import { sanitize } from "../guards.ts";
import { st, callKind } from "./state.ts";
import { isStopping } from "./phase.ts";
import { log, tipGate, S, bank, interview, PROMPT_V, schedCfg } from "./boot.ts";
import {
  capDecision,
  CardScheduler,
  CheckBook,
  kindOfBadge,
  KIND_OF_TAG,
  placementOf,
  type CardV2Extra,
  type CardRow,
  type OfferMeta,
  type Offered,
} from "./cards-v2.ts";
import { clearHero, type Decision, type ScheduledMoment } from "../moments/scheduler.ts";
import { saidAloud } from "../moments/said.ts";
import { capSize, capTail } from "./capped.ts";
import { TUNING } from "../tuning.ts";

/** Card kinds. "info"/"warn"/"tip" are system cards; "me" is an answer for the user's own question. */
type Badge = "bank" | "ai" | "stall" | "info" | "warn" | "tip" | "me" | "careful" | "fix";
/** One row of cards.jsonl as the answer window sees it. Same id = update of that card; withdraw = remove it; clear (health only) = remove the bar. */
export type Card = {
  tipType?: string;
  id: string;
  turnId: string;
  badge: Badge;
  question: string;
  say: string;
  facts: string[];
  dim?: boolean;
  at: number;
  health?: boolean;
  level?: "red" | "amber" | "info";
  clear?: boolean;
  withdraw?: boolean;
  forMe?: boolean;
  asked?: boolean; // the user asked for this card (ask key, typed ask, recap): quiet mode does not hide it
  source?: "calc" | "ai"; // badge "me": an answer for the user (their own question). source "calc" on an "ai" card: local arithmetic, no model
  done?: boolean; // the model finished writing this answer (the answer window stops showing "Writing…")
  priority?: boolean; // "don't commit yet" bank cards (stall-price, stall-guarantee…): never hidden by the per-minute cap
  scheduled?: boolean; // v2: the scheduler (rank, per-minute cap, topic lifetime) already decided to show this card, so the old cap does not count it again
} & CardV2Extra;
/** How long the answer window may show "Looking..." when nothing ends it. */
const LOOKING_MS = 45_000;
let looking = false;
/** The "Looking..." state of the answer window: on as soon as an ask is taken, off with the first card that answers it. */
export function askLooking(on: boolean) {
  if (on === looking && !on) return;
  looking = on;
  log.write("cards", { type: "ask", on, ...(on ? { looking: true, until: Date.now() + LOOKING_MS } : {}), at: Date.now() });
}
/** Writes a side card (fact, note, reminder, client proposal) that is not tied to a question. */
export function emitSide(row: Record<string, unknown>) {
  // Quiet mode: "cards are kept but not shown". Fact, note and reminder cards are kept and flagged like every other card; only system cards (info: the client proposal) show.
  const quiet = st.call.quiet && row.badge !== "info";
  log.write("cards", { type: "card", turnId: "side", question: "", at: Date.now(), ...row, ...(quiet ? { hidden: true, hiddenReason: "quiet" } : {}) });
}
/** Model that answers a turn (set when the request goes out, updated when the fallback takes over). Model cards log it with the prompt id. */
const turnModel = new Map<string, string>();
export const noteModel = (turnId: string, model: string) => {
  turnModel.set(turnId, model);
  capSize(turnModel);
};
const decided = new Map<string, { hidden: boolean; reason?: string }>(); // card id -> was it hidden from the overlay (a card keeps its first decision when it is updated, so it never flips)
/** Answers (a prepared card or a model answer) that the user can see, with the time each one appeared. A withdrawn card leaves.
 *  A prepared "I will come back to you" card (`priority`) only buys time: it is not here, so the observer may still find the real answer. */
const onScreen = new Map<string, number>();
/** An answer appeared at or after `at` and is still there. A stall line, a check or a note is not an answer. */
export const answerSince = (at: number): boolean => [...onScreen.values()].some((t) => t >= at);
let shownTimes: { id: string; t: number }[] = [];
/** The answers and prompts on the screen, newest version, until the user says them; and the ids that closed that way with the user's line, so a late update brings a card back only when it says more. */
const sayable = new Map<string, Card>();
const answered = new Map<string, string>();
/** The single exit for every card. Sanitizes text, decides hidden (quiet mode, or the per-minute cap unless priority), appends to cards.jsonl
 *  (hidden cards are logged too, flagged) and prints to the terminal. Health/info/tip cards are never hidden or counted. */
// "Important cards only" (cards.focus): 2 cards per 2 minutes, and only for clear questions. The detector's weaker cues ("head": a
// question word at the start, over half of all detections in a real call, mostly statements) do not count; price/date cards and cards about
// what the user said are not affected.
const capMax = () => (interview ? 99 : S.cards.focus ? Math.min(2, S.cards.maxPerMinute) : S.cards.maxPerMinute); // an interview: every question gets its card
const capWindow = () => (S.cards.focus && !interview ? 120_000 : TUNING.cardWindowMs);
/** Is this line worth a card in "Important cards only" mode? A clear question, or a price, date or promise. */
export function focusWorthy(text: string, reason: string): boolean {
  return isClearQuestion(text, reason) || !!matchBankFor(text, bank)?.card.id.startsWith("stall-");
}
/** What became of a row: the id it was written under (a check may merge into an open one) and whether the user can see it. */
export type Emitted = { id: string; visible: boolean };
/** The one exit for cards: decides if a card may show (cap, quiet mode, open checks), then writes the row that the answer window reads. */
export function emitCard(c: Card): Emitted {
  // After Stop only rows that take something away may still go out: a late answer must not appear while the call is being saved.
  if (isStopping() && !c.withdraw && !c.clear) return { id: c.id, visible: false };
  const line = answered.get(c.id);
  if (line !== undefined && !c.withdraw && !c.closes && saidAloud(c.say, line)) return { id: c.id, visible: false };
  // Checks: at most 3 open, one card per ref, closing rows for the oldest. The closing rows go out first.
  const adm = checkBook.admit(c, Date.now());
  if (adm.merged) log.write("events", { type: "check.merged", id: c.id, into: adm.merged, ref: c.ref });
  for (const x of adm.closes) emitCard(x);
  c = adm.row;
  c.say = sanitize(c.say);
  c.facts = c.facts.map(sanitize);
  const special = (c.health || c.badge === "info" || c.badge === "tip") && !c.scheduled; // a scheduled v2 prompt/fact row uses these badges for old readers but is a real card: quiet mode hides it
  const forMe = c.badge === "me"; // answers to the user's own questions: hidden in quiet mode unless asked for, but never counted against (or hidden by) the per-minute cap of cards for the other side
  let hidden = false,
    reason: string | undefined;
  if (c.withdraw) shownTimes = shownTimes.filter((s) => s.id !== c.id);
  if (!special) {
    const prev = decided.get(c.id);
    if (prev) {
      hidden = prev.hidden;
      reason = prev.reason;
    } else {
      const now = Date.now();
      shownTimes = shownTimes.filter((s) => now - s.t < Math.max(TUNING.cardWindowMs, capWindow()));
      const cap = capDecision({
        now,
        quiet: st.call.quiet,
        special: false,
        forMe,
        asked: c.asked,
        badge: c.badge,
        kind: c.kind ?? kindOfBadge(c.badge),
        priority: c.priority,
        scheduled: c.scheduled || c.kind !== undefined, // v2 rows come from the scheduler, which has its own limit
        capMax: capMax(),
        capWindowMs: capWindow(),
        shown: shownTimes,
      });
      hidden = cap.hidden;
      reason = cap.reason;
      if (cap.counted) shownTimes.push({ id: c.id, t: now });
      decided.set(c.id, { hidden, reason });
      capSize(decided);
    }
  }
  const model = !special && c.source !== "calc" ? turnModel.get(c.turnId) : undefined;
  log.write("cards", {
    type: "card",
    ...c,
    ...(model ? { model, prompt: PROMPT_V } : {}),
    ...(hidden ? { hidden: true, hiddenReason: reason } : {}),
  });
  const out: Emitted = { id: c.id, visible: !hidden && !c.withdraw && !c.closes };
  if (c.asked && !c.withdraw) askLooking(false);
  if (c.withdraw || c.closes) sayable.delete(c.id);
  else if (out.visible && !c.asked && (c.kind === "answer" || c.kind === "prompt")) {
    sayable.set(c.id, c);
    capSize(sayable);
  }
  if (c.withdraw) onScreen.delete(c.id);
  else if (out.visible && !c.priority && (c.badge === "bank" || c.badge === "ai") && !onScreen.has(c.id)) {
    onScreen.set(c.id, Date.now());
    capSize(onScreen);
  }
  if (c.clear) return out;
  if (!hidden && !c.withdraw && !c.closes && (c.badge === "bank" || c.badge === "ai" || c.badge === "stall" || forMe)) tipGate.noteAnswer(Date.now()); // no tip right after an answer card
  if (!hidden && !c.withdraw && !c.closes && (c.badge === "bank" || c.badge === "ai" || c.badge === "stall")) st.cards.lastThemCardAt = Date.now(); // a fresh answer for the other side: answers for the user must not push it off the screen
  const badge = {
    bank: "📗 prepared",
    ai: "🤖 AI",
    stall: "⏸ buy time",
    info: "ℹ️ info",
    warn: "⚠️ HEALTH",
    tip: "💡 tip",
    me: "🙋 for you",
    careful: "🟠 careful",
    fix: "🔴 correction",
  }[c.badge];
  console.log(
    `\n[${badge}${c.dim ? " · dimmed" : ""}${hidden ? ` · HIDDEN (${reason})` : ""}] ${c.say}${c.facts.length ? "\n   • " + c.facts.join("\n   • ") : ""}`,
  );
  return out;
}

// One row per question; also written to latency.jsonl. Times are epoch ms: speechEnd (when they stopped talking), finalAt, bankAt/stallAt/cardAt, tagAt...
const latRows: Record<string, number | string>[] = [];
export function recordLatency(lat: Record<string, number | string>) {
  latRows.push(lat);
  capTail(latRows);
  log.write("latency", lat);
}

/** One-line speed summary: speech end -> first card on screen, prepared cards, and the AI's first words. */
export function speedSummary(): string {
  const pct = (a: number[], p: number) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN;
  };
  const ms = (n: number) => (Number.isFinite(n) ? `${(n / 1000).toFixed(1)}s` : "-");
  const since = (k: string) => latRows.filter((l) => typeof l[k] === "number").map((l) => (l[k] as number) - (l.speechEnd as number));
  const first = latRows
    .map((l) => Math.min(...["bankAt", "stallAt", "cardAt"].map((k) => (typeof l[k] === "number" ? (l[k] as number) : Infinity))) - (l.speechEnd as number))
    .filter(Number.isFinite);
  const bank = since("bankAt"),
    tag = since("tagAt");
  return `Speed: ${latRows.length} questions · first card p50 ${ms(pct(first, 50))} / p95 ${ms(pct(first, 95))} · Prepared cards ${bank.length} (p50 ${ms(pct(bank, 50))}) · AI first words p50 ${ms(pct(tag, 50))}${
    st.me.lat.length
      ? ` · For you ${st.me.lat.length} answers (speech end to card p50 ${ms(
          pct(
            st.me.lat.map((m) => m.total),
            50,
          ),
        )} / p95 ${ms(
          pct(
            st.me.lat.map((m) => m.total),
            95,
          ),
        )}${
          st.me.lat.some((m) => m.source === "calc")
            ? `, math p50 ${ms(
                pct(
                  st.me.lat.filter((m) => m.source === "calc").map((m) => m.total),
                  50,
                ),
              )}`
            : ""
        })`
      : ""
  }`;
}

// ---------------------------------------------------------------- card pipeline v2
/** The open check cards of the call: at most 3, merged by ref, closed with the topic or after 5 minutes. emitCard() is the only way in. */
export const checkBook = new CheckBook();
/** The scheduler of this call (rank, per-minute cap, topic lifetime, hero, feedback). It works on st.m.sched, the same state the direct and observer paths in moments.ts use,
 *  so the three kinds of card share one per-minute count, one hero and one feedback boost. Config: the moments.* settings. */
export const cardSched = new CardScheduler(
  schedCfg,
  0,
  {
    get: () => st.m.sched,
    set: (s) => void (st.m.sched = s),
  },
  checkBook,
);
/** Every verdict of the scheduler in one row: what the model proposed, the kind of card the user would see, the number it was measured against, and where it goes.
 *  Whether the card went out is in cards.jsonl. */
export function logDecision(m: ScheduledMoment, d: Decision, mode: string | undefined, kind: string | undefined = KIND_OF_TAG[m.tag]) {
  log.write("events", {
    type: "moment.decision",
    turnId: m.turnId,
    source: m.source,
    tag: m.tag,
    kind,
    value: m.value,
    conf: m.conf,
    mode,
    threshold: d.threshold,
    rank: d.rank,
    action: d.action,
    reason: d.reason,
    placement: d.action === "drop" ? "none" : placementOf(d).placement,
  });
}
/** The scheduler's verdict on one moment, then the rows: the card (shown or chip) and the rows that close the cards it replaces. A dropped moment is only logged (with its reason). */
export function emitMoment(m: ScheduledMoment, meta: OfferMeta & { now?: number; offline?: boolean }): Offered {
  const now = meta.now ?? Date.now();
  cardSched.tick(now, meta.memV, meta.offline ?? false);
  cardSched.state = { ...cardSched.state, kind: callKind() };
  const o = cardSched.offer(m, { ...meta, hold: st.call.quiet });
  logDecision(m, o.decision, cardSched.state.kind);
  if (o.action === "drop") {
    log.write("events", { type: "moment.dropped", tag: m.tag, value: m.value, reason: o.why, why: m.why, rank: o.decision.rank });
    return o;
  }
  if (o.guarded) log.write("events", { type: "moment.guarded", rule: o.guarded, tag: m.tag });
  emitCard(o.row as Card);
  for (const c of o.closes) emitCard(c as Card);
  return o;
}
/** Rows that close cards: expired by the topic lifetime, or answered because the memory resolved the item they point at. */
export function closeCards(rows: CardRow[]): void {
  for (const r of rows) emitCard(r as Card);
}
/** A final line of the user: the answers and prompts it says are done. They leave the screen (a pinned one stays), and the next card may take the main place.
 *  They stay in the history of shown cards, so the same card does not come again. */
export function closeSaid(line: string): void {
  for (const c of [...sayable.values()]) {
    if (!saidAloud(c.say, line)) continue;
    answered.set(c.id, line);
    capSize(answered);
    st.m.sched = clearHero(st.m.sched, c.id);
    log.write("events", { type: "card.answered", id: c.id, turnId: c.turnId });
    emitCard({ ...c, closes: "answered", at: Date.now() });
  }
}
