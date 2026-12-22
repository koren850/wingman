// Recovery of one side of the call: a socket that was replaced never speaks again, and trouble on one side does not touch the other one.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { SttChannel } from "./providers/stt/channel.ts";
import { ProviderError } from "./providers/errors.ts";

class Fake extends EventEmitter {
  isOpen = false;
  dropped = 0;
  audioSeconds = 0;
  got: Buffer[] = [];
  closed = 0;
  async open() {
    this.isOpen = true;
  }
  async close() {
    this.isOpen = false;
    this.closed++;
  }
  send(b: Buffer) {
    if (this.isOpen) this.got.push(b);
    return this.isOpen;
  }
}
const word = (text: string) => ({ channel: "me", text, isFinal: true, speechFinal: true, words: [], arrivedAt: 1 });
const settle = () => new Promise((r) => setTimeout(r, 20));
function channel(channelId: "me" | "them", ids = ["a", "b"]) {
  const made: Record<string, Fake[]> = {};
  const chain = ids.map((id) => ({
    id,
    create: () => {
      const f = new Fake();
      (made[id] ??= []).push(f);
      return f;
    },
  }));
  const ch = new SttChannel({
    channel: channelId,
    chain: chain as never,
    keyOf: () => "k",
    base: {} as never,
    circuit: { failures: 3, windowMs: 60_000 },
    ringMs: 1000,
    failbackAfterMs: 0,
  });
  const seen: string[] = [];
  for (const e of ["disconnected", "reconnected", "switched", "exhausted", "stt_error"]) ch.on(e, () => seen.push(e));
  ch.on("result", (r) => seen.push(`result:${r.text}`));
  return { ch, made, seen };
}
const refused = () => new ProviderError("auth", "a", "key refused");

test("a stream that was replaced stays silent: late words, a late reconnect, a late error and a late close change nothing", async () => {
  const { ch, made, seen } = channel("me");
  await ch.open();
  const old = made.a![0]!;
  old.emit("error", refused());
  await settle();
  assert.equal(ch.provider, "b");
  const before = [...seen];
  old.isOpen = true; // its own reconnect came through after all
  old.emit("reconnected", {});
  old.emit("result", word("old words"));
  old.emit("error", refused());
  old.emit("disconnected", { code: 1006 });
  await settle();
  assert.deepEqual(seen, before);
  assert.equal(ch.provider, "b");
  assert.equal(made.b!.length, 1, "no second fallback socket");
  made.b![0]!.emit("result", word("new words"));
  assert.equal(seen.at(-1), "result:new words");
  await ch.close();
});

test("audio spoken during the change reaches the new stream once, and only that one", async () => {
  const { ch, made } = channel("me");
  await ch.open();
  const old = made.a![0]!;
  old.isOpen = false;
  const chunk = (n: number) => Buffer.alloc(320, n);
  ch.send(chunk(1));
  ch.send(chunk(2));
  old.emit("error", refused());
  await settle();
  ch.send(chunk(3));
  assert.deepEqual(
    made.b![0]!.got.map((b) => b[0]),
    [1, 2, 3],
  );
  assert.equal(old.got.length, 0);
  await ch.close();
});

test("one side fails for good: the other side keeps its socket and hears nothing of it", async () => {
  const me = channel("me", ["a"]);
  const them = channel("them", ["a"]);
  await Promise.all([me.ch.open(), them.ch.open()]);
  me.made.a![0]!.emit("error", refused());
  await settle();
  assert.ok(me.seen.includes("exhausted"));
  assert.deepEqual(them.seen, []);
  assert.equal(them.made.a!.length, 1);
  assert.equal(them.ch.isOpen, true);
  await Promise.all([me.ch.close(), them.ch.close()]);
  assert.ok(them.made.a![0]!.closed >= 1);
});
