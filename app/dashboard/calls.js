"use strict";
// The Calls page (renderer): saved calls by day, each with its name and one line of what it was about, and the search in their transcripts.
// Classic script, loaded after app.js (uses its helpers and `state`). One call is drawn by app.js and callpage.js.

/** What a call is called on the page: its name, else the topic Wingman noted, else its time. */
const callTitle = (c) => c.name || c.topic || T(c.mode === "live" || c.crashed ? "calls.at" : "calls.practiceAt", { time: tm(c.startedAt) });
const callWhen = (c) => `${dayLabel(c.startedAt)}, ${tm(c.startedAt)}`;

/** The group a call is listed under: today, yesterday, the last seven days, then its month. */
function callGroup(t, now = Date.now()) {
  const d = Math.round((dayStart(now) - dayStart(t)) / 86400000);
  if (d <= 0) return T("day.today");
  if (d === 1) return T("day.yesterday");
  if (d < 7) return T("calls.week");
  const at = new Date(t);
  return new Intl.DateTimeFormat(WingmanI18n.lang === "he" ? "he" : "en", {
    month: "long",
    ...(at.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}),
  }).format(at);
}

/** One call: a button with the name, the line and the time, and at its end the one thing that still waits (answers to rate). */
function callRow(c) {
  const title = callTitle(c),
    p = c.crashed ? 0 : pendingOf(c),
    line = c.line && c.line !== title ? c.line : "";
  const len = c.crashed && c.durationMs < 1000 ? "" : mins(c.durationMs);
  return h(
    "li",
    { class: "wl callrow" + (state.lastId === c.id ? " sel" : ""), "data-id": c.id },
    h(
      "button",
      { type: "button", class: "wl-go", onclick: () => openCall(c.id, {}) },
      h("b", { dir: dirOf(title), lang: langOf(title) }, rich(title)),
      line ? h("span", { class: "cl-line", dir: dirOf(line), lang: langOf(line) }, rich(line)) : null,
      h("span", { class: "faint" }, [callWhen(c), len, c.crashed ? T("calls.crashed") : ""].filter(Boolean).join(", ")),
    ),
    p
      ? h(
          "button",
          {
            type: "button",
            class: "btn ghost sm",
            "aria-label": T("wait.toRateAria", { n: p }),
            onclick: () => openCall(c.id, { tab: "rate", filter: "unrated" }),
          },
          T("wait.toRate", { n: p }),
        )
      : null,
  );
}
/** Calls (newest first) under their days. */
function callGroups(rows) {
  const out = [];
  for (const c of rows) {
    const g = callGroup(c.startedAt);
    if (!out.length || out.at(-1).g !== g) out.push({ g, rows: [] });
    out.at(-1).rows.push(c);
  }
  return out.map(({ g, rows: list }, i) =>
    h(
      "section",
      { class: "callday", "aria-labelledby": "cg-" + i },
      h("h2", { class: "label", id: "cg-" + i }, g),
      h("ul", { class: "waitlist" }, list.map(callRow)),
    ),
  );
}
/** A search hit: the call, and the sentence with the words marked. It opens the transcript at that line. */
function hitRow(c, x, q) {
  const title = callTitle(c);
  return h(
    "li",
    { class: "wl callrow" },
    h(
      "button",
      { type: "button", class: "wl-go", onclick: () => openCall(x.id, { tab: "transcript", line: x.line, hl: q }) },
      h("b", { dir: dirOf(title), lang: langOf(title) }, rich(title)),
      textEl("span", "cl-line", x.text, q),
      h("span", { class: "faint" }, [callWhen(c), T("calls.into", { t: mmss(x.at) })].join(", ")),
    ),
  );
}

/** The Calls page: search (debounced; stale answers are dropped via state.sq), then the calls by day, then practice calls and the usefulness score, folded. restoreFocus puts focus back on the last opened row. */
function viewInbox(restoreFocus) {
  state.view = "inbox";
  closePopover(false);
  closeSheets();
  state.gen++;
  setNav();
  busy();
  const main = $("main");
  main.textContent = "";
  const refresh = async () => {
    await loadList();
    viewInbox();
    announce(T("calls.refreshed"));
  };
  if (!state.calls.length) {
    main.append(
      h("h1", { class: "sr" }, T("calls.title")),
      h(
        "div",
        { class: "empty-big" },
        h("div", { class: "capy", "aria-hidden": "true" }),
        h("h2", {}, T("calls.none")),
        h("span", {}, T("calls.noneNote")),
        btn(T("calls.goHome"), { cls: "primary", onclick: () => viewHome() }),
        btn(T("calls.refresh"), { icon: "refresh", cls: "ghost", onclick: refresh }),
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
    h(
      "div",
      { class: "callspage" },
      h("div", { class: "page-head" }, h("h1", {}, T("calls.title"))),
      h(
        "div",
        { class: "bar" },
        h("div", { class: "search" }, ico("search"), input),
        btn("", { icon: "refresh", cls: "icon ghost", aria: T("calls.refreshAria"), title: T("calls.refresh"), onclick: refresh }),
        count,
      ),
      out,
    ),
  );
  const newest = (a, b) => b.startedAt - a.startedAt;
  function draw() {
    out.textContent = "";
    if (state.hits) {
      const byId = new Map(state.calls.map((c) => [c.id, c]));
      const hits = state.hits.filter((x) => byId.has(x.id)).sort((a, b) => newest(byId.get(a.id), byId.get(b.id)));
      count.textContent = TP("cnt.callMatch", hits.length);
      const q = state.search.trim();
      if (hits.length)
        out.append(
          h(
            "ul",
            { class: "waitlist", "aria-label": T("calls.results") },
            hits.map((x) => hitRow(byId.get(x.id), x, q)),
          ),
        );
      else out.append(h("p", { class: "muted", dir: "auto" }, T("calls.noMatch", { q })));
      return;
    }
    const rows = [...state.calls].sort(newest),
      live = rows.filter((c) => c.mode === "live" || c.crashed),
      practice = rows.filter((c) => c.mode !== "live" && !c.crashed);
    count.textContent = TP("cnt.call", state.calls.length);
    if (live.length) out.append(...callGroups(live));
    else out.append(h("p", { class: "muted" }, T("calls.noLive")));
    if (practice.length)
      out.append(
        h(
          "details",
          { class: "collapsed", open: !live.length || practice.some((c) => c.id === state.lastId) },
          h("summary", {}, ico("chevron"), T("calls.practiceN", { n: practice.length })),
          h("ul", { class: "waitlist" }, practice.map(callRow)),
        ),
      );
    // the score over the last rated calls: shown after the first rating, folded because it is about Wingman and not about a call
    if (gateStats().ph != null) out.append(h("details", { class: "collapsed" }, h("summary", {}, ico("chevron"), T("ug.title")), gateStrip()));
  }
  draw();
  ready();
  if (restoreFocus && state.lastId) {
    const r = main.querySelector(`[data-id="${state.lastId}"] .wl-go`);
    if (r) {
      r.focus();
      return;
    }
  }
  focusTop();
}
