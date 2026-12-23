// The memory loop (Wingman v2): the part of the engine that "learns like a Claude session".
// It reads new transcript lines (both sides), asks a small model for a patch, applies the patch to the call memory (session/), saves
// session.json and tells the UI. It never blocks a card: a direct question reads the memory as it is now plus the lines the updater has not seen yet.
//
// This file has no globals and no clock of its own: everything comes in through MemoryDeps, so tests run it on the virtual clock with a fake model.
// engine/coach.ts is the one place that wires it to the live call (boot.ts singletons).
//
// When the updater runs (see tick):
//   periodic  every memory.everySeconds (20) when at least memory.minNewWords (25) new words came in
//   event     at once, but not within minGapSeconds (8) of the last run: a digit, a "?" from the STT, a new token after a speaker change,
//             a long line, a question open for 20 s, a topic-shift hint from a moment call, a pause of more than 4 s after long speech.
//             These hints use no word list and no capital letters, so they work the same in Hebrew and English. They only wake the updater;
//             what the call means is the model's job.
//   compact   every memory.compactEveryMinutes (6), or when the render goes over its budget, or when a list is nearly full (once a minute at most)
// Cost guard: at most memory.maxPerHour updater calls an hour (240 is about $0.05 at the planned price of $0.0002 a call).
// Fallback: after 3 failures in a row the updater rests for a minute and tries again. The memory keeps its last good state, the file stays valid.
import { buildContext, modelMessages, oldestThatFit, type ContextOutput, type RawLine, type SharedContext } from "../context/build.ts";
import { withSettings, type Budgets } from "../context/budget.ts";
import { voiceNumber } from "../speakers.ts";
import { callLanguage } from "../calllang.ts";
import { sameName } from "../session/people.ts";
import { applyPatch } from "../session/patch.ts";
import { lostOnCompact, restoreLost } from "../session/safety.ts";
import { matchRoster } from "../context/names.ts";
import { MEMORY_UPDATER_INSTRUCTIONS, COMPACTOR_INSTRUCTIONS } from "../session/prompt.ts";
import { renderMemoryDetailed } from "../session/render.ts";
import { CAPS } from "../session/caps.ts";
import { toView } from "../session/view.ts";
import { ARCHIVED_LISTS, type MemoryView, type SessionMemory } from "../session/types.ts";
import { spokenNumbers } from "../claims.ts"; // only for interview calls (deps.localNumbers); the v2 path does not use its unit list
import { generateOnce, providerOptionsFor, cacheOptionsFor, temperatureFor, type ModelRegistry } from "../providers/llm.ts";
import type { generateText } from "ai";
import { wordCount } from "../text-util.ts";

// ---------------------------------------------------------------- settings
export type MemoryConfig = {
  enabled: boolean;
  everySeconds: number;
  minNewWords: number;
  /** Least time between two updater runs, event or not. */
  minGapSeconds: number;
  compactEveryMinutes: number;
  budgetTokens: number;
  rawTailTokens: number;
  /** A question that is still open after this long wakes the updater (it may be answered, or may need a prompt). */
  questionOpenSeconds: number;
  /** Silence after this long, following at least longSpeechWords new words, wakes the updater. */
  pauseSeconds: number;
  longSpeechWords: number;
  /** An open item with no new line for this long may get a PROMPT card. */
  silencePromptSeconds: number;
  timeoutMs: number;
  compactTimeoutMs: number;
  /** Updater calls an hour. Beyond this the periodic and event runs wait (compaction has its own, smaller cap). */
  maxPerHour: number;
  maxCompactPerHour: number;
  model: string;
};
/** The `memory.*` settings in config/defaults.yaml have the same values. The numbers that are not there (gaps, caps, timeouts) are only here. */
export const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  enabled: true,
  everySeconds: 20,
  minNewWords: 25,
  minGapSeconds: 8,
  compactEveryMinutes: 6,
  budgetTokens: 1800,
  rawTailTokens: 1200,
  questionOpenSeconds: 20,
  pauseSeconds: 4,
  longSpeechWords: 40,
  silencePromptSeconds: 6,
  timeoutMs: 8000,
  compactTimeoutMs: 15000,
  maxPerHour: 240,
  maxCompactPerHour: 20,
  model: "anthropic:claude-haiku-5-5",
};
/** The `memory.*` settings. A missing value, or one of the wrong type, falls back to the default. */
export function memoryConfigFrom(settings: unknown, fallbackModel?: string): MemoryConfig {
  const raw = ((settings as { memory?: unknown } | undefined)?.memory ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULT_MEMORY_CONFIG };
  if (fallbackModel) out.model = fallbackModel;
  for (const k of Object.keys(DEFAULT_MEMORY_CONFIG) as (keyof MemoryConfig)[]) {
    const v = raw[k];
    if (typeof v === typeof DEFAULT_MEMORY_CONFIG[k] && (typeof v !== "number" || Number.isFinite(v)) && (typeof v !== "string" || v)) out[k] = v;
  }
  return out as MemoryConfig;
}

/** True when the call runs on the v2 engine (setting `moments.engine: v2`). */
export const engineV2 = (settings: unknown): boolean => (settings as { moments?: { engine?: unknown } } | undefined)?.moments?.engine === "v2";

// ---------------------------------------------------------------- types
export type MemRole = "memory" | "compact";
/** `long`: the answer before this one was cut off, so this one may be longer. */
export type MemoryRequest = { role: MemRole; ctx: ContextOutput; signal: AbortSignal; timeoutMs: number; long?: boolean };
export type MemoryReply = { text: string; usage?: unknown };
/** What woke the updater (see the list at the top). "manual": other code asked for it (noteEvent). */
export type TriggerKind = "number" | "name" | "question" | "topic" | "pause" | "length" | "turn" | "manual";
/** Said to the updater only when a voice has no name yet, so a call with named voices reads as before. */
const UNNAMED_VOICES =
  'A voice with no name yet is labelled "them (Speaker N)". For what that voice said or promised, set who to "Speaker N", never "them". Do not add it to the roster.';
/** Said only in a Hebrew call: the updater wrote its items in English, and the Hebrew summary then listed each decision and task twice. */
const HEBREW_VALUES =
  'The people on this call speak Hebrew: write the text, what, value, due and topic values in Hebrew. Keep who, asker, to and roster names as told above ("me", "Speaker N" or the name). Keep a word you do not understand exactly as it was said.';
const rawLine = ({ side, text, name, spk }: MemLine): RawLine => ({ side, text, ...(name ? { name } : {}), ...(spk ? { spk } : {}) });
/** A line as the loop keeps it. `spk`: the number of the voice, when the speech service tells voices apart. */
export type MemLine = { side: "me" | "them"; text: string; name?: string; spk?: number; at: number };
/** One transcript line for the loop. `final`: the STT marked the end of the speaker's turn (Deepgram speech_final), when the source knows it. */
export type MemInput = { side: "me" | "them"; text: string; name?: string; spk?: number; final?: boolean };
/** What the loop needs from the outside: clock, model, disk, screen and log. */
export type MemoryDeps = {
  /** Wall ms. */
  now: () => number;
  /** One model call. The deps own the cost meter, the usage row and the model choice. */
  run: (req: MemoryRequest) => Promise<MemoryReply>;
  /** Atomic save of session.json. */
  save: (mem: SessionMemory) => void;
  /** Sends {type:"memory", view} to the relay. */
  sendView: (view: MemoryView) => void;
  log: (stream: "events" | "usage", row: Record<string, unknown>) => void;
  /** Cost cap and health: false stops a model call (the loop then waits). `final` is the last pass at shutdown: it must be allowed while the call is closing. */
  allowed?: (role: MemRole | "final") => boolean;
  shared?: () => SharedContext | undefined;
  budgets?: Budgets;
  /** Interview and legacy calls only: numbers with a unit are also written into the memory without a model call (claims.ts word list). Off by default. */
  localNumbers?: boolean;
  /** After every applied patch (also the local number patch). */
  onChange?: (mem: SessionMemory, prev: SessionMemory) => void;
  /** The topic label changed from one real label to another (not the first label). The moment engine makes the observer look at the call now. */
  onTopicChange?: (now: string, prev: string) => void;
};

const MAX_TAIL = 200;
/** About an hour of busy talk. Lines wait here while the model is down or catching up. */
const MAX_UNREAD = 2000;
const FAIL_REST_MS = 60_000;
const FAILS_BEFORE_REST = 3;
const HOUR = 3_600_000;

/** Words of a line, lower case, letters and digits only. Works for any script (no word list, no capitals). */
const tokensOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];
/** A hint line is a "long line" for the updater when it has this many words. */
const LONG_LINE_WORDS = 45;
/** A new-token hint needs a token of at least this many letters, this many tokens already heard, and this long since the last such hint. */
const NEW_TOKEN_MIN_LEN = 3;
const NEW_TOKEN_WARMUP = 80;
const NEW_TOKEN_GAP_MS = 30_000;
const SEEN_MAX = 4000;

/** The memory of one call. addLine() takes lines in, a timer calls tick(), and `memory` is always the last good state. */
export class MemoryLoop {
  private mem: SessionMemory;
  private readonly tail: MemLine[] = [];
  private unread: MemLine[] = [];
  private unreadWords = 0;
  private busy: MemRole | undefined;
  private lastRunAt = 0;
  private lastCompactAt: number;
  private lastCompactVer = -1; // memory version the last compaction saw: an idle call is not compacted again
  private lastShedLogAt = 0;
  private lastLineAt = 0;
  private questionAt = 0; // first unread line that asks something
  private readonly events = new Set<TriggerKind>();
  private readonly runs: number[] = []; // updater start times, for the hourly cap
  private readonly compactRuns: number[] = [];
  private fails = 0;
  private restUntil = 0;
  private readonly rosterTokens = new Set<string>();
  private readonly seen = new Set<string>(); // every token heard so far (bounded)
  private lastSpeaker = "";
  private lastNewTokenAt = -Infinity;
  /** Heard word (lower case) -> the roster word it was matched to by edit distance. Only for words that were new to the call after a speaker change. */
  private readonly aliases = new Map<string, string>();
  /** New words that matched nobody on the roster. The next updater run gets them once, with the roster list. */
  private readonly askedNames = new Set<string>();
  private pendingNames: string[] = [];
  private localNumbers: { what: string; value: string; who: string }[] = [];
  private readonly prompted = new Set<string>();
  /** Words of the open loops already offered, to keep the memory's second wording of the same item from being offered again. */
  private readonly promptedWords: Set<string>[] = [];
  /** "Last time": the first time a person with a past fact is named, one Fact card may show it. Once per call. */
  private pastPending: string | undefined;
  private pastDone = false;
  private lastPromptAt = 0;
  private readonly startedAt: number;
  private abort = new AbortController();
  private stopped = false;
  stats = { runs: 0, compactions: 0, dropped: 0, failures: 0, applied: 0, shed: 0, nameMapped: 0, nameAsked: 0, compactLost: 0 };

  constructor(
    private readonly deps: MemoryDeps,
    private readonly cfg: MemoryConfig,
    start: SessionMemory,
  ) {
    this.mem = start;
    this.startedAt = deps.now();
    this.lastCompactAt = deps.now();
    for (const p of start.roster) this.learnName(p.name);
  }
  private learnName(n: string): void {
    for (const t of tokensOf(n)) this.rosterTokens.add(t);
  }

  // ------------------------------------------------------------ reading
  /** The memory as it is now. */
  get memory(): SessionMemory {
    return this.mem;
  }
  /** What a direct question reads: the memory as it is and the lines the updater has not seen yet (the raw tail covers the gap, so a slow updater costs nothing). */
  contextFor(): { memory: SessionMemory; unread: RawLine[]; ageMs: number } {
    return {
      memory: this.mem,
      unread: this.unread.map(rawLine),
      ageMs: this.deps.now() - (this.mem.updatedAt || 0),
    };
  }
  get isBusy(): boolean {
    return !!this.busy;
  }
  get unreadWordCount(): number {
    return this.unreadWords;
  }
  /** Updater calls started in the last hour. */
  callsLastHour(): number {
    const now = this.deps.now();
    return this.runs.filter((t) => now - t < HOUR).length;
  }

  // ------------------------------------------------------------ input
  /** One transcript line (final). Both sides. */
  addLine(line: MemInput): void {
    const clean = line.text.replace(/\s+/g, " ").trim();
    if (!clean || this.stopped) return;
    const now = this.deps.now();
    const { text, unknownName } = this.nameStep(line, clean, now);
    const l: MemLine = { side: line.side, text, ...(line.name ? { name: line.name } : {}), ...(line.spk ? { spk: line.spk } : {}), at: now };
    this.tail.push(l);
    if (this.tail.length > MAX_TAIL) this.tail.shift();
    this.unread.push(l);
    const words = wordCount(text);
    this.unreadWords += words;
    this.trimUnread();
    this.lastLineAt = now;
    if (line.name) this.learnName(line.name);
    this.checkPastMention(text);
    this.hints(text, words, now, unknownName, line.final === true);
    // Interview and legacy only: claims.ts numbers (a number with its unit) go into `numbers` without a model call.
    if (this.deps.localNumbers)
      for (const s of spokenNumbers(text))
        this.localNumbers.push({
          what: s.unit,
          value: String(s.n),
          who: line.side === "me" ? "me" : (line.name ?? (line.spk ? `Speaker ${line.spk}` : "them")),
        });
  }
  private lostLines = 0;
  private lastLostLogAt = -Infinity;
  /** The queue is bounded. What falls off its front is never learned, so it is counted and logged (once a minute). */
  private trimUnread(): void {
    while (this.unread.length > MAX_UNREAD) {
      this.unreadWords -= wordCount(this.unread.shift()!.text);
      this.lostLines++;
    }
    const now = this.deps.now();
    if (!this.lostLines || now - this.lastLostLogAt < 60_000) return;
    this.lastLostLogAt = now;
    this.deps.log("events", { type: "memory.lines.lost", n: this.lostLines });
  }
  /**
   * A line names a person who has a "Last time" fact (src "past")? Remember which fact, once. The match is on name words of 3 letters or more, any script;
   * what the line means is not judged here (the card only says what was remembered).
   */
  private checkPastMention(text: string): void {
    if (this.pastDone || this.pastPending) return;
    const heard = new Set(tokensOf(text));
    const f = this.mem.facts.find((x) => x.src === "past" && x.who && tokensOf(x.who).some((t) => t.length >= 3 && heard.has(t)));
    if (f) this.pastPending = f.id;
  }
  /** The one "Last time" fact to show now (a person with past facts was just named), or undefined. Returns it once per call. The fact must still be in the memory (the user may have removed it). */
  firstMention(): { id: string; text: string; who: string } | undefined {
    const id = this.pastPending;
    if (!id || this.pastDone) return undefined;
    this.pastPending = undefined;
    const f = this.mem.facts.find((x) => x.id === id && x.src === "past");
    if (!f) return undefined;
    this.pastDone = true;
    return { id: f.id, text: f.text, who: f.who ?? "" };
  }
  /**
   * Names. A word that is new to the call right after the speaker changed (not on the roster, never heard, 3+ letters) is a name, a product or a place.
   * If it is close to a name on the roster by edit distance (context/names.ts: Hebrew letter fold, no word list), it is that person: the word is replaced
   * by the roster name in the text the updater reads, and nothing wakes. If it is close to nobody, it is a new name: the updater is woken once for it and
   * gets the roster list with it (see runUpdater). Each word costs at most one extra call, and new-word wakes are 30 s apart at the least.
   * Returns the text to use, and whether a word matched nobody.
   */
  private nameStep(line: MemInput, text: string, now: number): { text: string; unknownName: boolean } {
    const speaker = `${line.side}:${line.name ?? line.spk ?? ""}`;
    const changed = this.lastSpeaker !== "" && speaker !== this.lastSpeaker;
    this.lastSpeaker = speaker;
    const toks = tokensOf(text);
    let unknown = false;
    if (changed && this.seen.size >= NEW_TOKEN_WARMUP) {
      for (const t of toks) {
        if (t.length < NEW_TOKEN_MIN_LEN || /^\d+$/.test(t) || this.rosterTokens.has(t) || this.seen.has(t) || this.aliases.has(t)) continue;
        const hit = matchRoster(
          t,
          this.mem.roster.map((p) => p.name),
        );
        if (hit) {
          this.aliases.set(t, hit.name);
          this.stats.nameMapped++;
          this.deps.log("events", { type: "name.map", from: t, to: hit.name, dist: hit.dist });
        } else if (!unknown && now - this.lastNewTokenAt >= NEW_TOKEN_GAP_MS && !this.askedNames.has(t)) {
          unknown = true;
          this.askedNames.add(t);
          this.pendingNames.push(t);
          this.lastNewTokenAt = now;
        }
      }
    }
    for (const t of toks) {
      this.seen.add(t);
      if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value as string);
    }
    if (!this.aliases.size) return { text, unknownName: unknown };
    const out = text.replace(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu, (w) => this.aliases.get(w.toLowerCase()) ?? w);
    return { text: out, unknownName: unknown };
  }
  /** Wake-up hints. None of them reads a word list or a capital letter, so Hebrew and English behave alike. The updater decides what the line means. */
  private hints(text: string, words: number, now: number, unknownName: boolean, final: boolean): void {
    if (/\d/.test(text)) this.events.add("number");
    if (/[?？؟]\s*$/.test(text) && !this.questionAt) this.questionAt = now;
    if (words >= LONG_LINE_WORDS) this.events.add("length");
    if (final && this.unreadWords >= Math.ceil(this.cfg.minNewWords / 2)) this.events.add("turn");
    if (unknownName) this.events.add("name");
  }
  /** A hint from outside: a topic shift in a moment call, a new speaker name, a manual wake. */
  noteEvent(kind: TriggerKind): void {
    this.events.add(kind);
  }

  // ------------------------------------------------------------ the clock
  /** Call about once a second. Starts at most one updater run and at most one compaction; returns what it started. */
  tick(): { started?: MemRole; why?: string } {
    if (this.stopped || !this.cfg.enabled) return {};
    const now = this.deps.now();
    this.applyLocalNumbers(now);
    if (this.busy) return {};
    if (now < this.restUntil) return {};
    if (!this.unread.length) this.events.clear(); // a hint with no new lines has nothing to learn (it must not fire on the next single line)
    if (this.unread.length) {
      const sinceRun = now - this.lastRunAt;
      const quietFor = now - this.lastLineAt;
      if (this.unreadWords >= this.cfg.longSpeechWords && quietFor >= this.cfg.pauseSeconds * 1000) this.events.add("pause");
      if (this.questionAt && now - this.questionAt >= this.cfg.questionOpenSeconds * 1000) this.events.add("question");
      let why: string | undefined;
      if (this.events.size && sinceRun >= this.cfg.minGapSeconds * 1000) why = [...this.events][0];
      else if (this.unreadWords >= this.cfg.minNewWords && sinceRun >= this.cfg.everySeconds * 1000) why = "periodic";
      if (why) {
        if (this.callsLastHour() >= this.cfg.maxPerHour) {
          this.stats.shed++;
          if (now - this.lastShedLogAt >= 60_000) {
            this.lastShedLogAt = now; // one log row a minute, not one a second
            this.deps.log("events", { type: "memory.shed", why: "hourly-cap", calls: this.callsLastHour() });
          }
        } else if (this.deps.allowed && !this.deps.allowed("memory")) {
          /* cost cap or model down: wait; the lines stay unread */
        } else {
          void this.runUpdater(why);
          return { started: "memory", why };
        }
      }
    }
    if (this.compactDue(now) && (!this.deps.allowed || this.deps.allowed("compact"))) {
      void this.runCompactor();
      return { started: "compact", why: "compact" };
    }
    return {};
  }

  private compactDue(now: number): boolean {
    if (this.mem.ver === 0 && !this.mem.facts.length) return false;
    if (this.mem.ver === this.lastCompactVer) return false; // nothing changed since the last compaction
    if (this.compactRuns.filter((t) => now - t < HOUR).length >= this.cfg.maxCompactPerHour) return false;
    if (now - this.lastCompactAt >= this.cfg.compactEveryMinutes * 60_000) return true;
    // Over budget (the render had to cut something) or a list is nearly full (its oldest items are dropped next, and the summary is where they live on).
    // At most once a minute.
    if (now - this.lastCompactAt < 60_000) return false;
    if (nearCap(this.mem)) return true;
    return renderMemoryDetailed(this.mem, this.cfg.budgetTokens).trimmed.length > 0;
  }

  // ------------------------------------------------------------ patches
  private apply(patch: unknown, now: number, role: string): { applied: boolean; reason?: string } {
    const r = applyPatch(this.mem, patch, { now });
    if (!r.applied) return { applied: false, reason: r.reason };
    const prev = this.mem;
    // Compaction safety: an open question, open promise or unhandled objection must still be there (or have been resolved). If not, they are put back.
    if (role === "compact") {
      const lost = lostOnCompact(prev, r.mem);
      if (lost.length) {
        r.mem = restoreLost(prev, r.mem, lost);
        this.stats.compactLost += lost.length;
        this.deps.log("events", { type: "compact.lost", n: lost.length, ids: lost.map((l) => l.id).slice(0, 20), kept: true });
      }
    }
    this.mem = r.mem;
    const moved = archivedCount(this.mem) - archivedCount(prev);
    if (moved > 0 || (this.mem.archive?.dropped ?? 0) > (prev.archive?.dropped ?? 0))
      this.deps.log("events", { type: "memory.archived", n: moved, dropped: this.mem.archive?.dropped ?? 0 });
    for (const p of this.mem.roster) this.learnName(p.name);
    this.stats.applied++;
    try {
      this.deps.save(this.mem);
    } catch (e) {
      this.deps.log("events", { type: "memory.save.error", error: String((e as Error)?.message ?? e).slice(0, 160) });
    }
    try {
      this.deps.sendView(toView(this.mem));
    } catch {
      /* the UI path is best effort */
    }
    this.deps.log("events", { type: "memory.patch", role, ver: this.mem.ver, notes: r.notes.slice(0, 5) });
    try {
      this.deps.onChange?.(this.mem, prev);
    } catch (e) {
      this.deps.log("events", { type: "error.survived", where: "memory.onChange", error: String((e as Error)?.message ?? e).slice(0, 160) });
    }
    const was = prev.topic.now.trim(),
      is = this.mem.topic.now.trim();
    if (was && is && was.toLowerCase() !== is.toLowerCase()) {
      this.deps.log("events", { type: "memory.topic", from: was.slice(0, 80), to: is.slice(0, 80) });
      try {
        this.deps.onTopicChange?.(is, was);
      } catch (e) {
        this.deps.log("events", { type: "error.survived", where: "memory.onTopicChange", error: String((e as Error)?.message ?? e).slice(0, 160) });
      }
    }
    return { applied: true };
  }

  private applyLocalNumbers(now: number): void {
    if (!this.localNumbers.length) return;
    const add = this.localNumbers.splice(0).slice(0, 10);
    this.apply({ add: { numbers: add } }, now, "local");
  }

  private budgets(): Budgets {
    return this.deps.budgets ?? withSettings({ memoryTokens: this.cfg.budgetTokens, rawTailTokens: this.cfg.rawTailTokens });
  }

  private ctxFor(role: MemRole, lines: MemLine[], trigger: string): ContextOutput {
    return buildContext({
      role,
      roleInstructions: role === "memory" ? MEMORY_UPDATER_INSTRUCTIONS : COMPACTOR_INSTRUCTIONS,
      memory: this.mem,
      rawLines: lines.map(rawLine),
      trigger,
      budgets: this.budgets(),
      shared: this.deps.shared?.(),
    });
  }

  /** A question is not answered while nobody but the person who asked it has spoken since. */
  private withoutSelfAnswers(v: unknown): unknown {
    if (!v || typeof v !== "object") return v;
    const label = (l: MemLine) => (l.side === "me" ? "me" : (l.name ?? (l.spk ? `Speaker ${l.spk}` : "")));
    const isAsker = (who: string, asker: string) => who !== "" && (who === asker || (voiceNumber(who) === undefined && sameName(who, asker)));
    const first = this.tail[0]?.at ?? Infinity;
    const alone = new Set(
      this.mem.openQuestions
        .filter((q) => {
          const from = q.at - 60_000; // q.at is when it was written down, the question itself is older
          if (this.tail.length >= MAX_TAIL && first > from) return false;
          const heard = this.tail.filter((l) => l.at >= from);
          return heard.length > 0 && heard.every((l) => isAsker(label(l), q.asker));
        })
        .map((q) => q.id),
    );
    if (!alone.size) return v;
    const p = v as { resolve?: unknown; update?: unknown };
    return {
      ...p,
      ...(Array.isArray(p.resolve) ? { resolve: p.resolve.filter((id) => !alone.has(id)) } : {}),
      ...(Array.isArray(p.update) ? { update: p.update.filter((u) => !(alone.has(u?.id) && u?.fields?.status === "answered")) } : {}),
    };
  }

  /** Reads the model reply as a patch. Never throws. */
  private take(text: string, role: string, now: number): "applied" | "empty" | "dropped" {
    const raw = parseJsonObject(text);
    if (!raw.ok) return this.drop(role, raw.reason, text);
    const r = this.apply(this.withoutSelfAnswers(raw.value), now, role);
    if (r.applied) return "applied";
    if (r.reason === "nothing to change" || /nothing to change/i.test(r.reason ?? "")) return "empty";
    return this.drop(role, r.reason ?? "invalid", text);
  }
  private drop(role: string, reason: string, text: string): "dropped" {
    this.stats.dropped++;
    this.deps.log("events", { type: "memory.patch.dropped", role, reason: reason.slice(0, 160), sample: text.replace(/\s+/g, " ").slice(0, 80) });
    return "dropped";
  }

  /** The last answer was unusable and its lines went back for one more try. */
  private droppedOnce = false;
  /** The last answer was cut off before its JSON ended. */
  private cutOff = false;
  private async runUpdater(why: string): Promise<"applied" | "empty" | "dropped" | "failed"> {
    const now = this.deps.now();
    this.busy = "memory";
    this.lastRunAt = now;
    this.runs.push(now);
    while (this.runs.length > 600) this.runs.shift();
    // the oldest lines that fit one request; the rest stay queued for the next run
    const n = oldestThatFit(this.unread, this.budgets().memory.rawTail);
    const batch = this.unread.slice(0, n);
    const rest = this.unread.slice(n);
    const batchWords = batch.reduce((w, l) => w + wordCount(l.text), 0);
    const hadQuestion = this.questionAt;
    this.unread = rest;
    this.unreadWords -= batchWords;
    this.questionAt = 0;
    this.events.clear();
    this.stats.runs++;
    const t0 = now;
    let outcome: "applied" | "empty" | "dropped" | "failed" = "failed";
    let retry = false;
    try {
      const names = this.pendingNames.splice(0);
      if (names.length) this.stats.nameAsked += names.length;
      const trigger = names.length
        ? `Update the memory with the new lines. New name heard: ${names.join(", ")}. If it is a garbled form of a name on the roster (${this.mem.roster.map((p) => p.name).join(", ") || "empty"}), use the roster name. If it is a new person, add them to the roster.`
        : "Update the memory with the new lines.";
      const unnamed = batch.some((l) => l.spk && !l.name);
      const said = this.tail.map((l) => l.text).join("\n");
      const hebrew = /[\u05d0-\u05ea]/.test(said) && callLanguage(said) === "he";
      const ctx = this.ctxFor("memory", batch, [trigger, unnamed ? UNNAMED_VOICES : "", hebrew ? HEBREW_VALUES : ""].filter(Boolean).join(" "));
      const long = this.cutOff;
      const reply = await this.deps.run({ role: "memory", ctx, signal: this.abort.signal, timeoutMs: this.cfg.timeoutMs, ...(long ? { long } : {}) });
      if (this.stopped && this.abort.signal.aborted) throw new Error("stopped");
      outcome = this.take(reply.text, "memory", this.deps.now());
      this.cutOff = outcome === "dropped" && !parseJsonObject(reply.text).ok;
      this.fails = 0;
    } catch (e) {
      this.fails++;
      this.stats.failures++;
      this.deps.log("events", { type: "memory.error", why, error: String((e as Error)?.message ?? e).slice(0, 160), fails: this.fails });
      if (this.fails >= FAILS_BEFORE_REST) {
        this.restUntil = this.deps.now() + FAIL_REST_MS;
        this.fails = 0;
        this.deps.log("events", { type: "memory.rest", ms: FAIL_REST_MS });
      }
    } finally {
      this.busy = undefined;
    }
    // An answer that could not be used: read the lines once more. A second bad answer drops them, so one odd line cannot cost a call every few seconds.
    if (outcome === "dropped") retry = !this.droppedOnce;
    this.droppedOnce = outcome === "dropped" && retry;
    if ((outcome === "failed" || retry) && !this.stopped) {
      // The lines were not learned: put them back in front of what came in meanwhile.
      this.unread = [...batch, ...this.unread];
      this.unreadWords = this.unread.reduce((w, l) => w + wordCount(l.text), 0);
      this.trimUnread();
      if (hadQuestion && !this.questionAt) this.questionAt = hadQuestion;
    }
    // a backlog is read at the event pace, not the periodic one
    else if (rest.length) this.events.add("length");
    this.deps.log("events", { type: "memory.run", why, outcome, words: batchWords, ...(outcome === "dropped" ? { retry } : {}), ms: this.deps.now() - t0 });
    return outcome;
  }

  private async runCompactor(): Promise<void> {
    const now = this.deps.now();
    this.busy = "compact";
    this.lastCompactAt = now;
    this.compactRuns.push(now);
    this.stats.compactions++;
    try {
      // The compactor sees the recent tail (also the lines the updater has already learned): it fixes and merges, it does not add.
      const ctx = this.ctxFor("compact", this.tail.slice(-60), "Tidy the memory and rewrite the summary.");
      const reply = await this.deps.run({ role: "compact", ctx, signal: this.abort.signal, timeoutMs: this.cfg.compactTimeoutMs });
      if (!(this.stopped && this.abort.signal.aborted)) this.take(reply.text, "compact", this.deps.now());
    } catch (e) {
      this.deps.log("events", { type: "memory.compact.error", error: String((e as Error)?.message ?? e).slice(0, 160) });
    } finally {
      this.lastCompactVer = this.mem.ver; // the compacted version counts as seen
      this.busy = undefined;
    }
  }

  // ------------------------------------------------------------ changes from outside
  /** The user's edits of "What Wingman knows" from the window (calls/<id>/user-edits.jsonl, see session/useredit.ts), applied in order. Returns how many were applied. */
  applyUserEdits(q: { drain(mem: SessionMemory, now: number): { mem: SessionMemory; applied: number; skipped: number } }, now: number): number {
    const r = q.drain(this.mem, now);
    if (r.skipped) this.deps.log("events", { type: "memory.useredit.skipped", n: r.skipped });
    if (r.applied) this.replaceMemory(r.mem, "user");
    return r.applied;
  }
  /** Puts the name on everything noted under "Speaker N" once that voice has one. */
  nameVoices(nameOf: (spk: number) => string | undefined): boolean {
    let changed = false;
    const fix = <T extends object>(items: T[], ...keys: (keyof T)[]): T[] =>
      items.map((it) => {
        let out = it;
        for (const k of keys) {
          const n = voiceNumber(String(it[k] ?? ""));
          const name = n ? nameOf(n) : undefined;
          if (name) {
            out = { ...out, [k]: name };
            changed = true;
          }
        }
        return out;
      });
    const m = this.mem;
    const next = {
      ...m,
      facts: fix(m.facts, "who"),
      numbers: fix(m.numbers, "who"),
      commitments: fix(m.commitments, "who"),
      openQuestions: fix(m.openQuestions, "asker", "to"),
      objections: fix(m.objections, "who"),
      ...(m.archive
        ? {
            archive: {
              ...m.archive,
              commitments: fix(m.archive.commitments ?? [], "who"),
              openQuestions: fix(m.archive.openQuestions ?? [], "asker", "to"),
              objections: fix(m.archive.objections ?? [], "who"),
            },
          }
        : {}),
    };
    return changed && this.replaceMemory({ ...next, ver: m.ver + 1 }, "speaker");
  }
  /** The user changed the memory (the call mode): the new memory replaces the old one, is saved and sent to the UI. Returns false when it changed nothing. */
  replaceMemory(next: SessionMemory, why: string): boolean {
    if (next === this.mem) return false;
    const prev = this.mem;
    this.mem = next;
    try {
      this.deps.save(next);
    } catch (e) {
      this.deps.log("events", { type: "memory.save.error", error: String((e as Error)?.message ?? e).slice(0, 160) });
    }
    try {
      this.deps.sendView(toView(next));
    } catch {
      /* best effort */
    }
    this.deps.log("events", { type: "memory.patch", role: why, ver: next.ver, notes: [] });
    try {
      this.deps.onChange?.(next, prev);
    } catch (e) {
      this.deps.log("events", { type: "error.survived", where: "memory.onChange", error: String((e as Error)?.message ?? e).slice(0, 160) });
    }
    return true;
  }

  // ------------------------------------------------------------ open loops
  /** An open question or promise that nobody has picked up. Each item is offered once, at most one per OPEN_LOOP_GAP_MS, and never in the first minutes of a call.
   *  The caller turns it into a PROMPT card; the text is the model's own wording in the call language, so no language is hard-coded here.
   *  "Still open" is only true after a while: a question needs OPEN_LOOP_QUESTION_MS of silence from the answerer, a promise OPEN_LOOP_PROMISE_MS (a promise made
   *  a few seconds ago is not forgotten). In a recorded run the old 6 s rule gave 81 "Promised, not done yet" cards in 32 short calls, most about the last thing said. */
  openLoopPrompt(): OpenLoopPrompt | undefined {
    const now = this.deps.now();
    if (this.stopped || now - this.lastLineAt < this.cfg.silencePromptSeconds * 1000) return undefined;
    if (now - this.startedAt < OPEN_LOOP_CALL_MS) return undefined;
    if (now - this.lastPromptAt < OPEN_LOOP_GAP_MS) return undefined;
    // The updater is reading new lines right now: it may be closing this very item.
    if (this.busy) return undefined;
    const c = openLoops(this.mem).find(
      (x) =>
        !this.prompted.has(x.id) &&
        now - x.at >= (x.kind === "promise" ? OPEN_LOOP_PROMISE_MS : OPEN_LOOP_QUESTION_MS) &&
        now - x.at < 5 * 60_000 &&
        !this.answeredByUser(x) &&
        !this.promptedWords.some((w) => sameItem(w, wordsOf(x.text))),
    );
    if (!c) return undefined;
    this.prompted.add(c.id);
    this.promptedWords.push(wordsOf(c.text));
    this.lastPromptAt = now;
    return c;
  }
  /** Items another card (the wrap-up reminder) has just listed: the open-loop prompt must not offer them again, nor add its own reminder right after that card. */
  markShown(items: string[]): void {
    this.lastPromptAt = this.deps.now();
    for (const t of items) this.promptedWords.push(wordsOf(t));
  }
  /** An open question after which the answering side went on talking for a while was most likely answered: the updater only has not marked it.
   *  Another person's question is answered by the user; the user's own question only by the other side. Promises are not judged this way. */
  private answeredByUser(x: OpenLoopPrompt): boolean {
    if (x.kind !== "question") return false;
    let words = 0;
    const answerer = x.who === "me" ? "them" : "me";
    for (const l of this.tail) if (l.side === answerer && l.at > x.at) words += wordCount(l.text);
    return words >= ANSWER_WORDS;
  }

  // ------------------------------------------------------------ end of call
  /** Writes the memory now (shutdown and crash). Never throws. */
  flush(): void {
    try {
      this.applyLocalNumbers(this.deps.now());
      this.deps.save(this.mem);
    } catch (e) {
      this.deps.log("events", { type: "memory.save.error", error: String((e as Error)?.message ?? e).slice(0, 160) });
    }
  }
  /** The last updater runs for the lines that were not learned yet (shutdown has a few seconds). Returns when they are learned or the time is up. */
  async finalPass(maxMs: number): Promise<void> {
    if (this.stopped || !this.cfg.enabled || !this.unread.length || this.unreadWords < 8 || (this.deps.allowed && !this.deps.allowed("final"))) return;
    const until = this.deps.now() + maxMs;
    while (this.busy && this.deps.now() < until) await new Promise((r) => setTimeout(r, 50));
    if (this.busy) return;
    const timer = setTimeout(() => this.abort.abort(), maxMs);
    try {
      // a failed run stops here: the same lines would only fail again
      while (this.unread.length && !this.stopped && !this.abort.signal.aborted && (!this.deps.allowed || this.deps.allowed("final")))
        if ((await this.runUpdater("final")) === "failed") break;
    } finally {
      clearTimeout(timer);
    }
  }
  stop(): void {
    this.stopped = true;
    this.abort.abort();
  }
}

/** What `MemoryDeps.allowed` looks at. Plain values, so the rule is testable without the engine. */
export type MemoryGateState = {
  consented: boolean;
  shuttingDown: boolean;
  discarding: boolean;
  llmUp: boolean;
  capped: boolean;
  /** the hourly budget has no room for this job (CostMeter.shed) */ shed?: (role: MemRole) => boolean;
};
/** May the memory loop make a model call now? The final pass is the one call that runs while the call is closing (shuttingDown is true from the first
 *  second of Stop); the hourly budget does not stop it, or the summary would miss the end of the call. It still respects the cost cap, a missing consent, a model that is down and a call that is being thrown away. */
export function memoryGate(role: MemRole | "final", s: MemoryGateState): boolean {
  if (!s.consented || !s.llmUp || s.capped) return false;
  if (role === "final") return !s.discarding;
  return !s.shuttingDown && !s.shed?.(role);
}

const archivedCount = (m: SessionMemory): number => ARCHIVED_LISTS.reduce((n, k) => n + (m.archive?.[k]?.length ?? 0), 0);

/** True when a list of the memory has room for fewer than 3 more items (CAPS in session/caps.ts). */
export function nearCap(mem: SessionMemory): boolean {
  const lists = {
    facts: mem.facts,
    numbers: mem.numbers,
    commitments: mem.commitments,
    openQuestions: mem.openQuestions,
    decisions: mem.decisions,
    objections: mem.objections,
  };
  return (Object.keys(lists) as (keyof typeof lists)[]).some((k) => lists[k].length >= CAPS[k] - 2);
}

/** No open-loop prompt in the first minutes of a call: little is open yet and the memory is still learning who is who. */
export const OPEN_LOOP_CALL_MS = 120_000;
/** Time between two open-loop prompts. */
export const OPEN_LOOP_GAP_MS = 120_000;
/** Age of an open question before it is offered. */
export const OPEN_LOOP_QUESTION_MS = 30_000;
/** Age of an open promise before it is offered. */
export const OPEN_LOOP_PROMISE_MS = 120_000;
/** The user spoke this many words after a question was asked: the question counts as answered for the open-loop prompt. */
const ANSWER_WORDS = 6;
/** Lower-case words of a text (letters and digits, Unicode), for the near-duplicate check. */
export const wordsOf = (t: string): Set<string> => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** Two items say the same thing when most words of the shorter one are in the other (at least 3 words in common). */
export function sameItem(a: Set<string>, b: Set<string>): boolean {
  if (!a.size || !b.size) return false;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common >= 3 && common / Math.min(a.size, b.size) >= 0.7;
}

export type OpenLoopPrompt = { id: string; kind: "question" | "promise"; text: string; who: string; at: number };

/** Open questions and open promises of a memory, oldest first. Plain data, no clock. */
export function openLoops(mem: SessionMemory): OpenLoopPrompt[] {
  const q = mem.openQuestions
    .filter((x) => x.status === "open")
    .map((x): OpenLoopPrompt => ({ id: x.id, kind: "question", text: x.text, who: x.asker, at: x.at }));
  // A promise nobody owns ("who" empty) is not a reminder: the wrap-up still lists it.
  const c = mem.commitments
    .filter((x) => x.status === "open" && x.who.trim())
    .map((x): OpenLoopPrompt => ({ id: x.id, kind: "promise", text: x.what, who: x.who, at: x.at }));
  return [...q, ...c].sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === "question" ? -1 : 1) || a.id.localeCompare(b.id));
}

/** The JSON object in a model reply: bare, in a code fence, or with text around it. */
export function parseJsonObject(text: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  const t = String(text ?? "");
  const a = t.indexOf("{"),
    b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return { ok: false, reason: "no JSON object in the output" };
  try {
    return { ok: true, value: JSON.parse(t.slice(a, b + 1)) };
  } catch (e) {
    return { ok: false, reason: `JSON parse failed: ${(e as Error).message}` };
  }
}

// ---------------------------------------------------------------- the real model call
export type RunnerOpts = {
  registry: ModelRegistry;
  model: string;
  compactModel?: string;
  /** Adds the cost to the meter and writes the usage row (role "memory" or "compact"). */
  onUsage: (role: MemRole, model: string, usage: unknown, providerMetadata: unknown, record: ContextOutput["record"]) => void;
  generate?: typeof generateText;
};
/** Turns a built context into one model call. System blocks keep their cache markers (A 1 h, B 5 min); the text answer is the patch. */
export function makeModelRunner(o: RunnerOpts): MemoryDeps["run"] {
  return async (req) => {
    const ref = req.role === "compact" ? (o.compactModel ?? o.model) : o.model;
    const model = await o.registry.resolve(ref, req.role);
    const instructions = req.ctx.system.map((b) => {
      const cache = b.cache ? cacheOptionsFor(ref, b.cache) : undefined;
      return { role: "system" as const, content: b.text, ...(cache ? { providerOptions: cache } : {}) };
    });
    const r = await generateOnce(o.generate, {
      model,
      maxOutputTokens: req.role === "compact" ? 700 : req.long ? 1500 : 500,
      maxRetries: 0,
      abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(req.timeoutMs)]),
      providerOptions: providerOptionsFor(ref, { effort: "low", thinking: false }),
      ...(temperatureFor(ref) !== undefined ? { temperature: temperatureFor(ref) } : {}),
      instructions,
      messages: modelMessages(req.ctx),
    });
    o.onUsage(req.role, ref, r.usage ?? r.totalUsage, r.providerMetadata, req.ctx.record);
    return { text: r.text ?? "", usage: r.usage };
  };
}
