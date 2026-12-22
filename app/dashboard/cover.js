// "Hide all meeting content": one switch for the answer window, this window, the menu and the notifications (state.hideAll, owned by the controller).
// Here: a full page over everything, with only Stop and Show again. The page below is inert, so neither the keyboard nor a screen reader reaches it.
// The page starts covered (index.html), so content never flashes before the state is known. Drawn once the page is ready: boot.js, the last script, sets the language.
// It stays through the end of the call and into the next one, until the person turns it off.
/* global h, btn, T, act, api, $ */
(() => {
  let shown = false;
  function draw(s) {
    const on = !!(s && s.hideAll);
    const running = !!s && !!s.phase && s.phase !== "idle";
    const slot = $("hide-slot");
    if (slot)
      slot.replaceChildren(
        ...(running && !on ? [btn(T("hide.all"), { id: "hide-all", cls: "ghost sm", icon: "eye", title: T("hide.title"), onclick: () => set(true) })] : []),
      );
    const cover = $("cover");
    if (!cover) return;
    for (const el of document.querySelectorAll("header, #err-slot, #main, #pop-slot")) el.inert = on;
    document.body.classList.toggle("covered", on);
    cover.hidden = !on;
    cover.replaceChildren(
      ...(on
        ? [
            h(
              "section",
              { class: "card-big", "aria-labelledby": "cover-h" },
              h("h1", { id: "cover-h" }, T("hide.head")),
              h("p", { class: "sub" }, T(running ? "hide.textLive" : "hide.text")),
              h(
                "div",
                { class: "wiz-actions" },
                running
                  ? btn(T("live.stop"), {
                      id: "cover-stop",
                      cls: "danger",
                      disabled: s.phase === "stopping",
                      onclick: () => act(() => api.stop(), T("live.stop")),
                    })
                  : null,
                btn(T("hide.show"), { id: "cover-show", icon: "eye", onclick: () => set(false) }),
              ),
            ),
          ]
        : []),
    );
    if (on !== shown) {
      shown = on;
      const f = $(on ? (running ? "cover-stop" : "cover-show") : "hide-all");
      if (f) f.focus();
    }
  }
  const set = (on) => act(() => api.hideAll(on), T("hide.all"));
  if (typeof module !== "undefined" && module.exports) module.exports = { draw };
  else
    document.addEventListener("DOMContentLoaded", () => {
      api.onCallState(draw);
      api.callState().then(draw, () => draw(null));
    });
})();
