"use strict";
// Call review (renderer): the "Review" part of a call's "How it went" tab. Three small blocks, all from files that are already on disk:
//   Moments    how many moments did not become a card, and why (the moment.* rows of events.jsonl; reviewlib.js counts them)
//   Coaching   talk share, longest time without a break, questions asked, pace, interruptions (summary.json `coaching`, numbers only, no score)
//   Export     Markdown or JSON of the call, saved where the user chooses (the main process asks for the place and writes the file)
// Also the "Save as a file" row of the Transcript and Summary tabs (saveRow): the same export, as a page that opens in any browser.
// All text goes in with textContent. Classic script, loaded after after.js (uses h, T, btn, chip, ico, announce, state, api, WingmanReview).

/** Words for one reason, in the window's language when the catalog has them. */
function reviewReason(reason) {
  const k = "rev.r." + reason;
  const t = T(k);
  return t !== k ? t : WingmanReview.reasonLabel(reason);
}

function reviewMoments(d) {
  const R = WingmanReview.momentReport(d.events);
  const sec = h("section", { class: "rev-block", id: "rev-moments", "aria-labelledby": "rev-moments-h" });
  sec.append(h("h2", { id: "rev-moments-h" }, T("rev.moments.title")));
  if (!R.total) {
    sec.append(h("p", { class: "sub", id: "rev-moments-none" }, T("rev.moments.none")), h("p", { class: "faint" }, T("rev.moments.noneNote")));
    if (R.invalid) sec.append(h("p", { class: "sub" }, T("rev.invalid", { n: R.invalid })));
    return sec;
  }
  sec.append(
    h("p", { class: "sub", id: "rev-moments-sum" }, T("rev.moments.sum", { n: R.total, skipped: R.skipped.n, dropped: R.dropped.n, chipped: R.chipped.n })),
  );
  for (const g of ["skipped", "dropped", "chipped"]) {
    const grp = R[g];
    if (!grp.n) continue;
    const ul = h("ul", { class: "rev-reasons", "aria-labelledby": `rev-${g}-h` });
    for (const r of grp.reasons)
      ul.append(h("li", { "data-reason": r.reason }, h("span", { dir: "auto" }, reviewReason(r.reason)), h("span", { class: "faint rev-n" }, " " + r.n)));
    sec.append(
      h(
        "div",
        { class: "rev-group", "data-group": g },
        h("h3", { id: `rev-${g}-h` }, T("rev.g." + g), h("span", { class: "faint rev-n" }, " " + grp.n)),
        h("p", { class: "faint" }, T("rev.g." + g + ".what")),
        ul,
      ),
    );
  }
  if (R.invalid) sec.append(h("p", { class: "sub" }, T("rev.invalid", { n: R.invalid })));
  return sec;
}

function reviewCoaching(d) {
  const c = d.summary && d.summary.coaching ? d.summary.coaching : d.callSummary && d.callSummary.coaching;
  const sec = h("section", { class: "rev-block", id: "rev-coaching", "aria-labelledby": "rev-coaching-h" });
  sec.append(h("h2", { id: "rev-coaching-h" }, T("rev.coach.title")));
  const rows = WingmanReview.coachingRows(c || null);
  if (!rows.length) {
    sec.append(h("p", { class: "sub", id: "rev-coaching-none" }, T("rev.coach.none")));
    return sec;
  }
  const v = {
    talk: () => T("rev.coach.talk.v", { n: c.talkSharePct }),
    mono: () => `${Math.floor(c.longestMonologueSec / 60)}:${String(c.longestMonologueSec % 60).padStart(2, "0")}`,
    q: () => String(c.questionsAsked),
    pace: () =>
      [c.paceWpm.me != null ? T("rev.coach.pace.me", { n: c.paceWpm.me }) : "", c.paceWpm.them != null ? T("rev.coach.pace.them", { n: c.paceWpm.them }) : ""]
        .filter(Boolean)
        .join(", "),
    int: () => String(c.interruptions),
  };
  const dl = h("dl", { class: "rev-stats" });
  for (const r of rows) dl.append(h("dt", {}, T("rev.coach." + r.key)), h("dd", { "data-stat": r.key }, ltr(v[r.key](r))));
  sec.append(dl, h("p", { class: "faint" }, T("rev.coach.note")));
  return sec;
}

/** A button that saves the call as a file. `note` says how it went; with a page it also gets a button that opens it. `opts()` is read at the press. */
function exportBtn(fmt, label, note, o = {}) {
  const id = state.id;
  const b = btn(label, { id: o.id, cls: o.cls, icon: o.icon });
  b.addEventListener("click", async () => {
    b.disabled = true;
    note.textContent = T("rev.export.working");
    let r;
    try {
      r = await api.exportCall(id, fmt, o.opts ? o.opts() : {});
    } catch {
      r = { ok: false, error: "failed" };
    }
    b.disabled = false;
    const why = r && ["empty", "cancelled", "preview"].includes(r.error) ? r.error : "failed";
    const text = r && r.ok ? T("rev.export.saved", { name: r.path }) : T("rev.export." + why);
    note.replaceChildren(h("span", { dir: "auto" }, text));
    if (r && r.ok && o.open)
      note.append(
        " ",
        btn(T("save.open"), {
          cls: "sm",
          onclick: async () => {
            const x = await api.openSaved().catch(() => null);
            if (!x || !x.ok) fail(T("save.openFailed"));
          },
        }),
      );
    announce(text);
  });
  return b;
}

/** "Save as a file" on the Transcript tab (what: "transcript") and on the Summary tab ("summary"). Null when the call has nothing to put in the file. */
function saveRow(d, what) {
  if (what === "transcript" ? !d.transcript.some((r) => !r.gap) : !d.callSummary && !d.memory) return null;
  const note = h("span", { class: "sub", id: "save-note", role: "status" });
  const notes = what === "summary" ? h("input", { type: "checkbox", id: "save-notes" }) : null;
  if (notes) notes.checked = true;
  return h(
    "div",
    { class: "saverow", id: "save-" + what },
    exportBtn(what, T("save." + what), note, { id: "save-go", icon: "save", open: true, opts: () => ({ notes: !notes || notes.checked }) }),
    notes ? h("label", { for: "save-notes" }, notes, h("span", {}, T("save.notes"))) : null,
    note,
  );
}

function reviewExport() {
  const sec = h("section", { class: "rev-block", id: "rev-export", "aria-labelledby": "rev-export-h" });
  const note = h("p", { class: "sub", id: "rev-export-note", role: "status" });
  const mk = (fmt) => exportBtn(fmt, T("rev.export." + fmt), note, { id: "rev-export-" + fmt });
  sec.append(h("h2", { id: "rev-export-h" }, T("rev.export.title")), h("div", { class: "actions" }, mk("md"), mk("json")), note);
  return sec;
}

/** The review on the "How it went" tab: how the user talked, what Wingman learned and the files, with the moments it stayed quiet folded away. */
function subReview(out, d) {
  const quiet = h("details", { class: "collapsed", id: "rev-quiet", open: state.sub === "review" });
  quiet.append(h("summary", {}, ico("chevron"), T("rev.quiet")), reviewMoments(d), reviewHeld(d));
  out.append(h("div", { class: "review", id: "review" }, reviewCoaching(d), reviewLearning(), reviewExport(), quiet));
}
