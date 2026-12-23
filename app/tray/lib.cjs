// Pure helpers for the menu-bar app (unit-tested in src/tray.test.ts): call-state reducer, notifications, menu text,
// Plan (brief) file I/O, doctor output parsing, global-key and confirm-dialog logic. No Electron import: Electron objects are injected.
// Used by controller.cjs, control-socket.cjs, main.cjs and the dashboard.
//
// Sections, in order:
//   call state      initialState -> reduce(state, event) -> new state. Events are status lines of the engine (parseStatus) or come from controller.cjs
//   what it shows   notifications, view (title and status line), menuKey, planMenu
//   Plan form       cleanText, list, briefFrom, and the single-Plan file of older versions
//   readiness       doctorVerdict, doctorSummary: from the text that src/doctor.ts prints
//   keys, dialogs   global shortcuts, and native questions ("Stop and delete?") that default to Cancel
//   settings, quit  a few settings read through a child process, and Quit while a call runs
// Main idea: the reducer is the only place that changes the call state, and everything on screen is computed from that state.
const fs = require("node:fs");
const path = require("node:path");

const { askClock } = require("../shared/ask.js");
const { tt } = require("./menu-text.cjs");
const { globalKey } = require("../shared/platform.cjs");
const { DEFAULT_HOTKEYS: OVERLAY_HOTKEYS } = require("../overlay/window.cjs");
const Plans = require("../shared/plans.js");
const { autoLanguage } = require("../shared/uilang.cjs");
/** Every status line of the engine starts with this. The rest of the line is one JSON object with a field `ev`. */
const PREFIX = "@@wingman ";
/** The steps of ending a call, in order (field stopPhase). */
const STOP_PHASES = ["saving", "summary", "done"];

// ---------- call state ----------
/** Fresh call state. Every field the reducer, menu and CLI `status` read must exist here. */
function initialState() {
  return {
    offReason: "",
    phase: "idle",
    startedAt: 0,
    liveAt: 0,
    quiet: false,
    hideAll: false, // "Hide all meeting content": kept over the end of the call and into the next one
    hideReq: 0, // the number of the last Hide or Show again. It never goes back, so an answer to an older press, or from an older window, is not taken for this one
    hideFailed: false, // the answer window did not say in time that it is hidden
    window: "gone", // the answer window, as it reported itself: "" (starting, unknown) | shown | hidden | gone
    windowReq: 0, // the press that report answers
    proposed: "",
    client: "",
    notes: 0,
    health: {},
    briefReady: false,
    plansKey: "",
    planId: "",
    doctorRunning: false,
    endedCleanly: false,
    lastError: "",
    callId: "",
    deleted: false, // the call and every copy of it are gone (the engine checked)
    deleting: false, // "Stop and delete" was pressed
    deleteFailed: [], // what could not be removed: call | rescue | people
    summaryOk: false,
    summaryState: "none",
    practice: false,
    stopPhase: "",
    askArmed: false,
    askUntil: 0,
    summarySkipped: false,
    noAi: false,
    overlayDown: "",
    left: false, // the call was started by an app that is gone: this one can only stop it (controller.cjs adopt)
    doctor: null,
  };
}

/** A status line from the engine (stdout line "@@wingman {json}", see PREFIX), or undefined. The prefix may follow log noise on the same line. */
function parseStatus(line) {
  const i = line.indexOf(PREFIX);
  if (i < 0) return undefined;
  try {
    const m = JSON.parse(line.slice(i + PREFIX.length));
    return m && typeof m.ev === "string" ? m : undefined;
  } catch {
    return undefined;
  }
}

// Free text of a status line can name the client or a device: the log keeps only its length.
const PRIVATE_FIELDS = ["title", "text", "name", "say", "question", "topic", "note"];
/** A status message as it is written to the log. */
function logStatus(m) {
  const safe = { ...m };
  for (const k of PRIVATE_FIELDS) if (typeof safe[k] === "string") safe[k] = `<${safe[k].length} chars>`;
  return PREFIX + JSON.stringify(safe);
}

/**
 * The call phases and the edges between them. Any other change is ignored (the reducer returns the same state object, the controller logs it),
 * so a late engine line cannot undo "stopping": starting -> waiting | live | stopping, waiting -> live | stopping, live -> stopping, stopping -> idle.
 * "idle" comes only from the process exit (event "exit"), and a new call resets everything (event "starting").
 */
const PHASE_EDGES = Object.freeze({
  idle: ["starting"],
  starting: ["waiting", "live", "stopping", "idle"],
  waiting: ["live", "stopping", "idle"],
  live: ["stopping", "idle"],
  stopping: ["idle"],
});
/** True when the call may move from phase `from` to phase `to` (staying in the same phase is always fine). */
const canMove = (from, to) => from === to || (PHASE_EDGES[from] || []).includes(to);
/** The phase an event moves the call to, or "" for an event that does not change the phase. */
const EVENT_PHASE = Object.freeze({ waiting: "waiting", consented: "live", left: "live", stopping: "stopping", ended: "stopping", exit: "idle" });

/**
 * Where "Hide all" stands for the answer window: "" (off), "pending" (asked, no answer yet), "hidden" (the window said so for this very press, or there is none), "failed" (no answer in time).
 * Only "hidden" may be shown as done.
 */
function hideState(s) {
  if (!s.hideAll) return "";
  if ((s.window === "hidden" && s.windowReq === s.hideReq) || s.window === "gone") return "hidden";
  return s.hideFailed ? "failed" : "pending";
}

/** Pure state reducer: (state, event m from run.ts or the controller) -> new state. Unknown events leave the state unchanged. */
function reduce(s, m) {
  const to = EVENT_PHASE[m.ev];
  if (to && !canMove(s.phase, to)) return s; // e.g. "consented" after the user pressed Stop: the call is stopping, it does not go live again
  const n = { ...s, health: { ...s.health } };
  switch (m.ev) {
    case "boot":
      n.briefReady = !!m.briefReady;
      n.plansKey = typeof m.plansKey === "string" ? m.plansKey : s.plansKey;
      break; // briefReady = at least one prepared meeting is waiting; plansKey changes when the list does
    case "starting":
      Object.assign(n, initialState(), {
        phase: "starting",
        startedAt: Date.now(),
        briefReady: s.briefReady,
        plansKey: s.plansKey,
        hideAll: s.hideAll,
        hideReq: s.hideReq + 1, // the window of the last call cannot answer for this one
        window: "",
        planId: typeof m.planId === "string" ? m.planId : "",
        doctor: s.doctor,
        practice: !!m.practice,
        noAi: !!m.noAi,
      });
      break;
    case "waiting":
      n.phase = "waiting";
      n.callId = m.id || "";
      break;
    case "consented":
      n.phase = "live";
      n.liveAt = Date.now();
      if (m.id) n.callId = String(m.id);
      break; // the controller marks the call's prepared meeting used (a practice call never does); file/practice calls never pass "waiting": the id comes here
    case "left": // a call that outlived the app before this one. Its answer window reports to nobody, so nothing is known about it
      n.phase = "live";
      n.left = true;
      n.callId = String(m.id || "");
      n.startedAt = n.liveAt = Number(m.startedAt) || Date.now();
      break;
    case "propose":
      n.proposed = String(m.title || "");
      break;
    case "client":
      n.client = String(m.title || "");
      break;
    case "hideAll":
      n.hideAll = !!m.on;
      n.hideReq = s.hideReq + 1;
      n.hideFailed = false;
      break;
    case "window": // the answer window reports what is on the screen: shown | hidden | gone
      if (!["shown", "hidden", "gone"].includes(m.state)) return s;
      n.window = m.state;
      n.windowReq = Number(m.req) || 0;
      if (m.state === "gone" || (m.state === "hidden" && n.windowReq === n.hideReq)) n.hideFailed = false;
      break;
    case "hide.unsent": // the call could not be told: whatever its window said before counts for nothing now
      if (!s.hideAll) return s;
      n.window = "";
      n.hideFailed = true;
      break;
    case "hide.timeout":
      if (hideState(s) !== "pending") return s;
      n.hideFailed = true;
      break;
    case "quiet":
      n.quiet = !!m.on;
      break;
    case "note":
      n.notes = m.count | 0;
      break;
    case "health":
      // info rows are dropped, except the AI pause: on one screen this state is the only place it can show.
      if (m.level === "red" || m.level === "amber" || m.id === "ai-paused") n.health[m.id] = { level: m.level, text: String(m.text || "") };
      break;
    case "health.clear":
      delete n.health[m.id];
      break;
    case "stopping":
      n.phase = "stopping";
      n.askArmed = false;
      n.askUntil = 0;
      break;
    case "stopphase":
      if (STOP_PHASES.includes(m.phase)) n.stopPhase = m.phase;
      break; // saving -> summary -> done (from run.ts)
    case "ask":
      n.askArmed = !!m.on;
      n.askUntil = m.on ? Number(m.until) || 0 : 0;
      break; // Ctrl+Opt+A armed / question taken / timed out
    case "mode":
      n.noAi = !!m.noAi;
      break; // effective AI mode of this call
    case "ended":
      n.endedCleanly = !m.crashed;
      n.phase = "stopping";
      if (m.id) n.callId = String(m.id);
      if (m.deleted) n.deleted = true;
      if (Array.isArray(m.deleteFailed)) n.deleteFailed = m.deleteFailed.map(String).slice(0, 5);
      break;
    case "stopdelete":
      n.deleting = true;
      break;
    case "summary":
      n.summaryOk = !!m.ok;
      if (m.skipped) n.summarySkipped = true;
      // none | background | ready | failed | skipped. "background": the engine handed a long call's summary to a separate process; it will be ready later.
      n.summaryState = m.skipped ? "skipped" : m.ok ? "ready" : m.background ? "background" : "failed";
      break;
    case "summaryskip":
      n.summarySkipped = true;
      break; // Skip summary pressed (optimistic; run.ts confirms with summary skipped)
    case "overlay":
      n.overlayDown = m.restarting ? "" : m.reason || "closed";
      break;
    case "off":
      n.offReason = (m.reasons || []).join(", ") || "health";
      break;
    case "stderr": {
      const t = String(m.text || "")
        .split("\n")
        .map((x) => x.trim())
        .filter((x) => x && !/^\d{4}-\d\d-\d\d [\d:.]+ Electron\[\d+:\d+\]/.test(x))
        .pop();
      if (t) n.lastError = t;
      break;
    } // macOS Electron chatter (ApplePersistenceIgnoreState...) is not an error
    case "deleted": // the app removed what the engine left (it was killed, or could not)
      n.deleted = !!m.ok;
      n.deleteFailed = m.ok ? [] : (m.failed || []).map(String).slice(0, 5);
      break;
    case "exit":
      n.phase = "idle";
      n.stopPhase = "";
      n.askArmed = false;
      n.askUntil = 0;
      n.health = {};
      n.overlayDown = "";
      n.proposed = "";
      n.client = "";
      n.quiet = false;
      n.left = false;
      break;
    case "brief":
      n.briefReady = true;
      break;
    case "doctor.start":
      n.doctorRunning = true;
      break;
    case "doctor.end":
      n.doctorRunning = false;
      if (m.result) n.doctor = m.result;
      break;
  }
  return n;
}

// ---------- what the menu bar shows ----------
// Amber warnings that are lost if nobody reads them now: nothing is saved, the microphone is gone, the call is about to stop.
const URGENT = ["disk", "disk-space", "mic-device", "idle", "sys-silent"];

/** Notifications to show for the state change before -> after caused by event m, in the interface language. Returns [{title, body, kind}]. */
function notifications(before, after, m, lang = "en") {
  const out = [];
  const add = (kind, title, body) => out.push({ kind, title: tt(lang, title), body });
  if (m.ev === "waiting") add("waiting", "nReady", tt(lang, "nReadyBody"));
  if (m.ev === "propose" && !before.proposed) add("propose", "nClient", tt(lang, "nClientBody")); // no name: a notification is not hidden from a screen share
  if (m.ev === "overlay" && !m.restarting) add("overlay", "nOverlay", tt(lang, m.reason === "one-screen" ? "nOverlayOne" : "nOverlayClosed"));
  if (m.ev === "summary" && !m.skipped) {
    if (m.background) add("summary-later", "nSumLater", tt(lang, "nSumLaterBody"));
    else if (m.ok) add("summary", "nSum", tt(lang, m.fromNotes ? "nSumNotesBody" : "nSumBody"));
    else add("summary-failed", "nNoSum", tt(lang, "nNoSumBody"));
  }
  if (m.ev === "off") add("off", "nOff", tt(lang, "nOffBody", { why: (m.reasons || []).join(", ") || "health" }));
  if (m.ev === "health" && (m.level === "red" || URGENT.includes(m.id)) && !before.health[m.id]) add("health", "nProblem", String(m.text || ""));
  return out;
}

/** Milliseconds -> "m:ss". */
const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** What the menu bar shows, in the interface language. */
function view(s, now, lang = "en") {
  const t = (k, p) => tt(lang, k, p);
  const red = Object.values(s.health).some((h) => h.level === "red");
  const amber = Object.values(s.health).some((h) => h.level === "amber");
  const mark = red ? "🔴" : amber ? "🟠" : "";
  let title = "",
    status = t("stIdle");
  if (s.phase === "starting") {
    title = " …";
    status = t("stStarting");
  }
  if (s.phase === "waiting") {
    title = " start?";
    status = t("stWaiting");
  }
  const askT = s.askArmed ? askClock(s.askUntil, now) : null;
  if (s.phase === "live") {
    title = ` ${mark}${s.practice ? "◌ practice " : "● "}${mmss(now - s.liveAt)}${s.quiet ? " quiet" : ""}${s.askArmed ? " ask" + (askT ? " " + askT.replace(" s", "s") : "") : ""}`;
    status = [
      s.askArmed ? t("stAsk") + (askT ? ` · ${t("askLeft", { left: askT })}` : "") : "",
      s.practice ? t("stPractice") : "",
      t("stLive"),
      s.client && !s.hideAll ? s.client : "",
      s.notes ? t("stNotes", { n: s.notes }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (s.phase === "stopping") {
    title = " saving…";
    status = t(s.summarySkipped ? "stSavingShort" : "stSaving");
  }
  const healthLines = [
    ...(s.overlayDown ? ["🟠 " + t(s.overlayDown === "one-screen" ? "stOneScreen" : "stOverlayClosed")] : []),
    ...Object.values(s.health).map((h) => `${h.level === "red" ? "🔴" : h.level === "info" ? "ℹ️" : "🟠"} ${h.short || h.text}`.slice(0, 90)),
  ];
  return { title, statusLine: status, healthLines, tooltip: status };
}

// ---------- the Plan form and its file ----------
/** Plain one-line text: no control characters, trimmed, capped. */
function cleanText(t, max) {
  if (typeof t !== "string") return "";
  return t
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
/** Splits Plan form text on ";" or newlines into up to 12 clean items of at most 200 chars. */
const list = (t) =>
  (typeof t === "string" ? t : "")
    .split(/[;\n]/)
    .map((x) => cleanText(x, 200))
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 12);

/** Plan form -> plan object (same shape as `pnpm brief`). */
function briefFrom(d) {
  if (!d || typeof d !== "object") return undefined;
  const b = {
    who: cleanText(d.who, 120) || undefined,
    goal: cleanText(d.goal, 200) || undefined,
    notes: list(d.notes),
    mustCover: list(d.mustCover),
    createdAt: new Date().toISOString(),
  };
  return b.who || b.goal || b.notes.length || b.mustCover.length ? b : undefined;
}
/** Writes the Plan as dir/latest.yaml (mode 600). Values are JSON strings, which are valid YAML scalars, so no YAML escaping is needed. */
function writeBrief(dir, b) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const y = (v) => JSON.stringify(v); // JSON strings are valid YAML scalars
  const lines = [];
  if (b.who) lines.push(`who: ${y(b.who)}`);
  if (b.goal) lines.push(`goal: ${y(b.goal)}`);
  lines.push(`notes: ${y(b.notes)}`, `mustCover: ${y(b.mustCover)}`, `createdAt: ${y(b.createdAt)}`);
  fs.writeFileSync(path.join(dir, "latest.yaml"), lines.join("\n") + "\n", { mode: 0o600 });
}
/** True if the Plan file exists and is newer than maxAgeMs (default 6 h, same expiry as attachments). */
function briefReady(file, maxAgeMs = 6 * 3600_000) {
  try {
    return Date.now() - fs.statSync(file).mtimeMs < maxAgeMs;
  } catch {
    return false;
  }
}

/** The saved Plan if it is still fresh (6 h from the file time): {who, goal, notes[], mustCover[], expiresInMs}. */
function readBrief(file, now = Date.now(), maxAgeMs = 6 * 3600_000) {
  try {
    const age = now - fs.statSync(file).mtimeMs;
    if (age >= maxAgeMs) return null;
    const o = require("yaml").parse(fs.readFileSync(file, "utf8")) || {};
    const strs = (a) =>
      (Array.isArray(a) ? a : [])
        .filter((x) => typeof x === "string")
        .map((x) => cleanText(x, 200))
        .filter(Boolean)
        .slice(0, 12);
    return {
      who: cleanText(o.who, 120),
      goal: cleanText(o.goal, 200),
      notes: strs(o.notes),
      mustCover: strs(o.mustCover),
      expiresInMs: Math.max(0, maxAgeMs - age),
    };
  } catch {
    return null;
  }
}
/** Deletes dir/latest.yaml if present. */
function clearBrief(dir) {
  try {
    fs.rmSync(path.join(dir, "latest.yaml"), { force: true });
  } catch {
    /* nothing to clear */
  }
}

// ---------- readiness check ----------
/** Simple pass/fail from doctor output text. */
function doctorVerdict(out) {
  const ok = /\bREADY\b/.test(out) && !/NOT READY/.test(out);
  return { ok };
}
/** doctor output -> what the user sees: verdict plus failing checks and warnings with their fix line. */
function doctorSummary(out) {
  const text = String(out).replace(/\u001b\[[0-9;]*m/g, "");
  const failing = [],
    warnings = [],
    lines = text.split("\n");
  let verdict = "";
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i],
      m = /^\s+(❌|⚠️|⚠)\s+(.*)$/.exec(l);
    if (m) {
      const f = /^\s+fix:\s*(.*)$/.exec(lines[i + 1] || "");
      const item = { text: cleanText(m[2], 220), fix: f ? cleanText(f[1], 200) : "" };
      (m[1] === "❌" ? failing : warnings).push(item);
    }
    const v = /^(NOT READY|READY WITH WARNINGS|READY)\b/.exec(l.trim());
    if (v) verdict = v[1];
  }
  const ran = !!verdict;
  return {
    ran,
    ok: ran && verdict !== "NOT READY",
    verdict: verdict || "NO RESULT",
    failing: failing.slice(0, 8),
    warnings: warnings.slice(0, 8),
    at: Date.now(),
  };
}
/** Last n characters of s (with a leading ellipsis if cut), colour codes removed. */
const tail = (s, n) => (s.length > n ? "…" + s.slice(-n) : s).replace(/\u001b\[[0-9;]*m/g, "");

// ---------- menu, practice clock ----------
/** Menu items depend only on these fields: rebuild the menu when they change, not every second. */
function menuKey(s, running, now = 0) {
  return JSON.stringify([
    running,
    askClock(s.askUntil, now),
    s.overlayDown,
    s.phase,
    s.proposed,
    s.client,
    s.quiet,
    hideState(s),
    s.askArmed,
    s.briefReady,
    s.plansKey,
    s.doctorRunning,
    Object.keys(s.health).sort(),
    Object.values(s.health).map((h) => h.text),
  ]);
}

/** The "Start prepared meeting" submenu: [{ planId, label }], soonest first. Only meetings that can start a call; [] when none. `list` comes from tray/plans.cjs. */
function planMenu(list, now) {
  return Plans.ready(list, now).map((m) => ({ planId: m.id, label: Plans.menuLabel(m, now) }));
}

/** 16 kHz stereo 16-bit silence: the clock for a practice call in file mode. */
function writeSilentWav(file, seconds) {
  const data = 16000 * 2 * 2 * seconds;
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(16000 * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data, 40);
  fs.writeFileSync(file, Buffer.concat([h, Buffer.alloc(data)]), { mode: 0o600 });
}

// ---- Global keys and confirmations (pure: Electron objects are injected so these are unit-tested) ----

/** Keys the menu-bar app owns. The answer window has its own (OVERLAY_KEYS below; Ctrl+Opt+1-3 copy a capture chip): never register those here. */
// recap = "Catch me up". Ctrl+Opt+R is the answer window's rewind key, so the sheet has its own key here.
const KEYS = {
  consent: globalKey("Control+Alt+Return"),
  note: globalKey("Control+Alt+N"),
  ask: globalKey("Control+Alt+A"),
  hide: globalKey("Control+Alt+B"), // B = blank: Hide all, in any phase
};
/** "Catch me up" belongs to the answer window, which shows the recap: the menu only names the key. */
const RECAP_KEY = globalKey(OVERLAY_HOTKEYS.recap);
const OVERLAY_KEYS = [...Object.values(OVERLAY_HOTKEYS), "Control+Alt+1", "Control+Alt+2", "Control+Alt+3"].map((k) => globalKey(k));

/**
 * The Start listening key exists only while a call is waiting. sync(true/false) registers or unregisters it; it never throws.
 * States: off, on, failed (the system refused the key). `failed` is tried again only when the call leaves the waiting phase and enters it
 * again, not at every tick (the menu bar syncs every second, which would fill the log).
 */
function createStartKey(o) {
  let on = false,
    failed = false;
  return {
    isOn: () => on,
    sync(waiting) {
      if (!waiting) failed = false;
      if (!!waiting === on || (waiting && failed)) return on;
      if (waiting) {
        let ok = false;
        try {
          ok = !!o.globalShortcut.register(o.key, o.onPress);
        } catch {
          ok = false;
        }
        if (!ok) {
          o.log && o.log(`could not register ${o.key}`);
          failed = true;
          return on;
        }
        on = true;
      } else {
        try {
          o.globalShortcut.unregister(o.key);
        } catch {
          /* already gone */
        }
        on = false;
      }
      return on;
    },
  };
}

/** Native confirmation before a call is erased. Cancel is the default and the Escape action. Resolves true when the call was stopped and deleted.
 *  Async on purpose: a sync dialog blocks the main process, which also reads the engine's output (a full pipe would stall the call). */
async function confirmStopDelete(o) {
  const t = (k) => tt(o.lang || "en", k);
  const args = [
    {
      type: "warning",
      buttons: [t("cancel"), t("qDelete")],
      defaultId: 0,
      cancelId: 0,
      message: t("qDeleteAsk"),
      detail: t("qDeleteDetail"),
    },
  ];
  if (o.win) args.unshift(o.win); // the dashboard passes its window so the dialog sits on it
  const r = await o.dialog.showMessageBox(...args);
  if (!r || r.response !== 1) return false;
  o.stopDelete();
  return true;
}

/** How long a command-line request waits for the user's click before it counts as "no". The CLI waits a little longer (src/cli/control.ts). */
const CLI_CONFIRM_MS = 45_000;

/** Native question for a call started from the command line. Resolves true only on a click on "Start". Cancel is the default; no answer in 45 s is "no". */
function confirmCliStart(o) {
  const t = (k) => tt(o.lang || "en", k);
  return askNative(o, {
    type: "question",
    buttons: [t("cancel"), t("qStart")],
    defaultId: 0,
    cancelId: 0,
    message: t("qStartAsk"),
    detail: t("qStartDetail"),
  });
}
/** Native question for "Start listening" from the command line (privacy.requireConsentAck is the consent gate). Resolves true only on a click on "Start listening". */
function confirmCliConsent(o) {
  const t = (k) => tt(o.lang || "en", k);
  return askNative(o, {
    type: "question",
    buttons: [t("cancel"), t("startListening")],
    defaultId: 0,
    cancelId: 0,
    message: t("qListenAsk"),
    detail: t("qListenDetail"),
  });
}
/** Native question for stop-and-delete from the command line. Resolves true only on a click on "Stop and delete". */
function confirmCliStopDelete(o) {
  const t = (k) => tt(o.lang || "en", k);
  return askNative(o, {
    type: "warning",
    buttons: [t("cancel"), t("qDelete")],
    defaultId: 0,
    cancelId: 0,
    message: t("qCliDeleteAsk"),
    detail: t("qCliDeleteDetail"),
  });
}
/** Shows a native question and waits. True only for a click on the second button in time; no answer, Cancel and an error are all false. */
function askNative(o, box) {
  const st = o.setTimeout || setTimeout,
    ct = o.clearTimeout || clearTimeout;
  return new Promise((resolve) => {
    let over = false;
    // On timeout the dialog is closed through an AbortSignal (Electron: the box then behaves as cancelled), so a late click on "Start the call"
    // cannot look like it did something, and the next request does not stack a second dialog. (Electron ignores the signal for a macOS box without
    // a parent window; the answer is still "no" there.)
    // Known limitation, left as is on purpose: the only way to make it close is a parent window, and a hidden parent never shows a macOS sheet
    // (the user could not answer at all), while a visible one would pop up a blank window. A late click is ignored (over is true), so the
    // worst case is a leftover dialog that does nothing when clicked.
    const ac = new AbortController();
    const t = st(() => {
      over = true;
      resolve(false);
      try {
        ac.abort();
      } catch {
        /* ignore */
      }
      if (o.dismiss)
        try {
          o.dismiss();
        } catch {
          /* ignore */
        }
    }, o.timeoutMs || CLI_CONFIRM_MS);
    Promise.resolve(o.dialog.showMessageBox({ ...box, signal: ac.signal })).then(
      (r) => {
        ct(t);
        if (!over) resolve(!!r && r.response === 1);
      },
      () => {
        ct(t);
        resolve(false);
      },
    );
  });
}

// ---------- settings and quit ----------
/** May the app look for a new version? `r` is the settings state (see settingsReader). `fs` is a parameter for tests. */
function updatesAllowed(r, fs = require("node:fs")) {
  if (!r) return false; // the settings tool gave no answer: without a clear yes nothing is asked
  if (r.ok) return r.values?.["updates.check"] === true;
  // A settings file that cannot be read must not keep the release that fixes it away. An explicit "check: false" still counts.
  let text;
  try {
    text = fs.readFileSync(String(r.userFile), "utf8");
  } catch {
    return false;
  }
  try {
    return require("yaml").parse(text)?.updates?.check !== false;
  } catch {
    return !/\bcheck\s*:\s*false\b/.test(text);
  }
}
/** Returns a function that reads the settings state (the JSON of src/settings-edit-cli.ts read), or null. The child gets a bare environment: no key. */
function settingsReader(o) {
  const env = { HOME: process.env.HOME || "", PATH: process.env.PATH || "/usr/bin:/bin", TMPDIR: process.env.TMPDIR || "", NO_COLOR: "1", FORCE_COLOR: "0" };
  if (process.env.WINGMAN_TOOL_TOKEN) env.WINGMAN_TOOL_TOKEN = process.env.WINGMAN_TOOL_TOKEN; // the packaged app refuses a child without it (shared/entry-guard.cjs)
  // Windows needs a few system variables to start any process (and %APPDATA% to find the data folder); none of them is a secret.
  if ((o.platform || process.platform) === "win32")
    for (const k of ["USERPROFILE", "APPDATA", "LOCALAPPDATA", "SystemRoot", "SystemDrive", "TEMP", "TMP", "ComSpec", "PATHEXT", "WINGMAN_DATA_DIR"])
      if (process.env[k]) env[k] = process.env[k];
  const script = o.script || "src/settings-edit-cli.ts";
  // o.tsx (tests) replaces the tool path; otherwise shared/bin.cjs picks .bin/tsx, node + the tsx CLI (Windows) or the packaged app's own engine.
  const t = o.tsx ? { cmd: o.tsx, args: [script, "read"] } : require("../shared/bin.cjs").binCommand("tsx", [script, "read"], o.root);
  return () =>
    new Promise((resolve) =>
      o.execFile(t.cmd, t.args, { cwd: o.root, timeout: 20_000, maxBuffer: 2_000_000, env }, (e, out) => {
        try {
          resolve(
            JSON.parse(
              String(out || "")
                .trim()
                .split("\n")
                .filter(Boolean)
                .pop() ?? "",
            ),
          );
        } catch {
          resolve(null);
        }
      }),
    );
}

/**
 * Reads the setting "Ask before a call started from the command line starts listening" (default on). Anything unreadable counts as ON.
 * o.run(): Promise of the settings state JSON ({values}) from src/settings-edit-cli.ts read.
 */
async function askBeforeCliStart(o) {
  try {
    const r = await o.run();
    return !(r && r.ok && r.values && r.values["privacy.askBeforeCliStart"] === false);
  } catch {
    return true;
  }
}

/** Interface language ("he" or "en") from the flat settings values; same rule as resolveUiLanguage in settings.ts. */
function uiLanguageOf(values) {
  const v = values || {};
  if (v["ui.language"] === "en" || v["ui.language"] === "he") return v["ui.language"];
  return autoLanguage(v["stt.language"]);
}

/** Poll until pred() is true or ms passed. Resolves true when pred became true. */
function waitUntil(pred, ms, o = {}) {
  const st = o.setTimeout || setTimeout,
    now = o.now || Date.now,
    every = o.every || 250,
    end = now() + ms;
  return new Promise((resolve) => {
    const tick = () => {
      if (pred()) return resolve(true);
      if (now() >= end) return resolve(false);
      st(tick, every);
    };
    tick();
  });
}

/** Quit Wingman. With a call running it asks first (Keep is the default), then stops the call so it is saved and summarized, and quits when it is done. */
async function requestQuit(o) {
  if (!o.isRunning()) {
    o.quit();
    return "quit";
  }
  const x = o.text || {}; // texts in the interface language (tray/menu-text.cjs); English when not given
  const r = await o.dialog.showMessageBox({
    type: "warning",
    buttons: [x.keep || "Keep the call running", x.stop || "Stop the call and quit"],
    defaultId: 0,
    cancelId: 0,
    message: x.message || "A call is running.",
    detail: x.detail || "Quitting stops the call first: it is saved and the summary is written (up to 20 seconds), then Wingman closes.",
  });
  if (!r || r.response !== 1) return "kept";
  if (o.onStopping) o.onStopping(); // from here a new call must not start: the app is on its way out
  o.stop();
  await o.whenStopped();
  o.quit();
  return "quit";
}

module.exports = {
  confirmCliStart,
  confirmCliConsent,
  confirmCliStopDelete,
  askBeforeCliStart,
  settingsReader,
  uiLanguageOf,
  updatesAllowed,
  CLI_CONFIRM_MS,
  planMenu,
  PHASE_EDGES,
  canMove,
  KEYS,
  RECAP_KEY,
  OVERLAY_KEYS,
  createStartKey,
  confirmStopDelete,
  waitUntil,
  requestQuit,
  writeSilentWav,
  menuKey,
  hideState,
  PREFIX,
  initialState,
  parseStatus,
  logStatus,
  reduce,
  notifications,
  view,
  cleanText,
  briefFrom,
  writeBrief,
  briefReady,
  readBrief,
  clearBrief,
  doctorVerdict,
  doctorSummary,
  tail,
  mmss,
};
