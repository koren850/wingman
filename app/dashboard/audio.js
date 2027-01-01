"use strict";
// The player on a saved call's page: play, jump, hear one side, Keep, export and delete the sound. Loaded after app.js; the call page adds audioBar().
// The file is stereo (left = the user, right = the other side). One side alone is played in both ears, so it is easy to compare with the transcript.
// The bytes come from the main process at the first Play and stay in memory; the page never sees a path.
/** What is open now: { id, el (the audio element), bar, gains, url, side }. Empty before the first Play. */
let SND = {};

/** Stops the sound and frees its memory. */
function audioStop() {
  const s = SND;
  SND = {};
  if (s.el) {
    s.el.pause();
    s.el.removeAttribute("src");
  }
  if (s.url) URL.revokeObjectURL(s.url);
  if (s.ctx) s.ctx.close().catch(() => {});
}
/** Who is heard: both, me or them. */
function audioSide(side) {
  SND.side = side;
  if (SND.gains) {
    SND.gains.me.gain.value = side === "them" ? 0 : 1;
    SND.gains.them.gain.value = side === "me" ? 0 : 1;
  }
  for (const b of document.querySelectorAll("#audio-sides button")) b.setAttribute("aria-pressed", b.dataset.side === side ? "true" : "false");
}
/** Loads the sound once. Two quick clicks share one load. */
function audioLoad() {
  const s = SND;
  if (!s.ready)
    s.ready = (async () => {
      const bytes = await api.audioData(s.id);
      if (SND !== s) throw new Error("closed");
      s.url = URL.createObjectURL(new Blob([bytes], { type: "audio/ogg; codecs=opus" }));
      const el = new Audio(s.url),
        ctx = new AudioContext(),
        split = ctx.createChannelSplitter(2),
        gains = { me: ctx.createGain(), them: ctx.createGain() };
      s.ctx = ctx;
      ctx.createMediaElementSource(el).connect(split);
      split.connect(gains.me, 0).connect(ctx.destination);
      split.connect(gains.them, 1).connect(ctx.destination);
      s.gains = gains;
      s.el = el;
      audioSide(s.side);
      await new Promise((res, rej) => {
        el.addEventListener("loadedmetadata", res, { once: true });
        el.addEventListener("error", () => rej(new Error("media")), { once: true });
      });
      for (const ev of ["play", "pause", "ended", "seeked", "timeupdate", "durationchange"]) el.addEventListener(ev, () => audioDraw(s));
    })();
  return s.ready;
}
/** Plays from a second in the file (or from where it stands). */
async function audioPlay(at) {
  const s = SND;
  try {
    await audioLoad();
    if (SND !== s) return;
    if (at != null) s.el.currentTime = Math.max(0, at);
    await s.ctx.resume();
    await s.el.play();
  } catch {
    if (SND !== s) return; // another call was opened meanwhile
    s.ready = undefined;
    fail(T("audio.failed"));
  }
}
const audioLength = (s) => (s.el && Number.isFinite(s.el.duration) ? s.el.duration : s.seconds);

/** Button, slider, time, and the transcript line that is heard now. */
function audioDraw(s) {
  if (SND !== s) return;
  if (!s.bar.isConnected) return audioStop(); // the person left the call's page
  const playing = !!s.el && !s.el.paused,
    now = s.el ? s.el.currentTime : 0,
    len = audioLength(s);
  const b = $("audio-play");
  if (b.dataset.on !== String(playing)) {
    b.dataset.on = String(playing);
    b.replaceChildren(ico(playing ? "pause" : "play"));
    b.setAttribute("aria-label", T(playing ? "audio.pause" : "audio.play"));
  }
  const r = $("audio-pos");
  r.max = String(Math.max(1, Math.round(len)));
  if (document.activeElement !== r || !s.dragging) r.value = String(Math.round(now));
  r.setAttribute("aria-valuetext", mmss(now * 1000));
  $("audio-time").textContent = `${mmss(now * 1000)} / ${mmss(len * 1000)}`;
  let line = -1;
  if (s.el)
    state.detail.transcript.forEach((x, i) => {
      if (x.audioAt != null && x.audioAt <= now + 0.5) line = i;
    });
  for (const x of document.querySelectorAll(".row.heard")) if (x.id !== "tr-" + line) x.classList.remove("heard");
  if (line >= 0 && $("tr-" + line)) $("tr-" + line).classList.add("heard");
}

/** The time of a transcript line as a button that plays from there, or null when that line has no place in the saved sound. */
function linePlay(r, i, time) {
  if (!SND.id || SND.id !== state.id || r.audioAt == null) return null;
  // half a second early: the first word is easier to follow, and the position is not exact to the word
  return h(
    "button",
    {
      type: "button",
      class: "ts playline",
      "aria-label": T("audio.fromLine", { t: time }),
      title: T("audio.fromLine", { t: time }),
      onclick: () => audioPlay(r.audioAt - 0.5),
    },
    ico("play"),
    time,
  );
}

/** The bar on the call's page, or null when the call has no saved sound. */
function audioBar(d, id) {
  audioStop();
  if (!d.audio) {
    const only = correctRow(d, id); // the sound is gone, its corrected transcript stays
    return only && h("section", { class: "audiobar", "aria-label": T("cor.which") }, only);
  }
  const bar = h("section", { class: "audiobar", id: "audiobar", "aria-label": T("audio.title") });
  const s = (SND = { id, bar, side: "both", seconds: d.audio.seconds });
  const pos = h("input", {
    type: "range",
    id: "audio-pos",
    min: "0",
    max: String(Math.max(1, s.seconds)),
    value: "0",
    step: "1",
    dir: "ltr",
    "aria-label": T("audio.pos"),
  });
  pos.addEventListener("input", () => {
    s.dragging = true;
    $("audio-time").textContent = `${mmss(Number(pos.value) * 1000)} / ${mmss(audioLength(s) * 1000)}`;
  });
  pos.addEventListener("change", async () => {
    s.dragging = false;
    const was = !!s.el && !s.el.paused;
    if (was || !s.el) return audioPlay(Number(pos.value));
    s.el.currentTime = Number(pos.value);
  });
  const until = h("p", { class: "sub", id: "audio-until" });
  const keep = btn(T("audio.keep"), { id: "audio-keep", cls: "sm", icon: "check" });
  const drawKeep = () => {
    keep.setAttribute("aria-pressed", d.audio.keep ? "true" : "false");
    keep.classList.toggle("on", d.audio.keep);
    until.textContent = d.audio.keep ? T("audio.kept") : T("audio.until", { date: fullDay(d.audio.deleteAfter) });
  };
  keep.addEventListener("click", async () => {
    try {
      d.audio = (await api.audioKeep(id, !d.audio.keep)) || d.audio;
      drawKeep();
      announce(until.textContent);
    } catch {
      fail(T("audio.keepFailed"));
    }
  });
  const exp = btn(T("audio.export"), { id: "audio-export", cls: "sm", icon: "download", title: T("audio.exportTip") });
  exp.addEventListener("click", async () => {
    try {
      const r = await api.audioExport(id);
      if (r.ok) announce(T("audio.exported", { file: r.path }));
    } catch {
      fail(T("audio.exportFailed"));
    }
  });
  const del = btn(T("audio.delete"), { id: "audio-delete", cls: "danger sm", icon: "trash" });
  del.addEventListener("click", async () => {
    try {
      if (!(await api.audioDelete(id))) return;
    } catch (e) {
      return fail(T("audio.deleteFailed", { why: e.message }));
    }
    if (state.view !== "call" || state.id !== id) return;
    d.audio = null;
    renderCall(state.tab);
    announce(T("audio.deleted"));
  });
  bar.append(
    h(
      "div",
      { class: "audiorow" },
      h(
        "button",
        {
          type: "button",
          class: "btn audioplay",
          id: "audio-play",
          "data-on": "false",
          "aria-label": T("audio.play"),
          onclick: () => (s.el && !s.el.paused ? s.el.pause() : audioPlay()),
        },
        ico("play"),
      ),
      pos,
      h("span", { class: "ltr audiotime", id: "audio-time", dir: "ltr" }, `00:00 / ${mmss(s.seconds * 1000)}`),
    ),
    h(
      "div",
      { class: "audiorow" },
      d.audio.oneSide
        ? null
        : h(
            "div",
            { class: "seg", role: "group", id: "audio-sides", "aria-label": T("audio.sides") },
            ["both", "me", "them"].map((k) =>
              h("button", { type: "button", "data-side": k, "aria-pressed": k === "both" ? "true" : "false", onclick: () => audioSide(k) }, T("audio." + k)),
            ),
          ),
      h("span", { class: "grow" }),
      keep,
      exp,
      del,
    ),
    until,
    correctRow(d, id),
  );
  drawKeep();
  return bar;
}

/* ---------- the choice: save the sound, or only the transcript ---------- */
const REC_KEY = "audio.record.enabled";
/** The saved choice (on is undefined until the settings are read), and the save that is under way. */
const REC = { on: undefined, saving: null };
/** Reads the choice from the settings rows (loadAiMode in home.js reads them for Home). */
function recordRead(items) {
  const it = (items || []).find((x) => x && x.key === REC_KEY);
  if (it && !REC.saving) REC.on = it.value === true;
}
/** The switch on the Start card and at the end of the first run. Null until the choice is known. `id` keeps the two apart. */
function recordChoice(id, short) {
  if (REC.on === undefined) return null;
  const b = h(
    "button",
    {
      type: "button",
      id,
      class: "switch",
      role: "switch",
      "aria-checked": REC.on ? "true" : "false",
      "aria-describedby": id + "-note",
      onclick: () => recordChoose(!REC.on),
    },
    h("span", { class: "knob", "aria-hidden": "true" }),
    h("span", { class: "sl" }, T(short ? "hero.sound" : "rec.choice")),
  );
  const note = T(REC.on ? "rec.choice.on" : "rec.choice.off");
  if (short) return h("span", { class: "hs-sound" }, b, tip(note, true), h("span", { class: "sr", id: id + "-note" }, note)); // on Home the note is behind the "?"
  return h("div", { class: "liverow recchoice" }, b, h("p", { class: "sub", id: id + "-note" }, note));
}
/** Saves the choice. A start waits for it (startFlow), so a call never uses the old one. */
async function recordChoose(on) {
  if (REC.saving) return;
  const was = REC.on;
  REC.on = on;
  REC.saving = api.setSetting(REC_KEY, on).then(
    (r) => !!r && r.ok !== false,
    () => false,
  );
  renderSide();
  const ok = await REC.saving;
  REC.saving = null;
  if (!ok) {
    REC.on = was;
    fail(T("rec.choice.failed"));
  } else announce(T(on ? "rec.choice.on" : "rec.choice.off"));
  if (state.view === "home") renderSide();
}
