"use strict";
// Home: start or plan a call, run the live call, and see what is waiting. Shares helpers with app.js (classic scripts: $, h, state, api).
// Main sends call state through api.onCallState (boot.js -> onCallState below); this file never keeps its own copy of the call, only state.call.
// The page only asks the main process for fixed commands (start, start listening, quiet, note, stop). All call text goes in via textContent.

//
// Two columns and one state:
//   state (app.js)   shared by all pages: state.call is the last call state that the main process pushed, state.view the open page, state.gen its number
//   H (below)        what only Home needs
//   #call-col        during a call the live panel, after it the "call ended" card. updateCallPanel rebuilds it only when the phase changes;
//                    between that patchLive changes texts in place, so a note being typed is never lost
//   #side-col        during a call: newest card, "So far", what Wingman knows, the conversation
//   #ready-slot      with no call: Start and readiness, and beside them (below them in a narrow window) the meetings. renderSide draws this one and #side-col
//
// The way of a click on Start: startFlow -> savePlanFirst (an open editor) -> showStartGate (the last readiness check failed) -> reviewBeforeStart
// (what Wingman knows) -> api. From then on everything comes back as pushes: onCallState -> renderCallSlot, updateCallPanel, renderSide.
//
// The decisions without a page (may Start be pressed, the flow states, the texts of a problem) are in homelib.js. These files draw parts of Home:
// context.js (plan editor), knows.js, live.js, setup.js, setupwizard.js, prestart.js, after.js, past.js, mode.js.
const HL = window.WingmanHome;
// Home view state. panelKey/sideKey are "what was drawn last": a re-render happens only when they change, so typing is never wiped.
// (H.timer and H.fullAt are not read anywhere.)
const H = {
  attach: null,
  panelKey: "",
  timer: null,
  plans: [],
  editId: "",
  editing: false,
  planOpen: false,
  draft: null,
  base: null, // the values the open meeting form started with
  unsaved: null, // { id, draft } while the form differs from them (context.js)
  dismissed: "",
  check: HL.CHECK_IDLE, // the readiness check: {status: idle|running, kind: quick|full, token}. Only the current token's answer is used.
  editor: HL.EDITOR_CLOSED, // the plan editor: {status: closed|loading|open, id, token}; an answer for an older token is dropped
  localDoctor: null, // the newest result this page got itself, kept when a call-state push brings an older one
  start: HL.START_IDLE, // the Start flow: {status: idle|saving|gate|reviewing|starting, planId}
  tickBound: false,
  lastHealth: "",
  showConv: false,
  keys: null,
  ai: null,
  recent: [],
  moreOpen: false,
  pastOpen: false, // the folded list of past meetings
  prepared: null,
  prepNote: "",
  knows: undefined, // the live "What Wingman knows" model: undefined = not asked yet, null = nothing to show
  kai: "ok", // the engine's AI state for the notes: ok | paused | offline
  knowsView: "folded", // the live knowledge panel: folded | read | edit
  kPending: null, // a newer model that arrived while a line was being edited (shown when the edit ends)
  compose: "note",
  autoChecked: false,
  quickAt: 0,
  fullAt: 0,
  stopAt: 0,
  stopSent: false, // Stop was sent for this call
  quietBusy: false, // the quiet switch is waiting for the main process
};
const isRunning = () => !!(state.call && state.call.running);
const phaseOf = () => (state.call ? state.call.phase : "idle");
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};
/** "3 min ago", for a time in ms. */
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? T("time.justNow") : m < 60 ? T("time.minAgo", { n: m }) : T("time.hAgo", { n: Math.round(m / 60) });
};
/** A length in ms as "1 h 20 min", at least "1 min". */
const hrs = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
};

/** Run a controller command; say plainly when it did not happen. True only when it did.
 *  failCode: the error to show when the app refuses. Without it the text is matched, which goes wrong when `what` holds a meeting title ("Network review"). */
async function act(fn, what, failCode) {
  let r;
  try {
    r = await fn();
  } catch (e) {
    showError(String((e && e.message) || what));
    return false;
  }
  if (r && r.cancelled) return false;
  if (r && r.ok === false) {
    showError(r.error === "preview" ? "preview" : failCode || `${what} did not work right now.`);
    return false;
  }
  return true;
}

/* ---------- header: call chip + live state ---------- */
/** Handler for every controller state push (from boot.js). Redraws the header chip and, on Home, patches or rebuilds the panels. */
function onCallState(s) {
  const was = state.call && state.call.running;
  // A result this page got itself can be newer than the one in a push that was sent a moment before it.
  if (H.localDoctor && (!s.doctor || s.doctor.at < H.localDoctor.at)) s.doctor = H.localDoctor;
  state.call = s;
  if (!!was !== !!s.running) {
    if (s.running) closePrestart(); // a call started (here or from the tray): a review for the next start is out of date
    H.stopSent = false; // a new call, or the end of this one
    H.quietBusy = false;
    H.showConv = false; // the live conversation is hidden again at the start of every call
    H.knows = undefined; // and what Wingman knows is asked for again
    H.kai = "ok";
    H.kPending = null;
    H.knowsView = "folded";
  }
  H.stopAt = s.running && s.phase === "stopping" ? H.stopAt || Date.now() : 0;
  if (was && !s.running)
    loadList().then(() => {
      if (state.view === "home") renderSide();
    });
  renderCallSlot();
  if (state.view === "home") {
    updateCallPanel();
    const k = `${!!s.doctorRunning}|${s.doctor ? s.doctor.at : 0}|${s.plansKey || ""}|${!!s.running}`;
    if (k !== H.sideKey) {
      const first = H.sideKey === undefined;
      H.sideKey = k;
      // The prepared meetings changed (saved here, by the CLI, used by a call or expired): read them again, then redraw (not while a form field has focus).
      if (!first && !document.querySelector("#main form :focus"))
        api
          .plansList()
          .then((l) => {
            H.plans = l;
            if (state.view === "home") renderSide();
          })
          .catch(() => renderSide());
    }
  }
}
/** Header chip while a call runs (clock, colour by health). Click goes to Home. */
function renderCallSlot() {
  const slot = $("call-slot");
  slot.textContent = "";
  document.documentElement.toggleAttribute("data-call", isRunning()); // the window keeps its call look while a call runs (look.css)
  if (!isRunning()) return;
  const s = state.call,
    ph = s.phase;
  const label = ph === "live" ? chipClock(s) : ph === "waiting" ? T("call.waiting") : ph === "stopping" ? T("call.saving") : T("call.starting");
  const bad = Object.values(s.health || {}).some((x) => x.level === "red");
  slot.append(
    h(
      "button",
      {
        type: "button",
        id: "call-chip",
        class: "chip go " + (ph === "live" ? (bad ? "bad" : "good") : "warn"),
        onclick: () => {
          if (state.view !== "home") viewHome();
          else window.scrollTo({ top: 0 });
        },
        "aria-label": T("call.chipAria", { label }),
        title: T("call.chipTitle"),
      },
      h("span", { class: "dot pulse" }),
      h("span", { class: "ctr" }, label),
      ico("chevron"),
    ),
  );
}
const chipClock = (s) => T(s.practice ? "call.practiceClock" : "call.clock", { time: clock(Date.now() - s.liveAt) });
/** One 1 s interval for the whole page (set up once): clocks, the ask countdown and the stop timer. Updates text in place, no re-render. */
function ensureTick() {
  if (H.tickBound) return;
  H.tickBound = true;
  setInterval(() => {
    if (!isRunning()) return;
    const c = $("call-chip");
    if (c) {
      const t = c.querySelector(".ctr"),
        s = state.call;
      if (t && s.phase === "live") t.textContent = chipClock(s);
    }
    const big = $("big-timer");
    if (big && state.call.phase === "live") big.textContent = clock(Date.now() - state.call.liveAt);
    const w = $("wait-timer");
    if (w) w.textContent = clock(Date.now() - state.call.startedAt);
    if (state.call.askArmed) patchAsk(state.call);
    const se = $("stop-elapsed");
    if (se && H.stopAt) se.textContent = Math.round((Date.now() - H.stopAt) / 1000) + " s";
  }, 1000);
}

/* ---------- Home view ---------- */
/** Draw Home. focus "plan" opens the plan form. Loads brief, files, keys, settings and recent plans first; drops out if the user navigated away meanwhile. */
async function viewHome(focus) {
  closePopover(false);
  closeSheets();
  state.view = "home";
  const gen = ++state.gen; // a newer viewHome or any other view makes this one drop out after its awaits
  H.editor = HL.editorClose(H.editor); // an editor still loading from before is cancelled
  H.editId = "";
  H.editing = false;
  H.planOpen = false;
  H.draft = null;
  H.attach = null;
  setNav();
  busy();
  wizPreviewSet(focus); // screenshot aid: focus "setup-<name>" shows a fixed state of the first-run window (setupwizard.js)
  const main = $("main");
  main.textContent = "";
  const leftCol = h("div", { class: "hcol" }, h("div", { id: "call-col", class: "hcol" }), h("div", { id: "ready-slot" }));
  const sideCol = h("div", { id: "side-col", class: "hcol" });
  main.append(
    h("div", { class: "page-head" }, h("h1", {}, T("home.title")), h("span", { class: "grow" }), shortcutsBtn()),
    h("div", { class: "home" }, leftCol, sideCol),
  );
  H.panelKey = "";
  H.sideKey = undefined;
  ensureTick();
  const current = () => state.gen === gen && state.view === "home";
  if (!state.call) {
    let c = null;
    try {
      c = await api.callState();
    } catch {
      c = null;
    }
    if (!state.call) state.call = c; // a state pushed meanwhile is newer
  }
  const plans = await api.plansList().catch(() => []);
  if (!current()) return;
  H.plans = plans;
  H.keys = await api
    .keysStatus()
    .then((r) => (r && r.ok ? r : null))
    .catch(() => null);
  if (!current()) return;
  loadAiMode();
  loadSetup()
    .then(() => {
      if (state.view === "home" && !isRunning()) renderSide();
    })
    .catch(() => {});
  if (!current()) return;
  const recent = await api.recentPlans().catch(() => []);
  if (!current()) return;
  H.recent = recent;
  H.soundDue = api.soundDue ? await api.soundDue().catch(() => false) : false;
  if (!current()) return;
  H.news = api.newsGet ? await api.newsGet().catch(() => null) : null;
  if (!current()) return;
  renderCallSlot();
  updateCallPanel(true);
  renderSide();
  ready();
  const back = focus === "review" || focus === "edit" ? false : await restoreUnsaved(); // the text that was typed before a visit to another page
  if (!current()) return;
  if (back && focus !== "keys") {
    // the form has the focus already
  } else if (focus === "plan") {
    H.planOpen = true;
    H.editId = "";
    renderSide();
    const f = $("ctx-text") || $("plan-edit");
    if (f) {
      f.scrollIntoView({ block: "center" });
      f.focus({ preventScroll: true });
    }
  } else if (focus === "review" && H.plans.length) {
    startFlow({ planId: H.plans[0].id }); // screenshot aid: the review step of the first meeting
  } else if (focus === "keys") {
    openKeysSheet(); // screenshot aid and the "Add keys" link from the tray
  } else if (focus === "edit" && H.plans.length)
    openEditor(H.plans[0].id); // screenshot aid: the first meeting's editor
  else focusTop();
  autoCheck();
}

/** Redraw the right column (and the plan/readiness/start cards or the first-run window): the live conversation during a call, otherwise the waiting list. Keeps focus and unsaved plan text. */
function renderSide() {
  const side = $("side-col"),
    slot = $("ready-slot");
  if (!side) return;
  captureDraft();
  keepFocus(() => {
    side.textContent = "";
    slot.textContent = "";
    const homeEl = document.querySelector(".home");
    if (homeEl) homeEl.classList.toggle("idle", !isRunning());
    if (isRunning()) {
      const onKnows = (m, focusId, op) => {
        H.knows = m;
        if (op && m && m.source === "memory") sendKnowsEdit(op); // a real call: the engine learns the change (a preview or a saved model only changes the page)
        renderSide();
        const f = (focusId && document.getElementById(focusId)) || document.getElementById("knows-live-h");
        if (f) {
          if (f.tagName === "H2") f.setAttribute("tabindex", "-1");
          f.focus();
        }
      };
      // Glanceable order: the newest card, "So far", then What Wingman knows (folded; Show or Edit opens it), then the conversation.
      const onView = (v) => {
        H.knowsView = v;
        renderSide();
        const f = $("knows-live-" + (v === "folded" ? "show" : v === "edit" ? "done" : "edit"));
        if (f) f.focus();
      };
      // Two groups: one under the other, or side by side in a very wide window.
      side.append(
        h("div", { class: "hcol" }, latestCardPanel(), soFarCard(H.knows, H.kai)),
        h("div", { class: "hcol" }, knowsPanel(H.knows, { id: "knows-live", onChange: onKnows, ai: H.kai, view: H.knowsView, onView }), liveFeedPanel()),
      );
      if (H.knows === undefined) loadKnows();
      return;
    }
    // First run: the keys window (setupwizard.js) is all there is until it is finished or skipped.
    const wz = welcomeCard();
    if (wz) {
      slot.append(h("div", { class: "hcol seqcol" }, wz));
      return;
    }
    // Idle Home: Start (the one primary button) and the readiness line, and the meetings with what is waiting. Two columns when there is room for them.
    // In one column the order is the order below, so the Tab key follows what is on screen.
    const d0 = doc();
    const problems = !!d0 && !d0.ok && !checking(); // a failed readiness check goes first: its Fix it buttons are what the user needs
    slot.append(
      h(
        "div",
        { class: "hcol seqcol" },
        h("div", { id: "update-cards" }),
        ...(problems ? [readinessCard()] : []),
        h(
          "div",
          { class: "idlegrid" },
          idleCard(),
          h("div", { class: "hcol ig-meetings" }, editorCard(), meetingsCard(), waitingCard(), pastCard()),
          problems ? null : readinessCard(),
        ),
      ),
    );
    renderUpdateCards();
  });
}
/** Asks the main process for the live "What Wingman knows" model (the call memory; a fixture in previews). Later changes arrive by themselves with the live feed (knowsPush). */
function loadKnows() {
  H.knows = null; // set at once, so one request is made
  api
    .knowsGet("live", WingmanI18n.lang)
    .then((r) => {
      H.knows = r && r.ok ? r.model : null;
      sendReviewOps(H.knows);
      H.kai = r && r.ai ? r.ai : "ok";
      if (state.view === "home" && isRunning()) renderSide();
    })
    .catch(() => {
      H.knows = null;
    });
}
/** A new memory from the live feed ({ model, ver, ai }). Not drawn while the user is typing in the panel: it waits until the edit ends. */
function knowsPush(m) {
  if (!m || typeof m !== "object") return;
  if (m.ai) H.kai = m.ai === "paused" || m.ai === "offline" ? m.ai : "ok";
  if (m.model !== undefined && m.model !== null) {
    sendReviewOps(m.model);
    const editing =
      document.activeElement && document.activeElement.closest && document.activeElement.closest("#knows-live") && document.activeElement.tagName === "INPUT";
    if (editing) H.kPending = m.model;
    else {
      H.knows = m.model;
      H.kPending = null;
    }
  }
  if (state.view === "home" && isRunning() && !H.kPending) renderSide();
}
/** The edit ends (focus leaves the notes): show the newest memory that waited. */
document.addEventListener("focusout", () => {
  if (!H.kPending) return;
  setTimeout(() => {
    const a = document.activeElement;
    if (H.kPending && !(a && a.closest && a.closest("#knows-live") && a.tagName === "INPUT")) {
      H.knows = H.kPending;
      H.kPending = null;
      if (state.view === "home" && isRunning()) renderSide();
    }
  }, 0);
});
/** Sends one edit of the notes to the main process. A refusal is shown with a button, and the notes are asked for again so the page shows what the engine has. */
function sendKnowsEdit(op) {
  const edit = KN.toEdit(op);
  if (!edit) return;
  api
    .knowsEdit(edit)
    .then((r) => {
      if (r && r.ok) return;
      showError(r && r.error === "too many changes" ? "too many memory edits" : "memory edit failed", { retry: () => loadKnows() });
      loadKnows();
    })
    .catch(() => {
      showError("memory edit failed", { retry: () => loadKnows() });
      loadKnows();
    });
}
/** The effective AI mode for the Start card, read from the current settings (the same read the Settings page uses). */
function loadAiMode() {
  api
    .getSettings()
    .then((r) => {
      H.ai = r && r.ok ? HL.aiMode(r.items, T) : null;
      recordRead(r && r.ok ? r.items : []);
      if (state.view === "home" && !isRunning()) renderSide();
    })
    .catch(() => {
      H.ai = null;
    });
}

/* call column: rebuilt when the phase changes, patched in place while it stays the same (so a note being typed is never lost) */
/** Left column. Rebuilt only when the phase key changes; otherwise patchLive updates it in place. */
function updateCallPanel(force) {
  const col = $("call-col");
  if (!col) return;
  const s = state.call || { phase: "idle", health: {} };
  const running = isRunning();
  const after =
    !running && s.callId && s.callId !== H.dismissed ? (s.deleted ? "deleted" : s.deleteFailed && s.deleteFailed.length ? "undeleted" : "after") : "";
  const key = (running ? s.phase : "idle") + "|" + after + "|" + !!s.practice;
  if (force || key !== H.panelKey) {
    const wasRunning = H.panelKey && /^(starting|waiting|live|stopping)/.test(H.panelKey);
    H.panelKey = key;
    H.lastHealth = "";
    keepFocus(() => {
      col.textContent = "";
      if (running) col.append(livePanel(s));
      else {
        if (after) col.append(afterCard(s, after));
      } // with no call the Start card is drawn by renderSide
    });
    if (!force && wasRunning !== running) renderSide();
  }
  if (running) patchLive(s);
}

/* ---- no call: the Start card and what decides if Start is on ---- */
/** Shortcut keys: symbols on macOS (control, option), words elsewhere. The word stays as the tooltip. */
const IS_MAC = /Mac/i.test((typeof navigator !== "undefined" && (navigator.platform || navigator.userAgent)) || "");
const GLOBAL_MOD = IS_WIN ? ["Ctrl", "Alt", "Shift"] : ["Ctrl", "Opt"]; // the keys held for a global shortcut (shared/platform.cjs globalKey)
const kbdCombo = (key) =>
  h(
    "span",
    { class: "kbs" },
    [...GLOBAL_MOD, key].map((k, i) => [i ? " " : null, h("kbd", { title: HL.keyName(k) }, HL.keySym(k, IS_MAC))]),
  );
const shortcutsBtn = () =>
  h(
    "button",
    { type: "button", class: "btn ghost sm", id: "kb-open", title: T("home.shortcutsTitle"), onclick: () => openShortcuts() },
    ico("keyboard"),
    h("span", {}, T("home.shortcuts")),
  );
/** The last readiness check, or null before the first one. */
const doc = () => (state.call && state.call.doctor) || null;
/** Is a check running, here or started from the tray? */
const checking = () => !!(state.call && state.call.doctorRunning) || HL.checkRunning(H.check);
/** A start is under way: every Start button is off. */
const startHeld = () => HL.startBusy(H.start);
/** 1 Readiness check, 2 Start: which one needs the user now. */
function curStep() {
  const d = doc();
  return !d || !d.ok || checking() ? 1 : 2;
}
const seqCls = (n) => "seq" + (curStep() === n ? " cur" : "");
const stepHead = (n, id, title, why, ...rest) =>
  h(
    "div",
    { class: "rhead" },
    n ? h("span", { class: "stepn", "aria-hidden": "true" }, String(n)) : null,
    h("h2", { id }, title),
    why ? tip(why) : null,
    n && curStep() === n ? chip(T("step.next"), "warn") : null,
    ...rest,
  );

/** Can the person press Start now? Keys and the last readiness check decide (homelib startState). Checking never blocks. */
const startNow = () => HL.startState(checking() ? null : doc(), keysMissing(), WingmanI18n.lang);
/** The line under Start when it is disabled: the reason in plain words, the Fix it button, and (for a failed check only) a way to start anyway. */
function startWhy(ss, t) {
  if (!ss.disabled) return null;
  const code = ss.code || WingmanErrors.classify(ss.rawSource || ss.raw).code;
  const text = ss.raw ? T("start.why.check", { why: ss.raw }) : T(ss.why);
  return h(
    "div",
    { class: "startwhy", id: "start-why", role: "status" },
    ico("warning"),
    h("span", { class: "grow" }, text),
    fixControl(ss.code ? ss.code : code, {}) ||
      btn(T("gate.check"), { id: "gate-check", icon: "refresh", cls: "sm", disabled: checking(), onclick: () => runCheck(false) }),
    ss.raw ? h("button", { type: "button", class: "linkbtn", id: "gate-anyway", onclick: () => startFlow(t, true) }, T("gate.anyway")) : null,
  );
}

/** True once the person has at least one saved call. Until then the practice call sits next to Start. */
const firstCallDone = () => state.calls.length > 0;

/** The people of a meeting. Each name keeps its own direction, so Hebrew and English names stay in the order they were written. */
const whoNodes = (who) => HL.whoParts(who).map((p) => (p.name ? h("bdi", { lang: langOf(p.text) }, p.text) : p.text));

/** People of one language read in the direction of that language; a mixed list follows the window (null). */
const whoDir = (who) => (HEB.test(who) && /[A-Za-z]/.test(who) ? null : dirOf(who));

/** The Start card: one primary button (Start a call), the keys line when keys are missing, and the other ways to start folded below. */
function idleCard() {
  const now = Date.now();
  const ss = startNow();
  const quick = h(
    "button",
    {
      type: "button",
      class: "btn lg primary",
      id: "start-call",
      disabled: ss.disabled || startHeld(),
      "aria-describedby": ss.disabled ? "start-why" : null,
      onclick: () => startFlow({ noAi: false }),
    },
    ico("phone"),
    h("span", {}, T("home.quickCall")),
  );
  const noAi = btn(T("home.quickNoAi"), {
    icon: "play",
    cls: "",
    id: "start-noai",
    disabled: startHeld() || (ss.disabled && ss.code !== "key-anthropic"), // without the Anthropic key a call can still run without AI
    onclick: () => startFlow({ noAi: true }),
  });
  const target = HL.practiceTarget(H.plans, now);
  const prac = btn(HL.practiceLabel(target, T), {
    icon: "play",
    cls: "",
    id: "practice",
    onclick: () => act(() => api.practice(target ? { planId: target.id } : { quick: true }), T("home.practice")),
  });
  const missing = keysMissing();
  return h(
    "section",
    { class: "card-big startcard", "aria-labelledby": "start-h" },
    h("div", { class: "rhead" }, h("h2", { id: "start-h" }, T("home.start")), tip(T("home.startTip"))),
    h("p", { class: "briefnote faint" }, T("home.quickNote")),
    h("div", { class: "startrow" }, quick, firstCallDone() ? null : prac),
    // One readiness area: why Start is off (with Fix it), or the one-line AI status.
    h(
      "div",
      { id: "start-gate" },
      startWhy(ss, {}),
      !ss.disabled && missing.length
        ? h("div", { class: "keysline", id: "keys-line" }, btn(T("keys.add"), { id: "add-keys", icon: "key", onclick: () => openKeysSheet() }))
        : null,
    ),
    !ss.disabled && H.ai
      ? h(
          "p",
          { class: "aimode" + (H.ai.on ? "" : " off"), id: "ai-mode" },
          ico(H.ai.on ? "check" : "warning"),
          h("span", {}, H.ai.text, " "),
          h("button", { type: "button", class: "linkbtn", id: "ai-change", onclick: () => viewSettings() }, T("home.changeAi")),
        )
      : null,
    recordChoice("record-choice"),
    h(
      "details",
      { class: "moreways", id: "more-ways" },
      h("summary", {}, T("home.moreWays")),
      h(
        "div",
        { class: "startmore" },
        h("div", { class: "opt" }, noAi, h("p", {}, T("home.noAiNote"))),
        firstCallDone() ? h("div", { class: "opt" }, prac, h("p", {}, target ? T("home.practiceNoteWith") : T("home.practiceNote"))) : null,
      ),
      h("p", { class: "briefnote faint" }, T("home.listenHint1"), kbdCombo("A"), T("home.listenHint2")),
    ),
  );
}

/** The saved meetings: what comes next first, past ones folded at the end. */
function meetingsCard() {
  if (!MODE.loaded) modeLoad(() => MODE.custom.length && state.view === "home" && renderSide()); // the custom modes arrive once; the rows are drawn again when there are some
  const ss = startNow();
  const { rows } = HL.startPaths(H.plans, Date.now(), T, WingmanI18n.lang);
  const past = rows.filter((r) => r.past),
    coming = rows.filter((r) => !r.past);
  const row = (r) =>
    h(
      "li",
      { class: "pm" + (r.isNext ? " next" : ""), "data-id": r.id, id: r.isNext ? "next-meeting" : null },
      h(
        "div",
        { class: "pm-main" },
        h("b", { class: "pm-t", dir: dirOf(r.name), lang: langOf(r.name) }, rich(r.name)),
        r.isNext ? chip(T("home.nextTag"), "warn") : null,
        r.sub
          ? h("span", { class: "faint pm-s", dir: r.subIsWho ? whoDir(r.sub) : dirOf(r.sub), lang: langOf(r.sub) }, r.subIsWho ? whoNodes(r.sub) : rich(r.sub))
          : null,
      ),
      h(
        "div",
        { class: "pm-meta" },
        r.time ? chip(r.time, r.isNext ? "warn" : "info") : chip(T("home.noTime"), ""),
        // The mode of this meeting: Auto (Wingman decides during the call) or a locked kind. The call that starts from this meeting uses it.
        modePicker({
          id: "pm-mode-" + r.id,
          label: T("mode.forMeeting", { name: r.name }),
          compact: true,
          view: { kind: r.kind, kindLocked: !!r.kind },
          onPick: async (v) => {
            const x = await api.setPlanKind(r.id, v);
            if (x && x.ok) r.kind = v === "auto" ? "" : v;
            return x;
          },
        }),
        r.must ? chip(WingmanI18n.plural(WingmanI18n.lang, "home.mustChip", r.must), "") : null,
        r.files ? chip(WingmanI18n.plural(WingmanI18n.lang, "home.fileChip", r.files), "") : null,
        r.uses ? chip(WingmanI18n.plural(WingmanI18n.lang, "home.usedChip", r.uses), "") : null,
        r.pending ? chip(T("home.pendingChip"), "warn") : null,
        r.stale ? chip(T("home.staleChip"), "warn") : null,
      ),
      h(
        "div",
        { class: "pm-act" },
        btn(T("home.start"), {
          id: "pm-start-" + r.id,
          cls: "sm",
          aria: r.startLabel,
          disabled: ss.disabled || startHeld(),
          onclick: () => startFlow({ planId: r.id }),
        }),
        btn("", {
          id: "pm-edit-" + r.id,
          icon: "pencil",
          cls: "ghost sm icon",
          aria: T("home.editNamed", { name: r.name }),
          title: T("home.edit"),
          onclick: () => openEditor(r.id),
        }),
        btn("", {
          id: "pm-del-" + r.id,
          icon: "trash",
          cls: "ghost sm icon",
          aria: T("home.deleteNamed", { name: r.name }),
          title: T("home.delete"),
          onclick: () => deletePlan(r.id, r.name),
        }),
      ),
    );
  const list = (l) => h("ul", { class: "pmlist", "aria-labelledby": "pm-h" }, l.map(row));
  const fold = past.length
    ? h(
        "details",
        { class: "pastmeet", id: "past-meetings", open: H.pastOpen },
        h("summary", { id: "past-meetings-h" }, T("home.pastMeetings"), chip(String(past.length), "")),
        list(past),
      )
    : null;
  if (fold) fold.addEventListener("toggle", () => (H.pastOpen = fold.open));
  return h(
    "section",
    { class: "card-big meetings", "aria-labelledby": "pm-h" },
    h(
      "div",
      { class: "rhead" },
      h("h2", { id: "pm-h" }, T("home.meetings")),
      coming.length ? chip(String(coming.length), "") : null,
      tip(T("home.meetingsTip")),
      h("span", { class: "grow" }),
      btn(T("home.addContext"), { id: "plan-open", icon: "plan", onclick: () => openEditor("") }),
    ),
    coming.length ? list(coming) : h("p", { class: "briefnote faint", id: "pm-empty" }, T(past.length ? "home.noComing" : "home.noMeetings")),
    fold,
  );
}

/** Asks first (a native dialog in the main process), deletes the prepared meeting and moves the focus to a button that is still there. */
async function deletePlan(id, name) {
  let r;
  try {
    r = await api.deletePlan(id);
  } catch (e) {
    showError(String((e && e.message) || "delete"));
    return;
  }
  if (r && r.cancelled) return;
  if (!r || !r.ok) {
    showError(r && r.error === "preview" ? "preview" : "could not be deleted");
    return;
  }
  H.plans = await api.plansList().catch(() => H.plans.filter((m) => m.id !== id));
  if (H.editId === id) closeEditor(false);
  else renderSide();
  announce(T("home.deleted", { name }));
  const o = $("plan-open");
  if (o) o.focus();
}
/** Starting the meeting whose editor is open saves its unsaved edits first. True means go on; false means saving failed (error shown in the form) and the call must not start. */
async function savePlanFirst(planId) {
  const f = $("plan-form");
  if (!f || !planId || H.editId !== planId) return true;
  const plan = await saveFromForm(false);
  if (!plan) {
    const w = $("ctx-text");
    if (w) w.focus();
    fail(T("ctx.notSavedNoStart"));
    return false;
  }
  closeEditor(false);
  announce(T("ctx.savedFirst"));
  return true;
}
/** The last readiness check when it said NOT READY, else null. */
const blockedBy = () => HL.blockedBy(doc());
/** Puts the Start buttons in line with the Start flow state (they are also drawn from it by every redraw). */
const syncStartButtons = () => {
  const ss = startNow(); // a blocked Start stays off when the busy state ends
  for (const b of document.querySelectorAll("#start-call, #start-noai, #next-start, .pm-act .primary"))
    b.disabled = startHeld() || (ss.disabled && !(b.id === "start-noai" && ss.code === "key-anthropic"));
};
/** Moves the Start flow to the next status. A move that is not allowed is ignored. Returns whether it happened. */
function startTo(to, planId) {
  const n = HL.startNext(H.start, to, planId);
  if (!n) return false;
  H.start = n;
  syncStartButtons();
  return true;
}
/** Start. t: { planId?, noAi? }: no planId is a quick call (no Plan). Warns when the last readiness check failed (Start anyway is always there). Practice never goes through here.
 *  One start at a time: a second click while one is under way does nothing (H.start). */
async function startFlow(t, anyway) {
  if (!startTo("saving", t.planId || "")) return;
  H.reviewOps = null; // edits from an earlier, unfinished start must not reach this call
  const g = $("start-gate");
  if (g) g.textContent = "";
  try {
    if (!(await savePlanFirst(t.planId))) return;
    const d = anyway ? null : blockedBy();
    if (d) {
      if (startTo("gate")) showStartGate(d, t);
      return;
    }
    if (!(await oneScreenAsked())) return;
    if (t.planId && !t.reviewed) {
      startTo("reviewing");
      const rv = await reviewBeforeStart(t.planId);
      if (!rv.go) return;
      H.reviewOps = rv.ops;
      startTo("starting"); // from reviewing
    } else startTo("starting");
    if (REC.saving && !(await REC.saving)) return; // "save the sound" was just changed: this call must follow it (a failed save says so itself)
    if (isRunning()) return; // a call was started from the tray while the review was open
    const m = t.planId ? H.plans.find((x) => x.id === t.planId) : null;
    const what = t.planId ? T("home.startNamed", { name: m ? m.title || m.who || "" : "" }) : t.noAi ? T("home.quickNoAi") : T("home.quickCall");
    await act(() => (t.noAi ? api.startNoAi(t.planId) : api.start(t.planId)), what, checking() ? "check-running" : "call-start");
  } finally {
    if (H.start.status !== "gate") {
      H.start = HL.START_IDLE;
      syncStartButtons();
    }
  }
}
const ONE_SCREEN_KEY = "wingman.oneScreenAnswer"; // "hide" once the person chose to keep the answers off their only screen
/**
 * With one screen the answer window stays closed in a real call unless the person allows it. Without this question the first call would show no answers at all.
 * Asked before a real call until it is answered; Settings, Screens changes the answer later. Resolves to false when the person closed the question (no start).
 */
async function oneScreenAsked() {
  let s = null;
  try {
    if (localStorage.getItem(ONE_SCREEN_KEY)) return true;
    s = await api.setupStatus();
  } catch {
    return true; // not known: the call starts, and the call page says when there is no answer window
  }
  if (!s || !s.ok || !(s.displays < 2) || s.allowPrimary) return true;
  return (await askOneScreen()) !== "cancel";
}
/** Opens the question and saves the answer. Resolves to "show", "hide" or "cancel" (also when it could not be saved: the error is on the page). */
async function askOneScreen() {
  const a = await oneScreenSheet();
  if (a === "cancel") return a;
  const r = await api.setupSetOneScreen(a === "show").catch(() => null);
  if (!r || !r.ok) {
    showError(r && r.error === "preview" ? "preview" : "could not save");
    return "cancel";
  }
  rememberOneScreen(a);
  return a;
}
/** "hide" is remembered, so the question is not asked before every call. Settings, Screens calls this too. */
function rememberOneScreen(a) {
  try {
    if (a === "hide") localStorage.setItem(ONE_SCREEN_KEY, "hide");
    else localStorage.removeItem(ONE_SCREEN_KEY);
  } catch {
    /* asked again before the next call */
  }
}
/**
 * The review step: what Wingman knows about this meeting, before the call. Opens only when there is context (a prepared digest or saved text);
 * no context, or any problem reading it, goes straight to Start. Resolves to { go, ops }.
 */
async function reviewBeforeStart(planId) {
  let model = null;
  try {
    const r = await api.knowsGet("before", WingmanI18n.lang, planId);
    model = r && r.ok ? r.model : null;
  } catch {
    model = null;
  }
  if (!KN.hasContext(model)) return { go: true, ops: [] };
  // a recurring meeting (the same company or topic words as an earlier call, but no matching name): offer a short recap of that call. Never added by itself.
  let recap = null;
  try {
    const m = H.plans.find((x) => x.id === planId);
    if (m) recap = await api.pastRecap({ title: m.title, who: m.who, topic: m.topic, goal: m.goal });
  } catch {
    recap = null;
  }
  return prestartReview(model, { recap });
}
/** The edits made in the review step go to the call as soon as its notes exist (the ids are the ones the notes will get). A refusal is ignored: the line simply stays as the engine has it. */
function sendReviewOps(m) {
  if (!H.reviewOps || !H.reviewOps.length || !m || m.source !== "memory") return;
  const ops = H.reviewOps;
  H.reviewOps = null;
  // ids come from the digest; if the live line with that id has other text, the ids drifted: leave that line alone rather than change the wrong one
  const live = {};
  for (const list of Object.values(m.sections || {})) for (const x of list) live[x.id] = x.text;
  for (const o of ops) {
    if (o.was && live[o.id] != null && live[o.id] !== o.was) continue;
    const edit = KN.toEdit(o);
    if (edit) api.knowsEdit(edit).catch(() => {});
  }
}
/** Warning under Start when the last readiness check failed: run it again, or start anyway. */
function showStartGate(d, t) {
  const slot = $("start-gate") || $("main");
  slot.textContent = "";
  slot.append(
    h(
      "div",
      { class: "startgate", role: "alert" },
      h("div", { class: "sg-h" }, ico("warning"), h("b", {}, T("gate.title"))),
      h("p", { class: "sub" }, T("gate.sub")),
      issueList(d.failing.map((x) => ["bad", x])),
      h(
        "div",
        { class: "actions" },
        btn(T("gate.check"), { id: "gate-check", icon: "refresh", cls: "primary", disabled: checking(), onclick: () => runCheck(false) }),
        btn(T("gate.anyway"), { id: "gate-anyway", cls: "danger", onclick: () => startFlow(t, true) }),
        btn(T("gate.cancel"), {
          cls: "ghost",
          onclick: () => {
            slot.textContent = "";
            if (H.start.status === "gate") H.start = HL.START_IDLE;
          },
        }),
      ),
    ),
  );
  const c = $("gate-check");
  if (c) c.focus();
}

/** Banner after a call ended (saved / summary ready / problem) or was deleted. Dismiss is remembered by call id. */
function afterCard(s, kind) {
  const dismiss = btn("", {
    icon: "x",
    cls: "ghost sm icon",
    aria: T("after.dismiss"),
    title: T("after.dismiss"),
    onclick: () => {
      H.dismissed = s.callId;
      updateCallPanel(true);
    },
  });
  if (kind === "deleted")
    return h(
      "section",
      { class: "afterbar", role: "status" },
      ico("trash"),
      h("div", { class: "grow" }, h("b", {}, T("after.deleted")), T("after.deletedNote")),
      dismiss,
    );
  if (kind === "undeleted")
    return h(
      "section",
      { class: "afterbar", role: "alert" },
      ico("trash"),
      h("div", { class: "grow" }, h("b", {}, T("after.undeleted")), " ", T("after.undeletedNote")),
      btn(T("after.deleteAgain"), {
        cls: "danger sm",
        onclick: async () => {
          try {
            if (!(await api.deleteCall(s.callId))) return; // cancelled
          } catch (e) {
            fail(T("call.deleteFailed", { why: e.message }));
            return;
          }
          H.dismissed = s.callId;
          announce(T("call.deleted"));
          updateCallPanel(true);
        },
      }),
      dismiss,
    );
  const known = state.calls.some((c) => c.id === s.callId);
  const bad = !s.summaryOk && (!s.endedCleanly || s.summaryState === "failed");
  const go = (tab) => async () => {
    await loadList();
    openCall(s.callId, { tab });
  };
  return h(
    "section",
    { class: "afterbar" + (bad ? "" : " good"), role: "status" },
    ico(bad ? "warning" : "check"),
    h(
      "div",
      { class: "grow" },
      h("b", {}, s.summaryOk ? T("after.followReady") : s.endedCleanly ? T("after.saved") : T("after.problem")),
      " ",
      s.summaryOk
        ? T("after.followNote")
        : s.summarySkipped
          ? T("after.skipped")
          : s.summaryState === "background"
            ? T("after.summaryWriting")
            : s.summaryState === "failed"
              ? T("after.summaryFailed")
              : s.endedCleanly
                ? T("after.noSummary")
                : s.lastError
                  ? niceFix(s.lastError).slice(0, 120)
                  : T("after.check"),
    ),
    s.summaryOk
      ? btn(T("after.openSummary"), { id: "open-summary", cls: "positive", icon: "follow", onclick: go("followup") })
      : btn(known || s.endedCleanly ? T("after.openCall") : T("after.openCalls"), { id: "open-call", cls: "positive", onclick: go(undefined) }),
    dismiss,
  );
}

/* ---- live ---- */
/** The call card by phase (starting, waiting for consent, live, stopping). Built once per phase; patchLive fills in the changing parts by id. */
function livePanel(s) {
  const ph = s.phase;
  const wrap = h("section", { class: "card-big livecard", "aria-labelledby": "live-h", id: "livecard" });
  const head = h(
    "div",
    { class: "livehead" },
    h(
      "div",
      { class: "lh-title" },
      h("div", { class: "label", id: "live-h" }, s.practice ? T("live.practiceCall") : T("live.call")),
      h("div", { class: "phase", id: "phase" }),
    ),
    ph === "live"
      ? h(
          "div",
          { class: "timerbox" },
          h("span", { class: "hdot good", id: "health-dot", role: "img", "aria-label": T("live.statusGood"), title: T("live.statusGood") }),
          h("div", { class: "bigtime", id: "big-timer", "aria-label": T("live.callTime") }),
        )
      : chip(ph === "waiting" ? T("live.nothingSent") : ph === "stopping" ? T("call.saving") : T("call.starting"), ph === "waiting" ? "good" : "warn", {
          dot: true,
        }),
    // Stop is the only button here. A call is deleted afterwards, from Calls (it keeps its own confirmation).
    // It is there from the first moment: a call that cannot get going (no internet) must have a way out.
    // It stays in this top row, above everything that can appear during a call, so it never moves under the pointer.
    btn(ph === "stopping" ? T("live.stopping") : T("live.stop"), { id: "stop", icon: "stop", cls: "", onclick: () => stopCall() }),
  );
  wrap.append(head, h("div", { id: "off-banner" }), h("div", { id: "health-box" }));
  if (ph === "starting") wrap.append(h("p", { class: "sub" }, T("live.startingNote")));
  if (ph === "waiting") {
    wrap.append(
      h(
        "div",
        { class: "waitbox" },
        h("p", {}, T("live.waitingNote")),
        h(
          "button",
          {
            type: "button",
            id: "consent",
            class: "btn lg primary",
            onclick: (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              act(api.consent, T("live.startListening")).then((ok) => {
                if (!ok) b.disabled = false;
              });
            },
          },
          ico("check"),
          h("span", {}, T("live.startListening")),
        ),
        h("p", { class: "sub" }, kbdCombo("Return"), T("live.sameFromAnyApp"), h("span", { class: "ltr", id: "wait-timer" }, "00:00"), "."),
      ),
    );
  }
  if (ph === "live") {
    wrap.append(
      h(
        "div",
        { class: "liverow" },
        h(
          "button",
          {
            type: "button",
            id: "quiet",
            class: "switch",
            role: "switch",
            "aria-checked": "false",
            onclick: () => quietToggle(),
          },
          h("span", { class: "knob", "aria-hidden": "true" }),
          h("span", { class: "sl" }, T("live.quiet")),
          h("span", { class: "faint", id: "quiet-note" }),
        ),
        h("p", { class: "sub" }, T("live.quietNote")),
      ),
      ...(s.practice
        ? []
        : [
            h(
              "div",
              { class: "liverow" },
              h(
                "button",
                { type: "button", id: "record", class: "switch", role: "switch", "aria-checked": "false", onclick: () => recordToggle() },
                h("span", { class: "knob", "aria-hidden": "true" }),
                h("span", { class: "sl" }, T("live.record")),
                h("span", { class: "faint", id: "record-note" }),
              ),
              h("p", { class: "sub" }, T("live.recordNote")),
            ),
          ]),
      composerEl(s),
    );
  }
  if (ph === "stopping") {
    const sv = h("div", { class: "stopsteps", id: "saving" });
    fillStopSteps(sv, s);
    wrap.append(sv);
  }
  return wrap;
}
/** "Ask your past calls": a folded card on the idle Home. It searches the summaries and facts of finished calls on this Mac (no AI needed) and holds the opt-in lookup. */
function pastCard() {
  if (!state.calls.length) return null; // nothing to ask before the first call is saved
  return h(
    "details",
    { class: "card-big past-card", id: "past-card" },
    h("summary", { id: "past-card-h" }, T("past.title")),
    h("p", { class: "sub" }, T("past.sub")),
    pastPanel({ id: "past-idle" }),
  );
}
/** One input for the live call with two clear modes: a Note for the AI (background it keeps) or a question for Wingman (it answers in the answer window). The voice way to ask is armed by Ctrl+Opt+A or the button. */
function composerEl(s) {
  const input = h("input", { type: "text", id: "note-in", maxlength: "300", autocomplete: "off" });
  const go = h("button", { type: "button", class: "btn", id: "note-add" });
  const seg = h("div", { class: "seg composer-mode", role: "group", "aria-label": T("compose.mode") });
  const pastEl = pastPanel({ id: "past-live" });
  const noteRow = h("div", { class: "noterow" }, input, go);
  const sync = () => {
    const c = HL.composer(H.compose, T);
    input.placeholder = c.placeholder;
    input.setAttribute("aria-label", c.label);
    go.textContent = c.button;
    noteRow.hidden = H.compose === "past";
    pastEl.hidden = H.compose !== "past";
    for (const b of seg.children) b.setAttribute("aria-pressed", b.dataset.m === H.compose ? "true" : "false");
  };
  const send = async () => {
    const v = input.value.trim();
    if (!v) return;
    const c = HL.composer(H.compose, T);
    if (await act(() => (H.compose === "ask" ? api.ask(v) : api.note(v)), c.label)) {
      input.value = "";
      announce(c.sent);
    }
  };
  for (const [m, label, icon] of [
    ["note", T("compose.note.label"), "pencil"],
    ["ask", T("compose.ask.label"), "help"],
    ["past", T("compose.past.label"), "search"],
  ])
    seg.append(
      h(
        "button",
        {
          type: "button",
          "data-m": m,
          "data-fk": "mode-" + m,
          onclick: () => {
            H.compose = m;
            sync();
            (m === "past" ? $("past-live-in") : input).focus();
          },
        },
        ico(icon),
        label,
      ),
    );
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      send();
    }
  });
  go.addEventListener("click", send);
  sync();
  const voice = h(
    "button",
    { type: "button", class: "btn sm", id: "ask-voice", onclick: () => act(api.askWingman, T("compose.ask.label")) },
    ico("mic"),
    h("span", {}, T("compose.voice")),
  );
  return h(
    "div",
    { class: "composer" },
    h("div", { class: "composer-head" }, seg, h("span", { class: "grow" }), h("span", { class: "composer-tools" }, voice, tip(T("compose.tip"), true))),
    noteRow,
    pastEl,
    h("div", { id: "ask-status", class: "askstatus", role: "status" }),
    h(
      "p",
      { class: "sub" },
      h("span", { id: "note-count" }),
      h(
        "span",
        { class: "keyhint" },
        h("span", { class: "kh" }, kbdCombo("N"), h("span", {}, T("compose.keyNote"))),
        h("span", { class: "kh" }, kbdCombo("A"), h("span", {}, T("compose.keyAsk"))),
      ),
    ),
  );
}
/** What the stop is doing right now, and that the user can leave: the summary finishes in the background. */
function fillStopSteps(el, s) {
  const row = (x) =>
    h(
      "li",
      { class: x.state },
      x.state === "done" ? ico("check") : x.state === "now" ? h("span", { class: "dot pulse" }) : h("span", { class: "tick" }),
      x.label,
    );
  el.textContent = "";
  el.append(
    h("ul", {}, HL.stopSteps(s, T).map(row)),
    h(
      "p",
      { class: "sub" },
      T("stop.upTo"),
      h("span", { id: "stop-elapsed", class: "ltr" }, H.stopAt ? Math.round((Date.now() - H.stopAt) / 1000) + " s" : "0 s"),
      T("stop.leave"),
    ),
    h(
      "div",
      { class: "actions" },
      HL.canSkipSummary(s) ? btn(T("stop.skipSummary"), { id: "skip-summary", cls: "sm", onclick: () => act(api.skipSummary, T("stop.skipSummary")) }) : null,
      btn(T("stop.goCalls"), {
        id: "stop-leave",
        cls: "sm",
        onclick: () => {
          loadList()
            .then(() => viewInbox())
            .catch(() => showListError());
        },
      }),
    ),
  );
}
/** The "listening for your question" strip, with the seconds left from the real armed window (called on every state change and every second). */
function patchAsk(s) {
  const as = $("ask-status"),
    at = HL.askStatus(s, Date.now(), T);
  if (as && as.textContent !== at) {
    as.textContent = at;
    as.classList.toggle("on", !!at);
  }
}
/** Quiet switch. The new value comes from the call state, not from the button; one request at a time. */
async function quietToggle() {
  if (H.quietBusy) return;
  H.quietBusy = true;
  try {
    await act(() => api.quiet(!(state.call && state.call.quiet)), T("live.quiet"));
  } finally {
    H.quietBusy = false;
  }
}
/** Save the sound of this call, or stop saving it. The switch shows what the engine says, not what was pressed. */
async function recordToggle() {
  if (H.recordBusy) return;
  H.recordBusy = true;
  try {
    await act(() => api.record(!(state.call && state.call.recording)), T("live.record"));
  } finally {
    H.recordBusy = false;
  }
}
/** Stop. Sent once per call: a second click before the state says "stopping" does nothing. A refusal lets the person try again. */
async function stopCall() {
  if (H.stopSent) return;
  H.stopSent = true;
  const st = $("stop");
  if (st) st.disabled = true;
  if (!(await act(api.stop, T("live.stop")))) {
    H.stopSent = false;
    const b = $("stop");
    if (b && !(state.call && state.call.phase === "stopping")) b.disabled = false;
  }
}

/** A line the engine wrote before the call was live, in plain words: what happened and what to do. A line the errors table does not know stays as it is. */
function startProblem(raw) {
  const e = WingmanErrors.classify(/network problem/i.test(raw) ? "offline" : raw); // "stt error me deepgram: network problem (deepgram)"
  return e.code === "generic" || e.code === "llm-down"
    ? String(raw).slice(0, 160)
    : T(`err.${e.code}.what`) + " " + T(e.code === "offline" ? "live.startOffline" : `err.${e.code}.next`);
}
/** Update the live panel in place from call state: timers, quiet switch, note count, stop steps, client proposal, and the problem banner. */
function patchLive(s) {
  const ph = s.phase,
    now = Date.now();
  const phase = $("phase");
  if (phase) phase.textContent = T("live.phase." + (ph === "waiting" || ph === "live" || ph === "stopping" ? ph : "starting"));
  const big = $("big-timer");
  if (big) big.textContent = clock(now - s.liveAt);
  const wt = $("wait-timer");
  if (wt) wt.textContent = clock(now - s.startedAt);
  const q = $("quiet");
  if (q) {
    q.setAttribute("aria-checked", s.quiet ? "true" : "false");
    const n = $("quiet-note");
    if (n) n.textContent = s.quiet ? T("live.quietOn") : T("live.quietOff");
  }
  const rc = $("record");
  if (rc) {
    rc.setAttribute("aria-checked", s.recording ? "true" : "false");
    rc.disabled = !!s.recordingBroken;
    $("record-note").textContent = T(s.recordingBroken ? "live.recordBroken" : s.recording ? "live.recordOn" : "live.recordOff");
  }
  const nc = $("note-count");
  if (nc) nc.textContent = s.notes ? WingmanI18n.plural(WingmanI18n.lang, "live.notes", s.notes) : "";
  patchAsk(s);
  const av = $("ask-voice");
  if (av) av.disabled = !!s.askArmed;
  const st = $("stop");
  if (st) st.disabled = ph === "stopping";
  if (st) st.querySelector("span").textContent = ph === "stopping" ? T("live.stopping") : T("live.stop");
  const sv = $("saving");
  if (sv && ph === "stopping") {
    const k = `${s.stopPhase || ""}|${s.summaryState || ""}|${!!s.summaryOk}|${!!s.endedCleanly}|${!!s.summarySkipped}`;
    if (sv.dataset.k !== k) {
      sv.dataset.k = k;
      fillStopSteps(sv, s);
    }
  }
  // Problems ranked by impact. "Blind" faults (not hearing, mic dead, speech down, Wingman off) are one unmistakable banner; advisories stay small.
  const blind = [],
    adv = [];
  if (s.offReason) blind.push(T("live.offSelf", { why: s.offReason }));
  for (const hh of Object.values(s.health || {})) (hh.level === "red" ? blind : adv).push(hh.text);
  if (s.overlayDown) adv.push(s.overlayDown === "one-screen" ? T("live.oneScreen") : T("live.overlayClosed"));
  if (s.lastError && ph !== "live") adv.push(startProblem(s.lastError));
  // The small status dot next to the timer: red = a blind fault, amber = a notice, green = all good.
  const dot = $("health-dot");
  if (dot) {
    const lv = blind.length ? "bad" : adv.length ? "warn" : "good",
      tx = { bad: T("live.statusBad"), warn: T("live.statusWarn"), good: T("live.statusGood") }[lv];
    dot.className = "hdot " + lv;
    dot.title = tx;
    dot.setAttribute("aria-label", tx);
  }
  const hk = JSON.stringify([blind, adv]);
  if (hk !== H.lastHealth) {
    H.lastHealth = hk;
    const box = $("health-box");
    if (box) {
      box.textContent = "";
      if (blind.length)
        box.append(
          h(
            "div",
            { class: "blindbar", role: "alert" },
            ico("warning"),
            h(
              "div",
              {},
              h("div", { class: "bb-h" }, T("live.problemNow")),
              h(
                "ul",
                {},
                blind.map((t) => h("li", {}, t)),
              ),
              h("div", { class: "bb-s" }, T("live.problemNote")),
            ),
          ),
        );
      if (s.health && s.health["sys-silent"])
        box.append(btn(T("live.allowSystemAudio"), { id: "allow-system-audio", cls: "sm", onclick: () => api.setupOpenPrivacy("audio") }));
      if (adv.length)
        box.append(
          h(
            "ul",
            { class: "healthlist adv", "aria-label": T("live.notices") },
            adv.map((t) => h("li", { class: "warn" }, ico("warning"), h("span", {}, t))),
          ),
        );
    }
    if (blind.length) announce(T("live.announceProblem", { why: blind[0] }));
  }
}

/* ---------- Setup (first run) ---------- */
// Names of providers whose key is missing (status from keys:status; never the key itself).
const keysMissing = () =>
  H.keys
    ? Object.entries(H.keys.providers || {})
        .filter(([, v]) => v && v.source === "missing")
        .map(([k]) => ({ deepgram: "Deepgram", anthropic: "Anthropic" })[k] || k)
    : [];

/* ---------- Readiness check (doctor) ---------- */
const niceFix = (t) => HL.issueText(t, WingmanI18n.lang),
  keyRelated = HL.keyRelated; // doctor text says Settings → Keys and Wingman, not keys.env and the terminal
/** The one button under a readiness problem: from the errors table (keys, permissions, ...), or the Keys link for a key problem. */
function issueButton(x) {
  const raw = String(x.text || "") + " " + String(x.fix || "");
  let code = WingmanErrors.classify(raw).code;
  if (code === "generic" && keyRelated(x)) code = "key-deepgram"; // a key problem the table has no pattern for
  const f = WingmanErrors.fixOf(code);
  if (!f.action && !f.reason) return null;
  return h("div", { class: "fixrow" }, fixControl(code, {}));
}
/** One list style for readiness problems (card, Start warning). Only the status icon is red or amber; the words stay neutral. */
function issueList(list) {
  return h(
    "ul",
    { class: "issues2" },
    list.map(([lvl, x]) =>
      h(
        "li",
        { class: lvl },
        ico(lvl === "bad" ? "x" : "warning"),
        h("div", {}, h("div", {}, niceFix(x.text)), x.fix ? h("div", { class: "fix" }, T("ready.fix", { text: niceFix(x.fix) })) : null, issueButton(x)),
      ),
    ),
  );
}
/** Shown in place of the readiness line after an update, until the free microphone and system sound check passed or was put off. */
function soundCard() {
  const s = H.sound || {};
  const run = async () => {
    H.sound = { running: true };
    renderSide();
    announce(T("sound.running"));
    let r = null;
    try {
      await api.setupAskMic();
      r = await api.soundCheck();
    } catch {
      r = null;
    }
    const ok = !!(r && r.ran && r.ok);
    H.sound = ok ? null : { failed: true, result: r };
    if (ok) H.soundDue = false;
    announce(T(ok ? "sound.ok" : "sound.failed"));
    renderSide();
  };
  return h(
    "section",
    { class: "card-big ready", "aria-labelledby": "sound-h", id: "sound-card" },
    h("h2", { id: "sound-h" }, T("sound.title")),
    h("p", { class: "sub" }, T(s.running ? "sound.running" : s.failed ? "sound.failed" : "sound.text")),
    s.failed && s.result
      ? h(
          "ul",
          {},
          (s.result.failing || []).map((x) => h("li", {}, niceFix(x.text), x.fix ? " " + niceFix(x.fix) : "")),
        )
      : null,
    h(
      "div",
      { class: "btnrow" },
      btn(T("sound.check"), { id: "sound-check", cls: "primary", disabled: !!s.running, onclick: run }),
      s.failed ? btn(T("live.allowSystemAudio"), { cls: "sm", onclick: () => api.setupOpenPrivacy("audio") }) : null,
      btn(T("sound.later"), {
        cls: "sm ghost",
        disabled: !!s.running,
        onclick: async () => {
          await api.soundDismiss();
          H.soundDue = false;
          H.sound = null;
          renderSide();
        },
      }),
    ),
  );
}

function readinessCard() {
  if (H.soundDue) return soundCard();
  const d = doc(),
    running = checking();
  const quick = !!d && d.at === H.quickAt;
  const sec = h("section", { class: "card-big ready", "aria-labelledby": "ready-h", id: "ready-card" });
  if (d && d.ok && !d.warnings.length && !running) {
    // Everything works: one quiet line with a re-check button instead of a card.
    sec.classList.add("ready-small");
    sec.append(
      h(
        "div",
        { class: "ready-ok" },
        h("h2", { id: "ready-h", class: "sr" }, T("ready.title")),
        chip(T("ready.ready"), "good", { dot: true }),
        h("p", { class: "sub" }, T("ready.okLine", { when: ago(d.at) })),
        h("span", { class: "grow" }),
        h(
          "button",
          { type: "button", class: "btn sm ghost", id: "recheck", onclick: () => runCheck(false) },
          ico("refresh"),
          h("span", {}, quick ? T("ready.full") : T("ready.recheck")),
        ),
      ),
    );
    return sec;
  }
  const verdict = running
    ? chip(T("ready.checking"), "warn", { dot: true })
    : !d
      ? chip(T("ready.notChecked"), "")
      : d.ok
        ? chip(d.verdict === "READY" ? T("ready.ready") : T("ready.readyWarn"), "good", { dot: true })
        : chip(d.verdict === "BUSY" ? T("ready.busy") : T("ready.notReady"), d.verdict === "BUSY" ? "warn" : "bad", { dot: true });
  sec.append(
    stepHead(
      0,
      "ready-h",
      T("ready.title"),
      T("ready.tip"),
      verdict,
      h("span", { class: "grow" }),
      h(
        "button",
        { type: "button", class: "btn", id: "recheck", disabled: running, onclick: () => runCheck(false) },
        ico("refresh"),
        h("span", {}, running ? T("ready.checking") : !d ? T("ready.run") : quick ? T("ready.full") : T("ready.recheck")),
      ),
    ),
  );
  if (running) sec.append(h("p", { class: "sub" }, T("ready.testing")));
  else if (!d) sec.append(h("p", { class: "sub" }, T("ready.runHint")));
  else {
    sec.append(
      h(
        "p",
        { class: "sub" },
        T("ready.checked", { when: ago(d.at) }) +
          (quick ? T("ready.quickOnly") : "") +
          (d.ok ? (d.warnings.length ? T("ready.canCall") : quick ? "" : T("ready.allWorks")) : T("ready.fixFirst")),
      ),
    );
    const list = [...d.failing.map((x) => ["bad", x]), ...d.warnings.map((x) => ["warn", x])];
    if (list.length) sec.append(issueList(list));
    if (!d.ok && d.verdict !== "BUSY")
      sec.append(
        h(
          "p",
          { class: "sub" },
          T("ready.keysOn"),
          h("button", { type: "button", class: "linkbtn", id: "to-settings", onclick: () => viewSettings() }, T("ready.settingsPage")),
          ".",
        ),
      );
  }
  return sec;
}
/** Run the readiness check. offline = the free quick check (keys and settings only). Result lands in state.call.doctor. */
async function runCheck(offline) {
  const next = HL.checkBegin(H.check, offline === true ? "quick" : "full");
  if (!next) return; // a check is already running (a full one is never replaced)
  H.check = next;
  renderSide();
  if (!offline) announce(T("ready.announceChecking"));
  let r = null,
    failed = false;
  try {
    r = await api.runDoctor(offline === true);
  } catch (e) {
    failed = true;
  }
  const end = HL.checkEnd(H.check, next.token);
  if (!end.accept) return; // replaced by a newer check: its answer is the one that counts
  H.check = end.state;
  if (failed && !offline) showError(T("ready.didNotFinish"), { retry: () => runCheck(false) });
  if (r && state.call) {
    H.localDoctor = r;
    state.call.doctor = r;
    if (offline) H.quickAt = r.at;
    else H.fullAt = r.at;
  }
  if (state.view === "home") renderSide();
  if (r && !offline) announce(r.ok ? T("ready.announceReady") : T("ready.announceNot", { why: r.failing[0] ? niceFix(r.failing[0].text) : r.verdict }));
}
/** At launch, when no recent result exists, run the free offline check (no audio, no network, no cost). */
function autoCheck() {
  if (H.autoChecked || isRunning() || keysMissing().length) return;
  H.autoChecked = true;
  const d = doc();
  if (checking() || (d && Date.now() - d.at < 6 * 3600 * 1000)) return;
  runCheck(true);
}

/* ---------- Waiting for you ---------- */
/** Up to five saved calls with cards to rate or a summary to send. */
function waitingCard() {
  const todo = HL.waitingCalls(state.calls, Date.now(), pendingOf);
  const sec = h("section", { class: "card-big waiting", "aria-labelledby": "wait-h", id: "waiting" });
  sec.append(
    h(
      "div",
      { class: "rhead" },
      h("h2", { id: "wait-h" }, ico("inbox"), T("wait.title")),
      tip(T("wait.tip")),
      h("span", { class: "grow" }),
      btn(T("wait.all"), {
        cls: "ghost sm",
        onclick: () => {
          loadList()
            .then(() => viewInbox())
            .catch(() => showListError());
        },
      }),
    ),
  );
  if (!todo.rows.length) {
    sec.append(h("p", { class: "sub" }, state.calls.length ? T("wait.caughtUp") : T("wait.first")));
    return sec;
  }
  if (todo.rows.some((c) => pendingOf(c) > 0)) sec.append(h("p", { class: "sub rate-benefit", id: "rate-benefit" }, T("wait.benefit")));
  sec.append(
    h(
      "ul",
      { class: "waitlist" },
      todo.rows.map((c) => {
        const p = pendingOf(c),
          go = (o) => openCall(c.id, o);
        const tab = c.mode === "live" && p ? "rate" : c.hasSummary ? "followup" : "rate";
        return h(
          "li",
          {
            class: "wl go",
            onclick: (e) => {
              if (!e.target.closest("button")) go({ tab, filter: tab === "rate" ? "unrated" : undefined });
            },
          },
          h(
            "button",
            { type: "button", class: "rowlink", onclick: () => go({ tab, filter: tab === "rate" ? "unrated" : undefined }) },
            dayLabel(c.startedAt),
            h("span", { class: "tm" }, tm(c.startedAt)),
            h("span", { class: "tm" }, mins(c.durationMs)),
          ),
          h(
            "span",
            { class: "wait" },
            p
              ? linkChip(
                  [h("span", { class: "ctr" }, p), T("wait.toRate")],
                  "warn",
                  () => go({ tab: "rate", filter: "unrated" }),
                  T("wait.toRateAria", { n: p }),
                )
              : null,
            c.hasSummary ? linkChip(T("wait.followReady"), "info", () => go({ tab: "followup" }), T("wait.followAria")) : null,
          ),
        );
      }),
    ),
  );
  if (todo.more > 0) sec.append(h("p", { class: "sub" }, T("wait.more", { n: todo.more })));
  return sec;
}

/* ---------- Shortcuts and card types (one place for every key) ---------- */
// The same keys as in tray/lib.cjs (KEYS) and overlay/window.cjs (DEFAULT_HOTKEYS). Global keys work from any app during a call.
const shortcuts = () => [
  [
    T("kb.g.call"),
    [
      [[...GLOBAL_MOD, "A"], T("kb.ask")],
      [[...GLOBAL_MOD, "N"], T("kb.note")],
      [[...GLOBAL_MOD, "Return"], T("kb.consent")],
      [[...GLOBAL_MOD, "C"], T("kb.clear")],
      [[...GLOBAL_MOD, "P"], T("kb.pause")],
      [[...GLOBAL_MOD, "B"], T("kb.hide")],
      [[...GLOBAL_MOD, "R"], T("kb.rewind")],
      [[...GLOBAL_MOD, "K"], T("kb.copy")],
      [[...GLOBAL_MOD, "1…3"], T("kb.copyN")],
      [[...GLOBAL_MOD, "L"], T("kb.checklist")],
    ],
  ],
  [
    T("kb.g.review"),
    [
      [["Y"], T("kb.useful")],
      [["N"], T("kb.notUseful")],
      [["U"], T("kb.clearMark")],
      [["J", "K"], T("kb.nextPrev")],
      [["1", "…", "5"], T("kb.tab")],
      [["/"], T("kb.search")],
      [["Esc"], T("kb.back")],
      [["?"], T("kb.list")],
    ],
  ],
];
function openShortcuts(where) {
  closeShortcuts();
  const opener = document.activeElement;
  const keys = (ks) =>
    h(
      "span",
      { class: "kbs" },
      ks.map((k, i) => [i ? " " : null, h("kbd", { title: HL.keyName(k) }, HL.keySym(k, IS_MAC))]),
    );
  const groups = shortcuts().map(([title, rows]) =>
    h(
      "section",
      { class: "kb-g" },
      h("h3", {}, title),
      h(
        "dl",
        {},
        rows.map(([ks, what]) => [h("dt", {}, keys(ks)), h("dd", {}, what)]),
      ),
    ),
  );
  const types = h(
    "section",
    { class: "kb-g", id: "kb-types" },
    h("h3", {}, T("kb.cardTypes")),
    h(
      "ul",
      { class: "kb-types" },
      Object.keys(BADGE)
        .filter((k) => k !== "calc")
        .concat("calc")
        .map((k) => h("li", {}, badgeChip(k), h("span", {}, BADGE[k][2]))),
    ),
  );
  const panel = h(
    "div",
    { class: "sheet kb-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "kb-h", tabindex: "-1" },
    h(
      "div",
      { class: "sheet-head" },
      h("h2", { id: "kb-h" }, T("home.shortcuts")),
      h("button", { type: "button", class: "btn ghost sm icon", id: "kb-close", "aria-label": T("kb.close"), onclick: () => closeShortcuts(true) }, ico("x")),
    ),
    ...groups,
    h("p", { class: "sub" }, T("kb.changeKeys")),
    types,
  );
  const ov = h("div", { class: "sheet-ov", id: "kb-sheet" }, panel);
  ov._opener = opener;
  ov.addEventListener("pointerdown", (e) => {
    if (e.target === ov) closeShortcuts(true);
  });
  ov.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeShortcuts(true);
      return;
    }
    if (e.key === "Tab") {
      const els = [...panel.querySelectorAll("button")];
      const first = els[0],
        last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  $("pop-slot").append(ov);
  if (where === "types") {
    const t = $("kb-types");
    if (t) {
      t.scrollIntoView({ block: "center" });
      t.setAttribute("tabindex", "-1");
      t.focus({ preventScroll: true });
      return;
    }
  }
  $("kb-close").focus();
}
function closeShortcuts(restore) {
  const s = $("kb-sheet");
  if (!s) return;
  const t = s._opener;
  s.remove();
  if (restore && t && document.contains(t)) t.focus();
}
