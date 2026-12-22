// "Hide all meeting content": one switch that reaches the answer window, the main window, the menu and the notifications, and stays on until it is turned off.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";

const require = createRequire(import.meta.url);
const lib = require("../tray/lib.cjs");
const { createController } = require("../tray/controller.cjs");
const S = require("../dashboard/strings.en.js");

test("the switch survives the end of the call and the start of the next one; only the person turns it off", () => {
  let s = lib.reduce(lib.initialState(), { ev: "starting" });
  s = lib.reduce(s, { ev: "consented", id: "x" });
  s = lib.reduce(s, { ev: "hideAll", on: true });
  s = lib.reduce(lib.reduce(s, { ev: "ended" }), { ev: "exit", code: 0 });
  assert.equal(s.hideAll, true);
  s = lib.reduce(s, { ev: "starting" });
  assert.equal(s.hideAll, true);
  assert.equal(lib.reduce(s, { ev: "hideAll", on: false }).hideAll, false);
});

test("while it is on, the client's name is in neither the menu bar nor a notification", () => {
  const base = { ...lib.initialState(), phase: "live", liveAt: 1000, client: "Acme" };
  assert.match(lib.view(base, 2000).statusLine, /Acme/);
  assert.doesNotMatch(JSON.stringify(lib.view({ ...base, hideAll: true }, 2000)), /Acme/);
  const after = { ...base, client: "", proposed: "Acme", hideAll: true };
  assert.doesNotMatch(JSON.stringify(lib.notifications({ ...after, proposed: "" }, after, { ev: "propose" })), /Acme/);
  assert.notEqual(lib.menuKey(base, true), lib.menuKey({ ...base, hideAll: true }, true), "the menu is drawn again");
});

test("the running call is told, and a call that starts later starts hidden", () => {
  const written: string[] = [];
  const envs: Record<string, string>[] = [];
  const ctl = createController({
    root: "/tmp",
    bin: (n: string) => n,
    env: {},
    notify: () => {},
    spawn: (_c: string, _a: string[], o: { env: Record<string, string> }) => {
      envs.push(o.env);
      const c = Object.assign(new EventEmitter(), {
        pid: 1,
        exitCode: null,
        signalCode: null,
        kill: () => true,
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        stdin: Object.assign(new EventEmitter(), { writable: true, write: (t: string) => written.push(t) > 0 }),
      });
      return c;
    },
  });
  ctl.setHideAll(true);
  assert.equal(ctl.getState().hideAll, true, "also without a call");
  ctl.start({});
  assert.equal(envs[0]!.WINGMAN_HIDE_ALL, "1");
  ctl.setHideAll(false);
  assert.deepEqual(written, ["hide off\n"]);
});

test("the page covers everything, keeps Stop, and gives the content back", () => {
  type El = {
    id?: string;
    attrs: Record<string, unknown>;
    kids: unknown[];
    hidden?: boolean;
    inert?: boolean;
    replaceChildren: (...k: unknown[]) => void;
    focus: () => void;
  };
  const el = (attrs: Record<string, unknown> = {}, kids: unknown[] = []): El => {
    const e: El = { attrs, kids, replaceChildren: (...k) => void (e.kids = k), focus: () => void focused.push(String(attrs.id)) };
    return e;
  };
  const focused: string[] = [];
  const cover = el(),
    slot = el(),
    main = el();
  const all = (e: unknown): El[] => (e && typeof e === "object" && "kids" in e ? [e as El, ...(e as El).kids.flat().flatMap(all)] : []);
  const byId = (id: string) => (id === "cover" ? cover : id === "hide-slot" ? slot : [...all(cover), ...all(slot)].find((e) => e.attrs.id === id));
  const asked: unknown[] = [];
  const g = globalThis as Record<string, unknown>;
  Object.assign(g, {
    h: (_t: string, a: Record<string, unknown>, ...k: unknown[]) => el(a, k),
    btn: (_l: string, a: Record<string, unknown>) => el(a),
    T: (k: string) => k,
    $: byId,
    act: (fn: () => unknown) => fn(),
    api: { stop: () => asked.push("stop"), hideAll: (on: boolean) => asked.push(on) },
    document: { querySelectorAll: () => [main], body: { classList: { toggle: () => {} } } },
  });
  try {
    const { draw } = require("../dashboard/cover.js");
    draw({ phase: "live", hideAll: false });
    assert.equal(cover.hidden, true);
    (byId("hide-all")!.attrs.onclick as () => void)();
    draw({ phase: "live", hideAll: true });
    assert.deepEqual([cover.hidden, main.inert, byId("hide-all")], [false, true, undefined]);
    assert.deepEqual(focused, ["cover-stop"]);
    (byId("cover-stop")!.attrs.onclick as () => void)();
    draw({ phase: "idle", hideAll: true });
    assert.equal(byId("cover-stop"), undefined, "no call: nothing to stop");
    (byId("cover-show")!.attrs.onclick as () => void)();
    draw({ phase: "idle", hideAll: false });
    assert.deepEqual([cover.hidden, main.inert, cover.kids.length], [true, false, 0]);
    assert.deepEqual(asked, [true, "stop", false]);
  } finally {
    for (const k of ["h", "btn", "T", "$", "act", "api", "document"]) delete g[k];
  }
  assert.ok(S);
});
