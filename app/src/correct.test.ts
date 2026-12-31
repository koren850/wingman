// "Correct transcript": the request, how the answer becomes lines, who is who, what stays from the live transcript, and the files, against a pretend service.
// All calls are invented.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import saved from "../shared/saved-transcript.cjs";
import { correct, correctQuery, linesOf, matchVoices, parseAnswer, spansOf, wallOf, withoutEcho, wordEnd, type Answer, type Row } from "./correct.ts";
import { correctCall } from "./correct-cli.ts";
import type { Word } from "./providers/stt/types.ts";
import { loadCallData } from "./summary.ts";

const T0 = 1_800_000_000_000;
/** Words of 0.3 s, one after the other from `start`. */
const say = (text: string, start: number, speaker?: number): Word[] =>
  text.split(" ").map((word, i) => ({ word, start: start + i * 0.35, end: start + i * 0.35 + 0.3, ...(speaker === undefined ? {} : { speaker }) }));
const row = (ch: "me" | "them", text: string, audioAt: number | undefined, more: Partial<Row> = {}): Row => ({
  t: T0 + ((audioAt ?? 0) + text.split(" ").length * 0.35) * 1000,
  ch,
  text,
  words: say(text, 100),
  ...(audioAt === undefined ? {} : { audioAt }),
  ...more,
});
const answer = (me: Word[], them: Word[], duration = 60): Answer => ({
  metadata: { duration },
  results: {
    channels: [me, them].map((words) => ({ alternatives: [{ words: words.map((w) => ({ ...w, punctuated_word: w.word, word: w.word.toLowerCase() })) }] })),
  },
});
const base = { spans: [{ wall: T0, pos: 0 }], names: new Map<number, string>(), seconds: 60, oneSide: false };

test("correct: the request asks for two channels, or for voices alone when one microphone heard everybody", () => {
  const o = { model: "nova-3", language: "multi", voices: true, keyterms: ["Dana Levi", "כרמל"], mipOptOut: true, oneSide: false };
  const q = correctQuery(o);
  assert.deepEqual(q.getAll("keyterm"), ["Dana Levi", "כרמל"]);
  assert.deepEqual([q.get("multichannel"), q.get("diarize_model"), q.get("mip_opt_out"), q.get("diarize")], ["true", "latest", "true", null]);
  const p = correctQuery({ ...o, oneSide: true, mipOptOut: false, voices: false });
  assert.deepEqual([p.get("multichannel"), p.get("mip_opt_out"), p.get("diarize_model")], [null, null, null]);
});

test("correct: a line ends at a pause, at another voice and after a long sentence; one stray word in another voice does not cut it", () => {
  const texts = (w: Word[]) => linesOf("them", w).map((l) => l.text);
  assert.deepEqual(texts([...say("we can start", 0), ...say("on Sunday", 3)]), ["we can start", "on Sunday"]);
  assert.deepEqual(texts([...say("is it ready", 0, 0), ...say("not yet", 1.1, 1)]), ["is it ready", "not yet"]);
  const stray = [...say("the site", 0, 0), ...say("is", 0.7, 1), ...say("slow today", 1.05, 0)];
  assert.deepEqual(texts(stray), ["the site is slow today"]);
  const answerAlone = [...say("ready now?", 0, 0), ...say("Yes.", 2, 1), ...say("good then", 4, 0)];
  assert.deepEqual(texts(answerAlone), ["ready now?", "Yes.", "good then"], "a one-word answer between pauses is a line of its own");
  const long = Array.from({ length: 12 }, (_, i) => say("this is a long sentence number.", i * 2.1)).flat();
  assert.ok(texts(long).length > 1 && texts(long).every((t) => t.length < 300 && t.endsWith(".")));
});

test("correct: a word that the service stretches over a silence does not hide the pause, so the other side's turn stays between two lines", () => {
  // As the recorded service answers: starts are right, the last word of a turn "ends" where the next one starts.
  const stretched = (...turns: Word[][]) => {
    const all = turns.flat();
    return all.map((w, i) => (all[i + 1] ? { ...w, end: all[i + 1].start } : w));
  };
  const me = stretched(say("I will check it.", 0), say("Yes, automatic backups.", 6));
  const them = stretched(say("Do you have a backup?", 3), say("How much is it?", 9));
  const { lines } = parseAnswer(answer(me, them), false);
  assert.deepEqual(
    lines.map((l) => `${l.ch}: ${l.text}`),
    ["me: I will check it.", "them: Do you have a backup?", "me: Yes, automatic backups.", "them: How much is it?"],
  );
  assert.ok(lines[0].end < 3, "the line ends where the talk ended, not at the next word");
  assert.equal(wordEnd("150", 0, 1.4), 1.4, "a number takes longer to say than its digits show");
  assert.equal(wordEnd("ok", 5, 5.2), 5.2, "a normal word keeps its end");
});

test("correct: an answer without two channels is refused, never read as a transcript", () => {
  assert.throws(() => parseAnswer({} as Answer, false));
  assert.throws(() => parseAnswer({ results: { channels: [{}] } }, false));
  assert.equal(parseAnswer({ results: { channels: [{}, {}] } }, false).lines.length, 0);
});

test("correct: the other side's words in the microphone are dropped, the user's own words and short answers stay", () => {
  const them = linesOf("them", say("how much is the hosting per month", 10));
  const me = [
    say("how much is the hosting per month", 10.1),
    say("yes", 12),
    say("how much is the hosting per month", 30),
    say("it depends on the size", 14),
  ].flatMap((w) => linesOf("me", w));
  assert.deepEqual(
    withoutEcho([...them, ...me])
      .filter((l) => l.ch === "me")
      .map((l) => l.start),
    [12, 30, 14],
    "the same words later are the user repeating the question",
  );
});

test("correct: times follow the switch: a stretch that was not saved is not in the file", () => {
  const ev = (on: boolean, s: number) => ({ type: "recording", on, t: T0 + s * 1000 });
  const spans = spansOf([ev(true, 0), ev(false, 10), { type: "x" }, ev(true, 100)], 0);
  assert.deepEqual([wallOf(spans, 4), wallOf(spans, 12)], [T0 + 4000, T0 + 102_000]);
  assert.deepEqual(spansOf([], T0), [{ wall: T0, pos: 0 }]);
});

test("correct: voices keep the numbers and names of the call; an unclear voice gets a new number and no name", () => {
  const rows = [
    row("them", "hello I am here for the budget", 0, { spk: 1 }),
    row("them", "and I look after the servers", 5, { spk: 2 }),
    row("them", "the budget is closed now", 10, { spk: 3 }),
  ];
  const names = new Map([
    [1, "Dana"],
    [3, "Dana"], // the same person after a reconnect
  ]);
  const lines = linesOf("them", [
    ...say("hello I am here for the budget", 0, 5),
    ...say("and I look after the servers", 5, 4),
    ...say("the budget is closed now", 10, 5),
    ...say("who is this", 20, 6),
  ]);
  const who = matchVoices(lines, rows, names);
  assert.deepEqual([who.get(5), who.get(4), who.get(6)], [{ spk: 1, name: "Dana" }, { spk: 2 }, { spk: 4 }]);
  const mixed = matchVoices(
    linesOf("them", say("hello I am here for the budget and I look after the servers", 0, 0)),
    [rows[0], { ...rows[1], audioAt: 2.45 }],
    names,
  );
  assert.deepEqual(mixed.get(0), { spk: 3 + 1 }, "half and half: no name");
});

test("correct: parts without sound keep their live lines, a gap that the sound covers goes away, and a much shorter text is refused", () => {
  const rows: Row[] = [
    row("them", "before saving started", undefined, { t: T0 - 5000 }),
    row("them", "can we mow the site", 2),
    { t: T0 + 20_000, type: "gap", side: "them", from: T0 + 10_000, to: T0 + 20_000 },
    { t: T0 + 90_000, type: "gap", side: "them", from: T0 + 80_000, to: T0 + 90_000 },
  ];
  const lines = [...linesOf("them", say("Can we move the site?", 2)), ...linesOf("them", say("I said Monday.", 12)), ...linesOf("me", say("Fine.", 14))];
  const r = correct({ ...base, rows, lines });
  assert.ok(r.ok);
  assert.deepEqual(
    r.rows.map((x) => x.text ?? x.type),
    ["before saving started", "Can we move the site?", "I said Monday.", "Fine.", "gap"],
  );
  assert.deepEqual([r.rows[1].t, r.rows[1].audioAt], [T0 + 2000, 2]);
  const many = Array.from({ length: 10 }, (_, i) => row("them", "one two three four five", i * 3));
  assert.deepEqual(correct({ ...base, rows: many, lines }), { ok: false, reason: "poor" });
  assert.deepEqual(correct({ ...base, rows, lines: [] }), { ok: false, reason: "empty" });
});

test("correct: one microphone for everybody: the user's voice is found from the live lines", () => {
  const rows = [row("me", "good morning to you", 0), row("them", "good morning can you hear", 4), row("me", "yes I hear you well", 8)];
  const lines = linesOf("them", [...say("Good morning to you", 0, 0), ...say("Good morning can you hear", 4, 1), ...say("Yes I hear you well", 8, 0)]);
  const r = correct({ ...base, oneSide: true, rows, lines });
  assert.ok(r.ok);
  assert.deepEqual(
    r.rows.map((x) => x.ch),
    ["me", "them", "me"],
  );
  assert.equal(r.rows[0].spk, undefined);
});

/** A saved call with sound, and a pretend service that answers with `status` and `body`. */
function savedCall(replies: { status: number; body?: unknown }[]) {
  const dir = mkdtempSync(join(tmpdir(), "wm-correct-"));
  const live = [row("them", "can we mow the site", 2, { spk: 1 }), row("me", "yes we ken", 6)];
  const put = (f: string, rows: object[]) => writeFileSync(join(dir, f), rows.map((r) => JSON.stringify(r) + "\n").join(""));
  put("transcript.jsonl", live);
  put("cards.jsonl", [{ type: "speaker", spk: 1, name: "Dana" }]);
  put("events.jsonl", [{ t: T0, type: "recording", on: true }]);
  put("usage.jsonl", [{ t: T0, role: "summary", llmUsd: 0.1, sttUsd: 0.2, totalUsd: 0.3 }]);
  writeFileSync(join(dir, "audio.opus"), "OggS-pretend");
  writeFileSync(join(dir, "audio.json"), JSON.stringify({ v: 1, startedAt: T0, seconds: 1800 }));
  const seen: { url: URL; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url: new URL(url), init });
    const r = replies[Math.min(seen.length, replies.length) - 1];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  }) as unknown as typeof fetch;
  const run = () => correctCall(dir, { key: "invented-key", fetch: f, now: () => T0 + 1e6 });
  const text = (file: string) => readFileSync(join(dir, file), "utf8");
  return { dir, seen, run, text, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const good = answer(say("Yes, we can.", 6), say("Can we move the site?", 2, 0), 1800);

test("correct: the files: the original is untouched, the cost is booked, and the switch decides what the summary reads", async () => {
  const c = savedCall([{ status: 200, body: good }]);
  try {
    const before = c.text("transcript.jsonl");
    const r = await c.run();
    assert.ok(r.ok);
    assert.ok(Math.abs(r.usd - 0.312) < 0.0785, `${r.usd} for half an hour of two sides`);
    assert.equal(c.seen[0].url.origin + c.seen[0].url.pathname, "https://api.deepgram.com/v1/listen");
    assert.equal(c.text("transcript.jsonl"), before);
    const rows = c
      .text(saved.CORRECTED)
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.deepEqual(
      rows.map((x) => [x.ch, x.text, x.spk, x.name]),
      [
        ["them", "Can we move the site?", 1, "Dana"],
        ["me", "Yes, we can.", undefined, undefined],
      ],
    );
    const total = c
      .text("usage.jsonl")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .at(-1);
    assert.equal(total.role, "summary");
    assert.ok(Math.abs(total.totalUsd - 0.3 - r.usd) < 1e-6);
    if (process.platform !== "win32") for (const f of [saved.CORRECTED, saved.CORRECTION_INFO]) assert.equal(statSync(join(c.dir, f)).mode & 0o777, 0o600, f);
    assert.equal(loadCallData(c.dir).lines[0].text, "Can we move the site?");
    saved.useCorrection(c.dir, false);
    assert.equal(loadCallData(c.dir).lines[0].text, "can we mow the site");
    assert.equal(saved.useCorrection(c.dir, true)?.use, true);
    assert.equal(saved.transcriptFile(c.dir), saved.CORRECTED);
    rmSync(join(c.dir, saved.CORRECTION_INFO));
    assert.equal(saved.transcriptFile(c.dir), saved.ORIGINAL, "no choice on file: the original");
  } finally {
    c.done();
  }
});

test("correct: every failure says why and leaves no correction; a refused word list is tried once without it", async () => {
  for (const [status, reason] of [
    [401, "key"],
    [402, "credit"],
    [429, "busy"],
    [500, "service"],
  ] as const) {
    const c = savedCall([{ status }]);
    assert.deepEqual(await c.run(), { ok: false, reason });
    assert.equal(existsSync(join(c.dir, saved.CORRECTED)), false);
    assert.equal(c.text("usage.jsonl").trim().split("\n").length, 1, "nothing was paid");
    c.done();
  }
  const odd = savedCall([{ status: 200, body: { hello: 1 } }]);
  assert.deepEqual(await odd.run(), { ok: false, reason: "service" });
  odd.done();
  const silent = savedCall([{ status: 200, body: answer([], []) }]);
  assert.deepEqual(await silent.run(), { ok: false, reason: "empty" });
  assert.match(silent.text("usage.jsonl"), /"role":"correct"/, "an answer is paid for, also when it is not used");
  silent.done();
  const terms = savedCall([{ status: 400 }, { status: 200, body: good }]);
  const r = await terms.run();
  if (terms.seen[0].url.searchParams.has("keyterm")) {
    assert.ok(r.ok);
    assert.equal(terms.seen[1].url.searchParams.has("keyterm"), false);
  } else assert.deepEqual(r, { ok: false, reason: "service" });
  terms.done();
  const none = savedCall([]);
  rmSync(join(none.dir, "audio.opus"));
  assert.deepEqual(await none.run(), { ok: false, reason: "no-audio" });
  none.done();
});
