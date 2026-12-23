"use strict";
// Guided setup (Home) and "About you" (Settings). Loaded after settings.js; shares its globals ($, h, btn, chip, ico, api, state, H, KEYS, keyRow...).
// Short steps, each skippable and re-openable (Settings → Setup guide). Everything the page does goes through the fixed commands in preload.cjs;
// a typed key is handled by keyRow (settings.js, write-only). Which steps were skipped or confirmed is a per-viewer convenience kept in localStorage (it may be unavailable).

const SU = { status: null, profile: null, mics: null, draft: null, open: "auto", force: false, busy: new Set(), msg: {}, skipped: {}, acks: {} };
const SU_KEY = "wingman.setup.v1";
try {
  const s = JSON.parse(localStorage.getItem(SU_KEY) || "{}");
  SU.skipped = s.skipped || {};
  SU.acks = s.acks || {};
} catch {
  /* storage unavailable: steps just start open again */
}
function suSave() {
  try {
    localStorage.setItem(SU_KEY, JSON.stringify({ skipped: SU.skipped, acks: SU.acks }));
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

/* ---------- About you (shared by the setup step and Settings) ---------- */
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
/** Settings section "Setup guide": opens the guided setup on Home again. */
function setupGuideBlock() {
  return h(
    "section",
    { class: "setgroup", "aria-labelledby": "g-setup" },
    h("h2", { id: "g-setup", class: "label", tabindex: "-1" }, T("set.setupGuide")),
    h(
      "div",
      { class: "setlist" },
      h(
        "div",
        { class: "keyfile" },
        h("p", { class: "help" }, T("set.setupGuide.body")),
        h(
          "div",
          { class: "actions" },
          btn(T("set.setupGuide.open"), {
            id: "open-setup",
            icon: "play",
            cls: "sm",
            onclick: () => {
              SU.force = true;
              SU.skipped = {};
              SU.acks.closed = false;
              SU.open = "auto";
              if (keysMissing().length) wizReopen(); // keys still missing: the first-run window comes back too
              suSave();
              viewHome();
            },
          }),
        ),
      ),
    ),
  );
}

/* ---------- steps ---------- */
const fmtMic = (v) => (v === ":default" ? T("set.mic.system") : v);
function micChip() {
  const m = SU.status && SU.status.mic;
  return m === "granted"
    ? chip(T("su.m.allowed"), "good", { dot: true })
    : m === "denied" || m === "restricted"
      ? chip(T("su.m.blocked"), "bad", { dot: true })
      : m === "not-determined"
        ? chip(T("su.m.notAsked"), "warn", { dot: true })
        : chip(T("su.m.unknown"), "", { dot: true });
}
const linkBtn = (which, label) => btn(label, { cls: "sm ghost", icon: "jump", onclick: () => api.setupOpenLink(which).catch(() => {}) });

/** Step 1 "Try it": a pretend caller, offline and free. It needs no key. */
function tryPanel() {
  return h(
    "div",
    { class: "su-body" },
    h(
      "div",
      { class: "su-row", id: "su-practice-first" },
      h("div", { class: "grow" }, h("div", { class: "st-t" }, T("su.try.title")), h("div", { class: "faint st-w" }, T("su.try.note"))),
      btn(T("su.try.start"), {
        id: "su-practice-now",
        icon: "play",
        cls: "sm primary",
        onclick: () => act(() => api.practice({ quick: true }), T("home.practice")),
      }),
    ),
  );
}

/** Responsible-use notice (first step). Informational: acknowledging it is remembered like the other setup flags and never blocks listening. */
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

/** The privacy choice: two switches, saved at once to your settings. The defaults stay until the user changes them. */
function privacyPanel() {
  const st = SU.status;
  if (!st) return h("div", { class: "loading" }, T("su.loading"));
  const sw = (id, key, on, label, text, note) => {
    const busy = SU.busy.has(id);
    return h(
      "div",
      { class: "su-row", id: "su-row-" + id },
      h(
        "div",
        { class: "grow" },
        h("div", { class: "st-t" }, label),
        h("div", { class: "faint st-w" }, text),
        note ? h("div", { class: "faint st-w" }, note) : null,
      ),
      h(
        "button",
        {
          type: "button",
          id: "su-" + id,
          class: "switch",
          role: "switch",
          "aria-checked": on ? "true" : "false",
          "aria-label": label,
          disabled: busy,
          onclick: () => suAct(id, () => api.setSetting(key, !on), T("su.saved")).then(() => loadSetup().then(suRedraw)),
        },
        h("span", { class: "knob", "aria-hidden": "true" }),
        h("span", { class: "sl" }, on ? T("su.on") : T("su.off")),
      ),
    );
  };
  return h(
    "div",
    { class: "su-body" },
    h("p", { class: "help" }, T("su.p.intro")),
    sw("consent", "privacy.requireConsentAck", st.requireConsent, T("su.p.ask"), T("su.p.askText")),
    suMsg("consent"),
    sw("mip", "stt.deepgram.mipOptOut", st.mipOptOut, T("su.p.mip"), T("su.p.mipText"), T("su.p.mipNote")),
    suMsg("mip"),
    h(
      "div",
      { class: "actions" },
      btn(T("su.p.done"), {
        id: "su-privacy-ok",
        cls: "sm primary",
        icon: "check",
        onclick: () => {
          SU.acks.privacy = true;
          suSave();
          suRedraw();
        },
      }),
      h("span", { class: "sub" }, T("su.p.later")),
    ),
  );
}

function permsPanel() {
  const s = SU.status,
    m = s && s.mic;
  return h(
    "div",
    { class: "su-body" },
    h(
      "div",
      { class: "su-row" },
      h("div", { class: "grow" }, h("div", { class: "st-t" }, T("su.a.mic")), h("div", { class: "faint st-w" }, T("su.a.micWhy"))),
      micChip(),
      m === "granted"
        ? null
        : btn(m === "not-determined" ? T("su.a.allowMic") : T("su.a.openMic"), {
            id: "su-mic",
            cls: "sm",
            icon: "mic",
            disabled: SU.busy.has("mic"),
            onclick: () =>
              suAct(
                "mic",
                async () => (m === "not-determined" ? api.setupAskMic() : api.setupOpenPrivacy("mic")),
                (r) => (r && r.granted ? T("su.a.micOk") : T("su.a.opened")),
              ).then(() => loadSetup().then(suRedraw)),
          }),
      btn(T("su.a.again"), { cls: "sm ghost", icon: "refresh", onclick: () => loadSetup().then(suRedraw) }),
    ),
    suMsg("mic"),
    suMac()
      ? h(
          "div",
          { class: "su-row" },
          h(
            "div",
            { class: "grow" },
            h("div", { class: "st-t" }, T("su.a.sys")),
            h("div", { class: "faint st-w" }, T("su.a.sysWhy")),
            h("div", { class: "st-w" }, h("b", {}, T("su.a.reopen")), T("su.a.reopenWhy")),
          ),
          SU.acks.audio ? chip(T("su.a.saidOn"), "good", { dot: true }) : null,
          btn(T("su.a.openSys"), {
            id: "su-audio",
            cls: "sm",
            icon: "jump",
            onclick: () => api.setupOpenPrivacy("audio").catch(() => {}),
          }),
          SU.acks.audio
            ? null
            : btn(T("su.a.did"), {
                id: "su-audio-ok",
                cls: "sm ghost",
                icon: "check",
                onclick: () => {
                  SU.acks.audio = true;
                  suSave();
                  suRedraw();
                },
              }),
        )
      : null,
    suMac() ? h("p", { class: "su-note" }, ico("warning"), h("span", {}, T("su.restartHint"))) : null,
  );
}

/** Only macOS has the System Audio Recording permission; Windows and Linux need nothing for the other side's sound. */
const suMac = () => ((SU.status && SU.status.platform) || "darwin") === "darwin";
/** Step 3 "Allow": the two permissions, then the screen choice. */
function allowPanel() {
  const d = permsPanel();
  d.insertBefore(
    h("div", { class: "su-sub" }, h("div", { class: "st-t" }, T("su.screens")), h("p", { class: "help" }, T("su.screens.note"))),
    d.querySelector(".su-note"),
  );
  d.insertBefore(screenPanel(), d.querySelector(".su-note"));
  return d;
}
const screensOk = () => !!(SU.status && (SU.status.displays >= 2 || SU.status.allowPrimary || SU.acks.screen));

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

/** The three required steps. done(ctx): ctx.practiced says a practice call exists. */
const REQUIRED_STEPS = [
  {
    id: "try",
    get title() {
      return T("su.try");
    },
    why: () => T("su.try.why"),
    done: (c) => c.practiced,
    panel: () => tryPanel(),
  },
  {
    id: "connect",
    get title() {
      return T("su.connect");
    },
    why: () => (keysMissing().length ? T("su.connect.missing", { names: keysMissing().join(T("su.and")) }) : T("su.connect.ok")),
    done: () => !!H.keys && !keysMissing().length,
    panel: () =>
      h(
        "div",
        { class: "su-body" },
        h("p", { class: "help" }, T("su.connect.short")),
        h("div", { class: "actions" }, btn(T("keys.add"), { id: "su-add-keys", icon: "key", cls: "sm", onclick: () => openKeysSheet() })),
      ),
  },
  {
    id: "allow",
    get title() {
      return T("su.allow");
    },
    why: () => T(suMac() ? "su.allow.why" : "su.allow.why.win"),
    done: (c) => c.hadLive || !!(SU.status && SU.status.mic === "granted" && (SU.acks.audio || !suMac()) && screensOk()),
    panel: () => allowPanel(),
  },
];

/** "Make it yours": optional, each skippable. Built after the page data is known (needs practice and check state). */
const OPTIONAL_STEPS = [
  {
    id: "about",
    get title() {
      return T("su.about");
    },
    why: () => (SU.profile && SU.profile.name ? T("su.about.hello", { name: SU.profile.name }) : T("su.about.why")),
    done: () => !!(SU.profile && SU.profile.name),
    panel: () => (SU.profile ? aboutForm("su") : h("div", { class: "loading" }, T("su.loading"))),
  },
  {
    id: "privacy",
    get title() {
      return T("su.privacy");
    },
    why: () => (SU.acks.privacy ? T("su.privacy.saved") : T("su.privacy.why")),
    done: () => !!SU.acks.privacy,
    panel: () => privacyPanel(),
  },
  {
    id: "mic",
    get title() {
      return T("su.mic");
    },
    why: () => (SU.status ? T("su.mic.now", { mic: fmtMic(SU.status.micDevice) }) : T("su.mic.why")),
    done: () => !!(SU.acks.mic || (SU.status && SU.status.micDevice !== ":default")),
    panel: () => micPanel(),
  },
  {
    id: "pack",
    get title() {
      return T("su.pack");
    },
    why: () => (SU.status ? (SU.status.pack.using === "user" ? T("su.pack.user") : T("su.pack.example")) : T("su.pack.why")),
    done: () => !!(SU.status && (SU.status.pack.using === "user" || SU.acks.pack)),
    panel: () => packPanel(),
  },
  {
    id: "check",
    get title() {
      return T("ready.run");
    },
    why: () => T("su.check.why"),
    done: (c) => c.fullOk,
    panel: () =>
      h(
        "div",
        { class: "su-body" },
        h("div", { class: "actions" }, btn(T("su.c.run"), { id: "setup-check", cls: "sm", icon: "mic", disabled: checking(), onclick: () => runCheck(false) })),
      ),
  },
];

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
function micPanel() {
  const s = SU.status;
  if (!ensureMics()) return h("div", { class: "loading" }, T("set.mic.looking"));
  const cur = s ? s.micDevice : ":default";
  const sel = h(
    "select",
    { id: "su-micsel", "aria-label": T("set.mic.label") },
    h("option", { value: ":default", selected: cur === ":default" }, T("set.mic.system") + (SU.mics.defaultInput ? ` (${SU.mics.defaultInput})` : "")),
    SU.mics.devices.map((d) => h("option", { value: ":" + d.index, selected: cur === ":" + d.index }, d.name)),
  );
  const odd = cur !== ":default" && !/^:\d{1,2}$/.test(cur);
  return h(
    "div",
    { class: "su-body" },
    h("p", { class: "help" }, T("su.mic.help")),
    odd ? h("p", { class: "help" }, T("su.mic.odd", { cur })) : null,
    h(
      "div",
      { class: "keyedit su-mic" },
      sel,
      btn(T("su.save"), {
        id: "su-micsave",
        cls: "sm primary",
        disabled: SU.busy.has("setmic"),
        onclick: () =>
          suAct("setmic", () => api.setupSetMic(sel.value), T("su.saved")).then((r) => {
            if (r && r.ok) {
              SU.acks.mic = true;
              suSave();
              loadSetup().then(suRedraw);
            }
          }),
      }),
      btn(T("su.mic.keep"), {
        cls: "sm ghost",
        onclick: () => {
          SU.acks.mic = true;
          suSave();
          suRedraw();
        },
      }),
      btn(T("su.mic.look"), {
        cls: "sm ghost",
        icon: "refresh",
        onclick: () => {
          SU.mics = null;
          suRedraw();
        },
      }),
    ),
    suMsg("setmic"),
  );
}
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
            onclick: () => suAct("onescreen", () => api.setupSetOneScreen(false), T("su.s.offMsg")).then(() => loadSetup().then(suRedraw)),
          })
        : btn(T("su.s.allow"), {
            id: "su-oneon",
            cls: "sm",
            onclick: () => suAct("onescreen", () => api.setupSetOneScreen(true), T("su.s.onMsg")).then(() => loadSetup().then(suRedraw)),
          }),
      btn(T("su.s.keep"), {
        cls: "sm ghost",
        onclick: () => {
          SU.acks.screen = true;
          suSave();
          suRedraw();
        },
      }),
    ),
    suMsg("onescreen"),
  );
}
/** Starter packs offered in setup. The first four are English; the web hosting example is Hebrew with English versions. */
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
      p.using === "user"
        ? null
        : btn(T("su.k.later"), {
            cls: "sm ghost",
            onclick: () => {
              SU.acks.pack = true;
              suSave();
              suRedraw();
            },
          }),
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
/** The guided setup card for Home: three required steps, then "Make it yours" (optional). Null when nothing is left to do (unless the user opened it from Settings). */
function setupCard() {
  if (isRunning()) return null;
  const d = doc(),
    ctx = {
      practiced: state.calls.length > 0, // a practice call, or any call at all
      hadLive: state.calls.some((c) => c.mode === "live" && !c.crashed),
      fullOk: !!(d && d.ok && d.at !== H.quickAt),
    };
  const SL = WingmanSetup;
  const doneOf = (s) => !!s.done(ctx),
    isSkipped = (s) => !!SU.skipped[s.id];
  const flags = { done: {}, skipped: SU.skipped };
  for (const s of REQUIRED_STEPS) flags.done[s.id] = doneOf(s);
  const pl = SL.plan({ ...flags, force: SU.force, closed: SU.acks.closed });
  if (!pl.visible) return null;
  const auto = SU.open === "auto" ? pl.next : SU.open;
  const toggle = (id) => {
    SU.open = auto === id ? "" : id;
    suRedraw();
  };
  const item = (s, n) => {
    const isOpen = auto === s.id,
      dn = doneOf(s),
      sk = isSkipped(s) && !dn;
    const row = h(
      "div",
      { class: "su-head" },
      dn ? ico("check") : h("span", { class: "tick" }),
      h("div", { class: "grow" }, h("div", { class: "st-t" }, n ? `${n}. ${s.title}` : s.title), h("div", { class: "faint st-w" }, s.why())),
      sk ? chip(T("su.skippedChip"), "") : null,
      h(
        "button",
        {
          type: "button",
          class: "btn sm" + (dn || sk ? " ghost" : ""),
          id: "su-toggle-" + s.id,
          "aria-expanded": isOpen ? "true" : "false",
          "aria-controls": "su-panel-" + s.id,
          onclick: () => toggle(s.id),
        },
        h("span", {}, isOpen ? T("su.close") : dn ? T("home.edit") : T("su.open")),
      ),
    );
    const panel = isOpen
      ? h(
          "div",
          { class: "su-panel", id: "su-panel-" + s.id },
          s.panel(),
          dn
            ? null
            : h(
                "div",
                { class: "actions su-skip" },
                isSkipped(s)
                  ? btn(T("su.undoSkip"), {
                      cls: "sm ghost",
                      onclick: () => {
                        delete SU.skipped[s.id];
                        suSave();
                        suRedraw();
                      },
                    })
                  : btn(T("su.skip"), {
                      id: "su-skip-" + s.id,
                      cls: "sm ghost",
                      onclick: () => {
                        SU.skipped[s.id] = true;
                        SU.open = "auto";
                        suSave();
                        announce(T("su.skipped", { title: s.title }));
                        suRedraw();
                      },
                    }),
              ),
        )
      : null;
    return h("li", { class: (dn ? "done " : "") + "has-panel" }, row, panel);
  };
  const ready = pl.ready
    ? h("p", { class: "su-note su-ready", id: "su-ready", role: "status" }, ico("check"), h("span", {}, h("b", {}, T("su.ready1")), T("su.ready2")))
    : null;
  return h(
    "section",
    { class: "card-big setup", "aria-labelledby": "setup-h" },
    h(
      "div",
      { class: "rhead" },
      h("h2", { id: "setup-h" }, T("su.title")),
      chip(SL.progressText(pl.count, pl.total, T("su.progress")), pl.ready ? "good" : "warn"),
      h("span", { class: "grow" }),
      pl.settled
        ? btn(T("su.close"), {
            id: "su-close",
            cls: "sm",
            onclick: () => {
              SU.force = false;
              SU.acks.closed = true;
              suSave();
              suRedraw();
            },
          })
        : null,
    ),
    ready,
    languageRow(),
    h(
      "ul",
      { class: "setuplist", "aria-label": T("su.required") },
      REQUIRED_STEPS.map((s, i) => item(s, i + 1)),
    ),
    h("h3", { class: "su-opt-h", id: "su-opt-h" }, T("su.opt")),
    h("p", { class: "faint su-opt-note" }, T("su.opt.note")),
    h(
      "ul",
      { class: "setuplist", "aria-labelledby": "su-opt-h" },
      OPTIONAL_STEPS.map((s) => item(s, 0)),
    ),
  );
}
