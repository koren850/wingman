// The ONE place that decides where Wingman keeps the user's own data (calls, prepared meetings, background files).
// Used by the engine (src/env.ts), the menu-bar app, the window, the answer window, the CLI and the scripts.
//   default            macOS    ~/Library/Application Support/Wingman/   (folders 700, files 600)
//                      Windows  %APPDATA%\Wingman      Linux  $XDG_DATA_HOME/wingman or ~/.local/share/wingman
//   WINGMAN_DATA_DIR   replaces that folder (tests, QA, a second profile)
//   WINGMAN_CALLS_DIR  replaces only the calls folder;  WINGMAN_BRIEFS_DIR only the prepared-meetings folder
// Layout inside the data folder:  calls/  briefs/ (briefs/plans/<id>/) (same shape as the old <app>/calls and
// <app>/data/private in the repo folder). Settings, keys, profile and pack stay in ~/.config/wingman. app/data/ is for shipped data only.
const os = require("node:os");
const path = require("node:path");

const APP_DIR = path.join(__dirname, "..");

/** The default data folder for a platform (no override). `platform` is injectable so every branch is unit-tested on any machine. */
function defaultDataDir(env = process.env, home = os.homedir(), platform = process.platform) {
  if (platform === "win32") {
    const p = path.win32;
    return p.join(env.APPDATA && env.APPDATA.trim() ? env.APPDATA.trim() : p.join(home, "AppData", "Roaming"), "Wingman");
  }
  if (platform === "darwin") return path.posix.join(home, "Library", "Application Support", "Wingman");
  const x = env.XDG_DATA_HOME && path.posix.isAbsolute(env.XDG_DATA_HOME.trim()) ? env.XDG_DATA_HOME.trim() : path.posix.join(home, ".local", "share");
  return path.posix.join(x, "wingman");
}

/** The data folder. `env`, `home` and `platform` are injectable for tests. */
function dataDir(env = process.env, home = os.homedir(), platform = process.platform) {
  const d = env.WINGMAN_DATA_DIR;
  return d && d.trim() ? path.resolve(d.trim()) : defaultDataDir(env, home, platform);
}
/** The path module that matches a platform's folder style (so a Linux path built on Windows keeps forward slashes). */
const pathFor = (platform) => (platform === "win32" ? path.win32 : path.posix);

function callsDir(env = process.env, home = os.homedir(), platform = process.platform) {
  const d = env.WINGMAN_CALLS_DIR;
  return d && d.trim() ? path.resolve(d.trim()) : pathFor(platform).join(dataDir(env, home, platform), "calls");
}
function briefsDir(env = process.env, home = os.homedir(), platform = process.platform) {
  const d = env.WINGMAN_BRIEFS_DIR;
  return d && d.trim() ? path.resolve(d.trim()) : pathFor(platform).join(dataDir(env, home, platform), "briefs");
}
/** Where a downloaded new version waits for the click: a cache folder, so backups leave it out and the system may empty it. */
function updatesDir(env = process.env, home = os.homedir(), platform = process.platform) {
  const p = pathFor(platform);
  if (env.WINGMAN_DATA_DIR && env.WINGMAN_DATA_DIR.trim()) return path.join(dataDir(env, home, platform), "updates");
  if (platform === "darwin") return p.join(home, "Library", "Caches", "com.wingman.app", "updates");
  if (platform === "win32") return p.join(env.LOCALAPPDATA || p.join(home, "AppData", "Local"), "wingman-updates");
  return p.join(defaultDataDir(env, home, platform), "updates");
}
const attachDir = (env = process.env, home = os.homedir()) => path.join(briefsDir(env, home), "attachments");

/** The old in-repo locations (before the move to the data folder) inside one app folder. Only the one-time migration reads them. */
function legacyDirs(appDir = APP_DIR) {
  return { calls: path.join(appDir, "calls"), private: path.join(appDir, "data", "private") };
}

/** Every folder that may still hold old in-repo data (the app folder itself). */
function legacyCandidates(appDir = APP_DIR) {
  return [legacyDirs(appDir)];
}

/** True when the environment redirects the user data (tests, QA): then nothing is migrated from the repo folder. */
const isRedirected = (env = process.env) => !!(env.WINGMAN_DATA_DIR || env.WINGMAN_CALLS_DIR || env.WINGMAN_BRIEFS_DIR);

module.exports = {
  APP_DIR,
  dataDir,
  defaultDataDir,
  callsDir,
  briefsDir,
  updatesDir,
  attachDir,
  legacyDirs,
  legacyCandidates,
  isRedirected,
};
