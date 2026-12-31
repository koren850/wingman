// The update button (tray/updates.cjs): what it offers, that a click installs only the exact file the release lists, and that a failure leaves the app as it was.
// No network and no real install: GitHub, the Mac tools and the restart are fakes. The swap script runs for real, on folders made here.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const U = createRequire(import.meta.url)("../tray/updates.cjs");
const BODY = Buffer.from("the new version".repeat(1000));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const asset = (name: string, tag: string, x: object = {}) => ({
  name,
  state: "uploaded",
  size: BODY.length,
  digest: `sha256:${sha(BODY)}`,
  browser_download_url: `https://github.com/koren850/wingman/releases/download/${tag}/${name}`,
  ...x,
});
const release = (tag = "v0.2.0", x: object = {}, a: object = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  assets: [asset(`Wingman-${tag.slice(1)}-arm64.dmg`, tag, a), asset(`Wingman-Setup-${tag.slice(1)}-x64.exe`, tag, a)],
  ...x,
});
const MAC = { current: "0.1.0", platform: "darwin", arch: "arm64" };

test("versions are compared as numbers, and only plain x.y.z versions count", () => {
  assert.ok(U.newer("v0.0.10", "0.0.9"));
  assert.ok(U.newer("1.0.0", "0.99.99"));
  for (const [a, b] of [
    ["0.1.0", "0.1.0"],
    ["0.0.9", "0.1.0"],
    ["1.0.0-beta.1", "0.1.0"],
    ["latest", "0.1.0"],
    ["", "0.1.0"],
  ])
    assert.equal(U.newer(a, b), false, `${a} over ${b}`);
});

test("a release is offered only when it is published, newer, and has a finished file with a hash for this system at the expected address", () => {
  assert.equal(U.pickRelease(release(), MAC).name, "Wingman-0.2.0-arm64.dmg");
  assert.equal(U.pickRelease(release(), { ...MAC, platform: "win32", arch: "x64" }).name, "Wingman-Setup-0.2.0-x64.exe");
  const no: [string, unknown][] = [
    ["a draft", release("v0.2.0", { draft: true })],
    ["a preview", release("v0.2.0", { prerelease: true })],
    ["the same version", release("v0.1.0")],
    ["an older version", release("v0.0.9")],
    ["the tag without its build", release("v0.2.0", { assets: [] })],
    ["a half uploaded file", release("v0.2.0", {}, { state: "starter" })],
    ["no hash", release("v0.2.0", {}, { digest: null })],
    ["another address", release("v0.2.0", {}, { browser_download_url: "https://example.com/Wingman-0.2.0-arm64.dmg" })],
    ["an absurd size", release("v0.2.0", {}, { size: 1e12 })],
    ["nonsense", "hello"],
    ["nothing", null],
  ];
  for (const [why, r] of no) assert.equal(U.pickRelease(r, MAC), null, why);
  assert.equal(U.pickRelease(release(), { ...MAC, arch: "x64" }), null, "no build for Intel Macs");
});

test("a Mac copy that cannot be replaced in place is not", () => {
  assert.equal(U.macBundle("/Applications/Wingman.app/Contents/MacOS/Wingman"), "/Applications/Wingman.app");
  assert.equal(U.macBundle("/Volumes/Wingman 0.1.0/Wingman.app/Contents/MacOS/Wingman"), "");
  assert.equal(U.macBundle("/private/var/folders/x/AppTranslocation/ABC/d/Wingman.app/Contents/MacOS/Wingman"), "");
  assert.equal(U.macBundle("/usr/local/bin/node"), "");
});

type Opts = {
  platform?: string;
  body?: Buffer;
  rel?: unknown;
  status?: number;
  enabled?: boolean;
  packaged?: boolean;
  team?: [string, string];
  /** this copy is signed with our own certificate; is the new one? */
  own?: boolean;
  version?: string;
  smoke?: boolean;
  spawnError?: boolean;
  readable?: boolean;
  rejects?: string;
  current?: string;
  pending?: string;
  reason?: string;
  /** Free bytes of the disk that holds a folder. */
  free?: (dir: string) => number;
  chunk?: (i: number, world: { busy: boolean; clock: number }, u: ReturnType<typeof U.createUpdater>) => unknown;
};
function setup(t: { after: (f: () => void) => void }, o: Opts = {}) {
  const root = fs.mkdtempSync(join(tmpdir(), "wm-upd-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const apps = join(root, "apps");
  const tmp = join(root, "tmp");
  const cache = join(root, "cache");
  fs.mkdirSync(join(apps, "Wingman.app", "Contents", "MacOS"), { recursive: true });
  fs.mkdirSync(tmp);
  const seen = {
    urls: [] as string[],
    headers: [] as unknown[],
    cmds: [] as string[],
    spawned: [] as unknown[][],
    pages: [] as string[],
    quits: 0,
    phases: [] as string[],
    log: [] as string[],
  };
  const world = { busy: false, checkRuns: false, clock: 1e9 };
  if (o.pending) {
    fs.mkdirSync(cache);
    fs.writeFileSync(join(cache, "pending.json"), JSON.stringify({ version: o.pending }));
    if (o.reason) fs.writeFileSync(join(cache, "reason"), `${o.reason}\n`);
  }
  const u = U.createUpdater({
    version: o.current ?? "0.1.0",
    platform: o.platform ?? "darwin",
    arch: (o.platform ?? "darwin") === "darwin" ? "arm64" : "x64",
    packaged: o.packaged ?? true,
    execPath: join(apps, "Wingman.app/Contents/MacOS/Wingman"),
    pid: 4242,
    tmpDir: tmp,
    cacheDir: cache,
    fs: o.free ? { ...fs, promises: { ...fs.promises, statfs: async (dir: string) => ({ bsize: 1, bavail: o.free!(dir) }) } } : fs,
    now: () => world.clock,
    fetch: async (url: string, x: { headers?: unknown }) => {
      seen.urls.push(url);
      seen.headers.push(x.headers);
      if (url === U.API) return new Response(JSON.stringify(o.rel ?? release()), { status: o.status ?? 200 });
      const all = o.body ?? BODY;
      if (!o.chunk) return new Response(new Uint8Array(all), { status: 200 });
      // in pieces, so that something can happen in the middle
      const pieces = [all.subarray(0, 5000), all.subarray(5000)];
      return {
        ok: true,
        status: 200,
        body: (async function* () {
          for (const [i, p] of pieces.entries()) {
            await o.chunk!(i, world, u);
            yield p;
          }
        })(),
      };
    },
    execFile: async (file: string, args: string[]) => {
      const cmd = file.split("/").at(-1)!;
      seen.cmds.push([cmd, ...args].join(" "));
      if (cmd === "ditto") fs.mkdirSync(args[1]!, { recursive: true });
      if (cmd === "Wingman" && o.smoke === false) throw new Error("smoke failed");
      if (cmd === "Wingman") {
        const userFiles = o.rejects && args.includes("--wingman-user-files") ? { file: "settings", key: o.rejects } : undefined;
        return { stdout: `WINGMAN-SMOKE ${JSON.stringify({ ok: true, userFiles })}\n`, stderr: "" };
      }
      if (cmd === "PlistBuddy") return { stdout: args[1]!.includes("Identifier") ? "com.wingman.app\n" : `${o.version ?? "0.2.0"}\n`, stderr: "" };
      if (cmd === "codesign" && args[1] === "-r-")
        return {
          stdout:
            o.own === undefined
              ? '# designated => cdhash H"b8f1e26d2c66d1c05eed5824a39597e256e999b8"\n'
              : `designated => identifier "com.wingman.app" and certificate leaf = H"${"ab".repeat(20)}"\n`,
          stderr: "",
        };
      if (cmd === "codesign" && args[1]!.startsWith("-R=")) {
        assert.equal(args[1], `-R=identifier "com.wingman.app" and certificate leaf = H"${"ab".repeat(20)}"`);
        if (!o.own) throw new Error("does not satisfy its requirement");
      }
      if (cmd === "codesign" && args[0] === "-dv") {
        const team = args[1]!.endsWith("/Wingman.app") ? o.team?.[0] : o.team?.[1];
        return { stdout: "", stderr: `Identifier=com.wingman.app\nTeamIdentifier=${team ?? "not set"}\n` };
      }
      return { stdout: "", stderr: "" };
    },
    spawn: (file: string, args: string[]) => {
      seen.spawned.push([file, ...args]);
      const c = Object.assign(new EventEmitter(), { unref: () => {} });
      setImmediate(() => (o.spawnError ? c.emit("error", new Error("EACCES")) : c.emit("spawn")));
      return c;
    },
    enabled: async () => o.enabled ?? true,
    busy: () => world.busy || world.checkRuns,
    inCall: () => world.busy,
    readable: async () => o.readable ?? true,
    quit: () => void seen.quits++,
    openPage: (url: string) => void seen.pages.push(url),
    onChange: () => void seen.phases.push(u.state().phase),
    log: (l: string) => void seen.log.push(l),
  });
  /** Files left in the temp folder, and beside the installed app. */
  const left = () => [...fs.readdirSync(tmp), ...fs.readdirSync(apps).filter((f) => f !== "Wingman.app")];
  const cached = () => (fs.existsSync(cache) ? fs.readdirSync(cache).sort() : []);
  return { u, seen, world, left, cached, cache, apps, tick: () => new Promise((r) => setImmediate(() => setImmediate(r))) };
}

test("check: one request without anything about the user; the button appears; asked again only after an hour", async (t) => {
  const { u, seen, world } = setup(t, { platform: process.platform === "win32" ? "win32" : "darwin" }); // a Mac app path cannot be made on a Windows disk
  await u.check();
  assert.deepEqual([u.state().phase, u.state().version, u.state().canInstall], ["available", "0.2.0", true]);
  assert.deepEqual(seen.headers, [{ accept: "application/vnd.github+json", "user-agent": "Wingman" }]);
  await u.check();
  assert.equal(seen.urls.length, 1);
  world.clock += U.RECHECK_MS;
  await u.check();
  assert.equal(seen.urls.length, 2);
});

test("a click during the readiness check is not lost: the install waits for the check, and only for that", async (t) => {
  const { u, seen, world } = setup(t, { platform: HERE });
  await u.check();
  world.checkRuns = true; // it runs at every opening of the window, which is when people press the button
  const done = u.install();
  await new Promise((r) => setTimeout(r, 600));
  assert.deepEqual([u.state().phase, seen.spawned.length], ["installing", 0]);
  world.checkRuns = false;
  await done;
  assert.equal(seen.spawned.length, 1);
});

test("check: nothing is asked when the setting is off or a call runs; no release and no network mean no button", async (t) => {
  const off = setup(t, { enabled: false });
  await off.u.check();
  assert.equal(off.seen.urls.length, 0);
  const call = setup(t);
  call.world.busy = true;
  await call.u.check();
  assert.equal(call.seen.urls.length, 0);
  for (const status of [404, 403, 500]) {
    const x = setup(t, { status });
    await x.u.check();
    assert.equal(x.u.state().phase, "none");
  }
});

test(
  "Mac: a click downloads, checks, then hands the swap to a script and quits; nothing is left in the temp folder",
  { skip: process.platform === "win32" },
  async (t) => {
    const { u, seen, left, apps, cache, tick } = setup(t);
    await u.check();
    await u.install();
    await tick();
    assert.equal(u.state().phase, "installing");
    assert.equal(seen.quits, 1);
    const [sh, c, script, , pid, next, app, old, reason] = seen.spawned[0] as string[];
    assert.deepEqual([old, reason], [`${next}.old`, join(cache, "reason")]);
    assert.deepEqual([sh, c, script, pid, app], ["/bin/sh", "-c", U.SWAP, "4242", join(apps, "Wingman.app")]);
    assert.equal(dirname(next!), apps, "beside the installed app, so the swap is a rename");
    const order = ["hdiutil attach", "ditto", "hdiutil detach", "PlistBuddy", "codesign --verify", "Wingman --wingman-smoke"].map((k) =>
      seen.cmds.findIndex((x) => x.startsWith(k)),
    );
    assert.ok(
      order.every((n, i) => n >= 0 && (!i || n > order[i - 1]!)),
      seen.cmds.join("\n"),
    );
    assert.deepEqual(left(), [next!.split("/").at(-1)]);
  },
);

test("Mac: a copy signed with our own certificate takes a new version signed with the same one", { skip: process.platform === "win32" }, async (t) => {
  const { u, seen, tick } = setup(t, { own: true });
  await u.check();
  await u.install();
  await tick();
  assert.equal(seen.quits, 1);
});

test("Windows: the checked installer runs silently and starts Wingman again", async (t) => {
  const { u, seen, tick } = setup(t, { platform: "win32" });
  await u.check();
  await u.install();
  await tick();
  assert.deepEqual((seen.spawned[0] as string[]).slice(1), ["--updated", "/S", "--force-run"]);
  assert.deepEqual(fs.readFileSync((seen.spawned[0] as string[])[0]!), BODY);
  assert.equal(seen.quits, 1);
});

test("a file that is not the listed one, or an app that fails a check, is deleted and never installed", { skip: process.platform === "win32" }, async (t) => {
  const bad: [string, Opts][] = [
    ["other bytes, same size", { body: Buffer.alloc(BODY.length, 1) }],
    ["too long", { body: Buffer.concat([BODY, BODY]) }],
    ["cut short", { body: BODY.subarray(0, 100) }],
    ["another version inside", { version: "0.1.0" }],
    ["signed by somebody else", { team: ["AAAAAAAAAA", "BBBBBBBBBB"] }],
    ["signature lost", { team: ["AAAAAAAAAA", ""] }],
    ["not signed with our own certificate any more", { own: false }],
    ["the new app does not start", { smoke: false }],
  ];
  for (const [why, o] of bad) {
    const { u, seen, left } = setup(t, o);
    await u.check();
    await u.install();
    assert.deepEqual([u.state().phase, u.state().error], ["failed", "verify"], why);
    assert.deepEqual([seen.spawned.length, seen.quits, left()], [0, 0, []], why);
  }
});

test(
  "a new version that cannot read the user's settings is not installed, unless this one cannot either",
  { skip: process.platform === "win32" },
  async (t) => {
    const no = setup(t, { rejects: "tips.enabled" });
    await no.u.check();
    await no.u.install();
    assert.deepEqual([no.u.state().phase, no.u.state().error, no.u.state().detail], ["failed", "settings", "tips.enabled"]);
    assert.deepEqual([no.seen.spawned.length, no.seen.quits, no.left()], [0, 0, []]);
    // A file that is already broken today must not keep the user away from the version that may fix it.
    const broken = setup(t, { rejects: "tips.enabled", readable: false });
    await broken.u.check();
    await broken.u.install();
    await broken.tick();
    assert.equal(broken.seen.quits, 1);
  },
);

test("a blocked installer is reported, and the app stays open", async (t) => {
  const { u, seen, tick } = setup(t, { platform: "win32", spawnError: true });
  await u.check();
  await u.install();
  await tick();
  assert.deepEqual([u.state().phase, u.state().error, seen.quits], ["failed", "install", 0]);
});

test("a call that starts during the download is never cut off: the install waits for a new click after it", async (t) => {
  const { u, seen, world, tick } = setup(t, { platform: "win32" });
  await u.check();
  const p = u.install();
  world.busy = true;
  await p;
  assert.deepEqual([u.state().phase, seen.spawned.length, seen.quits], ["ready", 0, 0]);
  await u.install();
  assert.equal(seen.spawned.length, 0, "still in the call");
  world.busy = false;
  await u.install();
  await tick();
  assert.deepEqual([seen.spawned.length, seen.quits], [1, 1]);
  assert.equal(seen.urls.length, 2, "not downloaded twice");
});

test("a copy built from source opens the release page instead", async (t) => {
  const { u, seen } = setup(t, { packaged: false });
  await u.check();
  assert.equal(u.state().canInstall, false);
  await u.install();
  assert.deepEqual(seen.pages, ["https://github.com/koren850/wingman/releases/tag/v0.2.0"]);
  assert.equal(seen.urls.length, 1);
});

test(
  "the swap waits for the app to end, replaces it and opens it; when the new app cannot be moved the old one is back",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = fs.mkdtempSync(join(tmpdir(), "wm-swap-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const bin = join(root, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(join(bin, "open"), `#!/bin/sh\necho "$1" >> "${root}/opened"\n`, { mode: 0o755 });
    const mk = (name: string, v: string) => {
      fs.mkdirSync(join(root, name));
      fs.writeFileSync(join(root, name, "v"), v);
      return join(root, name);
    };
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, WINGMAN_SWAP_WAIT: "10" };
    const run = (next: string, app: string, pid = "999999") => ["-c", U.SWAP, "x", pid, next, app, `${next}.old`, join(root, "reason")];
    const v = (dir: string) => fs.readFileSync(join(dir, "v"), "utf8");
    const app = mk("Wingman app.app", "old"); // a space, as in a folder a user made
    const next = mk(".next.app", "new");
    const running = spawn(process.execPath, ["-e", "setTimeout(() => {}, 1500)"]);
    const swap = spawn("/bin/sh", run(next, app, String(running.pid)), { env: { ...env, WINGMAN_SWAP_WAIT: "300" } });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(v(app), "old", "not while it runs");
    while (!fs.existsSync(join(root, "opened"))) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([v(app), v(`${next}.old`)], ["new", "old"], "the old app is kept until the new one has started");
    fs.writeFileSync(`${next}.old.ok`, "");
    await new Promise((r) => swap.on("exit", r));
    assert.deepEqual(fs.readdirSync(root).sort(), ["Wingman app.app", "bin", "opened"]);

    const why = () => {
      const s = fs.readFileSync(join(root, "reason"), "utf8").trim();
      fs.rmSync(join(root, "reason"));
      return s;
    };
    spawnSync("/bin/sh", run(join(root, "missing.app"), app), { env });
    assert.equal(v(app), "new", "put back");
    assert.equal(why(), "place", "and the app that comes back can say why");

    spawnSync("/bin/sh", run(mk(".broken.app", "broken"), app), { env });
    assert.equal(v(app), "new", "a new app that never says it started, and does not run, is taken out again");
    assert.equal(why(), "start");
    assert.deepEqual(fs.readdirSync(root).sort(), ["Wingman app.app", "bin", "opened"]);
    assert.equal(fs.readFileSync(join(root, "opened"), "utf8"), `${app}\n`.repeat(4));
  },
);

test("the new app confirms its start next to the old copy, and touches nothing else", (t) => {
  const { apps } = setup(t);
  const old = ".Wingman-0.2.0-0a1b2c3d.app.old";
  fs.mkdirSync(join(apps, old));
  fs.mkdirSync(join(apps, "Other.app.old"));
  let later = () => {};
  const o = {
    platform: "darwin",
    execPath: "/Applications/Wingman.app/Contents/MacOS/Wingman",
    log: () => {},
    setTimeout: (f: () => void) => void (later = f),
  };
  const at = (p: string) => p.replace("/Applications", apps);
  U.confirmStart({
    ...o,
    fs: {
      readdirSync: (p: string) => fs.readdirSync(at(p)),
      writeFileSync: (p: string, d: string) => fs.writeFileSync(at(p), d),
      rmSync: (p: string, x: object) => fs.rmSync(at(p), x),
    },
  });
  assert.deepEqual(fs.readdirSync(apps).sort(), [old, `${old}.ok`, "Other.app.old", "Wingman.app"].sort());
  later();
  assert.deepEqual(fs.readdirSync(apps).sort(), ["Other.app.old", "Wingman.app"]);
});

test("a disk without room is the reason that the user reads, before anything is copied", async (t) => {
  // no room for the download
  const a = setup(t, { platform: HERE, free: () => BODY.length - 1 });
  await a.u.check();
  await a.u.install();
  assert.deepEqual([a.u.state().phase, a.u.state().error, a.cached()], ["failed", "space", []]);
  assert.equal(a.seen.urls.length, 1, "nothing was downloaded");
  // room for the download, not for the new app beside the old one
  const b = setup(t, { platform: HERE, free: (dir) => (dir.endsWith("apps") || dir.includes("Wingman.app") ? BODY.length * 2 : 1e12) });
  await b.u.check();
  await b.u.install();
  assert.deepEqual([b.u.state().phase, b.u.state().error, b.seen.spawned.length, b.left()], ["failed", "space", 0, []]);
  assert.ok(!b.seen.cmds.some((c) => c.startsWith("ditto")));
});

test("a new app that runs but has not confirmed yet stays, whatever characters its folder has", { skip: process.platform === "win32" }, async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "wm-swap-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  fs.mkdirSync(bin);
  // `open` starts the app for real: a script under the path of the app, as macOS would
  fs.writeFileSync(join(bin, "open"), `#!/bin/sh\n[ -e "$1/Contents/MacOS/Wingman" ] && "$1/Contents/MacOS/Wingman" >/dev/null 2>&1 &\n`, { mode: 0o755 });
  const mk = (dir: string, v: string) => {
    fs.mkdirSync(join(dir, "Contents", "MacOS"), { recursive: true });
    fs.writeFileSync(join(dir, "Contents", "MacOS", "Wingman"), "#!/bin/sh\nsleep 6\n", { mode: 0o755 });
    fs.writeFileSync(join(dir, "v"), v);
    return dir;
  };
  // Finder starts apps without a language setting
  const env = { PATH: `${bin}:${process.env.PATH}`, WINGMAN_SWAP_WAIT: "5" };
  for (const folder of ["plain", "Apps (work)", "a+b [1] {2}", "$x^ `y` | z?*", "back\\slash", "עברית"]) {
    const app = mk(join(root, folder, "Wingman.app"), "old"),
      next = mk(join(root, folder, ".next.app"), "new");
    spawnSync("/bin/sh", ["-c", U.SWAP, "x", "999999", next, app, `${next}.old`], { env });
    assert.equal(fs.readFileSync(join(app, "v"), "utf8"), "new", folder);
  }
});

test("a new version that was downloaded and never installed is removed at the next start, but not one made in the last hour", (t) => {
  const { apps } = setup(t);
  const [left, recent, other] = [".Wingman-0.2.0-0a1b2c3d.app", ".Wingman-0.3.0-0a1b2c3d.app", ".Other-0.2.0-0a1b2c3d.app"];
  for (const d of [left, recent, other]) fs.mkdirSync(join(apps, d));
  const timers: (() => void)[] = [];
  const at = (p: string) => p.replace("/Applications", apps);
  U.confirmStart({
    platform: "darwin",
    execPath: "/Applications/Wingman.app/Contents/MacOS/Wingman",
    log: () => {},
    setTimeout: (f: () => void) => void timers.push(f),
    fs: {
      readdirSync: (p: string) => fs.readdirSync(at(p)),
      statSync: (p: string) => ({ ctimeMs: p.endsWith(left!) ? Date.now() - 2 * 3600_000 : Date.now() }),
      writeFileSync: () => assert.fail("nothing to confirm"),
      rmSync: (p: string, x: object) => fs.rmSync(at(p), x),
    },
  });
  for (const f of timers) f();
  assert.deepEqual(fs.readdirSync(apps).sort(), [recent, other, "Wingman.app"].sort());
});

const HERE = process.platform === "win32" ? "win32" : "darwin";

test("in the background: the new version is fetched once and waits for the click, also over a restart", async (t) => {
  const a = setup(t, { platform: "win32" });
  await a.u.tick();
  assert.deepEqual([a.u.state().phase, a.u.state().fetched], ["available", true]);
  assert.deepEqual([a.seen.spawned.length, a.seen.quits], [0, 0], "nothing is installed without a click");
  assert.ok(!a.seen.phases.includes("downloading"), "and nothing shows while it downloads");
  assert.deepEqual(a.cached(), ["Wingman-Setup-0.2.0-x64.exe"]);
  await a.u.install();
  await a.tick();
  assert.deepEqual([a.seen.urls.length, a.seen.quits], [2, 1], "the click downloads nothing more");
  assert.equal(JSON.parse(fs.readFileSync(join(a.cache, "pending.json"), "utf8")).version, "0.2.0");

  // the same folder, a new run of the app
  const b = setup(t, { platform: "win32" });
  fs.mkdirSync(b.cache);
  fs.copyFileSync(join(a.cache, "Wingman-Setup-0.2.0-x64.exe"), join(b.cache, "Wingman-Setup-0.2.0-x64.exe"));
  await b.u.tick();
  assert.deepEqual([b.u.state().fetched, b.seen.urls], [true, [U.API]]);

  // a file that was changed while it waited is not used
  const c = setup(t, { platform: "win32" });
  fs.mkdirSync(c.cache);
  fs.writeFileSync(join(c.cache, "Wingman-Setup-0.2.0-x64.exe"), Buffer.alloc(BODY.length, 7));
  fs.writeFileSync(join(c.cache, "Wingman-Setup-0.1.5-x64.exe"), "older");
  await c.u.tick();
  assert.equal(c.seen.urls.length, 2);
  assert.deepEqual(c.cached(), ["Wingman-Setup-0.2.0-x64.exe"]);
  assert.deepEqual(fs.readFileSync(join(c.cache, "Wingman-Setup-0.2.0-x64.exe")), BODY);
});

test("a call stops the background download, and it starts again after the call", async (t) => {
  let call = true;
  const ready = setup(t, { platform: HERE });
  ready.world.checkRuns = true; // the readiness check that runs when the window opens is no call
  await ready.u.tick();
  assert.equal(ready.u.state().fetched, true);
  const x = setup(t, { platform: HERE, chunk: (i, w) => i === 1 && call && (w.busy = true) });
  await x.u.tick();
  assert.deepEqual([x.u.state().phase, x.u.state().fetched, x.cached()], ["available", false, []]);
  await x.u.tick();
  assert.equal(x.seen.urls.length, 2, "nothing during the call");
  call = x.world.busy = false;
  await x.u.tick();
  assert.equal(x.u.state().fetched, true);
});

test("a click during the background download takes it over and shows it, and a call does not stop it any more", async (t) => {
  let clicked: Promise<void> | undefined;
  const x = setup(t, {
    platform: "win32",
    chunk: (i, w, u) => {
      if (i !== 1) return;
      clicked = u.install();
      w.busy = true;
    },
  });
  await x.u.tick();
  await clicked;
  assert.ok(x.seen.phases.includes("downloading"));
  assert.deepEqual([x.u.state().phase, x.seen.spawned.length, x.seen.urls.length], ["ready", 0, 2]);
});

test("a background download that fails says nothing, keeps the button and waits before the next try", async (t) => {
  const x = setup(t, { platform: HERE, body: BODY.subarray(0, 100) });
  await x.u.tick();
  assert.deepEqual([x.u.state().phase, x.u.state().error, x.u.state().fetched, x.cached()], ["available", "", false, []]);
  await x.u.tick();
  assert.equal(x.seen.urls.length, 2);
  x.world.clock += U.RETRY_MS;
  await x.u.tick();
  assert.equal(x.seen.urls.length, 4);
});

test("a copy that cannot replace itself downloads nothing", async (t) => {
  const x = setup(t, { platform: HERE, packaged: false });
  await x.u.tick();
  assert.deepEqual([x.seen.urls, x.cached()], [[U.API], []]);
});

test("the old version that comes back says why, and a click tries again", async (t) => {
  for (const [reason, error] of [
    ["place", "place"],
    ["start", "start"],
    ["", "install"],
  ]) {
    const x = setup(t, { platform: "win32", pending: "0.2.0", reason });
    assert.deepEqual([x.u.state().phase, x.u.state().version, x.u.state().error], ["failed", "0.2.0", error]);
    await x.u.tick();
    assert.deepEqual(
      [x.u.state().phase, x.u.state().error, x.cached()],
      ["failed", error, []],
      "the check does not wipe it, and it is not fetched again by itself",
    );
    await x.u.install();
    await x.tick();
    assert.equal(x.seen.quits, 1);
  }
  const click = setup(t, { platform: "win32", pending: "0.2.0" }); // a click before the first check
  await click.u.install();
  await click.tick();
  assert.equal(click.seen.quits, 1);
  const offline = setup(t, { platform: "win32", pending: "0.2.0", status: 500 });
  await offline.u.install();
  assert.deepEqual([offline.u.state().phase, offline.u.state().error], ["failed", "download"]);
  const newer = setup(t, { platform: "win32", pending: "0.1.5" }); // meanwhile a newer one is out
  await newer.u.tick();
  assert.deepEqual([newer.u.state().phase, newer.u.state().version, newer.u.state().fetched], ["available", "0.2.0", true]);
});

test("after an update that worked nothing is said, and the file it came from is removed once the app has run for a while", async (t) => {
  const x = setup(t, { platform: "win32", current: "0.2.0", pending: "0.2.0" });
  fs.writeFileSync(join(x.cache, "Wingman-Setup-0.2.0-x64.exe"), BODY);
  assert.equal(x.u.state().phase, "none");
  x.u.settled();
  assert.deepEqual(x.cached(), []);
  // going back to an older version by hand is not a failed update
  assert.equal(setup(t, { platform: "win32", current: "0.3.0", pending: "0.2.0" }).u.state().phase, "none");
});
