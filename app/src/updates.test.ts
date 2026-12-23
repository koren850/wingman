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
  version?: string;
  smoke?: boolean;
  spawnError?: boolean;
  readable?: boolean;
  rejects?: string;
};
function setup(t: { after: (f: () => void) => void }, o: Opts = {}) {
  const root = fs.mkdtempSync(join(tmpdir(), "wm-upd-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const apps = join(root, "apps");
  const tmp = join(root, "tmp");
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
  const world = { busy: false, clock: 1e9 };
  const u = U.createUpdater({
    version: "0.1.0",
    platform: o.platform ?? "darwin",
    arch: (o.platform ?? "darwin") === "darwin" ? "arm64" : "x64",
    packaged: o.packaged ?? true,
    execPath: join(apps, "Wingman.app/Contents/MacOS/Wingman"),
    pid: 4242,
    tmpDir: tmp,
    fs,
    now: () => world.clock,
    fetch: async (url: string, x: { headers?: unknown }) => {
      seen.urls.push(url);
      seen.headers.push(x.headers);
      if (url === U.API) return new Response(JSON.stringify(o.rel ?? release()), { status: o.status ?? 200 });
      return new Response(new Uint8Array(o.body ?? BODY), { status: 200 });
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
    busy: () => world.busy,
    readable: async () => o.readable ?? true,
    quit: () => void seen.quits++,
    openPage: (url: string) => void seen.pages.push(url),
    onChange: () => void seen.phases.push(u.state().phase),
    log: (l: string) => void seen.log.push(l),
  });
  /** Files left in the temp folder, and beside the installed app. */
  const left = () => [...fs.readdirSync(tmp), ...fs.readdirSync(apps).filter((f) => f !== "Wingman.app")];
  return { u, seen, world, left, apps, tick: () => new Promise((r) => setImmediate(() => setImmediate(r))) };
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
    const { u, seen, left, apps, tick } = setup(t);
    await u.check();
    await u.install();
    await tick();
    assert.equal(u.state().phase, "installing");
    assert.equal(seen.quits, 1);
    const [sh, c, script, , pid, next, app] = seen.spawned[0] as string[];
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
    const run = (next: string, app: string, pid = "999999") => ["-c", U.SWAP, "x", pid, next, app, `${next}.old`];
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

    spawnSync("/bin/sh", run(join(root, "missing.app"), app), { env });
    assert.equal(v(app), "new", "put back");

    spawnSync("/bin/sh", run(mk(".broken.app", "broken"), app), { env });
    assert.equal(v(app), "new", "a new app that never says it started, and does not run, is taken out again");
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
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, WINGMAN_SWAP_WAIT: "5" };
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
