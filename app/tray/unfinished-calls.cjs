"use strict";
// Calls that were cut off with the computer (a power loss) or killed hard: nothing wrote their end, so call.json still says "live". Without an end the list
// does not say that the call was cut, the search of past calls leaves it out, and "Last time" does not know it. The app writes the end later, at its start.
const fs = require("node:fs");
const path = require("node:path");

const ID = /^[0-9A-Z]{26}$/;
/** A call that was started from a terminal has no app and may be running now. It writes at least this often: a quiet call stops itself much sooner. */
const QUIET_MS = 60 * 60_000;
const NEWEST = 300;

/** When the call last wrote something: the newest of its row files, call.json only when there is none. */
function lastWrite(dir) {
  const at = (f) => {
    try {
      return fs.statSync(path.join(dir, f)).mtimeMs;
    } catch {
      return 0;
    }
  };
  return Math.max(at("events.jsonl"), at("transcript.jsonl"), at("cards.jsonl")) || at("call.json");
}

/** Marks the newest calls that never ended as ended at their last written row, and as cut off. `running`: a call to leave alone. Returns the ids; never throws. */
function closeUnfinished(callsDir, running = "", now = Date.now()) {
  const closed = [];
  let ids = [];
  try {
    ids = fs.readdirSync(callsDir).filter((n) => ID.test(n) && n !== running);
  } catch {
    return closed;
  }
  for (const id of ids.sort().slice(-NEWEST)) {
    const dir = path.join(callsDir, id),
      file = path.join(dir, "call.json");
    try {
      const meta = JSON.parse(fs.readFileSync(file, "utf8"));
      const last = lastWrite(dir);
      if (!meta || typeof meta !== "object" || meta.endedAt || now - last < QUIET_MS) continue;
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ ...meta, endedAt: new Date(last).toISOString(), crashed: true, phase: "ended" }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
      closed.push(id);
    } catch {
      /* no call.json, a broken one or a full disk: the folder stays as it is */
    }
  }
  return closed;
}

module.exports = { closeUnfinished, QUIET_MS };
