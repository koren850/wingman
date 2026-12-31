// Which speech settings get the most words right? Plays the same voices to Deepgram once per setup, at the speed of speech, and counts words.  MANUAL ONLY: it costs money.
//   pnpm stt:compare                 shows the plan and the price, sends nothing
//   pnpm stt:compare --yes           runs it (about as long as the longest set, all setups at once)
//   --sets he,en,terms,questions     default: all that this computer can make      --minutes 3   audio per set
// Sets:
//   he, en      people reading sentences: FLEURS (Google, CC BY 4.0), downloaded once into qa/cache/stt-compare
//   terms       the 40 Hebrew sentences with English tech words (data/gold/terms.json), macOS voice Carmit
//   questions   questions of the invented dev meetings in Hebrew and English, macOS voices
// Real calls are never used. The report goes to qa/cache/stt-compare/report.md (git-ignored). Synthetic voices are cleaner than people: read those rows as a comparison only.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DeepgramClient } from "@deepgram/sdk";
import { DATA, requireKeys } from "../src/env.ts";
import { errText } from "../src/errtext.ts";
import { checkScript } from "../src/lang.ts";
import { containsPhrase } from "../src/normalize.ts";
import { fitKeyterms } from "../src/providers/stt/keyterms.ts";
import { DeepgramStream } from "../src/providers/stt/deepgram.ts";
import type { SttOptions, SttResult } from "../src/providers/stt/types.ts";
import { wer, wordsRight, type Wer } from "../qa/wer.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "qa", "cache", "stt-compare");
const BYTES_PER_SEC = 32_000; // 16 kHz, 16 bit, mono
const GAP_SEC = 2; // silence between two clips

export type Clip = { text: string; pcm: Buffer; terms?: string[] };
export type SetName = "he" | "en" | "terms" | "questions";
export const SET_NAMES: readonly SetName[] = ["he", "en", "terms", "questions"];
/** USD a minute, pay as you go (deepgram.com/pricing, 26 December 2026, promotion prices). */
const PRICE = { one: 0.0048, multi: 0.0058, flux: 0.0078, keyterms: 0.0013 };
type Setup = { name: string; sets: readonly SetName[]; keyterms?: number; flux?: boolean; level?: number; opts?: Partial<SttOptions> };
const ALL = SET_NAMES;
/** `today` is what 0.0.5 sends; every other setup changes one thing against `hints`. */
export const SETUPS: Setup[] = [
  { name: "today (0.0.5)", sets: ALL, keyterms: 100, opts: { languageHints: [] } },
  { name: "hints", sets: ALL, keyterms: 100 },
  { name: "hints, 40 keyterms", sets: ["terms"], keyterms: 40 },
  { name: "hints, no keyterms", sets: ["terms"] },
  { name: "Hebrew only", sets: ["he", "terms"], keyterms: 100, opts: { language: "he" } },
  { name: "English only", sets: ["en"], keyterms: 100, opts: { language: "en" } },
  // The same voices played more quietly. If a quiet voice loses words, the app has to raise it before it sends the sound.
  { name: "hints, voice at -35 dB", sets: ["he", "en"], keyterms: 100, level: -35 },
  { name: "hints, voice at -45 dB", sets: ["he", "en"], keyterms: 100, level: -45 },
  { name: "hints, voice at -55 dB", sets: ["he", "en"], keyterms: 100, level: -55 },
  { name: "Finalize 300 ms", sets: ["he", "en", "questions"], keyterms: 100, opts: { finalizeSilenceMs: 300 } },
  { name: "Finalize 400 ms", sets: ["he", "en", "questions"], keyterms: 100, opts: { finalizeSilenceMs: 400 } },
  { name: "endpoint 500 ms", sets: ["he", "en", "questions"], keyterms: 100, opts: { endpointingMs: 500, finalizeSilenceMs: 800 } },
  { name: "Flux multilingual 1.5", sets: ALL, keyterms: 100, flux: true },
];

/** How loud every voice is played, in dB below full scale. Half of the FLEURS readers are at about -60 dB, and Deepgram misses whole phrases of those. */
export const LEVEL_DB = -20;
/** How loud the speech in a clip is: the 80th percentile of its tenths of a second, so that pauses do not count. */
export function speechLevel(pcm: Buffer): number {
  const step = BYTES_PER_SEC / 10;
  const rms: number[] = [];
  for (let at = 0; at + step <= pcm.length; at += step) {
    let sum = 0;
    for (let i = at; i < at + step; i += 2) sum += (pcm.readInt16LE(i) / 32768) ** 2;
    rms.push(Math.sqrt(sum / (step / 2)));
  }
  return 20 * Math.log10(Math.max(1e-6, pct(rms, 80) ?? 0));
}
/** The clip with its speech at `db`. A clip with high peaks stays a little lower, so that nothing is cut off. */
export function atLevel(pcm: Buffer, db = LEVEL_DB): Buffer {
  let peak = 1;
  for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
  const gain = Math.min(10 ** ((db - speechLevel(pcm)) / 20), 32_000 / peak);
  const out = Buffer.alloc(pcm.length & ~1);
  for (let i = 0; i < out.length; i += 2) out.writeInt16LE(Math.round(pcm.readInt16LE(i) * gain), i);
  return out;
}

/** The clips of one set as one recording, with the place of each clip in it (seconds). */
export function lineUp(clips: readonly Clip[]): { pcm: Buffer; at: { from: number; to: number }[] } {
  const gap = Buffer.alloc(GAP_SEC * BYTES_PER_SEC);
  const parts: Buffer[] = [gap];
  const at: { from: number; to: number }[] = [];
  let bytes = gap.length;
  for (const c of clips) {
    at.push({ from: bytes / BYTES_PER_SEC, to: (bytes + c.pcm.length) / BYTES_PER_SEC });
    parts.push(c.pcm, gap);
    bytes += c.pcm.length + gap.length;
  }
  return { pcm: Buffer.concat(parts), at };
}

/** A finished piece of text with its words on the clock of the recording. `end` = the service said that the sentence is over. */
export type Piece = { text: string; words: { word: string; start: number }[]; end: boolean; lagMs?: number };
export type Row = {
  setup: string;
  set: SetName;
  right: number;
  split: number;
  lostMarks: number;
  marks: number;
  foreign: number;
  terms?: number;
  lagP50?: number;
  lagP95?: number;
};

const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];

type Place = { from: number; to: number };
const clipAt = (at: readonly Place[], t: number) =>
  Math.max(
    0,
    at.findLastIndex((x) => t >= x.from - 0.3),
  );
/** What was heard of each clip. */
function heardOf(at: readonly Place[], pieces: readonly Piece[]): string[] {
  const heard = at.map(() => [] as string[]);
  for (const p of pieces) for (const w of p.words) heard[clipAt(at, w.start)]!.push(w.word);
  return heard.map((w) => w.join(" "));
}

/** Scores what one setup heard. Every word goes to the clip it was said in; a word in the gap goes to the clip before it. */
export function score(setup: string, set: SetName, clips: readonly Clip[], at: readonly Place[], pieces: readonly Piece[]): Row {
  const ends = clips.map(() => 0);
  for (const p of pieces) if (p.end && p.words.length) ends[clipAt(at, p.words.at(-1)!.start)]!++;
  const said = heardOf(at, pieces);
  const wers: Wer[] = clips.map((c, i) => wer(c.text, said[i]!));
  const asks = clips.flatMap((c, i) => (c.text.trim().endsWith("?") ? [said[i]!] : []));
  const terms = clips.flatMap((c, i) => (c.terms ?? []).map((t) => containsPhrase(said[i]!, t)));
  const lags = pieces.flatMap((p) => (p.end && p.lagMs !== undefined ? [p.lagMs] : []));
  return {
    setup,
    set,
    right: wordsRight(wers),
    split: ends.reduce((n, x) => n + Math.max(0, x - 1), 0),
    lostMarks: asks.filter((h) => !h.includes("?")).length,
    marks: asks.length,
    foreign: pieces.filter((p) => !checkScript(p.text).ok).length,
    ...(terms.length ? { terms: (100 * terms.filter(Boolean).length) / terms.length } : {}),
    ...(lags.length ? { lagP50: pct(lags, 50), lagP95: pct(lags, 95) } : {}),
  };
}

export const minutesOf = (clips: readonly Clip[]) => lineUp(clips).pcm.length / BYTES_PER_SEC / 60;
/** What the run costs in USD: each setup is paid for the audio it hears. */
export function price(minutes: Partial<Record<SetName, number>>, setups: readonly Setup[] = SETUPS): number {
  let usd = 0;
  for (const s of setups) {
    const lang = s.opts?.language;
    const perMin = (s.flux ? PRICE.flux : lang === "he" || lang === "en" ? PRICE.one : PRICE.multi) + (s.keyterms ? PRICE.keyterms : 0);
    for (const set of s.sets) usd += (minutes[set] ?? 0) * perMin;
  }
  return usd;
}

export function report(rows: readonly Row[], minutes: Partial<Record<SetName, number>>): string {
  const n = (x: number | undefined, unit = "", d = 0) => (x === undefined || Number.isNaN(x) ? "" : `${x.toFixed(d)}${unit}`);
  const out = ["# Speech settings compared", ""];
  for (const set of SET_NAMES) {
    const here = rows.filter((r) => r.set === set);
    if (!here.length) continue;
    out.push(`## ${set} (${n(minutes[set], "", 1)} minutes)`, "");
    out.push("| Setup | Words right | English terms right | Sentences cut in pieces | Lost question marks | Lines in another script | Wait p50 / p95 |");
    out.push("|---|---|---|---|---|---|---|");
    for (const r of here)
      out.push(
        `| ${r.setup} | ${n(r.right, "%", 1)} | ${n(r.terms, "%")} | ${r.split} | ${r.marks ? `${r.lostMarks} of ${r.marks}` : ""} | ${r.foreign} | ${n(r.lagP50, " ms")} / ${n(r.lagP95, " ms")} |`,
      );
    out.push("");
  }
  return out.join("\n");
}

// ---------- the voices ----------
/** 16 kHz mono WAV (16-bit or 32-bit float) to 16-bit samples. */
export function wavToPcm(b: Buffer): Buffer {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let fmt = 0;
  for (let o = 12; o + 8 <= b.length;) {
    const id = b.toString("latin1", o, o + 4);
    const size = b.readUInt32LE(o + 4);
    const from = o + 8;
    if (id === "fmt ") {
      fmt = b.readUInt16LE(from + 14);
      if (b.readUInt16LE(from + 2) !== 1 || b.readUInt32LE(from + 4) !== 16_000) throw new Error("expected 16 kHz mono");
    } else if (id === "data") {
      const data = b.subarray(from, Math.min(from + size, b.length));
      if (fmt === 16) return Buffer.from(data.subarray(0, data.length & ~1));
      if (fmt !== 32) throw new Error(`expected 16 or 32 bit samples, got ${fmt}`);
      const pcm = Buffer.alloc((data.length >> 2) * 2);
      for (let i = 0; i + 4 <= data.length; i += 4) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data.readFloatLE(i))) * 32767), i / 2);
      return pcm;
    }
    o = from + size + (size % 2);
  }
  throw new Error("no audio in the WAV file");
}
/** Clips until `minutes` are full. */
function fill(minutes: number, clips: Iterable<Clip>): Clip[] {
  const out: Clip[] = [];
  let sec = 0;
  for (const c of clips) {
    if (sec >= minutes * 60) break;
    out.push(c);
    sec += c.pcm.length / BYTES_PER_SEC + GAP_SEC;
  }
  return out;
}

const FLEURS = { he: "he_il", en: "en_us" };
/** The first 40 MB of the archive hold the texts and about 80 recordings of the dev split: enough, and the whole file is 2 GB. */
async function fleurs(lang: "he" | "en", minutes: number): Promise<Clip[]> {
  const id = FLEURS[lang];
  const dir = join(OUT, id);
  if (!existsSync(join(dir, "dev.tsv"))) {
    console.log(`downloading ${id} (40 MB)`);
    mkdirSync(OUT, { recursive: true });
    const res = await fetch(`https://storage.googleapis.com/xtreme_translations/FLEURS102/${id}.tar.gz`, { headers: { range: "bytes=0-39999999" } });
    if (!res.ok) throw new Error(`FLEURS ${id}: HTTP ${res.status}`);
    const part = Buffer.from(await res.arrayBuffer());
    // tar complains about the cut end; the files before it are whole.
    await new Promise<void>((done, fail) => {
      const p = spawn("tar", ["xzf", "-", "-C", OUT], { stdio: ["pipe", "ignore", "ignore"] });
      p.on("error", fail);
      p.on("close", () => done());
      p.stdin.on("error", () => {});
      p.stdin.end(part);
    });
  }
  const wavs = new Set(readdirSync(join(dir, "audio", "dev")));
  const seen = new Set<string>();
  const lines = readFileSync(join(dir, "dev.tsv"), "utf8").split("\n");
  return fill(
    minutes,
    (function* () {
      for (const line of lines) {
        const [sentence, file, text] = line.split("\t");
        if (!file || !text || !wavs.has(file) || seen.has(sentence!)) continue;
        seen.add(sentence!); // one reader for each sentence
        const b = readFileSync(join(dir, "audio", "dev", file));
        if (b.length < 44 || b.readUInt32LE(4) + 8 > b.length) continue; // the last one can be cut
        yield { text, pcm: wavToPcm(b) };
      }
    })(),
  );
}
function speak(voice: string, text: string): Buffer {
  const file = join(OUT, "say.wav");
  execFileSync("say", ["-v", voice, "-o", file, "--file-format=WAVE", "--data-format=LEI16@16000", text]);
  return wavToPcm(readFileSync(file));
}
function termClips(minutes: number): Clip[] {
  const items = JSON.parse(readFileSync(join(DATA, "gold", "terms.json"), "utf8")) as { sentence: string; terms: string[] }[];
  return fill(
    minutes,
    (function* () {
      for (const i of items) yield { text: i.sentence, terms: i.terms, pcm: speak("Carmit", i.sentence) };
    })(),
  );
}
function questionClips(minutes: number): Clip[] {
  const dir = join(DATA, "meetings", "dev");
  const of = (lang: string) =>
    readdirSync(dir)
      .filter((f) => f.endsWith(`-${lang}.json`))
      .sort()
      .flatMap((f) => (JSON.parse(readFileSync(join(dir, f), "utf8")) as { lines: { text: string }[] }).lines)
      .map((l) => l.text)
      .filter((t) => t.endsWith("?") && t.length < 120);
  const he = of("he");
  const en = of("en");
  return fill(
    minutes,
    (function* () {
      for (const [i, t] of he.entries()) {
        yield { text: t, pcm: speak("Carmit", t) };
        if (en[i]) yield { text: en[i], pcm: speak("Samantha", en[i]) };
      }
    })(),
  );
}

// ---------- the run ----------
type Ear = { send(pcm: Buffer): unknown; close(): Promise<void> };
async function nova(apiKey: string, s: Setup, terms: string[], heard: (p: Piece) => void, baseUrl?: string): Promise<Ear> {
  // The settings of the app (config/defaults.yaml), with what this setup changes.
  const d = new DeepgramStream({ apiKey, channel: "them", language: "multi", endpointingMs: 200, diarize: false, keyterms: terms, baseUrl, ...s.opts });
  d.on("error", (e) => console.error(`${s.name}: ${errText(e)}`));
  d.on("open_reduced", (e) => console.error(`${s.name}: Deepgram refused the full request and took ${e.keyterms} keyterms and ${e.hints} language hints`));
  d.on("reconnected", () => console.error(`${s.name}: the connection dropped, its numbers are not right`));
  d.on("result", (r: SttResult) => {
    if (r.isFinal && (r.text || r.speechFinal))
      heard({ text: r.text, words: r.words, end: r.speechFinal, lagMs: r.speechFinal && r.speechEndWall ? r.arrivedAt - r.speechEndWall : undefined });
  });
  await d.open();
  return d;
}
async function flux(apiKey: string, terms: string[], heard: (p: Piece) => void, baseUrl?: string): Promise<Ear> {
  const conn = await new DeepgramClient({ apiKey, ...(baseUrl ? { baseUrl } : {}) }).listen.v2.connect({
    model: "flux-general-multi-v1.5",
    encoding: "linear16",
    sample_rate: 16000,
    language_hint: ["he", "en"],
    numerals: "true",
    keyterm: terms,
    Authorization: `Token ${apiKey}`,
  } as never);
  let sent = 0;
  conn.on("message", (m) => {
    if (m?.type === "Error") console.error(`Flux: ${m.code} ${m.description}`);
    if (m?.type !== "TurnInfo" || m.event !== "EndOfTurn") return;
    const words = m.words.map((w) => ({ word: w.word, start: w.start ?? m.audio_window_start }));
    const last = m.words.at(-1)?.end;
    heard({ text: m.transcript, words, end: true, lagMs: last === undefined ? undefined : (sent / BYTES_PER_SEC - last) * 1000 });
  });
  conn.on("error", (e: Error) => console.error(`Flux: ${errText(e)}`));
  conn.connect();
  await conn.waitForOpen();
  return {
    send(pcm) {
      conn.sendMedia(pcm);
      sent += pcm.length;
    },
    async close() {
      conn.sendCloseStream({ type: "CloseStream" });
      await new Promise((r) => setTimeout(r, 1500));
      conn.close();
    },
  };
}

/** Plays one set to all its setups at the same moment. A setup that fails is left out with a line that says why. */
export async function play(apiKey: string, set: SetName, clips: Clip[], terms: string[], baseUrl?: string): Promise<Row[]> {
  const { pcm, at } = lineUp(clips);
  const sound = new Map<number, Buffer>();
  const soundAt = (db: number) => {
    if (!sound.has(db)) sound.set(db, lineUp(clips.map((c) => ({ ...c, pcm: atLevel(c.pcm, db) }))).pcm);
    return sound.get(db)!;
  };
  const runs = await Promise.all(
    SETUPS.filter((s) => s.sets.includes(set)).map(async (s) => {
      const pieces: Piece[] = [];
      const words = s.keyterms ? fitKeyterms(terms, s.keyterms) : [];
      try {
        const ear = s.flux ? await flux(apiKey, words, (p) => pieces.push(p), baseUrl) : await nova(apiKey, s, words, (p) => pieces.push(p), baseUrl);
        return [{ s, ear, pieces, pcm: soundAt(s.level ?? LEVEL_DB) }];
      } catch (e) {
        console.error(`${s.name} (${set}): did not open: ${errText(e)}`);
        return [];
      }
    }),
  ).then((x) => x.flat());
  const chunk = BYTES_PER_SEC / 10;
  const t0 = performance.now();
  for (let i = 0; i * chunk < pcm.length; i++) {
    for (const r of runs) r.ear.send(r.pcm.subarray(i * chunk, (i + 1) * chunk));
    await new Promise((r) => setTimeout(r, Math.max(0, t0 + (i + 1) * 100 - performance.now())));
  }
  await new Promise((r) => setTimeout(r, 2500)); // the last words
  await Promise.all(runs.map((r) => r.ear.close()));
  const say = (r: (typeof runs)[number]) =>
    `## ${set}, ${r.s.name}\n${heardOf(at, r.pieces)
      .map((h, i) => `${wer(clips[i]!.text, h).errors} wrong\n  said:  ${clips[i]!.text}\n  heard: ${h}`)
      .join("\n")}\n`;
  writeFileSync(join(OUT, `heard-${set}.md`), runs.map(say).join("\n"));
  return runs.map((r) => score(r.s.name, set, clips, at, r.pieces));
}

async function main(argv: string[]) {
  const flag = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const minutes = Math.min(15, Math.max(0.5, Number(flag("--minutes") ?? 3) || 3));
  const mac = process.platform === "darwin";
  const wanted = (flag("--sets")?.split(",") ?? SET_NAMES.filter((s) => mac || s === "he" || s === "en")) as SetName[];
  const bad = wanted.find((s) => !SET_NAMES.includes(s));
  if (bad) throw new Error(`unknown set "${bad}". Sets: ${SET_NAMES.join(", ")}`);
  mkdirSync(OUT, { recursive: true });
  const make = { he: () => fleurs("he", minutes), en: () => fleurs("en", minutes), terms: () => termClips(minutes), questions: () => questionClips(minutes) };
  const sets = new Map<SetName, Clip[]>();
  for (const s of wanted) sets.set(s, await make[s]());
  const mins = Object.fromEntries([...sets].map(([s, c]) => [s, minutesOf(c)]));
  for (const [s, c] of sets) console.log(`${s}: ${c.length} clips, ${mins[s]!.toFixed(1)} minutes, ${SETUPS.filter((x) => x.sets.includes(s)).length} setups`);
  console.log(`cost: about $${price(mins).toFixed(2)} at Deepgram's prices of 26 December 2026`);
  if (!argv.includes("--yes")) return console.log("Nothing was sent. Add --yes to run it.");
  const { deepgram } = requireKeys(["deepgram"]);
  const terms = readFileSync(join(DATA, "example-pack", "keyterms.txt"), "utf8")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const rows = (await Promise.all([...sets].map(([s, c]) => play(deepgram, s, c, terms)))).flat();
  const text = report(rows, mins);
  writeFileSync(join(OUT, "report.md"), text);
  writeFileSync(join(OUT, "report.json"), JSON.stringify(rows, null, 1));
  console.log(`\n${text}\nSaved in ${OUT}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2)).catch((e) => {
    console.error(errText(e));
    process.exitCode = 1;
  });
}
