// Corrects the transcript of a saved call: the saved sound (recorder.ts) goes to Deepgram once more as one recorded file. Started by the person, never by itself: it costs money.
// Main idea: a recorded file gives the service the whole call at once, so words and voices come out better than live. The two sides are separate channels, so "me" and
// "the other side" are never guessed. The result is a second, complete transcript with the rows of the first one: parts of the call without sound keep their live rows.
// This file is the pure part (request, answer, merge); correct-cli.ts reads and writes the files.
import { overlap } from "./echo.ts";
import { tokens } from "./normalize.ts";
import type { Channel, Word } from "./providers/stt/types.ts";
import { wordCount } from "./text-util.ts";

/** A row of transcript.jsonl (a line, or a "gap": talk that never reached the speech service). */
export type Row = {
  t: number;
  type?: string;
  ch?: Channel;
  side?: Channel;
  from?: number;
  to?: number;
  text?: string;
  words?: Word[];
  audioAt?: number;
  spk?: number;
  name?: string;
  [k: string]: unknown;
};
/** A stretch of the call that is in the sound file: it starts at wall time `wall` and at second `pos` of the file. `end` = the second where saving was switched off. */
export type Span = { wall: number; pos: number; end?: number };

const SPLIT_PAUSE_S = 0.8; // a pause this long starts a new line
// The recorded service stretches the last word before a silence over the whole silence, so its "end" hides the pause. This is the longest a word can really take:
// a slow reading of its letters (a digit counts as four, "150" is three words).
const WORD_BASE_S = 0.4;
const WORD_LETTER_S = 0.09;
const LONG_LINE = 240; // a line longer than this ends at the next end of a sentence
const MAX_LINE = 1200; // and here in any case
const MIN_VOICE_WORDS = 2; // fewer words than this in another voice are taken as a slip of the voice detection
const ECHO_BEFORE_S = 1;
const ECHO_AFTER_S = 0.3;
const ECHO_SHARE = 0.8; // as audio.echo: a line that mostly repeats what the other side says at that moment came out of the speakers

/** The query of the request. `oneSide`: one microphone heard both, so there is one channel and the voices tell who speaks. */
export function correctQuery(o: {
  model: string;
  language: string;
  oneSide: boolean;
  voices: boolean;
  keyterms: string[];
  mipOptOut: boolean;
}): URLSearchParams {
  const q = new URLSearchParams({ model: o.model, language: o.language, smart_format: "true", punctuate: "true" });
  if (!o.oneSide) q.set("multichannel", "true");
  if (o.voices) q.set("diarize_model", "latest");
  if (o.mipOptOut) q.set("mip_opt_out", "true");
  for (const k of o.keyterms.slice(0, 100)) q.append("keyterm", k);
  return q;
}

/** Where a word really ends at the latest, see WORD_BASE_S. */
export function wordEnd(word: string, start: number, end: number): number {
  const letters = (word.match(/[\p{L}\p{N}]/gu) ?? []).reduce((n, c) => n + (/\p{N}/u.test(c) ? 4 : 1), 0);
  return Math.min(end, start + WORD_BASE_S + letters * WORD_LETTER_S);
}

/** What Wingman reads of Deepgram's answer to a recorded file. */
export type Answer = {
  metadata?: { duration?: number };
  results?: {
    channels?: {
      alternatives?: { words?: { word?: string; punctuated_word?: string; start?: number; end?: number; speaker?: number; confidence?: number }[] }[];
    }[];
  };
};
/** One spoken line, in seconds of the sound file. `voice` = the service's own number for the voice. */
export type Line = { ch: Channel; start: number; end: number; text: string; words: Word[]; voice?: number };

/** The words of one channel as lines: a new line after a pause, for another voice, and at the end of a sentence once the line is long. */
export function linesOf(ch: Channel, words: Word[]): Line[] {
  // A word or two in another voice in the middle of a sentence belongs to that sentence.
  const voice = words.map((w) => w.speaker);
  for (let i = 0; i < words.length;) {
    let j = i;
    while (j < words.length && voice[j] === voice[i]) j++;
    const pauseBefore = i > 0 && words[i].start - words[i - 1].end > SPLIT_PAUSE_S;
    const pauseAfter = j < words.length && words[j].start - words[j - 1].end > SPLIT_PAUSE_S;
    if (i > 0 && j < words.length && j - i < MIN_VOICE_WORDS && voice[i - 1] === voice[j] && !pauseBefore && !pauseAfter) voice.fill(voice[i - 1], i, j);
    i = j;
  }
  const out: Line[] = [];
  let cur: Word[] = [],
    len = 0;
  const flush = (v: number | undefined) => {
    if (cur.length)
      out.push({ ch, start: cur[0].start, end: cur.at(-1)!.end, text: cur.map((w) => w.word).join(" "), words: cur, ...(v === undefined ? {} : { voice: v }) });
    cur = [];
    len = 0;
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (cur.length && (voice[i] !== voice[i - 1] || w.start - prev.end > SPLIT_PAUSE_S || len > MAX_LINE || (len > LONG_LINE && /[.?!]$/.test(prev.word))))
      flush(voice[i - 1]);
    cur.push(voice[i] === undefined ? w : { ...w, speaker: voice[i] });
    len += w.word.length + 1;
  });
  flush(voice.at(-1));
  return out;
}

/** The lines of an answer. Throws when it has no channels: that is not a transcript. */
export function parseAnswer(a: Answer, oneSide: boolean): { lines: Line[]; seconds: number } {
  const channels = a?.results?.channels;
  if (!Array.isArray(channels) || !channels.length || (!oneSide && channels.length < 2)) throw new Error("unexpected answer");
  const lines = channels.slice(0, oneSide ? 1 : 2).flatMap((c, i) => {
    const words = (c?.alternatives?.[0]?.words ?? [])
      .map((w) => ({
        word: String(w.punctuated_word ?? w.word ?? "").trim(),
        start: Number(w.start),
        end: Number(w.end),
        ...(Number.isInteger(w.speaker) ? { speaker: w.speaker } : {}),
        ...(typeof w.confidence === "number" ? { confidence: w.confidence } : {}),
      }))
      .filter((w) => w.word && Number.isFinite(w.start) && Number.isFinite(w.end))
      .map((w) => ({ ...w, end: wordEnd(w.word, w.start, w.end) }));
    return linesOf(oneSide || i === 1 ? "them" : "me", words);
  });
  return { lines: lines.sort((x, y) => x.start - y.start), seconds: Number(a.metadata?.duration) || Math.max(0, ...lines.map((l) => l.end)) };
}

/** Lines of the microphone that only repeat what the other side says at that moment (no headphones). Short lines stay: a "yes" is real speech more often than echo. */
export function withoutEcho(lines: Line[]): Line[] {
  const them = lines.filter((l) => l.ch === "them").flatMap((l) => l.words);
  return lines.filter((l) => {
    if (l.ch !== "me" || tokens(l.text).length < 3) return true;
    const near = them.filter((w) => w.end >= l.start - ECHO_BEFORE_S && w.start <= l.end + ECHO_AFTER_S);
    return overlap(l.text, near.map((w) => w.word).join(" ")) < ECHO_SHARE;
  });
}

/** When sound was being saved, from the "recording" rows of events.jsonl. Without them: one stretch from `startedAt` of audio.json. */
export function spansOf(events: { t?: unknown; type?: unknown; on?: unknown }[], startedAt: number): Span[] {
  const out: Span[] = [];
  for (const e of events) {
    if (e?.type !== "recording" || typeof e.t !== "number") continue;
    const last = out.at(-1);
    if (e.on === true && (!last || last.end !== undefined)) out.push({ wall: e.t, pos: last?.end ?? 0 });
    else if (e.on === false && last && last.end === undefined) last.end = last.pos + (e.t - last.wall) / 1000;
  }
  return out.length ? out : [{ wall: startedAt, pos: 0 }];
}
/** The wall time of a second in the file. */
export function wallOf(spans: Span[], at: number): number {
  const s = spans.findLast((x) => x.pos <= at + 0.001) ?? spans[0];
  return Math.round(s.wall + (at - s.pos) * 1000);
}

/** Seconds in the file where a live row was spoken, when that part was saved. */
function placeOf(r: Row): { from: number; to: number } | undefined {
  if (typeof r.audioAt !== "number") return undefined;
  const a = r.words?.[0],
    b = r.words?.at(-1);
  return { from: r.audioAt, to: r.audioAt + (a && b ? Math.max(0.3, b.end - a.start) : 1) };
}

/**
 * The person behind each voice of the new pass: the speaker number (and name) of the live line that was spoken at the same time, so names given in the call stay.
 * A voice that fits nobody clearly, or somebody who is taken already, gets a new number and no name: a missing name is better than a wrong one.
 */
export function matchVoices(lines: Line[], rows: Row[], names: Map<number, string>): Map<number, { spk: number; name?: string }> {
  const nameOf = (r: Row) => (names.has(r.spk!) ? names.get(r.spk!) : r.name) || undefined;
  const live = rows.flatMap((r) => {
    const p = r.ch === "them" && Number.isInteger(r.spk) ? placeOf(r) : undefined;
    return p ? [{ ...p, spk: r.spk!, name: nameOf(r), key: nameOf(r)?.toLocaleLowerCase() ?? `#${r.spk}` }] : [];
  });
  const people = new Map<string, { spk: number; name?: string }>();
  for (const l of live) if (!people.has(l.key)) people.set(l.key, { spk: l.spk, ...(l.name ? { name: l.name } : {}) });
  const pairs: { voice: number; key: string; s: number; share: number }[] = [];
  const voices = [...new Set(lines.flatMap((l) => (l.ch === "them" && l.voice !== undefined ? [l.voice] : [])))];
  for (const voice of voices) {
    const by = new Map<string, number>();
    let all = 0;
    for (const l of lines)
      if (l.ch === "them" && l.voice === voice)
        for (const v of live) {
          const s = Math.min(l.end, v.to) - Math.max(l.start, v.from);
          if (s <= 0) continue;
          by.set(v.key, (by.get(v.key) ?? 0) + s);
          all += s;
        }
    for (const [key, s] of by) pairs.push({ voice, key, s, share: s / all });
  }
  const out = new Map<number, { spk: number; name?: string }>(),
    taken = new Set<string>();
  for (const p of pairs.sort((a, b) => b.s - a.s)) {
    if (p.share < 0.6 || out.has(p.voice) || taken.has(p.key)) continue;
    out.set(p.voice, people.get(p.key)!);
    taken.add(p.key);
  }
  let next = Math.max(0, ...rows.map((r) => (Number.isInteger(r.spk) ? r.spk! : 0)), ...names.keys());
  for (const v of voices) if (!out.has(v)) out.set(v, { spk: ++next });
  return out;
}

export type Correction = { ok: true; rows: Row[]; echo: number } | { ok: false; reason: "empty" | "poor" };
/** The corrected transcript: new rows where there is sound, the live rows everywhere else. Refused when it is clearly worse than the live one. */
export function correct(o: { rows: Row[]; lines: Line[]; seconds: number; spans: Span[]; names: Map<number, string>; oneSide: boolean }): Correction {
  const heard = o.oneSide ? o.lines : withoutEcho(o.lines);
  if (!heard.length) return { ok: false, reason: "empty" };
  const inFile = (wall: number) => o.spans.some((s) => wall >= s.wall && wall <= s.wall + ((s.end ?? o.seconds) - s.pos) * 1000);
  const replaced = (r: Row) => (r.type === "gap" ? inFile(Number(r.from)) && inFile(Number(r.to)) : typeof r.audioAt === "number" && r.audioAt <= o.seconds); // past the end of a file that was cut off: keep
  const words = (xs: { text?: string }[]) => xs.reduce((n, x) => n + wordCount(x.text ?? ""), 0);
  const before = words(o.rows.filter(replaced));
  if (before >= 20 && words(heard) < before / 2) return { ok: false, reason: "poor" };
  const who = matchVoices(heard, o.rows, o.names);
  // One microphone heard everybody: who is "me" is known only from the live lines.
  const mine = o.oneSide ? myVoice(heard, o.rows) : undefined;
  const fresh = heard.map((l): Row => {
    const ch = o.oneSide && l.voice !== undefined && l.voice === mine ? "me" : l.ch;
    return {
      t: wallOf(o.spans, l.start),
      ch,
      text: l.text,
      words: l.words,
      audioAt: Math.round(l.start * 10) / 10,
      ...(ch === "them" && l.voice !== undefined ? who.get(l.voice) : {}),
    };
  });
  return { ok: true, rows: [...o.rows.filter((r) => !replaced(r)), ...fresh].sort((a, b) => a.t - b.t), echo: o.lines.length - heard.length };
}
/** The voice that speaks mostly where the live transcript says "me". */
function myVoice(lines: Line[], rows: Row[]): number | undefined {
  const by = new Map<number, { me: number; all: number }>();
  for (const r of rows) {
    const p = placeOf(r);
    if (!p) continue;
    for (const l of lines) {
      const s = Math.min(l.end, p.to) - Math.max(l.start, p.from);
      if (s <= 0 || l.voice === undefined) continue;
      const v = by.get(l.voice) ?? { me: 0, all: 0 };
      v.all += s;
      if (r.ch === "me") v.me += s;
      by.set(l.voice, v);
    }
  }
  return [...by].filter(([, v]) => v.me / v.all >= 0.6).sort((a, b) => b[1].me - a[1].me)[0]?.[0];
}
