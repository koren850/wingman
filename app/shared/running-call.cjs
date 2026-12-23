"use strict";
// The running-call.json file in the data folder: how a reopened app finds a call that outlived the app before it (that app crashed or was killed).
//   the app       writes it when it starts a call (tray/controller.cjs) and removes it when the call's process has ended
//   src/call.ts   touches it every BEAT_MS while the call runs, and adds the id of the call when the engine has told it
//   a new app     asks for the stop through it (askStop). Not with a signal: Electron ends a packaged process on SIGINT before the call is saved.
//                 It reads the file once at start. A file that nobody touched lately is old (the computer was restarted), and its process number may belong to
//                 another program by now: it counts for nothing.
// It holds process and call ids only, nothing of what was said.
const fs = require("node:fs");
const path = require("node:path");

const FILE = "running-call.json";
/** How often a running call touches the file. */
const BEAT_MS = 2000;
/** A file older than this has no call behind it. */
const FRESH_MS = 10_000;

const fileIn = (dataDir) => path.join(dataDir, FILE);

/** Is anything of the process group (or, on Windows, the process) still there? A process of another user is not ours. */
function alive(leader, kill = process.kill) {
  for (const pid of [-leader, leader])
    try {
      kill(pid, 0);
      return true;
    } catch {
      /* no such group: Windows has none, so the process itself is asked */
    }
  return false;
}

function parse(file) {
  try {
    const r = JSON.parse(fs.readFileSync(file, "utf8"));
    const leader = Number(r.leader);
    if (!Number.isInteger(leader) || leader < 2) return null;
    return {
      leader,
      startedAt: Number(r.startedAt) || 0,
      id: typeof r.id === "string" && /^[0-9A-Za-z]{10,40}$/.test(r.id) ? r.id : "",
      practice: r.practice === true,
      ...(r.stop === true ? { stop: true } : {}),
    };
  } catch {
    return null;
  }
}

/** Throws when the file cannot be written: the caller logs it. */
function write(file, row) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(row) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Removes the file, if it is about this call (a newer call may have written its own). */
function clear(file, leader) {
  const r = parse(file);
  if (r && r.leader === leader) fs.rmSync(file, { force: true });
}

/** The call that still runs without its app: { leader, startedAt, id, practice }, or null. */
function find(file, now = Date.now(), kill = process.kill) {
  const r = parse(file);
  if (!r) return null;
  try {
    if (Math.abs(now - fs.statSync(file).mtimeMs) > FRESH_MS) return null;
  } catch {
    return null;
  }
  return alive(r.leader, kill) ? r : null;
}

/** Asks the call to stop and save. The call sees it at its next beat. Throws when the file cannot be written. */
function askStop(file, leader) {
  const r = parse(file);
  if (!r || r.leader !== leader) throw new Error("no record of this call");
  write(file, { ...r, stop: true });
}

/** One beat of the running call, true when a reopened app asked it to stop. `mine`: the process ids under which the app may have started it. A missing file is left alone: no app asked for it. */
function beat(file, mine, id = "") {
  try {
    const r = parse(file);
    if (!r || !mine.includes(r.leader)) return false;
    if (id && r.id !== id) write(file, { ...r, id });
    else fs.utimesSync(file, new Date(), new Date());
    return !!r.stop;
  } catch {
    return false; // the disk may be full: the call goes on
  }
}

module.exports = { FILE, BEAT_MS, FRESH_MS, fileIn, alive, write, clear, find, askStop, beat };
