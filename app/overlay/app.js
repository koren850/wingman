// Answer window renderer: reads the call's cards.jsonl rows, health bars and alerts through the preload bridge
// and draws them as cards (labels in Hebrew or English, see strings.js). Presentation only; the engine decides what is shown.
// UI language (setting ui.language, resolved by the engine side to "he" | "en"): the page learns it from ?lang= at load and from the config event. Labels live in strings.js.
let LANG = WingmanStrings.normLang(new URLSearchParams(location.search).get("lang"));
let UIDIR = WingmanStrings.dirOf(LANG); // direction of the window chrome; card content keeps its own per-line direction (isLatin)
const tr = (key, vars) => WingmanStrings.t(LANG, key, vars); // not named t: many functions below have a local t (a text span)
const cardsBox = document.getElementById("cards");
const healthBox = document.getElementById("health");
const emptyBox = document.getElementById("empty");
const cards = new Map(); // id -> element
const bars = new Map(); // health id -> {level, text}
let MAX = 4;
let LAYOUT = new URLSearchParams(location.search).get("layout") === "full" ? "full" : "focus"; // overlay.layout; ?layout= lets the first frame be right
let SHOW_OLDER = LAYOUT === "focus" ? 1 : 2; // older answers shown next to the hero: Focus keeps one, Full two
const FIT = new URLSearchParams(location.search).get("fit") === "1"; // the real window sizes itself to its content (see reportSize)
let folded = false,
  sizeRaf = 0,
  lastSize = 0,
  lastHero = "";
// The page's state, one value per machine. Nothing below reads these back from the DOM (classes, style.display); the DOM is drawn from them.
//   phase: starting | waiting | listening | ended (call.json, or the 4 s fallback)   paused: set by main (full state, see onPause)
//   sheet: none | rewind | recap | more | checklist (one sheet at a time, see setSheet)   callId: the call that main said pause belongs to
const ui = { phase: "starting", realPhase: false, paused: false, quiet: false, sheet: "none", callId: "", frame: false };
/** Channels that still count after the call ended. Everything else main sends late (cards.jsonl is read to its end) is dropped, so the ended screen stays clean. */
const AFTER_END_OK = new Set(["onConfig", "onReset", "onEnded", "onClear", "onPause", "onNote", "onCopied"]);
/** The one place the page subscribes to main: a late row for a finished call never reaches its handler. */
function onMain(name, fn) {
  window.wingman[name]((...a) => {
    if (ui.phase === "ended" && !AFTER_END_OK.has(name)) return;
    fn(...a);
  });
}
let liveAt = 0,
  pausedNew = 0,
  HK = { ask: "Control+Alt+A", pause: "Control+Alt+P" };

// Mixed Hebrew/English text: every Latin/number run (domains, emails, phones, prices, "API") is an isolated LTR island, so it never flips neighbours.
// Built with text nodes + <bdi> only (never innerHTML).
// Shared bidi tokenizer (dashboard/bidi.js) plus the overlay joins, see text.js.
function mixed(el, text) {
  // An English line reads left to right as a whole; inside Hebrew text it is an isolated island.
  if (el._dir0 === undefined) el._dir0 = el.getAttribute("dir");
  if (!el.childNodes.length) {
    if (WingmanText.isLatin(text)) el.dir = "ltr";
    else if (el._dir0) el.dir = el._dir0;
    else el.removeAttribute("dir");
  }
  if (WingmanText.isLatin(text) && el.dir !== "ltr") {
    const b = document.createElement("bdi");
    b.dir = "ltr";
    b.textContent = String(text);
    el.append(b);
    return el;
  }
  if (WingmanText.isLatin(text) && el.dir === "ltr") {
    el.append(document.createTextNode(String(text)));
    return el;
  } // a whole English line in an LTR box: one text node (no per-word pieces in a flex box)
  for (const seg of WingmanText.segments(String(text ?? ""))) {
    if (!seg.ltr) {
      el.append(document.createTextNode(seg.text));
      continue;
    }
    const b = document.createElement("bdi");
    b.dir = "ltr";
    b.textContent = seg.text;
    el.append(b);
  }
  return el;
}
const div = (cls, dir = UIDIR) => {
  const d = document.createElement("div");
  if (cls) d.className = cls;
  d.dir = dir;
  return d;
};
const span = (cls, text) => {
  const s = document.createElement("span");
  if (cls) s.className = cls;
  if (text != null) s.textContent = text;
  return s;
};
const IS_WIN = /Win/i.test(navigator.platform || ""); // Windows: the fixed keys need Shift too, and Alt is called Alt (shared/platform.cjs globalKey)
const MOD = IS_WIN ? "Control+Alt+Shift+" : "Control+Alt+";
const fmtKey = (a) =>
  String(a || "")
    .split("+")
    .map((p) => ({ Control: "Ctrl", Alt: IS_WIN ? "Alt" : "Opt", Option: "Opt", Command: "Cmd" })[p] || p)
    .join("+");

// ---- v2: hero card, WATCHING chips, idle view, Catch me up sheet (v2.js model, v2view.js drawing) ----
// Card controls go back on the "act" channel (rate / pin / dismiss events); Copy uses the existing copy channel.
const controls = WingmanV2.createControls(
  (kind, payload) => window.wingman.act && window.wingman.act(kind, payload),
  (text) => window.wingman.copy(text),
);
let lastFrame = null; // newest call frame row (kind, checklist): feeds the idle view before a view row arrives
// The key hints show for the first few cards of the app's life (the count is kept by main.cjs in overlay-state.json), then only a small "?" stays.
let shownBase = 0; // cards shown in earlier runs (config.cardsShown)
let shownRun = 0; // cards shown since this page loaded
const hintsHidden = () => shownBase + shownRun > WingmanV2.HINT_CARDS;
function cardShown() {
  const was = hintsHidden();
  shownRun++;
  if (window.wingman.shown) window.wingman.shown(1);
  if (!was && hintsHidden()) drawKeys();
}
const v2 = createV2View({
  tr,
  mixed,
  div,
  span,
  announce,
  controls,
  cardShown,
  paused: () => ui.paused,
  sheet: () => ui.sheet,
  setSheet: (name) => setSheet(name),
  uiDir: () => UIDIR,
  onChange: () => (emptyCheck(), drawNow(), refreshIdle(), heroChanged(), reportSize(), reportPlaces()),
});
// Look: theme (dark | light | auto) and text size (s | m | l). ?theme= and ?size= give the first frame; the config event (theme, textSize) changes them later.
const DARK_MQ = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
let THEME = "dark";
function applyLook(theme, size) {
  if (theme === "dark" || theme === "light" || theme === "auto") THEME = theme;
  const dark = THEME === "auto" ? !DARK_MQ || DARK_MQ.matches : THEME === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (["s", "m", "l"].includes(size)) for (const n of ["s", "m", "l"]) document.body.classList.toggle("size-" + n, n === size);
}
if (DARK_MQ && DARK_MQ.addEventListener) DARK_MQ.addEventListener("change", () => THEME === "auto" && applyLook());
{
  const q = new URLSearchParams(location.search);
  applyLook(q.get("theme"), q.get("size") || "m");
}

// ---- status word next to the dot: ended > paused > quiet > starting > listening ----
const stateEl = document.getElementById("state"),
  emptyT = document.getElementById("emptyT"),
  emptyS = document.getElementById("emptyS");
function refreshState() {
  const s =
    ui.phase === "ended"
      ? "ended"
      : ui.phase === "waiting"
        ? "waiting"
        : ui.paused
          ? "paused"
          : ui.quiet
            ? "quiet"
            : ui.phase === "starting"
              ? "starting"
              : "listening";
  for (const n of ["ended", "paused", "quiet", "starting", "waiting"]) document.body.classList.toggle(n, s === n);
  const key = (n, part) => "state." + n + (part ? "." + part : "");
  const T = [tr(key(s)), tr(key(s, "title")), s === "listening" || s === "ended" || s === "quiet" || s === "starting" ? tr(key(s, "sub")) : null];
  stateEl.textContent = T[0];
  emptyT.textContent = T[1];
  emptyS.replaceChildren();
  if (s === "paused") mixed(emptyS, tr("state.paused.sub", { key: fmtKey(HK.pause) }));
  else if (s === "waiting") mixed(emptyS, tr("state.waiting.sub", { key: fmtKey(MOD + "Return") }));
  else if (s === "listening" && liveAt) emptyS.textContent = T[2] + tr("state.listening.for", { time: elapsed(Date.now() - liveAt) });
  else emptyS.textContent = T[2];
  refreshIdle();
  emptyCheck();
}
/** Idle view in the empty state: what Wingman understands so far. The mascot only shows in the first-run states (starting, waiting; see overlay.css). */
function refreshIdle() {
  const shown = v2.drawIdle(ui.phase === "listening" && !ui.paused, lastFrame);
  emptyBox.classList.toggle("idle", shown);
}
const elapsed = (ms) => {
  const m = Math.floor(ms / 60000);
  return m < 1 ? tr("time.lessThanMinute") : m === 1 ? tr("time.oneMinute") : tr("time.minutes", { n: m });
};
let startTimer;
// First card or line = we are live, but only when call.json writes no phase (then a 4 s timer is the fallback too).
function listening() {
  if (ui.phase === "starting" && !ui.realPhase) {
    ui.phase = "listening";
    clearTimeout(startTimer);
    refreshState();
  }
}

// Fade the bottom of the card list only when it overflows (checked next frame, after layout).
function fadeCheck() {
  requestAnimationFrame(() => cardsBox.classList.toggle("fade", cardsBox.scrollHeight > cardsBox.clientHeight + 2));
}
function emptyCheck() {
  fadeCheck();
  emptyBox.style.display = (cards.size || v2.hasContent()) && !ui.paused && !ui.quiet && ui.phase !== "ended" ? "none" : "flex";
}
function clearCards() {
  for (const id of [...cards.keys()]) dropCard(id);
  emptyCheck();
}

/** Side cards, AI notes and captured details: what was taken from the call and stays beside the answers. */
function clearPanels() {
  for (const v of sides.values()) v.remove();
  sides.clear();
  notes.length = 0;
  noteList.replaceChildren();
  notesBox.style.display = "none";
  for (const n of caps.values()) n.remove();
  caps.clear();
  capBox.style.display = "none";
  updateMore();
}
/** The Clear key (and Escape): the answers, chips and panels leave the screen. Restore still brings the answers back. */
function clearScreen() {
  setSheet("none");
  v2.dismissAll();
  clearCards();
  clearPanels();
}

// ---- warnings: ONE red fault line (blind now) + ONE muted advisory line ----
const FIRST = ["health-disk", "health-disk-space", "health-sys-silent", "health-mic-device", "health-idle", "health-sleep"];
const cleanText = (id, text) => WingmanText.healthText(id, text, fmtKey(HK.ask), LANG);
function drawHealth() {
  healthBox.replaceChildren();
  const faults = [],
    advs = [];
  let warn; // the one amber warning Focus keeps: the most urgent
  for (const [id, h] of bars) {
    if (id === "health-quiet") continue; // shown as the status word
    if (id === "health-cost") continue; // cost alone changes nothing; the reduced-AI notice covers a cap
    const text = cleanText(id, h.text);
    if (h.level === "red") faults.push(text);
    else advs.push(text);
    if (h.level === "amber" && !/^health-(spend|minutes)$/.test(id)) {
      const rank = FIRST.indexOf(id);
      if (!warn || (rank >= 0 && rank < warn.rank)) warn = { text, rank: rank < 0 ? FIRST.length : rank };
    }
  }
  if (faults.length) {
    const el = div("fault");
    el.setAttribute("role", "alert");
    mixed(el, faults.join(" · "));
    healthBox.append(el);
  }
  if (advs.length) {
    const paused = bars.has("health-ai-paused") ? cleanText("health-ai-paused", bars.get("health-ai-paused").text) : "";
    const el = div(warn ? "adv warn" : "adv");
    if (paused) el.dataset.id = "health-ai-paused"; // why the AI stopped is readable in Focus too
    mixed(el, (warn ? warn.text : paused || advs[0]) + (advs.length > 1 ? `  (+${advs.length - 1})` : ""));
    healthBox.append(el);
  }
  drawHealthDot();
  fadeCheck();
}
// One small always-visible dot from the same bars: green ok, amber degraded, red not working. Tooltip = the first reason, one line.
const hdot = document.getElementById("hdot"),
  hlabel = document.getElementById("hlabel");
function drawHealthDot() {
  const level = WingmanText.healthLevel(bars);
  let reason = "";
  if (level !== "ok")
    for (const [id, h] of bars)
      if (h.level === level && id !== "health-quiet") {
        reason = cleanText(id, h.text);
        break;
      }
  const word = tr(level === "red" ? "dot.down" : level === "amber" ? "dot.degraded" : "dot.ok");
  const tip = reason ? `${word}: ${reason}` : word;
  hdot.className = level;
  hdot.title = tip;
  hdot.setAttribute("aria-label", tip);
  hlabel.textContent = level === "ok" ? "" : word;
}
function renderHealth(c) {
  if (c.id === "health-quiet") {
    ui.quiet = !c.clear;
    refreshState();
    return;
  }
  if (c.clear) bars.delete(c.id);
  else bars.set(c.id, { level: c.level || "red", text: c.say });
  drawHealth();
}

const rail = document.getElementById("rail"),
  notesBox = document.getElementById("notes"),
  noteList = document.getElementById("notelist");
const sides = new Map();
const notes = []; // AI notes (the 3 newest); noteList is drawn from it
/** Side rail items (facts, reminders, info) and AI notes. Rail keeps the 2 newest; notes list keeps 3. */
function renderSide(c) {
  if (c.badge === "note") {
    notes.push(String(c.say));
    while (notes.length > 3) notes.shift();
    noteList.replaceChildren(
      ...notes.map((t) => {
        const li = document.createElement("li");
        li.dir = "rtl";
        mixed(li, t);
        return li;
      }),
    );
    notesBox.style.display = "block";
    updateMore();
    return;
  }
  let el = sides.get(c.id);
  if (!el) {
    el = document.createElement("div");
    sides.set(c.id, el);
    rail.prepend(el);
  }
  el.className = `side ${c.badge}${c.warn ? " warn" : ""}`;
  el.replaceChildren();
  const t = div("t");
  const reminder = c.badge === "reminder" && c.say === WingmanStrings.STRINGS.he["reminder.title"]; // the engine's fixed Hebrew heading: shown in the UI language
  mixed(t, reminder ? tr("reminder.title") : c.say);
  el.append(t);
  if (c.facts?.length) {
    const ul = document.createElement("ul");
    for (const f of c.facts) {
      const li = document.createElement("li");
      li.dir = "rtl";
      const pre = WingmanStrings.STRINGS.he["reminder.more"].replace("{n}", ""),
        n = reminder && String(f).startsWith(pre) ? String(f).slice(pre.length) : "";
      mixed(li, /^\d+$/.test(n) ? tr("reminder.more", { n }) : f);
      ul.append(li);
    }
    el.append(ul);
  }
  while (sides.size > 2) {
    const [k, v] = sides.entries().next().value;
    v.remove();
    sides.delete(k);
  }
  updateMore();
}

// ---- layout: Focus keeps the call in view (their line, one answer); everything else waits behind the "More" strip ----
const moreBtn = document.getElementById("morebtn"),
  moreBox = document.getElementById("morebox"),
  mainBox = document.getElementById("main");
/** Panels that live in the More strip in Focus, in their Full order. */
function moreParts() {
  return ["frame", "tips", "capture", "rail", "notes"].map((id) => document.getElementById(id));
}
function setLayout(l) {
  const was = LAYOUT;
  LAYOUT = l === "full" ? "full" : "focus";
  if (was !== LAYOUT && (ui.sheet === "more" || ui.sheet === "checklist")) setSheet("none"); // those two sheets belong to one layout each
  SHOW_OLDER = LAYOUT === "focus" ? 1 : 2;
  document.body.classList.toggle("focus", LAYOUT === "focus");
  document.body.classList.toggle("full", LAYOUT === "full");
  const parts = moreParts();
  if (LAYOUT === "focus") moreBox.append(...parts);
  else {
    document.getElementById("wrap").insertBefore(parts[0], document.getElementById("flow"));
    mainBox.append(...parts.slice(1)); // after the (hidden) More strip
  }
  updateMore();
  layoutRoles();
  drawKeys();
}
/** Number of things behind the More strip: checklist, tips, side cards, AI notes, captured details. */
const moreCount = () => (ui.frame ? 1 : 0) + tipEls.size + sides.size + notes.length + caps.size;
function updateMore() {
  const n = moreCount();
  moreBtn.replaceChildren(span("mt", ui.sheet === "more" ? tr("more.close") : tr("more.title", { n })));
  if (HK.checklist) moreBtn.append(Object.assign(document.createElement("kbd"), { textContent: fmtKey(HK.checklist).split("+").pop() }));
  moreBtn.style.display = LAYOUT === "focus" && n > 0 ? "" : "none";
  moreBtn.setAttribute("aria-expanded", String(ui.sheet === "more"));
  if (!n && ui.sheet === "more") setSheet("none");
}
// ---- sheets: ONE value says which sheet is open; opening one closes the others; one timer closes it; the DOM is drawn from the value ----
const SHEET_MS = { rewind: 20000, recap: 45000, more: 20000, checklist: 15000 };
let sheetTimer;
function setSheet(name) {
  let next = name in SHEET_MS ? name : "none";
  if (next === "more" && LAYOUT !== "focus") next = "none"; // the More strip exists only in Focus
  if (next === "checklist" && LAYOUT === "focus") next = "more"; // in Focus the checklist lives behind More
  if (next === "more" && !moreCount()) next = "none"; // nothing behind it: no empty box
  const was = ui.sheet;
  if (next === was) return;
  ui.sheet = next;
  clearTimeout(sheetTimer);
  if (next !== "none") sheetTimer = setTimeout(() => setSheet("none"), SHEET_MS[next]);
  renderSheets();
  v2.sheetChanged(was, next);
  reportPlaces();
}
function renderSheets() {
  rewindBox.style.display = ui.sheet === "rewind" ? "flex" : "none";
  if (ui.sheet !== "rewind") rNew.style.display = "none";
  recapBox.style.display = ui.sheet === "recap" ? "flex" : "none";
  document.body.classList.toggle("more-open", ui.sheet === "more");
  updateMore(); // the strip says "Hide" while the panel is open
  frameBox.classList.toggle("open", ui.sheet === "checklist");
  fadeCheck();
  reportSize();
}
moreBtn.addEventListener("click", () => setSheet(ui.sheet === "more" ? "none" : "more"));

// Card types (glossary): Prepared / AI / Buy time / For you / Math / Tip. Each has a glyph + label + tint.
const TYPE = {
  bank: { gl: "✔" },
  ai: { gl: "✦" },
  stall: { gl: "◷" },
  me: { gl: "☆" },
  fix: { gl: "✕" },
  careful: { gl: "!" },
  calc: { gl: "∑" },
  info: { gl: "ℹ" },
  consent: { gl: "◔" },
};
const typeLabel = (b) => tr("badge." + b);
/** Newest = hero, the rest = compact rows (max 2 shown). Font size is fixed per type, so nothing shrinks while text streams. */
function layoutRoles() {
  const els = [...cards.values()],
    hero = els[els.length - 1];
  let older = 0;
  for (let i = els.length - 2; i >= 0; i--) {
    els[i].classList.toggle("extra", ++older > SHOW_OLDER);
  }
  els.forEach((el) => {
    el.classList.toggle("compact", el !== hero && !el.classList.contains("consent"));
  });
  if (hero) hero.classList.remove("extra");
  updateAges();
}
// Age: older cards say how old they are and fade by age.
function ageText(ms) {
  const s = Math.round(ms / 1000);
  return s < 60 ? tr("age.seconds", { n: s }) : tr("age.minutes", { n: Math.round(s / 60) });
}
function updateAges() {
  const now = Date.now();
  for (const el of cards.values()) {
    const a = el.querySelector(".age");
    if (!a) continue;
    const ms = now - (el._at || now),
      hero = !el.classList.contains("compact");
    a.textContent = ms >= (hero ? 45000 : 20000) ? ageText(ms) : "";
    el.classList.toggle("age-1", ms > 60000);
    el.classList.toggle("age-2", ms > 180000);
  }
}
setInterval(() => {
  updateAges();
  if (ui.phase === "listening" && liveAt && !cards.size) refreshState();
}, 10000);

// ---- call frame header + checklist ----
const { KINDS } = WingmanKinds;
const frameBox = document.getElementById("frame"),
  frameTxt = frameBox.querySelector(".ft"),
  chipEl = document.getElementById("chip"),
  clBox = document.getElementById("cl");
function renderFrame(f) {
  if (!f || typeof f !== "object") return;
  lastFrame = f;
  refreshIdle();
  const list = Array.isArray(f.checklist) ? f.checklist.filter((c) => c && typeof c.item === "string").slice(0, 12) : [];
  const kind = tr("kind." + (KINDS.includes(f.kind) ? f.kind : "other")),
    topic = typeof f.topic === "string" ? f.topic : "";
  frameTxt.replaceChildren();
  const b = document.createElement("b");
  b.textContent = kind;
  frameTxt.append(b);
  if (topic) {
    frameTxt.append(document.createTextNode(" · "));
    mixed(frameTxt, topic);
  }
  const done = list.filter((c) => c.done).length;
  chipEl.style.display = list.length ? "" : "none";
  chipEl.textContent = `${done}/${list.length}`;
  chipEl.classList.toggle("all", list.length > 0 && done === list.length);
  clBox.replaceChildren();
  if (f.goal) {
    const g = div("goal");
    g.textContent = tr("frame.goal");
    mixed(g, f.goal);
    clBox.append(g);
  }
  const ul = document.createElement("ul");
  for (const c of list) {
    const li = document.createElement("li");
    li.dir = "rtl";
    if (c.done) li.className = "done";
    const t = document.createElement("span");
    mixed(t, c.item);
    li.append(t);
    if (c.must) {
      const m = document.createElement("span");
      m.className = "must";
      m.textContent = tr("frame.must");
      li.append(m);
    }
    ul.append(li);
  }
  clBox.append(ul);
  ui.frame = true;
  frameBox.style.display = "flex";
  updateMore();
}
onMain("onFrame", renderFrame);
// ---- flow: their own discussion, and the moment they turn to you ----
const flowBox = document.getElementById("flow"),
  youBox = document.getElementById("you");
let youTimer;
onMain("onFlow", (f) => {
  if (f.state !== "internal") {
    flowBox.classList.remove("on");
    return;
  }
  flowBox.querySelector(".fw").textContent = (f.who || []).map((w) => (/^\d+$/.test(w) ? tr("flow.speaker", { n: w }) : w)).join(tr("flow.and"));
  const fx = flowBox.querySelector(".fx");
  fx.replaceChildren();
  if (f.topic) mixed(fx, "· " + f.topic);
  flowBox.classList.add("on");
});
// ---- live nudges (coach.nudges): one thin line that goes away by itself. Never while a Check is on screen. Not a card: no rating, no key. ----
const nudgeBox = document.getElementById("nudge");
let nudgeTimer;
const NUDGE_MS = 12000;
onMain("onNudge", (n) => {
  if (!n || !["pace", "share", "interrupt"].includes(n.kind) || v2.checkLive()) return;
  nudgeBox.replaceChildren();
  mixed(nudgeBox, tr("nudge." + n.kind, { n: n.value }));
  nudgeBox.classList.add("on");
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => {
    nudgeBox.classList.remove("on");
    reportSize();
  }, NUDGE_MS);
  reportSize();
});
onMain("onAddressed", (a) => {
  flowBox.classList.remove("on");
  const yt = youBox.querySelector(".yt");
  yt.replaceChildren();
  mixed(yt, (a.who ? a.who + ": " : "") + (a.text || ""));
  youBox.classList.add("on");
  announce(tr("flow.youLabel"), a.text || "");
  clearTimeout(youTimer);
  youTimer = setTimeout(() => youBox.classList.remove("on"), 10000);
});
onMain("onChecklist", () => {
  setSheet(ui.sheet === (LAYOUT === "focus" ? "more" : "checklist") ? "none" : "checklist"); // setSheet maps checklist to More in Focus
});

// ---- tips ----
const tipsBox = document.getElementById("tips"),
  tipEls = new Map(); // id -> { el, timer }: the tip on screen and the timer that removes it
const TIP_KINDS = ["ask", "clarify", "term", "remind", "note"];
const SVG = "http://www.w3.org/2000/svg";
function tipIcon() {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z");
  s.append(p);
  return s;
}
/** Takes a tip off the screen and stops its timer. */
function dropTip(id) {
  const t = tipEls.get(id);
  if (!t) return;
  clearTimeout(t.timer);
  t.el.remove();
  tipEls.delete(id);
}
function renderTip(c) {
  let tip = tipEls.get(c.id);
  if (!tip) {
    const el = div("tip");
    tip = { el, timer: 0 };
    tipEls.set(c.id, tip);
    tipsBox.append(el);
    while (tipEls.size > 2) dropTip(tipEls.keys().next().value);
    const mine = tip;
    tip.timer = setTimeout(() => {
      if (tipEls.get(c.id) !== mine) return; // the id was reused by a newer tip: that one has its own timer
      dropTip(c.id);
      updateMore();
    }, 90000);
  }
  const el = tip.el;
  el.replaceChildren(tipIcon());
  const k = document.createElement("span");
  k.className = "k";
  k.textContent = tr("tip.prefix") + " \u00b7 " + (TIP_KINDS.includes(c.tipType) ? tr("tip." + c.tipType) : tr("tip.prefix"));
  el.append(k);
  const t = document.createElement("span");
  t.className = "tx";
  mixed(t, c.say);
  el.append(t);
  updateMore();
}

// ---- answer cards: built once, then only the text is updated while it streams ----
const liveEl = document.getElementById("live");
let liveTimer;
/** Tells screen readers (the polite live region). `now` skips the delay: a v2 hero does not stream, so it can be read at once. */
function announce(label, text, now) {
  clearTimeout(liveTimer);
  const set = () => {
    liveEl.textContent = `${label}: ${text}`;
  };
  if (now) set();
  else liveTimer = setTimeout(set, 1500);
}

/** The bold first sentence is decided once, when that sentence is complete; after that it never changes. */
function setSay(el, say) {
  const s = el._say;
  s.dir = WingmanText.isLatin(say) ? "ltr" : "rtl";
  if (el._cut == null && say.length > 90) {
    const i = say.search(/[.!?]\s/);
    if (i > 15 && i < say.length - 12) {
      el._cut = i + 1;
    }
  }
  if (el._cut != null && !say.startsWith(el._first ?? say.slice(0, el._cut))) el._cut = null; // text was rewritten: decide again
  if (el._cut != null) {
    const first = say.slice(0, el._cut);
    if (!s._b || el._first !== first) {
      s.replaceChildren();
      s._b = document.createElement("b");
      mixed(s._b, first);
      s._rest = span("rest");
      s.append(s._b, document.createTextNode(" "), s._rest);
      el._first = first;
    }
    s._rest.replaceChildren();
    mixed(s._rest, say.slice(el._cut).trimStart());
  } else {
    s._b = null;
    el._first = null;
    s.replaceChildren();
    mixed(s, say);
  }
}
/** (Re)builds the static parts of a card. Called only when its signature changes; streaming text goes through setSay. */
function buildCard(el, c, consent) {
  const calc = c.source === "calc";
  el.className = `card ${c.badge}${c.dim ? " dim" : ""}${consent ? " consent" : ""}${calc ? " calc" : ""}${el.classList.contains("compact") ? " compact" : ""}${el.classList.contains("extra") ? " extra" : ""}`;
  el.replaceChildren();
  el._cut = null;
  el._first = null;
  const tk = consent ? "consent" : calc && c.badge === "ai" ? "calc" : c.badge;
  const kind = { gl: (TYPE[tk] || { gl: "" }).gl, label: TYPE[tk] ? typeLabel(tk) : c.badge };
  const top = div("top");
  const pill = span("pill");
  pill.dataset.writing = tr("badge.writing"); // CSS shows it next to the label while the text is still arriving
  pill.append(span("gl", kind.gl), document.createTextNode(kind.label + (calc && c.badge === "me" ? tr("badge.calcSuffix") : "")));
  top.append(pill, span("age"));
  el.append(top);
  if (c.question && !consent) {
    // The label follows the interface direction; the question is isolated, so an English question in a Hebrew window (or the reverse) stays in order.
    const q = div("q", UIDIR === "ltr" ? "ltr" : "rtl");
    q.append(span("ql", c.badge === "fix" || c.badge === "careful" ? tr("card.youSaid") : tr("card.answering")));
    const qt = span("qt");
    mixed(qt, c.question);
    q.append(qt);
    el.append(q);
  }
  el._say = div("say", "rtl");
  el.append(el._say);
  if (c.facts?.length) {
    const ul = document.createElement("ul");
    for (const f of c.facts) {
      const li = document.createElement("li");
      li.dir = "rtl";
      mixed(li, f);
      ul.append(li);
    }
    el.append(ul);
  }
  if (c.dim) {
    const n = div("note-line");
    n.textContent = tr("card.dim");
    el.append(n);
  }
  el._label = kind.label;
}
/** An AI answer is "writing" while its text is still changing, or (when it first shows, before the engine says it is done) it stops mid-sentence. Marked, not hidden, so the first words appear at once. */
function applyWriting(el) {
  const on = WingmanText.isWriting({
    ai: el.classList.contains("ai") && !el.classList.contains("calc") && !el.classList.contains("consent"),
    done: el._w.done,
    updated: el._w.upd,
    age: Date.now() - (el._w.chg || 0),
    text: el._w.txt,
  });
  el.classList.toggle("writing", !!on);
  clearTimeout(el._w.timer);
  if (on && el.isConnected) el._w.timer = setTimeout(() => applyWriting(el), 300);
}
/** Removes a legacy card and stops its typing timer, so nothing runs for a card that is gone. */
function dropCard(id) {
  const el = cards.get(id);
  if (!el) return;
  if (el._w) clearTimeout(el._w.timer);
  el.remove();
  cards.delete(id);
}

/** Handles one row from calls/latest/cards.jsonl. The same id arrives again as the answer streams or is rewritten, so cards are updated in place. */
function render(c) {
  listening();
  if (c.type === "view") {
    v2.handleView(c);
    return;
  }
  if (v2.handleCard(c)) return; // rows with v2 fields (kind, value, why, more, closes ...); rows without them continue below, as before
  if (c.badge === "tip") {
    renderTip(c);
    return;
  }
  if (c.health) {
    renderHealth(c);
    return;
  }
  if (c.turnId === "side") {
    renderSide(c);
    return;
  } // facts/notes/reminders are kept even while paused
  if (c.withdraw) {
    dropCard(c.id);
    layoutRoles();
    emptyCheck();
    return;
  }
  // Paused: cards still arrive and are kept (just not shown); on resume the latest is on screen.
  let el = cards.get(c.id);
  const isNew = !el;
  const consent = c.turnId === "start" || c.id === "consent";
  if (!el) {
    el = document.createElement("div");
    el._at = Number(c.at) || Date.now();
    el._w = { txt: undefined, done: false, upd: false, chg: 0, timer: 0 }; // the "writing" state of this card
    cards.set(c.id, el);
    cardsBox.prepend(el);
    while (cards.size > MAX) dropCard(cards.keys().next().value);
    if (ui.paused) pausedNew++;
    unfold(); // a new answer unfolds a folded window
  }
  const sig = [c.badge, c.dim, consent, c.source, c.question, (c.facts || []).join("\u0001")].join("\u0002");
  if (el._sig !== sig) {
    buildCard(el, c, consent);
    el._sig = sig;
  }
  const say = String(c.say || "");
  if (el._w.txt !== say) {
    if (el._w.txt !== undefined) el._w.upd = true;
    el._w.txt = say;
    el._w.chg = Date.now();
  }
  if (c.done) el._w.done = true;
  setSay(el, say);
  applyWriting(el);
  layoutRoles();
  emptyCheck();
  if (!ui.paused && !consent && c.badge !== "info") announce(el._label, String(c.say || ""));
  if (isNew && !consent) newInRewind(el, c);
}

// Rewind: keep recent transcript lines; the hotkey shows the last N seconds (auto-hides after 20 s).
const lines = [];
let REWIND_S = 30;
const rewindBox = document.getElementById("rewind"),
  rContent = document.getElementById("rcontent"),
  rNew = document.getElementById("rnew"),
  capBox = document.getElementById("capture");
const recapBox = document.getElementById("recap");
function showNewBar(el, c) {
  rNew.replaceChildren(span("rl", tr("rewind.newAnswer") + el._label));
  const t = span("rt");
  mixed(t, String(c.say || ""));
  rNew.append(t);
  rNew.style.display = "block";
  rNew._id = c.id;
}
// A new answer while the sheet is open: a bar on top of the sheet, so it is never hidden.
function newInRewind(el, c) {
  if (ui.sheet === "rewind" && c.badge !== "info") showNewBar(el, c);
}
/** Hotkey toggle for the "what did they say" sheet; it hides itself after 20 s. */
function showRewind() {
  if (ui.sheet === "rewind") {
    setSheet("none");
    return;
  }
  const since = Date.now() - REWIND_S * 1000;
  const fresh = lines.some((l) => l.t >= since);
  let recent = lines.filter((l) => l.t >= since);
  if (!recent.length) recent = lines.slice(-4); // quiet for a while: show the last few lines anyway
  rContent.replaceChildren();
  rNew.style.display = "none";
  const h = div("h");
  const ht = document.createElement("span");
  ht.textContent = fresh ? tr("rewind.recent", { s: REWIND_S }) : tr("rewind.latest");
  const hk = document.createElement("span");
  hk.className = "k";
  hk.textContent = tr("rewind.close", { key: fmtKey(HK.rewind) });
  h.append(ht, hk);
  rContent.append(h);
  const body = div("body");
  if (!recent.length) {
    const e = div("l");
    e.textContent = tr("rewind.empty");
    body.append(e);
  }
  for (const l of recent) {
    const d = div(`l ${l.ch}`, "rtl"); // transcript text is call content: per-line direction, not the chrome direction
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = whoLabel(l);
    d.append(who);
    mixed(d, l.text);
    body.append(d);
  }
  rContent.append(body);
  setSheet("rewind");
  body.scrollTop = body.scrollHeight;
}
// Live strip: the newest line from either side, labelled (overlay.showLastLine). Text nodes only.
// A short "me" line (< 3 words: "yes", "okay") does not replace the other side's sentence, so the question stays readable.
let SHOW_LAST = true;
const lastBox = document.getElementById("last"),
  lastTxt = lastBox.querySelector(".txt"),
  lastWho = lastBox.querySelector(".who");
// The strip for your own voice sits under the other side's: both sides stay visible. It hides after ME_HOLD_MS without a new line.
const lastMeBox = document.getElementById("lastme"),
  lastMeTxt = lastMeBox.querySelector(".txt"),
  lastMeWho = lastMeBox.querySelector(".who");
const ME_HOLD_MS = 20000;
// partial = words still being spoken (live.jsonl); the final line replaces them. A partial never re-triggers the fade-in.
// Who said it: "Me", the name, "Speaker 2" when the voices are told apart, else "Other side". Text only (names come from the call).
// Names given during the call (an introduction, or the user renamed a voice): they also apply to lines already received.
const NAMES = new Map();
const whoLabel = (l) =>
  l.ch === "me"
    ? tr("who.me")
    : (Number.isInteger(l.spk) && NAMES.get(l.spk)) ||
      (typeof l.name === "string" && l.name ? l.name.slice(0, 40) : Number.isInteger(l.spk) ? tr("flow.speaker", { n: l.spk }) : tr("who.them"));
// NOW line: the newest spoken line while it is fresh; after NOW_HOLD_MS without speech, the topic from the view row (when there is one).
const NOW_HOLD_MS = 8000;
let lastLineAt = 0;
// Each strip is one small state machine: mode hidden | line | partial | topic. Only strip.mode decides what shows; drawStrip draws the box from it.
// them: the other side's line or the topic. me: your own voice, under it. `at` = when the text last changed, `fresh` counts the fade-ins to play.
const newStrip = (box, txt, who) => ({
  box,
  txt,
  who: who,
  mode: "hidden",
  text: "",
  whoText: "",
  spk: undefined,
  at: 0,
  topic: "",
  fresh: 0,
  freshDrawn: 0,
  drawn: "",
});
const strips = { them: newStrip(lastBox, lastTxt, lastWho), me: newStrip(lastMeBox, lastMeTxt, lastMeWho) };
function resetStrips() {
  for (const k of ["them", "me"]) Object.assign(strips[k], { mode: "hidden", text: "", whoText: "", spk: undefined, at: 0, topic: "", drawn: "" });
  lastLineAt = 0;
  for (const k of ["them", "me"]) drawStrip(strips[k]);
}
/** Draws one strip from its state, and only what changed (a partial never rebuilds the box for the same words). */
function drawStrip(st) {
  const { box, mode } = st;
  box.style.display = mode === "hidden" ? "none" : "flex";
  box.classList.toggle("topic", mode === "topic");
  box.classList.toggle("partial", mode === "partial");
  if (mode === "hidden") return;
  const key = mode + "\u0001" + st.text + "\u0001" + st.whoText;
  if (key !== st.drawn) {
    st.drawn = key;
    st.txt.replaceChildren();
    mixed(st.txt, st.text);
    st.who.textContent = st.whoText;
  }
  if (mode === "topic") box.classList.remove("me", "fresh");
  else if (st.fresh !== st.freshDrawn) {
    st.freshDrawn = st.fresh;
    box.classList.remove("fresh");
    void box.offsetWidth; // restart the fade-in
    box.classList.add("fresh");
  }
}
function drawNow() {
  const me = strips.me;
  if (me.mode !== "hidden" && me.at && Date.now() - me.at > ME_HOLD_MS) {
    me.mode = "hidden";
    me.at = 0;
    drawStrip(me);
    reportSize();
  }
  const topic = v2.view.topic;
  const them = strips.them;
  if (!topic || (lastLineAt && Date.now() - lastLineAt <= NOW_HOLD_MS)) return;
  if (them.mode === "topic" && them.topic === topic) return;
  Object.assign(them, { mode: "topic", topic, text: topic.slice(-220), whoText: tr("v2.now.topic"), spk: undefined });
  drawStrip(them);
}
setInterval(drawNow, 2000);
/** The end of a long line, from a word start (the strip is one line: the newest words matter). */
function lastWords(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(-max);
  const i = cut.indexOf(" ");
  return i > 0 && i < 24 ? cut.slice(i + 1) : cut;
}
function showLast(text, ch, partial, who, spk) {
  const st = ch === "me" ? strips.me : strips.them;
  if (!SHOW_LAST) {
    for (const k of ["them", "me"]) strips[k].mode = "hidden";
    drawStrip(strips.them);
    drawStrip(strips.me);
    drawNow();
    return;
  }
  if (!text) {
    // empty words: this side stopped (an empty partial). Only this strip is affected, and only when it still shows words that were never finished.
    if (st.mode === "partial") st.mode = "hidden";
    drawStrip(st);
    drawNow();
    return;
  }
  lastLineAt = Date.now();
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (!partial && st.mode !== "partial") st.fresh++;
  Object.assign(st, {
    mode: partial ? "partial" : "line",
    text: lastWords(clean, 110),
    whoText: who || (ch === "me" ? tr("who.me") : tr("who.them")),
    spk,
    at: Date.now(),
  });
  drawStrip(st);
  reportSize();
}
onMain("onLine", (l) => {
  listening();
  lines.push(l);
  while (lines.length > 400) lines.shift();
  showLast(l.text, l.ch, false, whoLabel(l), l.spk);
});
onMain("onAsked", (q) => v2.asked(q.text, q.at));
onMain("onPartial", (l) => {
  listening();
  showLast(l.text, l.ch, true, whoLabel(l), l.spk);
});
onMain("onSpeaker", (s) => {
  if (s.name) NAMES.set(s.spk, s.name);
  else NAMES.delete(s.spk);
  const st = strips.them;
  if ((st.mode === "line" || st.mode === "partial") && st.spk === s.spk) {
    st.whoText = whoLabel({ ch: "them", spk: st.spk }); // the strip on screen follows at once
    drawStrip(st);
  }
});
onMain("onRewind", showRewind);
onMain("onRecap", (p) => (p ? v2.handleRecap(p) : v2.hotkeyRecap()));
onMain("onCtl", (c) => v2.control(c && c.name));
onMain("onRestore", () => v2.restoreLast());
onMain("onPins", (ids) => v2.setPins(ids));

// ---- note banner: a taken hotkey, a lost screen. Tap to hide. ----
const noteBox = document.getElementById("note");
let noteTimer;
onMain("onNote", (n) => {
  clearTimeout(noteTimer);
  const text = n && typeof n.text === "string" ? n.text.slice(0, 300) : "";
  noteBox.replaceChildren();
  noteBox.style.display = text ? "block" : "none";
  if (text) {
    mixed(noteBox, text);
    noteTimer = setTimeout(() => ((noteBox.style.display = "none"), reportSize()), 30000);
  }
  reportSize();
});
noteBox.addEventListener("click", () => ((noteBox.style.display = "none"), reportSize()));

// ---- content-sized window (fit mode, the real window): the page reports its content height, main sets the window bounds ----
// Idle (listening, nothing to show) the window folds to a thin bar: the header, the live line and the pills. The fold button does the same by hand.
document.body.classList.toggle("fit", FIT);
const wrapEl = document.getElementById("wrap"),
  stageEl = document.getElementById("stage"),
  foldBtn = document.getElementById("fold");
/** A new answer (v2 hero or legacy card) unfolds a window the user folded. */
function unfold() {
  if (!folded) return;
  folded = false;
  foldBtn.setAttribute("aria-pressed", "false");
}
function heroChanged() {
  const id = v2.board.heroId;
  if (id && id !== lastHero) unfold();
  lastHero = id;
}
function barMode() {
  if (!FIT) return false;
  if (folded) return true;
  const sheet = ui.sheet === "rewind" || ui.sheet === "recap" || ui.sheet === "more";
  return ui.phase === "listening" && !ui.paused && !sheet && (ui.quiet || (!v2.hasContent() && !cards.size));
}
function sheetHeight(el) {
  return Math.ceil(el.scrollHeight) + 4;
}
/** Measures the page and sends its height to main (once per frame at most, and only when it changed). */
function reportSize() {
  if (!FIT || sizeRaf) return;
  sizeRaf = requestAnimationFrame(() => {
    sizeRaf = 0;
    document.body.classList.toggle("bar", barMode());
    const need = ui.sheet === "recap" ? sheetHeight(recapBox) : ui.sheet === "rewind" ? sheetHeight(rewindBox) : 0;
    stageEl.style.minHeight = need ? need + "px" : ""; // the sheets are overlays inside the stage; the stage must be as tall as they are
    const h = Math.ceil(wrapEl.scrollHeight);
    if (Math.abs(h - lastSize) >= 2) {
      lastSize = h;
      if (window.wingman.size) window.wingman.size(h);
    }
  });
}
let places = new Map(),
  placesRaf = 0;
/** Tells main which card is where, once per drawn frame and only what changed (ids and places, no text). Main writes it to the call's exposure.jsonl. */
function reportPlaces() {
  if (placesRaf || !window.wingman.places) return;
  placesRaf = requestAnimationFrame(() => {
    placesRaf = 0;
    const now = v2.places(ui.paused || ui.quiet || barMode() || ui.sheet === "rewind" || ui.sheet === "recap");
    const rows = WingmanV2.placeChanges(places, now);
    places = now;
    if (rows.length) window.wingman.places(rows);
  });
}
foldBtn.title = tr("v2.collapse");
foldBtn.setAttribute("aria-label", tr("v2.collapse"));
foldBtn.addEventListener("click", () => {
  folded = !folded;
  foldBtn.setAttribute("aria-pressed", String(folded));
  reportSize();
  reportPlaces();
});
if (FIT) {
  new MutationObserver(reportSize).observe(wrapEl, { subtree: true, childList: true, attributes: true, characterData: true });
  window.addEventListener("resize", reportSize);
  setInterval(reportSize, 1000);
  reportSize();
}
const caps = new Map(); // value -> chip, newest first (same order as main.cjs: chip N = Ctrl+Opt+N)
const numberChips = () =>
  [...capBox.children].forEach((el, i) => {
    el.querySelector(".n").textContent = String(i + 1);
    el.setAttribute("aria-label", `${el.dataset.kind} ${el.dataset.value}, ${fmtKey(MOD + (i + 1))}`);
  });
onMain("onCapture", (c) => {
  if (caps.has(c.value)) return;
  const el = document.createElement("div");
  el.className = "cap";
  el.setAttribute("role", "button");
  el.dataset.kind = ["phone", "email", "domain"].includes(c.kind) ? tr("cap." + c.kind) : c.kind;
  el.dataset.value = c.value;
  const n = document.createElement("kbd");
  n.className = "n";
  const k = document.createElement("span");
  k.className = "k";
  k.textContent = el.dataset.kind;
  const v = document.createElement("span");
  v.textContent = c.value;
  el.append(n, k, v);
  el.addEventListener("click", () => window.wingman.copy(c.value));
  caps.set(c.value, el);
  capBox.prepend(el);
  capBox.style.display = "flex";
  while (caps.size > 3) {
    const [key, node] = caps.entries().next().value;
    node.remove();
    caps.delete(key);
  }
  numberChips();
  updateMore();
});
onMain("onCopied", (t) => {
  const el = caps.get(t);
  if (el) {
    if (LAYOUT === "focus" && ui.sheet !== "more") setSheet("more"); // the details are behind More: open it so the copied one is seen
    el.classList.add("copied");
    setTimeout(() => el.classList.remove("copied"), 1200);
  }
});
// Key legend: shared modifiers once, then one key chip per action. Focus shows 3 main keys and a "?" that lists them all.
let keysOpen = false,
  keysTimer;
function drawKeys() {
  const focus = LAYOUT === "focus";
  const names = [
    "ask",
    "rewind",
    "checklist",
    "pause",
    "clear",
    "more",
    ...(!focus || keysOpen ? ["recap", "pin", "useful", "notUseful", "dismiss"] : []),
  ].filter((k) => HK[k]);
  const label = (k) => tr(k === "more" ? "keys.cardmore" : "keys." + k);
  let items = names.map((k) => [k, fmtKey(HK[k]).split("+"), label(k)]);
  if (focus && !keysOpen) items = items.filter(([k]) => ["ask", "more", "pause"].includes(k));
  else items.splice(Math.min(3, items.length), 0, ["copy", [...fmtKey(MOD + "1-3").split("+")], tr("keys.copy")]); // chip keys (fixed in main.cjs); Ctrl+Opt+K = chip 1, so it has no row of its own
  let common = items.length ? items[0][1].slice(0, -1) : [];
  for (const [, p] of items) {
    let n = 0;
    while (n < common.length && p[n] === common[n] && n < p.length - 1) n++;
    common = common.slice(0, n);
  }
  const keys = document.getElementById("keys");
  keys.replaceChildren();
  keys.dir = "ltr"; // key caps read left to right in every language: the chord "Ctrl + Opt +" leads and the key follows it
  const hide = hintsHidden() && !keysOpen;
  if (hide) items = [];
  if (common.length && !hide) {
    const it = span("it");
    it.dir = "ltr";
    common.forEach((m, i) => {
      it.append(Object.assign(document.createElement("kbd"), { textContent: m }));
      if (i < common.length - 1) it.append("+");
    });
    it.append(" +");
    keys.append(it);
  }
  for (const [, p, text] of items) {
    const it = span("it");
    it.dir = "ltr";
    const kb = document.createElement("kbd");
    kb.textContent = p.slice(common.length).join("+");
    const label = span("", text);
    label.dir = "auto";
    it.append(kb, label);
    keys.append(it);
  }
  if (focus || hide) {
    const q = document.createElement("button");
    q.type = "button";
    q.className = "qm" + (keysOpen ? " on" : "");
    q.textContent = "?";
    q.title = q.ariaLabel = tr("keys.all");
    q.addEventListener("click", () => {
      keysOpen = !keysOpen;
      clearTimeout(keysTimer);
      if (keysOpen) keysTimer = setTimeout(() => ((keysOpen = false), drawKeys()), 20000);
      drawKeys();
    });
    keys.append(q);
  }
  keys.classList.toggle("all", keysOpen);
}
onMain("onConfig", (c) => {
  if (c.language) setLanguage(c.language);
  SHOW_LAST = c.showLastLine !== false;
  if (!SHOW_LAST) resetStrips();
  REWIND_S = c.rewindSeconds || 30;
  MAX = c.maxCards;
  HK = { ask: MOD + "A", ...(c.hotkeys || {}) };
  if (Number.isInteger(c.cardsShown) && c.cardsShown > 0) {
    shownBase = c.cardsShown;
    drawKeys();
  }
  document.documentElement.style.setProperty("--say-pt", c.fontPt + "px");
  if (c.liveTextPt) document.documentElement.style.setProperty("--live-pt", c.liveTextPt + "px");
  setLayout(c.layout || LAYOUT);
  applyLook(c.theme, c.textSize);
  drawKeys();
  refreshState();
});
// "Listening for your question…" indicator: shown from the ask key until the user has spoken or `until` passes.
const askEl = document.getElementById("ask");
let askTimer,
  askUntil = 0,
  askLooking = false;
// seconds left come from the real armed window (run.ts askUntil), redrawn every second
const drawAsk = () => {
  const s = WingmanAsk.askSecondsLeft(askUntil, Date.now());
  if (s === null) {
    askEl.style.display = "none";
    clearInterval(askTimer);
    return;
  }
  askEl.style.display = "flex";
  if (askLooking) return void (askEl.textContent = tr("ask.looking"));
  askEl.textContent = tr("ask.listening", { left: s < 60 ? tr("ask.seconds", { n: s }) : Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") });
};
onMain("onAsk", (a) => {
  clearInterval(askTimer);
  askUntil = a && a.on ? a.until || 0 : 0;
  askLooking = !!(a && a.looking);
  // a row replayed from an old call (window reloaded) has `until` in the past: no indicator
  drawAsk();
  if (askUntil) askTimer = setInterval(drawAsk, 500);
});
onMain("onCard", render);
/** Applies the UI language to the page chrome: <html lang/dir>, the direction of the strips, and every [data-i18n] label. Card content keeps its own line direction. */
function setLanguage(lang) {
  const L = WingmanStrings.normLang(lang),
    changed = L !== LANG;
  LANG = L;
  UIDIR = WingmanStrings.dirOf(L);
  const root = document.documentElement;
  root.lang = L;
  root.dir = UIDIR;
  for (const id of ["frame", "flow", "you", "last"]) document.getElementById(id).dir = UIDIR;
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = tr(el.dataset.i18n);
  if (changed) {
    refreshState();
    drawHealth();
    v2.redraw();
  }
}
setLanguage(LANG);
setLayout(LAYOUT);
drawHealthDot();
// Clears everything about the call (client data too), so nothing stays on screen after the call or when a new call starts.
function wipe() {
  askUntil = 0;
  clearInterval(askTimer);
  askEl.style.display = "none";
  ui.frame = false;
  frameBox.style.display = "none";
  setSheet("none"); // one sheet value and one timer: closing it clears both
  for (const id of [...tipEls.keys()]) dropTip(id); // and each tip's timer
  resetStrips();
  lastFrame = null;
  v2.reset();
  clearCards();
  clearPanels();
  lines.length = 0;
  bars.clear();
  NAMES.clear();
  flowBox.classList.remove("on");
  youBox.classList.remove("on");
  clearTimeout(youTimer);
  nudgeBox.classList.remove("on");
  clearTimeout(nudgeTimer);
  clearTimeout(liveTimer); // a delayed announcement must not fill the live region after the wipe
  keysOpen = false;
  clearTimeout(keysTimer);
  drawKeys();
  folded = false;
  foldBtn.setAttribute("aria-pressed", "false");
  drawHealth();
  ui.quiet = false;
  setPaused(false); // pause belongs to one call
  pausedNew = 0;
  liveEl.textContent = "";
}
/** The sign that the sound of this call is being saved. */
function drawRecording(on) {
  const el = document.getElementById("recpill");
  el.textContent = on ? tr("rec.on") : "";
  document.body.classList.toggle("recording", on);
}
onMain("onReset", () => {
  wipe();
  drawRecording(false);
  places = new Map(); // another call, or the same one again: nothing "left" the window
  ui.phase = "starting";
  ui.realPhase = false;
  liveAt = 0;
  clearTimeout(startTimer);
  refreshState();
});
// Real phase from call.json. {phase:null} = the call writes none: fall back to the 4 s timer.
onMain("onPhase", (p) => {
  if (!p) return;
  if (p.phase === null) {
    ui.realPhase = false;
    if (ui.phase === "starting") {
      clearTimeout(startTimer);
      startTimer = setTimeout(listening, 4000);
    }
    return;
  }
  ui.realPhase = true;
  clearTimeout(startTimer);
  liveAt = p.liveAt || 0;
  drawRecording(!!p.recording);
  ui.phase = p.phase === "live" ? "listening" : p.phase;
  refreshState();
});
onMain("onEnded", () => {
  wipe();
  drawRecording(false);
  ui.phase = "ended";
  refreshState();
});
onMain("onClear", clearScreen);
/** Pause is owned by main: it sends the whole state { paused, callId } (never a toggle), so a reload or a new call cannot flip it the wrong way. */
function setPaused(on) {
  if (ui.paused === on) return;
  ui.paused = on;
  document.body.classList.toggle("paused", on);
  if (!on && pausedNew > 0) {
    // back from pause: the latest answer that came in is on screen, marked for a few seconds
    const hero = [...cards.values()].pop();
    if (hero) {
      hero.classList.add("fresh");
      setTimeout(() => hero.classList.remove("fresh"), 4000);
      announce(hero._label, hero.querySelector(".say")?.textContent || "");
    }
  }
  pausedNew = 0;
  layoutRoles();
  refreshState();
  reportPlaces();
}
onMain("onPause", (p) => {
  ui.callId = p && typeof p.callId === "string" ? p.callId : ui.callId;
  setPaused(!!(p && p.paused) && ui.phase !== "ended"); // nothing to pause after the call ended
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") clearCards();
});
refreshState();
