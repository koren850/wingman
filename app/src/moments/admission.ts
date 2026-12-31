// The one way a proposed card (a moment) becomes a card of the call. It owns nothing: the clock, the scheduler state, the facts about the call and the log
// are handed in, so two calls can run in one process and a test needs no engine. engine/moments.ts builds the one of the running call.
import { clearHero, decide, recordShown, type Decision, type ScheduledMoment, type SchedulerConfig, type SchedulerState } from "./scheduler.ts";
import { alreadySaid, type SaidLine } from "./said.ts";
import { modeProfile } from "./modes.ts";
import type { HintLevel, Moment, MomentMeta, MomentSource, MomentTag } from "./types.ts";

/** `sibling`: another part of the same final already showed a card; its card is not a hero that holds this one back. */
export type DecideInput = {
  source: MomentSource;
  turnId: number;
  cardId: string;
  lineAt: number;
  hint?: HintLevel;
  sibling?: boolean;
  asked?: string;
  answered?: boolean;
};
/** The verdict, and the call that makes it history. `commit` runs once, after the card went out, with the id it went out under. Until then nothing counts as shown:
 *  an unknown prepared card, a blocked answer or a hidden card must not hold the main card, block the next card as a repeat, or pass for an answer. */
export type Admission = Decision & { commit(cardId?: string, as?: Partial<Moment>): void };

export type AdmissionPorts = {
  now(): number;
  cfg: SchedulerConfig;
  /** The scheduler state of this call. */
  state: { get(): SchedulerState; set(s: SchedulerState): void };
  /** What the call knows at this moment. */
  facts(): {
    topic?: string;
    memVer: number;
    kind: SchedulerState["kind"];
    directTurn: number;
    observerTurn: number;
    lines?: readonly SaidLine[];
    namesUser?(text: string): boolean;
    forAnother?(line: string): boolean;
  };
  /** What earlier calls learned about this user; asked once per call. */
  learned(): SchedulerState["learn"];
  decided?(m: ScheduledMoment, d: Decision, kind: SchedulerState["kind"]): void;
  /** A card went out: which kind it was, so a later rating finds it. */
  shown?(cardId: string, tag: MomentTag): void;
};

/** What the scheduler cannot see, because it needs the lines of the call. It only ever takes a card away. */
function pointless(m: ScheduledMoment, f: ReturnType<AdmissionPorts["facts"]>, now: number): string | undefined {
  const lines = f.lines ?? [];
  const newest = lines.findLast((l) => l.side === "them")?.text ?? "";
  // "Dana, can you pull the invoice?" is no question for the user, whatever AIM the model gave it. A check may still warn about what is said there.
  if (m.tag !== "CHECK" && f.forAnother?.(m.source === "direct" ? (m.asked ?? newest) : newest)) return "for-another";
  // Nobody asked for an observer card, so it must bring something new. A direct question always keeps its answer: a person who asks again wants to hear it again.
  // Coaching (a practice interview) talks about the user's own words on purpose.
  if (m.source !== "observer" || !m.say || modeProfile(f.kind).monologueWords) return undefined;
  const spoken = m.tag === "ANS" || m.tag === "REPLY";
  const why = alreadySaid(m.say, lines, now, spoken);
  // "Dan, tell us which offices are left" has no "?" and comes here too. The answer may be made of words of the call, and somebody waits for it.
  if (why === "just-said" && spoken && f.namesUser?.(newest)) return undefined;
  return why;
}

export function createAdmission(p: AdmissionPorts) {
  return {
    decide(m: Moment, o: DecideInput): Admission {
      const f = p.facts();
      const meta: MomentMeta = {
        turnId: o.turnId,
        source: o.source,
        lineAt: o.lineAt,
        topic: f.topic || undefined,
        ...(o.hint ? { hint: o.hint } : {}),
        ...(o.asked ? { asked: o.asked } : {}),
        ...(o.answered ? { answered: true } : {}),
      };
      const sm: ScheduledMoment = { ...m, ...meta };
      const before = p.state.get();
      const base: SchedulerState = {
        ...before,
        now: p.now(),
        memVer: f.memVer,
        kind: f.kind,
        currentTurnId: o.source === "observer" ? f.observerTurn : f.directTurn,
        ...(before.learn ? {} : { learn: p.learned() }),
      };
      // A direct question (a strong hint) is the job: it may take the screen from an observer card and is not held back by the per-minute cap
      // (its card still counts for the observer cards that follow, so a busy minute stays calm).
      const state = o.sibling || o.source === "direct" ? clearHero(base) : base;
      const first = decide(sm, state, o.source === "direct" ? { ...p.cfg, maxPerMinute: 99 } : p.cfg);
      const why = first.action === "drop" ? undefined : pointless(sm, f, base.now);
      const d: Decision = why ? { action: "drop", reason: why, rank: first.rank, threshold: first.threshold } : first;
      p.state.set(base); // the clock, the call kind and the memory version; the hero and the history change only in commit
      p.decided?.(sm, d, state.kind);
      let done = false;
      return {
        ...d,
        commit(cardId = o.cardId, as = {}) {
          if (done || d.action === "drop") return;
          done = true;
          const shown = { ...sm, ...as };
          p.shown?.(cardId, shown.tag);
          const now = { ...p.state.get(), now: p.now() };
          if (d.action === "show") p.state.set(recordShown(now, shown, cardId, d));
          // It was good enough for the main place, which the answer has: the same card must not come up again for the next line.
          else if (d.reason === "beside-answer") p.state.set({ ...recordShown(now, shown, cardId, d), hero: now.hero });
        },
      };
    },
  };
}
