// Numbers that tune the engine and that nobody needs to change: they were settings until 0.0.5. What a person may want to change is a setting
// (config/defaults.yaml). To try another number, edit it here and run the tests.
export const TUNING = {
  stt: {
    utteranceEndMs: 1000, // Deepgram utterance_end_ms (docs: min 1000, needs interim_results; the app does not act on UtteranceEnd, so this does not change lag)
    keepAliveMs: 5000, // socket keep-alive interval (Deepgram closes after ~10 s of silence)
    flushFallbackMs: 800, // handle buffered finals if no speech_final arrives within this time (a backstop: speech_final normally comes first)
    joinWindowMs: 1500, // a short fragment of the other side without an end mark is glued to the next one within this time (split questions)
    ringMs: 2000, // audio kept while the socket is down and replayed on reopen or switch
    // This many failures within the window = "repeated failure": switch to the fallback provider. With no fallback left, Wingman keeps reopening the
    // same provider (backoff up to 10 s, red bar); only 401/402/quota ends the call.
    circuit: { failures: 3, windowMs: 10_000 },
  },
  /** The answer call: every model of llm.reflex uses these. */
  reflex: {
    timeoutMs: 6000, // hard abort when there is no complete answer by then
    maxTokens: 320, // a full reply in Hebrew takes about 250 (a letter costs more there than in English); at 200 most lost the end of their extra lines
    maxRetries: 0, // SDK retries (0: a late answer is worthless)
    effort: "low" as "low" | "medium" | "high",
    thinking: false as boolean,
    cache: "1h" as "off" | "5m" | "1h", // prompt cache TTL
  },
  circuitFailures: 3, // AI failures within 10 s that open the circuit (llm.circuit.cooldownMs is how long it stays open)
  /** When a service counts as slow. */
  health: {
    slowMs: 2500, // median of the last 8 first-tag times above this = "AI slow" (amber; late answers are dropped by reflex.dropStaleMs). Haiku is ~0.9 s normally
    slowSttMs: 1500, // speech-to-text final lag p50 above this = amber "STT slow"
    minSamples: 3, // samples needed before a latency verdict
  },
  /** The call memory. */
  memory: {
    everySeconds: 20, // at most one update this often ...
    minNewWords: 25, // ... and only when this many new words were said
    budgetTokens: 1800, // largest size of the memory text in a model call
    rawTailTokens: 1200, // largest size of the newest transcript lines in a model call
  },
  observerWindowMs: 40_000, // how much of the call the observer sees as lead-in
  /** Answers to the user's own questions. */
  assist: {
    classifyTimeoutMs: 3000, // give up on "asking Wingman or the other person?" after this long and fall back to the local rules
    protectThemMs: 5000, // no answer for the user within this long after a card for the other side's question (short, so a question right after a hint card is not skipped)
  },
  cardWindowMs: 60_000, // the window that cards.maxPerMinute counts in
  watchdog: {
    silentThemMs: 8000, // the other side silent this long while the user talks = "not hearing the other side"
    silentPeak: 0.01, // peak (0-1) above which the other side counts as sound
    micSilentMs: 10_000, // microphone silent this long after listening starts = "MIC SILENT"
    micPeak: 0.005, // peak (0-1) above which the microphone counts as sound
  },
  /** Speakers mode (audio.echo.mode). */
  echo: {
    gatePeak: 0.02, // peak (0-1) of the other side that closes the microphone gate
    gateHangoverMs: 250, // the gate stays closed this long after their last sound (room echo tail). Longer clips your first words
    filterWindowMs: 2500, // a "me" line is compared with lines of the other side from this far back
    filterThreshold: 0.8, // share of the "me" line's words found in such a line = echo (lines under 3 words are never dropped)
    filterDelayMs: 700, // "me" lines wait this long so the matching line can arrive first
  },
  /** Saved call audio (src/recorder.ts). */
  record: {
    kbpsPerSide: 32, // Opus: clear speech at about 30 MB an hour for both sides
    keepDays: 30, // deleted after this unless the user pressed Keep (shared/call-audio.cjs has the same number)
    minFreeBytes: 300 * 1024 * 1024, // less free space than this: the recording stops, so the transcript still has room
    sleepGapMs: 10_000, // no work for this long = the computer slept: the gap is left out of the file
  },
  notesTimeoutMs: 8000, // a live-notes call that takes longer is aborted and the round is skipped
  summaryTimeoutMs: 20_000, // never hold up the end of the call longer than this; the summary then finishes in the background
  reminders: { firstAfterMin: 15, everyMin: 10 }, // uncovered must-cover items
  recentMin: 3, // tips and the self-check read the last minutes of the call
  tips: {
    wrapUpAfterMin: 20, // missed must-cover items are nudged once at a wrap-up phrase or after this many minutes (Classic engine; Live reading waits for the closing)
    timeoutMs: 10_000,
  },
  flow: { topicEveryMs: 45_000, timeoutMs: 6000 }, // the "who is discussing what" line
  selfCheck: { minGapMs: 8000, timeoutMs: 6000 }, // AI checks of what the user said
  overlay: {
    rewindSeconds: 30, // how far back the rewind key shows
    restartMax: 2, // reopen the answer window this many times if it crashes
  },
};
