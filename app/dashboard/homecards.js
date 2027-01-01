// Home with no call running: the three parts that home.js (renderSide) puts on the page.
//   heroCard      what comes next, what to fix before it, and the one Start button; the water at its foot carries the state (ready, AI, sound)
//   meetingsCard  the other saved meetings, by day. A row opens to show what Wingman knows, the kind of meeting, Edit and Delete
//   recentCard    the last calls, each one a way to its summary
// Everything here is drawn from H and state; the actions are in home.js and context.js.

/** The next meeting, from the same rule as the menu bar (shared/plans.js nextMeeting), or null. */
const heroNext = () => HL.startPaths(H.plans, Date.now(), T, WingmanI18n.lang).next;
/** The time line of the hero counts down in place. */
function heroTick() {
  const el = $("hero-when"),
    at = el && Number(el.dataset.at);
  if (!at) return;
  const s = HL.nextWhen(at, Date.now(), T, WingmanI18n.lang);
  if (el.textContent !== s) el.textContent = s;
}

/** Chips that ask for a second look at a saved meeting. */
const planFlags = (r) => [r.pending ? chip(T("home.pendingChip"), "warn") : null, r.stale ? chip(T("home.staleChip"), "warn") : null];

/** The problems of the last readiness check: { bad: they stop Start, note: worth knowing }. */
function heroIssues() {
  const d = checking() ? null : doc();
  if (!d) return { bad: [], note: [] };
  const warn = (d.warnings || []).map((x) => ["warn", x]);
  const fail = (d.failing || []).map((x) => ["bad", x]);
  return HL.blockedBy(d) ? { bad: fail, note: warn } : { bad: [], note: [...fail, ...warn] };
}

function heroCard() {
  const ss = startNow();
  const next = heroNext();
  const plan = next ? H.plans.find((m) => m.id === next.id) : null;
  const missing = keysMissing();
  const { bad, note } = heroIssues();
  const first = !firstCallDone() && !H.plans.length; // nothing saved yet
  const stop = ss.disabled;
  const startBtn = (id, label, primary, t) =>
    h(
      "button",
      {
        type: "button",
        class: "btn " + (primary ? "lg primary" : "ghost"),
        id,
        disabled: ss.disabled || startHeld(),
        "aria-describedby": ss.disabled ? "start-why" : null,
        onclick: () => startFlow(t),
      },
      primary ? ico("phone") : null,
      h("span", {}, label),
    );
  const target = HL.practiceTarget(H.plans, Date.now());
  const practice = (cls) =>
    btn(T("home.practice"), {
      cls,
      title: target ? HL.practiceLabel(target, T) : null,
      id: "practice",
      onclick: () => act(() => api.practice(target ? { planId: target.id } : { quick: true }), T("home.practice")),
    });
  const noAi = btn(T("home.quickNoAi"), {
    id: "start-noai",
    disabled: startHeld() || (ss.disabled && ss.code !== "key-anthropic"), // without the Anthropic key a call can still run without AI
    onclick: () => startFlow({ noAi: true }),
  });

  // What stands in the way, or the meeting, or a welcome.
  const title = stop
    ? missing.length
      ? T("hero.needKeys")
      : WingmanI18n.plural(WingmanI18n.lang, "hero.fix", bad.length || 1)
    : next
      ? null
      : T(first ? "hero.firstTitle" : "hero.freeTitle");
  const people =
    next && next.sub
      ? h(
          "p",
          { class: "hero-who", dir: next.subIsWho ? whoDir(next.sub) : dirOf(next.sub), lang: langOf(next.sub) },
          next.subIsWho ? whoNodes(next.sub) : rich(next.sub),
        )
      : null;
  const topics =
    plan && !stop
      ? String(plan.mustCover || "")
          .split("\n")
          .filter((x) => x.trim())
      : [];
  const shown = topics.slice(0, 3);
  const txt = h(
    "div",
    { class: "hero-txt" },
    next
      ? h(
          "p",
          { class: "hero-when" },
          h("span", { id: "hero-when", "data-at": String(plan.at) }, HL.nextWhen(plan.at, Date.now(), T, WingmanI18n.lang)),
          stop ? [", ", h("bdi", {}, next.name)] : null,
        )
      : null,
    h("h2", { id: "start-h", class: "hero-t", dir: title ? null : dirOf(next.name), lang: title ? null : langOf(next.name) }, title || rich(next.name)),
    stop
      ? h(
          "div",
          { class: "hero-fix", id: "start-why", role: "status" },
          missing.length ? [h("p", {}, T("start.why.keys")), h("div", { class: "fixrow" }, fixControl(ss.code, {}))] : issueList(bad),
        )
      : next
        ? [
            people,
            shown.length
              ? h(
                  "ul",
                  { class: "topics", "aria-label": T("hero.topics") },
                  shown.map((x) => h("li", {}, h("bdi", {}, rich(x)))),
                  topics.length > 3 ? h("li", { class: "faint" }, T("hero.moreTopics", { n: topics.length - 3 })) : null,
                )
              : null,
            h("div", { class: "hero-flags" }, planFlags(next)),
          ]
        : h("p", {}, T(first ? "hero.firstText" : "hero.freeText")),
    h(
      "div",
      { class: "hero-act" },
      next ? startBtn("next-start", T("hero.start"), true, { planId: next.id }) : startBtn("start-call", T("hero.start"), true, { noAi: false }),
      stop && !missing.length
        ? h(
            "button",
            { type: "button", class: "linkbtn", id: "gate-anyway", onclick: () => startFlow(next ? { planId: next.id } : {}, true) },
            T("gate.anyway"),
          )
        : null,
      first || missing.length ? practice("") : null,
      next && !stop
        ? btn(T("hero.notes"), { cls: "ghost", id: "pm-edit-" + next.id, aria: T("home.editNamed", { name: next.name }), onclick: () => openEditor(next.id) })
        : null,
      next && !stop
        ? btn("", {
            id: "pm-del-" + next.id,
            icon: "trash",
            cls: "ghost icon",
            aria: T("home.deleteNamed", { name: next.name }),
            title: T("home.delete"),
            onclick: () => deletePlan(next.id, next.name),
          })
        : null,
      next && !stop ? startBtn("start-call", T("hero.noMeeting"), false, { noAi: false }) : null,
    ),
    h("div", { id: "start-gate" }), // the warning of a start that the last check stopped (showStartGate)
    note.length ? h("div", { class: "hero-note" }, issueList(note)) : null,
    h(
      "details",
      { class: "moreways", id: "more-ways" },
      h("summary", {}, T("home.moreWays")),
      h(
        "div",
        { class: "startmore" },
        h("div", { class: "opt" }, noAi, h("p", {}, T("home.noAiNote"))),
        first || missing.length ? null : h("div", { class: "opt" }, practice(""), h("p", {}, target ? T("home.practiceNoteWith") : T("home.practiceNote"))),
      ),
      h("p", { class: "briefnote" }, T("home.listenHint1"), kbdCombo("A"), T("home.listenHint2")),
    ),
  );
  const fruit = Math.min(3, Math.max(1, topics.length));
  return h(
    "section",
    { class: "hero startcard", "aria-labelledby": "start-h" },
    txt,
    h(
      "div",
      { class: "hero-foot" },
      h("img", { class: "capy", src: "assets/capybara" + (stop ? "-awake" : "") + ".svg", alt: "" }),
      Array.from({ length: stop ? 0 : fruit }, (_, i) => h("img", { class: "yuzu y" + i, src: "assets/yuzu.svg", alt: "" })),
      h("div", { class: "hero-water" }),
      heroState(),
    ),
  );
}

/** The line in the water: can I start, is the AI on, is the sound saved. Each part leads to where it is changed. */
function heroState() {
  const d = doc(),
    run = checking();
  const quick = !!d && d.at === H.quickAt;
  const [icon, text] = run
    ? ["refresh", T("ready.checking")]
    : keysMissing().length || HL.blockedBy(d)
      ? ["warning", T("hero.notReady")]
      : !d
        ? ["help", T("ready.notChecked")]
        : !d.ok
          ? ["warning", T("ready.busy")]
          : ["check", T(heroIssues().note.length ? "hero.readyNote" : "hero.ready")];
  return h(
    "div",
    { class: "hero-state", id: "ready-card" },
    h("span", { class: "hs-main" }, ico(icon), h("span", {}, text)),
    h(
      "button",
      {
        type: "button",
        class: "linkbtn",
        id: "recheck",
        disabled: run,
        title: d ? T("ready.checked", { when: ago(d.at) }) + (quick ? T("ready.quickOnly") : "") : T("ready.runHint"),
        onclick: () => runCheck(false),
      },
      T(!d ? "ready.run" : quick ? "ready.full" : "ready.recheck"),
    ),
    H.ai
      ? h(
          "button",
          { type: "button", class: "linkbtn", id: "ai-change", title: H.ai.text, onclick: () => viewSettings("tab-engine") },
          T(H.ai.on ? "hero.aiOn" : "hero.aiOff"),
        )
      : null,
    recordChoice("record-choice", true),
  );
}

/** The day heading of a saved meeting. */
function planDay(at, now) {
  if (!at) return T("day.any");
  const diff = Math.round((dayStart(at) - dayStart(now)) / 86400000);
  return diff === 0 ? T("day.today") : diff === 1 ? T("day.tomorrow") : diff === -1 ? T("day.yesterday") : fullDay(at);
}
/** The saved meetings that are not in the hero, soonest first; past ones folded at the end. */
function meetingsCard() {
  if (!MODE.loaded) modeLoad(() => MODE.custom.length && state.view === "home" && renderSide()); // the custom modes arrive once; the rows are drawn again when there are some
  const ss = startNow();
  const now = Date.now();
  const { rows, next } = HL.startPaths(H.plans, now, T, WingmanI18n.lang);
  const past = rows.filter((r) => r.past),
    coming = rows.filter((r) => !r.past && !(next && next.id === r.id));
  const row = (r) => {
    const m = H.plans.find((x) => x.id === r.id) || {};
    const open = H.openPm === r.id;
    const about = m.goal || m.preview || "";
    return h(
      "li",
      { class: "pm" + (m.at ? " timed" : "") + (open ? " open" : ""), "data-id": r.id },
      h(
        "div",
        { class: "pm-line" },
        h(
          "button",
          {
            type: "button",
            class: "pm-go",
            id: "pm-open-" + r.id,
            "aria-expanded": open ? "true" : "false",
            "aria-controls": "pm-more-" + r.id,
            onclick: () => {
              H.openPm = open ? "" : r.id;
              renderSide();
            },
          },
          m.at ? h("span", { class: "pm-time" }, window.WingmanPlans.clock(m.at)) : null,
          h(
            "span",
            { class: "pm-main" },
            h("b", { class: "pm-t", dir: dirOf(r.name), lang: langOf(r.name) }, rich(r.name)),
            r.sub
              ? h(
                  "span",
                  { class: "faint pm-s", dir: r.subIsWho ? whoDir(r.sub) : dirOf(r.sub), lang: langOf(r.sub) },
                  r.subIsWho ? whoNodes(r.sub) : rich(r.sub),
                )
              : null,
          ),
          ico("chevron"),
        ),
        planFlags(r),
        btn(T("home.start"), {
          id: "pm-start-" + r.id,
          cls: "pm-start",
          aria: r.startLabel,
          disabled: ss.disabled || startHeld(),
          onclick: () => startFlow({ planId: r.id }),
        }),
      ),
      h(
        "div",
        { class: "pm-more", id: "pm-more-" + r.id, hidden: !open },
        about ? h("p", { class: "pm-about" }, h("span", { class: "faint" }, T("home.knows"), " "), h("span", { dir: "auto" }, rich(about))) : null,
        h(
          "div",
          { class: "pm-meta" },
          // The mode of this meeting: Auto (Wingman decides during the call) or a locked kind. The call that starts from this meeting uses it.
          h("span", { class: "faint" }, T("mode.label")),
          modePicker({
            id: "pm-mode-" + r.id,
            label: T("mode.forMeeting", { name: r.name }),
            compact: true,
            view: { kind: r.kind, kindLocked: !!r.kind },
            onPick: async (v) => {
              const x = await api.setPlanKind(r.id, v);
              if (x && x.ok) m.kind = v === "auto" ? "" : v;
              return x;
            },
          }),
          [
            r.must ? WingmanI18n.plural(WingmanI18n.lang, "home.mustChip", r.must) : "",
            r.files ? WingmanI18n.plural(WingmanI18n.lang, "home.fileChip", r.files) : "",
            r.uses ? WingmanI18n.plural(WingmanI18n.lang, "home.usedChip", r.uses) : "",
          ]
            .filter(Boolean)
            .map((x) => h("span", { class: "faint" }, x)),
        ),
        h(
          "div",
          { class: "pm-act" },
          btn(T("home.edit"), { id: "pm-edit-" + r.id, icon: "pencil", aria: T("home.editNamed", { name: r.name }), onclick: () => openEditor(r.id) }),
          btn(T("home.delete"), {
            id: "pm-del-" + r.id,
            cls: "danger",
            aria: T("home.deleteNamed", { name: r.name }),
            onclick: () => deletePlan(r.id, r.name),
          }),
        ),
      ),
    );
  };
  const byDay = (l) => {
    const out = [];
    let day = "";
    for (const r of l) {
      const m = H.plans.find((x) => x.id === r.id);
      const d = planDay(m && m.at, now);
      if (d !== day) out.push(h("li", { class: "pm-day" }, (day = d)));
      out.push(row(r));
    }
    return h("ul", { class: "pmlist", "aria-labelledby": "pm-h" }, out);
  };
  const fold = past.length
    ? h(
        "details",
        { class: "pastmeet", id: "past-meetings", open: H.pastOpen },
        h("summary", { id: "past-meetings-h" }, T("home.pastMeetings"), chip(String(past.length), "")),
        byDay(past),
      )
    : null;
  if (fold) fold.addEventListener("toggle", () => (H.pastOpen = fold.open));
  return h(
    "section",
    { class: "homeplans", "aria-labelledby": "pm-h" },
    h(
      "div",
      { class: "rhead" },
      h("h2", { id: "pm-h" }, T(next ? "home.meetingsAfter" : "home.meetings")),
      h("span", { class: "grow" }),
      btn(T("home.addContext"), { id: "plan-open", onclick: () => openEditor("") }),
    ),
    coming.length ? byDay(coming) : h("p", { class: "sub", id: "pm-empty" }, T(next ? "home.noOthers" : past.length ? "home.noComing" : "home.noMeetings")),
    fold,
  );
}

/** The last three calls. A row opens the summary (or the transcript when there is none); the small button goes to the answers that are not rated. */
function recentCard() {
  const rows = [...state.calls].sort((a, b) => b.startedAt - a.startedAt).slice(0, 3);
  const ask = new Set(HL.waitingCalls(state.calls, Date.now(), pendingOf).rows.map((c) => c.id)); // only calls of the last days ask for a rating
  const all = btn(T("wait.all"), {
    cls: "ghost",
    id: "all-calls",
    onclick: () => {
      loadList()
        .then(() => viewInbox())
        .catch(() => showListError());
    },
  });
  return h(
    "section",
    { class: "homecalls", "aria-labelledby": "wait-h", id: "waiting" },
    h("div", { class: "rhead" }, h("h2", { id: "wait-h" }, T("wait.title")), h("span", { class: "grow" }), rows.length ? all : null),
    rows.length
      ? h(
          "ul",
          { class: "waitlist" },
          rows.map((c) => {
            const p = ask.has(c.id) ? pendingOf(c) : 0;
            const when = `${dayLabel(c.startedAt)}, ${tm(c.startedAt)}`;
            return h(
              "li",
              { class: "wl" },
              h(
                "button",
                { type: "button", class: "wl-go", id: "recent-" + c.id, onclick: () => openCall(c.id, { tab: c.hasSummary ? "followup" : "transcript" }) },
                h("b", { dir: c.name ? dirOf(c.name) : null, lang: c.name ? langOf(c.name) : null }, c.name ? rich(c.name) : when),
                h("span", { class: "faint" }, [c.name ? when : "", mins(c.durationMs), c.hasSummary ? T("wait.followReady") : ""].filter(Boolean).join(", ")),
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
          }),
        )
      : h("p", { class: "sub" }, T("wait.first")),
  );
}
