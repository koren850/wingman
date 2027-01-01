// "Hide all meeting content": one switch for the answer window, this window, the menu and the notifications (state.hideAll, owned by the controller).
// Here: a full page over everything, with only Stop and Show again. The page below is inert, so neither the keyboard nor a screen reader reaches it.
// The page starts covered (index.html) and stays covered while the state is unknown. Drawn once the page is ready: boot.js, the last script, sets the language.
// It stays through the end of the call and into the next one, until the person turns it off. It says "hidden" only after the answer window confirmed it (s.hideState).
/* global h, btn, T, act, api, $ */
(() => {
  let last = null, // the newest state, null = unknown
    asked = false, // Hide was pressed here and the controller's answer is not in yet: an older state on its way must not uncover the page
    drawn = "",
    wasOn = false;
  /** s: the call state, or null when it is not known. */
  function draw(s) {
    last = s || null;
    if (s && s.hideAll) asked = false;
    const on = !s || !!s.hideAll || asked;
    const running = !!s && !!s.phase && s.phase !== "idle";
    const text = !s
      ? "hide.unknown"
      : asked || s.hideState === "pending"
        ? "hide.pending"
        : s.hideState === "failed"
          ? "hide.failed"
          : running
            ? "hide.textLive"
            : "hide.text";
    const stopping = running && s.phase === "stopping";
    // A call sends its state many times a minute: the buttons are built again only when something here changed, so the keyboard focus stays.
    const key = JSON.stringify([on, running, stopping, on && T(text), T("hide.show")]);
    if (key === drawn) return;
    const cover = $("cover");
    if (!cover) return;
    drawn = key;
    const slot = $("hide-slot");
    if (slot)
      slot.replaceChildren(
        ...(running && !on
          ? [btn(T("hide.all"), { id: "hide-all", cls: "ghost sm", icon: "eye", aria: T("hide.all"), title: T("hide.title"), onclick: hide })]
          : []),
      );
    for (const el of document.querySelectorAll("header, #err-slot, #main, #pop-slot, #toast, #live, #alert")) el.inert = on;
    document.body.classList.toggle("covered", on);
    cover.hidden = !on;
    const focused = document.activeElement && document.activeElement.id;
    cover.replaceChildren(
      ...(on
        ? [
            h(
              "section",
              { class: "card-big", "aria-labelledby": "cover-h" },
              h("h1", { id: "cover-h" }, T(text === "hide.text" || text === "hide.textLive" ? "hide.head" : "hide.headHere")),
              h("p", { class: "sub", id: "cover-text", role: text === "hide.failed" ? "alert" : "status" }, T(text)),
              h(
                "div",
                { class: "wiz-actions" },
                running
                  ? btn(T("live.stop"), {
                      id: "cover-stop",
                      cls: "danger",
                      disabled: stopping,
                      onclick: () => act(() => api.stop(), T("live.stop")),
                    })
                  : null,
                text === "hide.failed" ? btn(T("hide.again"), { id: "cover-again", icon: "eye", onclick: hide }) : null,
                btn(T("hide.show"), { id: "cover-show", icon: "eye", onclick: show }),
              ),
            ),
          ]
        : []),
    );
    const keep = on && wasOn && (focused === "cover-stop" || focused === "cover-show" || focused === "cover-again") ? focused : "";
    if (on !== wasOn || keep) {
      const f = $(keep || (on ? (running ? "cover-stop" : "cover-show") : "hide-all"));
      if (f) f.focus();
    }
    wasOn = on;
  }
  /** Covers this window at once; the controller then tells the answer window. If that fails the page stays covered and says so. */
  function hide() {
    asked = true;
    draw(last && last.hideAll ? { ...last, hideState: "pending" } : last); // again after a failure: a new wait
    return Promise.resolve(api.hideAll(true)).catch(() => draw({ ...last, hideAll: true, hideState: "failed" }));
  }
  function show() {
    asked = false;
    return act(() => api.hideAll(false), T("hide.all"));
  }
  /** Listens first, then asks for the state: an answer that comes after a newer event is dropped. No answer: covered, and asked again. */
  function start(again = (fn) => setTimeout(fn, 1000)) {
    let seen = false;
    api.onCallState((s) => {
      seen = true;
      draw(s);
    });
    const ask = () =>
      api.callState().then(
        (s) => (seen ? undefined : draw(s)),
        () => {
          if (seen) return;
          draw(null);
          again(ask);
        },
      );
    return ask();
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { draw, start };
  else document.addEventListener("DOMContentLoaded", () => start());
})();
