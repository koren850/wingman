// The startup check of the packaged app (--wingman-boot-check): the real tray/app-entry.cjs and tray/main.cjs run with a stand-in for Electron,
// so a release whose menu-bar app cannot start fails its own smoke mode.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ROOT } from "./env.ts";

// Every member of the stand-in can be read, called and constructed; `breakAt` makes one of them throw, as a startup bug would.
const PRELOAD = `
const Module = require("node:module");
const any = (name) =>
  new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : any(name + "." + String(k))),
    apply: () => { boom(name); return any(name + "()"); },
    construct: () => { boom(name); return any("new " + name); },
  });
const boom = (name) => { if (name === process.env.BREAK_AT) throw new Error("broken at " + name); };
const app = any("app");
const real = {
  app: new Proxy(app, {
    get: (t, k) =>
      k === "whenReady" ? () => Promise.resolve()
      : k === "exit" ? (c) => process.exit(c ?? 0)
      : k === "getPath" ? () => process.env.HOME
      : k === "getVersion" ? () => "0.0.3"
      : t[k],
  }),
};
const electron = new Proxy(real, { get: (t, k) => t[k] ?? any(String(k)) });
const load = Module._load;
Module._load = function (req, ...rest) {
  return req === "electron" ? electron : load.call(this, req, ...rest);
};
`;

function boot(breakAt = "", around?: { before: (home: string) => void; after: (home: string) => void }) {
  const home = mkdtempSync(join(tmpdir(), "wm-boot-"));
  try {
    const preload = join(home, "electron-stand-in.cjs");
    writeFileSync(preload, PRELOAD);
    around?.before(home);
    const r = spawnSync(process.execPath, ["--require", preload, join(ROOT, "tray", "app-entry.cjs"), "--wingman-boot-check"], {
      env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, APPDATA: home, WINGMAN_DATA_DIR: home, BREAK_AT: breakAt },
      encoding: "utf8",
      timeout: 30_000,
    });
    around?.after(home);
    return r;
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test("boot check: the whole startup runs, Tray and updater included, and says so", () => {
  const r = boot();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /WINGMAN-BOOT ok/);
});

test("boot check: a throw anywhere in the startup exits 1", () => {
  for (const at of ["Tray", "ipcMain.handle"]) {
    const r = boot(at);
    assert.equal(r.status, 1, `${at}: ${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout, /WINGMAN-BOOT ok/);
    assert.match(r.stderr, new RegExp(`broken at ${at.replace(".", "\\.")}`));
  }
});

test("boot check: the user's settings and the record of what an update did are not touched", () => {
  const text = "ui:\n  language: auto\n";
  const file = (home: string) => join(home, ".config", "wingman", "settings.yaml");
  const r = boot("", {
    before: (home) => {
      mkdirSync(join(home, ".config", "wingman"), { recursive: true });
      writeFileSync(file(home), text);
    },
    after: (home) => {
      assert.equal(readFileSync(file(home), "utf8"), text);
      assert.equal(existsSync(join(home, ".last-run.json")), false);
    },
  });
  assert.equal(r.status, 0, r.stderr);
});
