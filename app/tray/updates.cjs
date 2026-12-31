"use strict";
// Updates: asks GitHub for the newest published release and downloads it in the background; a click checks it, installs it and restarts Wingman.
//   check()    one request to api.github.com, only when the setting updates.check is on. Nothing about the user or the calls is in it.
//   tick()     check(), then the download of what it found, never during a call: one that starts stops the download. The file waits in d.cacheDir.
//   install()  only after a click. The file must have the size and the SHA-256 that GitHub lists for it. On a Mac the new app must also be Wingman, of that
//              version, with an intact signature (and from the same developer when this copy has one), pass its own install check (which starts its menu-bar
//              app once, hidden) and read the user's settings and profile, before anything is touched.
// The builds are not signed by a known developer yet, so electron-updater cannot be used on a Mac (it needs a signature). What the checks prove is that the
// file is the one on the project's release page. They cannot prove who put it there.
// The running app is never changed: a small script waits until it has ended, swaps the two apps, and puts the old one back if that fails, or if the new one does not start.
// Everything with an effect comes in through `d`, so the tests run on any system without a network.
const path = require("node:path");
const { createHash, randomBytes } = require("node:crypto");

const REPO = "koren850/wingman";
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const CHECK_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 20 * 60_000;
const MAX_BYTES = 1024 * 1024 * 1024;
/** The new app takes about 2.2 times the size of its download, beside the old one. */
const ROOM = 2.5;
const CHECK_WAIT_MS = 2 * 60_000;
const STUCK_MS = 65_000;
/** Opening the window asks again only after this long. */
const RECHECK_MS = 60 * 60_000;
/** The timer looks this often if there is something to do (a download that a call stopped), and asks GitHub again after TIMER_CHECK_MS. */
const TICK_MS = 30 * 60_000;
const TIMER_CHECK_MS = 4 * 60 * 60_000;
/** A background download that failed is not tried again before this. */
const RETRY_MS = 4 * 60 * 60_000;
/** In d.cacheDir: the version an install was started for, and why the swap script put the old app back ("place" or "start"). */
const PENDING = "pending.json";
const REASON = "reason";

const parse = (v) => {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v));
  return m ? m.slice(1).map(Number) : null;
};
/** Is version `a` newer than `b`? Only plain x.y.z versions: a preview tag (v1.0.0-beta) is never offered. */
function newer(a, b) {
  const x = parse(a),
    y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** The file of a release for this system, by the names electron-builder.cjs gives them; "" where there is no build. */
function assetName(version, platform, arch) {
  if (platform === "darwin" && arch === "arm64") return `Wingman-${version}-arm64.dmg`;
  if (platform === "win32" && arch === "x64") return `Wingman-Setup-${version}-x64.exe`;
  return "";
}
/** GitHub's answer -> what to offer, or null: a published release, newer than this app, with a finished and hashed file for this system at the expected address. */
function pickRelease(r, o) {
  if (!r || typeof r !== "object" || r.draft || r.prerelease || !newer(r.tag_name, o.current)) return null;
  const version = String(r.tag_name).replace(/^v/, "");
  const name = assetName(version, o.platform, o.arch);
  const a = name && Array.isArray(r.assets) ? r.assets.find((x) => x && x.name === name) : null;
  if (!a || a.state !== "uploaded") return null; // the tag is out but the build is not there yet: offered at a later check
  const sha = /^sha256:([0-9a-f]{64})$/.exec(String(a.digest));
  const url = `https://github.com/${REPO}/releases/download/${r.tag_name}/${name}`;
  if (!sha || a.browser_download_url !== url || !(a.size > 0 && a.size <= MAX_BYTES)) return null;
  return { version, name, url, size: a.size, sha256: sha[1], page: `https://github.com/${REPO}/releases/tag/${r.tag_name}` };
}
/** The .app a Mac program runs from, or "" when it cannot be replaced in place: a copy run from the disk image or from the read-only place macOS uses for new downloads. */
function macBundle(execPath) {
  const m = /^(\/.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(String(execPath));
  return m && !m[1].startsWith("/Volumes/") && !m[1].includes("/AppTranslocation/") ? m[1] : "";
}

/** What the new app's smoke report says about the user's own files (shared/smoke.cjs), or null. */
function userFilesOf(stdout) {
  const m = /^WINGMAN-SMOKE (\{.*\})$/m.exec(String(stdout || ""));
  try {
    return (m && JSON.parse(m[1]).userFiles) || null;
  } catch {
    return null;
  }
}

// $1 pid of the running app, $2 new app, $3 installed app, $4 place for the old app while it is swapped, $5 file for the reason when the old app stays
const SWAP = `
n=0
while kill -0 "$1" 2>/dev/null; do
  n=$((n+1)); if [ "$n" -gt 300 ]; then rm -rf "$2"; exit 1; fi
  sleep 0.2
done
rm -rf "$4"
rm -f "$4.ok"
moved=
if mv "$3" "$4"; then
  if mv "$2" "$3"; then moved=1; else mv "$4" "$3"; fi
fi
rm -rf "$2"
[ -n "$moved" ] || [ -z "$5" ] || echo place > "$5"
open "$3"
[ -n "$moved" ] || exit 0
# The old app is deleted only after the new one said that it started (confirmStart). When it did not, and it does not run, the old one comes back.
n=0
while [ ! -e "$4.ok" ] && [ "$n" -lt "\${WINGMAN_SWAP_WAIT:-300}" ]; do n=$((n+1)); sleep 0.2; done
if [ -e "$4.ok" ]; then rm -rf "$4" "$4.ok"; exit 0; fi
# pgrep reads a pattern: the characters of the path that mean something in one, such as ( ) + $, are taken as they are.
here=$(printf '%s' "$3" | sed 's/[][\\\\.*^$(){}?+|]/\\\\&/g')
# An app started from Finder has no language setting, and pgrep may then not know a path with Hebrew or accents. Finding it in any of these is enough.
for l in en_US.UTF-8 C.UTF-8 C; do LC_ALL=$l pgrep -f "$here/Contents/MacOS/" >/dev/null 2>&1 && exit 0; done
[ -z "$5" ] || echo start > "$5"
mv "$3" "$2" && mv "$4" "$3" && rm -rf "$2" && open "$3"
`;

/** The new app runs: tells the waiting swap script (a file next to the old app), and removes what an earlier update could not. Mac only. */
function confirmStart(o) {
  const mine = o.platform === "darwin" ? macBundle(o.execPath) : "";
  if (!mine) return;
  const dir = path.posix.dirname(mine);
  let all = [];
  try {
    all = o.fs.readdirSync(dir);
  } catch {
    return;
  }
  // A new version that was downloaded and never installed (Wingman was quit first) is a whole second copy of the app. One made in the last hour may still be
  // in use: another user of this Mac may be updating.
  for (const n of all.filter((x) => /^\.Wingman-\d+\.\d+\.\d+-[0-9a-f]{8}\.app$/.test(x))) {
    const unused = path.posix.join(dir, n);
    const t = (o.setTimeout || setTimeout)(() => {
      try {
        if (Date.now() - o.fs.statSync(unused).ctimeMs > 60 * 60_000) o.fs.rmSync(unused, { recursive: true, force: true });
      } catch (e) {
        o.log(`update: could not remove an old download: ${short(e)}`);
      }
    }, 90_000);
    if (t && t.unref) t.unref();
  }
  for (const n of all.filter((x) => /^\.Wingman-\d+\.\d+\.\d+-[0-9a-f]{8}\.app\.old$/.test(x))) {
    const old = path.posix.join(dir, n);
    try {
      o.fs.writeFileSync(`${old}.ok`, "", { mode: 0o600 });
    } catch (e) {
      o.log(`update: could not confirm the start: ${short(e)}`);
    }
    // The script normally does this. It may be gone (the computer was restarted).
    const t = (o.setTimeout || setTimeout)(() => {
      for (const f of [old, `${old}.ok`]) o.fs.rmSync(f, { recursive: true, force: true });
    }, 90_000);
    if (t && t.unref) t.unref();
  }
}

class Refused extends Error {
  /** @param {string} code download | space | verify | settings | place | start | install | busy */
  constructor(code, message, detail = "") {
    super(message);
    this.code = code;
    this.detail = detail; // settings: the key the new version rejects
  }
}

/**
 * d: { version, platform, arch, packaged, execPath, pid, tmpDir, cacheDir, fetch, fs, execFile(file, args, opts) -> Promise<{stdout, stderr}>, spawn, enabled() -> Promise<boolean>,
 *      readable?() -> Promise<boolean> (this version reads the user's files), busy() -> boolean (a call or a check runs), inCall?() -> boolean (only a call; it stops the background work), quit(), openPage(url), onChange(), log(line), now() }
 */
function createUpdater(d) {
  const fs = d.fs;
  const now = d.now || Date.now;
  const inCall = d.inCall || d.busy;
  /** @type {ReturnType<typeof pickRelease>} what pickRelease found */
  let offer = null;
  let phase = "none"; // none | available | downloading | ready | installing | failed
  let percent = 0;
  let error = "";
  let detail = "";
  /** @type {number} */
  let lastCheck = -Infinity;
  /** @type {Promise<void> | null} */
  let checking = null;
  /** @type {{ file?: string, app?: string } | null} the file on Windows, the app on a Mac: downloaded and checked, waiting for the restart */
  let prepared = null;
  /** The version whose file is in the cache folder, whole and with the right hash. */
  let fetched = "";
  let clicked = false; // the user waits for the download: it shows its progress and a call does not stop it
  /** @type {{ version: string, done: Promise<string> } | null} the one download that runs */
  let getting = null;
  let retryAt = -Infinity;
  /** The install that an earlier run of the app started and that did not work out: { version, error }. */
  let earlier = lastTry();
  if (earlier) {
    phase = "failed";
    error = earlier.error;
  }
  const bundle = d.platform === "darwin" ? macBundle(d.execPath) : "";
  const writable = (dir) => {
    try {
      fs.accessSync(dir, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  };
  /** Can a click install it? A copy built from source, or one in a place this user cannot write to, gets the release page. */
  const canInstall = () => !!d.packaged && (d.platform === "win32" || (!!bundle && writable(path.posix.dirname(bundle))));
  const set = (p, /** @type {{ percent?: number, error?: string, detail?: string }} */ more = {}) => {
    phase = p;
    if (more.percent !== undefined) percent = more.percent;
    error = more.error || "";
    detail = more.detail || "";
    d.onChange();
  };
  const state = () => ({
    phase,
    version: offer ? offer.version : earlier ? earlier.version : "",
    percent,
    error,
    detail,
    fetched: !!offer && fetched === offer.version, // the click installs at once
    canInstall: canInstall(),
  });

  /** Did an install that an earlier run started end with this same old version? Then the user must hear why. */
  function lastTry() {
    const read = (f) => {
      try {
        return fs.readFileSync(path.join(d.cacheDir, f), "utf8").trim();
      } catch {
        return "";
      }
    };
    const pending = read(PENDING);
    if (!pending) return null;
    let version = "";
    try {
      version = String(JSON.parse(pending).version);
    } catch {
      /* a broken file says nothing */
    }
    if (version === d.version) return null; // it worked: settled() cleans up once this version has run for a while
    const why = read(REASON);
    forget();
    if (!newer(version, d.version)) return null;
    d.log(`update to ${version} did not happen: ${why || "no reason given"}`);
    return { version, error: why === "place" || why === "start" ? why : "install" };
  }
  function forget() {
    for (const f of [PENDING, REASON]) fs.rmSync(path.join(d.cacheDir, f), { force: true });
  }
  /** This version runs well (called a few seconds after the start): the file it came from is not needed any more. */
  function settled() {
    try {
      const mine = assetName(d.version, d.platform, d.arch);
      forget();
      if (mine) fs.rmSync(path.join(d.cacheDir, mine), { force: true });
    } catch (e) {
      d.log(`update: could not clean up: ${short(e)}`);
    }
  }

  async function ask() {
    if (!(await d.enabled())) return;
    lastCheck = now();
    const r = await d.fetch(API, {
      headers: { accept: "application/vnd.github+json", "user-agent": "Wingman" },
      credentials: "omit",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (r.status === 404) return; // nothing published yet
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const found = pickRelease(await r.json(), { current: d.version, platform: d.platform, arch: d.arch });
    if (phase !== "none" && phase !== "available" && phase !== "failed") return; // a click came in between
    if (earlier) {
      const same = !!found && found.version === earlier.version;
      const why = earlier.error;
      offer = found;
      earlier = null;
      return set(same ? "failed" : found ? "available" : "none", { error: same ? why : "" });
    }
    if ((found && found.version) === (offer && offer.version) && phase !== "none") return;
    offer = found;
    set(found ? "available" : "none");
  }
  /** Looks for a newer version. Never throws and never bothers the user: no network simply means no button. */
  function check(every = RECHECK_MS) {
    if (checking) return checking;
    if (inCall() || now() - lastCheck < every || phase === "downloading" || phase === "ready" || phase === "installing") return Promise.resolve();
    checking = ask()
      .catch((e) => d.log(`update check: ${short(e)}`))
      .finally(() => {
        checking = null;
      });
    return checking;
  }

  /** The background work: look for a new version, then fetch it. Never throws, and never bothers the user before the file is there. */
  async function tick(every = RECHECK_MS) {
    await check(every);
    if (!offer || phase !== "available" || fetched === offer.version || getting || !canInstall() || inCall() || now() < retryAt) return;
    try {
      if (!(await d.enabled())) return;
      await obtain(offer);
      d.onChange();
    } catch (e) {
      if (!(e instanceof Refused && e.code === "busy")) retryAt = now() + RETRY_MS;
      d.log(`update: background download stopped: ${short(e)}`);
    }
  }
  /** Says so before a disk gets full: `ditto` reports success for a copy that did not fit, and the user would read that the file is wrong. */
  async function needRoom(dir, bytes) {
    const s = await fs.promises.statfs(dir).catch(() => null); // not known: go on
    if (s && s.bavail * s.bsize < bytes)
      throw new Refused("space", `${dir} has ${Math.round((s.bavail * s.bsize) / 1e6)} MB free, ${Math.round(bytes / 1e6)} needed`);
  }
  /** The checked file of an offer: the one already in the cache folder, else a download. One at a time. */
  async function obtain(/** @type {NonNullable<typeof offer>} */ o) {
    while (getting && getting.version !== o.version) await getting.done.catch(() => {});
    if (!getting) {
      const mine = { version: o.version, done: (async () => ((await kept(o)) ? path.join(d.cacheDir, o.name) : download(o)))() };
      getting = mine;
      mine.done
        .then(() => (fetched = o.version))
        .catch(() => {})
        .finally(() => {
          if (getting === mine) getting = null;
        });
    }
    return getting.done;
  }
  /** Is the file of this offer here from before, with the right hash? */
  async function kept(o) {
    const file = path.join(d.cacheDir, o.name);
    try {
      if (fs.statSync(file).size !== o.size) return false;
      const hash = createHash("sha256");
      for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
      return hash.digest("hex") === o.sha256;
    } catch {
      return false;
    }
  }
  /** Downloads into the cache folder, which then holds only this file. The hash is taken from the bytes as they are written. */
  async function download(o) {
    fs.mkdirSync(d.cacheDir, { recursive: true, mode: 0o700 });
    for (const f of fs.readdirSync(d.cacheDir).filter((x) => /^Wingman-.*\.(dmg|exe)(\.part)?$/.test(x))) fs.rmSync(path.join(d.cacheDir, f), { force: true });
    await needRoom(d.cacheDir, o.size);
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]);
    const r = await d.fetch(o.url, { credentials: "omit", signal }).catch((e) => {
      throw new Refused("download", short(e));
    });
    if (!r.ok || !r.body) throw new Refused("download", `GitHub answered ${r.status}`);
    const file = path.join(d.cacheDir, o.name);
    const part = `${file}.part`;
    const out = await fs.promises.open(part, "wx", 0o600);
    const hash = createHash("sha256");
    let got = 0;
    let whole = false;
    try {
      for await (const chunk of r.body) {
        if (!clicked && inCall()) throw new Refused("busy", "a call started");
        got += chunk.length;
        if (got > o.size) throw new Refused("verify", "the file is larger than the release says");
        hash.update(chunk);
        await out.writeFile(chunk);
        const p = Math.floor((100 * got) / o.size);
        if (p === percent) continue;
        percent = p;
        if (clicked) set("downloading", { percent: p });
      }
      if (got !== o.size || hash.digest("hex") !== o.sha256) throw new Refused("verify", "the file is not the one the release lists");
      whole = true;
    } catch (e) {
      stop.abort();
      throw e instanceof Refused ? e : new Refused(e && e.code === "ENOSPC" ? "space" : "download", short(e));
    } finally {
      await out.close();
      if (!whole) fs.rmSync(part, { force: true });
    }
    fs.renameSync(part, file);
    return file;
  }

  /** Mac: takes the app out of the disk image, next to the installed one (so the swap is a rename), and checks it there. */
  async function unpackMac(offer, file, dir) {
    const mnt = path.join(dir, "image");
    const next = path.posix.join(path.posix.dirname(bundle), `.Wingman-${offer.version}-${randomBytes(4).toString("hex")}.app`);
    const run = (cmd, args, timeout = 120_000) => d.execFile(cmd, args, { timeout });
    try {
      fs.mkdirSync(mnt, { mode: 0o700 });
      await run("/usr/bin/hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mnt, file]);
      try {
        await run("/usr/bin/ditto", [path.join(mnt, "Wingman.app"), next]);
      } finally {
        await run("/usr/bin/hdiutil", ["detach", mnt, "-force"]).catch((e) => d.log(`update: could not close the disk image: ${short(e)}`));
      }
      const plist = async (key) =>
        String((await run("/usr/libexec/PlistBuddy", ["-c", `Print :${key}`, path.join(next, "Contents", "Info.plist")])).stdout).trim();
      if ((await plist("CFBundleIdentifier")) !== "com.wingman.app" || (await plist("CFBundleShortVersionString")) !== offer.version)
        throw new Refused("verify", "the disk image holds another app or version");
      await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", next]);
      const team = async (app) => /^TeamIdentifier=([A-Z0-9]+)$/m.exec(String((await run("/usr/bin/codesign", ["-dv", app])).stderr))?.[1] || "";
      const mine = await team(bundle);
      if (mine && (await team(next)) !== mine) throw new Refused("verify", "the new version is signed by somebody else");
      // Signed with our own certificate (no team): the new app must meet the same requirement, which names that certificate. An ad hoc copy has only its hash.
      const own = /^designated => (.*\bcertificate leaf = H"[0-9a-f]{40}".*)$/m.exec(
        String((await run("/usr/bin/codesign", ["-d", "-r-", bundle])).stdout),
      )?.[1];
      if (own)
        await run("/usr/bin/codesign", ["--verify", `-R=${own}`, next]).catch(() => {
          throw new Refused("verify", "the new version is signed by somebody else");
        });
      const readable = d.readable ? await d.readable() : false;
      const smoke = await run(path.join(next, "Contents", "MacOS", "Wingman"), ["--wingman-smoke", ...(readable ? ["--wingman-user-files"] : [])], 90_000);
      const bad = readable && userFilesOf(smoke.stdout);
      if (bad) throw new Refused("settings", `the new version cannot read the ${bad.file} file (${bad.key})`, bad.key || bad.file);
      return next;
    } catch (e) {
      fs.rmSync(next, { recursive: true, force: true });
      throw e instanceof Refused ? e : new Refused("verify", short(e));
    }
  }

  async function restart(prepared) {
    // A readiness check ends by itself within seconds: the click waits for it.
    const end = Date.now() + CHECK_WAIT_MS;
    while (d.busy() && !inCall() && Date.now() < end) await new Promise((r) => setTimeout(r, 250));
    if (d.busy()) return set("ready"); // a call began during the download: the button installs it afterwards
    set("installing");
    const opts = { detached: true, stdio: "ignore" };
    try {
      // The next start reads it: the same old version then means that the install did not work.
      forget();
      fs.writeFileSync(path.join(d.cacheDir, PENDING), JSON.stringify({ version: offer ? offer.version : "" }), { mode: 0o600 });
    } catch (e) {
      d.log(`update: could not note the install: ${short(e)}`);
    }
    const child =
      d.platform === "darwin"
        ? d.spawn("/bin/sh", ["-c", SWAP, "wingman-update", String(d.pid), prepared.app, bundle, `${prepared.app}.old`, path.join(d.cacheDir, REASON)], opts)
        : d.spawn(prepared.file, ["--updated", "/S", "--force-run"], opts); // the installer closes what is left of the app, installs silently and starts it
    // An error (the file is blocked, say) arrives as an event; the app must still be here to say so.
    child.once("error", (e) => fail(new Refused("install", short(e))));
    child.once("spawn", () => {
      child.unref();
      d.quit();
      // Something can hold the quit back. The script gives up after a minute and leaves everything as it was; so does the button.
      setTimeout(() => phase === "installing" && fail(new Refused("install", "Wingman did not close")), STUCK_MS).unref();
    });
  }
  function fail(e) {
    d.log(`update to ${offer ? offer.version : "?"} failed: ${short(e)}`);
    prepared = null;
    try {
      forget();
    } catch {
      /* read again, and forgotten, at the next start */
    }
    set("failed", { error: e instanceof Refused ? e.code : "install", detail: e instanceof Refused ? e.detail : "" });
  }

  /** The click. Resolves when the restart has begun, when the release page was opened, or when it failed (see state().error). */
  async function install() {
    if (inCall() || clicked) return;
    if (!offer && earlier) {
      // An install from an earlier run failed, and GitHub was not asked yet.
      await ask().catch((e) => d.log(`update check: ${short(e)}`));
      if (!offer && earlier) return set("failed", { error: "download" });
    }
    if (!offer || phase === "downloading" || phase === "installing" || phase === "none") return;
    if (!canInstall()) return void d.openPage(offer.page);
    const o = offer;
    clicked = true;
    let dir = "";
    try {
      if (phase === "ready" && prepared) {
        set("installing");
        return await restart(prepared);
      }
      set(fetched === o.version ? "installing" : "downloading", { percent: getting ? percent : 0 });
      const file = await obtain(o);
      await needRoom(path.dirname(d.platform === "darwin" ? bundle : d.execPath), o.size * ROOM);
      set("installing");
      if (d.platform === "darwin") {
        dir = fs.mkdtempSync(path.join(d.tmpDir, "wingman-update-"));
        prepared = { app: await unpackMac(o, file, dir) };
      } else prepared = { file };
      await restart(prepared);
    } catch (e) {
      fetched = ""; // looked at again before the next try
      fail(e);
    } finally {
      clicked = false;
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return { check, tick, install, state, settled };
}
const short = (e) =>
  String((e && e.message) || e)
    .replace(/\s+/g, " ")
    .slice(0, 300);

module.exports = { createUpdater, confirmStart, pickRelease, newer, assetName, macBundle, SWAP, API, RECHECK_MS, TICK_MS, TIMER_CHECK_MS, RETRY_MS };
