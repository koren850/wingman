// A real update, end to end, on a GitHub runner: real packaged apps, the real installer or swap, the real window. Only GitHub is pretend: this script
// answers for api.github.com and github.com on this computer (hosts file, own certificate). NEVER run it on a computer that somebody uses: it changes the
// hosts file and the trusted certificates, replaces /Applications/Wingman.app and writes user data. Started by ci.yml ("Run workflow", os = update).
//   node run.mjs --a <installer of this version> --b <installer of 99.0.0> --old <published installer> --out <folder for pictures and logs>
// The installed old app gets a few lines at the end of its main.cjs (the driver): they write its state to a file and run what this script asks, so that a
// step can press the real button in the real page. The new version is never changed, except in the scenarios about a broken one.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.GITHUB_ACTIONS) throw new Error("only on a GitHub runner: it changes the hosts file and replaces the installed Wingman");
const arg = (n) => process.argv[process.argv.indexOf(`--${n}`) + 1];
const MAC = process.platform === "darwin";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..", "..", "..");
const OUT = path.resolve(arg("out"));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "wm-e2e-"));
const HOME = os.homedir();
const NEW = "99.0.0";
const APP = MAC ? "/Applications/Wingman.app" : path.join(process.env.LOCALAPPDATA, "Programs", "Wingman");
const CODE = MAC ? path.join(APP, "Contents", "Resources", "app") : path.join(APP, "resources", "app");
const DATA = MAC ? path.join(HOME, "Library", "Application Support", "Wingman") : path.join(process.env.APPDATA, "Wingman");
const CONFIG = path.join(HOME, ".config", "wingman");
const CACHE = MAC ? path.join(HOME, "Library", "Caches", "com.wingman.app", "updates") : path.join(process.env.LOCALAPPDATA, "wingman-updates");
const FILE = MAC ? `Wingman-${NEW}-arm64.dmg` : `Wingman-Setup-${NEW}-x64.exe`;
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sh = (cmd, args, o = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...o });
const quiet = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore" });
const rm = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
async function until(what, f, seconds = 60) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    let v;
    try {
      v = await f();
    } catch {
      v = null;
    }
    if (v) return v;
    if (Date.now() > end) throw new Error(`waited ${seconds} s for: ${what}`);
    await sleep(300);
  }
}
const eq = (a, b, why) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${why}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
};

/* ---------- the pretend GitHub ---------- */
const gh = { file: "", sha: "", size: 0, mode: "ok", asks: 0, downloads: 0 };
function offer(file, o = {}) {
  const b = fs.readFileSync(file);
  Object.assign(gh, { file, size: b.length, sha: createHash("sha256").update(b).digest("hex"), mode: "ok", asks: 0, downloads: 0, ...o });
}
function serve() {
  const dir = path.join(TMP, "cert");
  fs.mkdirSync(dir);
  const [key, crt] = [path.join(dir, "k.pem"), path.join(dir, "c.pem")];
  fs.writeFileSync(
    path.join(dir, "c.cnf"),
    "[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=Wingman update test\n[e]\nbasicConstraints=critical,CA:true\nsubjectAltName=DNS:api.github.com,DNS:github.com\nextendedKeyUsage=serverAuth\n",
  );
  sh("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-config", path.join(dir, "c.cnf"), "-keyout", key, "-out", crt]);
  if (MAC) {
    quiet("sudo", ["security", "authorizationdb", "write", "com.apple.trust-settings.admin", "allow"]);
    sh("sudo", ["security", "add-trusted-cert", "-d", "-r", "trustRoot", "-k", "/Library/Keychains/System.keychain", crt]);
  } else sh("certutil", ["-addstore", "-f", "Root", crt]);
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(crt) }, async (q, s) => {
    if (q.headers.host === "api.github.com") {
      gh.asks++;
      const url = `https://github.com/koren850/wingman/releases/download/v${NEW}/${FILE}`;
      const asset = { name: FILE, state: "uploaded", size: gh.size, digest: `sha256:${gh.sha}`, browser_download_url: url };
      s.setHeader("content-type", "application/json");
      return s.end(JSON.stringify({ tag_name: `v${NEW}`, draft: false, prerelease: false, assets: [asset] }));
    }
    gh.downloads++;
    const { mode } = gh;
    s.setHeader("content-length", gh.size);
    s.setMaxListeners(0);
    const half = Math.floor(gh.size / 2);
    let sent = 0;
    for await (const chunk of fs.createReadStream(gh.file, { highWaterMark: 1 << 20 })) {
      if (mode === "cut" && sent > half) return void s.destroy();
      if (mode === "wrong" && sent === 0) chunk[1000] ^= 1;
      if (mode === "slow") await sleep(400);
      if (s.destroyed) return;
      sent += chunk.length;
      if (!s.write(chunk)) await new Promise((r) => (s.once("drain", r), s.once("close", r)));
    }
    s.end();
  });
  return new Promise((r) => server.listen(443, "0.0.0.0", () => r(server)));
}
const HOSTS = MAC ? "/etc/hosts" : "C:\\Windows\\System32\\drivers\\etc\\hosts";
const hostsBefore = fs.readFileSync(HOSTS, "utf8");
function hosts(text) {
  if (MAC) {
    sh("sudo", ["tee", HOSTS], { input: text, stdio: ["pipe", "ignore", "pipe"] });
    quiet("sudo", ["dscacheutil", "-flushcache"]);
    quiet("sudo", ["killall", "-HUP", "mDNSResponder"]);
  } else {
    fs.writeFileSync(HOSTS, text);
    quiet("ipconfig", ["/flushdns"]);
  }
}

/* ---------- the app ---------- */
const STATE = path.join(TMP, "state.json");
const CMD = path.join(TMP, "cmd.json");
const DRIVER = `
;(() => {
  const fs = require("node:fs"), { BrowserWindow } = require("electron");
  let last = 0, answer = null;
  const page = async (js) => { const w = BrowserWindow.getAllWindows().find((x) => /index\\.html/.test(x.webContents.getURL())); return w ? w.webContents.executeJavaScript(js, true) : null; };
  const t = setInterval(async () => {
    try {
      const c = JSON.parse(fs.readFileSync(${JSON.stringify(CMD)}, "utf8"));
      if (c.id > last) { last = c.id; answer = { id: c.id }; try { answer.value = c.page ? await page(c.page) : await eval(c.main); } catch (e) { answer.error = String(e); } }
    } catch {}
    try {
      const card = await page('(document.getElementById("update-cards") || {}).innerText || ""').catch(() => "");
      const s = { pid: process.pid, version: require("electron").app.getVersion(), up: updates && updates.state(), card, answer };
      fs.writeFileSync(${JSON.stringify(STATE)} + ".tmp", JSON.stringify(s)); fs.renameSync(${JSON.stringify(STATE)} + ".tmp", ${JSON.stringify(STATE)});
    } catch {}
  }, 300);
})();
`;
const state = () => JSON.parse(fs.readFileSync(STATE, "utf8"));
let cmdId = 0;
async function ask(c) {
  const id = ++cmdId;
  fs.writeFileSync(CMD, JSON.stringify({ id, ...c }));
  const a = await until(`an answer to ${JSON.stringify(c)}`, () => state().answer?.id === id && state().answer, 20);
  if (a.error) throw new Error(`${JSON.stringify(c)}: ${a.error}`);
  return a.value;
}
const click = (id) => ask({ page: `(() => { const b = document.getElementById(${JSON.stringify(id)}); if (!b) return "missing"; b.click(); return "clicked"; })()` });
const version = () => JSON.parse(fs.readFileSync(path.join(CODE, "package.json"), "utf8")).version;
/** Process ids of the main app (not its helpers and tools). */
function pids() {
  if (MAC) {
    const r = spawnSync("pgrep", ["-f", `^${APP}/Contents/MacOS/Wingman$`], { encoding: "utf8" });
    return r.stdout.trim().split("\n").filter(Boolean).map(Number);
  }
  const q = `Get-CimInstance Win32_Process -Filter "Name='Wingman.exe'" | Where-Object { $_.CommandLine -notmatch '--type=|--wingman-' } | ForEach-Object { $_.ProcessId }`;
  return sh("powershell", ["-NoProfile", "-Command", q]).trim().split(/\s+/).filter(Boolean).map(Number);
}
async function stop() {
  if (MAC) quiet("pkill", ["-f", `${APP}/Contents/`]);
  else quiet("taskkill", ["/F", "/T", "/IM", "Wingman.exe"]);
  await until("Wingman to end", () => pids().length === 0, 30);
  rm(STATE);
  rm(CMD);
}
function start() {
  if (MAC) sh("open", [APP]);
  else spawn(path.join(APP, "Wingman.exe"), [], { detached: true, stdio: "ignore" }).unref();
}
/** The .app inside a disk image, copied to a folder. */
function fromDmg(dmg, to) {
  const mnt = fs.mkdtempSync(path.join(TMP, "mnt-"));
  sh("hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mnt, dmg]);
  sh("ditto", [path.join(mnt, "Wingman.app"), to]);
  sh("hdiutil", ["detach", mnt, "-force"]);
}
const sign = (app, who = "-") => sh("codesign", ["--force", "--deep", "--sign", who, app]);
async function install(file, who) {
  await stop();
  if (MAC) {
    quiet("chflags", ["-R", "nouchg", APP]);
    for (const f of fs.readdirSync("/Applications").filter((x) => /^(\.Wingman-|Wingman\.app)/.test(x))) rm(path.join("/Applications", f));
    fromDmg(file, APP);
  } else {
    sh(file, ["/S"]);
    await until("the installer", () => fs.existsSync(path.join(CODE, "package.json")), 90);
    await stop();
  }
  rm(CACHE);
  fs.appendFileSync(path.join(CODE, "tray", "main.cjs"), DRIVER);
  if (MAC) sign(APP, who);
}
/** The new version with a fault (code at the start of a file) or with another signature, as a disk image. */
function variant(name, { file = "", code = "", who }) {
  const dir = path.join(TMP, name);
  fs.mkdirSync(dir);
  const app = path.join(dir, "Wingman.app");
  fromDmg(path.resolve(arg("b")), app);
  const f = path.join(app, "Contents", "Resources", "app", "tray", file);
  if (file) fs.writeFileSync(f, `${code}\n${fs.readFileSync(f, "utf8")}`);
  sign(app, who);
  const dmg = path.join(TMP, `${name}.dmg`);
  sh("hdiutil", ["create", "-srcfolder", dir, "-format", "UDZO", "-volname", "Wingman", dmg]);
  return dmg;
}

/* ---------- the user's own files ---------- */
function seed() {
  rm(DATA);
  rm(CONFIG);
  const old = path.join(REPO, "app", "data", "test", "upgrade-0.0.2");
  fs.mkdirSync(CONFIG, { recursive: true });
  fs.mkdirSync(DATA, { recursive: true });
  for (const d of ["calls", "briefs"]) fs.cpSync(path.join(old, d), path.join(DATA, d), { recursive: true });
  fs.copyFileSync(path.join(old, "profile.yaml"), path.join(CONFIG, "profile.yaml"));
  fs.writeFileSync(path.join(CONFIG, "settings.yaml"), "ui:\n  language: en\nupdates:\n  check: true\n");
  fs.writeFileSync(path.join(CONFIG, "keys.env"), `DEEPGRAM_API_KEY=${"0123456789abcdef".repeat(3).slice(0, 40)}\nANTHROPIC_API_KEY=sk-ant-api03-${"x".repeat(95)}\n`, { mode: 0o600 });
}
function userFiles() {
  const all = {};
  for (const root of [path.join(DATA, "calls", "01KBZ0000000000000000000AA"), path.join(DATA, "briefs"), CONFIG])
    for (const f of fs.readdirSync(root, { recursive: true }).sort()) {
      const p = path.join(root, f);
      if (fs.statSync(p).isFile() && !/\.(sock|lock|pid|tmp)$/.test(f)) all[p.replace(HOME, "~")] = createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 12);
    }
  return all;
}
/** What was there before is still there, byte for byte. New files are listed, not refused. */
function unchanged(before) {
  const after = userFiles();
  for (const [f, h] of Object.entries(before)) eq(after[f] ?? "gone", h, `the user's file ${f}`);
  const more = Object.keys(after).filter((f) => !(f in before));
  if (more.length) log("  new user files:", more.join(", "));
}
const cached = () => (fs.existsSync(CACHE) ? fs.readdirSync(CACHE).sort() : []);
const beside = () => (MAC ? fs.readdirSync("/Applications").filter((x) => x.startsWith(".Wingman-")) : []);
function picture(name) {
  const f = path.join(OUT, `${name}.png`);
  if (MAC) return void quiet("screencapture", ["-x", f]);
  const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')`;
  quiet("powershell", ["-NoProfile", "-Command", ps]);
}

/* ---------- steps that scenarios share ---------- */
const ready = () => until("the new version to be downloaded and offered", () => state().up?.fetched && /ready/.test(state().card) && state(), 90);
const stopped = () => until("the background download to stop", () => /background download stopped/.test(fs.readFileSync(path.join(DATA, "calls", "tray.log"), "utf8")), 60);
async function becomesNew(pid, seconds = 120) {
  const t0 = Date.now();
  await until(`version ${NEW} to be installed and running`, () => version() === NEW && pids().some((p) => p !== pid), seconds);
  log(`  the new version runs after ${Math.round((Date.now() - t0) / 1000)} s`);
}
async function cleanAfter() {
  await until("the leftovers to be removed", () => !cached().length && !beside().length, 120);
  // Windows lists a helper that is just starting without its command line, so one look can count too many. One Wingman, five looks in a row.
  let same = 0;
  await until("exactly one Wingman to run", () => (same = pids().length === 1 ? same + 1 : 0) >= 5, 60);
}

const A = () => path.resolve(arg("a"));
const B = () => path.resolve(arg("b"));
const scenarios = {
  "one click updates, and the user's files stay": async () => {
    await install(A());
    offer(B());
    start();
    const s = await ready();
    eq([gh.downloads, s.up.phase], [1, "available"], "downloaded once, nothing installed by itself");
    log("  the card says:", JSON.stringify(s.card));
    picture("ready");
    const before = userFiles();
    await stop();
    start();
    await ready();
    eq(gh.downloads, 1, "a restart does not download it again");
    eq(await click("update-now"), "clicked", "Update now");
    await becomesNew(s.pid);
    await cleanAfter();
    unchanged(before);
    await sleep(3000);
    picture("after");
  },
  "from the published version": async () => {
    await install(path.resolve(arg("old")));
    offer(B());
    log("  installed:", version());
    start();
    const s = await until("the button", () => state().up?.phase === "available" && state(), 60);
    const before = userFiles();
    // 0.0.5 ignores a click while its readiness check runs (at every opening of the window), so press until it answers, as a person would.
    let presses = 0;
    await until("the published version to answer the button", async () => {
      if (state().up.phase === "available") presses += (await click("update-btn")) === "clicked" ? 1 : 0;
      await sleep(1000);
      return state().up.phase !== "available";
    });
    log("  presses needed:", presses);
    await becomesNew(s.pid, 180);
    await cleanAfter();
    unchanged(before);
  },
  "Later puts the message off, the button stays": async () => {
    await install(A());
    offer(B());
    start();
    await ready();
    eq(await click("update-later"), "clicked", "Later");
    await until("the message to go", () => state().card === "", 10);
    eq(await ask({ page: '!!document.getElementById("update-btn")' }), true, "the button in the header");
    eq(version() === NEW, false, "nothing installed");
  },
  "the internet stops during the download": async () => {
    await install(A());
    offer(B(), { mode: "cut" });
    start();
    await stopped();
    eq([state().card, state().up.phase, cached()], ["", "available", []], "it says nothing and leaves nothing");
    eq(await click("update-btn"), "clicked", "the button");
    const s = await until("the reason", () => state().up.phase === "failed" && state(), 60);
    eq(s.up.error, "download", "the reason");
    log("  the card says:", JSON.stringify(s.card));
    gh.mode = "ok";
    eq(await click("update-now"), "clicked", "Try again");
    await becomesNew(s.pid);
    await cleanAfter();
  },
  "a file that is not the one of the release": async () => {
    await install(A());
    offer(B(), { mode: "wrong" });
    start();
    await stopped();
    eq([state().up.fetched, cached()], [false, []], "not kept");
    eq(await click("update-btn"), "clicked", "the button");
    const s = await until("the reason", () => state().up.phase === "failed" && state(), 60);
    eq([s.up.error, version() === NEW, cached()], ["verify", false, []], "refused");
  },
  "a call starts during the download, and during the click": async () => {
    await install(A());
    offer(B(), { mode: "slow" });
    start();
    await until("the download to begin", () => cached().some((f) => f.endsWith(".part")), 60);
    await ask({ main: "globalThis.__run = ctl.isRunning; ctl.isRunning = () => true; 1" });
    await until("the download to stop", () => !cached().length, 20);
    await ask({ main: "void updates.install(); void updates.tick(0); 1" });
    await sleep(3000);
    eq([gh.downloads, version() === NEW, cached()], [1, false, []], "nothing happens during the call");
    gh.mode = "ok";
    await ask({ main: "ctl.isRunning = globalThis.__run; void updates.tick(); 1" });
    const s = await ready();
    await click("update-now");
    await becomesNew(s.pid);
    await cleanAfter();
  },
  "the setting is off": async () => {
    await install(A());
    offer(B());
    const f = path.join(CONFIG, "settings.yaml");
    const was = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, was.replace("check: true", "check: false"));
    start();
    await until("the window", () => state().up, 60);
    await sleep(10_000);
    fs.writeFileSync(f, was);
    eq([gh.asks, gh.downloads, state().up.phase], [0, 0, "none"], "no question, no download");
  },
  ...(MAC
    ? {
        "the new version does not start: the old one comes back and says so": async () => {
          await install(A());
          offer(variant("crash", { file: "main.cjs", code: 'if (!process.argv.includes("--wingman-boot-check")) process.exit(1);' }));
          start();
          const { pid } = await ready();
          await click("update-now");
          const s = await until("the old version to come back", () => state().pid !== pid && state().up?.phase === "failed" && state().card && state(), 180);
          eq([s.up.error, version() === NEW], ["start", false], "the reason");
          log("  the card says:", JSON.stringify(s.card));
          picture("old-version-back");
          eq(beside(), [], "no leftovers");
        },
        "the new version fails its own check: nothing is replaced": async () => {
          await install(A());
          offer(variant("nocheck", { file: "app-entry.cjs", code: "process.exit(1);" }));
          start();
          const { pid } = await ready();
          await click("update-now");
          const s = await until("the reason", () => state().up.phase === "failed" && state(), 180);
          eq([s.up.error, s.pid, version() === NEW, beside()], ["verify", pid, false, []], "refused, and the same app still runs");
        },
        "from an ad hoc signature to our own certificate, and on to the next version with it": async () => {
          const own = process.env.E2E_CERT;
          const signed = variant("own", { who: own });
          for (const who of ["-", own]) {
            await install(A(), who);
            offer(signed);
            start();
            const { pid } = await ready();
            await click("update-now");
            await becomesNew(pid);
            await cleanAfter();
          }
        },
        "signed with our own certificate: a version signed by somebody else, or ad hoc, is refused": async () => {
          for (const file of [variant("other", { who: process.env.E2E_CERT_OTHER }), B()]) {
            await install(A(), process.env.E2E_CERT);
            offer(file);
            start();
            const { pid } = await ready();
            await click("update-now");
            const s = await until("the reason", () => state().up.phase === "failed" && state(), 120);
            eq([s.up.error, s.pid, version() === NEW, beside()], ["verify", pid, false, []], "refused");
          }
        },
        "macOS does not let the app be replaced": async () => {
          await install(A());
          offer(B());
          start();
          const { pid } = await ready();
          sh("chflags", ["uchg", APP]);
          await click("update-now");
          const s = await until("the old version to open again", () => state().pid !== pid && state().up?.phase === "failed" && state().card && state(), 120);
          eq([s.up.error, version() === NEW], ["place", false], "the reason");
          log("  the card says:", JSON.stringify(s.card));
          picture("place");
          sh("chflags", ["nouchg", APP]);
          await click("update-now");
          await becomesNew(s.pid);
          await cleanAfter();
        },
      }
    : {
        "an installer that Windows cannot run": async () => {
          await install(A());
          const bad = path.join(TMP, "bad.exe");
          fs.writeFileSync(bad, Buffer.alloc(200_000, 65));
          offer(bad);
          start();
          const { pid } = await ready();
          await click("update-now");
          const s = await until("the reason", () => state().up.phase === "failed" && state(), 60);
          eq([s.up.error, s.pid, version() === NEW], ["install", pid, false], "refused, and the same app still runs");
          log("  the card says:", JSON.stringify(s.card));
        },
        "an installer that ends without installing": async () => {
          await install(A());
          offer("C:\\Windows\\System32\\where.exe");
          start();
          const { pid } = await ready();
          await click("update-now");
          await until("Wingman to close", () => !pids().includes(pid), 60);
          await sleep(5000);
          log("  running after the installer ended:", pids().length);
          if (!pids().length) start();
          const s = await until("the old version to say why", () => state().pid !== pid && state().up?.phase === "failed" && state().card && state(), 60);
          eq(s.up.error, "install", "the reason");
        },
      }),
};

const server = await serve();
hosts(`${hostsBefore.trimEnd()}\n127.0.0.1 api.github.com github.com\n`);
const results = [];
try {
  for (const [name, run] of Object.entries(scenarios)) {
    if (arg("only") && process.argv.includes("--only") && !new RegExp(arg("only")).test(name)) continue;
    log(`> ${name}`);
    try {
      await stop(); // Windows keeps the files of a running app locked
      seed();
      await run();
      results.push(["ok", name]);
    } catch (e) {
      results.push(["FAILED", `${name}: ${e.message}`]);
      picture(`failed-${results.length}`);
      let s = "";
      try {
        s = fs.readFileSync(STATE, "utf8");
      } catch {
        /* no state */
      }
      log("  ", e.stack, "\n  state:", s, "\n  github:", JSON.stringify(gh), "\n  cache:", cached(), "beside:", beside(), "running:", pids());
      const tray = path.join(DATA, "calls", "tray.log");
      if (fs.existsSync(tray)) log("  tray.log:\n" + fs.readFileSync(tray, "utf8").split("\n").slice(-25).join("\n"));
    }
    log(`  ${results.at(-1)[0]}`);
  }
  await stop();
} finally {
  hosts(hostsBefore);
  server.close();
  server.closeAllConnections();
}
const report = results.map((r) => r.join("  ")).join("\n");
console.log("\n" + report);
fs.writeFileSync(path.join(OUT, "report.txt"), report + "\n");
process.exit(results.some((r) => r[0] !== "ok") ? 1 : 0);
