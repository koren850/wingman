// The menu-bar app dies in the middle of a call, with real processes: the call goes on as its screen says, an app that is opened again finds and stops it,
// and a call that nobody can reach any more ends by itself.
import "../test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../env.ts";
import { writeWav } from "../audio.ts";
import { FAKE_BIN } from "../test-platform.ts";
import running from "../../shared/running-call.cjs";
import { callDir, Q, readRows, runEngine, scriptFile, sleep, until } from "./helpers.ts";

const require = createRequire(import.meta.url);
const { createController } = require("../../tray/controller.cjs");
const lib = require("../../tray/lib.cjs");
const callJson = (dir: string) => JSON.parse(readFileSync(join(dir, "call.json"), "utf8"));
const survived = (dir: string) => readRows(dir, "events.jsonl").filter((e) => e.type === "error.survived" || e.type === "crash");

test(
  "the app is killed during a call: the call goes on, the next app finds it, does not call it hidden, and stops and saves it",
  { timeout: 90_000, ...FAKE_BIN },
  async () => {
    const tmp = mkdtempSync(join(tmpdir(), "wm-left-")),
      data = join(tmp, "data"),
      calls = join(data, "calls");
    mkdirSync(calls, { recursive: true });
    const settings = join(tmp, "settings.yaml");
    writeFileSync(settings, "overlay:\n  enabled: false\n"); // no window in a test run
    const env = { ...process.env, WINGMAN_DATA_DIR: data, WINGMAN_CALLS_DIR: calls, WINGMAN_USER_SETTINGS: settings, WINGMAN_CALL_APP: "none" };
    const file = running.fileIn(data);
    let leader = 0;
    try {
      const app = spawn(process.execPath, [join(ROOT, "src", "e2e", "left-call-app.cjs"), tmp], { env, stdio: "ignore" });
      const signal = await new Promise((r) => app.on("exit", (_c, s) => r(s)));
      assert.equal(signal, "SIGKILL", "the call went live and the app died");
      leader = JSON.parse(readFileSync(file, "utf8")).leader;
      const dir = callDir(calls);
      const heard = readRows(dir, "transcript.jsonl").length;
      await sleep(12_000); // it ended itself within this time before
      assert.ok(readRows(dir, "transcript.jsonl").length > heard, "it still hears the call");
      assert.deepEqual(survived(dir), []);
      assert.equal(callJson(dir).phase, "live");

      const ctl = createController({ root: ROOT, spawn, env, tmpDir: tmp, uiLanguage: () => "en", runningFile: file });
      assert.equal(ctl.adopt(), true);
      assert.equal(ctl.getState().callId, callJson(dir).id);
      ctl.setHideAll(true);
      assert.equal(lib.hideState(ctl.getState()), "failed");
      ctl.stop();
      await until(() => !ctl.isRunning(), 35_000);
      assert.equal(lib.hideState(ctl.getState()), "hidden");
      assert.equal(running.alive(leader), false, "no process is left");
      assert.equal(callJson(dir).phase, "ended");
      assert.equal(callJson(dir).crashed, false);
      assert.equal(existsSync(file), false);
    } finally {
      if (leader)
        try {
          process.kill(-leader, "SIGKILL");
        } catch {
          /* it ended */
        }
      rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

test("the app and the launcher are both gone: nobody can see or stop the call, so it stops and is saved", { timeout: 60_000, ...FAKE_BIN }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), "wm-left-")),
    calls = join(tmp, "calls"),
    sock = join(tmp, "c.sock"),
    wav = join(tmp, "s.wav");
  mkdirSync(calls);
  await writeWav(wav, Buffer.alloc(16000 * 2 * 2 * 60), 2);
  const socks: Socket[] = [];
  const launcher = createServer((s) => {
    s.on("error", () => {});
    s.resume();
    socks.push(s);
  }).listen(sock);
  const e = runEngine(["--file", wav], {
    WINGMAN_CALLS_DIR: calls,
    WINGMAN_CONTROL: "1",
    WINGMAN_OVERLAY_SOCK: sock,
    WINGMAN_STT_SCRIPT: scriptFile(tmp, [Q("them", "The site is slow today and I do not know why", 700)]),
  });
  try {
    await until(() => /"ev":"consented"/.test(e.out()), 30_000);
    const dir = callDir(calls);
    e.p.stdin.destroy();
    e.p.stdout.destroy();
    e.p.stderr.destroy();
    await sleep(3000);
    assert.equal(e.p.exitCode, null, "the launcher is there: the call goes on");
    assert.deepEqual(survived(dir), []);
    for (const s of socks) s.destroy();
    launcher.close();
    assert.equal(await e.done, 0);
    assert.equal(callJson(dir).phase, "ended");
  } finally {
    e.p.kill("SIGKILL");
    launcher.close();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
});
