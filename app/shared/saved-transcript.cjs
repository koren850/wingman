"use strict";
// Which transcript of a saved call is used: the one written during the call, or the one corrected from the saved sound (src/correct.ts).
// Main idea: transcript.jsonl is never changed. The correction is a second, complete file with the same rows, and correction.json holds the person's choice
// ("use"), so going back to the original costs nothing and loses nothing. Every reader of a saved transcript asks transcriptFile().
const fs = require("node:fs");
const path = require("node:path");

const ORIGINAL = "transcript.jsonl";
const CORRECTED = "transcript.corrected.jsonl";
const CORRECTION_INFO = "correction.json";
/** ESTIMATE, USD per hour of sound and per side: recorded sound with Nova-3 multilingual (speaker labels included), and what word hints add. Deepgram's price page, December 2026. */
const USD_PER_SIDE_HOUR = { base: 0.312, keyterms: 0.078 };
/** Bytes per second of a recording, for a file whose length is not known (the app stopped early). */
const BYTES_PER_SECOND = 8200;

/** The correction of a call: { at, use, usd, model }, or null when there is none. */
function correctionInfo(dir) {
  try {
    if (!fs.lstatSync(path.join(dir, CORRECTED)).isFile()) return null;
  } catch {
    return null;
  }
  let j = {};
  try {
    j = JSON.parse(fs.readFileSync(path.join(dir, CORRECTION_INFO), "utf8")) || {};
  } catch {
    /* lost or broken: the original is shown until the person chooses again */
  }
  return { at: Number(j.at) || 0, use: j.use === true, usd: Number(j.usd) || 0, model: typeof j.model === "string" ? j.model.slice(0, 60) : "" };
}

/** The file name of the transcript to read in a call folder. */
const transcriptFile = (dir) => (correctionInfo(dir)?.use ? CORRECTED : ORIGINAL);

/** The person's choice: the corrected text (true) or the original (false). Returns the new info. */
function useCorrection(dir, use) {
  if (!correctionInfo(dir)) throw new Error("no correction");
  const file = path.join(dir, CORRECTION_INFO);
  let old = {};
  try {
    old = JSON.parse(fs.readFileSync(file, "utf8")) || {};
  } catch {
    /* written new */
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, ...old, use: !!use }) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
  return correctionInfo(dir);
}

/** What a correction costs at most (with word hints), from audioInfo() of shared/call-audio.cjs. */
function estimateUsd(audio) {
  const seconds = audio.seconds || audio.bytes / BYTES_PER_SECOND;
  return usdFor(seconds, audio.oneSide ? 1 : 2, true);
}
const usdFor = (seconds, sides, keyterms) => (seconds / 3600) * sides * (USD_PER_SIDE_HOUR.base + (keyterms ? USD_PER_SIDE_HOUR.keyterms : 0));

module.exports = { ORIGINAL, CORRECTED, CORRECTION_INFO, correctionInfo, transcriptFile, useCorrection, estimateUsd, usdFor };
