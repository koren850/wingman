"use strict";
// The update button in the header. It shows only when there is a newer version, and never while a call runs. What a click does is decided in the main
// process (tray/updates.cjs); this file draws the state it sends. Shares helpers with app.js and home.js (classic scripts: $, h, ico, api).
let callRuns = false;
let updateNow = { phase: "none", version: "", percent: 0, error: "", canInstall: false };

function onUpdate(u) {
  const was = updateNow.phase;
  updateNow = u;
  renderUpdate();
  renderUpdateCards();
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
      title: T(/^(download|space|verify|settings|start|place)$/.test(u.error) ? `update.failed.${u.error}` : "update.failed.install", { key: u.detail || "" }),
      busy: false,
    };
  return u.canInstall
    ? { label: T("update.available", v), title: T("update.availableTitle", v), busy: false }
    : { label: T("update.page", v), title: T("update.pageTitle"), busy: false };
}
function installUpdate() {
  try {
    localStorage.removeItem(LATER_KEY); // what happens next must show, also after an earlier Later
  } catch {
    /* unavailable */
  }
  return api.updateInstall();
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
    b = h("button", { type: "button", id: "update-btn", onclick: installUpdate }, ico("download"), h("span", {}));
    slot.append(b);
  }
  b.className = `chip ${updateNow.phase === "failed" ? "bad" : "info"}`;
  b.setAttribute("aria-disabled", String(x.busy)); // not `disabled`: that would drop the focus
  b.title = x.title;
  b.lastChild.textContent = x.label;
}

/* ---------- Home: "a new version is ready", why an update failed, and "What's new" after one ---------- */
const LATER_KEY = "wm-update-later"; // { version, until }: a convenience of this computer, it may be unavailable
const LATER_MS = 18 * 60 * 60_000; // tomorrow morning, also when it was pressed in the evening
function putOff(u) {
  try {
    const x = JSON.parse(localStorage.getItem(LATER_KEY) || "null");
    return !!x && x.version === `${u.version} ${u.phase}` && Date.now() < x.until;
  } catch {
    return false;
  }
}
/** The card for a state, or null. A copy that cannot replace itself has only the button in the header. */
function updateCard(u) {
  const busy = u.phase === "downloading" || u.phase === "installing";
  const failed = u.phase === "failed";
  const ready = u.phase === "ready" || (u.phase === "available" && u.fetched);
  if (!u.canInstall || !(busy || failed || ready) || (!busy && putOff(u))) return null;
  const title = T(busy ? "upcard.busyTitle" : failed ? "upcard.failedTitle" : "upcard.title");
  const text = failed
    ? updateText(u).title
    : u.phase === "downloading"
      ? updateText(u).label
      : T(u.phase === "installing" ? "upcard.installing" : "upcard.text", { version: u.version });
  const later = () => {
    try {
      localStorage.setItem(LATER_KEY, JSON.stringify({ version: `${u.version} ${u.phase}`, until: Date.now() + LATER_MS }));
    } catch {
      /* it comes back at the next visit to Home */
    }
    const c = $("update-card");
    if (c) c.remove();
    $("brand").focus();
  };
  return h(
    "section",
    { class: "card-big", id: "update-card", "aria-labelledby": "update-h" },
    h("h2", { id: "update-h" }, title),
    h("p", { class: "sub" }, text),
    busy
      ? null
      : h(
          "div",
          { class: "btnrow" },
          btn(T(failed ? "upcard.again" : "upcard.now"), { id: "update-now", onclick: installUpdate }),
          failed && u.error === "place" ? btn(T("upcard.openApps"), { cls: "sm", onclick: () => api.setupOpenPrivacy("apps") }) : null,
          btn(T("upcard.later"), { id: "update-later", cls: "sm ghost", onclick: later }),
        ),
  );
}
function newsCard(n) {
  const lines = (WingmanI18n.lang === "he" ? n.he : n.en) || [];
  return h(
    "section",
    { class: "card-big", id: "news-card", "aria-labelledby": "news-h" },
    h("h2", { id: "news-h" }, T("news.title", { version: n.version })),
    lines.length ? h("p", { class: "sub" }, T("news.lead")) : null,
    lines.length
      ? h(
          "ul",
          {},
          lines.map((x) => h("li", {}, x)),
        )
      : null,
    h(
      "div",
      { class: "btnrow" },
      btn(T("news.ok"), {
        id: "news-ok",
        cls: "sm",
        onclick: () => {
          H.news = null;
          void api.newsDone();
          renderUpdateCards();
          $("brand").focus();
        },
      }),
    ),
  );
}
/** Home's renderSide makes the empty place; not there on other pages, during a call or in the first run. */
function renderUpdateCards() {
  const slot = $("update-cards");
  if (!slot) return;
  const was = document.activeElement && slot.contains(document.activeElement) ? document.activeElement.id : "";
  const news = H.news && updateNow.phase === "none"; // it says "up to date", so it waits while a newer version is offered
  slot.replaceChildren(...[updateCard(updateNow), news ? newsCard(H.news) : null].filter(Boolean));
  const f = was && $(was);
  if (f) f.focus();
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
