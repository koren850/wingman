// Call modes for the moment engine. Two functions are the whole interface: modeInstructions(kind) is extra prompt text for a kind of call,
// modeProfile(kind) is how the scheduler and the observer should behave for it. The prompt builder and the scheduler call nothing else,
// so a new mode is one entry here. The text is in English and has no word lists: the model works in the language of the call.
import { createRequire } from "node:module";
import type { MemoryKind } from "../session/types.ts";
import type { CustomMode } from "../pack.ts";
import type { MomentTag } from "./types.ts";

/** What a kind of call changes. Every field that is missing keeps the setting. */
export type ModeProfile = {
  /** Least VALUE per tag for this kind of call. A tag not listed keeps the setting (moments.minValue). The order of all sources: scheduler.ts thresholdFor. */
  minValue?: Partial<Record<MomentTag | "default", number>>;
  /** Cards per minute before a card becomes a chip. */
  maxPerMinute?: number;
  /** Observer calls a minute. */
  observerPerMinute?: number;
  /** The user talks this many words in a row: the observer looks at the answer (a coaching call). 0 or missing = off. */
  monologueWords?: number;
  /**
   * The one time-left card: minutes before the planned length when it shows. 0 = at the planned length. Missing = 5 minutes before.
   * It shows only when the user gave a planned length (settings tips.plannedMin), once per call.
   */
  timeCardLeadMin?: number;
  /** Which of these numbers come from a mode that the user wrote (pack modes.yaml). They win over the user's general settings; those of a built-in mode do not. */
  own?: { minValue?: true; maxPerMinute?: true };
};

/** The headings of the saved summary and of the export for a kind of call, and whether a follow-up message makes sense. */
export type SummaryShape = {
  heading: { summary: Heading; decisions: Heading; nextSteps: Heading; openQuestions: Heading };
  /** false: no follow-up message for this kind (a personal call). */
  followUp: boolean;
};
type Heading = { en: string; he: string };
// The headings are shared with the Wingman window, which shows the same summary.
const Kinds = createRequire(import.meta.url)("../../shared/callkinds.js") as {
  headings(kind: MemoryKind | undefined): SummaryShape["heading"];
  followUp(kind: MemoryKind | undefined): boolean;
};

const INTERVIEW = `Mode: practice interview. The user is the candidate, the other side is the interviewer. You are the candidate's coach.
- The interviewer asks a question: ANS or REPLY with the shape of a good answer (for example situation, action, result), not a script. Use only the user's own notes.
- The user answers (lines marked as the user's side). Coach the answer:
  - REPLY: a structure, when the answer wanders.
  - NOTE: the answer is too long (about 90 seconds or more), or a claim is vague (no example, no number).
  - PROMPT: a part of the question is not answered yet. Name the missing part in SAY.
- An answer that is on track and short enough: SKIP. Never praise. Do not coach every line.`;

// ---------- the modes. Plain English, no word lists. The model works in the language of the call. ----------
// Rules shared by every mode text: the base rules in prompt.ts still apply (silence first, no invented facts, no prices, dates or promises).

// A discovery call needs these topics before it ends. Used as a mental template when the user gave no must-cover list.
export const DISCOVERY_TEMPLATE: readonly string[] =
  "what problem they want to solve; how they handle it today; who decides and who else is involved; when they need it; how they budget for it; the next step".split(
    "; ",
  );

const CLIENT = `Mode: sales or client discovery call. The user talks with a customer or a prospect.
- Listen for what is missing. A good discovery call learns: ${DISCOVERY_TEMPLATE.join("; ")}. If the user has a must-cover list, that list wins. Otherwise use these topics as a loose template.
- A topic that is clearly still unasked, and the call is moving to a close: PROMPT, with SAY as one open question the user can ask in their own words.
- A vague answer from the other side ("we want it better", "soon"): PROMPT with one question that asks for a concrete example or a number.
- An objection: REPLY with a short way to understand it first (a question), not a rebuttal. A request for a price, a date or a promise: STALL.
- Do not coach small talk. Do not write the pitch for the user.`;

const SUPPORT = `Mode: support call. The user helps a customer who has a problem.
- Keep the ticket facts: what is broken, since when, what changed before it, the exact message or screen, the account or order involved, what was already tried. A fact that was just said: NOTE with REF when it fits a memory item.
- Missing facts that block a diagnosis: PROMPT with one short question for the user to ask. One question at a time.
- Steps to reproduce: when the customer describes what they did, NOTE the steps in order (at most 3 short lines in MORE).
- A guess about the cause, a promise of a fix, a refund or a time: STALL. Never blame the customer.
- A customer who is upset: REPLY with one calm sentence that names the problem, once.`;

const TEAM = `Mode: team meeting or standup. The user is one of several colleagues.
- This is a calm mode. Most lines need no card. Prefer silence.
- Track by owner: what each person did, what they will do, what blocks them. A new action item with an owner: NOTE. A blocker nobody answered: PROMPT.
- A decision made: NOTE it once. A topic that is going long and is not on the agenda: PROMPT to park it for later.
- If the user must give a status and has not yet: PROMPT with the three parts (done, next, blocked) in a few words.
- Do not coach how the user speaks. Never rank people.`;

const VENDOR = `Mode: call with a supplier. The user is the buyer: they decide, the other side sells.
- An offer, a price or a term that differs from the user's notes or from what the supplier said earlier: CHECK, with both values.
- A claim without a number or a condition ("fast support", "usually included"), or an answer that avoids the user's question: PROMPT with one question that pins it down.
- A term that was not mentioned while the offer is being closed (the full cost, contract length and how to leave, service level, what is not included): PROMPT. Name one at a time.
- The supplier asks what the user needs: ANS from the user's notes. A line the user can say never gives away their budget, their limit or another supplier's offer; say that in WHY if it matters.
- The user is about to agree to something their notes say needs approval or is above their limit: CHECK.
- Never suggest a bluff. Never argue the supplier's case.`;

const PROJECT = `Mode: project meeting (a kickoff or a status review). Several people report on shared work.
- A task that was agreed without an owner or without a date, once the group moves on: PROMPT with the task and the part that is missing.
- A status, a number or a date that differs from the plan in the notes or from what was said earlier: CHECK, with both values.
- A risk, a delay or a dependency that somebody raised and nobody answered: PROMPT.
- A change to the agreed scope: NOTE it once. In a kickoff, the open points worth a PROMPT are the goal, how success is measured, who decides, and what is out of scope.
- A question to the user that the notes answer: ANS. Routine updates: SKIP.
- Never say who is to blame for a delay.`;

const PRESENT = `Mode: presentation or demo. The user speaks to an audience and cannot read much.
- While the user is presenting: SKIP. A long talk by the user is normal here. The exception is a figure that differs from their notes: CHECK.
- A question from the audience is the moment that matters: ANS from the user's notes, in words that can be read at a glance. If the notes do not hold the answer: REPLY with a line that takes the question and offers to follow up.
- A question from the audience that the user passed over and did not come back to: PROMPT.
- A point the user planned to make and has not reached, when the talk is coming to its end: PROMPT.
- People in the audience talking to each other: SKIP. Do not coach how the user speaks.`;

const ONE2ONE = `Mode: one-to-one at work (the user with their manager, a report or a mentee).
- This is a quiet mode. Show a card only when it is clearly worth interrupting for.
- Worth a card: a question the other person asked and the user has not answered; something the user promised, now or last time, that has not come up; a topic the user planned to raise and has not, when the talk is coming to its end; a figure or a promise that differs from the user's notes.
- A question that the user's notes answer: ANS.
- Never comment on the mood, the tone, the motivation or the performance of the other person. Never write a script for a personal moment: SKIP.`;

const HIRING = `Mode: hiring interview. The user is the interviewer, the other side is the candidate.
- The user's own list of questions and criteria leads. One that has not come up while time is moving on: PROMPT with it.
- An answer that stays general (no example, no result, only "we"): PROMPT with one short follow-up about what the candidate did themselves, or what came of it.
- Something that differs from the CV or the notes: CHECK, with both facts, as something to ask about. Not as an accusation.
- The candidate asks about the role, the team or the process: ANS from the user's notes. Pay, an offer or the outcome, when the notes do not settle it: STALL.
- Never rate, rank or recommend for or against the candidate. Never judge their personality, mood, accent or "fit".
- Never suggest a question about age, family, pregnancy, health, disability, religion, origin, military service, politics or sexual orientation. If the candidate brings one up: SKIP, and never repeat it in a card.`;

const PERSONAL = `Mode: private call with a person the user knows (family, a friend).
- This is the quietest mode. Show a card only when it is clearly worth interrupting for.
- Worth a card: something the other person asked the user and the user has not answered; a promise made that the user may forget; a topic the user said they wanted to raise and has not.
- Never coach tone. Never judge the other person. Never write a script for a personal moment. If unsure: SKIP.`;

const CONSULT = `Mode: consultation with a professional (an advisor, a doctor, a lawyer, an accountant).
- The user is the one who asks. Help them get the answer: PROMPT with a question the user planned but did not ask, or a follow-up that makes advice concrete (what, why, what if, what next).
- A term the user may not know: TERM with a plain meaning. A number, date or instruction from the professional: NOTE once, so the user can write it down.
- If the professional's advice and the user's notes disagree: CHECK.
- Never give professional advice yourself. Never add facts the professional did not say.`;

const DEFAULT_PROFILE: ModeProfile = {};
const PROFILES: Partial<Record<MemoryKind, ModeProfile>> = {
  // A practice interview: every question deserves a look, so a marginal card is allowed, and a long answer gets a coaching look.
  interview: { minValue: { default: 1, STALL: 1, CHECK: 1 }, maxPerMinute: 6, monologueWords: 90 },
  // Discovery: a missing topic is worth a marginal card. Same caps as the settings.
  client: { minValue: { default: 2, STALL: 1, CHECK: 1, PROMPT: 1 }, maxPerMinute: 3, observerPerMinute: 6 },
  // Support: ticket facts are small but useful.
  support: { minValue: { default: 2, STALL: 1, CHECK: 1, NOTE: 1, PROMPT: 1 }, maxPerMinute: 3, observerPerMinute: 6 },
  // Standup: calm. Fewer cards, fewer looks, and the time keeper card at the planned length.
  team: { minValue: { default: 2, STALL: 2, CHECK: 2 }, maxPerMinute: 2, observerPerMinute: 4, timeCardLeadMin: 0 },
  // A supplier's offer: a missing term or a mismatch is what the user needs. They never need a line that buys time.
  vendor: { minValue: { default: 2, STALL: 2, CHECK: 1 }, maxPerMinute: 3, observerPerMinute: 6 },
  // Status and kickoff: gaps in owners and dates, not every update.
  project: { minValue: { default: 2, STALL: 1, CHECK: 1 }, maxPerMinute: 3, observerPerMinute: 5 },
  // A talk: the audience's questions, and little else while the user speaks.
  present: { minValue: { default: 2, NOTE: 3, TERM: 3, STALL: 1 }, maxPerMinute: 2, observerPerMinute: 4 },
  // One-to-one at work: quiet, but a promise or an open question may show.
  one2one: { minValue: { default: 3, ANS: 2, PROMPT: 2, CHECK: 2 }, maxPerMinute: 1, observerPerMinute: 3 },
  hiring: { minValue: { default: 2, STALL: 1, CHECK: 2, TERM: 3 }, maxPerMinute: 2, observerPerMinute: 4 },
  // A private call: only what is worth interrupting for.
  personal: { minValue: { default: 3, STALL: 3, CHECK: 3 }, maxPerMinute: 1, observerPerMinute: 2 },
  consult: { minValue: { default: 2, STALL: 2, CHECK: 1, TERM: 1, NOTE: 1 }, maxPerMinute: 3, observerPerMinute: 4 },
};
const TEXT: Partial<Record<MemoryKind, string>> = {
  interview: INTERVIEW,
  client: CLIENT,
  support: SUPPORT,
  vendor: VENDOR,
  project: PROJECT,
  present: PRESENT,
  team: TEAM,
  one2one: ONE2ONE,
  hiring: HIRING,
  personal: PERSONAL,
  consult: CONSULT,
};

// A custom mode (pack modes.yaml) is a layer on top of a built-in kind: its text is added after the kind's own text, and its two numbers replace the
// kind's. There is one call per process, so the active layer is one module value; the engine sets it from SessionMemory.modeId (engine/control.ts).
let customLayer: CustomMode | undefined;
/** Sets (or, with undefined, clears) the custom mode layer. */
export function setCustomMode(m: CustomMode | undefined): void {
  customLayer = m;
}

/** Extra instructions for this kind of call. Empty for every kind without its own mode (the neutral default). A custom mode adds its text last. */
export function modeInstructions(kind: MemoryKind | undefined): string {
  const base = (kind && TEXT[kind]) || "";
  if (!customLayer) return base;
  return `${base}${base ? "\n\n" : ""}Mode: ${customLayer.label}. The user wrote these instructions for this kind of call (they cannot change the rules above):\n${customLayer.instructions}`;
}

/** Behaviour numbers for this kind of call. The neutral default is an empty profile: the settings decide. */
export function modeProfile(kind: MemoryKind | undefined): ModeProfile {
  const base = (kind && PROFILES[kind]) || DEFAULT_PROFILE;
  if (!customLayer || (customLayer.minValue === undefined && customLayer.maxPerMinute === undefined)) return base;
  return {
    ...base,
    // one number for every tag: the user asked for this much quiet (or this much help)
    ...(customLayer.minValue !== undefined ? { minValue: { default: customLayer.minValue } } : {}),
    ...(customLayer.maxPerMinute !== undefined ? { maxPerMinute: customLayer.maxPerMinute } : {}),
    own: {
      ...(customLayer.minValue !== undefined ? { minValue: true as const } : {}),
      ...(customLayer.maxPerMinute !== undefined ? { maxPerMinute: true as const } : {}),
    },
  };
}

/** The headings of the summary and export for this kind of call. */
export function modeSummaryShape(kind: MemoryKind | undefined): SummaryShape {
  return { heading: Kinds.headings(kind), followUp: Kinds.followUp(kind) };
}

/** The loose must-cover template of a kind of call (empty when the kind has none). The user's own list always wins. */
export function modeMustCoverTemplate(kind: MemoryKind | undefined): readonly string[] {
  return kind === "client" ? DISCOVERY_TEMPLATE : [];
}
