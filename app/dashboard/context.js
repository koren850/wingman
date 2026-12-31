"use strict";
// The Meeting context box (renderer): one optional box on Home where the user pastes text or drops a file, with a few small fields behind "More".
// Pasted text is saved with the meeting (tray/plans.cjs, setContext) and is plain background for the call. "Prepare" asks the main process to digest it;
// until the digest exists it shows what is saved, so the box and the panel below work without any model.
// Files: .txt, .md, .pdf (only with pdftotext), .ics (calendar invite). Long files are cut into parts of about 500 tokens when they are added (tray/attachments.cjs).
// Classic script, loaded after home.js (uses H, h, ico, btn, chip, tip, T, api, $, state, announce, errorBox, knowsPanel, KN, WingmanPlans).

const CTX_MAX = 30000; // characters in the text box (the files share the 40,000 character limit)
const FORM_IDS = { context: "ctx-text", title: "plan-title", at: "plan-at", who: "plan-who", goal: "plan-goal", mustCover: "plan-must", kind: "plan-kind" };

/** The values in the form now ("" for a field that is not drawn). */
function readForm() {
  const g = (id) => {
    const e = $(id);
    return e ? e.value : "";
  };
  const o = {};
  for (const [k, id] of Object.entries(FORM_IDS)) o[k] = g(id);
  return o;
}
/** Plan edits that were typed but not saved. Kept while the page redraws, never dropped. */
function captureDraft() {
  const f = $("plan-form");
  // Only the form that was drawn for the open editor counts. The form of an earlier editor can still be on screen: reading it would put its text into this meeting.
  if (!f || H.editor.status === "loading" || f.getAttribute("data-editor") !== editorTag()) return;
  H.draft = readForm();
  const more = $("ctx-more");
  if (more) H.moreOpen = more.getAttribute("aria-expanded") === "true";
}

/** Marks a form with the editor it was drawn for. A form drawn while the editor still loads belongs to nobody. */
const editorTag = () => (H.editor.status === "loading" ? "loading" : String(H.editor.token));
/** Puts these values in the form. The form on screen is let go first, or the redraw would read it back over them. */
function fillForm(v) {
  const f = $("plan-form");
  if (f) f.setAttribute("data-editor", "");
  H.draft = v;
  renderSide();
}

/* ---------- typed but not saved ----------
 * H.unsaved = { id, draft } while the form differs from what is saved (H.base), else null. It outlives the form: Home opens it again after a visit to Settings.
 * It is dropped only by a save, by Cancel, or by "Don't save". */
const KEEP_KEY = "wingman.unsavedMeeting";
/** Called on every change in the form. */
function noteUnsaved() {
  const f = $("plan-form");
  if (!f || !H.editing || H.editor.status === "loading" || f.getAttribute("data-editor") !== editorTag()) return;
  const v = readForm(),
    base = H.base || {};
  H.unsaved = Object.keys(v).some((k) => v[k] !== (base[k] || "")) ? { id: H.editId, draft: v } : null;
}
/** The window is about to load again (a new language): the text waits in the session store for the next page, which takes it out at once. */
function keepUnsavedOverReload() {
  if (!H.unsaved) return;
  try {
    sessionStorage.setItem(KEEP_KEY, JSON.stringify(H.unsaved));
  } catch {
    /* no store: the text is lost with the page, as before */
  }
}
/** Opens the meeting with the unsaved text again. Returns whether there was one. */
async function restoreUnsaved() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEEP_KEY) || "null");
    sessionStorage.removeItem(KEEP_KEY);
    if (kept && kept.draft && !H.unsaved) H.unsaved = { id: String(kept.id || ""), draft: kept.draft };
  } catch {
    /* nothing kept */
  }
  const u = H.unsaved;
  if (!u || H.editing) return false;
  await openEditor(H.plans.some((m) => m.id === u.id) ? u.id : "", u.draft); // the meeting is gone: its text opens as a new one
  return true;
}
/** The form has text that is not saved and the person is leaving it: ask in the form. `then` runs after Save or Don't save. */
function askUnsaved(then) {
  const err = $("plan-err");
  if (!err) return then();
  err.textContent = "";
  const save = btn(T("ctx.unsaved.save"), {
    id: "unsaved-save",
    cls: "sm primary",
    onclick: async () => {
      if (!(await saveFromForm(false))) return;
      closeEditor(false);
      announce(T("ctx.saved"));
      then();
    },
  });
  err.append(
    h(
      "div",
      { class: "eb unsaved", role: "alert", id: "unsaved" },
      ico("warning"),
      h("div", { class: "eb-text" }, h("div", { class: "eb-what" }, T("ctx.unsaved"))),
      save,
      btn(T("ctx.unsaved.drop"), {
        id: "unsaved-drop",
        cls: "sm",
        onclick: () => {
          closeEditor(true);
          then();
        },
      }),
    ),
  );
  err.scrollIntoView({ block: "center" });
  save.focus({ preventScroll: true });
}

/** Draws the file list, meter and message from the store state. */
function drawContextFiles(st, list, meter) {
  if (!st) return;
  H.attach = st;
  list.textContent = "";
  for (const a of st.files) {
    list.append(
      h(
        "li",
        {},
        ico("attach"),
        h("span", { class: "att-name", dir: "auto", lang: langOf(a.name) }, a.name),
        h(
          "span",
          { class: "faint att-n" },
          a.chunks > 1
            ? T("ctx.fileParts", { n: a.chars.toLocaleString(UI_LOCALE()), parts: a.chunks })
            : T("ctx.fileChars", { n: a.chars.toLocaleString(UI_LOCALE()) }),
        ),
        h(
          "label",
          { class: "faint att-theirs", title: T("ctx.theirs.tip") },
          h("input", {
            type: "checkbox",
            ...(a.theirs ? { checked: "" } : {}),
            "aria-label": T("ctx.theirs.aria", { name: a.name }),
            onchange: async (e) => {
              try {
                drawContextFiles(await api.attachOwner(H.editId, a.id, e.target.checked), list, meter);
              } catch (x) {
                showError(String(x.message || x));
              }
            },
          }),
          " ",
          T("ctx.theirs"),
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn ghost sm",
            "aria-label": T("ctx.removeFile", { name: a.name }),
            onclick: async () => {
              try {
                drawContextFiles(await api.attachRemove(H.editId, a.id), list, meter);
                announce(T("ctx.removed"));
                $("ctx-text") && $("ctx-text").focus();
              } catch (x) {
                showError(String(x.message || x));
              }
            },
          },
          ico("x"),
          h("span", {}, T("ctx.remove")),
        ),
      ),
    );
  }
  const used = st.files.reduce((n, a) => n + a.chars, 0);
  meter.textContent = st.files.length ? T("ctx.meter", { used: used.toLocaleString(UI_LOCALE()), max: st.maxChars.toLocaleString(UI_LOCALE()) }) : "";
}
const UI_LOCALE = () => (WingmanI18n.lang === "he" ? "he-IL" : "en");

/** Opens the editor for plan `id` ("" = a new one). Loads its files and its pasted text first. typed: unsaved text to put over the saved values.
 *  Text that is not saved in another open meeting is never dropped: the person is asked first. */
async function openEditor(id, typed) {
  if (H.editing && H.unsaved && !typed) {
    const ta = $("ctx-text");
    if (id !== H.editId) askUnsaved(() => openEditor(id));
    else if (ta) ta.focus();
    return;
  }
  H.editor = HL.editorBegin(H.editor, id);
  const tok = H.editor.token;
  H.editId = id;
  H.editing = true;
  H.planOpen = true;
  H.draft = null;
  H.attach = null;
  H.prepared = null;
  H.prepNote = "";
  const cur = id ? H.plans.find((m) => m.id === id) : null;
  const attach = await api.attachList(id).catch(() => null);
  if (!HL.editorLoaded(H.editor, tok)) return; // closed, or another plan was opened, while the files were loading
  const ctx = id ? await api.planContext(id).catch(() => "") : "";
  const open = HL.editorLoaded(H.editor, tok);
  if (!open) return;
  H.editor = open;
  H.attach = attach;
  if (cur) H.draft = { context: ctx, title: cur.title, at: cur.atInput || "", who: cur.who, goal: cur.goal, mustCover: cur.mustCover, kind: cur.kind || "" };
  H.moreOpen = !!(cur && (cur.title || cur.who || cur.goal || cur.mustCover || cur.at));
  renderSide();
  H.base = $("plan-form") ? readForm() : { ...(H.draft || {}) }; // what is saved, as the form shows it
  if (typed) {
    H.moreOpen = H.moreOpen || !!(typed.title || typed.who || typed.goal || typed.mustCover || typed.at);
    fillForm({ ...typed });
    H.unsaved = { id, draft: typed };
  }
  const f = $("ctx-text");
  if (f) {
    f.scrollIntoView({ block: "center" });
    f.focus({ preventScroll: true });
  }
}
/** Closes the editor. discard: an unsaved new meeting's background files are thrown away. */
function closeEditor(discard) {
  if (discard && !H.editId) api.discardDraft().catch(() => {});
  H.unsaved = null;
  H.base = null;
  H.editor = HL.editorClose(H.editor);
  H.editing = false;
  H.planOpen = false;
  H.draft = null;
  H.editId = "";
  H.attach = null;
  H.prepared = null;
  renderSide();
}

/**
 * Saves the form. Returns the saved plan, or null (the error is shown in the form). stay: keep the editor open (Prepare); a new plan then gets its id.
 * Nothing is sent for a field the form does not have.
 */
async function saveFromForm(stay) {
  const err = $("plan-err");
  if (err) err.textContent = "";
  const v = readForm();
  let r;
  try {
    r = await api.savePlan({ id: H.editId, ...v });
  } catch (x) {
    r = { ok: false, error: String((x && x.message) || x) };
  }
  if (!r || !r.ok) {
    if (err) {
      err.textContent = "";
      err.append(errorBox(r && r.error ? r.error : "could not save", { paste: $("ctx-text") }));
    }
    return null;
  }
  H.plans = await api.plansList().catch(() => H.plans);
  api
    .recentPlans()
    .then((l) => {
      H.recent = l;
    })
    .catch(() => {});
  if (r.warning && err) err.append(errorBox(r.warning, { paste: $("ctx-text") }));
  H.unsaved = null; // saved
  if (stay) {
    H.editId = r.plan.id;
    H.draft = { ...v };
    H.base = { ...v };
    noteUnsaved(); // what was typed while it was being saved
  }
  updateCallPanel(true);
  return r.plan;
}

/** Prepare: save, ask the main process to digest, and show what Wingman knows. With no digest the saved text is plain background and the panel shows the saved details. */
async function prepareContext() {
  const btnEl = $("ctx-prepare");
  if (btnEl) btnEl.disabled = true;
  const note = $("ctx-prep-note");
  if (note) note.textContent = T("ctx.preparing");
  try {
    const plan = await saveFromForm(true);
    if (!plan) {
      if (note) note.textContent = "";
      return;
    }
    let r = null;
    try {
      r = await api.preparePlan(plan.id, WingmanI18n.lang);
    } catch {
      r = null;
    }
    const model = r && r.digest && r.model ? r.model : KN.fromSaved(plan);
    H.prepared = model;
    const why = r && !r.digest ? r.reason : "";
    const read = r && r.partial ? " " + T("ctx.prep.partial", r.partial) : "";
    H.prepNote =
      r && r.digest ? T("ctx.prepared") + read : why && T("ctx.prep." + why) !== "ctx.prep." + why ? T("ctx.prep." + why) : T("ctx.preparedNoDigest");
    const failed = !r || why === "failed" || why === "timeout"; // a real failure gets a box with a button; "no digest yet" is only a note
    const slot = $("ctx-prepared");
    if (slot) {
      slot.textContent = "";
      slot.append(h("p", { class: "sub", id: "ctx-prep-done", role: "status" }, H.prepNote), understoodLine(model), knowsPanel(model, { id: "knows-before" }));
      if (failed) slot.prepend(errorBox("digest failed", { retry: () => prepareContext() }));
    }
    announce(H.prepNote);
    const f = $("knows-before-h");
    if (f) {
      f.setAttribute("tabindex", "-1");
      f.focus();
    }
  } finally {
    if (btnEl) btnEl.disabled = false;
    if (note && $("ctx-prep-done")) note.textContent = "";
  }
}

/** The Meeting context box. Only drawn while the editor is open. */
function editorCard() {
  if (!H.editing && !H.planOpen) return null;
  const cur = H.editId ? H.plans.find((m) => m.id === H.editId) : null;
  const b = H.draft || { context: "", title: "", at: "", who: "", goal: "", mustCover: "", kind: "" };
  const sec = h("section", { class: "card-big plan seq cur", "aria-labelledby": "plan-h", id: "ctx-card" });
  sec.append(h("div", { class: "rhead" }, h("h2", { id: "plan-h" }, T("ctx.title")), chip(T("ctx.optional"), ""), tip(T("ctx.tip"))));
  sec.append(h("p", { class: "help", id: "ctx-help" }, T("ctx.help")));

  const ta = h("textarea", {
    id: "ctx-text",
    rows: "7",
    maxlength: String(CTX_MAX),
    dir: "auto",
    placeholder: T("ctx.placeholder"),
    "aria-describedby": "ctx-help ctx-count",
  });
  ta.value = b.context || "";
  const count = h("p", { class: "faint ctx-count", id: "ctx-count" });
  const upd = () => {
    count.textContent = ta.value.length ? T("ctx.count", { n: ta.value.length.toLocaleString(UI_LOCALE()), max: CTX_MAX.toLocaleString(UI_LOCALE()) }) : "";
  };
  ta.addEventListener("input", upd);
  upd();

  // files
  const list = h("ul", { class: "att-list", "aria-label": T("ctx.files") });
  const meter = h("div", { class: "sub", id: "att-meter" });
  const msg = h("div", { class: "ctx-msg", role: "status", id: "att-msg" });
  const file = h("input", {
    type: "file",
    id: "att-file",
    multiple: "",
    hidden: "",
    accept: ".txt,.md,.docx,.eml,.ics,text/plain,text/markdown,text/calendar,message/rfc822",
  });
  const setAccept = (st) => {
    file.accept =
      st && st.pdf
        ? ".txt,.md,.docx,.eml,.ics,.pdf,text/plain,text/markdown,text/calendar,message/rfc822,application/pdf"
        : ".txt,.md,.docx,.eml,.ics,text/plain,text/markdown,text/calendar,message/rfc822";
  };
  const redraw = (st) => {
    setAccept(st);
    drawContextFiles(st, list, meter);
  };
  const showMsg = (raw, o) => {
    msg.textContent = "";
    if (raw) msg.append(errorBox(raw, { paste: ta, files: $("ctx-choose"), ...(o || {}) }));
  };
  const prefill = (f) => {
    // A calendar invite fills the small fields that are still empty.
    if (!f) return;
    const set = (id, val) => {
      const e = $(id);
      if (e && val && !e.value.trim()) {
        e.value = val;
        return true;
      }
      return false;
    };
    const did = [set("plan-title", f.title), set("plan-who", f.who), f.at ? set("plan-at", WingmanPlans.toInputValue(f.at)) : false].some(Boolean);
    if (did) {
      openMore(true);
      announce(T("ctx.icsFilled"));
    }
  };
  const addFiles = async (files) => {
    msg.textContent = "";
    for (const f of files) {
      if (f.size > 2 * 1024 * 1024) {
        showMsg("2 MB");
        continue;
      }
      try {
        const r = await api.attachAdd(H.editId, f.name, new Uint8Array(await f.arrayBuffer()));
        redraw(r.state);
        if (!r.ok) {
          showMsg(r.error === "preview" ? "preview" : r.error || "bad file");
          continue;
        }
        prefill(r.fields);
        msg.textContent = r.truncated
          ? T("ctx.cut", { name: f.name })
          : r.chunks > 1
            ? T("ctx.addedParts", { name: f.name, parts: r.chunks })
            : T("ctx.added", { name: f.name });
        announce(msg.textContent);
      } catch (x) {
        showMsg(String((x && x.message) || x));
      }
    }
    file.value = "";
  };
  file.addEventListener("change", () => addFiles([...file.files]));
  const choose = btn(T("ctx.choose"), { id: "ctx-choose", icon: "attach", onclick: () => file.click() });
  const drop = h(
    "div",
    { class: "ctx-drop", id: "ctx-drop", role: "group", "aria-label": T("ctx.dropLabel") },
    ico("plus"),
    h("span", { class: "ctx-drop-t" }, T("ctx.drop")),
    choose,
    file,
  );
  const over = (on) => drop.classList.toggle("over", on);
  for (const el of [drop, sec]) {
    el.addEventListener("dragover", (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) {
        e.preventDefault();
        over(true);
      }
    });
    el.addEventListener("dragleave", (e) => {
      if (e.target === drop || e.target === sec) over(false);
    });
    el.addEventListener("drop", (e) => {
      over(false);
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        e.preventDefault();
        addFiles([...e.dataTransfer.files]);
      }
    });
  }
  if (H.attach) redraw(H.attach);
  else
    api
      .attachList(H.editId)
      .then(redraw)
      .catch(() => {});

  // A web page address and the next calendar event: the same box, two more ways in (main process reads them; nothing is stored for the calendar until the user says yes)
  const urlIn = h("input", {
    type: "text",
    id: "ctx-url",
    class: "ctx-url",
    maxlength: "2000",
    autocomplete: "off",
    spellcheck: "false",
    dir: "ltr",
    placeholder: T("ctx.url.ph"),
    "aria-describedby": "ctx-url-h",
  });
  const urlBtn = btn(T("ctx.url.add"), { id: "ctx-url-add", icon: "plus" });
  const readUrl = async () => {
    const u = urlIn.value.trim();
    if (!u) return urlIn.focus();
    msg.textContent = "";
    urlBtn.disabled = true;
    msg.append(h("p", { class: "sub", role: "status" }, T("ctx.url.reading")));
    try {
      const r = await api.ctxUrl(H.editId, u);
      redraw(r.state);
      msg.textContent = "";
      if (!r.ok) return showMsg(r.error === "preview" ? "preview" : r.error || "bad page", { retry: readUrl });
      urlIn.value = "";
      msg.textContent = r.truncated ? T("ctx.cut", { name: r.name }) : T("ctx.url.added", { name: r.name });
      announce(msg.textContent);
    } catch (x) {
      msg.textContent = "";
      showMsg(String((x && x.message) || x));
    } finally {
      urlBtn.disabled = false;
    }
  };
  urlBtn.addEventListener("click", readUrl);
  urlIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      readUrl();
    }
  });
  const calBox = h("div", { class: "ctx-cal", id: "ctx-cal", "aria-live": "polite" });
  const calBtn = btn(T("ctx.cal.use"), { id: "ctx-cal-use", icon: "plan" });
  const calSay = (...kids) => {
    calBox.textContent = "";
    calBox.append(...kids.filter(Boolean)); // append would write the word "null"
  };
  const lookCalendar = async () => {
    msg.textContent = "";
    calBtn.disabled = true;
    calSay(h("p", { class: "sub", role: "status" }, T("ctx.cal.looking")));
    let r;
    try {
      r = await api.ctxCalPreview();
    } catch (x) {
      r = { ok: false, error: String((x && x.message) || x) };
    }
    calBtn.disabled = false;
    if (r && r.code === "nourl") {
      // No address yet: ask for it here. It is saved as the setting context.calendarUrl.
      const inp = h("input", {
        type: "text",
        id: "ctx-cal-url",
        class: "ctx-url",
        dir: "ltr",
        maxlength: "600",
        spellcheck: "false",
        placeholder: "https://…ics",
        "aria-label": T("ctx.cal.url"),
      });
      const save = async () => {
        const res = await api.ctxCalSave(inp.value.trim()).catch((x) => ({ ok: false, message: String((x && x.message) || x) }));
        if (!res || !res.ok) return calSay(errorBox(res && res.message ? res.message : "calendar address", { paste: ta }), inp);
        announce(T("ctx.cal.saved"));
        lookCalendar();
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          save();
        }
      });
      calSay(h("p", { class: "sub" }, T("ctx.cal.setup")), h("div", { class: "ctx-row" }, inp, btn(T("ctx.cal.save"), { id: "ctx-cal-save", onclick: save })));
      return inp.focus();
    }
    if (!r || !r.ok) return calSay(errorBox(r && r.error ? r.error : "calendar address", { paste: ta }));
    const when = new Date(r.when).toLocaleString(UI_LOCALE(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    calSay(
      h("p", { class: "sub", dir: "auto" }, T("ctx.cal.found", { title: r.title, when }), r.who ? " " + T("ctx.cal.who", { who: r.who }) : ""),
      r.about ? h("p", { class: "sub ctx-cal-about", dir: "auto" }, r.about) : null,
      r.cut ? h("p", { class: "sub", id: "ctx-cal-cut" }, T("ctx.cal.cut")) : null,
      h("p", { class: "sub" }, T("ctx.cal.ask")),
      h(
        "div",
        { class: "ctx-row" },
        btn(T("ctx.cal.yes"), {
          id: "ctx-cal-yes",
          cls: "primary",
          icon: "check",
          onclick: async () => {
            const a = await api.ctxCalUse(H.editId).catch((x) => ({ ok: false, error: String((x && x.message) || x) }));
            redraw(a.state);
            if (!a.ok) return calSay(errorBox(a.error || "calendar address", { paste: ta }));
            calSay();
            prefill(a.fields);
            msg.textContent = T("ctx.cal.added", { name: a.name });
            announce(msg.textContent);
          },
        }),
        btn(T("ctx.cal.no"), {
          id: "ctx-cal-no",
          onclick: () => {
            calSay();
            announce(T("ctx.cal.dismissed"));
            calBtn.focus();
          },
        }),
      ),
    );
    const yes = $("ctx-cal-yes");
    if (yes) yes.focus();
  };
  calBtn.addEventListener("click", lookCalendar);
  const sources = h(
    "div",
    { class: "ctx-sources", id: "ctx-sources" },
    h("label", { for: "ctx-url", class: "ctx-label" }, T("ctx.url.label")),
    h("div", { class: "ctx-row" }, urlIn, urlBtn),
    h("p", { class: "help", id: "ctx-url-h" }, T("ctx.url.help")),
    h("div", { class: "ctx-row" }, calBtn),
    calBox,
  );

  // "More": the small fields
  const f = (id, label, help, el) =>
    h("div", { class: "field" }, h("label", { for: id }, label), el, help ? h("p", { class: "help", id: id + "-h" }, help) : null);
  const inp = (id, max, val, ph, extra) =>
    h("input", {
      type: "text",
      id,
      maxlength: String(max),
      autocomplete: "off",
      dir: "auto",
      value: val || "",
      placeholder: ph,
      "aria-describedby": id + "-h",
      ...(extra || {}),
    });
  // The kind of call: on the form itself, because it changes what the cards look for. Auto = Wingman decides during the call.
  const kindSel = h("select", { id: "plan-kind", class: "mode-sel", "aria-describedby": "plan-kind-h" });
  const kinds = WingmanMode.options(MODE.custom);
  if (b.kind && !kinds.some((o) => o.id === b.kind)) kinds.push({ id: b.kind }); // a custom mode that is not loaded yet, or is gone: saving must not drop it
  for (const o of kinds)
    kindSel.append(
      h("option", { value: o.id === "auto" ? "" : o.id, dir: "auto" }, o.id === "auto" ? T("mode.autoOpt") : WingmanMode.labelOf(o.id, T, MODE.custom)),
    );
  kindSel.value = b.kind || "";
  const pointsBtn = btn(T("ctx.points.add"), { id: "plan-points", icon: "plus", cls: "sm" });
  const showPoints = () => (pointsBtn.hidden = !WingmanKinds.points(kindSel.value, "en").length);
  showPoints();
  kindSel.addEventListener("change", showPoints);
  pointsBtn.addEventListener("click", () => {
    const have = must.value
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
    const more = WingmanKinds.points(kindSel.value, WingmanI18n.lang).filter((p) => !have.includes(p));
    must.value = [...have, ...more].join("\n").slice(0, 600);
    openMore(true);
    must.focus();
    announce(T("ctx.points.added", { n: more.length }));
  });
  const title = inp("plan-title", 80, b.title, T("ctx.f.title.ph"));
  const at = h("input", { type: "datetime-local", id: "plan-at", value: b.at || "", "aria-describedby": "plan-at-h" });
  const who = inp("plan-who", 120, b.who, T("ctx.f.who.ph"));
  const goal = inp("plan-goal", 200, b.goal, T("ctx.f.goal.ph"));
  const must = h("textarea", { id: "plan-must", maxlength: "600", rows: "2", dir: "auto", placeholder: T("ctx.f.must.ph"), "aria-describedby": "plan-must-h" });
  must.value = b.mustCover || "";
  const moreBox = h(
    "div",
    { id: "ctx-more-box", class: "ctx-more", role: "group", "aria-label": T("ctx.more") },
    h("div", { class: "frow" }, f("plan-who", T("ctx.f.who"), T("ctx.f.who.help"), who), f("plan-goal", T("ctx.f.goal"), T("ctx.f.goal.help"), goal)),
    f("plan-must", T("ctx.f.must"), T("ctx.f.must.help"), must),
    h("div", { class: "frow" }, f("plan-title", T("ctx.f.title"), T("ctx.f.title.help"), title), f("plan-at", T("ctx.f.at"), T("ctx.f.at.help"), at)),
  );
  const moreBtn = h("button", { type: "button", class: "linkbtn ctx-morebtn", id: "ctx-more", "aria-expanded": "false", "aria-controls": "ctx-more-box" });
  function openMore(on) {
    moreBtn.setAttribute("aria-expanded", on ? "true" : "false");
    moreBox.hidden = !on;
    moreBtn.textContent = on ? T("ctx.less") : T("ctx.more");
  }
  openMore(!!H.moreOpen);
  moreBtn.addEventListener("click", () => openMore(moreBtn.getAttribute("aria-expanded") !== "true"));

  const err = h("div", { class: "formerr", id: "plan-err" });
  const prepared = h("div", { id: "ctx-prepared", class: "ctx-prepared", "aria-live": "polite" });
  const model = H.prepared || (cur ? KN.fromSaved(cur) : null);
  if (H.prepared)
    prepared.append(
      h("p", { class: "sub", id: "ctx-prep-done", role: "status" }, H.prepNote || ""),
      understoodLine(H.prepared),
      knowsPanel(H.prepared, { id: "knows-before" }),
    );
  else if (cur && model && KN.count(model)) prepared.append(understoodLine(model), knowsPanel(model, { id: "knows-before" }));
  else prepared.append(understoodLine(model || { sections: {} }));
  if (cur && cur.stale && !H.prepared) prepared.prepend(h("p", { class: "sub", id: "ctx-stale", role: "status" }, T("ctx.stale")));
  // A digest saved by an earlier Prepare is shown too (not only the one made in this window session).
  if (cur && !H.prepared)
    api
      .knowsGet("before", WingmanI18n.lang, cur.id)
      .then((r) => {
        if (r && r.ok && r.model && r.model.source === "digest" && !H.prepared && prepared.isConnected) {
          prepared.textContent = "";
          prepared.append(understoodLine(r.model), knowsPanel(r.model, { id: "knows-before" }));
        }
      })
      .catch(() => {});

  const form = h(
    "form",
    { id: "plan-form", novalidate: true, "data-editor": editorTag() },
    h("div", { class: "field" }, h("label", { for: "ctx-text", class: "ctx-label" }, T("ctx.label")), ta, count),
    h(
      "div",
      { class: "field" },
      h("label", { for: "plan-kind" }, T("ctx.f.kind")),
      h("div", { class: "ctx-row" }, kindSel, pointsBtn),
      h("p", { class: "help", id: "plan-kind-h" }, T("ctx.f.kind.help")),
    ),
    drop,
    sources,
    list,
    meter,
    msg,
    moreBtn,
    moreBox,
    err,
    h(
      "div",
      { class: "actions stick" },
      h("button", { type: "button", class: "btn", id: "ctx-prepare", onclick: prepareContext }, ico("refresh"), h("span", {}, T("ctx.prepare"))),
      h("button", { type: "submit", class: "btn primary", id: "plan-save" }, ico("check"), h("span", {}, T("ctx.save"))),
      btn(T("ctx.cancel"), { id: "plan-cancel", onclick: () => closeEditor(true) }),
      h("span", { class: "sub", id: "ctx-prep-note" }),
    ),
    h("p", { class: "sub" }, T("ctx.saveNote")),
  );
  form.addEventListener("input", noteUnsaved);
  form.addEventListener("change", noteUnsaved);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const plan = await saveFromForm(false);
    if (!plan) return;
    closeEditor(false);
    announce(T("ctx.saved"));
    const sb = $("pm-start-" + plan.id);
    if (sb) sb.focus();
  });
  // Keyboard: Escape closes the box, or asks first when there is unsaved text (the line editor of the panel and the "?" bubbles keep their own Escape); Ctrl or Cmd + Enter saves.
  sec.addEventListener("keydown", (e) => {
    const own = e.target.classList && (e.target.classList.contains("kn-input") || e.target.classList.contains("tip"));
    if (e.key === "Escape" && !e.defaultPrevented && !own) {
      e.preventDefault();
      if (H.unsaved) askUnsaved(() => {});
      else closeEditor(true);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  sec.append(form, prepared);

  if (!H.editId && H.recent.length)
    sec.append(
      h(
        "div",
        { class: "recent" },
        h("div", { class: "label" }, T("ctx.recent")),
        h(
          "ul",
          {},
          H.recent.slice(0, 3).map((p, i) => {
            const t = [p.who, p.goal].filter(Boolean).join(" · ") || (p.notes || "").split("\n")[0] || T("ctx.recent.untitled");
            return h(
              "li",
              {},
              h(
                "button",
                {
                  type: "button",
                  class: "btn sm",
                  id: "recent-" + i,
                  title: T("ctx.recent.fill"),
                  onclick: () => {
                    captureDraft();
                    const filled = {
                      ...(H.draft || {}),
                      title: p.title || "",
                      at: p.at || "",
                      who: p.who || "",
                      goal: p.goal || "",
                      mustCover: p.mustCover || "",
                      kind: p.kind || "",
                    };
                    H.moreOpen = true;
                    fillForm(filled);
                    noteUnsaved();
                    const w = $("ctx-text");
                    if (w) w.focus();
                  },
                },
                ico("plan"),
                h("span", { dir: "auto", lang: langOf(t) }, t),
              ),
            );
          }),
        ),
        h(
          "button",
          {
            type: "button",
            class: "linkbtn",
            id: "recent-forget",
            onclick: async () => {
              H.recent = await api.forgetRecentPlans().catch(() => []);
              renderSide();
              announce(T("ctx.recent.forgotten"));
            },
          },
          T("ctx.recent.forget"),
        ),
      ),
    );
  return sec;
}
