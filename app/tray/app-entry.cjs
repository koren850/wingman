"use strict";
// Entry point of the packaged Wingman.app (the "main" of the app's package.json). Not used by the dev setup (pnpm tray, make-app.sh).
// The packaged app carries its own engine, so it needs no Node and no checkout:
//   Wingman                                   starts the menu-bar app (tray/main.cjs) and, from Finder, opens the window
//   Wingman --wingman-tool <name> -- <args>   runs one bundled tool (src/<name>.mjs) in this Electron process: the call, the readiness check, ...
//   Wingman --wingman-overlay -- <args>       runs the answer window (overlay/main.cjs)
// Only the names in shared/bin.cjs PACKED_TOOLS can run: no path from the command line is ever loaded. The RunAsNode fuse stays off.
// First of all: refuse switches that let another program control the app (Chromium reads them before this file runs).
const guard = require("../shared/entry-guard.cjs");
/** Prints one line and ends the process with code 2. The line is written with a blocking write: on Windows a pipe may lose text if the process exits at once. */
function failFast(line) {
  try {
    require("node:fs").writeSync(2, line + "\n");
  } catch {
    /* no stderr to write to */
  }
  process.exit(2);
}
const refused = guard.refusedSwitch(process.argv.slice(1));
if (refused) {
  failFast(`wingman: the option ${refused} is not allowed in the packaged app`);
}
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app } = require("electron");
const { PACKED_TOOLS } = require("../shared/bin.cjs");
const { appPath } = require("../shared/platform.cjs");

const ROOT = path.join(__dirname, "..");
const T0 = Date.now();
/** With WINGMAN_TOOL_TRACE set (the smoke check): one line per start-up step, written at once, so a tool that hangs shows how far it came. */
function trace(step) {
  if (!process.env.WINGMAN_TOOL_TRACE) return;
  try {
    require("node:fs").writeSync(2, `wingman: ${step} (${Date.now() - T0} ms)\n`);
  } catch {
    /* no stderr to write to */
  }
}
const argv = process.argv.slice(1);
const toolAt = argv.indexOf("--wingman-tool");
const overlay = argv.includes("--wingman-overlay");
const smoke = argv.includes("--wingman-smoke");

// Finder gives apps only /usr/bin:/bin. ffmpeg (microphone) and pdftotext (optional) are looked up on the PATH, so add the usual places
// (macOS only: see shared/platform.cjs). Children (the engine, the answer window) inherit this.
process.env.PATH = appPath(process.env.PATH);
process.env.WINGMAN_APP = "1";
// Tools and the answer window run only for the menu-bar app (or a tool it started): see shared/entry-guard.cjs. The menu-bar app makes a secret
// for this run; its children inherit it.
trace("start");
if (toolAt < 0 && !overlay) process.env.WINGMAN_TOOL_TOKEN = guard.newToken();
else {
  // EXPERIMENT (removed before merge): which way of asking Windows for the parent's image name returns?
  if (process.platform === "win32" && process.env.WINGMAN_TOOL_TRACE) {
    const cp = require("node:child_process");
    const sys = (process.env.SystemRoot || "C:\\Windows") + "\\System32\\";
    const tl = ["/FI", `PID eq ${process.ppid}`, "/FO", "CSV", "/NH"];
    const o = { encoding: "utf8", timeout: 5000, windowsHide: true };
    const run = (name, f) => {
      trace("try " + name);
      let r;
      try {
        r = f();
      } catch (e) {
        r = "threw " + e.message;
      }
      trace(
        `${name} -> ${JSON.stringify(typeof r === "string" ? r : { st: r.status, sig: r.signal, err: r.error && r.error.code, out: String(r.stdout), e: String(r.stderr) }).slice(0, 200)}`,
      );
    };
    run("cmd ver", () => cp.spawnSync(sys + "cmd.exe", ["/c", "ver"], { ...o, stdio: ["ignore", "pipe", "ignore"] }));
    run("cmd ver, all pipes", () => cp.spawnSync(sys + "cmd.exe", ["/c", "ver"], o));
    run("tasklist, no stdin or stderr", () => cp.spawnSync(sys + "tasklist.exe", tl, { ...o, stdio: ["ignore", "pipe", "ignore"] }));
    run("tasklist, all pipes", () => cp.spawnSync(sys + "tasklist.exe", tl, o));
    run("execFileSync tasklist", () => cp.execFileSync(sys + "tasklist.exe", tl, o));
  }
  const why = guard.callerProblem({
    env: process.env,
    ppid: process.ppid,
    execPath: process.execPath,
    tool: toolAt >= 0 ? String(argv[toolAt + 1] || "") : "overlay",
  });
  if (why) {
    failFast(`wingman: ${why}`);
  }
}
process.env.WINGMAN_PARENT_PID = String(process.pid); // for the children of this process (the detached background summary)

/** After "--": the arguments of the tool. */
const afterDash = (list) => {
  const i = list.indexOf("--");
  return i < 0 ? [] : list.slice(i + 1);
};
/** Background process: no Dock icon, and its own Chromium folder per role (the menu-bar app owns the main one; helpers must not share one). */
function backgroundProcess(role) {
  try {
    app.setActivationPolicy("accessory");
    app.dock && app.dock.hide();
  } catch {
    /* no dock */
  }
  app.setPath("userData", path.join(app.getPath("appData"), "Wingman-helper-" + role));
}
/** Flushes stdout and stderr, then ends the process. */
function finish(code) {
  process.exitCode = code;
  process.stdout.write("", () => process.stderr.write("", () => app.exit(code)));
}
/** A crash must never raise Electron's error dialog (it could appear on a shared screen): print one line and exit. */
function quietCrashes() {
  const die = (e) => {
    console.error(`wingman: ${String((e && e.stack) || e).slice(0, 2000)}`);
    finish(1);
  };
  process.on("uncaughtException", die);
  process.on("unhandledRejection", die);
}
/** Short tools end when they have nothing left to do (a long call ends itself with process.exit). Only the stdio pipes may stay open. */
function exitWhenIdle(waitForStdin, maxMs = 0) {
  let quiet = 0;
  const t0 = Date.now();
  const trace = !!process.env.WINGMAN_TOOL_TRACE; // CI sets it: prints what keeps the tool alive
  const tick = () => {
    // Short settings tools finish at once. If the idle check never sees a quiet process (its resource names differ by system), end them anyway.
    if (maxMs && Date.now() - t0 > maxMs && !(waitForStdin && !process.stdin.readableEnded)) return finish(process.exitCode || 0);
    const res = process.getActiveResourcesInfo();
    const own = res.indexOf("Timeout"); // this check's own timer is still listed while it runs
    if (own >= 0) res.splice(own, 1);
    const busy = res.filter((r) => r !== "PipeWrap" && r !== "TTYWrap");
    if (trace && busy.length) console.error(`wingman: tool still busy: ${busy.join(",")}`);
    // A tool that reads JSON from stdin is not idle until the parent has closed the pipe.
    const waiting = waitForStdin && !process.stdin.readableEnded;
    quiet = busy.length || waiting ? 0 : quiet + 1;
    if (quiet >= 3) return finish(process.exitCode || 0);
    setTimeout(tick, 100);
  };
  setTimeout(tick, 100);
}
const ONE_SHOT = new Set(["summary", "settings-edit-cli", "profile-edit-cli", "mics-cli", "settings-cli", "doctor", "export-cli", "features-cli"]);
/** How long (ms) a short tool may stay open after it has loaded before it is ended. The settings and microphone tools take a moment at most; the summary and the readiness check can run long. */
const ONE_SHOT_CAP_MS = {
  "settings-cli": 15000,
  "settings-edit-cli": 15000,
  "profile-edit-cli": 15000,
  "mics-cli": 30000,
  "export-cli": 30000,
  "features-cli": 30000,
};
const STDIN_TOOLS = new Set(["settings-edit-cli", "profile-edit-cli"]); // `write` reads its JSON from stdin
const STDIN_ALWAYS = new Set(["export-cli", "features-cli"]); // these read their JSON request from stdin on every run

if (toolAt >= 0) {
  const name = String(argv[toolAt + 1] || "");
  if (!PACKED_TOOLS.includes(name)) {
    console.error(`wingman: unknown tool "${name.slice(0, 40)}"`);
    app.exit(2);
  } else {
    backgroundProcess(name);
    quietCrashes();
    globalThis.__wmTool = name; // the bundled files that run only when started directly check this
    const file = path.join(ROOT, "src", name + ".mjs");
    process.argv = [process.execPath, file, ...afterDash(argv.slice(toolAt + 2))]; // what the tool would see under node
    const toolArgs = afterDash(argv.slice(toolAt + 2));
    trace("caller ok, loading " + name);
    app.whenReady().then(() => trace("electron ready"));
    setTimeout(() => trace("event loop alive"), 2000).unref();
    process.on("exit", (code) => trace("exit " + code));
    import(pathToFileURL(file).href).then(
      () => {
        trace("loaded");
        if (ONE_SHOT.has(name)) exitWhenIdle(STDIN_ALWAYS.has(name) || (STDIN_TOOLS.has(name) && toolArgs[0] === "write"), ONE_SHOT_CAP_MS[name] || 0);
      },
      (e) => {
        console.error(`wingman: ${name} failed to start: ${String((e && e.stack) || e).slice(0, 2000)}`);
        finish(1);
      },
    );
  }
} else if (smoke) {
  // Install check for CI and for support: no window, no tray, no network. See shared/smoke.cjs.
  backgroundProcess("smoke");
  quietCrashes();
  const { runSmoke } = require("../shared/smoke.cjs");
  const { createSecureStore } = require("../src/securestore.cjs");
  app.whenReady().then(async () => {
    const r = await runSmoke({
      root: ROOT,
      resources: process.resourcesPath,
      version: app.getVersion(),
      makeKeychain: (dir) => (process.platform === "win32" ? createSecureStore({ dataDir: dir }) : null),
      execFile: require("node:child_process").execFile,
      execPath: process.execPath,
      env: process.env,
      newToken: guard.newToken,
    });
    console.log("WINGMAN-SMOKE " + JSON.stringify(r));
    require("../shared/smoke.cjs").writeReport(r);
    finish(r.ok ? 0 : 1);
  });
} else if (overlay) {
  backgroundProcess("overlay");
  process.argv = [process.argv[0], path.join(ROOT, "overlay", "main.cjs"), ...afterDash(argv)];
  require("../overlay/main.cjs");
} else {
  // The menu-bar app. Opened from Finder or Launchpad (no flag from a script): show the window, like the dev app does.
  if (!process.env.WINGMAN_DASHBOARD_SNAPSHOT) process.argv.push("--open-window");
  require("./main.cjs");
}
