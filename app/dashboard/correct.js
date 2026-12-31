"use strict";
// "Correct transcript" on a saved call's page: the saved sound goes to the speech service once more and comes back as a second transcript. Loaded after audio.js.
// It costs money, so only the button starts it and the price stands next to it. The original transcript is always kept: a switch shows one or the other.
/** The corrections that are under way: call id -> promise. They go on when the person opens another page. */
const CORRECTING = new Map();
const CORRECT_WHY = ["no-key", "key", "credit", "busy", "network", "empty", "poor", "no-audio", "preview"]; // reasons with a text of their own (cor.why.*)

async function correctNow(id) {
  if (CORRECTING.has(id)) return;
  const p = api.audioCorrect(id).catch(() => ({ ok: false, reason: "failed" }));
  CORRECTING.set(id, p);
  correctRedraw(id);
  const r = await p;
  CORRECTING.delete(id);
  const here = state.view === "call" && state.id === id;
  if (r.ok) {
    if (here) await openCall(id, { tab: "transcript" });
    announce(T("cor.done"));
  } else {
    correctRedraw(id);
    fail(T("cor.why." + (CORRECT_WHY.includes(r.reason) ? r.reason : "failed")));
  }
}
/** Shows the corrected or the original text. The page is read again: search, summary and export follow the same choice. */
async function correctUse(id, use) {
  try {
    await api.transcriptUse(id, use);
  } catch {
    return fail(T("cor.useFailed"));
  }
  if (state.view !== "call" || state.id !== id) return;
  await openCall(id, { tab: state.tab });
  announce(T(use ? "cor.usingCorrected" : "cor.usingOriginal"));
  $(use ? "cor-corrected" : "cor-original")?.focus();
}
/** Draws the row again in place (the player next to it keeps playing). */
function correctRedraw(id) {
  const old = $("correctrow");
  if (!old || state.id !== id) return;
  const had = old.contains(document.activeElement);
  const row = correctRow(state.detail, id);
  old.replaceWith(row);
  if (had) row.querySelector("button:not([disabled])")?.focus();
}

/** The row under the player, or null when there is nothing to correct from and nothing corrected. */
function correctRow(d, id) {
  const c = d.correction,
    busy = CORRECTING.has(id);
  if (!c && !d.audio) return null;
  const row = h("div", { class: "correctrow", id: "correctrow" });
  if (!c) {
    row.append(
      btn(T(busy ? "cor.busy" : "cor.btn"), { id: "correct-btn", cls: "sm", icon: "refresh", disabled: busy, onclick: () => correctNow(id) }),
      h("p", { class: "sub", role: busy ? "status" : null }, busy ? T("cor.busyNote") : T("cor.note", { usd: usd(Math.max(0.01, d.audio.correctUsd)) })),
    );
    return row;
  }
  const pick = (use, key, el) =>
    h(
      "button",
      { type: "button", id: el, "aria-pressed": c.use === use ? "true" : "false", onclick: () => (c.use === use ? null : correctUse(id, use)) },
      T(key),
    );
  const stale = c.use && d.callSummary && Date.parse(d.callSummary.generatedAt) < c.at; // the summary was written from the live text
  row.append(
    h(
      "div",
      { class: "audiorow" },
      h("span", { id: "cor-label" }, T("cor.which")),
      h(
        "div",
        { class: "seg", role: "group", "aria-labelledby": "cor-label" },
        pick(true, "cor.corrected", "cor-corrected"),
        pick(false, "cor.original", "cor-original"),
      ),
    ),
    h("p", { class: "sub" }, T("cor.madeOn", { date: fullDay(c.at), usd: usd(Math.max(0.01, c.usd)) })),
    ...(stale ? [h("div", { class: "audiorow" }, h("p", { class: "sub" }, T("cor.stale")), writeSummaryBtn("fu.writeAgain"))] : []), // append() would write "null"
  );
  return row;
}
