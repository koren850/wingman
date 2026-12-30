"use strict";
// The name of a saved call, once: the Calls page and the exported files show the same one.

/** call.json "title" (set by hand), else the plan used on a live call, else "". Control and bidi characters stripped, 80 chars max. */
function callName(meta, events) {
  const clean = (v) =>
    typeof v === "string"
      ? v
          .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
          .trim()
          .slice(0, 80)
      : "";
  const own = clean(meta && meta.title);
  if (own) return own;
  if (!meta || meta.mode !== "live") return "";
  const plan = (events || []).filter((e) => e && e.type === "plan.used").at(-1);
  return clean(plan && plan.title);
}

module.exports = { callName };
