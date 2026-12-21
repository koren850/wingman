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
    r = { ok: false, error: "Could not reach the app." };
  }
  SU.busy.delete(id);
  const text =
    r && r.ok !== false
      ? typeof okText === "function"
        ? okText(r)
        : okText
      : r && r.error === "preview"
        ? "This is a preview, nothing was changed."
        : (r && (r.message || r.error)) || "That did not work. Check the details and try again.";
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
  ["male", "Male (אתה)"],
  ["female", "Female (את)"],
  ["neutral", "Neutral: avoid gendered forms"],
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
      placeholder: "Your first name",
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
      placeholder: "e.g. the name in Hebrew letters, a nickname",
      "aria-describedby": idp + "-spellings-h",
    }),
    "spellings",
  );
  const addr = h(
    "select",
    { id: idp + "-address", "aria-describedby": idp + "-address-h" },
    ADDRESS_LABELS.map(([v, t]) => h("option", { value: v, selected: v === d.address }, t)),
  );
  addr.addEventListener("change", () => {
    d.address = addr.value;
  });
  const about = bind(
    h("textarea", {
      id: idp + "-about",
      maxlength: "1500",
      rows: "3",
      placeholder: "Who you are and what you do, in a sentence or two",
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
      placeholder: "Your business, if you have one: what you sell, who your clients are",
      "aria-describedby": idp + "-business-h",
    }),
    "business",
  );
  biz.value = d.business;
  const form = h(
    "form",
    { class: "su-form", id: idp + "-form", novalidate: true },
    f(idp + "-name", "Name", "Wingman listens for it, to know when someone turns to you.", name),
    f(idp + "-spellings", "Other spellings (comma separated)", "How the speech service may write your name, for example in Hebrew letters.", sp),
    f(idp + "-address", "How to address you in Hebrew", "Wingman writes cards to you in this form.", addr),
    f(idp + "-about", "About you", "Free text. It goes into the AI's instructions.", about),
    f(idp + "-business", "Your business", "Optional. Makes client and support calls make sense.", biz),
    h(
      "div",
      { class: "actions" },
      h("button", { type: "submit", class: "btn primary", id: idp + "-save", disabled: SU.busy.has("about") }, ico("check"), h("span", {}, "Save")),
      h("span", { class: "sub" }, "Saved on this Mac only. Applies to the next call."),
    ),
    suMsg("about"),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await suAct("about", () => api.profileSet(suDraftToProfile(d)), "Saved. Applies to the next call.");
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
    ? chip("Allowed", "good", { dot: true })
    : m === "denied" || m === "restricted"
      ? chip("Blocked", "bad", { dot: true })
      : m === "not-determined"
        ? chip("Not asked yet", "warn", { dot: true })
        : chip("Unknown", "", { dot: true });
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
    h(
      "div",
      { class: "grow" },
      h("div", { class: "st-t" }, "Responsible use"),
      h("div", { class: "faint st-w" }, "Tell the other people on the call that you use a live assistant, and follow your local recording-consent laws."),
    ),
    SU.acks.consent
      ? chip("You said you understand", "good", { dot: true })
      : btn("I understand", {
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
  if (!st) return h("div", { class: "loading" }, "Loading…");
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
          onclick: () => suAct(id, () => api.setSetting(key, !on), "Saved. Applies to the next call.").then(() => loadSetup().then(suRedraw)),
        },
        h("span", { class: "knob", "aria-hidden": "true" }),
        h("span", { class: "sl" }, on ? "On" : "Off"),
      ),
    );
  };
  return h(
    "div",
    { class: "su-body" },
    h(
      "p",
      { class: "help" },
      "Wingman sends the call audio to Deepgram to turn it into text. It sends the text to Anthropic for the AI answers. Audio is never saved on your Mac. You decide two things:",
    ),
    sw(
      "consent",
      "privacy.requireConsentAck",
      st.requireConsent,
      "Ask me before listening starts",
      "On: every call waits until you press Start listening, so no audio leaves your Mac before that. Off: listening starts together with the call.",
    ),
    suMsg("consent"),
    sw(
      "mip",
      "stt.deepgram.mipOptOut",
      st.mipOptOut,
      "Keep my audio out of Deepgram's model training",
      "On: Deepgram is asked not to use your audio to improve its models. Off: it may.",
      "Cost note: Deepgram does not publish a price for opting out, and some users report a higher rate. Check your Deepgram bill after the first calls.",
    ),
    suMsg("mip"),
    h(
      "div",
      { class: "actions" },
      btn("Done, keep these choices", {
        id: "su-privacy-ok",
        cls: "sm primary",
        icon: "check",
        onclick: () => {
          SU.acks.privacy = true;
          suSave();
          suRedraw();
        },
      }),
      h("span", { class: "sub" }, "You can change both later in Settings."),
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
      h("div", { class: "grow" }, h("div", { class: "st-t" }, "Microphone"), h("div", { class: "faint st-w" }, "Lets Wingman hear you.")),
      micChip(),
      m === "granted"
        ? null
        : btn(m === "not-determined" ? "Allow microphone" : "Open Microphone settings", {
            id: "su-mic",
            cls: "sm",
            icon: "mic",
            disabled: SU.busy.has("mic"),
            onclick: () =>
              suAct(
                "mic",
                async () => (m === "not-determined" ? api.setupAskMic() : api.setupOpenPrivacy("mic")),
                (r) => (r && r.granted ? "Microphone allowed." : "Opened. Switch Wingman on, then press Check again."),
              ).then(() => loadSetup().then(suRedraw)),
          }),
      btn("Check again", { cls: "sm ghost", icon: "refresh", onclick: () => loadSetup().then(suRedraw) }),
    ),
    suMsg("mic"),
    suMac()
      ? h(
          "div",
          { class: "su-row" },
          h(
            "div",
            { class: "grow" },
            h("div", { class: "st-t" }, "System Audio Recording"),
            h(
              "div",
              { class: "faint st-w" },
              "Lets Wingman hear the other side of the call. macOS does not tell apps whether this is on, so the readiness check tests it for real.",
            ),
            h(
              "div",
              { class: "st-w" },
              h("b", {}, "After you allow it, quit and reopen Wingman."),
              " macOS only applies the new permission to an app that starts again.",
            ),
          ),
          SU.acks.audio ? chip("You said it is on", "good", { dot: true }) : null,
          btn("Open System Audio Recording settings", {
            id: "su-audio",
            cls: "sm",
            icon: "jump",
            onclick: () => api.setupOpenPrivacy("audio").catch(() => {}),
          }),
          SU.acks.audio
            ? null
            : btn("I allowed it", {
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
    panel: () => (SU.profile ? aboutForm("su") : h("div", { class: "loading" }, "Loading…")),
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
        h(
          "div",
          { class: "actions" },
          btn("Run readiness check", { id: "setup-check", cls: "sm", icon: "mic", disabled: checking(), onclick: () => runCheck(false) }),
        ),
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
    h(
      "p",
      { class: "help" },
      "The microphone Wingman listens to for your voice. Avoid AirPods or other Bluetooth headsets for the first calls: macOS drops the sound quality when they act as a microphone.",
    ),
    odd ? h("p", { class: "help" }, `Your settings use a custom device (${cur}). Choosing below replaces it.`) : null,
    h(
      "div",
      { class: "keyedit su-mic" },
      sel,
      btn("Save", {
        id: "su-micsave",
        cls: "sm primary",
        disabled: SU.busy.has("setmic"),
        onclick: () =>
          suAct("setmic", () => api.setupSetMic(sel.value), "Saved. Applies to the next call.").then((r) => {
            if (r && r.ok) {
              SU.acks.mic = true;
              suSave();
              loadSetup().then(suRedraw);
            }
          }),
      }),
      btn("Keep the default", {
        cls: "sm ghost",
        onclick: () => {
          SU.acks.mic = true;
          suSave();
          suRedraw();
        },
      }),
      btn("Look again", {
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
  if (!s) return h("div", { class: "loading" }, "Loading…");
  if (s.displays >= 2)
    return h(
      "div",
      { class: "su-body" },
      h(
        "p",
        { class: "help" },
        `${s.displays} screens found. The answer window opens on the second one. When you share your screen in a call, share the other screen (or one window), never the one with the answers.`,
      ),
    );
  return h(
    "div",
    { class: "su-body" },
    h(
      "p",
      { class: "help" },
      "Wingman shows its answers in a small window on a second screen, because that window must never be in your screen share. You have one screen, so the answer window stays closed. The call still works, and every answer is saved in the Wingman window. If you cannot add a second screen, you can allow the window on this screen: then share one window in your call, never the whole screen.",
    ),
    s.allowPrimary
      ? h(
          "p",
          { class: "su-note" },
          ico("warning"),
          h("span", {}, h("b", {}, "The answer window is allowed on this screen. "), "Do not share this screen in a call. Share a single window instead."),
        )
      : null,
    h(
      "div",
      { class: "actions" },
      s.allowPrimary
        ? btn("Turn it off again", {
            id: "su-oneoff",
            cls: "sm",
            onclick: () =>
              suAct("onescreen", () => api.setupSetOneScreen(false), "Off. The answer window stays closed with one screen.").then(() =>
                loadSetup().then(suRedraw),
              ),
          })
        : btn("Allow the answer window on this screen", {
            id: "su-oneon",
            cls: "sm",
            onclick: () => suAct("onescreen", () => api.setupSetOneScreen(true), "On. Do not share this screen.").then(() => loadSetup().then(suRedraw)),
          }),
      btn("Keep it closed", {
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
  ["sales", "Sales (B2B software)", "Calls with prospects: what we do, integrations, security, onboarding, next steps."],
  ["support", "Customer support", "Calls about a problem with a software product: login, slow, sync, billing, escalate."],
  ["interview", "Job interview practice", "Practice mode only: outlines for behavioural and technical questions."],
  ["empty", "Empty (write your own)", "Only the safe 'check and come back' cards. You write the rest."],
  ["example", "Web hosting (example)", "An invented web and hosting business, in Hebrew with English versions."],
];
function packPanel() {
  const s = SU.status;
  if (!s) return h("div", { class: "loading" }, "Loading…");
  const p = s.pack;
  SU.pick = SU.pick || "sales";
  const picker = h(
    "fieldset",
    { class: "su-picks" },
    h("legend", { class: "help" }, "Start from"),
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
        h("span", {}, h("b", {}, label), " ", h("span", { class: "muted" }, text)),
      ),
    ),
  );
  return h(
    "div",
    { class: "su-body" },
    h(
      "p",
      { class: "help" },
      p.using === "user"
        ? `Wingman prepares its answers from your own files (${p.userFiles.join(", ")}) in ${p.userDir}.`
        : "Until you pick one, Wingman has no prepared answers; it still helps from what is said in the call. Pick a starter that is close to your work. It is copied to your own folder, and you edit the copy there.",
    ),
    p.canCopy ? picker : null,
    h(
      "div",
      { class: "actions" },
      p.canCopy
        ? btn("Copy to my folder", {
            id: "su-copypack",
            cls: "sm",
            icon: "folder",
            disabled: SU.busy.has("pack"),
            onclick: () =>
              suAct(
                "pack",
                () => api.setupCopyPack(SU.pick),
                (r) => `Copied ${r.copied.length} files to ${r.dir}. Edit them there; changes apply to the next call.`,
              ).then(() => loadSetup().then(suRedraw)),
          })
        : null,
      p.using === "user" ? btn("Show my answers folder", { cls: "sm", icon: "folder", onclick: () => api.setupRevealPack().catch(() => {}) }) : null,
      p.using === "user"
        ? null
        : btn("Not now", {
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

/** The guided setup card for Home: three required steps, then "Make it yours" (optional). Null when nothing is left to do (unless the user opened it from Settings). */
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
