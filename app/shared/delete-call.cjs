"use strict";
// Deleting a saved call for good: the one operation behind "Stop and delete", the Delete button, `wingman calls purge` and `pnpm purge`.
// A call lives in four places: its folder, the calls/latest link, the people index (names, last topic, open promises) and the rescue copies that are written when the
// disk was full. Each part is removed on its own, then looked at again. The caller says "deleted" only when `ok` is true. Running it again finishes what is left.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ID = /^[0-9A-Za-z]{10,40}$/;
/** True when something is at the path, also a link that points nowhere. */
const there = (p) => {
  try {
    fs.lstatSync(p);
    return true;
  } catch (e) {
    return e.code !== "ENOENT" && e.code !== "ENOTDIR"; // a place that cannot be looked at may still hold the call
  }
};

/** Takes one call's remembered names, topic and promises out of people.json (src/session/people.ts format). Returns true when it held some. Throws when it cannot be sure. */
function dropCallFromPeople(file, id) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
  if (!text.includes(id)) return false;
  const idx = JSON.parse(text);
  for (const [k, p] of Object.entries((idx && idx.people) || {})) {
    if (!p || !Array.isArray(p.calls)) continue;
    p.calls = p.calls.filter((c) => !c || c.id !== id);
    if (!p.calls.length) delete idx.people[k];
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(idx), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

/** Where rescue copies of a call may be (src/log.ts rescueBases): next to the calls folder, else the temp folder of the system. */
const defaultRescue = (callsDir) => [path.join(path.dirname(callsDir), "rescue"), path.join(os.tmpdir(), "wingman-rescue")];

/**
 * Removes every copy of a call. Never throws for a part that fails; throws only for an id that is not a call id.
 * Returns { ok, found, failed: [{ what: "call" | "rescue" | "people", why }] }. `found` is false when there was nothing of this call.
 */
function deleteCall(callsDir, id, o = {}) {
  if (typeof id !== "string" || !ID.test(id) || id === "latest") throw new Error("bad call id");
  const failed = [];
  let found = false;
  const part = (what, fn) => {
    try {
      if (fn()) found = true;
    } catch (e) {
      failed.push({ what, why: String((e && e.code) || (e && e.message) || e).slice(0, 120) });
    }
  };
  const folder = (dir) => () => {
    if (!there(dir)) return false;
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error("is a link, not a call folder");
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); // Windows: a file that is still being closed
    if (there(dir)) throw new Error("still there");
    return true;
  };
  part("call", folder(path.join(callsDir, id)));
  for (const base of o.rescueBases || defaultRescue(callsDir)) part("rescue", folder(path.join(base, id)));
  part("people", () => dropCallFromPeople(o.peopleFile || path.join(path.dirname(callsDir), "people.json"), id));
  try {
    const latest = path.join(callsDir, "latest");
    if (there(latest) && !fs.existsSync(latest)) fs.rmSync(latest, { force: true }); // it pointed at the folder that is gone
  } catch {
    /* a link that points nowhere holds nothing of the call */
  }
  if (failed.length) found = true;
  return { ok: !failed.length, found, failed };
}

/** One line for a person: what is left and why. */
const failText = (r) => {
  const NAMES = { call: "the call folder", rescue: "a rescue copy of the transcript", people: "the names remembered from the call" };
  return "Some of this call could not be deleted: " + r.failed.map((f) => `${NAMES[f.what]} (${f.why})`).join(", ") + ". Try again.";
};

module.exports = { deleteCall, dropCallFromPeople, failText };
