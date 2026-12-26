// The STT registry and SttChannel fallback with fake streams (no network, no keys).
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { DeepgramStream } from "./providers/stt/deepgram.ts";
import { SttChannel } from "./providers/stt/channel.ts";
import { getSttProvider, STT_PROVIDERS, sttChain, loadKeyterms } from "./providers/stt/index.ts";
import { ProviderError } from "./providers/errors.ts";
import { loadSettings } from "./settings.ts";
import type { SttProvider, SttStreamLike, SttResult } from "./providers/stt/types.ts";

const S = loadSettings({ env: {}, userFile: "/nonexistent/x.yaml" }).settings;
const once = <T = any>(e: EventEmitter, ev: string) => new Promise<T>((r) => e.once(ev, r));

test("registry and chain", () => {
  assert.deepEqual(Object.keys(STT_PROVIDERS).sort(), ["deepgram", "script"]); // script = offline test double
  assert.equal(getSttProvider("deepgram").experimental, false);
  assert.throws(() => getSttProvider("whisper"), /Unknown STT provider/);
  const s2 = { ...S, stt: { ...S.stt, provider: "script" as const, fallback: ["deepgram" as const, "script" as const] } };
  assert.deepEqual(sttChain(s2), ["script", "deepgram"]);
  assert.ok(loadKeyterms(S).length > 0 && loadKeyterms({ ...S, stt: { ...S.stt, keyterms: { ...S.stt.keyterms, enabled: "off" } } }).length === 0);
});

// ---- channel fallback switching with fake providers ----
class FakeStream extends EventEmitter implements SttStreamLike {
  dropped = 0;
  sent = 0;
  opened = false;
  closed = false;
  isOpen = true;
  constructor(
    public name: string,
    private failOpen?: ProviderError,
  ) {
    super();
  }
  async open() {
    if (this.failOpen) throw this.failOpen;
    this.opened = true;
  }
  send(b: Buffer) {
    this.sent += b.length;
    return true;
  }
  async close() {
    this.closed = true;
  }
  get audioSeconds() {
    return this.sent / 32000;
  }
}
const fake = (id: string, streams: FakeStream[], failOpen?: ProviderError): SttProvider => ({
  id: id as any,
  experimental: false,
  capabilities: { keyterms: true, diarize: false, interim: true, maxKeyterms: 100 },
  create: () => {
    const s = new FakeStream(id, failOpen);
    streams.push(s);
    return s;
  },
  probe: async () => ({ ok: true }),
});
const mkChannel = (chain: SttProvider[], now = { t: 0 }) =>
  new SttChannel({
    channel: "them",
    chain,
    keyOf: () => "k",
    base: {},
    circuit: { failures: 3, windowMs: 10_000 },
    now: () => now.t,
  });

test("channel: non-retryable failure (auth/quota) switches to the fallback immediately, with a switched event", async () => {
  const a: FakeStream[] = [],
    b: FakeStream[] = [];
  const ch = mkChannel([fake("deepgram", a), fake("backup", b)]);
  const sw = once<any>(ch, "switched");
  await ch.open();
  ch.send(Buffer.alloc(3200));
  assert.equal(a[0].sent, 3200);
  a[0].emit("error", new ProviderError("quota", "deepgram", "credit finished"));
  const ev = await sw;
  assert.deepEqual([ev.from, ev.to, ev.kind], ["deepgram", "backup", "quota"]);
  assert.equal(ch.provider, "backup");
  ch.send(Buffer.alloc(6400));
  assert.equal(b[0].sent, 6400);
  assert.equal(a[0].sent, 3200);
  assert.deepEqual(ch.audioSecondsByProvider(), { deepgram: 0.1, backup: 0.2 });
  const r: SttResult = { channel: "them", text: "x", isFinal: true, speechFinal: true, words: [], arrivedAt: 1 };
  const got: SttResult[] = [];
  ch.on("result", (x) => got.push(x));
  a[0].emit("result", r);
  b[0].emit("result", r);
  assert.equal(got.length, 1, "results from the abandoned provider are ignored");
  assert.equal(a[0].closed, true);
});

test("channel: a single retryable failure waits; repeated failures within the window switch", async () => {
  const a: FakeStream[] = [],
    b: FakeStream[] = [];
  const now = { t: 1000 };
  const ch = mkChannel([fake("deepgram", a), fake("backup", b)], now);
  await ch.open();
  let switched = 0;
  ch.on("switched", () => switched++);
  const net = () => new ProviderError("network", "deepgram", "closed");
  a[0].emit("disconnected", { channel: "them", error: net() });
  now.t += 1000;
  a[0].emit("disconnected", { channel: "them", error: net() });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(switched, 0);
  a[0].emit("reconnected", {});
  now.t += 1000; // a reconnect resets the count
  a[0].emit("disconnected", { channel: "them", error: net() });
  a[0].emit("disconnected", { channel: "them", error: net() });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(switched, 0);
  a[0].emit("disconnected", { channel: "them", error: net() });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(switched, 1);
  assert.equal(ch.provider, "backup");
});

test("channel: failure at open moves to the fallback; a bad_request does not; no fallback = exhausted", async () => {
  const a: FakeStream[] = [],
    b: FakeStream[] = [];
  const ch = mkChannel([fake("deepgram", a, new ProviderError("auth", "deepgram", "401")), fake("backup", b)]);
  const sw = once<any>(ch, "switched");
  await ch.open();
  const ev = await sw;
  assert.equal(ev.atOpen, true);
  assert.equal(ch.provider, "backup");
  assert.equal(b[0].opened, true);
  const ch2 = mkChannel([fake("deepgram", [], new ProviderError("bad_request", "deepgram", "400")), fake("backup", [])]);
  await assert.rejects(ch2.open(), (e: any) => e.kind === "bad_request");
  const ch3 = mkChannel([fake("deepgram", [], new ProviderError("auth", "deepgram", "401"))]);
  await assert.rejects(ch3.open(), (e: any) => e.kind === "auth");
  const x: FakeStream[] = [],
    ch4 = mkChannel([fake("deepgram", x), fake("backup", [], new ProviderError("auth", "backup", "401"))]);
  await ch4.open();
  const ex = once(ch4, "exhausted");
  x[0].emit("error", new ProviderError("quota", "deepgram", "q"));
  await ex;
  assert.equal(ch4.provider, "deepgram", "stays on the primary when the fallback cannot open");
});

test("deepgram: mip_opt_out=true is sent only when the setting is on", () => {
  assert.equal(S.stt.deepgram.mipOptOut, false); // default: off
  assert.deepEqual(DeepgramStream.queryParams(["DNS"], false), { keyterm: ["DNS"] });
  assert.deepEqual(DeepgramStream.queryParams([], true), { mip_opt_out: "true" });
  assert.deepEqual(DeepgramStream.queryParams(["DNS", "SSL"], true), { keyterm: ["DNS", "SSL"], mip_opt_out: "true" });
  assert.deepEqual(DeepgramStream.queryParams(), {});
});
