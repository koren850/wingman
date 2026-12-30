// Saving the sound of a call in the real engine (live mode on a fake ffmpeg): off by default, on by the setting, and changed during the call.
import "../test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_BIN } from "../test-platform.ts";
import callAudio from "../../shared/call-audio.cjs";
import { Q, callDir, fakeFfmpeg, readRows, runEngine, scriptFile, sleep, until } from "./helpers.ts";

function live(args: string[], env: Record<string, string> = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "wm-rec-e2e-"));
  const calls = join(tmp, "calls");
  mkdirSync(calls);
  const { bin, settings } = fakeFfmpeg(tmp);
  const e = runEngine(args, {
    WINGMAN_CALLS_DIR: calls,
    WINGMAN_CONTROL: "1",
    PATH: `${bin}:${process.env.PATH}`,
    FAKE_FFMPEG_DIR: tmp,
    FAKE_MIC_STAYS: "1",
    FAKE_SYS_FAILS: "0",
    WINGMAN_USER_SETTINGS: settings,
    WINGMAN_STT_SCRIPT: scriptFile(tmp, [Q("them", "The site loads very slowly, why is that?", 2500)]),
    ...env,
  });
  const done = () => {
    e.p.kill("SIGKILL");
    rmSync(tmp, { recursive: true, force: true });
  };
  return { e, dir: () => callDir(calls), done };
}
const callJson = (dir: string) => JSON.parse(readFileSync(join(dir, "call.json"), "utf8"));

test("engine (live): no sound is saved by default; the switch turns it on and off during the call", { timeout: 60_000, ...FAKE_BIN }, async () => {
  const r = live([]);
  try {
    await until(() => /"ev":"consented"/.test(r.e.out()), 30_000);
    await sleep(1000);
    const dir = r.dir();
    assert.equal(existsSync(join(dir, "audio.opus")), false);
    assert.notEqual(callJson(dir).recording, true);
    r.e.p.stdin.write("record on\n");
    await until(() => /"ev":"recording","on":true/.test(r.e.out()), 5000);
    assert.equal(callJson(dir).recording, true, "the answer window can show it");
    await sleep(3000);
    r.e.p.stdin.write("record off\n");
    await until(() => /"ev":"recording","on":false/.test(r.e.out()), 5000);
    assert.equal(callJson(dir).recording, false);
    await sleep(2500);
    r.e.p.stdin.write("stop\n");
    assert.equal(await r.e.done, 0, r.e.out());
    const a = callAudio.audioInfo(dir)!;
    assert.ok(a.seconds >= 2 && a.seconds <= 4, `only the part that was on: ${a.seconds} s`);
    assert.equal(a.keep, false);
  } finally {
    r.done();
  }
});

test(
  "engine (live): with the setting on the call is saved from the start, and a transcript line knows its place in the file",
  { timeout: 60_000, ...FAKE_BIN },
  async () => {
    const r = live(["--set", "audio.record.enabled=true"]);
    try {
      await until(() => !!r.dir() && readRows(r.dir(), "transcript.jsonl").length > 0, 30_000);
      await sleep(500);
      r.e.p.stdin.write("stop\n");
      assert.equal(await r.e.done, 0, r.e.out());
      const a = callAudio.audioInfo(r.dir())!;
      assert.ok(a.seconds >= 2, `${a.seconds} s`);
      assert.equal(readFileSync(join(r.dir(), "audio.opus")).toString("latin1", 0, 4), "OggS");
      const line = readRows(r.dir(), "transcript.jsonl").find((x) => x.ch === "them");
      assert.ok(line.audioAt >= 0 && line.audioAt <= a.seconds, `audioAt ${line.audioAt} of ${a.seconds}`);
    } finally {
      r.done();
    }
  },
);

test("engine (live): with too little disk space the sound is not saved, a bar says so, and the call goes on", { timeout: 60_000, ...FAKE_BIN }, async () => {
  const r = live(["--set", "audio.record.enabled=true"], { WINGMAN_FREE_BYTES: String(200 * 1024 * 1024) });
  try {
    await until(() => !!r.dir() && readRows(r.dir(), "transcript.jsonl").length > 0, 30_000);
    assert.ok(readRows(r.dir(), "cards.jsonl").some((c) => c.id === "health-recording" && c.level === "amber"));
    assert.equal(callAudio.audioInfo(r.dir()), null);
    r.e.p.stdin.write("stop\n");
    assert.equal(await r.e.done, 0, r.e.out());
  } finally {
    r.done();
  }
});
