// What a new version does once on an install that was already in use. <data>/.last-run.json records it.
// "In use" is decided at the first start of this code and kept: an old version wrote no marker, so data or a settings file stands for it.
const fs = require("node:fs");
const path = require("node:path");
const { hasUserData } = require("../shared/migrate.cjs");

const MARKER = ".last-run.json";

function readMarker(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, MARKER), "utf8"));
  } catch {
    return null;
  }
}
function writeMarker(dataDir, patch) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dataDir, MARKER), JSON.stringify({ ...readMarker(dataDir), ...patch }) + "\n", { mode: 0o600 });
}
/** The marker, written on the first start: { used } says whether an earlier version had been used here. */
function startMarker(dataDir, settingsFile) {
  const m = readMarker(dataDir);
  if (m) return m;
  const used = fs.existsSync(settingsFile) || hasUserData(dataDir);
  try {
    writeMarker(dataDir, { used });
  } catch {
    /* read-only: nothing is remembered */
  }
  return { used };
}
/**
 * An install that showed Hebrew under ui.language=auto keeps Hebrew: "he" is written once. A new install follows the system.
 * o: { dataDir, read(): Promise of the settings state, write(key, value): Promise }. Unreadable settings: tried again at the next start.
 */
async function keepHebrew(o) {
  const m = readMarker(o.dataDir);
  if (!m || !m.used || m.languageKept) return;
  const r = await o.read();
  if (!r || !r.ok || !r.values) return;
  if (r.values["ui.language"] === "auto" && r.values["stt.language"] !== "en") {
    const w = await o.write("ui.language", "he");
    if (!w || !w.ok) return;
  }
  writeMarker(o.dataDir, { languageKept: true });
}

module.exports = { MARKER, readMarker, writeMarker, startMarker, keepHebrew };
