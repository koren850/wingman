"use strict";
// The update button in the header. It shows only when there is a newer version, and never while a call runs. What a click does is decided in the main
// process (tray/updates.cjs); this file draws the state it sends. Shares helpers with app.js and home.js (classic scripts: $, h, ico, api).
let callRuns = false;
let updateNow = { phase: "none", version: "", percent: 0, error: "", canInstall: false };

function onUpdate(u) {
  const was = updateNow.phase;
  updateNow = u;
  renderUpdate();
  if (u.phase === was) return;
  if (u.phase === "available") $("live").textContent = updateText(u).label;
  if (u.phase === "failed") $("alert").textContent = `${updateText(u).label}. ${updateText(u).title}`;
}
/** What the button says for a state: { label, title, busy }. */
function updateText(u) {
  const v = { version: u.version, percent: u.percent };
  if (u.phase === "downloading") return { label: T("update.downloading", v), title: "", busy: true };
  if (u.phase === "installing") return { label: T("update.installing"), title: "", busy: true };
  if (u.phase === "ready") return { label: T("update.ready", v), title: T("update.availableTitle", v), busy: false };
  if (u.phase === "failed")
    return {
      label: T("update.failed"),
      title: T(/^(download|verify|settings)$/.test(u.error) ? `update.failed.${u.error}` : "update.failed.install", { key: u.detail || "" }),
      busy: false,
    };
  return u.canInstall
    ? { label: T("update.available", v), title: T("update.availableTitle", v), busy: false }
    : { label: T("update.page", v), title: T("update.pageTitle"), busy: false };
}
function renderUpdate() {
  const slot = $("update-slot");
  const hide = updateNow.phase === "none" || callRuns;
  let b = $("update-btn");
  if (hide) {
    if (b) b.remove();
    return;
  }
  const x = updateText(updateNow);
  if (!b) {
    // made once and changed in place, so the button keeps the keyboard focus while the download counts up
    b = h("button", { type: "button", id: "update-btn", onclick: () => api.updateInstall() }, ico("download"), h("span", {}));
    slot.append(b);
  }
  b.className = `chip ${updateNow.phase === "failed" ? "bad" : "info"}`;
  b.setAttribute("aria-disabled", String(x.busy)); // not `disabled`: that would drop the focus
  b.title = x.title;
  b.lastChild.textContent = x.label;
}

// After boot.js (the last script) has set the window language: an answer that comes sooner would be drawn in English.
document.addEventListener("DOMContentLoaded", () => {
  api.onUpdate((u) => onUpdate(u));
  api.onCallState((s) => {
    callRuns = !!(s && s.running);
    renderUpdate();
  });
  Promise.all([api.updateGet(), api.callState()])
    .then(([u, s]) => {
      callRuns = !!(s && s.running);
      onUpdate(u);
    })
    .catch(() => {}); // no answer, no button
});
