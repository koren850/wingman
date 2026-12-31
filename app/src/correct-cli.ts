// Child process for "Correct transcript" on the call page (dashboard/window.cjs, "audio:correct"). It sends the saved sound of one call to Deepgram and PAYS for it.
// stdin: { id }. It writes transcript.corrected.jsonl and correction.json (mode 600) and prints one JSON line: { ok: true, usd } or { ok: false, reason }.
// The original transcript is never changed, and call text is never printed.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import callAudio from "../shared/call-audio.cjs";
import saved from "../shared/saved-transcript.cjs";
import { correct, correctQuery, parseAnswer, spansOf, type Answer, type Row } from "./correct.ts";
import { CALLS, loadKeys } from "./env.ts";
import { realKeychain } from "./keychain.ts";
import { effectiveKeyterms } from "./providers/stt/index.ts";
import { expandHome, loadSettings } from "./settings.ts";

export type CorrectReason = "bad-input" | "no-audio" | "no-key" | "key" | "credit" | "busy" | "network" | "service" | "empty" | "poor" | "failed";
export type CorrectResult = { ok: true; usd: number } | { ok: false; reason: CorrectReason };

const URL_LIVE = "https://api.deepgram.com/v1/listen";
const TIMEOUT_MS = 10 * 60_000; // Deepgram gives up on a file after about this long
/** A pretend service for tests: only on this computer, so the variable can never send a call somewhere else. */
const serviceUrl = (env = process.env) => (/^http:\/\/127\.0\.0\.1:\d+\/v1\/listen$/.test(env.WINGMAN_CORRECT_URL ?? "") ? env.WINGMAN_CORRECT_URL! : URL_LIVE);

const readRows = (dir: string, f: string): Row[] => {
  if (!existsSync(join(dir, f))) return [];
  return readFileSync(join(dir, f), "utf8")
    .split("\n")
    .flatMap((l) => {
      try {
        const r = JSON.parse(l);
        return r && typeof r === "object" ? [r] : [];
      } catch {
        return []; // an empty line, or the last one of a call that was cut off
      }
    });
};
const readJson = (f: string): Record<string, unknown> => {
  try {
    return JSON.parse(readFileSync(f, "utf8")) ?? {};
  } catch {
    return {};
  }
};
function writeWhole(file: string, text: string) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, file);
}
const reasonOf = (status: number): CorrectReason =>
  status === 401 || status === 403 ? "key" : status === 402 ? "credit" : status === 429 ? "busy" : "service";

export async function correctCall(dir: string, o: { key?: string; url?: string; fetch?: typeof fetch; now?: () => number } = {}): Promise<CorrectResult> {
  const audio = callAudio.audioInfo(dir);
  if (!audio) return { ok: false, reason: "no-audio" };
  const { settings: S } = loadSettings({ argv: [] });
  const key = o.key ?? loadKeys(expandHome(S.keys.file), process.env, realKeychain()).deepgram;
  if (!key) return { ok: false, reason: "no-key" };
  const now = o.now ?? Date.now;
  const oneSide = !!audio.oneSide;
  const model = !S.stt.model || S.stt.model === "default" ? "nova-3" : S.stt.model;
  // The names of the meeting's plan are not kept with the call; the person's own word list is.
  const keyterms = effectiveKeyterms(S, undefined);
  const body = readFileSync(join(dir, callAudio.AUDIO_FILE));
  const send = (terms: string[]) =>
    (o.fetch ?? fetch)(
      `${o.url ?? serviceUrl()}?${correctQuery({ model, language: S.stt.language === "auto" ? "multi" : S.stt.language, oneSide, voices: S.stt.speakers || oneSide, keyterms: terms, mipOptOut: S.stt.deepgram.mipOptOut })}`,
      { method: "POST", headers: { Authorization: `Token ${key}`, "Content-Type": "audio/ogg" }, body, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
  let answer: Answer,
    usedTerms = keyterms.length > 0;
  try {
    let r = await send(keyterms);
    if (r.status === 400 && usedTerms) {
      // the word list may be what it refuses (as in the live connection): once more without it. A refused request is not billed.
      usedTerms = false;
      r = await send([]);
    }
    if (!r.ok) return { ok: false, reason: reasonOf(r.status) };
    answer = (await r.json()) as Answer;
  } catch {
    return { ok: false, reason: "network" };
  }
  let parsed: ReturnType<typeof parseAnswer>;
  try {
    parsed = parseAnswer(answer, oneSide);
  } catch {
    return { ok: false, reason: "service" };
  }
  // From here on it is paid for, also when the result is not used.
  const usd = saved.usdFor(parsed.seconds, oneSide ? 1 : 2, usedTerms);
  bookCost(dir, usd, model, now());
  const names = new Map<number, string>();
  for (const c of readRows(dir, "cards.jsonl"))
    if (c.type === "speaker" && Number.isInteger(c.spk) && typeof c.name === "string") names.set(c.spk!, c.name.trim());
  const res = correct({
    rows: readRows(dir, saved.ORIGINAL),
    lines: parsed.lines,
    seconds: parsed.seconds,
    spans: spansOf(
      readRows(dir, "events.jsonl"),
      Number(readJson(join(dir, callAudio.AUDIO_INFO)).startedAt) || Date.parse(String(readJson(join(dir, "call.json")).startedAt)) || 0,
    ),
    names,
    oneSide,
  });
  if (!res.ok) return { ok: false, reason: res.reason };
  // correction.json first: it means nothing until the corrected file is there
  writeWhole(join(dir, saved.CORRECTION_INFO), JSON.stringify({ v: 1, at: now(), use: true, model, usd: Number(usd.toFixed(4)), echo: res.echo }) + "\n");
  writeWhole(join(dir, saved.CORRECTED), res.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { ok: true, usd };
}

/** Adds the cost to the call: a row of its own, and a new totals row (the cost views read the last "summary" row). */
function bookCost(dir: string, usd: number, model: string, t: number) {
  const prev = readRows(dir, "usage.jsonl")
    .filter((u) => u.role === "summary")
    .at(-1) as { totalUsd?: number; sttUsd?: number } | undefined;
  const rows: object[] = [{ t, role: "correct", model, usd }];
  if (prev && typeof prev.totalUsd === "number")
    rows.push({ ...prev, t, totalUsd: prev.totalUsd + usd, ...(typeof prev.sttUsd === "number" ? { sttUsd: prev.sttUsd + usd } : {}) });
  appendFileSync(join(dir, "usage.jsonl"), rows.map((r) => JSON.stringify(r) + "\n").join(""), { mode: 0o600 });
}

async function main() {
  let raw = "";
  for await (const c of process.stdin) raw += c;
  const { id } = JSON.parse(raw) as { id?: unknown };
  if (typeof id !== "string" || !/^[0-9A-Za-z]{10,40}$/.test(id)) return { ok: false, reason: "bad-input" };
  return correctCall(join(CALLS, id));
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  main()
    .catch(() => ({ ok: false, reason: "failed" }))
    .then((r) => process.stdout.write(JSON.stringify(r) + "\n"));
