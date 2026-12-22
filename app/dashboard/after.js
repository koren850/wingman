"use strict";
// After the call: what is still open, and a follow-up draft, both from the notes Wingman kept during the call (the call memory).
// d.memory comes from the main process (dashboard/memlib.cjs afterCall): { ver, loops: { questions, promises, theirs, cover }, decisions, draft? } or null.
// `draft` is the guarded follow-up from the call notes, in the call language (src/session/followup.ts). It is not written by AI and never sent anywhere. All text goes in with textContent.
// Classic script, loaded after knows.js (uses h, T, chip, copyBtn, dirOf, langOf, WingmanMemView).

/** The section for the Follow-up tab. Returns null when the call has no notes (an older call, or notes were off). */
function afterMemory(d) {
  const m = d && d.memory;
  if (!m || !m.loops) return null;
  const L = m.loops;
  const sec = h("section", { class: "after-loops", id: "after-loops", "aria-labelledby": "after-loops-h" });
  sec.append(h("h2", { id: "after-loops-h" }, T("after.loops.title")), h("p", { class: "sub" }, T("after.loops.sub")));
  const groups = [
    ["promises", L.promises, "me"],
    ["theirs", L.theirs, "info"],
    ["questions", L.questions, "warn"],
    ["cover", L.cover, ""],
  ];
  let any = false;
  for (const [key, list, tone] of groups) {
    if (!list || !list.length) continue;
    any = true;
    const hid = "after-loops-" + key;
    sec.append(
      h("h3", { id: hid, class: "al-h" }, chip(T("after.loops." + key), tone), h("span", { class: "faint kn-n" }, ` ${list.length}`)),
      h(
        "ul",
        { class: "bul al-list", "aria-labelledby": hid },
        list.map((x) =>
          h(
            "li",
            { dir: "auto", lang: langOf(x.text) },
            x.who && key !== "questions" && key !== "cover" ? h("b", {}, x.who + ": ") : null,
            x.text,
            x.due ? h("span", { class: "faint" }, " (" + x.due + ")") : null,
          ),
        ),
      ),
    );
  }
  if (!any) sec.append(h("p", { class: "muted", id: "after-loops-none" }, T("after.loops.none")));
  // Only when the summary has no email of its own: one draft on the page, never two.
  if (m.draft && !(d.callSummary && d.callSummary.followUpEmail)) {
    const box = h("div", { class: "emailbox after-draft", "aria-labelledby": "after-draft-h" });
    box.append(
      h("div", { class: "eh" }, h("h3", { id: "after-draft-h" }, T("after.draft.title"))),
      h("pre", { class: "email after-draft-text", id: "after-draft-text", dir: "auto", lang: langOf(m.draft) }, m.draft),
      h("div", { class: "foot" }, T("after.draft.note")),
      copyBtn(T("after.draft.copy"), () => m.draft, { cls: "primary", what: T("tab.followup") }),
    );
    sec.append(box);
  }
  return sec;
}
