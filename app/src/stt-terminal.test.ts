// SttChannel recovery from one terminal stream error, and from a socket that never comes back. Fake provider streams; no sockets.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { WebSocketServer, type WebSocket as ServerSocket } from "ws";
import { SttChannel } from "./providers/stt/channel.ts";
import { deepgram } from "./providers/stt/deepgram.ts";
import { ProviderError } from "./providers/errors.ts";
import type { SttProvider, SttStreamLike } from "./providers/stt/types.ts";

class Fake extends EventEmitter implements SttStreamLike {
  dropped = 0;
  audioSeconds = 0;
  isOpen = true;
  async open() {}
  send() {
    return this.isOpen;
  }
  async close() {
    this.isOpen = false;
  }
}
const provider = (streams: Fake[]): SttProvider => ({
  id: "deepgram",
  experimental: false,
  capabilities: { keyterms: true, diarize: false, interim: true, maxKeyterms: 100 },
  create: () => {
    const s = new Fake();
    streams.push(s);
    return s;
  },
  probe: async () => ({ ok: true }),
});
const tick = () => new Promise((r) => setTimeout(r, 20));

test("one terminal error with no fallback emits exhausted (starts the retry loop)", async () => {
  const a: Fake[] = [];
  const ch = new SttChannel({ channel: "them", chain: [provider(a)], keyOf: () => "k", base: {}, circuit: { failures: 3, windowMs: 10_000 } });
  const events: string[] = [];
  ch.on("exhausted", () => events.push("exhausted"));
  await ch.open();
  a[0].emit("error", new ProviderError("network", "deepgram", "gave up"), { terminal: true });
  await tick();
  assert.deepEqual(events, ["exhausted"]);
});

test("a non-terminal error alone does not trip the circuit", async () => {
  const a: Fake[] = [];
  const ch = new SttChannel({ channel: "them", chain: [provider(a)], keyOf: () => "k", base: {}, circuit: { failures: 3, windowMs: 10_000 } });
  let exhausted = 0;
  ch.on("exhausted", () => exhausted++);
  await ch.open();
  a[0].emit("error", new ProviderError("network", "deepgram", "blip"));
  await tick();
  assert.equal(exhausted, 0);
});

test("a socket that stays disconnected is treated as dead after deadAfterMs", async () => {
  const a: Fake[] = [];
  const ch = new SttChannel({ channel: "them", chain: [provider(a)], keyOf: () => "k", base: {}, circuit: { failures: 3, windowMs: 10_000 }, deadAfterMs: 50 });
  let exhausted = 0;
  ch.on("exhausted", () => exhausted++);
  await ch.open();
  a[0].isOpen = false;
  a[0].emit("disconnected", { channel: "them", error: new ProviderError("network", "deepgram", "closed") });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(exhausted, 1);
  await ch.close();
});

test("a reconnect before deadAfterMs cancels the dead-socket check", async () => {
  const a: Fake[] = [];
  const ch = new SttChannel({ channel: "them", chain: [provider(a)], keyOf: () => "k", base: {}, circuit: { failures: 3, windowMs: 10_000 }, deadAfterMs: 80 });
  let exhausted = 0;
  ch.on("exhausted", () => exhausted++);
  await ch.open();
  a[0].emit("disconnected", { channel: "them", error: new ProviderError("network", "deepgram", "closed") });
  a[0].emit("reconnected", { channel: "them" });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(exhausted, 0);
  await ch.close();
});

test("a clean close from the service opens a fresh socket at once, on the same provider", async () => {
  const a: Fake[] = [],
    b: Fake[] = [];
  const ch = new SttChannel({
    channel: "them",
    chain: [provider(a), provider(b)],
    keyOf: () => "k",
    base: {},
    circuit: { failures: 3, windowMs: 10_000 },
  });
  const events: string[] = [];
  for (const ev of ["disconnected", "reconnected", "switched", "exhausted"]) ch.on(ev, () => events.push(ev));
  await ch.open();
  a[0].isOpen = false;
  a[0].emit("disconnected", { channel: "them", code: 1000, final: true });
  await tick();
  assert.equal(a.length, 2, "a new socket on the same provider");
  assert.equal(b.length, 0, "no switch to the fallback");
  assert.equal(ch.isOpen, true);
  assert.deepEqual(events, ["disconnected", "reconnected"]);
  await ch.close();
});

test("a clean close whose reopen fails ends in exhausted (the engine's retry loop takes over)", async () => {
  const a: Fake[] = [];
  const p = provider(a);
  const ch = new SttChannel({
    channel: "them",
    chain: [
      {
        ...p,
        create: (o) => {
          const s = p.create(o) as Fake;
          if (a.length > 1)
            s.open = async () => {
              throw new ProviderError("network", "deepgram", "down");
            };
          return s;
        },
      },
    ],
    keyOf: () => "k",
    base: {},
    circuit: { failures: 3, windowMs: 10_000 },
  });
  let exhausted = 0;
  ch.on("exhausted", () => exhausted++);
  await ch.open();
  a[0].isOpen = false;
  a[0].emit("disconnected", { channel: "them", code: 1000, final: true });
  await tick();
  assert.equal(exhausted, 1);
  await ch.close();
});

test("deepgram: the real adapter recovers from a clean server close in a moment, not after the 45 s dead timer", async () => {
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((r) => wss.once("listening", r));
  const socks: ServerSocket[] = [];
  wss.on("connection", (s) => socks.push(s));
  const ch = new SttChannel({
    channel: "them",
    chain: [deepgram],
    keyOf: () => "k",
    base: { baseUrl: `ws://127.0.0.1:${(wss.address() as { port: number }).port}` } as never,
    circuit: { failures: 3, windowMs: 10_000 },
  });
  ch.on("stt_error", () => {});
  try {
    await ch.open();
    const back = new Promise<void>((r) => ch.once("reconnected", () => r()));
    const t0 = Date.now();
    socks[0].close(1000);
    await Promise.race([back, new Promise((_, rej) => setTimeout(() => rej(new Error("still deaf after 10 s")), 10_000).unref())]);
    assert.ok(Date.now() - t0 < 10_000);
    assert.equal(ch.isOpen, true);
    assert.equal(socks.length, 2);
  } finally {
    await ch.close();
    for (const c of wss.clients) c.terminate();
    await new Promise((r) => wss.close(r));
  }
});
