// Deepgram Nova-3 live socket, one per channel ("me" = mic, "them" = system audio), built on the Deepgram SDK.
// The SDK reconnects its own socket; SttChannel (channel.ts) decides when to give up and switch provider.
import { DeepgramClient } from "@deepgram/sdk";
import { EventEmitter } from "node:events";
import { VoiceLevel } from "./voice-level.ts";
import { classifySttError, ProviderError } from "../errors.ts";
import { speechEndWall, STT_OPEN_TIMEOUT_MS, type SttOptions, type SttResult, type SttStreamLike, type SttProvider, type Word } from "./types.ts";

/** One word of a Deepgram "Results" message. */
interface DgWord {
  word: string;
  punctuated_word?: string;
  start: number;
  end: number;
  speaker?: number;
  confidence?: number;
}
/** A Deepgram socket message: only the fields read here. */
interface DgMessage {
  type?: string;
  code?: string; // of a ConfigureFailure
  speech_final?: boolean;
  is_final?: boolean;
  from_finalize?: boolean;
  channel?: { alternatives?: { transcript?: string; confidence?: number; words?: DgWord[] }[] };
}
/** The part of the SDK socket Wingman uses. The SDK's own types lag behind its runtime (query params, Finalize), so it is typed here. */
interface DgSocket {
  readyState: number;
  on<T = unknown>(event: string, fn: (arg: T) => void): void;
  connect(): void;
  waitForOpen(): Promise<unknown>;
  close(): void;
  sendMedia(pcm: Buffer): void;
  sendKeepAlive(m: object): void;
  sendFinalize(m: object): void;
  sendCloseStream(m: object): void;
  sendConfigure(m: object): void;
  /** The SDK's reconnecting socket. It has no public setting for the wait before a reconnect. */
  socket?: { _options?: { minReconnectionDelay?: number } };
}
/** Wait before the first reconnect (it grows by 1.3 with each failure). The SDK picks 1 to 5 s at random, longer than the 2 s of audio that the channel keeps. */
const RECONNECT_MS = 250;

/** Wingman understands Hebrew and English. Without a hint the mixed model looks for 55 languages, and a short Hebrew clip can come back in another script. */
export const LANGUAGE_HINTS: readonly string[] = ["he", "en"];
/** How many keyterms the second try sends when the service refuses the first request. */
const FEW_KEYTERMS = 20;
/** What one try to open asks for. */
type Ask = { keyterms: string[]; hints: readonly string[] };

/** See the stall guard note below for the one non-obvious behaviour (an extra Finalize after silence). */
export class DeepgramStream extends EventEmitter implements SttStreamLike {
  private conn: DgSocket | undefined;
  private connBytes = 0; // bytes successfully sent on the CURRENT socket (re-anchored on every (re)open)
  private totalBytes = 0; // bytes successfully sent overall (cost)
  private opens = 0;
  private closing = false;
  dropped = 0; // chunks dropped because the socket was not open
  readonly rxLiveness = true; // Deepgram answers (empty results, metadata) while audio flows: a long silence from it means a dead socket
  lastRxAt = 0;
  private keepAlive?: NodeJS.Timeout;
  keytermsDropped = false; // true when the open had to be retried without keyterms
  private atOpen: string[] = []; // the keyterms in the address of this connection: the SDK reconnects with the same address
  private room = 100; // how many keyterms the service takes: fewer when it refused the full list at the open
  private terms: string[] = []; // the keyterms that should count now
  private configuring = false; // an update is on its way (Deepgram takes one at a time)
  private configured: string[] = []; // the keyterms of the last update sent, or of the open
  // Stall guard: on language=multi Deepgram sometimes never sends speech_final / a final after an utterance
  // (the transcript sits on an unresolved last word) until ~5.4 s later. We watch the audio we send: when voiced audio is
  // followed by finalizeSilenceMs of near-silence and no speech_final has come, send {"type":"Finalize"}. The reply
  // (from_finalize) is reported as speechFinal. 0 = off. Normal speech_final (endpointing, 100-700 ms) always wins, so this only fires on a stall.
  private voicedSince = false; // voiced audio sent since the last speech_final / Finalize
  private silentBytes = 0; // consecutive near-silent bytes sent
  private finalizeSent = false;
  private level = new VoiceLevel();
  constructor(private opts: SttOptions) {
    super();
  }

  /** The keyterms sent as repeated keyterm= query params (first 100 only). */
  static keytermParams(keyterms: string[] = []) {
    return keyterms.slice(0, 100);
  }
  /** Extra query params for the connect call: repeated keyterm=... and language_hint=..., and, when opted out, mip_opt_out=true (Deepgram's model improvement program). */
  static queryParams(keyterms: string[] = [], mipOptOut = false, hints: readonly string[] = []): Record<string, string | string[]> {
    return {
      ...(keyterms.length ? { keyterm: DeepgramStream.keytermParams(keyterms) } : {}),
      ...(hints.length ? { language_hint: [...hints] } : {}),
      ...(mipOptOut ? { mip_opt_out: "true" } : {}),
    };
  }
  /** The tries to open, from everything to nothing extra. A refused request (400) does not say which part was wrong, so each try leaves something out. */
  static tries(keyterms: string[], hints: readonly string[], retry = true): Ask[] {
    const all = [
      { keyterms, hints },
      { keyterms: keyterms.slice(0, FEW_KEYTERMS), hints },
      { keyterms: keyterms.slice(0, FEW_KEYTERMS), hints: [] },
      { keyterms: [], hints },
      { keyterms: [], hints: [] },
    ];
    const seen = new Set<string>();
    const tries = all.filter((a) => {
      const key = `${a.keyterms.length}|${a.hints.length}`;
      return !seen.has(key) && !!seen.add(key);
    });
    return retry ? tries : tries.slice(0, 1);
  }

  async open() {
    const mixed = this.opts.language === "multi" || this.opts.language === "auto"; // in any other mode the service ignores hints
    const wanted = this.opts.keyterms ?? [];
    const tries = DeepgramStream.tries(wanted, mixed ? (this.opts.languageHints ?? LANGUAGE_HINTS) : [], this.opts.keytermRetry !== false);
    for (const [i, ask] of tries.entries()) {
      try {
        await this.openOnce(ask);
        this.terms = this.atOpen = this.configured = ask.keyterms;
        if (i) this.room = ask.keyterms.length;
        if (i) this.emit("open_reduced", { keyterms: ask.keyterms.length, hints: ask.hints.length });
        return;
      } catch (e) {
        this.dropConn();
        const err = classifySttError("deepgram", e);
        // Only a 400 can be about the extras; everything else fails the same way without them.
        if (err.kind !== "bad_request" || i === tries.length - 1) throw err;
        if (wanted.length && !tries[i + 1].keyterms.length && !this.keytermsDropped) {
          this.keytermsDropped = true;
          this.emit("keyterms_off", err);
        }
      }
    }
  }

  /** New keyterms while the call runs. A stream that opened without them because the service refused them is left alone. */
  setKeyterms(terms: string[]) {
    if (this.keytermsDropped) return;
    this.terms = terms.slice(0, this.room);
    this.configure();
  }
  private configure() {
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    if (this.configuring || same(this.terms, this.configured) || this.conn?.readyState !== 1) return;
    const before = this.configured;
    try {
      this.configuring = true;
      this.configured = this.terms;
      this.conn.sendConfigure({ type: "Configure", keyterms: this.terms });
    } catch {
      this.configuring = false; // the socket is closing: sent again after the reconnect
      this.configured = before;
    }
  }

  /** A failed open must close its client, or the SDK keeps reconnecting it in the background (one leaked socket per retry). */
  private dropConn() {
    try {
      this.conn?.close?.();
    } catch {
      /* best effort: the socket may already be closed */
    }
    this.conn = undefined;
  }

  private async openOnce({ keyterms, hints }: Ask) {
    this.opens = 0;
    const client = new DeepgramClient({ apiKey: this.opts.apiKey, ...(this.opts.baseUrl ? { baseUrl: this.opts.baseUrl } : {}) });
    // keyterm goes through queryParams: the SDK's own `keyterm` arg JSON-encodes an array into one bad param,
    // while queryParams are serialized as repeated keyterm=... params.
    // (`as never` below: the SDK's option type omits queryParams / Authorization, which its runtime accepts.)
    const conn = (await client.listen.v1.connect({
      model: this.opts.model && this.opts.model !== "default" ? this.opts.model : "nova-3",
      language: this.opts.language === "auto" ? "multi" : (this.opts.language ?? "he"),
      encoding: "linear16",
      sample_rate: 16000,
      channels: 1,
      interim_results: "true",
      smart_format: "true",
      punctuate: "true",
      endpointing: this.opts.endpointingMs ?? 350,
      utterance_end_ms: this.opts.utteranceEndMs ?? 1000,
      vad_events: "true",
      diarize: this.opts.diarize ? "true" : "false",
      queryParams: DeepgramStream.queryParams(keyterms, this.opts.mipOptOut, hints),
      Authorization: `Token ${this.opts.apiKey}`,
      debug: this.opts.debug ?? false,
      // reconnectAttempts left at the SDK default (30)
    } as never)) as unknown as DgSocket;
    this.conn = conn;
    if (conn.socket?._options) conn.socket._options.minReconnectionDelay = RECONNECT_MS;
    this.lastRxAt = performance.now();
    conn.on<DgMessage>("message", (m) => {
      this.lastRxAt = performance.now(); // any message counts: results, metadata, speech events
      this.onMessage(m);
    });
    conn.on("error", (e: unknown) => this.emit("error", classifySttError("deepgram", e)));
    conn.on("open", () => {
      this.lastRxAt = performance.now();
      this.connBytes = 0;
      this.opens++;
      if (this.opens > 1) {
        // The SDK reconnected with the address of the first open: words that changed since have to be sent again.
        this.configuring = false;
        this.configured = this.atOpen;
        this.configure();
        this.emit("reconnected", { channel: this.opts.channel, opens: this.opens });
      }
    });
    conn.on<{ code?: number; reason?: string } | undefined>("close", (ev) => {
      if (!this.closing)
        this.emit("disconnected", {
          channel: this.opts.channel,
          code: ev?.code,
          reason: ev?.reason,
          error: classifySttError("deepgram", Object.assign(new Error(ev?.reason ?? ""), { code: ev?.code })),
          final: ev?.code === 1000, // the SDK reconnects every close except a clean one (1000): the channel must open a new socket
        });
      this.emit("close");
    });
    conn.connect();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        conn.waitForOpen(),
        new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(new ProviderError("timeout", "deepgram", "deepgram: open timed out")), STT_OPEN_TIMEOUT_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    clearInterval(this.keepAlive);
    this.keepAlive = setInterval(() => {
      try {
        if (this.conn?.readyState === 1) this.conn.sendKeepAlive({ type: "KeepAlive" });
      } catch {
        /* best effort: a keep-alive on a dropping socket may throw; the disconnect handler recovers */
      }
    }, this.opts.keepAliveMs ?? 5000);
  }

  get isOpen() {
    return this.conn?.readyState === 1;
  }

  /** Returns false when the chunk was dropped (socket not open or send failed). Never throws. Also feeds the stall guard. */
  send(pcm: Buffer): boolean {
    if (!this.conn || this.conn.readyState !== 1) {
      this.dropped++;
      return false;
    }
    try {
      this.conn.sendMedia(pcm);
    } catch {
      this.dropped++;
      return false;
    }
    this.connBytes += pcm.length;
    this.totalBytes += pcm.length;
    this.watchSilence(pcm);
    return true;
  }

  // Peak over every 4th sample (stride 8 bytes) is enough to tell speech from silence (voice-level.ts); cheap on the audio path.
  private watchSilence(pcm: Buffer) {
    const ms = this.opts.finalizeSilenceMs ?? 500;
    if (!(ms > 0)) return;
    let peak = 0;
    for (let i = 0; i + 1 < pcm.length; i += 8) {
      const v = Math.abs(pcm.readInt16LE(i));
      if (v > peak) peak = v;
    }
    if (this.level.hears(peak, pcm.length / 32)) {
      this.voicedSince = true;
      this.silentBytes = 0;
      this.finalizeSent = false;
      return;
    }
    this.silentBytes += pcm.length;
    if (this.voicedSince && !this.finalizeSent && this.silentBytes / 32 >= ms) {
      this.finalizeSent = true;
      try {
        if (this.conn?.readyState === 1) this.conn.sendFinalize({ type: "Finalize" });
      } catch {
        /* best effort: finalize on a closing socket */
      }
    }
  }

  /** seconds of audio sent so far (for cost) */
  get audioSeconds() {
    return this.totalBytes / 32000;
  }

  private onMessage(m: DgMessage) {
    if (m?.type === "UtteranceEnd") {
      this.emit("utteranceEnd", { channel: this.opts.channel, at: Date.now() });
      return;
    }
    if (m?.type === "ConfigureSuccess" || m?.type === "ConfigureFailure") {
      this.configuring = false;
      if (m.type === "ConfigureFailure") this.emit("keyterms_refused", { code: m.code });
      this.configure(); // words that changed while this update was on its way
      return;
    }
    if (m?.type !== "Results") return;
    const alt = m.channel?.alternatives?.[0];
    const text: string = alt?.transcript ?? "";
    const words: Word[] = (alt?.words ?? []).map((w) => ({
      word: w.punctuated_word ?? w.word,
      start: w.start,
      end: w.end,
      speaker: w.speaker,
      confidence: w.confidence,
    }));
    const last = words.at(-1);
    const arrivedAt = Date.now();
    const speechFinal = !!m.speech_final || (!!m.is_final && !!m.from_finalize);
    if (speechFinal) this.voicedSince = false;
    const r: SttResult = {
      channel: this.opts.channel,
      text,
      isFinal: !!m.is_final,
      speechFinal,
      words,
      confidence: alt?.confidence,
      speechEndWall: last ? speechEndWall(arrivedAt, this.connBytes / 32000, last.end) : undefined,
      arrivedAt,
    };
    this.emit("result", r);
  }

  async close() {
    this.closing = true;
    clearInterval(this.keepAlive);
    try {
      this.conn?.sendCloseStream({ type: "CloseStream" });
    } catch {
      /* best effort: the socket may already be closed */
    }
    await new Promise((r) => setTimeout(r, this.opts.baseUrl ? 100 : 1500));
    try {
      this.conn?.close();
    } catch {
      /* best effort: the socket may already be closed */
    }
  }
}

/** probe() opens a real socket (10 s limit) and closes it; used by the doctor. */
export const deepgram: SttProvider = {
  id: "deepgram",
  experimental: false,
  capabilities: { keyterms: true, diarize: true, interim: true, maxKeyterms: 100 },
  create: (o) => new DeepgramStream(o),
  async probe(o) {
    const s = new DeepgramStream({ ...o, channel: "them" });
    s.on("error", () => {});
    try {
      await Promise.race([
        s.open(),
        new Promise((_, rej) => setTimeout(() => rej(classifySttError("deepgram", new Error("open timed out after 10 s"))), 10_000)),
      ]);
      await s.close();
      return { ok: true };
    } catch (e) {
      try {
        await s.close();
      } catch {
        /* best effort: the socket may already be closed */
      }
      return { ok: false, error: classifySttError("deepgram", e) };
    }
  },
};
