// The questions and messages that the system draws, not the page: before a call, a meeting or a key is deleted, and when Wingman cannot start.
// They are in the language of the window, and a call is named the way a person knows it.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, CALLS } from "./env.ts";

const require = createRequire(import.meta.url);
const HEBREW = /[א-ת]/;

/** window.cjs with stand-ins for Electron: `ask(channel, ...args)` calls a handler of the page and returns the question that was shown. */
function host(lang: string, sys: { save?: object; opened?: string[] } = {}) {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const shown: { title: string; message: string; detail: string; buttons: string[] }[] = [];
  const saves: { defaultPath: string; filters: { name: string; extensions: string[] }[] }[] = [];
  const any: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : any),
    apply: () => any,
  });
  const frame = { url: pathToFileURL(join(ROOT, "dashboard", "index.html")).href };
  const webContents = new Proxy({ mainFrame: frame } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? any });
  const win = new Proxy({ webContents, isDestroyed: () => false } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? any });
  require("../dashboard/window.cjs")
    .create({
      app: any,
      BrowserWindow: function () {
        return win;
      },
      ipcMain: { handle: (n: string, f: (e: unknown) => unknown) => handlers.set(n, f), on: () => {} },
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1200, height: 900 } }) },
      nativeTheme: { on: () => {}, shouldUseDarkColors: false },
      shell: { openPath: async (f: string) => (sys.opened?.push(f), "") },
      dialog: {
        showMessageBox: async (_w: unknown, o: (typeof shown)[0]) => (shown.push(o), { response: 0 }),
        showSaveDialog: async (_w: unknown, o: (typeof saves)[0]) => (saves.push(o), sys.save ?? { canceled: true }),
      },
      clipboard: any,
      systemPreferences: any,
      uiLanguage: () => lang,
      controller: { getState: () => require("../tray/lib.cjs").initialState() },
      plans: { get: () => ({ id: "m000001", title: "Orbit renewal" }) },
    })
    .open();
  const call = async (channel: string, ...a: unknown[]) => handlers.get(channel)!({ sender: webContents, senderFrame: frame }, ...a);
  const ask = async (channel: string, ...a: unknown[]) => {
    await call(channel, ...a);
    return shown.at(-1)!;
  };
  return Object.assign(ask, { call, saves });
}
const NAMED = "01KD5V0000AAAAAAAAAAAAAAAA",
  PLAIN = "01KD5V0000BBBBBBBBBBBBBBBB";
for (const [id, title] of [
  [NAMED, "Lumen kickoff"],
  [PLAIN, ""],
]) {
  mkdirSync(join(CALLS, id!), { recursive: true });
  writeFileSync(join(CALLS, id!, "call.json"), JSON.stringify({ id, title, mode: "live", startedAt: new Date(2027, 2, 9, 14, 5).toISOString() }));
}

test("the questions before deleting a call or a meeting are in the language of the window, and name a call by its title or its date", async () => {
  for (const lang of ["en", "he"]) {
    const ask = host(lang);
    const named = await ask("calls:delete", NAMED),
      dated = await ask("calls:delete", PLAIN),
      gone = await ask("calls:delete", "01KD5V0000CCCCCCCCCCCCCCCC"),
      plan = await ask("plans:delete", "m000001");
    assert.match(named.message, /Lumen kickoff/);
    assert.match(dated.message, /2027/);
    assert.match(dated.message, /14:05/);
    assert.match(plan.message, /Orbit renewal/);
    for (const q of [named, dated, gone, plan]) {
      assert.doesNotMatch(q.message, /01KD5V/, "never the internal id");
      for (const t of [q.title, q.message, q.detail, ...q.buttons]) assert.equal(HEBREW.test(t), lang === "he", t);
    }
  }
});

test("a saved file gets a name a person knows, in the language of the window, and only a page that was saved here can be opened", async () => {
  const names = {
    en: ["Lumen kickoff 2027-03-09 transcript.html", "Wingman 2027-03-09 summary.html"],
    he: ["Lumen kickoff 2027-03-09 תמלול.html", "Wingman 2027-03-09 סיכום.html"],
  };
  for (const lang of ["en", "he"] as const) {
    const w = host(lang);
    assert.deepEqual(await w.call("calls:export", NAMED, "transcript", {}), { ok: false, error: "cancelled" });
    await w.call("calls:export", PLAIN, "summary", {});
    assert.deepEqual(
      w.saves.map((s) => s.defaultPath),
      names[lang],
    );
    assert.deepEqual(await w.call("calls:openSaved", "/etc/hosts"), { ok: false }, "nothing was saved, and the page cannot name a file");
    await assert.rejects(w.call("calls:export", NAMED, "constructor", {}));
  }
  const filePath = join(mkdtempSync(join(tmpdir(), "wm-save-")), "page.html");
  const opened: string[] = [];
  const w = host("en", { save: { canceled: false, filePath }, opened });
  assert.deepEqual(await w.call("calls:export", NAMED, "transcript", {}), { ok: false, error: "empty" }, "this call has no transcript");
  assert.equal(existsSync(filePath), false);
  writeFileSync(join(CALLS, NAMED, "transcript.jsonl"), JSON.stringify({ t: 1, ch: "me", text: "Hello there" }) + "\n");
  assert.deepEqual(await w.call("calls:export", NAMED, "transcript", {}), { ok: true, path: "page.html" });
  assert.deepEqual(await w.call("calls:openSaved"), { ok: true });
  assert.deepEqual(opened, [filePath]);
});

test("the question before removing a key is in the language of the window", async () => {
  for (const lang of ["en", "he"]) {
    const handlers = new Map<string, (...a: string[]) => Promise<unknown>>();
    let q: { title: string; message: string; detail: string; buttons: string[] } | undefined;
    require("../dashboard/keys-ipc.cjs").register({
      handle: (n: string, f: (...a: string[]) => Promise<unknown>) => handlers.set(n, f),
      getWin: () => ({}),
      uiLanguage: () => lang,
      dialog: { showMessageBox: async (_w: unknown, o: typeof q) => ((q = o), { response: 0 }) },
      keysFile: async () => join(tmpdir(), "no-such-keys.env"),
      fake: "",
      env: {},
      platform: "darwin",
      run: () => ({ status: 0, stdout: "test-placeholder-key\n", stderr: "" }),
    });
    await handlers.get("keys:remove")!("deepgram");
    assert.ok(q, "the question was asked");
    assert.match(q.message, /Deepgram/);
    for (const t of [q.title, q.message, q.detail, ...q.buttons]) assert.equal(HEBREW.test(t), lang === "he", t);
  }
});

/** The real tray/main.cjs in a process of its own, on a stand-in for Electron that only writes down what the system would show. */
function startApp(dataDir: string, locale: string) {
  const script = `
    const Module = require("node:module"), load = Module._load;
    const any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : any), apply: () => any, construct: () => any });
    const app = new Proxy({ whenReady: () => Promise.resolve(), requestSingleInstanceLock: () => true, getPreferredSystemLanguages: () => [${JSON.stringify(locale)}],
      exit: (code) => { console.log(JSON.stringify({ code })); process.exit(0); } }, { get: (o, k) => o[k] ?? any });
    const dialog = { showErrorBox: (title, body) => console.log(JSON.stringify({ title, body })) };
    Module._load = (n, ...r) => (n === "electron" ? new Proxy({ app, dialog }, { get: (o, k) => o[k] ?? any }) : load(n, ...r));
    require(${JSON.stringify(join(ROOT, "tray", "main.cjs"))});
    setTimeout(() => { console.log(JSON.stringify({ silent: true })); process.exit(0); }, 3000);`;
  const env = { ...process.env, WINGMAN_DATA_DIR: dataDir, WINGMAN_CALLS_DIR: "", WINGMAN_BRIEFS_DIR: "", WINGMAN_SYSTEM_LOCALE: "" };
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env, timeout: 30_000 });
  return r.stdout
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .map((l) => JSON.parse(l) as { title?: string; body?: string; code?: number });
}

test("a data folder that cannot be made: Wingman says which folder and why, and quits", () => {
  const file = join(mkdtempSync(join(tmpdir(), "wm-nofolder-")), "data");
  writeFileSync(file, "a file where the folder should be");
  for (const locale of ["en-US", "he-IL"]) {
    const [message, end] = startApp(file, locale);
    assert.ok(message?.body, "a message is shown");
    assert.ok(message.body.includes(join(file, "calls")), message.body);
    assert.match(message.body, /ENOTDIR|EEXIST|ENOENT/);
    assert.equal(HEBREW.test(message.title! + message.body), locale === "he-IL");
    assert.deepEqual(end, { code: 1 }, "it does not stay behind and keep the next start out");
  }
});
