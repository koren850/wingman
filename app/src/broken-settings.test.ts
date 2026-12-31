// A settings file that cannot be read: the file can still be shown, the bad key is named, one click keeps a copy and starts from the defaults, and
// the update check (the way a fix arrives) still runs unless it was switched off.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { ROOT } from "./env.ts";
import { loadSettings, formatSettingsError, SettingsError } from "./settings.ts";

const require = createRequire(import.meta.url);
const lib = require("../tray/lib.cjs");

function broken(t: { after: (f: () => void) => void }, text = "tips:\n  removedKey: true\n") {
  const dir = mkdtempSync(join(tmpdir(), "wm-broken-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "settings.yaml");
  writeFileSync(file, text);
  return { dir, file };
}

test("the message ends with the key and the file, which is the line the menu bar notification shows", (t) => {
  const { file } = broken(t);
  let text = "";
  try {
    loadSettings({ userFile: file, env: {} });
  } catch (e) {
    text = formatSettingsError(e as SettingsError);
  }
  const state = lib.reduce(lib.initialState(), { ev: "stderr", text });
  assert.ok(state.lastError.includes("tips.removedKey") && state.lastError.includes(file), state.lastError);
});

test("the readiness check names the key", (t) => {
  const { file } = broken(t);
  const r = spawnSync(process.execPath, ["--import", "tsx", join(ROOT, "src", "doctor.ts")], {
    cwd: ROOT,
    env: { ...process.env, WINGMAN_USER_SETTINGS: file, NO_COLOR: "1" },
    encoding: "utf8",
    timeout: 60_000,
  });
  const [first] = lib.doctorSummary(r.stdout).failing;
  assert.match(first?.text ?? "", /tips\.removedKey/, r.stdout);
});

test("in the app the readiness check gives no warning about files and settings that only a developer can change", () => {
  const home = mkdtempSync(join(tmpdir(), "wm-doctor-"));
  const run = (app: string) =>
    lib.doctorSummary(
      spawnSync(process.execPath, ["--import", "tsx", join(ROOT, "src", "doctor.ts"), "--offline"], {
        cwd: ROOT,
        env: { ...process.env, HOME: home, USERPROFILE: home, WINGMAN_APP: app, WINGMAN_PROFILE_FILE: join(home, "none.yaml"), NO_COLOR: "1" },
        encoding: "utf8",
        timeout: 60_000,
      }).stdout,
    );
  const technical = /keyterm|house-style|topics\.txt|wingman profile|cache|budget\.prices|overlay\.allowPrimary|count (screens|displays)/i;
  const lines = (s: any) => s.warnings.map((w: any) => w.text + " " + w.fix).filter((x: string) => technical.test(x));
  assert.deepEqual(lines(run("1")), []);
  assert.ok(lines(run("")).length > 0, "a terminal still gets them");
});

test("the update check runs with a broken file, unless the file switches it off", (t) => {
  const failed = (userFile: string) => ({ ok: false, userFile });
  assert.equal(lib.updatesAllowed(failed(broken(t).file)), true);
  assert.equal(lib.updatesAllowed(failed(broken(t, "nope: 1\nupdates:\n  check: false\n").file)), false);
  assert.equal(lib.updatesAllowed(failed(broken(t, "updates:\n  check: false\n :[\n").file)), false, "not even YAML");
  assert.equal(lib.updatesAllowed(failed(broken(t, ": [\n").file)), true);
  assert.equal(lib.updatesAllowed(null), false);
  assert.equal(lib.updatesAllowed({ ok: true, values: { "updates.check": false } }), false);
});

test("the Settings window shows the broken file, and Back up renames it so the defaults load", { timeout: 90_000 }, async (t) => {
  const { dir, file } = broken(t);
  const before = process.env.WINGMAN_USER_SETTINGS;
  process.env.WINGMAN_USER_SETTINGS = file;
  t.after(() => void (process.env.WINGMAN_USER_SETTINGS = before));

  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const shown: string[] = [];
  const any: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : any),
    apply: () => any,
  });
  const frame = { url: pathToFileURL(join(ROOT, "dashboard", "index.html")).href };
  const webContents = new Proxy({ mainFrame: frame } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? any });
  const win = new Proxy({ webContents, isDestroyed: () => false } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? any });
  const host = require("../dashboard/window.cjs").create({
    app: any,
    BrowserWindow: function () {
      return win;
    },
    ipcMain: { handle: (n: string, f: (e: unknown) => unknown) => handlers.set(n, f), on: () => {} },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1200, height: 900 } }) },
    nativeTheme: { on: () => {}, shouldUseDarkColors: false },
    shell: { showItemInFolder: (p: string) => shown.push(p) },
    dialog: any,
    clipboard: any,
    systemPreferences: any,
    controller: { getState: () => lib.initialState() },
    plans: any,
  });
  host.open();
  const call = (name: string, ...a: unknown[]) => handlers.get(name)!({ sender: webContents, senderFrame: frame }, ...a) as Promise<any>;

  const read = await call("settings:get");
  assert.equal(read.ok, false);
  assert.equal(await call("settings:reveal", "settings"), true);
  assert.deepEqual(shown, [file]);

  const reset = await call("settings:reset");
  assert.equal(reset.state.ok, true, JSON.stringify(reset));
  assert.equal(existsSync(file), false);
  const [kept] = readdirSync(dir).filter((f) => f.endsWith(".bak"));
  assert.ok(kept?.startsWith(basename(file) + "."));
  assert.equal(readFileSync(join(dirname(file), kept!), "utf8"), "tips:\n  removedKey: true\n");
  assert.deepEqual(await call("settings:reset"), { ok: false, message: "" }, "a file that loads is never moved away");
});
