"use strict";
// Motion and the short messages of the main window (renderer). Classic script, loaded before app.js.
//   move(el, frames, ms, o)   one short animation of an element, started by something the person did. Nothing loops, and no control waits for it.
//   slide(from, to, el, o)    a mark (the pill of the menu, the line under a tab) that glides from the old place to the new one
//   toast(text, o)            a message at the foot of the window: { undo } adds an Undo button, { bad } is for something that failed
// Nothing moves while a call runs (data-call on the root), or when the computer asks for less motion. The messages still show then.

const EASE = "cubic-bezier(.2,.8,.2,1)";
const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const canMove = () => !lessMotion.matches && !document.documentElement.hasAttribute("data-call") && !document.hidden;
function move(el, frames, ms = 180, o = {}) {
  return el && canMove() ? el.animate(frames, { duration: ms, easing: EASE, ...o }) : null;
}
/** `from` and `to` are boxes (getBoundingClientRect). The mark is drawn by `o.pseudoElement` of the new place. */
function slide(from, to, el, o = {}) {
  if (!from || !to || !from.width || !to.width || from.top !== to.top || from.left === to.left) return null;
  return move(
    el,
    [
      { transformOrigin: "0 50%", transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` },
      { transformOrigin: "0 50%", transform: "none" },
    ],
    220,
    o,
  );
}
/** A part of the page that was just filled: it fades in and settles by a few pixels. */
const settle = (el, ms = 180, y = 8) =>
  move(
    el,
    [
      { opacity: 0, transform: `translateY(${y}px)` },
      { opacity: 1, transform: "none" },
    ],
    ms,
  );
/** A part that was just opened grows to its height. */
function unfold(el) {
  if (!el || !el.offsetHeight) return null;
  return move(
    el,
    [
      { height: 0, paddingBlock: 0, opacity: 0, overflow: "clip" },
      { height: el.offsetHeight + "px", opacity: 1, overflow: "clip" },
    ],
    200,
  );
}
/** Runs a redraw and lets each switch in `root` that changed glide to its new side (a redraw builds it again, so CSS alone would jump). */
function keepSwitches(root, redraw) {
  const was = new Map([...root.querySelectorAll('[role="switch"][id]')].map((b) => [b.id, b.getAttribute("aria-checked")]));
  redraw();
  if (!canMove()) return;
  for (const b of root.querySelectorAll('[role="switch"][id]')) {
    const on = b.getAttribute("aria-checked"),
      knob = b.querySelector(".knob");
    if (!was.has(b.id) || was.get(b.id) === on || !knob) continue;
    const far = knob.clientWidth - knob.clientHeight,
      dir = document.documentElement.dir === "rtl" ? -1 : 1;
    move(knob, [{ transform: `translateX(${on === "true" ? 0 : dir * far}px)` }, { transform: getComputedStyle(knob, "::after").transform }], 160, {
      pseudoElement: "::after",
    });
  }
}

/** The capybara: the ear is a picture of its own, so it can twitch. */
function capybara(awake) {
  const img = (src, cls) => {
    const i = document.createElement("img");
    i.src = src;
    i.alt = "";
    i.className = cls;
    return i;
  };
  const box = document.createElement("span");
  box.className = "capy3";
  const ear = img("assets/capybara-ear.svg", "ear");
  box.append(ear, img(`assets/capybara${awake ? "-awake" : ""}.svg`, "body"));
  box.addEventListener("pointerenter", () => twitch(box));
  return box;
}
function twitch(box, delay = 0) {
  const ear = box && box.querySelector(".ear");
  move(
    ear,
    ["0deg", "14deg", "-6deg", "10deg", "0deg"].map((r) => ({ transform: `rotate(${r})` })),
    480,
    { delay, easing: "ease-in-out" },
  );
}
/** Home was opened: the capybara comes up out of the water, then its ear twitches once. */
function riseCapybara() {
  const box = document.querySelector(".hero .capy3");
  if (move(box, [{ transform: "translateY(62%)" }, { transform: "none" }], 600)) twitch(box, 620);
}
/** The readiness check is done: two rings run over the water, once. */
function ripple() {
  const foot = document.querySelector(".hero-foot");
  if (!foot || !canMove()) return;
  for (const delay of [0, 180]) {
    const r = document.createElement("span");
    r.className = "ring";
    foot.append(r);
    const a = move(
      r,
      [
        { opacity: 0.9, transform: "scale(.2)" },
        { opacity: 0, transform: "scale(1)" },
      ],
      900,
      { delay, fill: "backwards", easing: "ease-out" },
    );
    a.onfinish = () => r.remove();
  }
}
/** All answers are rated: one small hop. */
const hop = (el) =>
  move(
    el,
    [0, -16, 0, -7, 0].map((y) => ({ transform: `translateY(${y}px)` })),
    620,
    { easing: "ease-out" },
  );

/* ---------- messages ---------- */
const TOAST_MS = { plain: 4000, undo: 9000, bad: 9000 };
let toastTimer = 0,
  toastUndo = null;
function closeToast() {
  clearTimeout(toastTimer);
  toastUndo = null;
  const slot = document.getElementById("toast");
  if (slot) slot.replaceChildren();
}
/** One message at a time; the newest wins. It waits while the pointer or the focus is on it. The caller also tells screen readers (announce or fail). */
function toast(text, o = {}) {
  const slot = document.getElementById("toast");
  if (!slot) return;
  closeToast();
  const box = document.createElement("div"),
    words = document.createElement("span");
  box.className = "toast" + (o.bad ? " bad" : "");
  words.dir = "auto";
  words.textContent = text;
  box.append(words);
  const button = (cls, label, run) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = label;
    b.addEventListener("click", run);
    box.append(b);
    return b;
  };
  if (o.undo) {
    toastUndo = () => {
      closeToast();
      o.undo();
    };
    button("toast-undo", T("toast.undo"), toastUndo).setAttribute("aria-keyshortcuts", "Meta+Z Control+Z");
  }
  button("toast-x", "×", closeToast).setAttribute("aria-label", T("toast.close"));
  const ms = TOAST_MS[o.undo ? "undo" : o.bad ? "bad" : "plain"];
  const start = () => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(closeToast, ms);
  };
  const hold = () => clearTimeout(toastTimer);
  box.addEventListener("pointerenter", hold);
  box.addEventListener("pointerleave", start);
  box.addEventListener("focusin", hold);
  box.addEventListener("focusout", start);
  slot.append(box);
  settle(box, 220, 24);
  start();
}
// Ctrl or Cmd + Z takes back what the message offers, except in a text field (there it belongs to the text).
document.addEventListener("keydown", (e) => {
  if (!toastUndo || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.code !== "KeyZ") return;
  const t = e.target;
  if (document.body.classList.contains("covered") || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
  e.preventDefault();
  toastUndo();
});
