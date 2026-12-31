// Scheduler: what to do with a moment the model returned. Pure: decide() reads a state object and returns a decision; recordShown() and
// recordFeedback() return the next state. No clock of its own (the state carries `now`), no globals. The model says what helps; this file
// says whether it is shown (a full card), kept as a small chip, or dropped, so a busy call never turns into a wall of cards.
//
// Words used here: rank = how much a moment matters right now (rankOf). Threshold = the least VALUE its tag needs (thresholdFor). Hero = the large card.
// Novelty = a moment about something that was just shown is a repeat.
import type { Moment, MomentMeta, MomentSource, MomentTag } from "./types.ts";
import { modeProfile } from "./modes.ts";
import type { MemoryKind } from "../session/types.ts";

/** A checked reply of the model with what the engine knows about it. */
export type ScheduledMoment = Moment & MomentMeta;
/** show: a full card. chip: a small label the user can open. drop: nothing on the screen, only the log. */
export type Action = "show" | "chip" | "drop";
export type Decision = {
  action: Action;
  /** Short machine reason, logged with every SKIP/drop so misses are measurable. */
  reason: string;
  rank: number;
  /** When a shown card takes over from the hero. */
  replaces?: string;
  /** The value needed for this tag right now (after feedback). */
  threshold: number;
};

export type SchedulerConfig = {
  /** Minimum VALUE to show a card, per tag; `default` for the rest (moments.minValue). */
  minValue: { default: number } & Partial<Record<MomentTag, number>>;
  maxPerMinute: number;
  /** What the user set, apart from the defaults (settings file, command line). It wins over a built-in mode; see thresholdFor and capFor. */
  user?: { minValue?: number | Partial<Record<MomentTag | "default", number>>; maxPerMinute?: number };
  noveltyMs: number;
  /** The same words again inside this time are a repeat (two turns answering one question). A shorter window than noveltyMs: a user who asks the same thing again later gets the answer again. */
  sameTextMs: number;
  /** How long a shown card stays the hero (nothing of lower or equal rank replaces it). */
  topicLifetimeMs: number;
  /** An observer moment older than this (since its line) is dropped. */
  lateObserverMs: number;
  /** An observer card does not take the place of a direct answer younger than this (a check does). */
  holdDirectMs: number;
  /** Not-useful ratings in a row for one kind that raise its threshold by one. */
  feedbackStreak: number;
};

export const DEFAULT_SCHEDULER: SchedulerConfig = {
  // A stall (price, date, promise) and a check protect the user from a wrong commitment, so one step lower than the rest.
  minValue: { default: 2, STALL: 1, CHECK: 1 },
  maxPerMinute: 3,
  noveltyMs: 120_000,
  sameTextMs: 20_000,
  topicLifetimeMs: 60_000,
  lateObserverMs: 6_000,
  holdDirectMs: 8_000,
  feedbackStreak: 3,
};

/** Accepts the settings value (a number or a per-tag map) and gives a config value. */
export function minValueFrom(setting: unknown, base = DEFAULT_SCHEDULER.minValue): SchedulerConfig["minValue"] {
  if (typeof setting === "number" && Number.isFinite(setting)) return { default: clampValue(setting) };
  if (setting && typeof setting === "object") {
    const out = { ...base } as SchedulerConfig["minValue"];
    for (const [k, v] of Object.entries(setting as Record<string, unknown>))
      if (typeof v === "number" && Number.isFinite(v)) (out as Record<string, number>)[k] = clampValue(v);
    return out;
  }
  return { ...base };
}
/** The scheduler's settings from the loaded settings: the merged numbers, and which of them the user set. */
export function schedulerConfig(l: {
  settings: { moments: { minValue: unknown }; cards: { maxPerMinute: number } };
  explicit: Record<string, unknown>;
}): SchedulerConfig {
  const set = l.explicit["moments.minValue"];
  const cap = l.explicit["cards.maxPerMinute"];
  return {
    ...DEFAULT_SCHEDULER,
    minValue: minValueFrom(l.settings.moments.minValue),
    maxPerMinute: l.settings.cards.maxPerMinute,
    user: {
      ...(typeof set === "number" ? { minValue: clampValue(set) } : set && typeof set === "object" ? { minValue: minValueFrom(set, {} as never) } : {}),
      ...(typeof cap === "number" ? { maxPerMinute: cap } : {}),
    },
  };
}
const clampValue = (n: number) => Math.min(3, Math.max(0, Math.round(n)));

/** One card that was shown, kept to find repeats and to count the cards of the last minute. */
export type ShownRecord = {
  id: string;
  at: number;
  tag: MomentTag;
  bankId?: string;
  ref?: string;
  topic?: string;
  /** Memory version when it was shown (novelty compares with the current one). */
  memVer: number;
  /** The text of the card with only letters and digits left (see textKey). A card with the same text is a repeat, whatever its id, ref or topic. */
  key?: string;
  /** The question it answered, for a direct question. */
  asked?: string;
  /** Which path showed it. A card of the direct path is the reply to the question. */
  source?: MomentSource;
  rank: number;
  exempt: boolean;
};
/** Everything decide() looks at. Never changed in place: the record functions return the next state. */
export type SchedulerState = {
  now: number;
  /** The id of the turn (model call) whose output is current. A moment from another turn is stale. */
  currentTurnId?: number;
  memVer: number;
  /** Model down or slow: only a strong hint may show a bank or stall card. */
  offline?: boolean;
  /** The kind of call; modeProfile(kind) can lower or raise the minimum VALUE and the per-minute cap for it. */
  kind?: MemoryKind;
  shown: readonly ShownRecord[];
  hero?: { id: string; rank: number; at: number };
  /** Raised minimum VALUE per tag, from feedback. */
  boost: Readonly<Partial<Record<MomentTag, number>>>;
  /** What earlier calls learned about this user (learn.ts): +1 on the minimum VALUE of a tag they rated down again and again. Set once at the start of a call. Never lowers a threshold. */
  learn?: Readonly<Partial<Record<MomentTag, number>>>;
  /** Not-useful ratings in a row per tag. */
  streak: Readonly<Partial<Record<MomentTag, number>>>;
};

export const newSchedulerState = (now = 0): SchedulerState => ({ now, memVer: 0, shown: [], boost: {}, streak: {} });

/** The card text reduced to lower case letters and digits (first 80), so "Yes, Tuesday works." and "yes tuesday works" are the same card. Empty for a card with no text of its own (BANK). */
export const textKey = (say: string | undefined): string =>
  String(say ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, 80);

const askedWords = (q: string) =>
  new Set(
    q
      .normalize("NFKC")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );
/** Two wordings of one question: they share at least 60% of all their words. No word list, so it works the same in every language. */
export function sameQuestion(a: string, b: string): boolean {
  const x = askedWords(a);
  const y = askedWords(b);
  const both = [...x].filter((w) => y.has(w)).length;
  const all = x.size + y.size - both;
  return all > 0 && both / all >= 0.6;
}

const URGENCY: Record<MomentTag, number> = { SKIP: 0, STALL: 1.3, REPLY: 1.2, ANS: 1.1, BANK: 1.1, CHECK: 1.0, PROMPT: 0.9, TERM: 0.8, NOTE: 0.6 };
const AIM_FACTOR = { me: 1, all: 1, unclear: 0.7, other: 0 } as const;

/** Price and guarantee stalls and every check are not held back by the per-minute cap. */
export function isExempt(m: Moment): boolean {
  if (m.tag === "CHECK") return true;
  if (m.tag === "STALL") return m.stall === "price" || m.stall === "guarantee";
  return m.tag === "BANK" && (m.bankId === "stall-price" || m.bankId === "stall-guarantee");
}

/** 1 for a fresh line, falling to 0.2 at 10 s. */
export function freshness(ageMs: number): number {
  if (ageMs <= 3000) return 1;
  if (ageMs >= 10_000) return 0.2;
  return 1 - ((ageMs - 3000) / 7000) * 0.8;
}

/** The model's VALUE, weighted by the kind of card, the age of the line and whom it is aimed at. 0 to about 4; only compared with other ranks. */
export function rankOf(m: ScheduledMoment, now: number): number {
  const age = m.lineAt === undefined ? 0 : Math.max(0, now - m.lineAt);
  return round(m.value * URGENCY[m.tag] * freshness(age) * AIM_FACTOR[m.aim]);
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The number the user set for this tag, if any. A `default` in a map does not cover STALL and CHECK: they protect from a wrong commitment and are lower on purpose. */
function userMin(tag: MomentTag, cfg: SchedulerConfig): number | undefined {
  const u = cfg.user?.minValue;
  if (u === undefined || typeof u === "number") return u;
  return u[tag] ?? (DEFAULT_SCHEDULER.minValue[tag] === undefined ? u.default : undefined);
}
/** The least VALUE a card of this tag needs now. The first that says something: a mode the user wrote, the user's setting, the built-in mode of this kind of call, the default.
 *  What was learned from earlier calls and the feedback in this call only raise it. */
export function thresholdFor(tag: MomentTag, state: SchedulerState, cfg: SchedulerConfig = DEFAULT_SCHEDULER): number {
  const mode = modeProfile(state.kind);
  const ofMode = mode.minValue ? (mode.minValue[tag] ?? mode.minValue.default) : undefined;
  const base = (mode.own?.minValue ? ofMode : undefined) ?? userMin(tag, cfg) ?? ofMode ?? cfg.minValue[tag] ?? cfg.minValue.default;
  const learned = Math.max(0, Math.min(1, state.learn?.[tag] ?? 0)); // one step at most, and never down
  return Math.min(3, Math.max(base + learned, state.boost[tag] ?? 0));
}

/** Shown cards per minute, in the same order as thresholdFor. 99 = the direct path, never capped. */
export function capFor(state: SchedulerState, cfg: SchedulerConfig = DEFAULT_SCHEDULER): number {
  if (cfg.maxPerMinute >= 99) return cfg.maxPerMinute;
  const mode = modeProfile(state.kind);
  return (mode.own?.maxPerMinute ? mode.maxPerMinute : undefined) ?? cfg.user?.maxPerMinute ?? mode.maxPerMinute ?? cfg.maxPerMinute;
}

/** The decision for one moment. The order matters: first the reasons to drop it (stale, offline, late, a repeat, a low VALUE), then what makes it only a chip
 *  (unsure, the cap of the minute, a hero that ranks as high), and what is left is shown. */
export function decide(m: ScheduledMoment, state: SchedulerState, cfg: SchedulerConfig = DEFAULT_SCHEDULER): Decision {
  const rank = rankOf(m, state.now);
  const threshold = thresholdFor(m.tag, state, cfg);
  const d = (action: Action, reason: string, extra: Partial<Decision> = {}): Decision => ({ action, reason, rank, threshold, ...extra });
  if (m.turnId !== undefined && state.currentTurnId !== undefined && m.turnId !== state.currentTurnId) return d("drop", "stale-turn");
  if (m.tag === "SKIP") return d("drop", "skip");
  if (state.offline && !(m.hint === "strong" && (m.tag === "BANK" || m.tag === "STALL"))) return d("drop", "offline");
  if (m.aim === "other") return d("drop", "aim-other");
  if (m.source === "observer" && m.lineAt !== undefined && state.now - m.lineAt > cfg.lateObserverMs) return d("drop", "late");

  const topic = m.topic?.toLowerCase();
  const key = textKey(m.say);
  // The same words again are a repeat, even if the memory moved on. The same ref, bank card or topic is a repeat until the memory changes.
  if (key.length >= 8 && state.shown.some((r) => state.now - r.at < cfg.sameTextMs && r.key === key)) return d("drop", "same-text");
  // A topic alone says little: "how often is the backup?" and "what does the renewal cost?" are both "hosting". When both questions are known and differ, the topic is no repeat.
  const otherQuestion = (r: ShownRecord) => !!m.asked && !!r.asked && !sameQuestion(m.asked, r.asked);
  // the NEWEST matching record decides: an older one with an older memory version must not let a repeat through
  const prior = [...state.shown]
    .reverse()
    .find(
      (r) =>
        state.now - r.at < cfg.noveltyMs &&
        ((m.ref && r.ref === m.ref && !otherQuestion(r)) ||
          (m.tag === "BANK" && r.tag === "BANK" && r.bankId === m.bankId) ||
          (topic && r.topic === topic && r.tag === m.tag && !otherQuestion(r))),
    );
  if (prior && state.memVer <= prior.memVer) return d("drop", "not-novel");

  if (m.value < threshold) return d(m.value >= 1 && m.value === threshold - 1 ? "chip" : "drop", "below-min-value");
  // Precision before recall: a guess (CONF low) and a marginal note (VALUE 1) are a small chip, not the hero. A check keeps its exemption from the per-minute cap, not from this rule.
  // A coaching mode (practice interview) asks for marginal tips on purpose: there VALUE 1 may still show.
  const coaching = (modeProfile(state.kind).monologueWords ?? 0) > 0;
  if (m.conf === "low") {
    // Somebody waits for the user to answer and nothing else is there for this question: a marked guess helps more than a chip nobody opens (ADR 94).
    if (m.source === "direct" && (m.tag === "ANS" || m.tag === "REPLY") && m.value > 1 && !m.answered) return d("show", "unsure-answer");
    return d("chip", "low-confidence");
  }
  if (m.value <= 1 && !coaching) return d("chip", "value-1");
  // The question has its answer on screen, and this card does not take its place (ANS, REPLY and BANK of the direct call do): it goes beside it as a chip, never as a second full card.
  if (m.answered && (m.source === "observer" || !(m.tag === "ANS" || m.tag === "REPLY" || m.tag === "BANK"))) return d("chip", "beside-answer");

  const exempt = isExempt(m);
  const recent = state.shown.filter((r) => state.now - r.at < 60_000 && !r.exempt).length;
  if (!exempt && recent >= capFor(state, cfg)) return d("chip", "per-minute-cap");

  const hero = state.hero;
  if (hero && state.now - hero.at < cfg.topicLifetimeMs) {
    // The user may be reading a direct answer aloud: only a check takes its place in the first seconds.
    if (
      m.source === "observer" &&
      m.tag !== "CHECK" &&
      state.now - hero.at < cfg.holdDirectMs &&
      state.shown.some((r) => r.id === hero.id && r.source === "direct")
    )
      return d("chip", "hold-direct");
    // The observer also reads questions without a question mark ("Tell me what traffic you expect."). Its answer follows the rule for every new answer (ADR 81):
    // once the older card had its time to be read, somebody is waiting for this one. The older card is not closed: it waits as a chip.
    const answers = m.source === "observer" && m.tag === "ANS" && m.aim !== "unclear" && state.now - hero.at >= cfg.holdDirectMs;
    if (rank <= hero.rank) return answers ? d("show", "newer-answer") : d("chip", "hero-holds");
    return d("show", "outranks-hero", { replaces: hero.id });
  }
  return d("show", "ok");
}

/** The state after a card was shown (not after a chip). `id` is the card id the engine gave it. Call it only when the card really went out:
 *  the content was found, the guards passed, and quiet mode did not hide it. A record of a card nobody saw blocks the next good one. */
export function recordShown(state: SchedulerState, m: ScheduledMoment, id: string, decision: Decision): SchedulerState {
  const rec: ShownRecord = {
    id,
    at: state.now,
    tag: m.tag,
    ...(m.bankId ? { bankId: m.bankId } : {}),
    ...(m.ref ? { ref: m.ref } : {}),
    ...(m.topic ? { topic: m.topic.toLowerCase() } : {}),
    ...(textKey(m.say) ? { key: textKey(m.say) } : {}),
    ...(m.asked ? { asked: m.asked.slice(0, 300) } : {}),
    ...(m.source ? { source: m.source } : {}),
    memVer: state.memVer,
    rank: decision.rank,
    exempt: isExempt(m),
  };
  const keep = state.shown.filter((r) => state.now - r.at < 300_000).slice(-49);
  return { ...state, shown: [...keep, rec], hero: { id, rank: decision.rank, at: state.now } };
}

/** The hero is gone (dismissed, answered, closed): the next card is not held back by it. */
export function clearHero(state: SchedulerState, id?: string): SchedulerState {
  if (!state.hero || (id && state.hero.id !== id)) return state;
  const { hero: _hero, ...rest } = state;
  return rest;
}

export type Rating = "useful" | "not-useful" | "fewer";
/** Feedback on a card of this tag. Three "not useful" in a row raise that tag's minimum VALUE by one for the rest of the call; "useful" resets the streak.
 *  "fewer" ("fewer like this") is a strong not-useful: the minimum VALUE of that tag rises by one at once. */
export function recordFeedback(state: SchedulerState, tag: MomentTag, rating: Rating, cfg: SchedulerConfig = DEFAULT_SCHEDULER): SchedulerState {
  if (rating === "useful") return { ...state, streak: { ...state.streak, [tag]: 0 } };
  if (rating === "fewer")
    return { ...state, streak: { ...state.streak, [tag]: 0 }, boost: { ...state.boost, [tag]: Math.min(3, thresholdFor(tag, state, cfg) + 1) } };
  const n = (state.streak[tag] ?? 0) + 1;
  if (n < cfg.feedbackStreak) return { ...state, streak: { ...state.streak, [tag]: n } };
  const next = Math.min(3, thresholdFor(tag, state, cfg) + 1);
  return { ...state, streak: { ...state.streak, [tag]: 0 }, boost: { ...state.boost, [tag]: next } };
}
