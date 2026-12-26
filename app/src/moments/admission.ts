// The one way a proposed card (a moment) becomes a card of the call. It owns nothing: the clock, the scheduler state, the facts about the call and the log
// are handed in, so two calls can run in one process and a test needs no engine. engine/moments.ts builds the one of the running call.
import { clearHero, decide, recordShown, type Decision, type ScheduledMoment, type SchedulerConfig, type SchedulerState } from "./scheduler.ts";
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
  facts(): { topic?: string; memVer: number; kind: SchedulerState["kind"]; directTurn: number; observerTurn: number };
  /** What earlier calls learned about this user; asked once per call. */
  learned(): SchedulerState["learn"];
  decided?(m: ScheduledMoment, d: Decision, kind: SchedulerState["kind"]): void;
  /** A card went out: which kind it was, so a later rating finds it. */
  shown?(cardId: string, tag: MomentTag): void;
};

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
      const d = decide(sm, state, o.source === "direct" ? { ...p.cfg, maxPerMinute: 99 } : p.cfg);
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
          if (d.action === "show") p.state.set(recordShown({ ...p.state.get(), now: p.now() }, shown, cardId, d));
        },
      };
    },
  };
}
