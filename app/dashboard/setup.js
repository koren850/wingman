"use strict";
// The parts of setup that stay in Settings ("About you", starter answers, the one-screen choice, the setup guide button) and the keys sheet.
// The setup itself is the first-run window (setupwizard.js). Loaded after settings.js; shares its globals ($, h, btn, chip, ico, api, state, H, KEYS, keyRow...).
// Everything the page does goes through the fixed commands in preload.cjs; a typed key is handled by keyRow (settings.js, write-only).
// What was confirmed (acks) is a per-viewer convenience kept in localStorage (it may be unavailable).

const SU = { status: null, profile: null, mics: null, draft: null, busy: new Set(), msg: {}, acks: {} };
const SU_KEY = "wingman.setup.v1";
try {
  SU.acks = JSON.parse(localStorage.getItem(SU_KEY) || "{}").acks || {};
} catch {
  /* storage unavailable: the first-run window just starts again */
}
function suSave() {
  try {
    localStorage.setItem(SU_KEY, JSON.stringify({ acks: SU.acks }));
  } catch {
    /* ignore */
  }
}
const suRedraw = () => {
  if (state.view === "home") renderSide();
  else if (state.view === "settings") drawSettings();
};

/** Reads the profile and the setup facts (permission, screens, microphone setting, pack). Failures leave the old values. */
async function loadSetup() {
  const [p, s] = await Promise.all([api.profileGet().catch(() => null), api.setupStatus().catch(() => null)]);
  if (p && p.ok) {
    SU.profile = p.profile;
    if (!SU.draft) SU.draft = { ...p.profile, spellings: p.profile.spellings.join(", ") };
  }
  if (s && s.ok) SU.status = s;
  if (!KEYS.data && H.keys) KEYS.data = H.keys;
}
/** Run an action with a busy flag and a message line (SU.msg[id] = { ok, text }). */
async function suAct(id, fn, okText) {
  if (SU.busy.has(id)) return;
  SU.busy.add(id);
  SU.msg[id] = null;
  suRedraw();
  let r;
  try {
    r = await fn();
  } catch (e) {
    r = { ok: false, error: T("su.err.reach") };
  }
  SU.busy.delete(id);
  const text =
    r && r.ok !== false
      ? typeof okText === "function"
        ? okText(r)
        : okText
      : r && r.error === "preview"
        ? T("su.err.preview")
        : (r && (r.message || r.error)) || T("su.err.generic");
  SU.msg[id] = { ok: !!(r && r.ok !== false), text };
  (SU.msg[id].ok ? announce : fail)(text);
  suRedraw();
  return r;
}
const suMsg = (id) => {
  const m = SU.msg[id];
  return m ? h("p", { class: m.ok ? "saved good" : "errline", role: m.ok ? "status" : "alert" }, m.text) : null;
};

/* ---------- About you ---------- */
const ADDRESS_LABELS = [
  ["male", "su.addr.male"],
  ["female", "su.addr.female"],
  ["neutral", "su.addr.neutral"],
];
const suDraftToProfile = (d) => ({
  name: d.name,
  spellings: String(d.spellings)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  address: d.address,
  about: d.about,
  business: d.business,
});
function aboutForm(idp) {
  const d = SU.draft || (SU.draft = { name: "", spellings: "", address: "neutral", about: "", business: "" });
  const bind = (el, k) => {
    el.addEventListener("input", () => {
      d[k] = el.value;
    });
    return el;
  };
  const f = (id, label, help, el) =>
    h("div", { class: "field" }, h("label", { for: id }, label), el, help ? h("p", { class: "help", id: id + "-h" }, help) : null);
  const name = bind(
    h("input", {
      type: "text",
      id: idp + "-name",
      maxlength: "60",
      autocomplete: "off",
      value: d.name,
      placeholder: T("su.f.namePh"),
      "aria-describedby": idp + "-name-h",
    }),
    "name",
  );
  const sp = bind(
    h("input", {
      type: "text",
      id: idp + "-spellings",
      autocomplete: "off",
      value: d.spellings,
      placeholder: T("su.f.spellPh"),
      "aria-describedby": idp + "-spellings-h",
    }),
    "spellings",
  );
  const addr = h(
    "select",
    { id: idp + "-address", "aria-describedby": idp + "-address-h" },
    ADDRESS_LABELS.map(([v, k]) => h("option", { value: v, selected: v === d.address }, T(k))),
  );
  addr.addEventListener("change", () => {
    d.address = addr.value;
  });
  const about = bind(
    h("textarea", {
      id: idp + "-about",
      maxlength: "1500",
      rows: "3",
      placeholder: T("su.f.aboutPh"),
      "aria-describedby": idp + "-about-h",
    }),
    "about",
  );
  about.value = d.about;
  const biz = bind(
    h("textarea", {
      id: idp + "-business",
      maxlength: "1500",
      rows: "3",
      placeholder: T("su.f.bizPh"),
      "aria-describedby": idp + "-business-h",
    }),
    "business",
  );
  biz.value = d.business;
  const form = h(
    "form",
    { class: "su-form", id: idp + "-form", novalidate: true },
    f(idp + "-name", T("su.f.name"), T("su.f.nameHelp"), name),
    f(idp + "-spellings", T("su.f.spell"), T("su.f.spellHelp"), sp),
    f(idp + "-address", T("su.f.addr"), T("su.f.addrHelp"), addr),
    f(idp + "-about", T("su.f.about"), T("su.f.aboutHelp"), about),
    f(idp + "-business", T("su.f.biz"), T("su.f.bizHelp"), biz),
    h(
      "div",
      { class: "actions" },
      h("button", { type: "submit", class: "btn primary", id: idp + "-save", disabled: SU.busy.has("about") }, ico("check"), h("span", {}, T("su.save"))),
      h("span", { class: "sub" }, T("su.f.savedHere")),
    ),
    suMsg("about"),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await suAct("about", () => api.profileSet(suDraftToProfile(d)), T("su.saved"));
    if (r && r.ok) {
      SU.profile = r.profile;
      SU.draft = { ...r.profile, spellings: r.profile.spellings.join(", ") };
      suRedraw();
    }
  });
  return form;
}
/** Settings section "About you". */
function aboutBlock() {
  return h(
    "section",
    { class: "setgroup", "aria-labelledby": "g-about" },
    h("h2", { id: "g-about", class: "label", tabindex: "-1" }, T("set.about")),
    h(
      "div",
      { class: "setlist" },
      h("div", { class: "su-settings-form" }, SU.profile ? aboutForm("ab") : h("div", { class: "loading" }, T("set.loadingShort"))),
    ),
  );
}
/** A titled section on the Settings page around one setup panel. */
const setupSection = (id, title, ...body) =>
  h(
    "section",
    { class: "setgroup", "aria-labelledby": id },
    h("h2", { id, class: "label", tabindex: "-1" }, title),
    h("div", { class: "setlist" }, h("div", { class: "keyfile" }, body)),
  );
/** Settings sections "Starter answers", "Screens" and "Setup guide" (opens the first-run window again, also when the keys are saved). */
const setupBlocks = () => [
  setupSection("g-pack", T("su.pack"), packPanel()),
  setupSection("g-screen", T("su.screens"), screenPanel()),
  setupSection(
    "g-setup",
    T("set.setupGuide"),
    h("p", { class: "help" }, T("set.setupGuide.body")),
    h(
      "div",
      { class: "actions" },
      btn(T("set.setupGuide.open"), {
        id: "open-setup",
        icon: "play",
        cls: "sm",
        onclick: () => {
          wizReopen();
          viewHome();
        },
      }),
    ),
  ),
];

const linkBtn = (which, label) => btn(label, { cls: "sm ghost", icon: "jump", onclick: () => api.setupOpenLink(which).catch(() => {}) });

/** Responsible-use notice (in the keys sheet). Informational: acknowledging it is remembered like the other setup flags and never blocks listening. */
function consentNotice() {
  return h(
    "div",
    { class: "su-row", id: "su-consent" },
    h("div", { class: "grow" }, h("div", { class: "st-t" }, T("su.use")), h("div", { class: "faint st-w" }, T("su.use.text"))),
    SU.acks.consent
      ? chip(T("su.use.done"), "good", { dot: true })
      : btn(T("su.use.ok"), {
          id: "su-consent-ok",
          cls: "sm ghost",
          icon: "check",
          onclick: () => {
            SU.acks.consent = true;
            suSave();
            suRedraw();
            redrawKeySheet();
          },
        }),
  );
}

/* ---------- The keys sheet: "Add keys to get real answers" (short; the cost and the responsible-use note are under Details) ---------- */
function openKeysSheet() {
  closeKeysSheet(false);
  const opener = document.activeElement;
  const ov = h("div", { class: "sheet-ov", id: "keys-sheet" });
  ov._opener = opener;
  ov.addEventListener("pointerdown", (e) => {
    if (e.target === ov) closeKeysSheet(true);
  });
  ov.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeKeysSheet(true);
    }
  });
  $("pop-slot").append(ov);
  fillKeySheet(ov);
  const f = $("ks-key-deepgram");
  if (f) f.focus();
}
function fillKeySheet(ov) {
  const none = !keysMissing().length && !!H.keys;
  ov.textContent = "";
  ov.append(
    h(
      "div",
      { class: "sheet keysheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "keys-h", tabindex: "-1" },
      h(
        "div",
        { class: "sheet-head" },
        h("h2", { id: "keys-h" }, T("keys.sheetTitle")),
        h(
          "button",
          { type: "button", class: "btn ghost sm icon", id: "keys-close", "aria-label": T("keys.close"), onclick: () => closeKeysSheet(true) },
          ico("x"),
        ),
      ),
      h("p", { class: "help" }, T("keys.cost")),
      h("div", { class: "setlist su-keys" }, keyRow("deepgram", "ks-key-"), keyRow("anthropic", "ks-key-")),
      none ? h("p", { class: "saved good", id: "keys-done", role: "status" }, ico("check"), T("keys.saved")) : null,
      h(
        "details",
        { id: "keys-details" },
        h("summary", {}, T("keys.details")),
        h("p", { class: "help" }, T("keys.detailsBody")),
        h("div", { class: "actions" }, linkBtn("deepgram", T("keys.getDeepgram")), linkBtn("anthropic", T("keys.getAnthropic"))),
        consentNotice(),
      ),
    ),
  );
}
/** Called after a key action: redraws the sheet if it is open (keeps focus on the same field). */
function redrawKeySheet() {
  const ov = $("keys-sheet");
  if (ov) keepFocus(() => fillKeySheet(ov));
}
function closeKeysSheet(restore) {
  const s = $("keys-sheet");
  if (!s) return;
  const t = s._opener;
  s.remove();
  if (restore && t && document.contains(t)) t.focus();
}

/** The microphone list (SU.mics), fetched once. Returns it, or null while it loads (then the page redraws). */
function ensureMics() {
  if (SU.mics) return SU.mics;
  if (!SU.busy.has("mics")) {
    SU.busy.add("mics");
    api
      .setupMics()
      .then((r) => {
        SU.mics = r && r.ok ? r : { devices: [], defaultInput: "" };
      })
      .catch(() => {
        SU.mics = { devices: [], defaultInput: "" };
      })
      .finally(() => {
        SU.busy.delete("mics");
        suRedraw();
      });
  }
  return null;
}
/** The answer window with one screen: closed in a real call unless the person allows it here. Used by the first-run window and Settings. */
function screenPanel() {
  const s = SU.status;
  if (!s) return h("div", { class: "loading" }, T("su.loading"));
  if (s.displays >= 2) return h("div", { class: "su-body" }, h("p", { class: "help" }, T("su.s.many", { n: s.displays })));
  return h(
    "div",
    { class: "su-body" },
    h("p", { class: "help" }, T("su.s.one")),
    s.allowPrimary ? h("p", { class: "su-note" }, ico("warning"), h("span", {}, h("b", {}, T("su.s.allowed")), T("su.s.share"))) : null,
    h(
      "div",
      { class: "actions" },
      s.allowPrimary
        ? btn(T("su.s.turnOff"), {
            id: "su-oneoff",
            cls: "sm",
            onclick: () =>
              suAct("onescreen", () => (rememberOneScreen("hide"), api.setupSetOneScreen(false)), T("su.s.offMsg")).then(() => loadSetup().then(suRedraw)),
          })
        : btn(T("su.s.allow"), {
            id: "su-oneon",
            cls: "sm",
            onclick: () =>
              suAct("onescreen", () => (rememberOneScreen("show"), api.setupSetOneScreen(true)), T("su.s.onMsg")).then(() => loadSetup().then(suRedraw)),
          }),
    ),
    suMsg("onescreen"),
  );
}
/** Starter packs offered in Settings. The first four are English; the web hosting example is Hebrew with English versions. */
const STARTER_PACKS = [
  ["sales", "su.k.sales", "su.k.sales.text"],
  ["support", "su.k.support", "su.k.support.text"],
  ["interview", "su.k.interview", "su.k.interview.text"],
  ["empty", "su.k.empty", "su.k.empty.text"],
  ["example", "su.k.example", "su.k.example.text"],
];
function packPanel() {
  const s = SU.status;
  if (!s) return h("div", { class: "loading" }, T("su.loading"));
  const p = s.pack;
  SU.pick = SU.pick || "sales";
  const picker = h(
    "fieldset",
    { class: "su-picks" },
    h("legend", { class: "help" }, T("su.k.from")),
    STARTER_PACKS.map(([id, label, text]) =>
      h(
        "label",
        { class: "su-pick" },
        h("input", {
          type: "radio",
          name: "su-starter",
          value: id,
          checked: SU.pick === id,
          onchange: () => {
            SU.pick = id;
          },
        }),
        h("span", {}, h("b", {}, T(label)), " ", h("span", { class: "muted" }, T(text))),
      ),
    ),
  );
  return h(
    "div",
    { class: "su-body" },
    h("p", { class: "help" }, p.using === "user" ? T("su.k.own", { files: p.userFiles.join(", "), dir: p.userDir }) : T("su.k.none")),
    p.canCopy ? picker : null,
    h(
      "div",
      { class: "actions" },
      p.canCopy
        ? btn(T("su.k.copy"), {
            id: "su-copypack",
            cls: "sm",
            icon: "folder",
            disabled: SU.busy.has("pack"),
            onclick: () =>
              suAct(
                "pack",
                () => api.setupCopyPack(SU.pick),
                (r) => T("su.k.copied", { n: r.copied.length, dir: r.dir }),
              ).then(() => loadSetup().then(suRedraw)),
          })
        : null,
      p.using === "user" ? btn(T("su.k.show"), { cls: "sm", icon: "folder", onclick: () => api.setupRevealPack().catch(() => {}) }) : null,
    ),
    suMsg("pack"),
  );
}

/** The window language picker for the first run (same choice as Settings). Changing it reloads the window. */
function languageRow() {
  const cur = windowLangChoice();
  const sel = h(
    "select",
    { id: "su-lang" },
    WingmanI18n.CHOICES.map((c) => h("option", { value: c, selected: c === cur ? "" : null }, T("lang." + c))),
  );
  sel.addEventListener("change", () => setWindowLanguage(sel.value));
  return h("div", { class: "langrow" }, h("label", { for: "su-lang" }, T("su.lang")), sel);
}
