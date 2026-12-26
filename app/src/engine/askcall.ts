// Engine side of "ask the call" and "Catch me up": gathers the live inputs (memory from session.json, the transcript, the usable models) and
// hands them to session/askflow.ts. The jobs themselves are in session/ask.ts.
import { bankIndex } from "../context/shared.ts";
import { userName, getProfile } from "../profile.ts";
import { loadMemory } from "../session/store.ts";
import { answerAsk, showRecap, type FlowDeps } from "../session/askflow.ts";
import type { AskEnv } from "../session/ask.ts";
import { ht } from "../htext.ts";
import type { ProviderError } from "../providers/errors.ts";
import { log, cost, notesAbort, registry, transcript, speakers, houseStyle, bank, UI_LANG, sharedCtx, contextNotes } from "./boot.ts";
import { usableModels, llmFailed } from "./degrade.ts";
import { emitCard, askLooking } from "./cards.ts";
import { st } from "./state.ts";
import { askError, askNoCall, askNothing, askOffline, recapEmpty } from "./strings.ts";
import { TUNING } from "../tuning.ts";

let seq = 0;
const lines = () =>
  transcript.map((l) => {
    const who = l.ch === "them" ? speakers.current(l.who)?.name : undefined;
    return { side: l.ch, text: l.text, ...(who ? { name: who } : {}) };
  });

/** The call memory: the live one (the engine keeps it current) unless the file on disk is newer (a restarted engine, a user edit). */
function freshest() {
  const disk = loadMemory(log.dir, Date.now()).mem;
  return st.m.mem.ver >= disk.ver ? st.m.mem : disk;
}

/** Models for ask and recap: the same chain as the reflex, minus any model whose circuit is open. Empty = AI unavailable. */
const models = () => (cost.llmState() === "capped" ? [] : usableModels());

function env(offline = false, onFail?: (e: ProviderError) => void): AskEnv {
  const p = getProfile();
  return {
    registry,
    models: offline ? [] : models(),
    signal: notesAbort.signal, // Stop aborts a running answer
    cfg: { timeoutMs: Math.min(TUNING.reflex.timeoutMs, 9000), maxTokens: 220, cache: TUNING.reflex.cache, effort: "low", thinking: false },
    memory: freshest(),
    lines: lines(),
    notes: contextNotes,
    shared: {
      rules: `You are Wingman, a live meeting assistant for ${userName()}. In the transcript "me" is ${userName()} and "them" is the other side.`,
      profile: [p.about, p.business].filter(Boolean).join("\n"),
      houseStyle,
      bankIndex: bankIndex(bank),
      digest: sharedCtx.digest,
      filesWhole: true,
      ...(sharedCtx.docs ? { docs: sharedCtx.docs } : {}),
    },
    labels: { offline: askOffline(), noCall: askNoCall(), nothing: askNothing() },
    onFail: (m, e) => {
      llmFailed(m, e);
      onFail?.(e);
    },
  };
}

const deps = (offline = false, onFail?: (e: ProviderError) => void): FlowDeps => ({
  env: () => env(offline, onFail),
  emit: emitCard,
  log: (stream, row) => log.write(stream, row),
  addCost: (role, model, usage, meta) => cost.addLlm(role, model, usage, meta),
  now: () => Date.now(),
  seq: () => ++seq,
  labels: { offline: askOffline(), noCall: askNoCall(), nothing: askNothing(), error: askError(), recapEmpty: recapEmpty() },
  recapLabel: (k) => ht(UI_LANG, `recap.${k}`),
});

/** A question about the call (typed, or spoken after the ask key). Always ends in a card. `offline`: skip the model (it just failed); answer from the notes. */
export function askTheCall(question: string, o: { offline?: boolean; onFail?: (e: ProviderError) => void } = {}): Promise<void> {
  if (st.call.shuttingDown) return Promise.resolve();
  askLooking(true);
  return answerAsk(deps(!!o.offline, o.onFail), question);
}
/** Ctrl+Opt+U / the `recap` control command. */
export function catchMeUp(): Promise<void> {
  if (st.call.shuttingDown || !st.call.consented) return Promise.resolve();
  return showRecap(deps());
}
