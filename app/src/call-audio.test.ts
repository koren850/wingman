// The saved sound of a call (shared/call-audio.cjs): what the window reads, Keep, and the clean-up after 30 days.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import A from "../shared/call-audio.cjs";
import { TUNING } from "./tuning.ts";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const data = require("../dashboard/lib.cjs");
const tray = require("../tray/lib.cjs");
const overlay = require("../overlay/lib.cjs");

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const ID = (n: number) => `01AUDIO${String(n).padStart(19, "0")}`;

test("call audio: only expired recordings that nobody kept are deleted, and nothing else of the call", () => {
  const calls = mkdtempSync(join(tmpdir(), "wm-audio-"));
  const make = (n: number, info: unknown, mtime = NOW) => {
    const d = join(calls, ID(n));
    mkdirSync(d);
    writeFileSync(join(d, "transcript.jsonl"), "{}\n");
    writeFileSync(join(d, "audio.opus"), "OggS");
    if (info !== undefined) writeFileSync(join(d, "audio.json"), typeof info === "string" ? info : JSON.stringify(info));
    utimesSync(join(d, "audio.opus"), mtime / 1000, mtime / 1000);
    return d;
  };
  try {
    const old = make(1, { deleteAfter: NOW - 1 }),
      kept = make(2, { deleteAfter: NOW - 1, keep: true }),
      fresh = make(3, { deleteAfter: NOW + DAY }),
      brokenOld = make(4, "{", NOW - 31 * DAY),
      lostNew = make(5, undefined, NOW - 29 * DAY);
    if (process.platform !== "win32") symlinkSync(join(calls, ID(3)), join(calls, "latest"));
    assert.deepEqual(A.sweepAudio(calls, NOW).sort(), [ID(1), ID(4)]);
    for (const d of [old, brokenOld]) {
      assert.equal(existsSync(join(d, "audio.opus")), false);
      assert.equal(existsSync(join(d, "audio.json")), false);
      assert.equal(A.audioInfo(d), null);
    }
    for (const d of [kept, fresh, lostNew]) assert.ok(existsSync(join(d, "audio.opus")), d);
    for (const d of [old, kept, fresh, brokenOld, lostNew]) assert.ok(existsSync(join(d, "transcript.jsonl")), "the call itself stays");

    // Keep, and a late "do not keep": there is still a day to change one's mind
    assert.equal(A.setKeep(fresh, true, NOW)?.keep, true);
    assert.deepEqual(A.sweepAudio(calls, NOW + 400 * DAY), [ID(5)]);
    const off = A.setKeep(fresh, false, NOW + 400 * DAY)!;
    assert.deepEqual([off.keep, off.deleteAfter], [false, NOW + 401 * DAY]);
    A.deleteAudio(kept);
    assert.equal(A.audioInfo(kept), null);
    assert.throws(() => A.setKeep(kept, true), /no recording/);
  } finally {
    rmSync(calls, { recursive: true, force: true });
  }
});

test("call audio: a missing folder is fine, and both copies of the 30 days agree", () => {
  assert.deepEqual(A.sweepAudio(join(tmpdir(), "wm-none-here")), []);
  assert.equal(A.KEEP_DAYS, TUNING.record.keepDays);
});

test("call audio: the call page gets the recording and the place of each line; the menu state and the answer window follow the engine", () => {
  const calls = mkdtempSync(join(tmpdir(), "wm-audio-"));
  try {
    const d = join(calls, ID(1));
    mkdirSync(d);
    writeFileSync(join(d, "call.json"), JSON.stringify({ id: ID(1), startedAt: new Date(NOW).toISOString() }));
    writeFileSync(
      join(d, "transcript.jsonl"),
      [
        { t: NOW + 5000, ch: "me", text: "Hello Dana", audioAt: 3.2 },
        { t: NOW + 9000, ch: "them", text: "Hi" },
      ]
        .map((x) => JSON.stringify(x))
        .join("\n") + "\n",
    );
    assert.equal(data.getCall(calls, ID(1)).audio, null);
    writeFileSync(join(d, "audio.opus"), "OggS");
    writeFileSync(join(d, "audio.json"), JSON.stringify({ seconds: 61, deleteAfter: NOW + 30 * DAY }));
    const c = data.getCall(calls, ID(1));
    const { correctUsd, ...audio } = c.audio;
    assert.deepEqual(audio, { seconds: 61, bytes: 4, keep: false, deleteAfter: NOW + 30 * DAY });
    assert.ok(correctUsd > 0.012 && correctUsd < 0.014, `a minute of two sides: ${correctUsd}`);
    assert.deepEqual(
      c.transcript.map((r: { audioAt?: number }) => r.audioAt),
      [3.2, undefined],
    );
  } finally {
    rmSync(calls, { recursive: true, force: true });
  }
  let s = tray.reduce({ ...tray.initialState(), phase: "live" }, { ev: "recording", on: true });
  assert.equal(s.recording, true);
  assert.match(tray.view(s, 0).statusLine, /Saving the sound/);
  s = tray.reduce(s, { ev: "recording", on: false, broken: true });
  assert.deepEqual([s.recording, s.recordingBroken], [false, true]);
  assert.deepEqual(overlay.callPhase(JSON.stringify({ phase: "live", liveAt: 5, recording: true })), { phase: "live", liveAt: 5, recording: true });
});
