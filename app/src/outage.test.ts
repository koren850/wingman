// A transcription outage: it is not silence (no idle stop), the fallback chain is walked again on a retry, the lost stretch is marked in the call
// record, and phone mode forgets the old voice numbers. Fake streams only; no sockets, no audio hardware.
import "./test-setup.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { createRequire } from "node:module";
import { SttChannel } from "./providers/stt/channel.ts";
import { PhoneRouter } from "./phone.ts";
import { ProviderError } from "./providers/errors.ts";
import type { SttProvider, SttStreamLike } from "./providers/stt/types.ts";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";

class Stream extends EventEmitter implements SttStreamLike {
  isOpen = false;
  dropped = 0;
  audioSeconds = 0;
  constructor(private fail: () => number | undefined) {
    super();
  }
  async open() {
    const status = this.fail();
    if (status) throw Object.assign(new Error("refused"), { statusCode: status });
    this.isOpen = true;
  }
  send() {
    return this.isOpen;
  }
  async close() {
    this.isOpen = false;
  }
}
const provider = (id: string, fail: () => number | undefined, streams: Stream[] = []) =>
  ({
    id,
    experimental: false,
    capabilities: { keyterms: false, diarize: false, interim: true, maxKeyterms: 0 },
    create: () => {
      const s = new Stream(fail);
      streams.push(s);
      return s;
    },
    probe: async () => ({ ok: true }),
  }) as unknown as SttProvider;
const channel = (chain: SttProvider[], now: () => number) =>
  new SttChannel({ channel: "them", chain, keyOf: () => "k", base: {}, circuit: { failures: 3, windowMs: 1000 }, ringMs: 2000, rxSilenceMs: 0, now });

/** 100 ms of 16 kHz audio at a given level (0-1). */
const chunk = (level: number) => {
  const b = Buffer.alloc(3200);
  for (let i = 0; i < 1600; i++) b.writeInt16LE(Math.round(level * 32000), i * 2);
  return b;
};
const talk = chunk(0.3),
  quiet = chunk(0);

async function outage(audio: Buffer) {
  let t = 1_000_000,
    down = 0;
  const streams: Stream[] = [];
  const ch = channel([provider("deepgram", () => down || undefined, streams)], () => t);
  const gaps: { from: number; to: number }[] = [];
  ch.on("gap", (g) => gaps.push(g));
  await ch.open();
  streams[0].isOpen = false;
  down = 503;
  const from = t + 100;
  for (let i = 0; i < 3000; i++) {
    t += 100;
    ch.send(audio);
  }
  await ch.reopen().catch(() => {});
  down = 0;
  await ch.reopen();
  await ch.close();
  return { gaps, from, to: t };
}

test("talk during an outage is reported as a gap with both times; what the ring replays does not count as lost", async () => {
  const r = await outage(talk);
  assert.equal(r.gaps.length, 1);
  assert.equal(r.gaps[0].from, r.from);
  assert.equal(r.gaps[0].to, r.to - 2000);
});

test("a silent outage leaves no gap", async () => {
  assert.deepEqual((await outage(quiet)).gaps, []);
});

test("an outage that is still going when the call ends is reported at close", async () => {
  let t = 1_000_000;
  const ch = channel([provider("deepgram", () => 503)], () => t);
  const gaps: unknown[] = [];
  ch.on("gap", (g) => gaps.push(g));
  await ch.reopen().catch(() => {});
  ch.send(talk);
  t += 60_000;
  await ch.close();
  assert.equal(gaps.length, 1);
});

test("a fallback that failed at the moment of switching is tried again on the next reopen", async () => {
  let fallbackFails = 1;
  const streams: Stream[] = [];
  let primaryStatus = 0;
  const ch = channel(
    [provider("deepgram", () => primaryStatus || undefined, streams), provider("soniox", () => (fallbackFails-- > 0 ? 503 : undefined), streams)],
    () => Date.now(),
  );
  const switched: { to: string }[] = [];
  ch.on("switched", (d) => switched.push(d));
  await ch.open();
  primaryStatus = 402;
  streams[0].isOpen = false;
  const exhausted = new Promise((r) => ch.once("exhausted", r));
  void ch.switchNext(new ProviderError("quota", "deepgram", "no credit"));
  await exhausted;
  await ch.reopen();
  assert.equal(ch.provider, "soniox");
  assert.equal(ch.isOpen, true);
  assert.deepEqual(
    switched.map((s) => s.to),
    ["soniox"],
  );
  await ch.close();
});

test("phone mode: after a reconnect renumbers the voices, the louder voice is still the user", () => {
  const phone = new PhoneRouter();
  let wall = 1_000_000;
  const turn = (speaker: number, level: number) => {
    wall += 1000;
    phone.recordMic(chunk(level), wall);
    const words = ["one", "two", "three"].map((word, i) => ({ word, start: i * 0.03, end: (i + 1) * 0.03, speaker }));
    return phone.route({ channel: "me", text: "one two three", isFinal: true, speechFinal: true, words, arrivedAt: wall, speechEndWall: wall })[0].channel;
  };
  for (let i = 0; i < 6; i++) {
    turn(0, 0.3);
    turn(1, 0.03);
  }
  phone.reset();
  turn(0, 0.03);
  turn(1, 0.3);
  assert.equal(turn(0, 0.03), "them");
  assert.equal(turn(1, 0.3), "me");
});

let e: Engine;
before(async () => {
  e = await setupEngine();
});
after(() => e?.stop());

test("the call does not stop itself while transcription is down and people talk; with silent audio it still does", async () => {
  const degrade = await import("./engine/degrade.ts");
  const { lifecycle } = await import("./engine/lifecycle.ts");
  const { chans, mono } = await import("./engine/state.ts");
  const real = lifecycle.shutdown;
  let stops = 0;
  lifecycle.shutdown = async () => void stops++;
  try {
    const down = channel([provider("deepgram", () => 402)], () => Date.now());
    await down.reopen().catch(() => {});
    chans.them = down;
    e.st.voice.lastSpeechMono = e.st.call.consentedMono = mono();
    const run = async (audio: Buffer) => {
      for (let i = 0; i < 20 * 60; i++) {
        down.send(audio);
        await e.vc.advance(1000);
        degrade.tickHealth();
      }
    };
    await run(talk);
    assert.equal(stops, 0);
    assert.ok(!e.rows.some((r) => r.health && /nobody|אף אחד/i.test(String(r.say))), "no idle warning");
    await run(quiet);
    assert.ok(stops > 0);
  } finally {
    lifecycle.shutdown = real;
  }
});

test("the gap marker reaches the summary input and the call view, and an old transcript reader sees no line in it", async () => {
  const { loadCallData, buildPrompt } = await import("./summary.ts");
  const dir = join(dirname(e.boot.log.dir), "01J0000000000000000000000A");
  mkdirSync(dir, { recursive: true });
  const from = Date.parse("2026-01-01T10:14:00");
  writeFileSync(
    join(dir, "transcript.jsonl"),
    [
      { t: from - 1000, ch: "them", text: "the budget is open" },
      { t: from + 300_000, type: "gap", side: "them", from, to: from + 300_000 },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n") + "\n",
  );
  const data = loadCallData(dir);
  assert.equal(data.lines.length, 1);
  assert.match(buildPrompt(data), /NOT transcribed[\s\S]*10:14:00 to 10:19:00 \(the other side\)/);
  const lib = createRequire(import.meta.url)("../dashboard/lib.cjs");
  const call = lib.getCall(dirname(dir), basename(dir));
  assert.deepEqual(call.transcript[1].gap, { from, to: from + 300_000 });
  assert.equal(lib.searchCalls(dirname(dir), "undefined").length, 0);
});
