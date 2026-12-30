// The call recorder (recorder.ts) on fake clocks: both sides stay in step whatever the sources do, and a failure stops only the recording.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CallRecorder, type Encoder, type RecorderOptions } from "./recorder.ts";
import { TUNING } from "./tuning.ts";

const T0 = 1_800_000_000_000;
/** 100 ms of a constant value: easy to find again in what was encoded. */
const chunk = (v: number, ms = 100) => {
  const b = Buffer.alloc(ms * 32);
  for (let i = 0; i < b.length; i += 2) b.writeInt16LE(v, i);
  return b;
};
async function rig(o: Partial<RecorderOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "wm-rec-"));
  const c = { t: 0 };
  const L: number[] = [],
    R: number[] = [];
  const enc: Encoder = {
    encode: ([l, r]) => {
      assert.equal(l.length, r.length);
      for (const v of l) L.push(Math.round(v * 32768));
      for (const v of r) R.push(Math.round(v * 32768));
      return new Uint8Array([1]);
    },
    flush: () => new Uint8Array([2]),
    free: () => {},
  };
  const stopped: string[] = [];
  const rec = new CallRecorder({
    dir,
    timer: false,
    wall: () => T0 + c.t,
    mono: () => 5000 + c.t,
    encoder: async () => enc,
    onStop: (w) => stopped.push(w),
    ...o,
  });
  await rec.start();
  /** Runs `ms` of call; `feed` gives the chunks of each 100 ms step. */
  const run = (ms: number, feed: (t: number) => { me?: Buffer; them?: Buffer }) => {
    for (let i = 0; i < ms; i += 100) {
      c.t += 100;
      const f = feed(c.t);
      if (f.me) rec.push("me", f.me);
      if (f.them) rec.push("them", f.them);
      if (c.t % 200 === 0) rec.drain();
    }
  };
  /** Second in which a value first sounds on a side. */
  const first = (side: number[], v: number) => side.indexOf(v) / 16000;
  return { dir, c, rec, L, R, stopped, run, first, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("recorder: a side that starts late, or stops, is filled with silence and both stay in step", async () => {
  const r = await rig();
  try {
    r.run(10_000, (t) => ({ me: chunk(100), them: t > 5000 && t <= 8000 ? chunk(t === 5100 ? 7 : 200) : undefined }));
    await r.rec.close();
    assert.equal(r.L.length, r.R.length);
    assert.ok(Math.abs(r.L.length / 16000 - 10) < 0.05, `${r.L.length / 16000} s`);
    assert.ok(Math.abs(r.first(r.R, 7) - 5) < 0.05, `late side at ${r.first(r.R, 7)}`);
    assert.equal(r.R.at(-1), 0, "silence after it stopped");
    assert.deepEqual([...readFileSync(join(r.dir, "audio.opus"))].at(-1), 2, "the end of the file is written");
    const info = JSON.parse(readFileSync(join(r.dir, "audio.json"), "utf8"));
    assert.deepEqual([info.keep, info.seconds, info.deleteAfter - info.startedAt], [false, 10, TUNING.record.keepDays * 86_400_000]);
    if (process.platform !== "win32") for (const f of ["audio.opus", "audio.json"]) assert.equal(statSync(join(r.dir, f)).mode & 0o777, 0o600, f);
  } finally {
    r.done();
  }
});

test("recorder: chunks that arrive together after a busy moment are not a gap", async () => {
  const r = await rig();
  try {
    r.run(2000, () => ({ me: chunk(100), them: chunk(200) }));
    r.c.t += 1000; // the process was busy for a second; the pipes then deliver all of it at once
    for (let i = 0; i < 10; i++) r.rec.push("me", chunk(i ? 100 : 9));
    r.rec.push("them", chunk(200, 1000));
    r.rec.drain();
    r.run(1000, () => ({ me: chunk(100), them: chunk(200) }));
    await r.rec.close();
    assert.equal(r.L.includes(0), false);
    assert.equal(r.R.includes(0), false);
    assert.ok(Math.abs(r.first(r.L, 9) - 2) < 0.05);
    assert.ok(Math.abs(r.rec.seconds - 4) < 0.05);
  } finally {
    r.done();
  }
});

test("recorder: a device clock that runs fast does not move that side ahead of the other", async () => {
  const r = await rig();
  try {
    r.run(60_000, (t) => ({ me: chunk(t === 59_900 ? 9 : 100, 110), them: chunk(t === 59_900 ? 7 : 200) }));
    await r.rec.close();
    assert.ok(Math.abs(r.first(r.L, 9) - r.first(r.R, 7)) < 1.7, `${r.first(r.L, 9)} and ${r.first(r.R, 7)}`);
  } finally {
    r.done();
  }
});

test("recorder: pause saves nothing, resume goes on, and at() finds a moment of the call in the file", async () => {
  const r = await rig();
  try {
    r.run(4000, () => ({ me: chunk(100), them: chunk(200) }));
    r.rec.pause();
    assert.equal(r.rec.on, false);
    r.run(20_000, () => ({ me: chunk(5), them: chunk(5) }));
    r.rec.resume();
    r.run(3000, () => ({ me: chunk(100), them: chunk(200) }));
    assert.equal(r.rec.at(T0 + 2000), 2);
    assert.equal(r.rec.at(T0 + 10_000), undefined, "not saved");
    assert.equal(r.rec.at(T0 + 25_000), 5, "24 s of call, 4 s in the file");
    assert.equal(r.rec.at(T0 - 60_000), undefined);
    await r.rec.close();
    assert.equal(r.L.includes(5) || r.R.includes(5), false, "nothing of the pause is in the file");
    assert.ok(Math.abs(r.rec.seconds - 7) < 0.1);
  } finally {
    r.done();
  }
});

test("recorder: hours of sleep are not hours of silence", async () => {
  const r = await rig();
  try {
    r.run(2000, () => ({ me: chunk(100), them: chunk(200) }));
    r.c.t += 3 * 3600_000;
    r.rec.drain();
    r.run(2000, () => ({ me: chunk(100), them: chunk(200) }));
    await r.rec.close();
    assert.ok(r.rec.seconds < 4.5, `${r.rec.seconds} s`);
    assert.ok(Math.abs(r.rec.at(T0 + 3 * 3600_000 + 3000)! - 3) < 0.3);
  } finally {
    r.done();
  }
});

test("recorder: a full disk or a broken encoder stops the recording once and never throws", async () => {
  let free = 1e12;
  const a = await rig({ free: () => free });
  try {
    a.run(1000, () => ({ me: chunk(100), them: chunk(200) }));
    free = 1000;
    a.run(40_000, () => ({ me: chunk(100), them: chunk(200) }));
    assert.deepEqual(a.stopped, ["space"]);
    assert.equal(a.rec.on, false);
    assert.equal(a.rec.at(T0 + 39_000), undefined, "no position after the end of the file");
    await a.rec.close();
  } finally {
    a.done();
  }
  const b = await rig({ encoder: async () => Promise.reject(new Error("no wasm")) });
  assert.deepEqual(b.stopped, ["error"]);
  b.rec.push("me", chunk(1));
  await b.rec.close();
  b.done();
  const c = await rig({ free: () => 10 });
  assert.deepEqual(c.stopped, ["space"]);
  assert.equal(existsSync(join(c.dir, "audio.opus")), false);
  c.done();
});

test("recorder: sides whose first sound comes a moment apart are each placed exactly, also after a pause", async () => {
  const r = await rig();
  try {
    // "them" is heard from 0.3 s, "me" from 0.6 s: a difference that is only jitter later on must not shift a side for the whole call.
    r.run(3000, (t) => ({ me: t > 600 ? chunk(t === 700 ? 5 : 100) : undefined, them: t > 300 ? chunk(t === 400 ? 7 : 200) : undefined }));
    r.rec.pause();
    r.run(1000, () => ({ me: chunk(1), them: chunk(1) }));
    r.rec.resume();
    r.run(2000, (t) => ({ me: t > 4300 ? chunk(t === 4400 ? 9 : 100) : undefined, them: chunk(200) }));
    await r.rec.close();
    const near = (side: number[], v: number, want: number) => assert.ok(Math.abs(r.first(side, v) - want) < 0.01, `${v} at ${r.first(side, v)}, not ${want}`);
    near(r.R, 7, 0.3);
    near(r.L, 5, 0.6);
    near(r.L, 9, 3.3);
    assert.equal(r.L.length, 5 * 16000);
  } finally {
    r.done();
  }
});

test("recorder: the real encoder writes an Ogg Opus stereo file, and a Keep set meanwhile stays", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-rec-"));
  const c = { t: 0 };
  const rec = new CallRecorder({ dir, timer: false, wall: () => T0 + c.t, mono: () => c.t });
  try {
    await rec.start();
    const tone = Buffer.alloc(3200);
    for (let i = 0; i < 1600; i++) tone.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), i * 2);
    for (let i = 0; i < 100; i++) {
      c.t += 100;
      rec.push("me", tone);
      rec.push("them", tone);
      rec.drain();
    }
    const f = join(dir, "audio.json");
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), keep: true }));
    await rec.close();
    const b = readFileSync(join(dir, "audio.opus"));
    assert.equal(b.toString("latin1", 0, 4), "OggS");
    const head = b.indexOf("OpusHead");
    assert.equal(b[head + 9], 2, "two channels");
    assert.ok(b.length > 10_000 && b.length < 120_000, `${b.length} bytes for 10 s`);
    const info = JSON.parse(readFileSync(f, "utf8"));
    assert.deepEqual([info.keep, info.seconds], [true, 10]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
