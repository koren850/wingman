// One call controller, shared by the menu bar and the Wingman window.
// Spawns src/call.ts with WINGMAN_CONTROL=1, writes ONLY the fixed stdin commands below, reads "@@wingman {json}" lines.
// No electron import: it is unit-tested with a fake child process (src/controller.test.ts).
const nodeFs = require("node:fs");
const nodePath = require("node:path");
const { EventEmitter } = require("node:events");
const { StringDecoder } = require("node:string_decoder");
const defaultLib = require("./lib.cjs");
const Plans = require("../shared/plans.js");
const { createSlot } = require("./slot.cjs");
const { tt } = require("./menu-text.cjs");
const running = require("../shared/running-call.cjs");

/** The complete list of things that can ever be written to a call's stdin. Notes are cleaned and capped before they get here. */
const COMMANDS = Object.freeze([
  "consent",
  "quiet on",
  "quiet off",
  "record on",
  "record off",
  "ask",
  "recap",
  "stop",
  "stop-delete",
  "stop-no-summary",
  "skip-summary",
]);

/**
 * Builds the controller. o: { root, spawn (child_process.spawn-like), lib?, fs?, path?, bin?, logPath?, tmpDir?, env?, plans?,
 * runningFile? (shared/running-call.cjs), callEnded?(id), notify?(title, body, kind?), uiLanguage?() ("en" or "he"), onChange?(), canStart?() (false while the app quits), setTimeout?, kill?, platform?, doctorTimeoutMs? } (fs/spawn/timers are injectable for tests).
 * State lives in lib.reduce; every change calls onChange so the tray and window can redraw. Only one call child at a time.
 * @param {any} o Options as listed above.
 * @returns {object} The controller API: getState, isRunning, start, practice, consent, setQuiet, setRecording, setHideAll, askWingman, recap, note, ask, speaker, mode,
 *   stop, stopDelete, stopNoSummary, skipSummary, briefSaved, briefCleared, boot, refreshPlans, runDoctor, adopt, shutdown, logLine.
 */
const QUIT_GRACE_MS = 3000; // quit: a call asked to stop longer ago than this and still alive is killed at once
const LEFT_WINDOW_MS = 3000; // the answer window closes itself at most this long after its call is gone (overlay/main.cjs looks every 2 s)
const MAX_LINE = 1024 * 1024; // longest stdout line the controller keeps while waiting for its newline

function createController(o) {
  const lib = o.lib || defaultLib,
    fs = o.fs || nodeFs,
    path = o.path || nodePath;
  const root = o.root;
  // [command, args] to run a local tool (tsx): .bin/tsx on macOS/Linux, node + the tsx CLI on Windows (shared/bin.cjs). o.bin (tests) replaces the path.
  const binCmd = (n, args) => (o.bin ? [o.bin(n), args] : (({ cmd, args: a }) => [cmd, a])(require("../shared/bin.cjs").binCommand(n, args, root)));
  const logPath = o.logPath,
    tmpDir = o.tmpDir || require("node:os").tmpdir();
  const st = o.setTimeout || setTimeout,
    ct = o.clearTimeout || clearTimeout,
    killProc = o.kill || ((pid, sig) => process.kill(pid, sig)),
    platform = o.platform || process.platform;
  const logLine = (s) => {
    if (!logPath) return;
    try {
      fs.appendFileSync(logPath, `${new Date().toISOString()} ${s}\n`, { mode: 0o600 });
    } catch {
      /* calls/ may not exist yet */
    }
  };
  // doctor/engine word permission hints for the installed app, not a terminal; captureEnv() = where the app's audio capture listens (tray/capture-bridge.cjs)
  const appEnv = () => (process.versions.electron ? { WINGMAN_APP: "1", ...(o.captureEnv ? o.captureEnv() : {}) } : {});
  const notify = o.notify || (() => {});
  const lang = () => (o.uiLanguage ? o.uiLanguage() : "en"); // notifications and questions use the interface language
  const clock = o.now || Date.now;
  let stopSentAt = 0; // when the "stop" command last went to the engine (0 = never)
  const HIDE_MS = o.hideMs || 3000; // the answer window must confirm "Hide all" in this time
  const HIDE_START_MS = o.hideStartMs || 20_000; // the same while it is still starting
  const DOCTOR_TIMEOUT_MS = o.doctorTimeoutMs || 90_000;
  const STDOUT_DRAIN_MS = 300; // how long a finished child may still be delivering its last stdout lines
  // What the controller is busy with: idle | doctor | call (tray/slot.cjs). `child`, `lingering` and the doctor are read from it.
  const slot = createSlot((m) => logLine(m));
  let state = lib.initialState();
  const finished = new WeakSet(); // children whose end ("ended" line or process exit) has been handled
  const change = () => {
    try {
      o.onChange && o.onChange();
    } catch {
      /* a listener must never break the call */
    }
  };
  const set = (ev) => {
    const before = state;
    state = lib.reduce(state, ev);
    if (state === before)
      logLine(`state: ignored "${ev.ev}" in phase ${before.phase}`); // the reducer returns the same object for an event it refuses
    else watchHide();
    return before;
  };

  // "Hide all" is done when the answer window says so. No answer in time (a dead pipe, a hung window): the state says "failed" and the person is warned.
  let hideTimer;
  function watchHide() {
    const pending = lib.hideState(state) === "pending";
    if (!pending) {
      ct(hideTimer);
      hideTimer = undefined;
    } else if (!hideTimer && !state.hideFailed) {
      hideTimer = st(hideTimedOut, state.window ? HIDE_MS : HIDE_START_MS); // no window yet: Electron needs a few seconds to start
      if (hideTimer && hideTimer.unref) hideTimer.unref();
    }
  }
  const warnHide = () => notify(tt(lang(), "nHideFailed"), tt(lang(), "nHideFailedBody"));
  /** The call cannot be told: no waiting, and no older "hidden" may stand. */
  function hideNotSent() {
    set({ ev: "hide.unsent" });
    warnHide();
  }
  function hideTimedOut() {
    ct(hideTimer);
    hideTimer = undefined;
    const before = set({ ev: "hide.timeout" });
    if (state === before) return;
    warnHide();
    change();
  }

  /** The engine is done and call.ts only lingers to keep the answer window up: a new call replaces it (its overlay is closed now). */
  function dropLingering() {
    if (slot.lingering) {
      const l = slot.lingering;
      slot.lingering = undefined;
      killGroup(l, "SIGTERM");
      st(() => killGroup(l, "SIGKILL"), 3000);
    }
  }
  /** Handles the end of call child c once (the "ended" line and the process exit can both arrive). Moves it to `lingering` and notifies on an unexpected non-zero exit. */
  function finish(c, code, signal) {
    if (finished.has(c)) return;
    finished.add(c);
    if (slot.child === c) {
      slot.to("idle");
      slot.lingering = c;
    }
    // Killed by a signal (SIGKILL, SIGSEGV, the out-of-memory killer): Node reports code null. That is a crash, not a clean end.
    if (code == null && signal) {
      code = 1;
      if (!state.endedCleanly) set({ ev: "stderr", text: `The call engine was killed (${signal}).` });
    }
    set({ ev: "exit", code });
    finishDelete(c);
    if (code && code !== 0 && !state.endedCleanly && !state.offReason)
      notify(tt(lang(), "nCrash"), tt(lang(), "nCrashBody", { why: state.lastError ? state.lastError.slice(0, 120) : `Exit code ${code}` }));
    change();
  }

  /** "Stop and delete" was pressed, but the engine did not report that the call is gone (it was killed, or a file was locked): the app finishes the job once the process ended. */
  function finishDelete(c) {
    if (!o.deleteCall || !state.deleting || state.deleted || !state.callId) return;
    const id = state.callId;
    const run = () => {
      let r;
      try {
        r = o.deleteCall(id);
      } catch (e) {
        r = { ok: false, failed: [{ what: "call", why: e.message }] };
      }
      logLine(`delete after exit: ${r.ok ? "ok" : r.failed.map((f) => f.what + " " + f.why).join(", ")}`);
      if (state.callId !== id) return; // a new call owns the state
      set({ ev: "deleted", ok: r.ok, failed: r.failed.map((f) => f.what) });
      change();
    };
    if (c.exitCode === null && c.signalCode === null)
      c.once("exit", run); // it still lingers and may write
    else run();
  }

  /** A start while the controller is busy (a call, or the readiness check that uses the same mic) is refused and logged. */
  function refuseStart() {
    logLine(`start refused: busy (${slot.kind})`);
    return false;
  }
  /** The app is stopping the call in order to quit (o.canStart() is false then): a new call would be killed at once. */
  const mayStart = () => (!o.canStart || o.canStart() ? true : (logLine("start refused: the app is quitting"), false));

  /** Spawns src/call.ts. Returns false if a call is already running. Reads its stdout "@@wingman" lines into state and notifications. */
  function startCall(extraArgs = [], extraEnv = {}, planId = "") {
    if (slot.kind !== "idle") return refuseStart();
    if (!mayStart()) return false;
    dropLingering();
    set({ ev: "starting", practice: !!extraEnv.WINGMAN_STT_SCRIPT, noAi: extraArgs.includes("--no-ai"), planId });
    const env = {
      ...(o.env || process.env),
      WINGMAN_CONTROL: "1",
      FORCE_COLOR: "0",
      WINGMAN_HIDE_ALL: state.hideAll ? "1" : "",
      WINGMAN_HIDE_REQ: String(state.hideReq),
      ...appEnv(),
      ...extraEnv,
    };
    if (logPath)
      try {
        // The two calls before this one stay (tray.1.log, tray.2.log): the log asked for in a bug report must outlive a retry.
        const old = (n) => logPath.replace(/\.log$/, `.${n}.log`);
        for (const [from, to] of [
          [old(1), old(2)],
          [logPath, old(1)],
        ])
          try {
            fs.renameSync(from, to);
          } catch {
            /* not there yet */
          }
        fs.writeFileSync(logPath, `${new Date().toISOString()} wingman ${o.version || ""} call starting\n`, { mode: 0o600 });
        fs.chmodSync(logPath, 0o600);
      } catch {
        /* best effort */
      }
    // detached: call.ts leads its own process group, so a stuck call can be force-killed with everything under it.
    const [cmd, cargs] = binCmd("tsx", [path.join(root, "src", "call.ts"), ...extraArgs]);
    let c;
    const spawnFailed = (e) => {
      logLine("ERR spawn " + e.message);
      notify(tt(lang(), "nNoStart"), tt(lang(), "nNoStartBody", { why: e.message }));
      if (c && slot.child === c) slot.to("idle");
      set({ ev: "stderr", text: e.message });
      if (c) finished.add(c);
      set({ ev: "exit", code: 1 });
      set({ ev: "window", state: "gone" });
      change();
    };
    try {
      c = o.spawn(cmd, cargs, { cwd: root, env, stdio: ["pipe", "pipe", "pipe"], detached: true });
    } catch (e) {
      // A synchronous throw (EAGAIN, EMFILE) must not leave the state at "starting" with no process behind it.
      spawnFailed(e);
      return false;
    }
    slot.to("call", { child: c });
    if (o.runningFile)
      try {
        running.write(o.runningFile, { leader: c.pid, startedAt: clock(), id: "", practice: state.practice });
      } catch (e) {
        logLine("ERR running-call.json " + e.message); // only an app that is reopened after a crash would miss it
      }
    stopSentAt = 0; // a new call: an earlier Stop must not make a quit kill this one at once
    // 'error' is a spawn failure only when there is no pid; a later kill or pipe error on a running child must not end the call in the state.
    c.on("error", (e) => (c.pid ? logLine("ERR child " + e.message) : spawnFailed(e)));
    // Events of a child that is no longer the current call (an old call being replaced) must not touch the new call's state.
    const current = () => slot.child === c || (!slot.child && slot.lingering === c);
    c.stdin.on("error", () => {
      /* the call already ended */
    });
    let buf = "",
      skipping = false; // a line longer than MAX_LINE is dropped up to its newline
    // A multi-byte letter (Hebrew is two bytes) can be cut between two pipe reads: decode with a stateful decoder, not chunk.toString().
    const outDec = new StringDecoder("utf8"),
      errDec = new StringDecoder("utf8");
    const handleLine = (line) => {
      const msg = lib.parseStatus(line);
      if (!msg) return;
      if (!current()) return logLine("stale " + lib.logStatus(msg).slice(0, 100));
      logLine(lib.logStatus(msg));
      const before = set(msg);
      if (state === before) return; // not allowed in this phase: nothing else follows from it
      // A real call is live: record it on the plan (nothing is deleted; a practice call never does). The plan counts as used when the call
      // saved its first memory ({ev:"memory"}, sent by the engine) or, for the engine without memory, when the call ends cleanly.
      if (msg.ev === "consented" && !state.practice && state.planId) usePlan("live");
      if ((msg.ev === "memory" || (msg.ev === "ended" && !msg.crashed)) && !state.practice && state.planId) usePlan("used");
      for (const n of lib.notifications(before, state, msg, lang())) notify(n.title, n.body, n.kind);
      if (msg.ev === "summary" && msg.background && msg.id && o.summaryStatus) watchSummary(String(msg.id));
      change();
      if (msg.ev === "ended") finish(c, msg.crashed ? 1 : 0); // saved: Start is allowed again while call.ts lingers about 5 s for the answer window
    };
    c.stdout.on("data", (d) => {
      buf += outDec.write(d);
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (skipping) skipping = false;
        else handleLine(line);
      }
      if (buf.length > MAX_LINE) {
        // No newline in a megabyte: not a status line. Drop it so the buffer cannot grow without bound.
        buf = "";
        skipping = true;
      }
    });
    c.stdout.on("end", () => {
      // The engine's last line may come without "\n" (it was killed or crashed while writing): parse it too.
      const rest = buf + outDec.end();
      buf = "";
      if (rest && !skipping) handleLine(rest);
    });
    c.stderr.on("data", (d) => {
      const text = errDec.write(d);
      if (!text) return;
      logLine("ERR " + text.trimEnd());
      if (!current()) return; // an old call's chatter is not the new call's error
      set({ ev: "stderr", text });
      change();
    });
    c.on("exit", (code, signal) => {
      const end = () => {
        finish(c, code, signal);
        if (!slot.child) set({ ev: "window", state: "gone" }); // call.ts closes its window before it exits
        if (slot.lingering === c) slot.lingering = undefined; // (after finish: an exited process is not lingering)
        if (o.runningFile) running.clear(o.runningFile, c.pid);
      };
      // Node can report "exit" before the last stdout bytes (the "ended" line) are read. Wait for the pipe to end, but not for long:
      // a child process of the call may keep the pipe open. A stream without `readable` (a test double) is not waited for.
      if (!c.stdout || c.stdout.readable !== true || typeof c.stdout.once !== "function") return end();
      let fired = false;
      const once = () => {
        if (fired) return;
        fired = true;
        end();
      };
      c.stdout.once("end", once);
      c.stdout.once("close", once);
      st(once, STDOUT_DRAIN_MS);
    });
    change();
    return true;
  }

  /**
   * At the start of the app: a call that outlived the app before this one (it crashed or was killed) takes the slot, so no second call starts beside it.
   * Its pipes ended with that app. All that is left is to ask it to stop (askLeftToStop) and to see that it is gone; nothing it shows or hears can be asked, so
   * "Hide all" says that it cannot confirm (hideNotSent), until the call and its answer window have ended. Returns true when there was such a call.
   */
  function adopt() {
    const found = o.runningFile && slot.kind === "idle" ? running.find(o.runningFile, clock(), killProc) : null;
    if (!found) return false;
    /** @type {any} stands in for the child process */
    const c = Object.assign(new EventEmitter(), {
      pid: found.leader,
      left: true,
      exitCode: null,
      signalCode: null,
      stdin: { writable: false },
      kill: (sig) => killProc(found.leader, sig),
    });
    logLine(`a call from before this app still runs (process ${found.leader})`);
    slot.to("call", { child: c });
    stopSentAt = 0;
    set({ ev: "starting", practice: found.practice });
    set({ ev: "left", id: found.id, startedAt: found.startedAt });
    notify(tt(lang(), "nLeft"), tt(lang(), "nLeftBody"));
    change();
    const look = () => {
      if (running.alive(c.pid, killProc)) {
        if (state.phase === "live" && state.callId && o.callEnded && o.callEnded(state.callId)) {
          set({ ev: "stopping" }); // it stopped by itself and is writing the summary
          change();
        }
        return later(look, 1000);
      }
      later(gone, LEFT_WINDOW_MS);
    };
    const gone = () => {
      c.exitCode = 0;
      finish(c, 0);
      slot.lingering = undefined;
      set({ ev: "window", state: "gone" });
      running.clear(o.runningFile, c.pid);
      change();
    };
    later(look, 1000);
    return true;
  }
  /** Stop for a call that this app did not start. The signal is only for a disk that cannot be written: in the packaged app it ends the call unsaved. */
  function askLeftToStop(c) {
    try {
      running.askStop(o.runningFile, c.pid);
    } catch (e) {
      logLine("ERR running-call.json " + e.message);
      killGroup(c, "SIGINT");
    }
  }
  /** A timer that does not keep the app alive. */
  function later(fn, ms) {
    const t = st(fn, ms);
    if (t && t.unref) t.unref();
  }

  /** Records on the live call's plan that the call went live ("live") or saved its first memory ("used"). The plan and its files are kept. Tells the menu and window. */
  function usePlan(step) {
    try {
      if (o.plans) step === "live" ? o.plans.markLive(state.planId, state.callId) : o.plans.confirmUsed(state.planId, state.callId);
    } catch {
      /* the call goes on */
    }
    api.refreshPlans();
  }

  /**
   * Practice call: a pretend client plays into the real call loop with scripted AI. File mode: no mic, no system audio, no network, no cost.
   * o2.planId: practise with that prepared meeting; o2.quick: with none; neither: the next prepared meeting (Plans.practiceDefault).
   * The meeting is passed with --brief and is NOT used up. False when a call runs, or when the named meeting is gone.
   */
  function practice(o2 = {}) {
    if (slot.kind !== "idle") return refuseStart();
    if (!mayStart()) return false;
    const pid = o2.quick ? "" : o2.planId || (o.plans ? (o.plans.practiceDefault() || {}).id || "" : "");
    const exp = pid && o.plans ? o.plans.exportBrief(pid) : null;
    if (o2.planId && !exp) return false;
    dropLingering();
    const en = o2.lang === "en" || o2.lang === "he" ? o2.lang === "en" : !!o.uiLanguage && o.uiLanguage() === "en"; // the language of the window the person pressed Practice in; the tray menu and the control socket pass none, so the setting decides
    const script = path.join(root, "data", "demo", en ? "demo-call.en.json" : "demo-call.json"),
      gapMs = 4500;
    let lines = 16;
    try {
      lines = JSON.parse(fs.readFileSync(script, "utf8")).length;
    } catch {
      /* default */
    }
    // Own private folder per practice call: a fixed name in the shared temp folder could be replaced by another user or another run.
    let wavDir;
    try {
      wavDir = fs.mkdtempSync(path.join(tmpDir, "wingman-practice-"));
    } catch {
      return false;
    }
    const wav = path.join(wavDir, "practice.wav");
    lib.writeSilentWav(wav, Math.ceil((lines * gapMs) / 1000) + 12);
    const ok = startCall(
      ["--profile", en ? "demo-en" : "demo", "--file", wav, ...(exp ? ["--brief", exp.briefFile] : ["--no-brief"])],
      {
        WINGMAN_STT_SCRIPT: script,
        WINGMAN_SCRIPT_GAP_MS: String(gapMs),
        WINGMAN_ALLOW_PRIMARY: "1", // practice shows the answer window on a one-screen laptop too; a real call does not
        ...(exp ? { WINGMAN_ATTACH_DIR: exp.attachDir } : {}),
      },
      exp ? exp.meeting.id : "",
    );
    const drop = () => {
      try {
        fs.rmSync(wavDir, { recursive: true, force: true });
      } catch {
        /* a temp folder left behind is harmless */
      }
    };
    if (ok && slot.child) {
      slot.child.once("exit", drop);
      slot.child.once("error", drop); // a spawn that fails (no exit event) must not leave the folder behind
    } else drop();
    if (ok)
      notify(
        tt(lang(), "nPractice"),
        tt(lang(), "nPracticeBody", { plan: exp ? tt(lang(), "nPracticePlan") : "" }), // no plan name on a system notification
      );
    return ok;
  }

  let notLiveAt = -Infinity;
  /** A key that needs a live call: without one it says so (once in a while) instead of doing nothing. */
  function liveKey(cmd) {
    if (slot.child && state.phase === "live" && !state.left) return send(cmd);
    if (clock() - notLiveAt > 10_000) {
      notLiveAt = clock();
      notify(tt(lang(), state.left ? "nLeft" : "nNotLive"), tt(lang(), state.left ? "nLeftBody" : "nNotLiveBody"));
    }
    return false;
  }

  /** Writes one line to the call's stdin. Only the fixed COMMANDS, or "note"/"ask" plus one clean line of text, are allowed; anything else is refused. */
  function send(cmd) {
    if (!slot.child) return false;
    // The call mode: a kind name or a custom mode id, nothing else on the line. The engine checks the name against the kinds and the pack.
    if (/^mode [a-z0-9][a-z0-9-]{0,23}$/.test(cmd)) return write(cmd);
    if (/^hide (on|off) \d{1,9}$/.test(cmd)) return write(cmd); // the number comes back with the answer window's report
    if (!COMMANDS.includes(cmd) && !/^(note|ask) [^\n\r]{1,300}$/.test(cmd) && !/^speaker (?:[1-9]|1[0-9]|20)(?: [^\n\r]{1,40})?$/.test(cmd)) return false;
    return write(cmd);
  }
  function write(cmd) {
    try {
      if (slot.child.stdin.writable) {
        slot.child.stdin.write(cmd + "\n");
        return true;
      }
    } catch {
      /* ended */
    }
    return false;
  }
  /** Signals the whole process group (negative pid; call.ts is detached and leads its group). Falls back to the single process. */
  function killGroup(c, sig) {
    try {
      killProc(-c.pid, sig);
    } catch {
      try {
        c.kill(sig);
      } catch {
        /* gone */
      }
    }
  }
  /** Asks the call to stop (and optionally delete or skip the summary), then escalates: SIGINT at 12 s, SIGKILL at 20 s if it is still the same child.
   *  Windows has no SIGINT for a child: it would end the engine at once, before it hands a slow summary to the background. There only the 20 s kill. */
  function stop(del = false, noSummary = false) {
    if (!slot.child) return false;
    if (state.phase === "stopping") {
      // A plain Stop was pressed and the user now wants the call deleted: the engine takes that until the summary is written.
      if (!del) return false;
      send("stop-delete");
      set({ ev: "stopdelete" });
      change();
      return true;
    }
    const c = slot.child;
    if (c.left) {
      askLeftToStop(c); // no pipe to write to. It stops and is saved like with Stop, with its summary
      noSummary = false;
    } else send(del ? "stop-delete" : noSummary ? "stop-no-summary" : "stop");
    stopSentAt = clock();
    if (del) set({ ev: "stopdelete" });
    else if (noSummary) set({ ev: "summaryskip" });
    set({ ev: "stopping" });
    change();
    if (platform !== "win32" && !c.left)
      // (a signal would cut the saving short)
      st(() => {
        if (slot.child === c || slot.lingering === c) killGroup(c, "SIGINT"); // (after "ended" the call lingers about 5 s: a hung one is still ended)
      }, 12000); // call.ts: graceful stop
    st(() => {
      if (slot.child === c || slot.lingering === c) killGroup(c, "SIGKILL");
    }, 20000); // stuck: force everything off (mic included)
    return true;
  }

  /** A long call's summary is finished by a process of its own that reports to nobody: look until it is ready or has failed. */
  function watchSummary(id) {
    st(() => {
      const status = o.summaryStatus(id); // "pending" | "ready" | "failed"
      if (status === "pending") return watchSummary(id);
      const msg = { ev: "summary", ok: status === "ready", id };
      const before = state;
      if (state.callId === id && !slot.child) state = lib.reduce(state, msg);
      for (const n of lib.notifications(before, state, msg, lang())) notify(n.title, n.body, n.kind, id);
      change();
    }, 5000);
  }

  /** What the menu and the window say about a call that this app did not start, in the language of now. */
  const leftNote = () =>
    state.left ? { left: { level: "amber", short: tt(lang(), "nLeft"), text: `${tt(lang(), "nLeft")}. ${tt(lang(), "nLeftBody")}` } } : {};

  const api = {
    /** Finds a call that outlived the app before this one (see `adopt` above). Called once, at the start of the app. */
    adopt,
    /** A copy of the current state (phase, call id, health, doctor result, ...) plus `running`. */
    getState: () => ({ ...state, health: { ...state.health, ...leftNote() }, running: !!slot.child, doctorRunning: slot.kind === "doctor" }),
    /** True while a call child process exists. */
    isRunning: () => !!slot.child,
    /** Stop and save, but do not write the summary (it can be written later from Calls or `wingman calls summary <id> --generate`). */
    stopNoSummary: () => stop(false, true),
    /** While a call is stopping and the summary has not finished: give it up. The call stays saved. */
    skipSummary: () =>
      !!slot.child &&
      state.phase === "stopping" &&
      !state.summarySkipped &&
      state.stopPhase !== "done" &&
      send("skip-summary") &&
      (set({ ev: "summaryskip" }), change(), true),
    /**
     * Start a real call. o2.planId: with that prepared meeting (it must still be ready, else false); otherwise a quick call with NO Plan
     * (--no-brief), which never uses up or changes any prepared meeting. o2.noAi: Prepared cards only.
     */
    start: (o2 = {}) => {
      if (slot.kind !== "idle") return refuseStart();
      const ai = o2.noAi ? ["--no-ai"] : [];
      if (!o2.planId) return startCall([...ai, "--no-brief"]);
      const exp = o.plans ? o.plans.exportBrief(o2.planId) : null;
      return exp ? startCall([...ai, "--brief", exp.briefFile], { WINGMAN_ATTACH_DIR: exp.attachDir }, exp.meeting.id) : false;
    },
    /** Starts a practice call (see `practice` above). */
    practice,
    /** Sends the listening consent while the call waits for it. Returns false in any other phase. */
    consent: () => !!slot.child && state.phase === "waiting" && send("consent"),
    /** Turns quiet mode on or off during a live call. */
    setQuiet: (on) => !!slot.child && state.phase === "live" && send(on ? "quiet on" : "quiet off"),
    /** Saves the sound of this live call, or stops saving it. A practice call has no sound of its own to save. */
    setRecording: (on) => !!slot.child && state.phase === "live" && !state.practice && send(on ? "record on" : "record off"),
    /** "Hide all meeting content" on or off, with or without a call. The running answer window is told through the engine; a later one starts hidden. */
    setHideAll: (on) => {
      set({ ev: "hideAll", on: !!on });
      let ok = true;
      if (slot.child) ok = send(`hide ${on ? "on" : "off"} ${state.hideReq}`);
      else if (on) dropLingering(); // the last call is over and only its answer window is still up: close it
      if (on && !ok) hideNotSent();
      change();
      return ok;
    },
    /** "The next thing I say is for you": Ctrl+Opt+A. Works whenever the call is listening. */
    askWingman: () => liveKey("ask"),
    /** "Catch me up" (Ctrl+Opt+U, `wingman recap`): the engine writes the five-line recap sheet. Only while the call is live. */
    recap: () => liveKey("recap"),
    /** Adds a note (cleaned, at most 300 characters) to the live call. */
    note: (text) => {
      const t = lib.cleanText(text, 300);
      return !!slot.child && state.phase !== "stopping" && !!t && send("note " + t);
    },
    /** A typed question for the live call (the CLI's `wingman ask`; the `ask <text>` stdin command in run.ts). */
    ask: (text) => {
      const t = lib.cleanText(text, 300);
      return !!slot.child && state.phase === "live" && !!t && send("ask " + t);
    },
    /** Rename (or, with an empty name, clear) the other side's call-local speaker n (1-20): the `speaker <n> <name>` stdin command in run.ts. */
    speaker: (n, name) => {
      if (!Number.isInteger(n) || n < 1 || n > 20 || typeof name !== "string") return false;
      const t = lib.cleanText(name, 40);
      if (name.trim() && !t) return false;
      return !!slot.child && state.phase !== "stopping" && send(t ? `speaker ${n} ${t}` : `speaker ${n}`);
    },
    /** The call mode: a built-in kind, a custom mode id from the pack, or "auto". Only while the call is live; the engine refuses an id it does not know. */
    mode: (kind) => typeof kind === "string" && /^[a-z0-9][a-z0-9-]{0,23}$/.test(kind) && !!slot.child && state.phase === "live" && send("mode " + kind),
    /** Stops the call gracefully and saves it with its summary. */
    stop: () => stop(false),
    /** Stops the call and deletes it. Callers must ask the user first. */
    stopDelete: () => stop(true),
    /** Tells the state machine that a Plan was saved. */
    briefSaved: () => {
      set({ ev: "brief" });
      change();
    },
    /** Tells the state machine that the Plan was cleared. */
    briefCleared: () => {
      set({ ev: "boot", briefReady: false });
      change();
    },
    /** Sets the initial state at app start: whether a prepared meeting exists and the plans signature. */
    boot: (briefReady, plansKey) => {
      set({ ev: "boot", briefReady, plansKey });
      change();
    },
    /** Re-reads the prepared meetings (they change from the window, the CLI or by expiring); redraws only when the list changed. */
    refreshPlans: () => {
      if (!o.plans) return;
      let list = [];
      try {
        list = o.plans.list();
      } catch {
        return;
      }
      const key = Plans.signature(list);
      if (key !== state.plansKey || list.length > 0 !== state.briefReady) {
        set({ ev: "boot", briefReady: list.length > 0, plansKey: key });
        change();
      }
    },
    /** Full doctor (microphone, audio, Deepgram, Haiku). Refused while a call runs. Resolves to lib.doctorSummary. */
    runDoctor: (opts = {}) => {
      if (slot.child)
        return Promise.resolve({
          ran: false,
          ok: false,
          verdict: "BUSY",
          failing: [{ text: "A call is running. Check again after it ends.", fix: "" }],
          warnings: [],
          at: Date.now(),
        });
      // A check is already running: every caller gets that same check's result (the first one decides `offline`).
      // A sound check (opts.audio) and a readiness check answer different questions: one waits for the other.
      const audio = !!opts.audio;
      if (slot.doctor) return slot.doctor.audio === audio ? slot.doctor.promise : slot.doctor.promise.then(() => api.runDoctor(opts));
      const promise = new Promise((resolve) => {
        const [dcmd, dargs] = binCmd("tsx", [path.join(root, "src", "doctor.ts"), ...(audio ? ["--audio"] : opts.offline ? ["--offline"] : [])]);
        const p = o.spawn(dcmd, dargs, { cwd: root, env: { ...(o.env || process.env), FORCE_COLOR: "0", ...appEnv() }, detached: true });
        slot.to("doctor", { proc: p, promise: undefined, audio });
        let out = "";
        const dd = new StringDecoder("utf8"),
          de = new StringDecoder("utf8");
        p.stdout.on("data", (d) => (out += dd.write(d)));
        p.stderr.on("data", (d) => (out += de.write(d)));
        set({ ev: "doctor.start" });
        change();
        let done = false,
          timer;
        const fin = () => {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          if (slot.doctor && slot.doctor.proc === p) slot.to("idle");
          const r = lib.doctorSummary(out);
          set({ ev: "doctor.end", result: audio ? null : r });
          change();
          resolve(r);
        };
        // A hung doctor (mic prompt, dead network) must not leave "Checking…" forever.
        timer = st(() => {
          if (done) return;
          out += "\nDoctor timed out after " + Math.round(DOCTOR_TIMEOUT_MS / 1000) + " s.";
          killGroup(p, "SIGKILL");
          fin();
        }, DOCTOR_TIMEOUT_MS);
        p.on("error", fin);
        // Same as the call: the verdict line can still be in the pipe when "exit" arrives. Give it a moment to drain.
        p.on("exit", () => {
          if (!p.stdout || p.stdout.readable !== true || typeof p.stdout.once !== "function") return fin();
          p.stdout.once("end", fin);
          p.stdout.once("close", fin);
          st(fin, STDOUT_DRAIN_MS);
        });
      });
      if (slot.doctor) slot.doctor.promise = promise; // (the executor ran synchronously; a check that already finished leaves the slot idle)
      return promise;
    },
    /** App is quitting. The timers below would never run (the app exits right after), so nothing may depend on them:
     *  a call that was already asked to stop more than QUIT_GRACE_MS ago and is still alive is wedged, and its whole process group gets SIGKILL now,
     *  synchronously (it is detached and would otherwise outlive the app with the mic open). A lingering call.ts (already saved) is killed at once.
     *  A call that was not asked yet gets the stop command; it also stops by itself when its control pipe closes with the app. */
    shutdown: () => {
      if (slot.doctor) killGroup(slot.doctor.proc, "SIGKILL");
      if (slot.lingering) {
        const l = slot.lingering;
        slot.lingering = undefined;
        killGroup(l, "SIGKILL");
      }
      if (!slot.child) return;
      const c = slot.child;
      if (stopSentAt && clock() - stopSentAt > QUIT_GRACE_MS) {
        killGroup(c, "SIGKILL");
        return;
      }
      if (!c.left) send("stop");
      else if (!stopSentAt) askLeftToStop(c);
      if (!stopSentAt) stopSentAt = clock();
      st(() => killGroup(c, "SIGKILL"), 8000);
    },
    /** Appends a timestamped line to the controller log (no-op without `logPath`). */
    logLine,
  };
  return api;
}

module.exports = { createController, COMMANDS };
