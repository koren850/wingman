// Saves the sound of a call as one small stereo file (Ogg Opus: left = me, right = them). On by default (audio.record.enabled); engine/recording.ts starts it.
// Main idea: both sides share one timeline. Each side's chunks are placed by the time they arrived, a side that sends nothing gets silence, and the two are
// encoded together, so the file always plays in step even when a source starts late, drops or is rebuilt.
// The file grows during the call (at most about a second is lost in a crash). A failure here stops the recording only, never the call.
import { open, readFile, rename, writeFile, type FileHandle } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import opusEncoder from "@audio/encode-opus";
import type { Channel } from "./providers/stt/types.ts";
import callAudio from "../shared/call-audio.cjs";
import { TUNING } from "./tuning.ts";
import { join } from "node:path";

const { AUDIO_FILE, AUDIO_INFO } = callAudio;
const RATE = 16_000;
const BYTES = 2;
const DAY_MS = 86_400_000;

/** What the recorder needs from an encoder. `encode` returns the finished bytes of the file, maybe none. */
export interface Encoder {
  encode(channels: Float32Array[]): Uint8Array;
  flush(): Uint8Array;
  free(): void;
}
export const opusStereo = (): Promise<Encoder> =>
  opusEncoder({ sampleRate: RATE, channels: 2, bitrate: TUNING.record.kbpsPerSide * 2, application: "voip", complexity: 5 });

export type RecorderStop = "space" | "error";
export interface RecorderOptions {
  /** The call folder. */
  dir: string;
  /** Phone on speaker: one microphone hears both, so the right side stays silent. */
  oneSide?: boolean;
  /** Free bytes on that disk (null = unknown). */
  free?: () => number | null;
  /** The recording stopped by itself. Called once. */
  onStop?: (why: RecorderStop, e?: unknown) => void;
  encoder?: () => Promise<Encoder>;
  /** Wall clock and monotonic clock, in ms (tests). */
  wall?: () => number;
  mono?: () => number;
  /** false: no timer, the test calls drain() itself. */
  timer?: boolean;
}

/** One side of the timeline. `len` = samples placed so far; `queue` = placed, not encoded yet; `fresh` = arrived, not placed yet. */
class Side {
  len = 0;
  queue: Int16Array[] = [];
  queued = 0;
  fresh: Buffer[] = [];
  freshSamples = 0;
  placed = false; // has sound in the current stretch
  lastAt = 0;
  add(s: Int16Array) {
    if (!s.length) return;
    this.queue.push(s);
    this.queued += s.length;
    this.len += s.length;
  }
  silence(n: number) {
    if (n > 0) this.add(new Int16Array(n));
  }
  /** Takes the first n queued samples as floats. */
  take(n: number): Float32Array {
    const out = new Float32Array(n);
    let at = 0;
    while (at < n) {
      const c = this.queue[0],
        k = Math.min(c.length, n - at);
      for (let i = 0; i < k; i++) out[at + i] = c[i] / 32768;
      at += k;
      if (k === c.length) this.queue.shift();
      else this.queue[0] = c.subarray(k);
    }
    this.queued -= n;
    return out;
  }
}

/** A stretch of the call that is in the file: wall time `wall` is sample `pos`. `end` is set when saving was paused. */
type Span = { wall: number; pos: number; end?: number };

export class CallRecorder {
  private sides: Record<Channel, Side> = { me: new Side(), them: new Side() };
  private spans: Span[] = [];
  private t0 = 0; // monotonic time of sample 0 (moves when saving is paused or the computer slept)
  private lastDrain = 0;
  private spaceAt = -Infinity;
  private timer?: NodeJS.Timeout;
  private file?: FileHandle;
  private enc?: Encoder;
  private writes: Promise<void> = Promise.resolve();
  private state: "new" | "on" | "paused" | "closed" = "new";
  private readonly wall: () => number;
  private readonly mono: () => number;

  constructor(private readonly o: RecorderOptions) {
    this.wall = o.wall ?? Date.now;
    this.mono = o.mono ?? (() => performance.now());
  }

  get on() {
    return this.state === "on";
  }
  /** Seconds in the file so far. */
  get seconds() {
    return Math.max(this.sides.me.len, this.sides.them.len) / RATE;
  }

  /** Starts saving. Chunks that arrive while the encoder loads are kept. */
  async start(): Promise<void> {
    if (this.state !== "new") return;
    this.state = "on";
    this.newSpan();
    try {
      if (this.noSpace()) return void (await this.fail("space"));
      const startedAt = this.wall();
      await writeInfo(this.o.dir, {
        v: 1,
        startedAt,
        deleteAfter: startedAt + TUNING.record.keepDays * DAY_MS,
        keep: false,
        ...(this.o.oneSide ? { oneSide: true } : {}),
      });
      const file = (this.file = await open(join(this.o.dir, AUDIO_FILE), "a", 0o600));
      const enc = await (this.o.encoder ?? opusStereo)();
      if ((this.state as string) === "closed") {
        // Closed while loading: there was no sound to write yet.
        enc.free();
        await file.close().catch(() => {});
        return;
      }
      this.enc = enc;
    } catch (e) {
      return this.fail("error", e);
    }
    if (this.o.timer !== false) {
      // setImmediate: chunks that waited in the pipes while the process was busy are read first, so they are placed by their real length and not as a gap.
      this.timer = setInterval(() => setImmediate(() => this.drain()), 200);
      this.timer.unref();
    }
  }

  /** One chunk of 16 kHz mono s16le sound. The buffer is not changed or copied: callers never reuse it. */
  push(ch: Channel, b: Buffer) {
    if (this.state !== "on") return;
    const s = this.sides[ch];
    s.fresh.push(b);
    s.freshSamples += b.length >> 1;
    s.lastAt = this.mono();
  }

  /** Saves nothing until resume(). What was saved so far stays. */
  pause() {
    if (this.state !== "on") return;
    this.drain();
    if (this.state !== "on") return; // drain() may have stopped for good
    this.endSpan();
    this.state = "paused";
  }
  resume() {
    if (this.state !== "paused") return;
    this.state = "on";
    this.newSpan();
  }

  /** Where a moment of the call is in the file, in seconds. undefined = that moment was not saved. */
  at(wallMs: number): number | undefined {
    for (let i = this.spans.length - 1; i >= 0; i--) {
      const s = this.spans[i];
      if (wallMs < s.wall - 1500) continue; // a word that began just before saving did: its start is the start of the span
      const pos = s.pos / RATE + Math.max(0, wallMs - s.wall) / 1000;
      return s.end !== undefined && pos > s.end / RATE ? undefined : Math.round(pos * 10) / 10;
    }
    return undefined;
  }

  /** Places what arrived on the timeline and encodes the part that both sides have. */
  drain() {
    if (this.state !== "on") return;
    const now = this.mono();
    if (now - this.lastDrain > TUNING.record.sleepGapMs) {
      // The computer slept (on systems whose clock runs on): those hours are not silence in the file.
      this.endSpan();
      this.newSpan();
    }
    this.lastDrain = now;
    for (const s of [this.sides.me, this.sides.them]) {
      this.place(s);
      // A side with no sound source, or one that dropped: silence up to a second ago, so the other side can be written.
      const due = this.sampleAt(now);
      if (due - s.len > 1.5 * RATE) s.silence(due - RATE - s.len);
    }
    this.encode();
    if (now - this.spaceAt > 30_000 && this.noSpace()) void this.fail("space");
  }

  /** Ends the file. Safe to call twice. */
  async close(): Promise<void> {
    if (this.state === "closed") return this.writes;
    if (this.state === "on") {
      this.drain();
      this.endSpan();
    }
    await this.finish();
  }

  private sampleAt = (mono: number) => Math.round(((mono - this.t0) * RATE) / 1000);

  private place(s: Side) {
    if (!s.freshSamples) return;
    let pcm = Buffer.concat(s.fresh);
    s.fresh = [];
    s.freshSamples = 0;
    const n = pcm.length >> 1;
    const gap = this.sampleAt(s.lastAt) - n - s.len; // > 0: sound is missing before this. < 0: this side runs ahead of the clock
    // The first sound of a stretch is placed exactly, so the two sides are in step. After that, small differences are only delivery jitter.
    if (gap > (s.placed ? 0.4 * RATE : 0)) s.silence(gap);
    else if (gap < -1.5 * RATE) pcm = pcm.subarray(Math.min(n, -gap - Math.round(0.4 * RATE)) * BYTES);
    const out = new Int16Array(pcm.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = pcm.readInt16LE(i * 2);
    s.add(out);
    s.placed = true;
  }

  private encode() {
    if (!this.enc) return; // still loading
    const n = Math.min(this.sides.me.queued, this.sides.them.queued);
    if (!n) return;
    try {
      this.write(this.enc.encode([this.sides.me.take(n), this.sides.them.take(n)]));
    } catch (e) {
      void this.fail("error", e);
    }
  }

  private write(bytes: Uint8Array) {
    if (!bytes.length || !this.file) return;
    const file = this.file,
      copy = Buffer.from(bytes); // the encoder may reuse its memory
    this.writes = this.writes.then(() => file.writeFile(copy)).catch((e) => void this.fail("error", e));
  }

  private newSpan() {
    const pos = Math.max(this.sides.me.len, this.sides.them.len);
    this.lastDrain = this.mono();
    this.t0 = this.lastDrain - (pos * 1000) / RATE;
    this.spans.push({ wall: this.wall(), pos });
    this.sides.me.placed = this.sides.them.placed = false;
  }
  /** Both sides end at the same sample, so what is saved next starts in step. */
  private endSpan() {
    const { me, them } = this.sides;
    for (const s of [me, them]) this.place(s);
    const pos = Math.max(me.len, them.len);
    for (const s of [me, them]) s.silence(pos - s.len);
    this.encode();
    const last = this.spans.at(-1);
    if (last) last.end = pos;
  }

  private noSpace() {
    this.spaceAt = this.mono();
    const b = this.o.free?.() ?? null;
    return b !== null && b < TUNING.record.minFreeBytes;
  }

  private async fail(why: RecorderStop, e?: unknown) {
    if (this.state === "closed") return;
    this.state = "closed";
    const last = this.spans.at(-1);
    if (last && last.end === undefined) last.end = Math.max(this.sides.me.len, this.sides.them.len);
    this.o.onStop?.(why, e);
    await this.finish();
  }

  private async finish() {
    this.state = "closed";
    clearInterval(this.timer);
    const { enc, file } = this;
    this.enc = undefined;
    if (enc) {
      try {
        this.write(enc.flush()); // flush also frees the encoder
      } catch {
        /* the pages written so far play without the end mark */
      }
    }
    this.writes = this.writes.then(async () => {
      this.file = undefined;
      await file?.close().catch(() => {});
      if (enc) await writeInfo(this.o.dir, { seconds: Math.round(this.seconds) }).catch(() => {});
    });
    await this.writes;
  }
}

/** Merges fields into audio.json (a Keep that was set meanwhile stays). */
async function writeInfo(dir: string, fields: Record<string, unknown>) {
  const file = join(dir, AUDIO_INFO);
  let old = {};
  try {
    old = JSON.parse(await readFile(file, "utf8"));
  } catch {
    /* none yet */
  }
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ ...old, ...fields }) + "\n", { mode: 0o600 });
  await rename(tmp, file);
}
