// What every answer path of a question shares: the cancel scope, the Turn record, the "buy time" line and the failure count. The three paths are
// question.ts (routing, bank, calc), question-moment.ts (Live reading) and question-classic.ts (the Classic rollback).
import { localizeCard, matchBankFor, questionLang, stallSay, STALL_TIER, type BankHit } from "../bank.ts";
import { isFresh } from "./rules.ts";
import type { SttResult } from "../providers/stt/types.ts";
import { ProviderError } from "../providers/errors.ts";
import { chosenKind, type MemoryKind } from "../session/types.ts";
import { health, errBrief } from "./out.ts";
import { ht } from "../htext.ts";
import { emitCard, recordLatency, type Card } from "./cards.ts";
import { bank, stall, log, S, UI_LANG } from "./boot.ts";
import type { Moment, StallKind } from "../moments/types.ts";
import type { BankCandidate } from "../moments/prompt.ts";
import type { ContextOutput } from "../context/build.ts";
import { st } from "./state.ts";

// st.q: turnSeq, reflexErrors (consecutive model failures: 2 in a row raise the "AI not answering" bar, 1 for an ask by the user; a success clears it)
// and bankShownAt (per-call state, see state.ts).

/** The call kind the answer-bank gates may trust: the one the user chose. A kind the model only guessed does not gate the bank (see chosenKind). */
export const askKind = (): MemoryKind | undefined => chosenKind(st.m.mem);

/** The cancel scope of one final. A final that holds several questions opens one scope: a newer final aborts all of its parts, but a part never aborts a sibling. */
export interface QScope {
  ac: AbortController;
  parts: number;
  /** Several parts share this scope: one part finishing early (arithmetic) must not detach the scope from `st.turn.current`. */
  shared: boolean;
  /** The answer to an earlier line is still running: this short line takes over only when it gets an answer of its own (takeOver). */
  held?: boolean;
  /** v2: the id of the moment call round of this final. Parts of one final share it, so a part never counts a sibling's call as newer. */
  mid?: number;
  /** v2: how many parts of this final showed a card (a later part is not held back by a sibling's card). */
  cards?: number;
}
/** Most parts of one final that get a turn (and a model call) at the same time. */
export const MAX_PARTS = 3;

/** One question while its card is built. `shown` is the card on screen for this question; `modelIgnored` is set when the model's answer must not be shown. */
export interface Turn {
  id: string;
  scope: QScope;
  r: SttResult;
  reason: string;
  speechEnd: number;
  ac: AbortController;
  lat: Record<string, number | string>; // one row of latency.jsonl
  hit?: BankHit; // the prepared card matched by keywords
  agencyTopic: boolean;
  agencyRecent: boolean;
  noAgency: boolean;
  noStall: boolean;
  weak: boolean;
  weakBank: boolean;
  /** The prepared card was found by likeness, not by one of its own trigger words: it shows at once, and goes away when the model says that it is no answer. */
  likeBank: boolean;
  bgBank: boolean;
  bankOnly: boolean;
  allowAns: boolean;
  lang?: "he" | "en";
  shown?: Card;
  /** `shown` reached the screen (not hidden by quiet mode or the limit per minute). */
  shownVisible?: boolean;
  modelIgnored: boolean;
  stallTimer?: NodeJS.Timeout;
  stallId: string;
  ai: Card;
  /** moments.engine = v2 for this question: the model call is a moment call, not a reflex call. */
  v2: boolean;
  /** v2: top bank candidates for the prompt, the id of this model call, its context record, and what it showed. */
  cands?: BankCandidate[];
  mid?: number;
  ctxRec?: ContextOutput["record"];
  /** What was asked, with the line before it when the question is only a word or two (question-moment.ts askedWith). */
  asked?: string;
  mshown?: Moment;
  mcard?: Card;
  mskip?: boolean;
  /** v2: the kind of commitment that the line on screen puts off. */
  commit?: StallKind;
  /** v2: called when the reply was a card and the guards or the language check stopped it. */
  onBlocked?: () => void;
}
/** This question has an answer: the earlier ones that were left running (see openScope) are cancelled. Without a turn: cancel them all. */
export function takeOver(t?: Turn) {
  if (t && !t.scope.held) return;
  for (const ac of st.turn.held.splice(0)) ac.abort();
  if (!t) return;
  t.scope.held = false;
  if (t.mid !== undefined) st.m.direct = t.mid;
}
/** Withdraws the "buy time" line of a question that will get no answer any more. */
export function dropStall(t: Turn) {
  if (t.shown?.id !== t.stallId || st.call.shuttingDown) return;
  emitCard({ ...t.shown, withdraw: true });
  commitStallGone(t);
  log.write("events", { type: "withdraw", turnId: t.id, why: "superseded" });
  t.shown = undefined;
}
/** Answers older than reflex.dropStaleMs are never shown. */
export const fresh = (t: Turn) => isFresh(t.speechEnd, Date.now(), S.reflex.dropStaleMs);
/** The user has started talking after the question: they answer it themselves. */
export const meSpokeSince = (t: Turn) => st.voice.lastMeVoiced > t.speechEnd;
/** The "buy time" line for this question. */
export const stallCardFor = (t: Turn): Card => ({
  id: t.stallId,
  turnId: t.id,
  badge: "stall",
  question: t.r.text,
  say: stallSay(stall, st.q.turnSeq, t.lang),
  facts: [],
  at: Date.now(),
});

/** A price, a date or a promise that the notes do not back. This line shows also when the general "buy time" line is off: the user would see nothing at all.
 *  For each kind not again while the last one is still in view: a price question right after one about the date is another question, and a discount half a minute
 *  after the price is one too. */
const COMMIT_STALL_MS = 20_000;
export const commitStallDue = (kind: StallKind | undefined, now = Date.now()): boolean =>
  !!kind && kind !== "other" && now - (st.q.commitStallAt.get(kind) ?? -Infinity) >= COMMIT_STALL_MS;
/** The kind of commitment that is asked for. The words decide where they name it: for "Promise me that it is done this month" the model writes
 *  "other", "price" or "timeline", and that line may have been up a moment ago. */
export function commitKind(kind: StallKind | undefined, question: string): StallKind | undefined {
  if (!kind) return kind;
  const id = matchBankFor(question, bank, questionLang(question) ?? st.m.lang ?? "he")?.card.id;
  return id && STALL_TIER.has(id) ? (id.slice("stall-".length) as StallKind) : kind;
}
/** The line was taken back before anyone could use it: it does not hold the next one of its kind. */
export const commitStallGone = (t: Turn) => void (t.commit && st.q.commitStallAt.delete(t.commit));
/** The prepared card for this kind just went up: the observer reads the same line a few seconds later and would put the same words up again. */
export const commitCardUp = (kind: StallKind | undefined, now = Date.now()): boolean =>
  now - (st.q.bankShownAt.get(`stall-${kind}`) ?? -Infinity) < COMMIT_STALL_MS;
export const commitStallShown = (kind: StallKind | undefined) => void (kind && st.q.commitStallAt.set(kind, Date.now()));
/** What to say: the user's own prepared card for a price, a date or a promise ("I do not want to commit before I check"), else the general line. */
export function commitSay(kind: StallKind | undefined, lang: "he" | "en"): string {
  const own = kind && kind !== "other" ? bank.find((c) => c.id === `stall-${kind}`) : undefined;
  return stallSay(own && localizeCard(own, lang) ? own : stall, st.q.turnSeq, lang);
}

/** The reflex call failed. */
export function onReflexError(t: Turn, e: ProviderError) {
  const { id: turnId, lat } = t;
  clearTimeout(t.stallTimer);
  lat.aborted = t.ac.signal.aborted ? 1 : 0;
  if (t.ac.signal.aborted) {
    recordLatency(lat);
    return;
  }
  const kind = e?.kind ?? "unknown";
  log.write("events", { type: kind === "refusal" ? "reflex.empty" : "reflex.error", turnId, kind, error: errBrief(e) });
  console.error("reflex error:", errBrief(e));
  showStallOrError(t, kind);
  recordLatency(lat);
  if (kind !== "refusal") countReflexFailure(e);
}

/** Error kinds that put the "buy time" line up when nothing else is on screen. Not auth, quota, spend cap or a bad request: those have their own red/amber bar and a
 *  stall line would pretend the AI is only slow. */
const STALL_ON = new Set(["refusal", "timeout", "network", "overload", "rate", "unknown", "garbage", "truncated"]);
/** A failed model call must never leave an empty screen: the stall line, once, if no card is up for this turn. */
export function showStallOrError(t: Turn, kind: string) {
  if (!STALL_ON.has(kind) || t.shown || t.noStall || !fresh(t)) return;
  t.shown = stallCardFor(t);
  emitCard(t.shown);
  t.lat.stallAt = Date.now();
}

/** Counts a failed model call. 2 in a row raise the "AI not answering" bar; an ask by the user (`userAsk`) raises it on the first one. */
export function countReflexFailure(e: ProviderError, userAsk = false) {
  if (++st.q.reflexErrors >= (userAsk ? 1 : 2)) health("ai", "amber", ht(UI_LANG, "ai.silent"), String(e?.message ?? e));
}
/** A model call worked: the failure count starts again. */
export function noteReflexOk() {
  st.q.reflexErrors = 0;
}
