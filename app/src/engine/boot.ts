// Everything the call needs before the first audio frame: settings, API keys (kept in memory only), the prepared brief and card bank, the call log folder,
// and the long-lived objects (cost meter, health supervisor, trackers). Importing this module starts the call's setup; it never imports another engine module.
// Why this is a module singleton: the engine is one process per call, so settings, keys and the call log are read once at import time and every
// engine module imports the result instead of passing a context around. Tests do not import this module: they exercise the pure modules
// (reflex, guards, degrade ladder) with injected inputs, and the whole engine as a child process on the scripted providers.
// A createEngine(settings) context would be the refactor if the engine ever had to run twice in one process.
import { createHash } from "node:crypto";
import { KEY_ENV_VARS } from "../keychain.ts";
import { requireKeys, CALLS, resolveUserPath, type KeyName } from "../env.ts";
import { EntitySpotter, loadSnapshot } from "../entities.ts";
import { loadBrief, confirmBrief, briefNotes, isInterview, briefCardsFile, type Brief } from "../brief.ts";
import { readPack } from "../pack.ts";
import { getProfile, checkProfile, userName, hebrewAddressRule } from "../profile.ts";
import { loadBank, stallCard, type BankCard } from "../bank.ts";
import { MeGate } from "../assist.ts";
import { parseClaim, type Claim } from "../claims.ts";
import { CappedTranscript } from "./capped.ts";
import { SpeakerBook, lineLabel, attendeeNames, type SpeakerInfo } from "../speakers.ts";
import { FlowTracker } from "../flow.ts";
import { buildPrefix } from "../reflex.ts";
import type { Channel } from "../providers/stt/types.ts";
import { effectiveKeyterms } from "../providers/stt/index.ts";
import { ModelRegistry, parseModelRef } from "../providers/llm.ts";
import { CardPipe } from "../relay.ts";
import { readDigestNear } from "../session/digest-file.ts";
import { CallLog, sweepLive } from "../log.ts";
import { PhoneRouter, isPhoneCall } from "../phone.ts";
import { loadSettingsOrExit, expandHome, resolveUiLanguage } from "../settings.ts";
import { ht } from "../htext.ts";
import { CostMeter } from "../cost.ts";
import { EchoFilter, MicGate } from "../echo.ts";
import { HealthSupervisor, CircuitBreaker } from "../health.ts";
import { FrameTracker } from "../frame.ts";
import { TipGate, type TimedLine } from "../tips.ts";
import { SelfCheckGate } from "../selfcheck.ts";
import { loadAttachments, confirmAttachments, backgroundBlock, backgroundChunks } from "../attachments.ts";
import { factsActive } from "./rules.ts";
import { Intake } from "../moments/intake.ts";
import { MOMENT_RULES } from "../moments/prompt.ts";
import { modeInstructions } from "../moments/modes.ts";
import { Observer } from "../moments/observer.ts";
import { schedulerConfig, type SchedulerConfig } from "../moments/scheduler.ts";
import { withSettings, DEFAULT_BUDGETS } from "../context/budget.ts";
import type { SharedContext } from "../context/build.ts";

export const args = process.argv.slice(2);
const loaded = loadSettingsOrExit(args);
export const { settings: S, profile } = loaded;
try {
  checkProfile();
} catch (e) {
  console.error(`Wingman: ${(e as Error).message}\nFix ~/.config/wingman/profile.yaml (or run: wingman profile set ...).`);
  process.exit(2);
} // an invalid user profile stops the call before it starts
/** Language of the status texts the user reads (health bars, ladder): ui.language, auto = Hebrew unless the call language is English. */
export const UI_LANG = resolveUiLanguage(S);
export const fileArg = S.run.file ?? undefined;
export const noAi = S.run.noAi;
export const discard = S.run.discard;
/** The v2 moment engine runs only with an AI: --no-ai keeps the prepared-card path whatever the setting says. */
export const momentsV2 = S.moments.engine === "v2" && !noAi;
export const REFLEX_MODELS = [S.llm.reflex.model, ...S.llm.reflex.fallbacks];
export const keyFile = expandHome(S.keys.file);
export const NO_KEY = new Set(["script", "scripted"]); // offline test doubles: providers that need no API key
export const keys = requireKeys(
  [
    ...new Set([
      S.stt.provider,
      ...(noAi
        ? []
        : [parseModelRef(S.llm.reflex.model).provider as KeyName, ...(S.summary.enabled ? [parseModelRef(S.summary.model).provider as KeyName] : [])]),
    ]),
  ].filter((k): k is KeyName => !NO_KEY.has(k)),
  keyFile,
);
for (const v of KEY_ENV_VARS) delete process.env[v]; // keys now live in `keys` (memory) only: no child of this process (audiotee, ffmpeg...) inherits them
export const registry = new ModelRegistry(keys);

/** S2: consent line. Names the cloud processing and the AI assistant, and offers an opt-out (settings privacy.consentText). */
export const CONSENT_SAY = S.privacy.consentText || ht(S.stt.language === "en" || S.stt.language === "he" ? S.stt.language : UI_LANG, "consent.line");
export const CONTROL = process.env.WINGMAN_CONTROL === "1";
if (S.privacy.requireConsentAck && !fileArg && !CONTROL && !process.stdin.isTTY) {
  console.error('"Ask me before listening starts" is on, and this call has no app window and no terminal to ask you in. It was not started.');
  process.exit(2);
}

// Prepared start: a brief saved by `pnpm brief` / the Plan, or --brief <file>; --no-brief skips it.
// Loading never uses a brief up and it never expires: confirmContext() retires latest.yaml once the call is live and has saved its first memory.
// A replay (--file) uses a brief only when --brief is given.
export const briefArg = args.includes("--brief") ? args[args.indexOf("--brief") + 1] : undefined;
export const noBrief = args.includes("--no-brief") || (!!fileArg && !briefArg);
export const brief: Brief | undefined = noBrief ? undefined : loadBrief(briefArg);
// Interview plan (kind "interview"): Wingman coaches the candidate. The plan's own prepared cards replace the agency bank, no "buy time"
// lines, no focus cap, and the AI answers technical and personal questions from the prep files (reflex.ts INTERVIEW_BLOCK).
export const interview = isInterview(brief);
// Phone mode: a phone call on speaker next to the Mac (plan note "Phone call on speaker" or WINGMAN_PHONE=1). Both voices come in on the
// microphone; diarization + loudness (phone.ts) decide which voice is the user. No system audio, no echo gate/filter.
export const PHONE = isPhoneCall(brief?.notes);
export const phone = PHONE ? new PhoneRouter() : undefined;
export const cardsFile = interview ? briefCardsFile(brief) : undefined;
export let bank: BankCard[];
try {
  bank = interview ? (cardsFile ? loadBank(cardsFile) : []) : loadBank();
} catch (e) {
  console.error(`Prepared cards ${cardsFile} not loaded: ${(e as Error).message}`);
  bank = [];
}
export const stall = stallCard(bank);
export const houseStyle = readPack("house-style.md");
// Names from the plan go first (the cap cuts the end of the list): "Dana Levi (Acme HR)" -> Dana, Levi, Acme.
export const keyterms = effectiveKeyterms(S, brief);
// Background files from the plan: read, not deleted (a plan can start the next call too). A replay / --no-brief never uses them.
export const attachFiles = noAi || noBrief ? [] : loadAttachments(S.attachments.maxChars);
/** Call is live and its first memory write worked: the single-Plan brief and files that were loaded are retired. A replay (--file) retires nothing. */
export function confirmContext(): void {
  if (fileArg) return;
  confirmBrief();
  confirmAttachments();
}
export const background = backgroundBlock(attachFiles);
/** Only the user's own files: what a line to say may take a price, a date or a promise from. */
export const ownBackground = backgroundBlock(attachFiles.filter((f) => !f.theirs));
// from Prepare, read once before the first model call
export const prepared = readDigestNear(noBrief ? undefined : briefArg);
export const prefix = buildPrefix(houseStyle, bank, "", background, interview);
/** Short id of the system prompt text sent to the model (first 8 hex of its sha256). Logged on model cards and usage rows so a bad card can be reproduced. */
export const PROMPT_V = createHash("sha256")
  .update(momentsV2 ? prefix + MOMENT_RULES + modeInstructions(interview ? "interview" : undefined) : prefix)
  .digest("hex")
  .slice(0, 8);
export let log: CallLog;
try {
  log = new CallLog({
    mode: fileArg ? "file" : "live",
    file: fileArg,
    model: S.llm.reflex.model,
    fallbacks: S.llm.reflex.fallbacks,
    prompt: PROMPT_V,
    stt: `${S.stt.provider} ${S.stt.model} ${S.stt.language}`,
    sttFallback: S.stt.fallback,
    profile,
    noAi,
    discard,
  });
} catch (e) {
  console.error(
    `Wingman cannot save this call: cannot create the calls folder (${(e as NodeJS.ErrnoException)?.code ?? (e as Error)?.message}). Check free disk space and the folder permissions: ${CALLS}`,
  );
  process.exit(2);
}
// Second path to the answer window: every cards row also goes to call.ts over a private socket, which hands it to the window. If cards.jsonl cannot
// be written (disk full, folder gone), the cards and the health bars still reach the screen. No socket (pnpm start alone) = disk only.
if (process.env.WINGMAN_OVERLAY_SOCK) {
  const pipe = new CardPipe(process.env.WINGMAN_OVERLAY_SOCK);
  pipe.send({ type: "call", id: log.id }); // first: the window follows this id, not the calls/latest link
  log.onCardRow = (row) => pipe.send(row);
}
sweepLive(CALLS, log.id); // live.jsonl (interim words) that a hard exit left in an older call folder
export const cost = new CostMeter(S.budget.prices, S.budget);
export const sup = new HealthSupervisor({
  tickMs: S.health.tickMs,
  recoverStableMs: S.health.recoverStableMs,
  slowMs: S.llm.reflex.slowMs,
  slowSttMs: S.health.slowSttMs,
  minSamples: S.health.minSamples,
});
// No pack is normal (a new user, the "empty" starter pack): the AI answers alone. A pack that cannot be read has already stopped the start (loadBank).
// Only without AI are no prepared cards a failure: then nothing is left that could answer.
sup.set({ noAi, bankFailed: noAi && bank.length === 0 && !interview });
export const breakers = new Map(
  REFLEX_MODELS.map((m) => [m, new CircuitBreaker({ failures: S.llm.circuit.failures, windowMs: 10_000, cooldownMs: S.llm.circuit.cooldownMs })]),
);
export const downUntil = new Map<string, number>(); // model -> epoch ms until which it is skipped (provider spend cap: 6 h; Infinity = failed to load at start)

export const transcript = new CappedTranscript<TimedLine & { ch: Channel; who?: SpeakerInfo }>(); // bounded by words (head and tail kept): an all-day call keeps memory flat
export const speakers = new SpeakerBook(); // the other side's voices (stt.speakers), numbered per call
export const lineOf = (l: { ch: Channel; text: string; who?: SpeakerInfo }) => `${lineLabel(l.ch, speakers.current(l.who))}: ${l.text}`; // the voice's name NOW, so a rename also fixes its earlier lines
export const flowOn = S.flow.enabled && S.stt.speakers;
export const flow = new FlowTracker();
export const contextNotes: string[] = [];
if (brief) contextNotes.push(...briefNotes(brief));
export const attendees = attendeeNames(brief?.who); // first names from the prepared meeting, for naming voices from their introductions
export const snapshot = factsActive({ factsEnabled: S.facts.enabled, interview }) ? loadSnapshot(resolveUserPath(S.facts.file)) : undefined;
export const spotter = snapshot
  ? new EntitySpotter(snapshot, { sslWarnDays: S.facts.sslWarnDays, minAliasLen: S.facts.minAliasLen, lang: UI_LANG })
  : undefined;
export const notesOn = S.notes.enabled && !noAi;
export const notesAbort = new AbortController(); // also used by tips; aborted in shutdown(): no notes call outlives the call
export let callStart = Date.now();
/** Tests only: the call started now. The virtual clock starts after boot.ts is imported, so without this every elapsed-time rule (wrap-up cue, time left) sees a huge call length. */
export const restartCallClock = (): void => void (callStart = Date.now());
export const tipsOn = S.tips.enabled && !noAi;
export const tracker = new FrameTracker();
export const tipGate = new TipGate({ minGapMs: S.tips.minGapMs, afterAnswerMs: S.tips.afterAnswerMs });
export const tipsGiven: string[] = [];
export const ECHO = S.audio.echo;
export const gate = new MicGate({ hangoverMs: ECHO.gateHangoverMs, peak: ECHO.gatePeak });
export const echo = new EchoFilter({ windowMs: ECHO.filterWindowMs, threshold: ECHO.filterThreshold });
export const meGate = new MeGate({ minGapMs: S.assist.minGapMs, maxPerMin: S.assist.maxPerMin, protectThemMs: S.assist.protectThemMs });
export const claims: Claim[] = getProfile()
  .claims.map((c) => parseClaim(c))
  .filter((c): c is Claim => !!c);
export const selfGate = new SelfCheckGate({ minGapMs: S.selfCheck.minGapMs });
export const ORPHAN_IDLE_MIN = 5;

// ---- Moment engine (moments.engine = v2). Built always (cheap); used only when momentsV2 is true. ----
export const intake = new Intake();
export const observer = new Observer(() => Date.now(), {
  perMinute: S.moments.observerPerMinute,
  contextMs: S.moments.windowSeconds * 1000,
});
export const schedCfg: SchedulerConfig = schedulerConfig(loaded);
// ctx.rawTailTokens is a ceiling for the moment and observer calls (their own budgets are smaller: 600 and 800 tokens, so a direct call stays cheap and fast);
// the memory jobs use it as it is.
const wanted = withSettings({ memoryTokens: S.memory.budgetTokens, rawTailTokens: S.ctx.rawTailTokens });
export const ctxBudgets = {
  ...wanted,
  moment: { ...wanted.moment, rawTail: Math.min(DEFAULT_BUDGETS.moment.rawTail, S.ctx.rawTailTokens) },
  observer: { ...wanted.observer, rawTail: Math.min(DEFAULT_BUDGETS.observer.rawTail, S.ctx.rawTailTokens) },
};
/** Block A of every v2 model call: the same bytes for every role, so the prompt cache hits. Background files become searchable chunks, not part of the prefix. */
export const sharedCtx: SharedContext = {
  profile: (() => {
    const P = getProfile(),
      u = userName();
    return [
      `The user is ${u} (${hebrewAddressRule(P)}).`,
      P.about ? `About ${u}: ${P.about}` : "",
      P.business ? `${u} also runs a business: ${P.business}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  })(),
  houseStyle,
  bankIndex: bank.map((c) => `- ${c.id}: ${c.title}`).join("\n"),
  filesWhole: true,
  digest: {
    roster: [],
    agenda: [],
    facts: [],
    // from Prepare. Read once, before the first model call, so block A keeps the same bytes. Drafts are never proof of a figure (ownMaterial skips them).
    likelyQuestions: prepared?.likelyQuestions ?? [],
    chunks: backgroundChunks(attachFiles),
  },
};
