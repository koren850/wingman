// The "menu-bar app" of left-call.test.ts: the real controller starts the real call.ts and engine as a practice call (scripted speech and AI, no network).
// Once the call is live it kills itself, as a crash would. argv: the folder of the test. The environment points at that folder.
const { spawn } = require("node:child_process");
const path = require("node:path");
const { createController } = require("../../tray/controller.cjs");
const running = require("../../shared/running-call.cjs");

const tmp = process.argv[2];
const ctl = createController({
  root: path.join(__dirname, "..", ".."),
  spawn,
  env: process.env,
  tmpDir: tmp,
  uiLanguage: () => "en",
  runningFile: running.fileIn(process.env.WINGMAN_DATA_DIR || tmp),
});
ctl.practice({ quick: true, lang: "en" });
setInterval(() => {
  if (ctl.getState().phase === "live") process.kill(process.pid, "SIGKILL");
}, 100);
