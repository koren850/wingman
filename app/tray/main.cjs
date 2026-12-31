// Wingman app: the menu bar (quick control) plus the Wingman window (home, calls, settings), one process, ONE call controller.
// The menu and the window both talk to tray/controller.cjs, which runs `src/call.ts` with WINGMAN_CONTROL=1 (stdin commands, @@wingman status lines).
// The only network use here is the update button (tray/updates.cjs); the only listener is the owner-only control socket for the CLI (tray/control-socket.cjs). Start: pnpm tray (menu bar only) or pnpm dashboard (menu bar + window).
// Snapshot mode (WINGMAN_DASHBOARD_SNAPSHOT): hidden window only, no Tray, no global shortcuts, no call is ever spawned.
// Boot check (--wingman-boot-check, run by the smoke mode): the whole startup, Tray and updater included, without network, keys, hotkeys or user data.
const {
  app,
  Tray,
  Menu,
  BrowserWindow,
  Notification,
  nativeImage,
  ipcMain,
  dialog,
  shell,
  globalShortcut,
  screen,
  clipboard,
  nativeTheme,
  systemPreferences,
  net,
} = require("electron");
app.setName("Wingman"); // menu bar app name, About box and notifications (the Dock name comes from .app/Wingman.app)
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const lib = require("./lib.cjs");
const { askClock } = require("../shared/ask.js");
const { createController } = require("./controller.cjs");
require("../shared/permissions.cjs").install(app); // no browser permission is ever granted to a window
const windowHost = require("../dashboard/window.cjs");
const callData = require("../dashboard/lib.cjs");
const { createControlServer } = require("./control-socket.cjs");
const { createPlanStore } = require("./plans.cjs");
const { createCaptureHost } = require("./capture-host.cjs");
const { createCaptureBridge } = require("./capture-bridge.cjs");
const { createUpdater, confirmStart, TICK_MS, TIMER_CHECK_MS } = require("./updates.cjs");
const upgrade = require("./upgrade.cjs");
const { closeUnfinished } = require("./unfinished-calls.cjs");
const { createKeepAwake } = require("./awake.cjs");
const { isPackaged } = require("../shared/bin.cjs");
const { tt } = require("./menu-text.cjs");
const { pt } = require("./prompt-text.js");

const ROOT = path.join(__dirname, "..");
const userPaths = require("../shared/paths.cjs");
const runningCall = require("../shared/running-call.cjs");
const { sweepAudio } = require("../shared/call-audio.cjs");
const { ensureUserData } = require("../shared/migrate.cjs");
const TRAY = require("../shared/platform.cjs").trayIcon(path.join(ROOT, "..", "brand")); // { file, template }: a tinted template image on macOS, the .ico on Windows
const ICON = TRAY.file;
const CALLS_DIR = userPaths.callsDir();
const LOGS = path.join(CALLS_DIR, "tray.log");
const BRIEFS_DIR = userPaths.briefsDir();
const SNAPSHOT = !!process.env.WINGMAN_DASHBOARD_SNAPSHOT;
const BOOT = process.argv.includes("--wingman-boot-check");
const DRY = SNAPSHOT || BOOT; // nothing outside this process is touched
const WANT_WINDOW = SNAPSHOT || process.argv.includes("--open-window") || process.env.WINGMAN_OPEN_WINDOW === "1";

let plans,
  tray,
  clock,
  promptWin,
  lastMenuKey = "",
  host,
  ctl,
  controlServer,
  captureHost, // records the microphone (and Windows system audio) in a hidden window: no ffmpeg needed
  updates, // the update button (never in snapshot mode)
  captureBridge, // serves it to the engine process
  allowQuit = false; // true once the user confirmed quitting (or no call runs): before-quit lets the quit through
let keepAwake = (_live) => {}; // replaced in whenReady (Windows)
let uiLanguage = () => "he"; // replaced in whenReady: the interface language (ui.language) for the menu

// Single-instance guard (not in snapshot mode, so snapshots can run beside a real app).
let gotLock = true;
// Hidden snapshots: no Dock icon at all (one is shown per Electron process otherwise).
if (SNAPSHOT && process.platform === "darwin") {
  try {
    app.setActivationPolicy("accessory");
    app.dock && app.dock.hide();
  } catch {
    /* no dock */
  }
}
if (process.platform === "win32") app.setAppUserModelId("com.wingman.app"); // the id of the installed shortcut (electron-builder.cjs appId): Windows shows no notification without it
if (!DRY) {
  app.dock && app.dock.hide(); // menu-bar first: in the Dock only while the window is open
  gotLock = app.requestSingleInstanceLock(); // a second launch hands over to the first one (second-instance below) and exits
  if (!gotLock) app.quit();
}

/** Silent macOS notification. `go` (openWindow arg) makes a click open the Wingman window there. Never throws. */
function notify(title, body, go) {
  try {
    if (DRY) return;
    const n = new Notification({ title, body, silent: true });
    if (go) n.on("click", () => openWindow(go));
    n.show();
  } catch {
    /* notifications off */
  }
}
const logLine = (s) => ctl && ctl.logLine(s);
const state = () => ctl.getState();

function openWindow(o) {
  updates && void updates.tick(); // asks GitHub at most once an hour
  return host && host.open(o);
}
/** Controller state changed: redraw the menu bar and push the new state to the window. */
function onChange() {
  keepAwake(state().phase === "live");
  refresh();
  host && host.push();
}

// Small input window for a quick note (global shortcut or menu). It is the only extra window; it takes focus because the user asked for it.
// Always on top and content-protected, so it stays visible over the call app but never shows in a screen share.
function ask() {
  if (promptWin) {
    promptWin.focus();
    return;
  }
  promptWin = new BrowserWindow({
    width: 460,
    height: 230,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    title: pt(uiLanguage(), "window"),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1D1710" : "#FEF7EC",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  promptWin.setContentProtection(true);
  promptWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  promptWin.webContents.on("will-navigate", (e) => e.preventDefault());
  promptWin.loadFile(path.join(__dirname, "prompt.html"), { query: { kind: "note", lang: uiLanguage() } });
  promptWin.on("closed", () => {
    promptWin = undefined;
  });
}
// IPC from prompt.js. Only the prompt window may call it. Only kind "note" is acted on (the "brief" form in prompt.html is not used by this file).
ipcMain.handle("prompt:submit", (e, kind, data) => {
  if (!promptWin || e.sender !== promptWin.webContents) throw new Error("denied");
  if (kind === "note" && data && typeof data.text === "string") ctl.note(data.text);
  promptWin && promptWin.close();
  return true;
});

// Global keys while a call runs. The answer window owns its own (lib.OVERLAY_KEYS, Catch me up among them); the menu-bar app never takes those.
// Ctrl+Opt+A = ask Wingman (the next sentence, within the answer window time, is a question for it).
const KEYS = lib.KEYS;
/** Registers the note and ask global keys. A key another app already owns just gets logged, not fatal. */
function registerKeys() {
  const bad = [];
  if (
    !globalShortcut.register(KEYS.note, () => {
      if (ctl.isRunning() && state().phase !== "stopping") ask();
    })
  )
    bad.push(KEYS.note);
  if (!globalShortcut.register(KEYS.ask, () => ctl.askWingman())) bad.push(KEYS.ask);
  if (!globalShortcut.register(KEYS.hide, () => ctl.setHideAll(!state().hideAll))) bad.push(KEYS.hide);
  if (bad.length) logLine(`could not register ${bad.join(", ")}`);
}

// The Start listening key exists only while a call is really waiting (the optional "Ask me before listening starts" setting is on).
const startKey = lib.createStartKey({
  globalShortcut,
  key: KEYS.consent,
  onPress: () => {
    if (state().phase === "waiting") ctl.consent();
  },
  log: logLine,
});
const confirmDelete = () => void lib.confirmStopDelete({ dialog, lang: uiLanguage(), stopDelete: () => ctl.stopDelete() }).catch(() => {});
// The app's quit state: "running" -> "confirmingQuit" (the dialog is open) -> "quitting" (the call is stopping, then the app exits).
// A second quit click is ignored outside "running"; no new call starts in "quitting" (the controller asks canStart); a quit that is
// cancelled or fails goes back to "running".
let appPhase = "running";
/** Quit with a confirmation when a call runs. */
function quitApp() {
  if (appPhase !== "running") return;
  appPhase = "confirmingQuit";
  lib
    .requestQuit({
      isRunning: () => ctl.isRunning(),
      dialog,
      stop: () => ctl.stop(),
      text: {
        keep: tt(uiLanguage(), "quitKeep"),
        stop: tt(uiLanguage(), "quitStop"),
        message: tt(uiLanguage(), "quitMessage"),
        detail: tt(uiLanguage(), "quitDetail"),
      },
      onStopping: () => {
        appPhase = "quitting";
      },
      quit: () => {
        allowQuit = true;
        appPhase = "quitting";
        app.quit();
        // If something cancels the quit (the system, another handler), the app is still here a moment later: allow quitting again.
        setTimeout(() => {
          allowQuit = false;
          appPhase = "running";
        }, 5000).unref();
      },
      whenStopped: () => lib.waitUntil(() => !ctl.isRunning(), 25_000),
    })
    .then((r) => {
      if (r === "kept") appPhase = "running";
    })
    .catch(() => {
      appPhase = "running";
    });
}

/** Redraws the tray title every tick, but rebuilds the menu only when what it shows changed. */
function refresh() {
  if (!tray) return;
  const s = state(),
    running = ctl.isRunning();
  startKey.sync(running && s.phase === "waiting");
  const v = lib.view(s, Date.now(), uiLanguage());
  const L = uiLanguage(); // menu language (ui.language); it is part of the menu key, so a change rebuilds the menu
  const t = (k, p) => tt(L, k, p);
  tray.setTitle(v.title, { fontType: "monospacedDigit" });
  tray.setToolTip(v.tooltip);
  // The status line holds a ticking m:ss timer; strip it so the key changes only on real changes.
  const up = updates && !running ? updates.state() : null; // no update while a call runs
  const key = L + lib.menuKey(s, running, Date.now()) + (up ? up.phase + up.version : "") + v.statusLine.replace(/\d+:\d\d/, "");
  if (key === lastMenuKey) return; // rebuilding an open menu every second would close it
  lastMenuKey = key;
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const items = [
    { label: t("open"), click: () => openWindow({ view: "home" }) },
    ...(up && up.phase !== "none"
      ? [
          {
            label: up.phase === "downloading" || up.phase === "installing" ? t("updating", { version: up.version }) : t("update", { version: up.version }),
            enabled: up.phase !== "downloading" && up.phase !== "installing",
            click: () => void updates.install(),
          },
        ]
      : []),
    { type: "separator" },
    { label: v.statusLine, enabled: false },
    ...v.healthLines.map((h) => ({ label: h, enabled: false })),
    { type: "separator" },
  ];
  if (!running) {
    // Two clear paths: a quick call (no Plan) or a chosen prepared meeting. Starting never picks a Plan by itself.
    let meetings = [];
    try {
      meetings = lib.planMenu(plans.list(), Date.now());
    } catch {
      /* the menu still works without the list */
    }
    const idle = !s.doctorRunning; // a call and the readiness check use the same mic: no start while it runs
    items.push({ label: t("quick"), enabled: idle, click: () => ctl.start({}) });
    items.push({
      label: t("prepared"),
      enabled: idle && meetings.length > 0 && !s.hideAll, // the list has names in it
      submenu:
        meetings.length && !s.hideAll
          ? meetings.map((m) => ({ label: m.label, click: () => ctl.start({ planId: m.planId }) }))
          : [{ label: t("noPrepared"), enabled: false }],
    });
    items.push({ label: t("prepare"), click: () => openWindow({ view: "home", focus: "plan" }) });
    items.push({ type: "separator" });
    items.push({ label: t("practice"), enabled: idle, click: () => ctl.practice() });
  } else {
    if (s.phase === "waiting") items.push({ label: t("startListening"), accelerator: KEYS.consent, registerAccelerator: false, click: () => ctl.consent() });
    const askLeft = s.askArmed ? askClock(s.askUntil, Date.now()) : null;
    items.push({
      label: s.askArmed ? t("askArmed") + (askLeft ? ` \u00b7 ${t("askLeft", { left: askLeft })}` : "\u2026") : t("ask"),
      accelerator: KEYS.ask,
      registerAccelerator: false,
      enabled: s.phase === "live",
      click: () => ctl.askWingman(),
    });
    items.push({
      label: t("recap"),
      accelerator: lib.RECAP_KEY,
      registerAccelerator: false,
      enabled: s.phase === "live",
      click: () => ctl.recap(),
    });
    items.push({
      label: t("note"),
      accelerator: KEYS.note,
      registerAccelerator: false,
      enabled: s.phase !== "stopping",
      click: () => ask(),
    });
    items.push({
      label: t("quiet"),
      type: "checkbox",
      checked: !!s.quiet,
      enabled: s.phase === "live",
      click: (mi) => ctl.setQuiet(mi.checked),
    });
    if (!s.practice)
      items.push({
        label: t("record"),
        type: "checkbox",
        checked: !!s.recording,
        enabled: s.phase === "live" && !s.recordingBroken,
        click: (mi) => ctl.setRecording(mi.checked),
      });
    items.push({ type: "separator" });
    items.push({ label: s.phase === "stopping" ? t("stopping") : t("stop"), enabled: s.phase !== "stopping", click: () => ctl.stop() });
    items.push({ type: "separator" });
    items.push({ label: t("stopDelete"), enabled: s.phase !== "stopping", click: () => confirmDelete() });
  }
  if (running || s.hideAll) {
    items.push({ type: "separator" });
    if (lib.hideState(s) === "failed") items.push({ label: t("nHideFailed"), enabled: false });
    items.push({
      label: t("hideAll"),
      type: "checkbox",
      checked: !!s.hideAll,
      accelerator: KEYS.hide,
      registerAccelerator: false,
      click: (mi) => ctl.setHideAll(mi.checked),
    });
  }
  items.push({ type: "separator" });
  items.push({
    label: s.doctorRunning ? t("checking") : t("doctor"),
    enabled: !s.doctorRunning && !running,
    click: () => {
      openWindow({ view: "home" });
      ctl.runDoctor();
    },
  });
  items.push({ label: t("log"), click: () => shell.openPath(LOGS) });
  items.push({ type: "separator" });
  items.push({ label: running ? t("quitRunning") : t("quit"), click: () => quitApp() });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

// A second launch (e.g. the .app clicked again) just brings up the window.
app.on("second-instance", () => {
  openWindow({ view: "home" });
});

// macOS: opening Wingman again from Applications or the Dock while it runs sends "activate", not a second launch.
app.on("activate", () => {
  if (host && !BrowserWindow.getAllWindows().some((w) => w.isVisible())) openWindow({ view: "home" });
});

/** Wingman cannot start: says why in a window of the system (there is no menu yet) and quits, so that opening it again is a new try. */
function startFailed(title, body) {
  if (DRY) console.error(`${title}: ${body}`);
  else dialog.showErrorBox(title, body);
  app.exit(1);
}

app
  .whenReady()
  .then(start)
  .catch((e) => {
    logLine("ERR start " + ((e && e.stack) || e));
    if (tray) return; // the menu is there: the app can be used, and the log has the rest
    startFailed("Wingman", tt(lib.uiLanguageOf({}), "notStarted", { why: String((e && e.message) || e).slice(0, 300) }));
  });

function start() {
  if (!gotLock) return;
  // Every process started from here resolves ui.language=auto from the same system language (shared/uilang.cjs).
  process.env.WINGMAN_SYSTEM_LOCALE ||= app.getPreferredSystemLanguages?.()[0] || app.getLocale?.() || "";
  if (!DRY) {
    // One-time copy of data from the old in-repo folders; the old folders stay (you can delete them). Never in snapshot mode.
    const mig = ensureUserData({
      log: (m) => {
        try {
          fs.mkdirSync(CALLS_DIR, { recursive: true, mode: 0o700 });
          fs.appendFileSync(LOGS, m + "\n", { mode: 0o600 });
        } catch {
          /* log only */
        }
      },
    });
    if (mig.status === "migrated" || mig.status === "failed")
      setTimeout(
        () => notify("Wingman", mig.status === "migrated" ? tt(uiLanguage(), "nMoved", { dir: userPaths.dataDir() }) : tt(uiLanguage(), "nMoveFailed")),
        1500,
      );
    try {
      fs.mkdirSync(CALLS_DIR, { recursive: true, mode: 0o700 });
      fs.accessSync(CALLS_DIR, fs.constants.W_OK);
    } catch (e) {
      const lang = lib.uiLanguageOf({}); // the settings are not read yet: the language of the system
      return startFailed(tt(lang, "noFolder"), tt(lang, "noFolderBody", { dir: CALLS_DIR, why: e.message }));
    }
  }
  plans = createPlanStore({ dir: BRIEFS_DIR, readOnly: DRY }); // snapshot mode never converts, sweeps or writes
  const settingsFile = process.env.WINGMAN_USER_SETTINGS || path.join(require("node:os").homedir(), ".config", "wingman", "settings.yaml");
  const marker = DRY ? null : upgrade.startMarker(userPaths.dataDir(), settingsFile, app.getVersion());
  // Interface language for the practice call: read from the settings in the background (at most every 5 s), the last known value is used now.
  let uiLang = marker && marker.used && !marker.languageKept ? "he" : lib.uiLanguageOf({}),
    uiLangAt = 0;
  const readSettings = lib.settingsReader({ execFile: require("node:child_process").execFile, root: ROOT });
  uiLanguage = () => {
    if (!DRY && Date.now() - uiLangAt > 5000) {
      uiLangAt = Date.now();
      readSettings().then((r) => {
        if (r && r.ok) uiLang = lib.uiLanguageOf(r.values);
      });
    }
    return uiLang;
  };
  // Audio capture inside the app (never in snapshot mode). The engine finds the bridge through WINGMAN_CAPTURE_ENDPOINT / _TOKEN (controller appEnv).
  if (!SNAPSHOT) {
    captureHost = createCaptureHost({
      BrowserWindow,
      session: require("electron").session,
      ipcMain,
      desktopCapturer: require("electron").desktopCapturer,
      systemPreferences,
      grantSession: require("../shared/permissions.cjs").grantSession,
      dir: path.join(__dirname, "capture"),
    });
    captureBridge = createCaptureBridge({ host: captureHost, log: logLine });
    if (!BOOT) captureBridge.listen().catch((e) => logLine("ERR capture bridge " + e.message)); // without it the engine falls back to ffmpeg
  }
  if (!DRY)
    keepAwake = createKeepAwake({
      powerSaveBlocker: require("electron").powerSaveBlocker,
      platform: process.platform,
      allowed: () => readSettings().then((r) => !(r && r.ok && r.values && r.values["system.caffeinate"] === false)),
    });
  ctl = createController({
    captureEnv: () => (captureBridge ? captureBridge.env() : {}),
    deleteCall: (id) => require("../shared/delete-call.cjs").deleteCall(CALLS_DIR, id),
    canStart: () => appPhase !== "quitting", // no new call while the app stops the call to quit
    uiLanguage,
    // Snapshot mode can never start anything: the spawn function itself refuses.
    spawn: DRY
      ? () => {
          throw new Error("snapshot mode never spawns a process");
        }
      : spawn,
    root: ROOT,
    plans,
    runningFile: DRY ? "" : runningCall.fileIn(userPaths.dataDir()),
    callEnded: (id) => {
      try {
        return !!JSON.parse(fs.readFileSync(path.join(CALLS_DIR, id, "call.json"), "utf8")).endedAt;
      } catch {
        return false;
      }
    },
    logPath: DRY ? "" : LOGS,
    version: app.getVersion(),
    tmpDir: app.getPath("temp"),
    notify: (t, b, kind, id) => notify(t, b, kind === "summary" ? { view: "call", id: id || ctl.getState().callId, tab: "followup" } : undefined),
    summaryStatus: (id) => {
      try {
        if (fs.existsSync(path.join(CALLS_DIR, id, "summary.json"))) return "ready";
        return callData.callSummaryPending(CALLS_DIR, id) ? "pending" : "failed";
      } catch {
        return "failed";
      }
    },
    onChange,
  });
  if (!SNAPSHOT) {
    const { execFile } = require("node:child_process");
    const readForUpdates = lib.settingsReader({ execFile, root: ROOT });
    const readProfile = lib.settingsReader({ execFile, root: ROOT, script: "src/profile-edit-cli.ts" });
    updates = createUpdater({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      packaged: isPackaged(ROOT),
      execPath: process.execPath,
      pid: process.pid,
      tmpDir: app.getPath("temp"),
      cacheDir: userPaths.updatesDir(), // a cache folder of the system: a download waits here for the click, also over a restart
      fetch: (url, o) => net.fetch(url, o), // Electron's own: it follows the system's proxy settings
      fs,
      execFile: require("node:util").promisify(execFile),
      spawn,
      enabled: () => readForUpdates().then((r) => lib.updatesAllowed(r)),
      // Can this version read the user's settings and profile? Only then is the new one asked the same before it replaces this one.
      readable: async () => !!(await readForUpdates())?.ok && !!(await readProfile())?.ok,
      busy: () => ctl.isRunning() || !!state().doctorRunning,
      inCall: () => ctl.isRunning(), // the readiness check at every start of the window must not stop the background download
      quit: () => quitApp(),
      openPage: (url) => void shell.openExternal(url),
      onChange: () => {
        refresh();
        host && host.pushUpdate();
      },
      log: logLine,
    });
  }
  host = windowHost.create({
    uiLanguage,
    updates,
    listMics: captureHost ? () => captureHost.devices() : undefined,
    app,
    BrowserWindow,
    ipcMain,
    dialog,
    screen,
    clipboard,
    nativeTheme,
    shell,
    systemPreferences,
    controller: ctl,
    plans,
    sound: DRY ? undefined : upgrade.soundCheck({ dataDir: userPaths.dataDir(), version: app.getVersion(), platform: process.platform }),
    news: DRY ? undefined : upgrade.whatsNew({ dataDir: userPaths.dataDir(), version: app.getVersion(), news: require("./whats-new.cjs") }),
  });
  ctl.refreshPlans();
  ctl.adopt(); // before the keys and the menu: Hide all must know about a call that an app before this one left running
  if (!DRY)
    upgrade
      .keepHebrew({ dataDir: userPaths.dataDir(), read: readSettings, write: host.setSetting })
      .catch((e) => logLine("ERR keeping the language " + e.message));
  uiLanguage();
  // Local control channel for the `wingman` CLI: owner-only Unix socket, fixed command list (tray/control-socket.cjs). Never in snapshot mode.
  if (!SNAPSHOT) {
    // A start from the command line and every stop-and-delete ask the user in a native window first (tray/lib.cjs); settings are read when asked, so a change applies at once.
    const askRun = lib.settingsReader({ execFile: require("node:child_process").execFile, root: ROOT });
    controlServer = createControlServer({
      controller: ctl,
      lib,
      plans,
      log: logLine,
      info: () => ({ pid: process.pid, version: app.getVersion() }),
      askCliStart: () => lib.askBeforeCliStart({ run: askRun }),
      confirm: {
        start: () => lib.confirmCliStart({ dialog, lang: uiLanguage() }),
        consent: () => lib.confirmCliConsent({ dialog, lang: uiLanguage() }),
        stopDelete: () => lib.confirmCliStopDelete({ dialog, lang: uiLanguage() }),
      },
    });
    if (!BOOT) controlServer.start().catch((e) => logLine("control socket not started: " + e.message));
  }
  if (!SNAPSHOT) {
    const img = fs.existsSync(ICON) ? nativeImage.createFromPath(ICON) : nativeImage.createEmpty();
    img.setTemplateImage(TRAY.template);
    tray = new Tray(img);
    if (img.isEmpty()) tray.setTitle("Wingman");
    if (process.platform === "win32") tray.on("click", () => openWindow({ view: "home" })); // Windows opens the menu on a right click only
    refresh();
  }
  if (tray && !BOOT) {
    registerKeys();
    // 1 s tick: updates the live timer, and picks up prepared meetings written, used or expired outside the app (e.g. by the CLI).
    clock = setInterval(() => {
      ctl.refreshPlans();
      refresh();
    }, 1000);
  }
  if (updates && !BOOT) {
    void updates.tick();
    // Wingman can stay open for days.
    setInterval(() => void updates.tick(TIMER_CHECK_MS), TICK_MS).unref();
  }
  if (WANT_WINDOW) host.open({ view: "home" });
  // Last: everything above ran. After a few seconds of running, an update that replaced this app may delete the old copy.
  if (!DRY)
    setTimeout(() => {
      confirmStart({ platform: process.platform, execPath: process.execPath, fs, log: logLine });
      if (updates) updates.settled();
    }, 5000);
  if (!DRY)
    setTimeout(() => {
      const cut = closeUnfinished(CALLS_DIR, state().callId);
      if (cut.length) logLine(`marked as cut off: ${cut.join(", ")}`);
    }, 5000);
  // Saved sound goes 30 days after the call unless it was kept, also when no call is started: soon after the start, then every 6 hours.
  if (!DRY) {
    const sweep = () => {
      const gone = sweepAudio(CALLS_DIR);
      if (gone.length) logLine(`saved sound past its date deleted: ${gone.join(", ")}`);
    };
    setTimeout(sweep, 5000);
    setInterval(sweep, 6 * 3600_000).unref();
  }
  if (BOOT) process.stdout.write("WINGMAN-BOOT ok\n", () => app.exit(0));
}
// @ts-expect-error Electron's typings leave out the event argument that this handler needs.
app.on("window-all-closed", (e) => {
  if (SNAPSHOT) app.quit();
  else e.preventDefault();
}); // closing a window must not quit the menu-bar app
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  controlServer && controlServer.stop();
  captureBridge && void captureBridge.close();
  captureHost && captureHost.destroy();
});
app.on("before-quit", (e) => {
  // Cmd+Q and the Dock menu quit without the menu item: while a call runs they get the same confirmation (and the call is stopped and saved first).
  if (!allowQuit && ctl && ctl.isRunning()) {
    e.preventDefault();
    quitApp();
    return;
  }
  clearInterval(clock);
  ctl && ctl.shutdown();
});
process.on("uncaughtException", (e) => {
  logLine("ERR tray " + ((e && e.stack) || e));
});
