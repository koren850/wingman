"use strict";
// The saved sound of a call: audio.opus and audio.json in the call folder. Written by src/recorder.ts; read, kept, exported and deleted from the window.
// Main idea: a recording always has an end date. It is deleted 30 days after the call unless the person pressed Keep, also when audio.json is lost.
const fs = require("node:fs");
const path = require("node:path");

const AUDIO_FILE = "audio.opus";
const AUDIO_INFO = "audio.json";
const KEEP_DAYS = 30; // the same number as TUNING.record.keepDays (a test compares them)
const ID = /^[0-9A-Za-z]{10,40}$/;

/** What is known about the recording in a call folder, or null when there is none: { seconds (0 = unknown), bytes, keep, deleteAfter }. */
function audioInfo(dir) {
  let st;
  try {
    st = fs.lstatSync(path.join(dir, AUDIO_FILE));
  } catch {
    return null;
  }
  if (!st.isFile() || !st.size) return null;
  let j = {};
  try {
    j = JSON.parse(fs.readFileSync(path.join(dir, AUDIO_INFO), "utf8")) || {};
  } catch {
    /* no or broken audio.json: the file's own date counts */
  }
  const after = Number(j.deleteAfter);
  return {
    seconds: Number(j.seconds) > 0 ? Number(j.seconds) : 0,
    bytes: st.size,
    keep: j.keep === true,
    ...(j.oneSide === true ? { oneSide: true } : {}), // one microphone heard both: there are no two sides to choose from
    deleteAfter: after > 0 ? after : Math.round(st.mtimeMs) + KEEP_DAYS * 86_400_000,
  };
}

/** Keep on: never deleted by itself. Keep off: the old date counts again, but at least a day is left to change one's mind. Returns the new info. */
function setKeep(dir, keep, now = Date.now()) {
  const info = audioInfo(dir);
  if (!info) throw new Error("no recording");
  const file = path.join(dir, AUDIO_INFO);
  let old = {};
  try {
    old = JSON.parse(fs.readFileSync(file, "utf8")) || {};
  } catch {
    /* written new */
  }
  const tmp = `${file}.${process.pid}.tmp`;
  const deleteAfter = keep ? info.deleteAfter : Math.max(info.deleteAfter, now + 86_400_000);
  fs.writeFileSync(tmp, JSON.stringify({ ...old, keep: !!keep, deleteAfter }) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
  return audioInfo(dir);
}

/** Deletes the recording of a call and nothing else. Throws when it is still there afterwards. */
function deleteAudio(dir) {
  for (const f of [AUDIO_FILE, AUDIO_INFO]) fs.rmSync(path.join(dir, f), { force: true, maxRetries: 3, retryDelay: 50 });
}

/** Deletes every recording past its date that is not kept. Returns the ids. A folder that cannot be read or deleted is tried again next time. */
function sweepAudio(callsDir, now = Date.now()) {
  const done = [];
  let names = [];
  try {
    names = fs.readdirSync(callsDir);
  } catch {
    return done;
  }
  for (const id of names) {
    if (id === "latest" || !ID.test(id)) continue;
    const dir = path.join(callsDir, id);
    try {
      if (fs.lstatSync(dir).isSymbolicLink()) continue;
      const a = audioInfo(dir);
      if (!a || a.keep || a.deleteAfter > now) continue;
      deleteAudio(dir);
      done.push(id);
    } catch {
      /* next time */
    }
  }
  return done;
}

module.exports = { AUDIO_FILE, AUDIO_INFO, KEEP_DAYS, audioInfo, setKeep, deleteAudio, sweepAudio };
