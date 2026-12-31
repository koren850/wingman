// The moment engine wired to the call (moments.engine = v2). Shared by both ways to ask the model:
//   1. Context and presentation: momentContext (buildContext with the call memory), decideMoment (the scheduler: minimum value, aim, novelty,
//      per-minute cap, late and stale drops), momentCard (the card row v2), usage and SKIP rows.
//   2. The routing decision for a finished line from the other side (routeThem), the "AI paused" state, and the first memory seed.
//   3. Intake of a finished line (keepFeatures) and the language of the turn.
// The direct path (a strong hint) is in question-moment.ts, the observer path (lines without a clear question) in moments-observer.ts.
// The model decides meaning; this file decides timing, budgets, safety and fallbacks. A hint from the old gate never silences a line.
import { noteModel, cardSched, logDecision, type Card } from "./cards.ts";
import { classifyFinal } from "../langwatch.ts";
import { st, callKind } from "./state.ts";
import {
  S,
  log,
  cost,
  sup,
  tracker,
  transcript,
  speakers,
  brief,
  briefArg,
  contextNotes,
  attachFiles,
  interview,
  prepared,
  bank,
  intake,
  schedCfg,
  ctxBudgets,
  sharedCtx,
  breakers,
  PROMPT_V,
  UI_LANG,
} from "./boot.ts";
import { getProfile, nameRegex, nameWords, userName } from "../profile.ts";
import { buildContext, type ContextOutput, type RawLine } from "../context/build.ts";
import { buildMomentPrompt, type BankCandidate } from "../moments/prompt.ts";
import { createAdmission, type Admission, type DecideInput } from "../moments/admission.ts";
import { normalizeTagRows, parseTags, pickLabel, type CardSrc } from "./cards-v2.ts";
import { learnedOffsets, noteCallEnd } from "../moments/learn.ts";
import { modeInstructions } from "../moments/modes.ts";
import { estimateTokens } from "../context/budget.ts";
import type { TurnFeatures } from "../moments/intake.ts";
import type { HintLevel, Moment, MomentSource, MomentTag } from "../moments/types.ts";
import { type MomentRole } from "../moments/run.ts";
import { lineForAnother } from "../moments/floor.ts";
import { seedForCall } from "../session/callseed.ts";
import { PEOPLE_FILE } from "../session/people.ts";
import { CALLS, USER_DATA } from "../env.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isEmptyMemory } from "../session/types.ts";
import { evidence, uncovered, whomOf } from "../grounding.ts";
import { elsewhere } from "../coverage.ts";
import { OWN_NAME, SOURCE_BREAK, ownHeadings } from "../headings.ts";
import { guardDid, guardGrounded } from "../guards.ts";
import { backedBy } from "../support.ts";
import { leakedTag, wrongLanguage, wrongTextLanguage, langOf } from "../reflex.ts";
import { STALL_TIER, type BankCard } from "../bank.ts";
import { frameText } from "../frame.ts";
import { describe, ProviderError } from "../providers/errors.ts";
import { health, healthClear, survived } from "./out.ts";
import { ht } from "../htext.ts";
import { momentRoute, type MomentRoute } from "./rules.ts";
import { llmFailed, clearAiBar, refreshSignals, currentPause, v2Active } from "./degrade.ts";

// ---------------------------------------------------------------- routing
export const isSlow = () => sup.rung === 1;
/** Where a finished line from the other side goes. `hint` is the frozen legacy gate (strong, weak, none). */
export function routeThem(hint: HintLevel): { route: MomentRoute; why: string } {
  const paused = !!currentPause();
  // An old-gate question while paused still gets the old path (bank, calc, stall line); a line without a cue has nothing to do offline.
  const r = momentRoute({
    v2: v2Active(),
    hint: paused && hint === "weak" ? "strong" : hint,
    paused,
    slow: isSlow(),
    observerShed: cost.shed("observer"),
    observerOn: S.moments.observerPerMinute > 0,
  });
  return r;
}

// ---------------------------------------------------------------- memory seed
let seeded = false;
/** The memory starts from the prepared meeting (agenda, notes). The pre-meeting digest (another package) replaces it with a richer one. Safe to call often. */
export function ensureSeeded(): void {
  if (seeded) return;
  seeded = true;
  if (st.m.mem.ver > 0 || !isEmptyMemory(st.m.mem)) return; // the memory loop already set it (a resumed call, or a patch came first)
  try {
    const facts = [...contextNotes];
    if (!facts.length && !brief?.mustCover?.length) return;
    st.m.mem = seedForCall({
      mustCover: brief?.mustCover ?? [],
      ...(brief?.who ? { who: brief.who } : {}),
      notes: facts,
      ...(briefArg ? { briefFile: briefArg } : {}),
      now: Date.now(),
      pastCalls: S.context.pastCalls,
      callsDir: CALLS,
      peopleFile: join(USER_DATA, PEOPLE_FILE),
      callId: log.id,
    });
  } catch (e) {
    survived("moments.seed", e);
  }
}

// ---------------------------------------------------------------- context
/** The newest transcript lines as raw lines for the context builder. */
export function rawTail(n = 40): RawLine[] {
  return transcript.slice(-n).map((l) => {
    const who = l.ch === "them" ? speakers.current(l.who) : undefined;
    return { side: l.ch, text: l.text, at: l.at, ...(who?.name ? { name: who.name } : {}), ...(who ? { spk: who.spk } : {}) };
  });
}
export const toCandidates = (cands: readonly { card: BankCard }[] = []): BankCandidate[] =>
  cands.slice(0, 3).map((c) => ({ id: c.card.id, title: c.card.title, say: c.card.say }));

/** Says which language to write in: the rules ask for the language of the question, and the small model sometimes misses it. sayAllowed then drops the
 *  card, and the user gets no answer. The same reference as sayAllowed, and nothing for a language that langOf cannot tell apart. */
export function languageLine(question: string, callLang: "he" | "en" | undefined = st.m.lang): string | undefined {
  const lang = noGuardFor(question) ? undefined : (langOf(question) ?? callLang);
  return lang && `Write SAY, LABEL, ABOUT, WHY and MORE in ${lang === "he" ? "Hebrew" : "English"} only.`;
}
/** The input of one moment or observer call. `trigger` is the text that caused it, `question` its newest line. */
export function momentContext(
  role: MomentRole,
  trigger: string,
  lines: RawLine[],
  cands: readonly BankCandidate[] = [],
  question: string = trigger,
): ContextOutput {
  ensureSeeded();
  const m = st.m.mem;
  const frame = frameText(tracker.current);
  const roster = m.roster.map((p) => ({ name: p.name, side: p.side, ...(p.role ? { role: p.role } : {}) }));
  const kind = callKind();
  const roleInstructions = buildMomentPrompt({ userName: userName(), roster, bankCandidates: cands, kind });
  // The mode text (practice interview coaching) comes on top of the 900 token budget of the rules, so it never cuts the call data.
  const extra = estimateTokens(modeInstructions(kind));
  const budgets = extra ? { ...ctxBudgets, [role]: { ...ctxBudgets[role], roleInstructions: ctxBudgets[role].roleInstructions + extra } } : ctxBudgets;
  return buildContext({
    role,
    roleInstructions: frame
      ? `${roleInstructions}\n\nCall frame (made by a small model, may be wrong): ${frame.replace(/\s+/g, " ").slice(0, 300)}`
      : roleInstructions,
    memory: m,
    rawLines: lines,
    trigger,
    // The last thing the model reads. Without a card list it still tried BANK, took it back in words, and the answer under those words was lost.
    ending: [
      // The observer's trigger holds every line since its last look, often with a question the user has answered by now.
      role === "moment"
        ? "The card is about the text in the trigger; earlier questions are only background."
        : "Take the newest line first; what the user already answered or said is closed.",
      cands.length ? "" : "There are no bank cards for this: do not write BANK.",
      "Begin with the verdict word, no remark before it.",
      languageLine(question) ?? "",
    ]
      .filter(Boolean)
      .join(" "),
    budgets,
    shared: sharedCtx,
  });
}

// ---------------------------------------------------------------- scheduler
export type { Admission, DecideInput } from "../moments/admission.ts";
/** The names of the other people in the call: from the call memory, and those given to the voices. */
const othersInCall = (): string[] => [
  ...st.m.mem.roster.filter((p) => p.side !== "me").map((p) => p.name),
  ...transcript
    .slice(-30)
    .filter((l) => l.ch === "them")
    .map((l) => speakers.current(l.who)?.name ?? "")
    .filter(Boolean),
];
/** The admission of the running call (moments/admission.ts), on the shared state in st.m.sched. */
const admission = createAdmission({
  now: () => Date.now(),
  cfg: schedCfg,
  state: { get: () => st.m.sched, set: (s) => void (st.m.sched = s) },
  facts: () => ({
    topic: st.m.mem.topic.now,
    memVer: st.m.mem.ver,
    kind: callKind(),
    directTurn: st.m.direct,
    observerTurn: st.m.obs,
    lines: transcript.slice(-30).map((l) => ({ side: l.ch, text: l.text, at: l.at })),
    namesUser: (t) => nameRegex().test(t),
    forAnother: (t) => lineForAnother(t, othersInCall(), [...nameWords(), ...st.m.mem.roster.filter((p) => p.side === "me").map((p) => p.name)]),
  }),
  learned: learnedOffsets,
  decided: (m, d, kind) => logDecision(m, d, kind, KIND[m.tag]),
  shown: (id, tag) => cardSched.know(id, tag),
});
/** Runs the scheduler on a moment. */
export const decideMoment = (m: Moment, o: DecideInput): Admission => admission.decide(m, o);
/** The user rated a card (useful, not useful or "fewer like this"). Three "not useful" in a row for one kind raise that kind's minimum VALUE for the rest of the call, for direct,
 *  observer and other cards alike (one scheduler state). A "fewer" rating raises it at once. */
export function noteFeedback(cardId: string, rating: "useful" | "not-useful" | "fewer"): void {
  applyFeedback([{ id: cardId, rating }]);
}
/** Rows of tags.jsonl (the whole file or only new rows; objects as the overlay writes them, `{id|cardId, rating|useful}`, or already normalised). A rating already applied is skipped,
 *  a changed one counts again. Called by the layer that reads tags.jsonl (coach.ts). Returns how many ratings were applied. */
export function applyFeedback(rows: readonly unknown[]): number {
  try {
    const norm = normalizeTagRows(rows);
    const tags = new Map(norm.map((r) => [r.id, cardSched.tagOf(r.id)] as const));
    const n = cardSched.applyFeedback(norm);
    if (n) log.write("events", { type: "cards.feedback", rows: n, boost: st.m.sched.boost, tags: Object.fromEntries([...tags].filter(([, t]) => t)) });
    return n;
  } catch (e) {
    survived("moments.feedback", e);
    return 0;
  }
}

/** The call is over: the negative ratings of this call (per kind of card) go to learn.json (counts only), once. Safe to call twice. */
let learnedThisCall = false;
/** After the call: the ratings of this call go into the learn file, once. */
export function endCallLearning(): void {
  if (learnedThisCall) return;
  learnedThisCall = true;
  try {
    // Ratings given in the last seconds were not read by the coach tick yet.
    try {
      applyFeedback(parseTags(readFileSync(join(log.dir, "tags.jsonl"), "utf8")));
    } catch {
      /* no ratings file */
    }
    const counts = cardSched.negatives();
    const state = noteCallEnd(counts);
    log.write("events", { type: "learn.call", negatives: counts, calls: state.calls, raised: Object.keys(learnedOffsets()) });
  } catch (e) {
    survived("moments.learn", e);
  }
}

// ---------------------------------------------------------------- cards
const KIND: Record<MomentTag, NonNullable<Card["kind"]>> = {
  SKIP: "fact",
  ANS: "answer",
  BANK: "answer",
  STALL: "answer",
  REPLY: "prompt",
  PROMPT: "prompt",
  CHECK: "check",
  TERM: "fact",
  NOTE: "fact",
};
const BADGE: Record<MomentTag, Card["badge"]> = {
  SKIP: "ai",
  ANS: "ai",
  BANK: "bank",
  STALL: "stall",
  REPLY: "ai",
  PROMPT: "ai",
  CHECK: "careful",
  TERM: "ai",
  NOTE: "ai",
};
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** The card row for a moment (a text card: ANS, REPLY, CHECK, TERM, PROMPT, NOTE). Bank and stall cards are made by the caller from the bank. */
export function momentCard(
  m: Moment,
  o: {
    id: string;
    turnId: string;
    question: string;
    ctx?: ContextOutput["record"];
    dim?: boolean;
    done?: boolean;
    bankTitle?: string;
    /** The card is the reply to a direct question. A suggested reply is then an answer: it is no "Ask: ..." line, and it may take the main place as an answer does. */
    direct?: boolean;
    place?: Pick<Card, "placement" | "placementWhy">;
  },
): Card {
  // WHY and MORE follow the language of the card. A line in the other language (an English caution under a Hebrew card) is dropped, not shown.
  const ref = langOf(m.say) ?? langOf(o.question) ?? st.m.lang;
  const same = (t: string) => !ref || !wrongTextLanguage(ref, t);
  // The detail of a line to say is read out too: the same rule as for the line. A detail that is not backed is left out, the card stays.
  const spoken = m.tag === "ANS" || m.tag === "REPLY";
  const more = m.more.map(clean).filter((t) => t && same(t) && (!spoken || guardGrounded(t, ownMaterial(), `${o.question}\n${m.say}`).ok));
  const why = m.why && same(m.why) ? clean(m.why) : "";
  const label = pickLabel({ label: m.label, bankTitle: o.bankTitle, topic: st.m.mem.topic.now, say: m.say });
  const backed = spoken ? backedBy(m.say, [...ownSources(), ...profileSources()], o.question) : undefined;
  const val = KIND[m.tag] === "fact" ? (m.val ?? valOfRef(m.ref)) : undefined;
  return {
    id: o.id,
    turnId: o.turnId,
    badge: BADGE[m.tag],
    question: o.question,
    say: m.say,
    facts: more,
    at: Date.now(),
    kind: o.direct && m.tag === "REPLY" ? "answer" : KIND[m.tag],
    value: m.value,
    ...(why ? { why } : {}),
    ...(more.length ? { more } : {}),
    ...(m.ref ? { ref: m.ref } : {}),
    ...(label ? { label } : {}),
    ...(m.about ? { about: m.about } : {}),
    ...(val ? { val } : {}),
    ...(m.conf ? { conf: m.conf } : {}),
    ...(m.fit === false ? { fit: false } : {}),
    ...(srcOfRef(m.ref) ? { src: srcOfRef(m.ref) } : {}),
    ...(backed ? { backed } : {}),
    ...(o.ctx ? { ctx: { memV: o.ctx.memV, tokens: o.ctx.tokens, parts: o.ctx.parts } } : {}),
    ...(o.place?.placement ? { placement: o.place.placement } : {}),
    ...(o.place?.placementWhy ? { placementWhy: o.place.placementWhy } : {}),
    ...(o.dim ? { dim: true } : {}),
    ...(o.done ? { done: true } : {}),
  };
}
/** Where the fact behind a memory id comes from: a prepared item or the user's own note, or this call. Undefined for no id or an id the memory does not know. */
export function srcOfRef(ref: string | undefined): CardSrc | undefined {
  if (!ref) return undefined;
  const m = st.m.mem;
  const fact = m.facts.find((f) => f.id === ref);
  if (fact) return fact.src === "user" ? "you" : fact.src;
  if (m.mustCover.some((x) => x.id === ref)) return "brief";
  if ([...m.numbers, ...m.commitments, ...m.openQuestions, ...m.decisions, ...m.objections].some((x) => x.id === ref)) return "call";
  return undefined;
}
/** The value of a number the memory holds (a fact card that points at it shows the value on its chip), at most 4 words. */
export function valOfRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined;
  const n = st.m.mem.numbers.find((x) => x.id === ref);
  const v = n?.value.replace(/\s+/g, " ").trim().split(" ").slice(0, 4).join(" ").slice(0, 30);
  return v || undefined;
}
/** The same for a card from the bank (the model said BANK <id>, or the local scorer found it). */
export function bankMomentCard(
  c: BankCard,
  m: Moment,
  o: { id: string; turnId: string; question: string; ctx?: ContextOutput["record"]; place?: Pick<Card, "placement" | "placementWhy"> },
): Card {
  return {
    ...momentCard({ ...m, say: c.say, more: [] }, { ...o, bankTitle: c.title }),
    badge: "bank",
    say: c.say,
    facts: c.facts,
    more: undefined,
    kind: "answer",
    priority: STALL_TIER.has(c.id) || c.id.startsWith("stall-") || undefined,
  };
}
/** The price, date and promise guards read English and Hebrew only. A call, or a line, in another language gets no line to say. Unknown is not "other". */
export const noGuardFor = (question: string) => st.stt.unsupportedLang || classifyFinal(question) === "latin";
/** The model's text may be shown to the user only if it carries no price, date or promise of its own (ANS and REPLY are lines the user may say aloud). */
/** `langOfLine`: the text that sets the language, when it is more than the question ("אנחנו רוצים להעביר את האתר" + "WordPress?"). */
export function sayAllowed(m: Moment, question: string, callLang: "he" | "en" | undefined = st.m.lang, langOfLine = question): { ok: boolean; why?: string } {
  const spoken = m.tag === "ANS" || m.tag === "REPLY";
  if (spoken && leakedTag(m.say)) return { ok: false, why: "leaked-tag" };
  if (spoken && noGuardFor(question)) return { ok: false, why: "unsupported-language" };
  if (m.tag === "ANS" && wrongLanguage(langOfLine, m.say)) return { ok: false, why: "language" };
  // Every text card follows the language of what was asked, else of the call: a Hebrew "careful" card in an English call is noise (in a recorded run: 6% of cards).
  const ref = langOf(langOfLine) ?? callLang;
  if (m.tag !== "ANS" && m.say && ref && wrongTextLanguage(ref, m.say)) return { ok: false, why: "language" };
  if (!spoken) return { ok: true };
  // A figure, date or promise may stay only when the user's own material states it about the same thing (grounding.ts). Anything else is still a stall.
  const mine = ownMaterial();
  // "Included" or "free" about our own offer needs the notes, however sure the model is. What it knows about others ("Cloudflare includes SSL") and a
  // candidate's own story in an interview only need it to be sure.
  if (m.tag === "ANS" && uncovered(m.say, mine, question, m.conf === "low") && (m.conf === "low" || !(interview || elsewhere(m.say, mine, question))))
    return { ok: false, why: "guard:uncovered" };
  const did = interview ? { ok: true } : guardDid(m.say, mine); // a candidate tells what they did
  if (!did.ok) return { ok: false, why: `guard:${did.rule}` };
  const own = guardGrounded(m.say, mine, question);
  return own.ok ? { ok: true } : { ok: false, why: `guard:${own.rule}` };
}
/** The user's own text for this call: typed notes, the brief, background files, the facts the user or the brief gave, the prepared cards and what the user said in this call. Never what the other side said. */
export function ownMaterial(): string {
  const texts = ownSources().map((s) => s.text);
  return [...ownNames(texts), ...texts].join(`\n${SOURCE_BREAK}\n`);
}
let named: { key: string; seen: Map<string, string[]> } | undefined;
/** The headings that name the user or the user's own business (from the profile): "# Rocket Studio" is not another client. Each text is read once. */
function ownNames(texts: readonly string[]): string[] {
  const p = getProfile();
  // the first sentence says who they are, the rest may name clients; "for Globex" in it is a client too
  const business = p.business.split(/[\n;]|\.(?=\s|$)/)[0]!;
  const names = [p.name, ...p.spellings, whomOf(business).length ? "" : business].filter(Boolean);
  if (!names.length) return [];
  const key = names.join("\n");
  if (named?.key !== key || named.seen.size > 500) named = { key, seen: new Map() };
  const seen = named.seen;
  const found = texts.filter((t) => t.includes("\n") || t.includes(":")).flatMap((t) => seen.get(t) ?? seen.set(t, ownHeadings(t, names)).get(t)!);
  return [...new Set(found)].map((n) => OWN_NAME + n);
}
/** What the profile says about the user and their business. It can back a plain claim ("we do hosting"); the guards of figures do not read it. */
const profileSources = () => [getProfile().about, getProfile().business].filter(Boolean).map((text) => ({ from: "profile", text }));
/** The same, with where each part comes from. */
function ownSources(): { from: string; name?: string; text: string }[] {
  const m = st.m.mem;
  const mine = transcript
    .slice(-80)
    .filter((l) => l.ch === "me")
    .map((l) => l.text);
  const as = (from: string, texts: readonly string[]) => texts.filter(Boolean).map((text) => ({ from, text }));
  // The notes of the plan are one text that was cut into lines, so a heading in it stands above the lines after it. The copies of single lines
  // (in contextNotes and in the memory) are left out: they have lost their heading.
  const planNotes = (brief?.notes ?? []).join("\n");
  const files = attachFiles.filter((f) => !f.theirs);
  const documents = [planNotes, ...files.map((f) => f.text)].map(clean);
  const isCopy = (text: string) => documents.some((d) => d.includes(clean(text)));
  return [
    ...as(
      "notes",
      contextNotes.filter((t) => !isCopy(t)),
    ),
    ...as("plan", [brief?.goal ?? "", planNotes, ...(brief?.mustCover ?? [])]),
    ...files.flatMap((f) => as("background", [f.name, f.text]).map((s) => ({ ...s, name: f.name }))),
    ...m.facts.filter((f) => f.src === "user" || (f.src === "brief" && !f.theirs && !isCopy(f.text))).map((f) => ({ from: `memory:${f.id}`, text: f.text })),
    ...as(
      "plan",
      // the agenda Prepare's model wrote is not the user's words
      m.mustCover.map((x) => x.text).filter((t) => !prepared?.agenda.includes(t)),
    ),
    // the title says what a card is about ("Hosting: from $50 per month")
    ...(bank ?? []).flatMap((c) =>
      as(`prepared:${c.id}`, [c.say, ...c.facts, c.en?.say ?? "", ...(c.en?.facts ?? [])]).map((s) =>
        c.title ? { ...s, name: c.title, text: `${c.title}: ${s.text}` } : s,
      ),
    ),
    ...as("you", mine),
  ];
}
/** Which of the user's own lines back the figures of a line to say. Written to events.jsonl, so a wrong figure can be traced to its source. */
export function logEvidence(turnId: string, say: string, question: string) {
  if (!/\p{Nd}/u.test(say)) return;
  const sources = ownSources();
  const found = evidence(say, ownMaterial(), question).map((e) => ({
    ...e,
    line: e.line.slice(0, 200),
    from: sources.find((s) => s.text.includes(e.line))?.from ?? "",
  }));
  if (found.length) log.write("events", { type: "claim.backed", turnId, found });
}

// ---------------------------------------------------------------- logs and cost
/** A SKIP (or a drop) with its reason, so a miss can be measured later. */
export function logMomentRow(
  type: "moment.skip" | "moment.drop" | "moment.chip" | "moment.invalid" | "moment.retry",
  turnId: string,
  source: MomentSource,
  why: string,
  extra: Record<string, unknown> = {},
) {
  log.write("events", { type, turnId, source, why, ...extra });
}
/** Books the usage of a finished (or aborted) call. */
export function bookMomentUsage(
  role: MomentRole,
  turnId: string,
  d: { usage: unknown; providerMetadata: unknown; model: string },
  rec?: ContextOutput["record"],
  aborted = false,
) {
  const c = cost.addLlm(role, d.model, d.usage, d.providerMetadata);
  log.write("usage", {
    role,
    model: d.model,
    prompt: PROMPT_V,
    turnId,
    usage: d.usage,
    providerMetadata: d.providerMetadata,
    usd: c.usd,
    roleTotalUsd: cost.roles[role].usd,
    ...(rec ? { ctx: rec } : {}),
    ...(aborted ? { aborted: true } : {}),
  });
}
/** A model call worked: the failure state of the model goes back to normal. */
export function noteMomentOk(model: string) {
  st.q.reflexErrors = 0;
  st.m.lastFailKind = undefined;
  healthClear("ai");
  clearAiBar(model);
  breakers.get(model)?.success();
  sup.noteLlmOk();
  refreshSignals();
}
/** Counts a failed observer call. Two in a row raise the same amber "AI not answering" bar as the direct path (a success clears it). */
export function countFailure(e: ProviderError) {
  if (++st.q.reflexErrors >= 2) health("ai", "amber", ht(UI_LANG, "ai.silent"), String(e?.message ?? e));
}
/** A failed call: the model's health (breaker, ladder) and the reason for the paused bar. */
export function noteMomentFail(model: string, e: ProviderError) {
  st.m.lastFailKind = e?.kind;
  llmFailed(model, e);
}
/** Another model of the fallback chain took over a turn: it is logged, and the card names the model that really answered. */
export function noteMomentSwitch(turnId: string, from: string, to: string, e: ProviderError) {
  noteModel(turnId, to);
  log.write("events", { type: "llm.switch", turnId, from, to, kind: e.kind });
  console.log(`\n↪ AI ${from} -> ${to} (${describe(e)})`);
}

// ---------------------------------------------------------------- lines from the user
/** Language of the newest line with letters (for the card texts of this turn). */
export function noteLang(l: "he" | "en" | undefined) {
  if (l) st.m.lang = l;
}
/** Intake: a structural noise filter. Gives the features of a kept line (the speed hint reads them), or undefined for a dropped one. */
export function keepFeatures(side: "me" | "them", text: string, at: number, speaker?: string): TurnFeatures | undefined {
  const r = intake.accept({ text, side, at, ...(speaker ? { speaker } : {}) });
  if (!r.keep) {
    log.write("events", { type: "intake.drop", side, why: r.why, text: text.slice(0, 80) });
    return undefined;
  }
  if (r.features.lang === "he" || r.features.lang === "en") noteLang(r.features.lang);
  return r.features;
}
/** For tests and for run.ts at shutdown. */
export const _resetMoments = () => {
  seeded = false;
  cardSched.reset();
  learnedThisCall = false;
};
