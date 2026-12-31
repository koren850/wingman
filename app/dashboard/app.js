"use strict";
// Renderer core for the main window: DOM helpers, the shared state object, and the saved-call views (Calls list, call tabs, keyboard).
// Talks to the main process only through `api` (window.wingman, see preload.cjs). Loaded before home.js / live.js / settings.js, which add the other views.
// Every piece of call text goes in through textContent / text nodes only (call text is untrusted).
// No innerHTML anywhere. Icons are built with createElementNS.
const api = window.wingman;
const $ = (id) => document.getElementById(id);
// Window texts: T("key", { name: "x" }) in the language chosen at start (boot.js). Catalogs: strings.en.js, strings.he.js. A missing Hebrew key shows English.
const IS_WIN = /Win/i.test((typeof navigator !== "undefined" && (navigator.platform || navigator.userAgent)) || "");
/** A text in the window language. A sentence that names a global key names it as Windows has it (shared/platform.cjs keyText). */
const T = (key, vars) => {
  const s = WingmanI18n.t(WingmanI18n.lang, key, vars);
  return IS_WIN ? s.replace(/Ctrl\+Opt\+/g, "Ctrl+Alt+Shift+") : s;
};
/** "1 card" / "3 cards": T() with the .one / .other form (Hebrew has its own words). */
const TP = (base, n, vars) => WingmanI18n.plural(WingmanI18n.lang, base, n, vars);
const LANG_KEY = "wingman.window.lang";
/** The saved choice: "auto" | "en" | "he". Browser storage can be unavailable (private window), so every access is guarded. */
function windowLangChoice() {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === "en" || v === "he" ? v : "auto";
  } catch {
    return "auto";
  }
}
/** Saves the choice and reloads the window so every text is drawn again in the new language.
 *  The answer window, menu bar and warnings get the same choice (ui.language); they can still be set apart in Settings. */
function setWindowLanguage(choice) {
  try {
    if (choice === "auto") localStorage.removeItem(LANG_KEY);
    else localStorage.setItem(LANG_KEY, choice);
  } catch {
    /* the choice lasts only until the next start */
  }
  // Writing the settings file takes seconds. The main process finishes it by itself, so this window does not wait.
  api.setSetting("ui.language", choice === "auto" ? null : choice).catch(() => {});
  keepUnsavedOverReload(); // context.js: text typed in the meeting form
  location.reload(); // the same page again; any other address is refused (window.cjs, will-navigate)
}

/* ---------- tiny DOM helpers ---------- */
/** Create an element. attrs: "class" -> className, "onX" -> event listener, false/null skipped, true -> empty attribute. kids (nested ok): nodes, or anything else as a text node (never HTML). */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  // In the Hebrew window, a text of English only (a string the catalog does not translate yet) gets dir="auto": its punctuation, numbers and units keep their order.
  if (WingmanI18n.lang === "he" && !el.hasAttribute("dir") && !/^(INPUT|SELECT|OPTION|TEXTAREA|CODE|KBD|PRE)$/i.test(tag)) {
    let own = "";
    for (const n of el.childNodes) if (n.nodeType === 3) own += n.nodeValue;
    if (/[A-Za-z]{2}/.test(own) && !/[\u0590-\u05ff]/.test(el.textContent)) el.setAttribute("dir", "auto");
  }
  return el;
}
const SVGNS = "http://www.w3.org/2000/svg";
const ICONS = {
  search: [
    ["circle", { cx: 11, cy: 11, r: 6.5 }],
    ["path", { d: "M20 20l-4.2-4.2" }],
  ],
  save: [["path", { d: "M12 4v11M7 11l5 5 5-5M5 20h14" }]],
  copy: [
    ["rect", { x: 9, y: 9, width: 11, height: 11, rx: 2 }],
    ["path", { d: "M5 15V6a2 2 0 0 1 2-2h9" }],
  ],
  trash: [["path", { d: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" }]],
  refresh: [["path", { d: "M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" }]],
  check: [["path", { d: "M5 12.5l4.5 4.5L19 7" }]],
  x: [["path", { d: "M6 6l12 12M18 6L6 18" }]],
  warning: [["path", { d: "M12 4l9 16H3zM12 10v4M12 17.5v.01" }]],
  settings: [
    ["path", { d: "M4 7h9M17 7h3M4 17h3M11 17h9" }],
    ["circle", { cx: 15, cy: 7, r: 2 }],
    ["circle", { cx: 9, cy: 17, r: 2 }],
  ],
  inbox: [["path", { d: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5" }]],
  calls: [
    ["path", { d: "M4 5h16v11H9l-5 4z" }],
    ["path", { d: "M8 9.5h8M8 12.5h5" }],
  ],
  pencil: [
    ["path", { d: "M4 20l1-4L16 5a2 2 0 0 1 3 3L8 19z" }],
    ["path", { d: "M14 7l3 3" }],
  ],
  eye: [
    ["path", { d: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" }],
    ["circle", { cx: 12, cy: 12, r: 2.8 }],
  ],
  back: [["path", { d: "M15 6l-6 6 6 6" }]],
  download: [["path", { d: "M12 4v11M7 11l5 5 5-5M5 20h14" }]],
  chevron: [["path", { d: "M9 6l6 6-6 6" }]],
  follow: [
    ["rect", { x: 3, y: 5, width: 18, height: 14, rx: 2 }],
    ["path", { d: "M3 7l9 6 9-6" }],
  ],
  rate: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M8 12.5l3 3 5-6" }],
  ],
  transcript: [["path", { d: "M4 6h16M4 12h16M4 18h10" }]],
  missed: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.01" }],
  ],
  details: [["path", { d: "M5 20v-9M12 20V4M19 20v-6" }]],
  jump: [["path", { d: "M7 17L17 7M9 7h8v8" }]],
  clock: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M12 7v5l3 2" }],
  ],
  home: [["path", { d: "M4 11l8-7 8 7M6 10v9h12v-9M10 19v-5h4v5" }]],
  help: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.01" }],
  ],
  phone: [["path", { d: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" }]],
  play: [["path", { d: "M8 5l11 7-11 7z" }]],
  pause: [["path", { d: "M9 5v14M15 5v14" }]],
  stop: [["rect", { x: 6, y: 6, width: 12, height: 12, rx: 2 }]],
  plan: [
    ["rect", { x: 5, y: 4, width: 14, height: 17, rx: 2 }],
    ["path", { d: "M9 4V3h6v1M9 10h6M9 14h6M9 18h3" }],
  ],
  mic: [
    ["rect", { x: 9, y: 3, width: 6, height: 11, rx: 3 }],
    ["path", { d: "M5 11a7 7 0 0 0 14 0M12 18v3" }],
  ],
  folder: [["path", { d: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }]],
  attach: [["path", { d: "M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7" }]],
  plus: [["path", { d: "M12 5v14M5 12h14" }]],
  keyboard: [
    ["rect", { x: 3, y: 6, width: 18, height: 12, rx: 2 }],
    ["path", { d: "M7 10h.01M11 10h.01M15 10h.01M7 14h10" }],
  ],
  undo: [["path", { d: "M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 8" }]],
  key: [
    ["circle", { cx: 8, cy: 15, r: 3.5 }],
    ["path", { d: "M10.5 12.5L20 3M16 7l3 3M14 9l2 2" }],
  ],
};
/** Inline SVG icon from ICONS (decorative: aria-hidden). Unknown name gives an empty svg. */
function ico(name, cls) {
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", "ico" + (cls ? " " + cls : ""));
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("focusable", "false");
  for (const [t, a] of ICONS[name] || []) {
    const e = document.createElementNS(SVGNS, t);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
    s.append(e);
  }
  return s;
}
const chip = (text, variant, opts = {}) =>
  h(
    "span",
    { class: "chip" + (variant ? " " + variant : "") + (opts.mono ? " mono" : ""), title: opts.title },
    opts.dot ? h("span", { class: "dot" }) : null,
    opts.icon ? ico(opts.icon) : null,
    text,
  );
/** A chip that does something: bordered, pointer, hover/pressed, trailing arrow. Plain chips (no arrow) are labels only. */
const linkChip = (kids, variant, onclick, aria, title) =>
  h("button", { type: "button", class: "chip go" + (variant ? " " + variant : ""), onclick, "aria-label": aria, title }, kids, ico("chevron"));
const btn = (label, o = {}) =>
  h(
    "button",
    {
      type: "button",
      class: "btn" + (o.cls ? " " + o.cls : ""),
      onclick: o.onclick,
      title: o.title,
      "aria-label": o.aria,
      id: o.id,
      disabled: o.disabled ? true : null,
    },
    o.icon ? ico(o.icon) : null,
    label ? h("span", {}, label) : null,
  );
const ltr = (s) => h("span", { class: "ltr" }, s);
/** Small "?" that carries the long explanation (hover, focus or screen reader) so it does not sit on the page as grey text. */
const tip = (text, end) =>
  h("button", { type: "button", class: "tip" + (end ? " end" : ""), "aria-label": text, "data-tip": text, onclick: (e) => e.stopPropagation() }, "?");

/** The one badge legend. Same names, hues and glyphs as the answer window: [label, colour class, meaning, glyph]. A glyph backs the colour so it is never the only signal. */
const BADGE_DEF = {
  bank: ["t-prep", "\u2714"],
  ai: ["t-ai", "\u2726"],
  stall: ["t-stall", "\u25F7"],
  tip: ["t-tip", ""],
  me: ["t-me", "\u2606"],
  careful: ["t-careful", "\u26A0"],
  fix: ["t-fix", "\u2716"],
  calc: ["t-ai", "\u2211"],
};
// Each entry reads its label and meaning from the catalog when it is used, so a language change shows at once.
const BADGE = {};
for (const [k, [cls, glyph]] of Object.entries(BADGE_DEF))
  Object.defineProperty(BADGE, k, { enumerable: true, get: () => [T(`badge.${k}.label`), cls, T(`badge.${k}.meaning`), glyph] });
/** Chip for a card badge, with its glyph and meaning as the tooltip. Unknown badges get a plain dot chip. */
function badgeChip(badge, label) {
  const b = BADGE[badge],
    el = chip(label || (b ? b[0] : badge), b ? b[1] : "", { dot: !b || !b[3] });
  if (b && b[3]) el.prepend(h("span", { class: "gl", "aria-hidden": "true" }, b[3]));
  if (b) el.title = b[2];
  return el;
}
/** A calm error panel: plain words, Back and Try again. Never shows raw error text. */
function errorState(what, retry, back) {
  return h(
    "div",
    { class: "errstate", role: "alert" },
    ico("warning"),
    h("h2", {}, what),
    h("p", {}, T("app.errState")),
    h(
      "div",
      { class: "actions" },
      retry ? btn(T("app.tryAgain"), { icon: "refresh", cls: "primary", onclick: retry }) : null,
      back ? btn(T("app.backCalls"), { icon: "back", onclick: back }) : null,
    ),
  );
}
function showListError(retry) {
  const main = $("main");
  main.textContent = "";
  main.append(
    errorState(
      T("calls.loadFailed"),
      retry ||
        (() => {
          loadList()
            .then(() => viewInbox())
            .catch(() => showListError());
        }),
    ),
  );
  ready();
}

/* ---------- live region / errors ---------- */
let liveTimer;
// Screen-reader messages: polite (#live) and assertive (#alert). Cleared first, then set after a tick, so the same text is announced again.
function announce(msg) {
  const el = $("live");
  el.textContent = "";
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    el.textContent = msg;
  }, 40);
}
function fail(msg) {
  const el = $("alert");
  el.textContent = "";
  setTimeout(() => {
    el.textContent = msg;
  }, 40);
}

/** Re-render and keep keyboard focus: the focused control (found by id or data-fk) and its caret go to the rebuilt element. */
function keepFocus(fn) {
  const a = document.activeElement,
    key = a && a !== document.body ? window.WingmanHome.focusKey(a) : "";
  let s = null,
    e = null;
  try {
    if (a && typeof a.selectionStart === "number") {
      s = a.selectionStart;
      e = a.selectionEnd;
    }
  } catch {
    /* not a text field */
  }
  fn();
  if (!key) return;
  const n = document.getElementById(key) || document.querySelector(`[data-fk="${key}"]`);
  if (n && n !== a && n.focus) {
    n.focus({ preventScroll: true });
    if (s != null) {
      try {
        n.setSelectionRange(s, e);
      } catch {
        /* not a text field */
      }
    }
  }
}

/* ---------- text: bidi + highlight ---------- */
// Hebrew anywhere in the line = RTL (an English term at the start must not flip the line); no Hebrew = LTR.
const HEB = /[֐-׿]/;
const dirOf = (t) => (HEB.test(String(t)) ? "rtl" : /[A-Za-z]/.test(String(t)) ? "ltr" : "auto");
const langOf = (t) => (HEB.test(String(t)) ? "he" : null);
/** Latin/number/email/URL tokens inside Hebrew text keep their own direction (bdi dir=ltr). */
function rich(text) {
  const s = String(text);
  if (!HEB.test(s)) return [s];
  return window.WingmanBidi.splitBidi(s).map((seg) => (seg.ltr ? h("bdi", { dir: "ltr" }, seg.text) : seg.text));
}
/** Text as nodes with the search term wrapped in <mark>. Each non-matching piece still goes through rich() so English terms in Hebrew keep their direction. Case-insensitive; text only, no HTML. */
function hlNodes(text, q) {
  const s = String(text),
    needle = (q || "").trim();
  if (!needle) return rich(s);
  const out = [];
  const lo = s.toLowerCase(),
    nl = needle.toLowerCase();
  let i = 0;
  for (;;) {
    const j = lo.indexOf(nl, i);
    if (j < 0) {
      out.push(...rich(s.slice(i)));
      break;
    }
    if (j > i) out.push(...rich(s.slice(i, j)));
    out.push(h("mark", {}, s.slice(j, j + nl.length)));
    i = j + nl.length;
  }
  return out;
}
// Block of call text: dir/lang set per text (a Hebrew line is rtl even if it starts with English), content via hlNodes.
const textEl = (tag, cls, text, q) => h(tag, { class: cls, dir: dirOf(text), lang: langOf(text) }, hlNodes(text, q));

/* ---------- formatting ---------- */
const pad = (n) => String(n).padStart(2, "0");
const mmss = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const tm = (t) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dayStart = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
function dayLabel(t) {
  const diff = Math.round((dayStart(Date.now()) - dayStart(t)) / 86400000);
  if (diff === 0) return T("day.today");
  if (diff === 1) return T("day.yesterday");
  return fullDay(t);
}
const fullDay = (t) => {
  const d = new Date(t);
  if (WingmanI18n.lang === "he")
    return new Intl.DateTimeFormat("he", {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
    }).format(d);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}` + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
};
/** Duration as "<1 min", "12 min" or "1 h 05 min". */
function mins(ms) {
  const m = Math.round(ms / 60000);
  if (ms < 30000) return T("dur.lt1");
  if (m < 60) return T("dur.min", { n: Math.max(1, m) });
  return T("dur.hmin", { h: Math.floor(m / 60), m: pad(m % 60) });
}
const usd = (n) => (n < 0.01 ? "$" + n.toFixed(4) : "$" + n.toFixed(2));
/** The other side's label: their name, "Speaker 2" when voices are told apart (stt.speakers), else "Them". */
const speakerName = (l, names) =>
  Number.isInteger(l?.spk) && names && Object.hasOwn(names, l.spk)
    ? typeof names[l.spk] === "string" && names[l.spk]
      ? names[l.spk].slice(0, 40)
      : T("cv.speaker", { n: l.spk })
    : speakerLabel(l);
const speakerLabel = (l) =>
  typeof l?.name === "string" && l.name ? l.name.slice(0, 40) : Number.isInteger(l?.spk) ? T("cv.speaker", { n: l.spk }) : T("cv.them");
const sec = (ms) => (ms == null || isNaN(ms) ? "-" : T("cv.sec", { n: (ms / 1000).toFixed(2) }));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
// Nearest-rank percentile of the numbers in arr (nulls/NaN ignored); null when empty.
const pct = (arr, p) => {
  const a = arr.filter((x) => x != null && !isNaN(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  return a[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)];
};
const tone = (v, good, ok) => (v == null ? "" : v <= good ? "lat-good" : v <= ok ? "lat-ok" : "lat-bad");
const toneWord = (v, good, ok) => (v == null ? "" : T(v <= good ? "cv.fast" : v <= ok ? "cv.ok" : "cv.slow"));
const TARGET = 2,
  GATE_CALLS = 5; // gate: 2+ useful cards per hour, decided after 5 rated live calls

const meter = (frac, cls, mark) => {
  const i = h("i", { class: cls || "" });
  i.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + "%";
  const m = h("span", { class: "meter", "aria-hidden": "true" }, i);
  if (mark != null) {
    const u = h("u");
    u.style.insetInlineStart = Math.round(mark * 100) + "%";
    m.append(u);
  }
  return m;
};

// All view state in one place. `gen` is bumped on every navigation so a slow async load (openCall) can tell it is stale; `sq` does the same for search.
const state = {
  calls: [],
  view: "home",
  call: null,
  view0: "home",
  id: null,
  tab: "followup",
  sub: "review",
  detail: null,
  search: "",
  hits: null,
  sq: 0,
  gen: 0,
  filter: "all",
  sel: null,
  lastId: null,
  hl: "",
  line: null,
};
const pendingOf = (c) => Math.max(0, c.cardsTotal - c.rated);

/* ---------- shell: nav + global pending chip ---------- */
/** Mark the current nav button (a call view counts as Calls). */
function setNav() {
  const defs = [
    ["nav-home", "home", T("nav.home"), "home"],
    ["nav-list", "inbox", T("nav.calls"), "calls"],
    ["nav-settings", "settings", T("nav.settings"), "settings"],
  ];
  const cur = state.view === "call" ? "inbox" : state.view;
  for (const [id, v, label, icon] of defs) {
    const b = $(id);
    b.textContent = "";
    b.append(ico(icon), h("span", { class: "lab" }, label));
    b.setAttribute("aria-label", label);
    if (cur === v) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
}
/** Reload the call list from disk. Callers redraw; a rejection means the list could not be read. */
async function loadList() {
  state.calls = await api.listCalls();
}
// body[data-ready] is for snapshot tests: window.cjs waits for "1" before taking the picture.
const ready = () => {
  document.body.dataset.ready = "1";
};
const busy = () => {
  document.body.dataset.ready = "0";
};
function focusTop() {
  const t = $("main").querySelector("h1");
  if (t) {
    t.setAttribute("tabindex", "-1");
    t.focus({ preventScroll: true });
  }
}

/* ---------- usefulness gate ---------- */
// The gate: live calls only, needs TARGET useful cards/hour over GATE_CALLS rated calls.
function gateStats() {
  const live = state.calls.filter((c) => c.mode === "live" && c.rated > 0);
  const hours = live.reduce((a, c) => a + c.hours, 0),
    useful = live.reduce((a, c) => a + c.useful, 0),
    rated = live.reduce((a, c) => a + c.rated, 0);
  return { n: live.length, hours, useful, rated, ph: hours ? useful / hours : null };
}
function gateStrip() {
  const g = gateStats(),
    ok = g.ph != null && g.ph >= TARGET,
    none = g.ph == null,
    final = g.n >= GATE_CALLS;
  const scale = Math.max(TARGET * 2, Math.ceil((g.ph || 0) * 1.15));
  const verdict = none ? T("ug.noRatings") : final ? (ok ? T("ug.passed") : T("ug.notPassed")) : ok ? T("ug.onTrack", { n: GATE_CALLS }) : T("ug.below");
  const left = Math.max(0, GATE_CALLS - g.n);
  const tick = (TARGET / scale) * 100;
  const lab = h(
    "div",
    { class: "scale", "aria-hidden": "true" },
    h("span", { class: "l" }, "0"),
    h("span", { class: "t" }, T("ug.needed", { n: TARGET })),
    h("span", { class: "r" }, String(scale)),
  );
  lab.querySelector(".t").style.insetInlineStart = tick + "%";
  lab.querySelector(".l").style.insetInlineStart = "0";
  const el = h(
    "section",
    { class: "gate", "aria-labelledby": "gate-h" },
    h(
      "div",
      { class: "stat" },
      h("h2", { id: "gate-h", class: "label", style: false }, T("ug.title")),
      h("div", { class: "big " + (none ? "muted" : ok ? "good" : "bad") }, none ? "–" : ltr(g.ph.toFixed(1)), h("small", {}, T("ug.perHour"))),
    ),
    h(
      "div",
      { role: "img", "aria-label": none ? T("ug.noRatings") : T("ug.aria", { ph: g.ph.toFixed(1), t: TARGET }) },
      meter(none ? 0 : g.ph / scale, none ? "" : ok ? "good" : "bad", TARGET / scale),
      lab,
    ),
    h(
      "div",
      { class: "facts" },
      h(
        "div",
        { class: "row1" },
        !none && ok ? h("span", { class: "capy", "aria-hidden": "true" }) : null,
        chip(verdict, none ? "" : ok ? "good" : "bad", { dot: true }),
      ),
      h("span", {}, T("ug.rated", { n: g.n, total: GATE_CALLS, useful: g.useful }), h("span", { dir: "auto" }, T("dur.hours", { n: g.hours.toFixed(1) }))),
      h("span", { class: "faint" }, left ? TP("cnt.moreCall", left) : T("ug.final")),
    ),
    h(
      "button",
      { type: "button", class: "btn ghost sm gate-why", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-controls": "gate-pop" },
      ico("help"),
      T("ug.what"),
    ),
  );
  const why = el.querySelector(".gate-why");
  const toggle = (e) => {
    if (e) e.stopPropagation();
    gatePopover(el, why, g, ok, none);
  };
  why.addEventListener("click", toggle);
  return el;
}
/** Close the gate popover (if open), drop its outside-click listener and optionally give focus back to the button. */
function closePopover(restore) {
  const p = $("gate-pop");
  if (!p) return;
  const t = p._trigger;
  p.remove();
  if (t) t.setAttribute("aria-expanded", "false");
  document.removeEventListener("pointerdown", p._outside, true);
  if (restore && t) t.focus();
}
/** Closes the sheets in #pop-slot (the review before Start, the keys sheet). Every view change calls it: a sheet belongs to the view it was opened from. */
function closeSheets() {
  closePrestart();
  closeKeysSheet(false);
}
/** Toggle the "How the usefulness score works" dialog under the usefulness strip. Escape or a click outside closes it. */
function gatePopover(anchor, trigger, g, ok, none) {
  if ($("gate-pop")) {
    closePopover(true);
    return;
  }
  const first = state.calls.find((c) => !c.crashed && pendingOf(c) > 0);
  const pop = h(
    "div",
    { id: "gate-pop", class: "popover", role: "dialog", "aria-label": T("ug.popTitle"), tabindex: "-1" },
    h("h3", {}, T("ug.popTitle")),
    h("p", {}, T("ug.popBody", { target: TARGET, calls: GATE_CALLS })),
    h(
      "p",
      { class: "sub" },
      none ? T("ug.popNone") : T(ok ? "ug.popAbove" : "ug.popBelow", { useful: g.useful, hours: g.hours.toFixed(1), ph: g.ph.toFixed(1) }),
    ),
    h(
      "div",
      { class: "actions" },
      first
        ? btn(T("ug.rateNext"), {
            cls: "primary sm",
            onclick: () => {
              closePopover();
              openCall(first.id, { tab: "rate", filter: "unrated" });
            },
          })
        : null,
      btn(T("ug.close"), { cls: "sm", onclick: () => closePopover(true) }),
    ),
  );
  pop._trigger = trigger;
  trigger.setAttribute("aria-expanded", "true");
  anchor.after(pop);
  pop._outside = (e) => {
    if (!pop.contains(e.target) && !anchor.contains(e.target)) closePopover(false);
  };
  document.addEventListener("pointerdown", pop._outside, true);
  pop.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closePopover(true);
    }
  });
  pop.focus({ preventScroll: true });
}

/* ---------- inbox ---------- */
/** What is waiting on a saved call: crashed, cards to rate, summary ready. Each chip is a link into the right tab. */
function waitingChips(c) {
  const out = [],
    p = pendingOf(c);
  const stop = (fn) => (e) => {
    e.stopPropagation();
    fn();
  };
  if (c.crashed)
    out.push(
      linkChip(
        [h("span", { class: "dot" }), T("calls.crashed")],
        "bad",
        stop(() => openCall(c.id, {})),
        T("calls.crashedOpen"),
      ),
    );
  if (!c.crashed && p)
    out.push(
      linkChip(
        [h("span", { class: "ctr" }, p), " " + T("calls.toRate")],
        "warn",
        stop(() => openCall(c.id, { tab: "rate", filter: "unrated" })),
        T("calls.toRateOpen", { n: p }),
      ),
    );
  if (!c.crashed && c.hasSummary)
    out.push(
      linkChip(
        T("calls.followReady"),
        "info",
        stop(() => openCall(c.id, { tab: "followup" })),
        T("calls.followReadyOpen"),
      ),
    );
  return out.length ? out : [h("span", { class: "faint" }, "–")];
}
function callTable(rows, label) {
  const th = (t, c) => h("th", { scope: "col", class: c || "" }, t);
  return h(
    "div",
    { class: "tblwrap" },
    h(
      "table",
      { "aria-label": label },
      h("thead", {}, h("tr", {}, th(T("calls.col.when")), th(T("calls.col.length"), "w-len"), th(T("calls.col.todo")), th(T("calls.col.useful"), "num w-num"))),
      h(
        "tbody",
        {},
        rows.map((c) => {
          const ph = c.rated ? c.perHour : null;
          const go = () => openCall(c.id, {});
          const tr = h(
            "tr",
            { class: "go" + (state.lastId === c.id ? " sel" : ""), "data-id": c.id, onclick: go },
            h(
              "td",
              {},
              h(
                "button",
                {
                  type: "button",
                  class: "rowlink",
                  onclick: (e) => {
                    e.stopPropagation();
                    go();
                  },
                },
                c.name ? h("span", { class: "cname", dir: "auto" }, c.name) : null,
                dayLabel(c.startedAt),
                h("span", { class: "tm" }, tm(c.startedAt)),
              ),
            ),
            h("td", { class: "w-len" }, c.crashed && c.durationMs < 1000 ? h("span", { class: "faint" }, "–") : h("span", { dir: "auto" }, mins(c.durationMs))),
            h("td", {}, h("div", { class: "wait" }, waitingChips(c))),
            h(
              "td",
              { class: "num val w-num " + (ph == null ? "faint" : c.mode !== "live" ? "muted" : ph >= TARGET ? "good" : "bad") },
              ph == null ? "–" : ltr(ph.toFixed(1)),
            ),
          );
          return tr;
        }),
      ),
    ),
  );
}
function nextUpCard() {
  const c = state.calls.find((x) => !x.crashed && (pendingOf(x) > 0 || x.hasSummary));
  if (!c)
    return h(
      "section",
      { class: "nextup clear", "aria-label": T("calls.nextUp") },
      h("span", { class: "capy", "aria-hidden": "true" }),
      h(
        "div",
        {},
        h("div", { class: "eyebrow" }, T("calls.nextUp")),
        h("div", { class: "title" }, T("calls.caughtUp")),
        h("div", { class: "sub" }, T("calls.caughtUpNote")),
      ),
    );
  const p = pendingOf(c);
  const tab = c.hasSummary ? "followup" : "rate";
  const go = () => openCall(c.id, { tab, filter: tab === "rate" ? "unrated" : undefined });
  return h(
    "section",
    { class: "nextup", "aria-label": T("calls.nextUp") },
    h(
      "div",
      { class: "grow" },
      h("div", { class: "eyebrow" }, T("calls.nextUp")),
      h("div", { class: "title", dir: "auto" }, `${c.name ? c.name + " · " : ""}${dayLabel(c.startedAt)} ${tm(c.startedAt)} · ${mins(c.durationMs)}`),
      h(
        "div",
        { class: "why" },
        p ? chip(TP("cnt.cardToRate", p), "warn", { dot: true }) : null,
        c.hasSummary ? chip(T("calls.followReady"), "info", { dot: true }) : null,
      ),
    ),
    h("button", { type: "button", class: "btn primary", onclick: go }, T("calls.review"), ico("chevron")),
  );
}
/** The Calls list: next-up card, gate strip, transcript search (debounced; stale answers dropped via state.sq), live and practice tables. restoreFocus puts focus back on the last opened row. */
function viewInbox(restoreFocus) {
  state.view = "inbox";
  closePopover(false);
  closeSheets();
  state.gen++;
  setNav();
  busy();
  const main = $("main");
  main.textContent = "";
  if (!state.calls.length) {
    main.append(
      h("h1", { class: "sr" }, T("calls.title")),
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, T("calls.none")),
        h("span", {}, T("calls.noneNote")),
        btn(T("calls.goHome"), { icon: "home", cls: "primary", onclick: () => viewHome() }),
        btn(T("calls.refresh"), {
          icon: "refresh",
          onclick: async () => {
            await loadList();
            viewInbox();
            announce(T("calls.refreshed"));
          },
        }),
      ),
    );
    return ready();
  }
  const input = h("input", {
    type: "search",
    id: "q",
    placeholder: T("calls.search"),
    value: state.search,
    "aria-label": T("calls.search"),
    "aria-keyshortcuts": "/",
  });
  const out = h("div", { id: "inbox-out" });
  const count = h("span", { class: "sub", id: "count" });
  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value;
      state.search = q;
      const my = ++state.sq;
      if (!q.trim()) {
        state.hits = null;
        draw();
        return;
      }
      let hits = [];
      try {
        hits = await api.searchCalls(q);
      } catch (e) {
        fail(T("calls.searchFailed", { why: e.message }));
      }
      if (my !== state.sq) return; // stale response
      state.hits = hits;
      draw();
      announce(TP("cnt.callMatch", hits.length));
    }, 200);
  });
  main.append(
    h("div", { class: "page-head" }, h("h1", {}, T("calls.title"))),
    nextUpCard(),
    ...(gateStats().ph == null ? [] : [gateStrip()]), // shown after the first rating
    h(
      "div",
      { class: "bar" },
      h("div", { class: "search" }, ico("search"), input),
      btn("", {
        icon: "refresh",
        cls: "icon ghost",
        aria: T("calls.refreshAria"),
        title: T("calls.refresh"),
        onclick: async () => {
          await loadList();
          viewInbox();
          announce(T("calls.refreshed"));
        },
      }),
      count,
    ),
    out,
  );
  function draw() {
    out.textContent = "";
    if (state.hits) {
      const byId = new Map(state.calls.map((c) => [c.id, c]));
      const hits = state.hits.filter((x) => byId.has(x.id)).sort((a, b) => byId.get(b.id).startedAt - byId.get(a.id).startedAt);
      count.textContent = TP("cnt.callMatch", hits.length);
      if (!hits.length) {
        out.append(h("div", { class: "tblwrap" }, h("div", { class: "empty", dir: "auto" }, T("calls.noMatch", { q: state.search.trim() }))));
        return;
      }
      out.append(
        h(
          "div",
          { class: "results", role: "list", "aria-label": T("calls.results") },
          hits.map((x) => {
            const c = byId.get(x.id);
            return h(
              "button",
              {
                type: "button",
                role: "listitem",
                class: "result",
                onclick: () => openCall(x.id, { tab: "transcript", line: x.line, hl: state.search.trim() }),
              },
              h(
                "span",
                { class: "when" },
                c.name ? h("span", { class: "cname", dir: "auto" }, c.name) : null,
                dayLabel(c.startedAt),
                " ",
                h("span", { class: "tm" }, tm(c.startedAt)),
              ),
              textEl("span", "snip", x.text, state.search.trim()),
              h("span", { class: "chip mono" }, mmss(x.at)),
            );
          }),
        ),
      );
      return;
    }
    const live = state.calls.filter((c) => c.mode === "live" || c.crashed),
      practice = state.calls.filter((c) => c.mode !== "live" && !c.crashed);
    count.textContent = TP("cnt.call", state.calls.length);
    out.append(live.length ? callTable(live, T("calls.title")) : h("div", { class: "tblwrap" }, h("div", { class: "empty" }, T("calls.noLive"))));
    if (practice.length) {
      const d = h(
        "details",
        { class: "collapsed" },
        h("summary", {}, ico("chevron"), T("calls.practiceN", { n: practice.length }), h("span", { class: "faint" }, T("calls.practiceNote"))),
        callTable(practice, T("calls.practice")),
      );
      out.append(d);
    }
  }
  draw();
  ready();
  if (restoreFocus && state.lastId) {
    const r = main.querySelector(`tr[data-id="${state.lastId}"] .rowlink`);
    if (r) {
      r.focus();
      return;
    }
  }
  focusTop();
}

/* ---------- opening a call ---------- */
// Old tab names (from earlier versions, links and ?tab= snapshot aids) mapped to the current five.
const OLD_TABS = { summary: "followup", cards: "rate", side: "rate", speed: "details", cost: "details", events: "details" };
const TABS = [
  ["followup", "Summary", "follow"],
  ["rate", "Rate", "rate"],
  ["transcript", "Transcript", "transcript"],
  ["missed", "Missed questions", "missed"],
  ["details", "Details", "details"],
];
/** Turn a tab name plus optional extra (filter, line number or sub-tab) into { tab, filter?, line?, sub? }. tab is null when unknown. */
function normTab(t, x) {
  if (!t) return { tab: null };
  const o = { tab: OLD_TABS[t] || t };
  if (t === "side") o.filter = "side";
  if (t === "speed" || t === "cost" || t === "events" || t === "review") o.sub = t;
  if (o.tab === "rate" && /^(unrated|side|rated|useful)$/.test(x || "")) o.filter = x;
  if (o.tab === "transcript" && /^\d+$/.test(x || "")) o.line = +x;
  if (o.tab === "details" && /^(review|speed|cost|events)$/.test(x || "")) o.sub = x;
  if (!TABS.some((x2) => x2[0] === o.tab)) o.tab = null;
  return o;
}
// The result first: the follow-up if there is a summary. Else Rate if a live call has unrated cards, else the transcript.
function defaultTab(d) {
  const s = d.summary;
  if (d.callSummary) return "followup";
  if (s.mode === "live" && pendingOf(s) > 0) return "rate";
  return "transcript";
}
/** Load one call and show it. o: { tab, filter, sub, line, hl }. A newer navigation while loading wins (state.gen). */
async function openCall(id, o = {}) {
  closePopover(false);
  closeSheets();
  state.view = "call";
  state.id = id;
  state.lastId = id;
  state.sel = null;
  state.hl = o.hl || "";
  state.line = o.line == null ? null : o.line;
  setNav();
  busy();
  const gen = ++state.gen,
    main = $("main");
  main.textContent = "";
  main.append(h("div", { class: "loading", role: "status" }, T("call.loading")));
  let d;
  try {
    d = await api.getCall(id);
  } catch (e) {
    if (gen === state.gen) {
      main.textContent = "";
      main.append(errorState(T("call.openFailed"), () => openCall(id, o), backToList));
      ready();
      focusTop();
    }
    return;
  }
  if (gen !== state.gen) return;
  state.detail = d;
  const tab = o.tab && TABS.some((t) => t[0] === o.tab) ? o.tab : defaultTab(d);
  state.filter = o.filter || (tab === "rate" && pendingOf(d.summary) > 0 ? "unrated" : "all");
  if (o.sub) state.sub = o.sub;
  renderCall(tab);
}

/* ---------- call view shell ---------- */
// "side" cards (turnId "side") are extra notes, not answers to a question: kept out of the main card list and of the live view.
const visibleCards = (d) => d.cards.filter((c) => c.turnId !== "side" && !c.health);
const sideCards = (d) => d.cards.filter((c) => c.turnId === "side" && !c.health);
const rateable = (c) => c.badge !== "info" && !c.health;
// Time of the first card (prepared, stall or AI) for a question's latency row, or null if none was shown.
const firstCard = (l) => {
  const ts = [l.bankAt, l.stallAt, l.cardAt].filter(Boolean);
  return ts.length ? Math.min(...ts) : null;
};
const t0Of = (d) => Date.parse(d.meta.startedAt) || (d.transcript[0] && d.transcript[0].t) || 0;
function allCards(d) {
  return d.cards
    .filter((c) => !c.health)
    .map((c, i) => [c, i])
    .sort((a, b) => (a[0].t || 0) - (b[0].t || 0) || a[1] - b[1])
    .map((x) => x[0]);
}

/** Draw the call page (header, stats line, tab bar) and open `tab`. Crashed and empty calls get a calm message instead of tabs. */
function renderCall(tab) {
  const d = state.detail,
    s = d.summary,
    main = $("main");
  main.textContent = "";
  const empty = !d.transcript.length && !d.events.length && !d.cards.length;
  const back = btn(T("call.back"), { icon: "back", cls: "ghost sm", onclick: backToList, title: T("call.backTitle") });
  // The call that is running right now is deleted with "Delete this call" in the call panel, never from here (the handler refuses it too).
  const isLive = !!(state.call && state.call.running && state.call.callId === state.id && state.call.phase !== "idle");
  const delBtn = isLive ? null : btn(T("call.delete"), { icon: "trash", cls: "danger sm", onclick: deleteCurrent });
  const title = s.name ? `${s.name} · ${fullDay(s.startedAt)}, ${tm(s.startedAt)}` : `${fullDay(s.startedAt)}, ${tm(s.startedAt)}`;
  if (s.crashed && empty && !d.audio) {
    main.append(
      h("div", { class: "crumb", id: "callview" }, back),
      h(
        "div",
        { class: "callcrash" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h1", { class: "sr" }, title),
        h("h2", {}, T("call.crashedTitle")),
        h("span", {}, T("call.crashedNote")),
        h("span", { class: "faint" }, title),
        isLive ? null : btn(T("call.delete"), { icon: "trash", cls: "danger", onclick: deleteCurrent }),
      ),
    );
    ready();
    focusTop();
    return;
  }
  const chips = h(
    "span",
    { class: "chips" },
    chip(s.mode === "live" ? T("call.real") : T("call.practice"), s.mode === "live" ? "good" : "", { dot: true }),
    s.profile ? chip(s.profile, "", { mono: true }) : null,
    s.noAi ? chip(T("call.noAi")) : null,
  );
  main.append(
    h(
      "div",
      { id: "callview" },
      h("div", { class: "crumb" }, back, h("span", { class: "grow" }), empty ? null : delBtn),
      h("div", { class: "callhead" }, h("h1", {}, title), chips),
      h("p", { class: "statsline", id: "stats" }),
      s.crashed
        ? h("div", { class: "afterbar", role: "status", id: "stopped-early" }, ico("warning"), h("div", { class: "grow" }, T("call.stoppedEarly")))
        : null,
    ),
  );
  renderStats();
  const sound = isLive ? null : audioBar(d, state.id); // also for a call with no transcript: that is when the sound matters most
  if (sound) $("callview").append(sound);
  if (empty) {
    $("callview").append(
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, T("call.nothing")),
        h("span", {}, T("call.nothingNote")),
        isLive ? null : btn(T("call.delete"), { icon: "trash", cls: "danger", onclick: deleteCurrent }),
      ),
    );
    ready();
    focusTop();
    return;
  }
  const tabs = h(
    "div",
    { class: "tabs", role: "tablist", "aria-label": T("tab.aria"), id: "tabs" },
    TABS.map(([k, t, ic], i) =>
      h(
        "button",
        {
          type: "button",
          role: "tab",
          id: "tab-" + k,
          "data-tab": k,
          "aria-controls": "pane",
          "aria-selected": "false",
          tabindex: "-1",
          "aria-keyshortcuts": String(i + 1),
          onclick: () => setTab(k, {}, true),
        },
        ico(ic),
        h("span", {}, T("tab." + k)),
        h("span", { class: "n", "aria-hidden": "true" }),
      ),
    ),
  );
  tabs.addEventListener("keydown", (e) => {
    const ks = TABS.map((t) => t[0]),
      i = ks.indexOf(state.tab);
    let j = -1;
    const next = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight"; // the next tab is to the left in Hebrew
    if (e.key === next) j = (i + 1) % ks.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") j = (i - 1 + ks.length) % ks.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = ks.length - 1;
    if (j >= 0) {
      e.preventDefault();
      setTab(ks[j], {}, true);
      $("tab-" + ks[j]).focus();
    }
  });
  $("callview").append(tabs, h("div", { id: "pane", role: "tabpanel", tabindex: "-1" }));
  setTab(tab, { line: state.line }, false);
  $("tab-" + tab).focus({ preventScroll: true });
  ready();
}
function backToList() {
  loadList()
    .then(() => viewInbox(true))
    .catch(() => showListError());
}
async function deleteCurrent() {
  const id = state.id;
  let ok = false;
  try {
    ok = await api.deleteCall(id);
  } catch (e) {
    fail(T("call.deleteFailed", { why: e.message }));
    return;
  }
  if (ok) {
    state.lastId = null;
    await loadList();
    viewInbox();
    announce(T("call.deleted"));
  }
}

/** Refresh the stats line and the tab badges after anything changes (a rating, for example). */
function renderStats() {
  const el = $("stats");
  if (!el) return;
  const d = state.detail,
    s = d.summary,
    p = pendingOf(s);
  el.textContent = "";
  const stat = (text, filter, aria) =>
    h("button", { type: "button", class: "statlink", onclick: () => setTab("rate", { filter }, true), "aria-label": aria }, text);
  const parts = [h("b", { dir: "auto" }, mins(s.durationMs))];
  if (s.cardsTotal)
    parts.push(
      stat(TP("cnt.card", s.cardsTotal), "all", T("call.cardsAria", { cards: TP("cnt.card", s.cardsTotal) })),
      stat(T("call.ratedN", { n: s.rated }), "rated", T("call.ratedAria", { n: s.rated })),
      stat(T("call.usefulN", { n: s.useful }), "useful", T("call.usefulAria", { n: s.useful })),
    );
  else parts.push(T("call.noCards"));
  parts.forEach((x, i) => {
    if (i) el.append(h("span", { class: "sep", "aria-hidden": "true" }, "·"));
    el.append(x);
  });
  if (p)
    el.append(
      linkChip(
        [h("span", { class: "ctr" }, p), " " + T("calls.toRate")],
        "warn",
        () => setTab("rate", { filter: "unrated" }, true),
        T("call.toRateAria", { n: p }),
      ),
    );
  const gaps = d.transcript.filter((r) => r.gap);
  if (gaps.length) {
    const line = d.transcript.indexOf(gaps[0]);
    el.append(linkChip([T("call.gaps", { n: gaps.length })], "warn", () => setTab("transcript", { line }, true), gaps.map(gapText).join(". ")));
  }
  // tab badges
  const set = (k, text, attn) => {
    const t = $("tab-" + k);
    if (!t) return;
    const n = t.querySelector(".n");
    n.textContent = text == null ? "" : String(text);
    n.className = "n" + (attn ? " attn" : "");
  };
  set("followup", d.callSummary ? "✓" : null);
  set("rate", p || (s.cardsTotal ? "✓" : null), !!p);
  set("missed", missedItems(d).length || null);
}

/** Show tab k in #pane. o: { filter, sub, line, keep }. focusPane true moves focus to the tab button when focus was inside the old pane. */
function setTab(k, o = {}, focusPane) {
  const d = state.detail;
  if (!d) return;
  state.tab = k;
  if (o.filter) state.filter = o.filter;
  else if (k === "rate" && !o.keep && !document.querySelector("#pane .ratebar")) state.filter = state.filter || "all";
  if (o.sub) state.sub = o.sub;
  for (const t of document.querySelectorAll("#tabs [role=tab]")) {
    const on = t.dataset.tab === k;
    t.setAttribute("aria-selected", on ? "true" : "false");
    t.tabIndex = on ? 0 : -1;
  }
  const pane = $("pane");
  pane.textContent = "";
  pane.setAttribute("aria-labelledby", "tab-" + k);
  ({ followup: tFollowup, rate: tRate, transcript: tTranscript, missed: tMissed, details: tDetails })[k](pane, d, o);
  if (focusPane === true && document.activeElement && document.activeElement !== document.body && !document.activeElement.closest("#tabs"))
    $("tab-" + k).focus({ preventScroll: true });
}

/* ---------- copy ---------- */
/** Copy button. Uses the main process clipboard (the sandboxed page may not have it), falls back to navigator.clipboard. Shows Copied / Copy failed for ~2 s. */
function copyBtn(label, getText, o = {}) {
  const lab = h("span", {}, label);
  const b = h("button", { type: "button", class: "btn" + (o.cls ? " " + o.cls : ""), "aria-label": o.aria || label }, ico("copy"), lab);
  let timer;
  b.addEventListener("click", async () => {
    let ok = false;
    try {
      ok = await api.copyText(getText());
    } catch {
      try {
        await navigator.clipboard.writeText(getText());
        ok = true;
      } catch {}
    }
    b.replaceChildren(ico(ok ? "check" : "warning"), lab);
    lab.textContent = T(ok ? "cv.copied" : "cv.copyFailed");
    if (ok) announce(T("cv.copiedWhat", { what: o.what || T("cv.text") }));
    else fail(T("cv.copyFailed"));
    clearTimeout(timer);
    timer = setTimeout(() => {
      b.replaceChildren(ico("copy"), lab);
      lab.textContent = label;
    }, 1800);
  });
  return b;
}

/* ---------- Follow-up ---------- */
const SKIP_WHY = ["discard", "crashed", "no-ai", "disabled", "empty", "cost-cap", "user"]; // why.<reason> in the string catalogs
function summaryWhy(d) {
  const ev = d.events.filter((e) => e.type === "summary.skipped" || e.type === "summary.error").at(-1);
  if (!ev) return "";
  if (ev.type === "summary.error") return T("why.failed", { why: String(ev.error || "").slice(0, 160) });
  const r = String(ev.reason || "");
  return r.startsWith("short") ? T("why.short") : SKIP_WHY.includes(r) ? T("why." + r) : "";
}
// Placeholder the summary writes where it lacks a fact (Hebrew "to fill in"); shown highlighted in the email. One capture group so split() keeps the matches.
// Next-step owners are stored in Hebrew (summary.json). `lang`: the window's language, or the call's for copied text.
const WHO_KEY = { אני: "cv.me", לקוח: "cv.client", "הצד השני": "cv.otherSide" };
const whoLabel = (w, lang = WingmanI18n.lang) => (Object.hasOwn(WHO_KEY, w) ? WingmanI18n.t(lang, WHO_KEY[w]) : w);
const PH = /(\[(?:להשלים|fill in)[^\]\n]*\])/;
/** Email draft as one div per line, each with its own direction (mixed Hebrew/English drafts) and placeholders highlighted. */
function emailLines(text) {
  return text.split("\n").map((ln) => {
    if (!ln.trim()) return h("div", { class: "eline gap" });
    const kids = ln.split(PH).flatMap((p, i) => (i % 2 ? [h("mark", { class: "ph" }, p)] : rich(p)));
    return h("div", { class: "eline", dir: dirOf(ln), lang: langOf(ln) }, kids);
  });
}
// Next-step checkboxes are a per-viewer convenience: kept in localStorage per call id, never sent anywhere. Reads/writes can fail (private mode), so they are wrapped.
const stepsKey = (id) => "wm.steps." + id;
function loadSteps(id) {
  try {
    const a = JSON.parse(localStorage.getItem(stepsKey(id)) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function saveSteps(id, a) {
  try {
    localStorage.setItem(stepsKey(id), JSON.stringify(a));
  } catch {}
}

/** "Write summary" for a call without one: one small AI call on the saved transcript (the same as `wingman calls summary <id> --generate`). */
function writeSummaryBtn(label = "fu.write") {
  const id = state.id,
    b = btn(T(label), {
      id: "write-summary",
      cls: "primary",
      onclick: async () => {
        b.disabled = true;
        b.querySelector("span").textContent = T("fu.writingBtn");
        let r;
        try {
          r = await api.writeSummary(id);
        } catch (e) {
          r = { ok: false, error: String(e.message || e) };
        }
        if (state.id !== id) return;
        if (r && r.ok) {
          openCall(id, { tab: "followup" });
          return;
        }
        b.disabled = false;
        b.querySelector("span").textContent = T(label);
        fail(r && r.error === "preview" ? T("cv.previewNoWrite") : (r && r.error) || T("cv.writeFailed"));
      },
    });
  return b;
}
// Tab renderers below (tFollowup, tRate, tTranscript, tMissed, tDetails) all take (pane, detail, opts) and fill the pane.
/** While a background process writes the summary, look every few seconds and redraw the tab once it is done. */
function awaitSummary(id) {
  setTimeout(async () => {
    if (state.id !== id || !$("summary-view")) return;
    const d = await api.getCall(id).catch(() => null);
    if (state.id !== id || !$("summary-view")) return;
    if (d && d.summaryPending) awaitSummary(id);
    else openCall(id, { tab: "followup" });
  }, 5000);
}
function tFollowup(pane, d) {
  const s = d.callSummary,
    box = h("div", { class: "pane", id: "summary-view" });
  pane.append(box);
  if (!s) {
    const why = summaryWhy(d);
    if (d.summaryPending) awaitSummary(state.id);
    box.append(
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, d.summaryPending ? T("fu.writing") : T("fu.noSummary")),
        d.summaryPending ? h("span", {}, T("fu.writingNote")) : why ? h("span", {}, why) : null,
        d.summaryPending ? null : writeSummaryBtn(),
      ),
      saveRow(d, "summary") || "",
      (typeof afterMemory === "function" && afterMemory(d)) || "", // the open loops and a draft from the call notes, even when no summary was written
    );
  } else {
    // the headings fit the kind of call: "Blockers" for a team, "Ticket facts" for support (shared/callkinds.js)
    const kind = (d.callFrame && d.callFrame.frame.kind) || (d.memory && d.memory.kind) || "";
    const heads = WingmanKinds.headings(kind);
    const head = (k, lang = WingmanI18n.lang) => heads[k][lang === "he" ? "he" : "en"];
    const list = (items) =>
      h(
        "ul",
        { class: "bul" },
        items.map((t) => h("li", { dir: dirOf(t), lang: langOf(t) }, rich(t))),
      );
    const none = (t) => h("div", { class: "muted" }, t);
    const sec = (title, body, n) => h("section", {}, h("h2", {}, title, n ? h("span", { class: "n" }, n) : null), body);
    // next steps checklist, state in localStorage per call
    const done = loadSteps(state.id);
    const stepsUl = h("ul", { class: "steps" });
    const progress = h("span", { class: "n" });
    const upd = () => {
      const c = s.nextSteps.filter((_, i) => done[i]).length;
      progress.textContent = T("cv.stepsDone", { c, n: s.nextSteps.length });
    };
    // n.who holds the stored Hebrew labels for the user and the client; the chips show English names. Other names are shown as stored.
    s.nextSteps.forEach((n, i) => {
      const cb = h("input", { type: "checkbox", id: "step-" + i });
      cb.checked = !!done[i];
      const row = h(
        "label",
        { class: "step" + (done[i] ? " done" : ""), for: "step-" + i },
        cb,
        chip(whoLabel(n.who), n.who === "אני" ? "me" : "info"),
        h(
          "span",
          { class: "what", dir: dirOf(n.what), lang: langOf(n.what) },
          rich(n.what),
          n.when ? h("span", { class: "when", dir: dirOf(n.when), lang: langOf(n.when) }, n.when) : null,
        ),
      );
      cb.addEventListener("change", () => {
        done[i] = cb.checked;
        saveSteps(state.id, done);
        row.classList.toggle("done", cb.checked);
        upd();
        announce(T(cb.checked ? "cv.done" : "cv.reopened", { what: n.what.slice(0, 60) }));
      });
      stepsUl.append(h("li", {}, row));
    });
    upd();
    // Copied text is for the people of the call: its headings are in the call's language, not the window's.
    const callLang = langOf([...s.summary, ...s.decisions, ...s.openQuestions, ...s.nextSteps.map((n) => n.what)].join(" ")) || "en";
    const stepsText = () => s.nextSteps.map((n) => `- [ ] ${whoLabel(n.who, callLang)}: ${n.what}${n.when ? " (" + n.when + ")" : ""}`).join("\n");
    const email = s.followUpEmail || "";
    const phN = (email.match(/\[(?:להשלים|fill in)[^\]\n]*\]/g) || []).length || s.guardReplaced || 0;
    const summaryText = () =>
      [
        ["summary", s.summary.join("\n")],
        ["decisions", s.decisions.map((x) => "- " + x).join("\n")],
        ["nextSteps", stepsText()],
        ["openQuestions", s.openQuestions.map((x) => "- " + x).join("\n")],
      ]
        .filter(([, body]) => body)
        .map(([key, body]) => head(key, callLang) + ":\n" + body)
        .join("\n\n");
    const todo = allCards(d)
      .filter((c) => rateable(c) && !d.tags[c.id])
      .slice(0, 3);
    const aside = h(
      "aside",
      { class: "emailbox", "aria-label": T("fu.emailTitle") },
      h("div", { class: "eh" }, h("h2", {}, T("fu.emailTitle"))),
      phN ? h("div", { class: "warnrow" }, chip(TP("cnt.placeholder", phN), "warn", { icon: "warning" })) : null,
      email ? h("div", { class: "email" }, emailLines(email)) : h("div", { class: "email muted" }, T("fu.noDraft")),
      s.model === "memory" ? null : h("div", { class: "foot" }, T("fu.aiNote")),
    );
    if (s.model === "memory")
      box.append(
        h(
          "div",
          { class: "warnrow", id: "summary-from-notes", role: "status" },
          ico("warning"),
          h("span", {}, T("fu.fromNotes")),
          writeSummaryBtn("fu.writeAgain"),
        ),
      );
    box.append(
      h(
        "div",
        { class: "postcall" },
        email ? copyBtn(T("fu.copyEmail"), () => email, { cls: "primary lg", what: T("cv.email") }) : null,
        copyBtn(T("fu.copySummary"), summaryText, { cls: "lg", what: T("cv.summaryWhat") }),
        !d.callFrame && WingmanKinds.isKind(kind) ? chip(T("kind." + kind), "info", { dot: true }) : null,
      ),
      saveRow(d, "summary"),
      h(
        "div",
        { class: "fu" },
        h(
          "div",
          { class: "fu-main" },
          sec(head("summary"), s.summary.length ? list(s.summary) : none(T("fu.none"))),
          sec(head("decisions"), s.decisions.length ? list(s.decisions) : none(T("fu.noDecisions")), s.decisions.length || null),
          h(
            "section",
            {},
            h(
              "div",
              { class: "rowh" },
              h("h2", {}, head("nextSteps"), s.nextSteps.length ? progress : null),
              h("span", { class: "grow" }),
              s.nextSteps.length ? copyBtn(T("fu.copySteps"), stepsText, { cls: "ghost sm", what: T("cv.nextStepsWhat") }) : null,
            ),
            s.nextSteps.length ? stepsUl : none(T("fu.noSteps")),
          ),
          sec(head("openQuestions"), s.openQuestions.length ? list(s.openQuestions) : none(T("fu.noOpen")), s.openQuestions.length || null),
          frameSection(d),
          typeof afterMemory === "function" ? afterMemory(d) : null, // the notes behind it, after what the user came for
          capturesSection(d),
          todo.length
            ? h(
                "section",
                { class: "rate-opt" },
                h("h2", {}, T("fu.rateCards"), h("span", { class: "n" }, T("fu.optional"))),
                h(
                  "ul",
                  { class: "bul" },
                  todo.map((c) => h("li", { dir: dirOf(c.say || ""), lang: langOf(c.say || "") }, String(c.say || c.question || "").slice(0, 90))),
                ),
                btn(T("fu.rateN", { cards: TP("cnt.card", todo.length) }), {
                  cls: "sm",
                  icon: "rate",
                  onclick: () => setTab("rate", { filter: "unrated" }, true),
                }),
              )
            : null,
        ),
        aside,
      ),
    );
    return;
  }
  const cs = capturesSection(d),
    fs = frameSection(d);
  if (cs || fs) box.append(h("div", { class: "fu-main", style: false }, fs, cs));
}
/** What the call turned out to be about, and how much of its checklist was covered (6/8, with the missed items). */
function frameSection(d) {
  const cf = d.callFrame;
  if (!cf) return null;
  const f = cf.frame,
    all = cf.total > 0 && cf.done === cf.total;
  const head = h(
    "div",
    { class: "rowh" },
    h("h2", {}, T("fu.aboutCall")),
    h("span", { class: "grow" }),
    cf.total ? h("span", { class: "chip " + (all ? "good" : "warn") }, T("fu.covered", { done: cf.done, total: cf.total })) : null,
  );
  const topic = f.topic || "";
  const body = h(
    "div",
    { class: "fr-sum" },
    h(
      "div",
      { class: "fr-line" },
      chip(T("kind." + (WingmanKinds.isKind(f.kind) ? f.kind : "other")), "info", { dot: true }),
      h("span", { class: "fr-topic", dir: dirOf(topic), lang: langOf(topic) }, rich(topic)),
    ),
    f.goal ? h("div", { class: "fr-goal muted", dir: dirOf(f.goal), lang: langOf(f.goal) }, rich(f.goal)) : null,
    cf.total
      ? h(
          "ul",
          { class: "fr-list", "aria-label": T("fu.checklistAria") },
          f.checklist.map((c) =>
            h(
              "li",
              { class: c.done ? "fr-done" : "fr-miss" },
              chip(c.done ? T("fu.coveredChip") : T("fu.missedChip"), c.done ? "good" : "warn"),
              h("span", { dir: dirOf(c.item), lang: langOf(c.item) }, rich(c.item)),
            ),
          ),
        )
      : null,
    cf.missed.length ? h("div", { class: "muted fr-note" }, T("fu.missedNote")) : null,
  );
  return h("section", {}, head, body);
}
/** Values captured on the call (kind + value, copyable) and context notes / client confirmations from events. Null when there are none. */
function capturesSection(d) {
  const ev = d.events.filter((e) => e.type === "context.note" || e.type === "client.confirmed");
  if (!d.captures.length && !ev.length) return null;
  const wrap = h("div", {});
  if (d.captures.length)
    wrap.append(
      h(
        "section",
        {},
        h("h2", {}, T("cv.captured"), h("span", { class: "n" }, d.captures.length)),
        h(
          "div",
          { class: "kv" },
          d.captures.map((c) =>
            h(
              "div",
              { class: "ln" },
              chip(c.kind),
              h("span", { class: "v mono" }, ltr(c.value)),
              copyBtn("", () => String(c.value), { cls: "ghost sm icon", aria: T("cv.copyValue", { kind: c.kind, value: c.value }), what: T("cv.value") }),
            ),
          ),
        ),
      ),
    );
  if (ev.length)
    wrap.append(
      h(
        "section",
        {},
        h("h2", {}, T("cv.notes"), h("span", { class: "n" }, ev.length)),
        h(
          "div",
          { class: "kv" },
          ev.map((e) => {
            const t = e.text || e.note || JSON.stringify(e, (k, v) => (k === "t" || k === "type" ? undefined : v));
            return h(
              "div",
              { class: "ln" },
              chip(T(e.type === "client.confirmed" ? "cv.confirmed" : "cv.note"), e.type === "client.confirmed" ? "good" : ""),
              textEl("span", "v", t),
            );
          }),
        ),
      ),
    );
  return wrap;
}

/* ---------- Rate ---------- */
// Card source labels for the Rate and Transcript tabs (BADGE above has the full legend for the main ones).
const SRC_KINDS = ["me", "bank", "ai", "stall", "tip", "careful", "fix", "warn", "info", "note", "fact", "reminder"];
const srcLabel = (badge) => (SRC_KINDS.includes(badge) ? T("cv.src." + badge) : undefined);
/** Cards for the current Rate filter (all / unrated / rated / useful / side), in time order. */
function filterCards(d) {
  const f = state.filter,
    all = allCards(d);
  return all.filter(
    (c) =>
      f === "all" ||
      (f === "side"
        ? c.turnId === "side"
        : f === "rated"
          ? rateable(c) && !!d.tags[c.id]
          : f === "useful"
            ? rateable(c) && d.tags[c.id] === "y"
            : rateable(c) && !d.tags[c.id]),
  );
}
function filterCounts(d, all, r) {
  return {
    all: all.length,
    unrated: r.filter((c) => !d.tags[c.id]).length,
    rated: r.filter((c) => d.tags[c.id]).length,
    useful: r.filter((c) => d.tags[c.id] === "y").length,
    side: all.filter((c) => c.turnId === "side").length,
  };
}
function ratebar(d) {
  const all = allCards(d),
    r = all.filter(rateable);
  const cnt = filterCounts(d, all, r);
  const seg = h("div", { class: "seg", role: "group", "aria-label": T("rate.filterAria"), id: "seg" });
  for (const [k, t] of [
    ["all", T("rate.all")],
    ["unrated", T("rate.unrated")],
    ["rated", T("rate.rated")],
    ["useful", T("rate.useful")],
    ["side", T("rate.side")],
  ]) {
    seg.append(
      h(
        "button",
        {
          type: "button",
          "data-f": k,
          "aria-pressed": state.filter === k ? "true" : "false",
          onclick: (e) => {
            state.filter = k;
            state.sel = null;
            drawCards();
            announce(T("rate.announce", { filter: t, n: cnt[k] }));
            e.currentTarget.focus();
          },
        },
        t,
        h("span", { class: "c" }, cnt[k]),
      ),
    );
  }
  return h(
    "div",
    { class: "ratebar" },
    seg,
    btn(T("rate.types"), { cls: "ghost sm", icon: "help", title: T("rate.typesTitle"), onclick: () => openShortcuts("types") }),
    h("span", { class: "grow" }),
    h(
      "span",
      { class: "hints", "aria-hidden": "true" },
      h("span", {}, h("kbd", {}, "Y"), T("rate.hintUseful")),
      h("span", {}, h("kbd", {}, "N"), T("rate.hintNot")),
      h("span", {}, h("kbd", {}, "U"), T("rate.hintClear")),
      h("span", {}, h("kbd", {}, "J"), h("kbd", {}, "K"), T("cv.move")),
    ),
  );
}
function refreshSeg() {
  const d = state.detail,
    seg = $("seg");
  if (!seg) return;
  const all = allCards(d),
    r = all.filter(rateable);
  const cnt = filterCounts(d, all, r);
  for (const b of seg.querySelectorAll("button")) b.querySelector(".c").textContent = cnt[b.dataset.f];
}
function tRate(pane, d) {
  const box = h("div", { class: "pane" });
  if (!allCards(d).length) {
    pane.append(
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, T("rate.noCards")),
        h("span", {}, T("rate.noCardsNote")),
      ),
    );
    return;
  }
  box.append(ratebar(d), h("div", { class: "cardlist", id: "cardlist", role: "list", "aria-label": T("cv.cards") }));
  pane.append(box);
  drawCards();
}
/** Open the transcript at the last line spoken at or before this card. */
function jumpToCardTime(c) {
  const d = state.detail,
    rows = d.transcript;
  let line = 0;
  for (let i = 0; i < rows.length; i++) if (rows[i].t <= (c.t || 0)) line = i;
  setTab("transcript", { line }, true);
}
/** One card in the Rate list: text via textEl/rich only, plus Useful / Not useful buttons (roving tabindex; setCur decides which card is tabbable). */
function cardEl(c, d, idx, total) {
  const t0 = t0Of(d),
    rt = h("div", { class: "rate" }),
    say = c.say || "";
  const first = String(say || c.question || "").slice(0, 60);
  if (rateable(c)) {
    const mk = (v, label, key) =>
      h(
        "button",
        {
          type: "button",
          class: v,
          "data-v": v,
          "aria-pressed": "false",
          "aria-label": `${label}: ${first}`,
          tabindex: "-1",
          onclick: () => {
            setCur(c.id, false);
            doRate(c, v, false);
          },
        },
        ico(v === "y" ? "check" : "x"),
        h("span", {}, label),
        h("kbd", { class: "k", "aria-hidden": "true" }, key),
      );
    rt.append(mk("y", T("rate.useful1"), "Y"), mk("n", T("rate.not1"), "N"));
  }
  const el = h(
    "article",
    {
      class: "card " + c.badge + (c.hidden ? " hidden" : ""),
      role: "group",
      "aria-label": T("cv.cardOf", { i: idx + 1, n: total, text: first }),
      tabindex: "-1",
      "data-id": c.id,
      onclick: (e) => {
        if (!e.target.closest("button")) setCur(c.id, false);
      },
    },
    h(
      "div",
      { class: "ch" },
      BADGE[c.badge] ? badgeChip(c.badge, srcLabel(c.badge)) : chip(srcLabel(c.badge) || c.badge, "", { dot: true }),
      c.hidden ? chip(T("cv.hidden") + (c.hiddenReason ? ": " + c.hiddenReason : ""), "") : null,
      c.dim ? chip(T("cv.dimmed")) : null,
      c.t && t0
        ? h(
            "button",
            {
              type: "button",
              class: "jump",
              title: T("cv.showInTranscript"),
              "aria-label": T("cv.showAt", { t: mmss(c.t - t0) }),
              onclick: () => jumpToCardTime(c),
            },
            mmss(c.t - t0),
            ico("jump"),
          )
        : null,
      h("span", { class: "verdict" }),
    ),
    c.question ? textEl("div", "q", c.question) : null,
    textEl("div", "say", say),
    c.facts && c.facts.length
      ? h(
          "ul",
          { dir: dirOf(c.facts[0]) },
          c.facts.map((f) => h("li", { dir: dirOf(f), lang: langOf(f) }, rich(f))),
        )
      : null,
    // card trust: jump to the line it answers, and what the model saw for it (a card from before the record says so)
    trustButtons(c, { onLine: c.question || c.t ? () => trustJump(c) : null }),
    rateable(c) ? rt : null,
  );
  const src = el.querySelector(".chip .dot");
  if (src && !BADGE[c.badge]) src.style.color = "var(--src)";
  paintCard(el, c);
  return el;
}
/** Show the saved verdict on a card (pressed state + label with icon, never colour alone). */
function paintCard(el, c) {
  const v = state.detail.tags[c.id] || null;
  for (const b of el.querySelectorAll(".rate button")) b.setAttribute("aria-pressed", b.dataset.v === v ? "true" : "false");
  const ve = el.querySelector(".verdict");
  ve.textContent = "";
  if (v) {
    ve.className = "verdict " + (v === "y" ? "good" : "bad");
    ve.append(ico(v === "y" ? "check" : "x"), v === "y" ? T("rate.useful1") : T("rate.not1"));
  } else ve.className = "verdict";
}
const cardEls = () => [...document.querySelectorAll("#cardlist .card")];
/** Redraw the card list for the current filter and keep the current card if it is still shown. */
function drawCards() {
  const list = $("cardlist");
  if (!list) return;
  const d = state.detail,
    cs = filterCards(d),
    total = cs.length;
  list.textContent = "";
  for (const b of document.querySelectorAll("#seg button")) b.setAttribute("aria-pressed", b.dataset.f === state.filter ? "true" : "false");
  refreshSeg();
  if (!cs.length) {
    list.append(
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, state.filter === "unrated" ? T("rate.allRated") : T("rate.noneHere")),
        h("span", {}, state.filter === "unrated" ? T("rate.nothingLeft") : T("rate.noMatch")),
        state.filter !== "all"
          ? btn(T("rate.showAll"), {
              cls: "sm",
              onclick: () => {
                state.filter = "all";
                drawCards();
              },
            })
          : null,
      ),
    );
    return;
  }
  cs.forEach((c, i) => list.append(cardEl(c, d, i, total)));
  const firstUn = cs.find((c) => rateable(c) && !d.tags[c.id]) || cs[0];
  setCur(state.sel && cs.some((c) => c.id === state.sel) ? state.sel : firstUn.id, false);
}
/** Make one card the current one (the only tab stop in the list); focus moves to it when `focus` is true. */
function setCur(id, focus) {
  state.sel = id;
  for (const el of cardEls()) {
    const on = el.dataset.id === id;
    el.classList.toggle("cur", on);
    el.tabIndex = on ? 0 : -1;
    for (const b of el.querySelectorAll(".rate button")) b.tabIndex = on ? 0 : -1;
    if (on && focus) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    }
  }
}
/** Save a rating (same value again clears it) through the main process, then update the stats, chips and the card. advance moves on to the next unrated card. */
async function doRate(c, v, advance) {
  // The call and the screen this rating belongs to, fixed before the await: the person may open another call while it is saved.
  const id = state.id,
    gen = state.gen,
    d = state.detail,
    prev = d.tags[c.id],
    next = prev === v ? null : v;
  let s;
  try {
    s = await api.setTag(id, c.id, next);
  } catch (e) {
    fail(T("cv.saveRatingFailed", { why: e.message }));
    return false;
  }
  d.summary = s;
  if (next) d.tags[c.id] = next;
  else delete d.tags[c.id];
  const i = state.calls.findIndex((x) => x.id === id);
  if (i >= 0) state.calls[i] = s;
  if (state.id !== id || state.gen !== gen) return true; // saved for the right call; the screen now shows another, so nothing on it is touched
  const el = document.querySelector(`#cardlist .card[data-id="${CSS.escape(c.id)}"]`);
  if (el) paintCard(el, c);
  renderStats();
  refreshSeg();
  const left = pendingOf(s);
  announce(
    T(next === "y" ? "cv.markedUseful" : next === "n" ? "cv.markedNot" : "cv.cleared") +
      ". " +
      (left ? T("cv.leftToRate", { cards: TP("cnt.card", left) }) : T("cv.allRated")),
  );
  if (advance && next) {
    const ids = cardEls().map((x) => x.dataset.id),
      at = ids.indexOf(c.id);
    const after = [...ids.slice(at + 1), ...ids.slice(0, at)].find((id) => {
      const cc = d.cards.find((x) => x.id === id);
      return cc && rateable(cc) && !d.tags[id];
    });
    if (after) setCur(after, true);
  }
  return true;
}

/* ---------- Transcript ---------- */
/** The line with this text, or -1. In a corrected transcript the words can differ: then the other side's last line that began before `at` (when the talk ended). */
function lineOfText(d, text, at, themOnly = false) {
  const i = d.transcript.findIndex((r) => (!themOnly || r.ch !== "me") && String(r.text).trim() === String(text || "").trim());
  return i >= 0 || !at || !(d.correction && d.correction.use) ? i : d.transcript.findLastIndex((r) => r.ch !== "me" && !r.gap && r.t <= at);
}
/** "Not heard 10:14:05 to 10:19:00 (the other side)": the engine's marker for talk that never reached the speech service. */
function gapText(r) {
  const at = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour12: false });
  return T(r.ch === "me" ? "call.gapMe" : "call.gapThem", { from: at(r.gap.from), to: at(r.gap.to) });
}
// Transcript tab: one row per line; cards appear after the line that precedes them; "Question" chips mark lines the detector treated as questions. Text only via hlNodes.
function tTranscript(pane, d, o) {
  const t0 = t0Of(d);
  if (!d.transcript.length)
    return pane.append(
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, T("cv.noTranscript")),
        h("span", {}, T("cv.nothingTranscribed")),
      ),
    );
  pane.append(saveRow(d, "transcript") || "");
  const q = state.hl || "";
  // markers: cards land after the transcript row that precedes them; questions map to the row with the same text
  const cardsAt = new Map();
  for (const c of allCards(d)) {
    if (!c.t) continue;
    let line = -1;
    for (let i = 0; i < d.transcript.length; i++) if (d.transcript[i].t <= c.t) line = i;
    if (line >= 0) (cardsAt.get(line) || cardsAt.set(line, []).get(line)).push(c);
  }
  const qAt = new Map();
  for (const l of d.latency) {
    if (!l.text) continue;
    const i = lineOfText(d, l.text, l.speechEnd, true);
    if (i >= 0 && !qAt.has(i)) qAt.set(i, l);
  }
  const box = h("div", { class: "chat pane", role: "list", "aria-label": T("cv.transcript") });
  d.transcript.forEach((r, i) => {
    if (r.gap) {
      box.append(
        h(
          "div",
          { class: "row", role: "listitem", id: "tr-" + i, tabindex: "-1" },
          h("span", { class: "ts" }, mmss(r.t - t0)),
          h("span", {}),
          chip(gapText(r), "warn"),
        ),
      );
      return;
    }
    const me = r.ch === "me",
      l = qAt.get(i);
    const ex = [];
    if (l) {
      const cardMs = firstCard(l) && l.speechEnd ? firstCard(l) - l.speechEnd : null,
        toMissed = () => setTab("missed", {}, true);
      ex.push(
        !firstCard(l)
          ? linkChip([h("span", { class: "dot" }), T("cv.qNoCard")], "bad", toMissed, T("cv.qNoCardAria"))
          : cardMs > 3000
            ? linkChip([h("span", { class: "dot" }), T("cv.qLate", { t: sec(cardMs) })], "warn", toMissed, T("cv.qLateAria"))
            : chip(T("cv.question"), "info"),
      );
    }
    box.append(
      h(
        "div",
        { class: "row " + (me ? "me" : "them"), role: "listitem", id: "tr-" + i, tabindex: "-1" },
        linePlay(r, i, mmss(r.t - t0)) || h("span", { class: "ts" }, mmss(r.t - t0)),
        h("span", {}, chip(me ? T("cv.me") : speakerName(r, d.speakers), me ? "me" : "info")),
        h("div", { class: "tx", dir: dirOf(r.text), lang: langOf(r.text) }, hlNodes(r.text, q)),
        ex.length ? h("div", { class: "ex" }, ex) : null,
      ),
    );
    for (const c of cardsAt.get(i) || []) {
      box.append(
        h(
          "div",
          { class: "mk", role: "listitem" },
          h(
            "button",
            {
              type: "button",
              class: "jump",
              "aria-label": T("cv.cardAt", { t: mmss((c.t || t0) - t0), text: String(c.say || "").slice(0, 60) }),
              onclick: () => {
                state.sel = c.id;
                setTab("rate", { filter: "all", keep: true }, true);
                const el = document.querySelector(`#cardlist .card[data-id="${CSS.escape(c.id)}"]`);
                if (el) setCur(c.id, true);
              },
            },
            badgeChip(c.badge, srcLabel(c.badge)),
            h("span", { class: "t", dir: dirOf(c.say), lang: langOf(c.say) }, c.say || c.question || ""),
          ),
        ),
      );
    }
  });
  pane.append(box);
  const line = o && o.line != null ? o.line : state.line;
  if (line != null && line >= 0) {
    const el = $("tr-" + line);
    if (el) {
      el.classList.add("target");
      requestAnimationFrame(() => {
        el.scrollIntoView({ block: "center" });
        el.focus({ preventScroll: true });
      });
    }
  }
  state.line = null;
}

/* ---------- Missed ---------- */
/** Questions that got no card, or a card more than 3 s after speech ended, plus detected questions with no latency row. Sorted by time. */
function missedItems(d) {
  const t0 = t0Of(d),
    seen = new Set(),
    out = [];
  for (const l of d.latency) {
    const f = firstCard(l),
      cardMs = f && l.speechEnd ? f - l.speechEnd : null,
      key = String(l.text || l.turnId);
    if (!f) {
      out.push({ t: l.t, text: key, why: T("cv.noCard"), bad: true });
      seen.add(key);
    } else if (cardMs != null && cardMs > 3000) {
      out.push({ t: l.t, text: key, why: T("cv.cardLate", { t: sec(cardMs) }), bad: false });
      seen.add(key);
    }
  }
  for (const e of d.events)
    if (e.type === "detect" && e.isQuestion && !seen.has(String(e.text)) && !d.latency.some((l) => l.text === e.text && firstCard(l))) {
      out.push({ t: e.t, text: String(e.text), why: T("cv.noCard"), bad: true, reason: e.reason });
      seen.add(String(e.text));
    }
  return out.sort((a, b) => (a.t || 0) - (b.t || 0)).map((x) => ({ ...x, rel: x.t ? x.t - t0 : null }));
}
function tMissed(pane, d) {
  const items = missedItems(d);
  if (!items.length)
    return pane.append(
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, T(d.latency.length || d.events.length ? "cv.everyGot" : "cv.noQData")),
        h("span", {}, T(d.latency.length ? "cv.noneMissed" : "cv.noRecorded")),
      ),
    );
  pane.append(
    h(
      "div",
      { class: "pane" },
      h("div", { class: "section-title" }, h("h2", {}, T("cv.missedTitle")), h("span", { class: "sub" }, items.length)),
      h(
        "div",
        { class: "missed", role: "list" },
        items.map((m) => {
          const line = lineOfText(d, m.text, m.t);
          const go = line >= 0 ? () => setTab("transcript", { line }, true) : null;
          return h(
            "div",
            {
              class: "mrow" + (go ? " go" : ""),
              role: "listitem",
              onclick: go
                ? (e) => {
                    if (!e.target.closest("button")) go();
                  }
                : null,
            },
            line >= 0 && m.rel != null
              ? h(
                  "button",
                  {
                    type: "button",
                    class: "btn ghost sm mono",
                    title: T("cv.showInTranscript"),
                    "aria-label": T("cv.showAt", { t: mmss(m.rel) }),
                    onclick: go,
                  },
                  mmss(m.rel),
                )
              : h("span", { class: "ts" }, m.rel != null ? mmss(m.rel) : ""),
            h(
              "div",
              {},
              textEl("div", "q", m.text),
              h("div", { class: "why" }, chip(m.why, m.bad ? "bad" : "warn", { dot: true }), m.reason ? chip(m.reason, "", { mono: true }) : null),
            ),
            copyBtn(T("cv.copy"), () => m.text, { cls: "ghost sm", aria: T("cv.copyQuestion", { text: m.text.slice(0, 50) }), what: T("cv.question") }),
          );
        }),
      ),
    ),
  );
}

/* ---------- Details: speed, cost, events ---------- */
// Medians/p95 of speech end -> first card, and speech end -> final transcript, for the Details KPIs.
function callMetrics(d) {
  const fin = d.latency.map((l) => (l.finalAt && l.speechEnd ? l.finalAt - l.speechEnd : null));
  const card = d.latency.map((l) => (firstCard(l) && l.speechEnd ? firstCard(l) - l.speechEnd : null));
  return { finP50: pct(fin, 0.5), cardP50: pct(card, 0.5), cardP95: pct(card, 0.95), noCard: d.latency.filter((l) => !firstCard(l)).length };
}
function tDetails(pane, d, o) {
  const s = d.summary,
    m = callMetrics(d),
    p = pendingOf(s),
    live = s.mode === "live";
  const st = !s.rated ? "na" : s.perHour >= TARGET ? "pass" : "fail";
  const kpi = (k, v, sub, cls) =>
    h("div", { class: "kpi" }, h("div", { class: "k" }, k), h("div", { class: "v " + (cls || "") }, v), h("div", { class: "s" }, sub));
  const box = h("div", { class: "pane" });
  box.append(
    h(
      "div",
      { class: "kpis" },
      kpi(
        T("kpi.perHour"),
        [s.rated ? ltr(s.perHour.toFixed(1)) : "–"],
        live ? (s.rated ? T("kpi.usefulIn", { n: s.useful, h: s.hours.toFixed(2) }) : T("kpi.noRatings")) : T("kpi.practiceNote"),
        live && s.rated ? (st === "pass" ? "good" : "bad") : "muted",
      ),
      kpi(T("kpi.rated"), ltr(`${s.rated}/${s.cardsTotal}`), p ? T("kpi.stillToRate", { n: p }) : s.cardsTotal ? T("kpi.allRated") : T("kpi.noCards")),
      kpi(T("kpi.prepared"), ltr(Math.round(s.bankShare * 100) + "%"), TP("cnt.question", s.questions) + (m.noCard ? T("kpi.noCardN", { n: m.noCard }) : "")),
      kpi(
        T("kpi.firstCard"),
        [ltr(sec(m.cardP50))],
        ["p95 ", ltr(sec(m.cardP95)), m.cardP50 != null ? " · " + toneWord(m.cardP50, 1000, 3000) : ""],
        tone(m.cardP50, 1000, 3000),
      ),
      kpi(T("kpi.cost"), ltr(usd(s.costUsd)), T("kpi.length", { t: mins(s.durationMs) })),
    ),
  );
  const content = h("div", { id: "sub-out" });
  const seg = h("div", { class: "seg subnav", role: "group", "aria-label": T("kpi.detailAria") });
  const subs = [
    ["review", T("rev.title")],
    ["speed", T("kpi.speed")],
    ["cost", T("kpi.costTab")],
    ["events", T("kpi.events")],
  ];
  const draw = (k) => {
    state.sub = k;
    for (const b of seg.querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.k === k ? "true" : "false");
    content.textContent = "";
    ({ review: subReview, speed: subSpeed, cost: subCost, events: subEvents })[k](content, d);
  };
  for (const [k, t] of subs)
    seg.append(
      h(
        "button",
        {
          type: "button",
          "data-k": k,
          "aria-pressed": "false",
          onclick: (e) => {
            draw(k);
            e.currentTarget.focus();
          },
        },
        t,
      ),
    );
  box.append(seg, content);
  pane.append(box);
  draw(state.sub || "review");
}
/** Plain names for the cost rows (the file keeps the internal role names). */
const ROLE_KEYS = { reflex: "reflex", notes: "notes", frame: "frame", tips: "tips", tip: "tips", me: "me", "call-summary": "summary", correct: "correct" };
/** The AI's first-line decision, in the answer window's words. Unknown values show as they are. */
const tagName = (t) => {
  const k = String(t).split(/\s/)[0].toUpperCase();
  if (k === "ANS") return "AI";
  return ["SKIP", "STALL", "BANK"].includes(k) ? T("cv.tag." + k) : String(t);
};
function subSpeed(out, d) {
  const rows = d.latency.map((l) => ({
    l,
    fin: l.finalAt && l.speechEnd ? l.finalAt - l.speechEnd : null,
    card: firstCard(l) && l.speechEnd ? firstCard(l) - l.speechEnd : null,
    tag: l.tagAt && l.speechEnd ? l.tagAt - l.speechEnd : null,
  }));
  if (!rows.length) return out.append(h("div", { class: "empty" }, T("cv.noSpeed")));
  const def = [
    ["fin", T("cv.lat.fin"), 600, 1200],
    ["card", T("cv.lat.card"), 1000, 3000],
    ["tag", T("cv.lat.tag"), 3000, 5000],
  ];
  const stat = (k) => {
    const a = rows.map((r) => r[k]);
    return [pct(a, 0.5), pct(a, 0.95)];
  };
  out.append(
    h(
      "div",
      { class: "tblwrap" },
      h(
        "table",
        { "aria-label": T("cv.speedAria") },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", { scope: "col" }, T("cv.question")),
            def.map(([, label]) => h("th", { scope: "col", class: "num" }, label)),
            h("th", { scope: "col" }, T("cv.aiDecision")),
          ),
        ),
        h(
          "tbody",
          {},
          rows.map((r) => {
            const line = lineOfText(d, r.l.text, r.l.speechEnd),
              go = line >= 0 ? () => setTab("transcript", { line }, true) : null;
            return h(
              "tr",
              { class: go ? "go" : "", onclick: go },
              h(
                "td",
                { dir: dirOf(r.l.text), lang: langOf(r.l.text) },
                go
                  ? h(
                      "button",
                      {
                        type: "button",
                        class: "rowlink q",
                        title: T("cv.showInTranscript"),
                        onclick: (e) => {
                          e.stopPropagation();
                          go();
                        },
                      },
                      r.l.text || r.l.turnId,
                    )
                  : r.l.text || r.l.turnId,
              ),
              def.map(([k, , g, o]) =>
                h(
                  "td",
                  { class: "num " + (k === "card" && r[k] == null ? "lat-bad" : tone(r[k], g, o)) },
                  k === "card" && r[k] == null
                    ? T("cv.noCardCell")
                    : [ltr(sec(r[k])), r[k] != null && tone(r[k], g, o) === "lat-bad" ? h("span", { class: "sr" }, T("cv.slowSr")) : null],
                ),
              ),
              h("td", {}, r.l.tag ? chip(tagName(r.l.tag), "") : ""),
            );
          }),
        ),
        h(
          "tfoot",
          {},
          [
            ["p50", 0],
            ["p95", 1],
          ].map(([lab, ix]) =>
            h(
              "tr",
              {},
              h("td", {}, lab),
              def.map(([k, , g, o]) => {
                const v = stat(k)[ix];
                return h("td", { class: "num " + tone(v, g, o) }, ltr(sec(v)));
              }),
              h("td"),
            ),
          ),
        ),
      ),
    ),
  );
}
function subCost(out, d) {
  const sum = d.usage.filter((u) => u.role === "summary").at(-1),
    byRole = {};
  for (const u of d.usage)
    if (u.role !== "summary") {
      const r = (byRole[u.role] ||= { n: 0, usd: 0 });
      r.n++;
      r.usd += u.usd || 0;
    }
  if (!Object.keys(byRole).length && !sum) return out.append(h("div", { class: "empty" }, T("cv.noCost")));
  const total = sum ? sum.totalUsd : Object.values(byRole).reduce((a, r) => a + r.usd, 0),
    hrs = Math.max(d.summary.durationMs / 3_600_000, 1 / 60);
  out.append(
    h(
      "div",
      { class: "kpis" },
      h(
        "div",
        { class: "kpi" },
        h("div", { class: "k" }, T("cv.total")),
        h("div", { class: "v" }, ltr(usd(total))),
        h("div", { class: "s" }, ltr(usd(total / hrs)), T("cv.perHour")),
      ),
      sum ? h("div", { class: "kpi" }, h("div", { class: "k" }, "AI"), h("div", { class: "v" }, ltr(usd(sum.llmUsd || 0)))) : null,
      sum ? h("div", { class: "kpi" }, h("div", { class: "k" }, T("cv.stt")), h("div", { class: "v" }, ltr(usd(sum.sttUsd || 0)))) : null,
    ),
  );
  const maxUsd = Math.max(...Object.values(byRole).map((r) => r.usd), 1e-9);
  out.append(
    h(
      "div",
      { class: "tblwrap" },
      h(
        "table",
        { "aria-label": T("cv.costAria") },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", { scope: "col" }, T("cv.whatDid")),
            h("th", { scope: "col", class: "num w-num" }, T("cv.calls")),
            h("th", { scope: "col", class: "num" }, T("cv.cost")),
          ),
        ),
        h(
          "tbody",
          {},
          Object.entries(byRole).map(([k, r]) =>
            h(
              "tr",
              {},
              h("td", {}, Object.hasOwn(ROLE_KEYS, k) ? T("cv.role." + ROLE_KEYS[k]) : h("span", { class: "mono" }, k)),
              h("td", { class: "num w-num" }, r.n),
              h("td", { class: "num" }, h("div", { class: "share" }, meter(r.usd / maxUsd), ltr(usd(r.usd)))),
            ),
          ),
        ),
      ),
    ),
  );
}
function subEvents(out, d) {
  const t0 = t0Of(d);
  const evs = d.events.map((e) => ({ e, s: (e.type + " " + JSON.stringify(e)).toLowerCase() })); // precomputed once
  const f = h("input", { type: "text", placeholder: T("cv.filterPh"), "aria-label": T("cv.filterAria") });
  const list = h("div", { class: "evs" }),
    note = h("span", { class: "sub" }, T("cv.events", { n: d.events.length }));
  const draw = () => {
    list.textContent = "";
    const q = f.value.trim().toLowerCase();
    const all = evs.filter((x) => !q || x.s.includes(q));
    all
      .slice(0, 1000)
      .forEach(({ e }) =>
        list.append(
          h("div", { class: "ev" }, mmss(e.t - t0) + " ", h("b", {}, e.type), " " + JSON.stringify(e, (k, v) => (k === "t" || k === "type" ? undefined : v))),
        ),
      );
    if (all.length > 1000) list.append(h("div", { class: "empty" }, T("cv.showing", { n: all.length })));
    if (!all.length) list.append(h("div", { class: "empty" }, T("cv.noEvents")));
    note.textContent = q ? T("cv.eventsOf", { a: all.length, n: d.events.length }) : T("cv.events", { n: d.events.length });
  };
  let timer;
  f.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(draw, 150);
  });
  draw();
  out.append(h("div", { class: "bar" }, h("div", { class: "search" }, ico("search"), f), note), list);
}

/* ---------- keyboard ---------- */
// Global keys: only inside the view (never from the header nav, WCAG 2.1.4) and never while typing. Uses e.code so they work on a Hebrew layout.
const typingIn = (t) => t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || document.body.classList.contains("covered")) return; // covered ("Hide all"): the page below takes no keys
  const t = e.target;
  if (e.key === "Escape") {
    if (typingIn(t) || (t.classList && t.classList.contains("tip"))) {
      t.blur();
      return;
    }
    if (state.view === "call") backToList();
    return;
  }
  if (typingIn(t)) return;
  const inMain = t === document.body || $("main").contains(t); // never from the header nav (WCAG 2.1.4: shortcuts only inside the view)
  if (!inMain) return;
  if (e.key === "?" && typeof openShortcuts === "function") {
    e.preventDefault();
    openShortcuts();
    return;
  }
  // e.code, not e.key: works on the Hebrew keyboard layout too.
  if (state.view === "inbox" && e.code === "Slash") {
    const q = $("q");
    if (q) {
      e.preventDefault();
      q.focus();
    }
    return;
  }
  if (state.view !== "call" || !state.detail || !$("tabs")) return;
  const dig = /^Digit([1-5])$/.exec(e.code);
  if (dig) {
    e.preventDefault();
    const k = TABS[+dig[1] - 1][0];
    setTab(k, {}, false);
    $("tab-" + k).focus({ preventScroll: true });
    return;
  }
  if (state.tab !== "rate" || !$("cardlist")) return;
  const els = cardEls();
  if (!els.length) return;
  const ids = els.map((x) => x.dataset.id),
    i = Math.max(0, ids.indexOf(state.sel));
  const inList = $("cardlist").contains(t);
  if (e.code === "KeyJ" || (inList && e.key === "ArrowDown")) {
    e.preventDefault();
    setCur(ids[Math.min(ids.length - 1, i + 1)], true);
  } else if (e.code === "KeyK" || (inList && e.key === "ArrowUp")) {
    e.preventDefault();
    setCur(ids[Math.max(0, i - 1)], true);
  } else if (e.code === "KeyY" || e.code === "KeyN" || e.code === "KeyU") {
    if (t.closest && t.closest(".rate") && t.tagName === "BUTTON" && (e.code === "KeyY" || e.code === "KeyN")) {
      /* still rate */
    }
    const c = state.detail.cards.find((x) => x.id === state.sel);
    if (!c || !rateable(c)) return;
    e.preventDefault();
    if (e.code === "KeyU") {
      const cur = state.detail.tags[c.id];
      if (cur) doRate(c, cur, false);
    } else doRate(c, e.code === "KeyY" ? "y" : "n", true);
  }
});
