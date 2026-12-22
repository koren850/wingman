// A main window whose page dies or throws leaves a line in the log, and "Catch me up" asked from outside the answer window opens its sheet.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { ROOT } from "./env.ts";

const require = createRequire(import.meta.url);
/** Stands for anything that can be read, called or constructed. */
function anything(): any {
  const own: Record<string | symbol, unknown> = {};
  const p: any = new Proxy(function () {}, {
    get: (_t, k) =>
      k in own
        ? own[k]
        : k === "then"
          ? undefined
          : k === Symbol.toPrimitive
            ? () => ""
            : k === Symbol.iterator
              ? [][Symbol.iterator].bind([])
              : (own[k] = anything()),
    set: (_t, k, v) => ((own[k] = v), true),
    apply: () => anything(),
    construct: () => anything(),
  });
  return p;
}

test("main window: a dead page is logged and loaded again once, a script error is logged without its text", () => {
  const on = new Map<string, (...a: any[]) => void>();
  const log: string[] = [];
  let reloads = 0,
    destroyed = 0;
  const webContents = { on: (n: string, f: () => void) => on.set(n, f), reload: () => reloads++, setWindowOpenHandler: () => {}, mainFrame: {} };
  const win: any = new Proxy(
    { webContents, on: (n: string, f: () => void) => on.set(n, f), isDestroyed: () => false, destroy: () => destroyed++ } as Record<string, unknown>,
    { get: (o, k) => o[k as string] ?? anything() },
  );
  const electron = anything();
  require("../dashboard/window.cjs")
    .create({
      app: electron,
      BrowserWindow: function () {
        return win;
      },
      ipcMain: { handle: () => {}, on: () => {} },
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1200, height: 900 } }) },
      nativeTheme: { on: () => {}, shouldUseDarkColors: false },
      shell: electron,
      dialog: electron,
      clipboard: electron,
      systemPreferences: electron,
      controller: { getState: () => ({}), logLine: (s: string) => log.push(s) },
      plans: electron,
    })
    .open();
  on.get("console-message")!({
    level: "error",
    message: "Uncaught TypeError: Dana said the price is 500",
    sourceId: "file:///x/dashboard/app.js",
    lineNumber: 7,
  });
  on.get("console-message")!({ level: "info", message: "hello", sourceId: "", lineNumber: 1 });
  on.get("render-process-gone")!({}, { reason: "crashed" });
  assert.deepEqual([reloads, destroyed], [1, 0]);
  on.get("render-process-gone")!({}, { reason: "oom" });
  assert.deepEqual([reloads, destroyed], [1, 1]);
  assert.deepEqual(log, [
    "ERR window: script TypeError at app.js:7",
    "ERR window: the page process ended (crashed)",
    "ERR window: the page process ended (oom)",
  ]);
});

test("answer window: a recap asked from the menu opens the sheet once; an old row and a sheet the user closed stay shut", () => {
  let sheet = "none",
    opened = 0;
  const document = anything();
  const sandbox = vm.createContext({
    document,
    WingmanV2: require("../overlay/v2.js"),
    WingmanMemView: anything(),
    WingmanText: anything(),
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
  });
  const createV2View = vm.runInContext(readFileSync(join(ROOT, "overlay", "v2view.js"), "utf8") + ";createV2View", sandbox);
  const view = createV2View({
    tr: (k: string) => k,
    mixed: () => {},
    div: anything,
    span: anything,
    controls: { recap: () => {} },
    onChange: () => {},
    sheet: () => sheet,
    setSheet: (s: string) => {
      const was = sheet;
      sheet = s;
      if (s === "recap") opened++;
      view.sheetChanged(was, s);
    },
  });
  const row = (turn: string, at: number, more: object = {}) => ({ type: "view", showRecap: true, turn, at, recap: { where: "w" }, ...more });
  view.handleView(row("r1", Date.now() - 60_000));
  assert.equal(sheet, "none", "a replayed row");
  view.handleView(row("r2", Date.now()));
  assert.equal(sheet, "recap");
  view.handleView(row("r2", Date.now(), { done: true }));
  sheet = "none";
  view.sheetChanged("recap", "none");
  view.handleView(row("r2", Date.now()));
  assert.deepEqual([sheet, opened], ["none", 1]);
  view.hotkeyRecap();
  assert.equal(view.recap.status, "loading");
  view.handleView(row("r3", Date.now(), { done: true }));
  assert.deepEqual([view.recap.status, opened], ["done", 2], "the window's own request is finished by the engine's last row");
});
