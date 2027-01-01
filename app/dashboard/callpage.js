"use strict";
// The page of one call (renderer): its name with Rename and Delete, the bar that shows who talked when, the Answers tab (one answer at a time) and
// "How it went". Classic script, loaded after app.js and calls.js. app.js loads the call and draws the other tabs.

/* ---------- the name ---------- */
/** The head of the page. Rename turns the name into a field; an empty name goes back to the one from the meeting, the topic or the time. */
function callHead(s, isLive) {
  const head = h("div", { class: "callhead" });
  const show = (focus) => {
    const title = callTitle(s);
    const ren = btn(T("call.rename"), { cls: "ghost sm", id: "call-rename", onclick: edit });
    head.replaceChildren(
      h("h1", { id: "call-name", dir: dirOf(title), lang: langOf(title) }, rich(title)),
      // The call that is running right now is deleted with "Delete this call" in the call panel, never from here (the handler refuses it too).
      isLive ? "" : h("span", { class: "headacts" }, ren, btn(T("call.delete"), { cls: "danger sm", onclick: deleteCurrent })),
      h("p", { class: "statsline", id: "stats" }),
    );
    if (focus) {
      renderStats();
      ren.focus({ preventScroll: true });
    }
  };
  function edit() {
    const box = h("input", { type: "text", id: "call-name-in", maxlength: "80", dir: "auto", value: callTitle(s), "aria-label": T("call.nameAria") });
    const form = h(
      "form",
      { class: "renameform" },
      box,
      h("button", { type: "submit", class: "btn primary" }, T("call.nameSave")),
      btn(T("call.nameCancel"), { cls: "ghost", onclick: () => show(true) }),
    );
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // Escape leaves the field, not the page
      show(true);
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = state.id;
      let row;
      try {
        row = await api.renameCall(id, box.value);
      } catch (err) {
        fail(T("call.renameFailed", { why: err.message }));
        return;
      }
      const i = state.calls.findIndex((c) => c.id === id);
      if (i >= 0) state.calls[i] = row;
      if (state.id !== id || !state.detail) return; // another call is open by now
      Object.assign(s, row);
      show(true);
      say(T("call.renamed", { name: callTitle(s) }));
    });
    head.replaceChildren(form, h("p", { class: "statsline", id: "stats" }));
    renderStats();
    box.focus();
    box.select();
  }
  show(false);
  return head;
}

/* ---------- who talked when ---------- */
const wordsOf = (r) =>
  r.gap
    ? 0
    : String(r.text || "")
        .split(/\s+/)
        .filter(Boolean).length;
/** The user's share of the words, 0 to 100, or null when only one side (or nobody) was heard. */
function talkShare(rows) {
  let me = 0,
    all = 0;
  for (const r of rows) {
    const n = wordsOf(r);
    all += n;
    if (r.ch === "me") me += n;
  }
  return me && all > me ? Math.round((100 * me) / all) : null;
}
/** The other side's name when it is one known person, else "". */
function otherName(d) {
  const names = new Set(d.transcript.filter((r) => r.ch !== "me" && !r.gap).map((r) => speakerName(r, d.speakers)));
  const one = names.size === 1 ? [...names][0] : "";
  return one && d.transcript.some((r) => r.name || (Number.isInteger(r.spk) && d.speakers && d.speakers[r.spk])) ? one : "";
}
/** Stretches of talk in parts of 1000: { me, x, w }. A line lasts about 0.4 s a word, and never past the next line. The time of a line is its end or its start, by the speech service: close enough for a picture. */
function talkSpans(d) {
  const t0 = t0Of(d),
    rows = d.transcript.filter((r) => !r.gap);
  const end = Math.max(d.summary.durationMs, rows.length ? rows.at(-1).t - t0 + 1000 : 0, 1000);
  const at = (ms) => Math.max(0, Math.min(1000, (1000 * ms) / end));
  const spans = [];
  rows.forEach((r, i) => {
    const from = r.t - t0,
      to = Math.min(from + 400 * wordsOf(r), i + 1 < rows.length ? Math.max(rows[i + 1].t - t0, from + 400) : end);
    const x = at(from),
      w = Math.max(3, at(to) - x),
      last = spans.at(-1),
      me = r.ch === "me";
    if (last && last.me === me && x - (last.x + last.w) < 4) last.w = x + w - last.x;
    else spans.push({ me, x, w });
  });
  return { spans, at, end };
}
/** The bar: the user above, the others below, and a dot for each answer. A click on the bar opens the transcript at that moment, a dot opens the answer. The picture is for the eye: the Transcript and Answers tabs hold the same for the keyboard and screen readers. */
function speakerBar(d) {
  if (d.transcript.filter((r) => !r.gap).length < 2) return null;
  const { spans, at, end } = talkSpans(d),
    t0 = t0Of(d);
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "0 0 1000 40");
  svg.setAttribute("preserveAspectRatio", "none");
  for (const s of spans) {
    const r = document.createElementNS(SVGNS, "rect");
    for (const [k, v] of Object.entries({ class: s.me ? "me" : "them", x: s.x.toFixed(1), y: s.me ? 0 : 21, width: s.w.toFixed(1), height: 19 }))
      r.setAttribute(k, String(v));
    svg.append(r);
  }
  const marks = visibleCards(d).filter((c) => c.t && !c.hidden && c.say && c.badge !== "info");
  const strip = h("div", { class: "talkstrip" }, svg);
  strip.addEventListener("click", (e) => {
    const box = strip.getBoundingClientRect();
    const f = (e.clientX - box.left) / box.width,
      ms = (document.documentElement.dir === "rtl" ? 1 - f : f) * end;
    setTab(
      "transcript",
      {
        line: Math.max(
          0,
          d.transcript.findLastIndex((r) => r.t - t0 <= ms),
        ),
      },
      false,
    );
  });
  const dots = marks.map((c) => {
    const b = h("button", { type: "button", tabindex: "-1", title: `${mmss(c.t - t0)}  ${String(c.say).slice(0, 80)}`, onclick: () => showAnswer(c.id) });
    b.style.insetInlineStart = at(c.t - t0) / 10 + "%";
    return b;
  });
  const other = otherName(d) || T("cv.them");
  return h(
    "div",
    { class: "talkbar", id: "talkbar", "aria-hidden": "true" },
    dots.length ? h("div", { class: "talkdots" }, dots) : null,
    strip,
    h(
      "div",
      { class: "talkkey" },
      h("span", { class: "k-me" }, T("cv.me")),
      h("span", { class: "k-them" }, h("bdi", {}, other)),
      dots.length ? h("span", { class: "k-ans" }, T("talk.answers")) : null,
      h("span", { class: "grow" }),
      h("span", {}, mins(d.summary.durationMs)),
    ),
  );
}
/** Open the list of all answers at one of them. */
function showAnswer(id) {
  state.sel = id;
  setTab("rate", { filter: "all", keep: true }, true);
  setCur(id, true);
}

/* ---------- Answers: one at a time ---------- */
// The walk through the answers: the ids to ask about, and where the person is. Rebuilt when a call opens.
let RATER = { call: "", ids: [], at: 0, busy: false };
const raterCards = (d) => allCards(d).filter((c) => rateable(c) && (c.say || c.question));
function raterStart(d, again) {
  const cards = raterCards(d);
  RATER = { call: state.id, ids: (again ? cards : cards.filter((c) => !d.tags[c.id])).map((c) => c.id), at: 0, busy: false };
}
/** Draws the answer that is asked about now, or the end. `by` is the step that led here (1, -1, or 0 for a redraw). Focus stays on the same button from one answer to the next. */
function drawRater(by = 0) {
  const box = $("rater"),
    d = state.detail;
  if (!box || !d) return;
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.v || "x" : "";
  const n = RATER.ids.length,
    c = d.cards.find((x) => x.id === RATER.ids[RATER.at]);
  if (!c) {
    const again = raterCards(d).length ? btn(T("ans.again"), { onclick: () => (raterStart(d, true), drawRater()) }) : null;
    box.replaceChildren(
      h(
        "div",
        { class: "rate-done" },
        h("div", { class: "donecapy" }, capybara(false)),
        h("h2", { tabindex: "-1" }, T("ans.done")),
        h("p", { class: "muted" }, T("ans.doneNote")),
        again,
      ),
    );
    if (had) (again || box.querySelector("h2")).focus({ preventScroll: true });
    if (by > 0) hop(box.querySelector(".donecapy"));
    return;
  }
  const t0 = t0Of(d),
    v = d.tags[c.id] || "";
  const mk = (val, label, key) => {
    const b = btn(label, { cls: val === "y" ? "primary lg" : "lg", onclick: () => raterVote(val) });
    b.dataset.v = val;
    b.setAttribute("aria-keyshortcuts", key);
    if (v) b.setAttribute("aria-pressed", v === val ? "true" : "false");
    return b;
  };
  const step = (by, label, val) => {
    const b = btn(label, { cls: "ghost", onclick: () => raterStep(by) });
    b.dataset.v = val;
    return b;
  };
  const bar = h("i");
  bar.style.transform = `scaleX(${RATER.at / n})`;
  const body = h(
    "div",
    { class: "ans", id: "rate-ans" },
    h(
      "div",
      { class: "ch" },
      BADGE[c.badge] ? badgeChip(c.badge, srcLabel(c.badge)) : chip(srcLabel(c.badge) || c.badge),
      c.hidden ? chip(T("cv.hidden") + (c.hiddenReason ? ": " + c.hiddenReason : "")) : null,
    ),
    c.question ? h("p", { class: "ans-q" }, T("ans.heard"), " ", h("bdi", { lang: langOf(c.question) }, rich(c.question))) : null,
    textEl("div", "say", c.say || ""),
    c.facts && c.facts.length
      ? h(
          "ul",
          { dir: dirOf(c.facts[0]) },
          c.facts.map((f) => h("li", { dir: dirOf(f), lang: langOf(f) }, rich(f))),
        )
      : null,
    h(
      "div",
      { class: "ans-more" },
      c.t && t0 ? btn(T("ans.at", { t: mmss(c.t - t0) }), { cls: "ghost sm", title: T("cv.showInTranscript"), onclick: () => jumpToCardTime(c) }) : null,
    ),
  );
  box.replaceChildren(
    h(
      "div",
      { class: "rate-top" },
      h("h2", { id: "rate-q" }, T("ans.q")),
      h("span", { class: "muted", "aria-live": "polite" }, T("ans.of", { a: RATER.at + 1, n })),
    ),
    h("div", { class: "rate-prog", "aria-hidden": "true" }, bar),
    body,
    h(
      "div",
      { class: "rate-act", role: "group", "aria-labelledby": "rate-q", "aria-describedby": "rate-ans" },
      mk("y", T("ans.yes"), "Y"),
      mk("n", T("ans.no"), "N"),
      step(1, T("ans.skip"), "skip"),
      RATER.at ? step(-1, T("ans.back"), "back") : null,
    ),
  );
  if (had) (box.querySelector(`[data-v="${CSS.escape(had)}"]`) || box.querySelector('[data-v="y"]')).focus({ preventScroll: true });
  if (!by) return;
  const way = (document.documentElement.dir === "rtl" ? -1 : 1) * by;
  move(
    body,
    [
      { opacity: 0, transform: `translateX(${28 * way}px)` },
      { opacity: 1, transform: "none" },
    ],
    180,
  );
  move(bar, [{ transform: `scaleX(${(RATER.at - by) / n})` }, { transform: bar.style.transform }], 240);
}
function raterStep(by) {
  const from = RATER.at;
  RATER.at = Math.max(0, Math.min(RATER.ids.length, RATER.at + by));
  drawRater(RATER.at - from);
}
/** Saves the answer to "Did this help?" and goes on. The same answer again keeps it. */
async function raterVote(v) {
  const d = state.detail,
    R = RATER,
    c = d && d.cards.find((x) => x.id === R.ids[R.at]);
  if (!c || R.busy) return; // a second press while the first is saved must not rate the next answer
  R.busy = true;
  const ok = d.tags[c.id] === v || (await doRate(c, v, false));
  R.busy = false;
  if (ok && RATER === R) raterStep(1);
}
/** Y, N, U, J and K for the answer on the stage. False when the keys belong to the list of all answers. */
function raterKey(e) {
  const list = $("all-answers"),
    d = state.detail,
    c = d.cards.find((x) => x.id === RATER.ids[RATER.at]);
  if (!$("rater") || (list && list.open && (list.contains(document.activeElement) || !c))) return false;
  const k = e.code;
  if (!["KeyY", "KeyN", "KeyU", "KeyJ", "KeyK"].includes(k)) return true;
  e.preventDefault();
  if (k === "KeyJ") raterStep(1);
  else if (k === "KeyK") raterStep(-1);
  else if (k === "KeyU") {
    if (c && d.tags[c.id]) doRate(c, d.tags[c.id], false);
  } else raterVote(k === "KeyY" ? "y" : "n");
  return true;
}
/** The Answers tab: the question, then all answers and the questions nobody answered, both folded. */
function tRate(pane, d, o = {}) {
  const box = h("div", { class: "pane answers" }),
    missed = missedItems(d),
    all = allCards(d);
  pane.append(box);
  if (!all.length && !missed.length) {
    box.append(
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
  const fold = (id, title, n, open, kids) =>
    h("details", { class: "collapsed", id, open }, h("summary", {}, ico("chevron"), title, h("span", { class: "faint" }, n)), kids);
  if (all.length) {
    if (RATER.call !== state.id || !o.keep) raterStart(d, false);
    box.append(
      h("div", { class: "rater", id: "rater" }),
      fold("all-answers", T("ans.all"), all.length, !!(o.keep || (o.filter && o.filter !== "unrated")), [
        ratebar(d),
        h("div", { class: "cardlist", id: "cardlist", role: "list", "aria-label": T("cv.cards") }),
      ]),
    );
  }
  const miss = h("div", {});
  tMissed(miss, d);
  const mf = fold("missed-list", T("tab.missed"), missed.length, !!o.missed, [miss]);
  box.append(mf);
  if (all.length) {
    drawRater();
    drawCards();
  }
  if (o.missed) requestAnimationFrame(() => mf.scrollIntoView({ block: "center" }));
}

/* ---------- How it went ---------- */
/** The call in three sentences, then the review (held back, coaching, what Wingman learned, saving), then the numbers for who wants them. */
function tDetails(pane, d) {
  const s = d.summary,
    m = callMetrics(d),
    coach = (s.coaching || (d.callSummary && d.callSummary.coaching) || {}).talkSharePct,
    share = Number.isFinite(coach) ? coach : talkShare(d.transcript), // the measured time when there is one, else the words
    lines = [];
  if (share != null) lines.push(T("went.talk", { me: share, them: 100 - share, who: otherName(d) || T("went.others") }));
  if (m.cardP50 != null) lines.push(m.cardP50 < 1500 ? T("went.fast") : T("went.speed", { n: Math.round(m.cardP50 / 1000) }));
  if (s.rated) lines.push(T("went.helped", { n: s.useful, all: s.rated }));
  else if (s.cardsTotal) lines.push(T("went.unrated"));
  const review = h("div", { class: "went-review" });
  subReview(review, d);
  const meBar = h("i", { class: "me" }),
    themBar = h("i", { class: "them" });
  if (share != null) {
    meBar.style.flexGrow = String(share);
    themBar.style.flexGrow = String(100 - share);
  }
  pane.append(
    h(
      "div",
      { class: "pane" },
      h(
        "section",
        { class: "went", id: "went" },
        share != null ? h("div", { class: "wentbar", "aria-hidden": "true" }, meBar, themBar) : null,
        lines.length ? lines.map((t) => h("p", {}, t)) : h("p", { class: "muted" }, T("went.none")),
      ),
      review,
      h(
        "details",
        { class: "collapsed", id: "tech", open: !!state.sub && state.sub !== "review" },
        h("summary", {}, ico("chevron"), T("went.tech")),
        techDetails(d),
      ),
    ),
  );
}
