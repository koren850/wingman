// "Hide all meeting content": one switch that reaches the answer window, the main window, the menu and the notifications, and stays on until it is turned off.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { rmSync } from "node:fs";
import { CallLog } from "./log.ts";
import { RowRelay } from "./relay.ts";

const require = createRequire(import.meta.url);
const lib = require("../tray/lib.cjs");
const { createController } = require("../tray/controller.cjs");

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
  assert.deepEqual(written, ["hide off 3\n"]);
});

/** A controller with a pretend call. `say` is a status line from the call or its answer window; `fire` runs the timers that wait. */
function call(writable = true) {
  const timers = new Map<number, () => void>();
  let n = 0;
  let started = 0;
  const notes: string[] = [];
  const written: string[] = [];
  const child = Object.assign(new EventEmitter(), {
    pid: 1,
    exitCode: null,
    signalCode: null,
    kill: () => true,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { writable, write: (t: string) => written.push(t) > 0 }),
  });
  const ctl = createController({
    root: "/tmp",
    bin: (x: string) => x,
    env: {},
    notify: (title: string) => notes.push(title),
    kill: () => {},
    setTimeout: (fn: () => void) => (timers.set(++n, fn), n),
    clearTimeout: (id: number) => void timers.delete(id),
    spawn: (_c: string, _a: string[], o: { env: Record<string, string> }) => ((started = Number(o.env.WINGMAN_HIDE_REQ)), child),
  });
  ctl.start({});
  // like the real window: a report carries the number of the last press it has carried out
  const req = () => Number(/^hide \w+ (\d+)/.exec(written.filter((w) => w.startsWith("hide")).at(-1) ?? "")?.[1] ?? started);
  const say = (m: object) => child.stdout.emit("data", `@@wingman ${JSON.stringify("state" in m ? { req: req(), ...m } : m)}\n`);
  const fire = () => {
    const all = [...timers.values()];
    timers.clear();
    for (const f of all) f();
  };
  return { ctl, child, say, fire, notes, written, hide: () => lib.hideState(ctl.getState()) as string };
}

test("hidden is confirmed only by the answer window itself", () => {
  const c = call();
  c.say({ ev: "consented", id: "x" });
  c.say({ ev: "window", state: "shown" });
  assert.equal(c.ctl.setHideAll(true), true);
  assert.deepEqual(c.written, ["hide on 2\n"]);
  assert.equal(c.hide(), "pending", "a written command is not a hidden window");
  c.say({ ev: "window", state: "hidden" });
  assert.equal(c.hide(), "hidden");
  c.fire();
  assert.deepEqual([c.hide(), c.notes.length], ["hidden", 0], "no late warning");
});

test("a dead pipe is reported at once, a silent window after the wait; a late answer clears the warning", () => {
  const dead = call(false);
  dead.say({ ev: "window", state: "shown" });
  assert.equal(dead.ctl.setHideAll(true), false);
  assert.deepEqual([dead.ctl.getState().hideAll, dead.hide(), dead.notes.length, dead.written.length], [true, "failed", 1, 0]);

  const slow = call();
  slow.say({ ev: "window", state: "shown" });
  slow.ctl.setHideAll(true);
  slow.fire();
  assert.deepEqual([slow.hide(), slow.notes.length], ["failed", 1]);
  slow.say({ ev: "window", state: "hidden" });
  assert.equal(slow.hide(), "hidden");
});

test("an older 'hidden' never confirms a newer press: Show is on its way, then Hide cannot be sent", () => {
  const c = call();
  c.say({ ev: "consented", id: "x" });
  c.say({ ev: "window", state: "shown" });
  c.ctl.setHideAll(true);
  c.say({ ev: "window", state: "hidden" });
  assert.equal(c.hide(), "hidden");
  c.ctl.setHideAll(false); // the window has not answered this yet
  c.child.stdin.writable = false;
  assert.equal(c.ctl.setHideAll(true), false);
  assert.deepEqual([c.hide(), c.notes.length], ["failed", 1], "warned at once");
  c.say({ ev: "window", state: "shown", req: 3 }); // the late answer to Show
  assert.equal(c.hide(), "failed");
  c.child.stdin.writable = true; // "Try to hide again"
  c.ctl.setHideAll(true);
  assert.equal(c.hide(), "pending");
  c.say({ ev: "window", state: "hidden" });
  assert.equal(c.hide(), "hidden");
});

test("fast presses and answers out of order: only the answer to the last press counts", () => {
  const c = call();
  c.say({ ev: "consented", id: "x" });
  c.say({ ev: "window", state: "shown" });
  for (const on of [true, false, true]) c.ctl.setHideAll(on);
  const [first, second, last] = c.written.map((w) => Number(w.split(" ")[2]));
  c.say({ ev: "window", state: "hidden", req: first });
  assert.equal(c.hide(), "pending", "that was the first press");
  c.say({ ev: "window", state: "shown", req: second });
  assert.equal(c.hide(), "pending");
  c.say({ ev: "window", state: "hidden", req: last });
  assert.equal(c.hide(), "hidden");
  c.say({ ev: "window", state: "hidden", req: 0 }); // no number: not an answer
  assert.equal(c.hide(), "pending");
});

test("the window of the last call cannot confirm for the next one", () => {
  let s = { ...lib.initialState(), hideAll: true, hideReq: 4 };
  s = lib.reduce(s, { ev: "starting" });
  s = lib.reduce(s, { ev: "window", state: "hidden", req: 4 });
  assert.equal(lib.hideState(s), "pending");
  assert.equal(lib.hideState(lib.reduce(s, { ev: "window", state: "hidden", req: 5 })), "hidden");
});

test("pressed while the call starts: not confirmed until a window reports; no window at all is hidden", () => {
  const c = call();
  c.ctl.setHideAll(true);
  assert.equal(c.hide(), "pending");
  c.say({ ev: "window", state: "gone" });
  assert.equal(c.hide(), "hidden");
  c.say({ ev: "window", state: "shown" }); // it came back on the screen
  assert.equal(c.hide(), "pending");
  c.fire();
  assert.equal(c.hide(), "failed");
});

test("after the call, hide closes the answer window that still lingers", () => {
  const c = call();
  c.say({ ev: "consented", id: "x" });
  c.say({ ev: "window", state: "shown" });
  c.say({ ev: "ended" });
  assert.equal(c.ctl.getState().phase, "idle");
  c.ctl.setHideAll(true);
  assert.equal(c.hide(), "pending");
  c.child.emit("exit", 0, null);
  assert.equal(c.hide(), "hidden");
});

test("a window that reopens while the switch is on starts hidden", () => {
  const r = new RowRelay();
  assert.equal(r.hidden, undefined, "before the first switch the call's own setting decides");
  r.feed('{"type":"hide","on":true,"t":1}\n');
  assert.equal(r.hidden, true);
  r.feed('{"type":"hide","on":false,"t":2}\n');
  assert.equal(r.hidden, false);
  r.feed('{"type":"hide","on":true,"req":7,"t":3}\n');
  assert.deepEqual([r.hidden, r.hideReq], [true, 7], "and it answers for the last press");
  r.feed('{"type":"card","say":"the \\"type\\":\\"hide\\" row"}\n');
  assert.equal(r.hideReq, 7, "a card that only talks about it changes nothing");
});

test("the row that the real log writes is read too: a window that reopens after a crash starts hidden", () => {
  const log = new CallLog({ test: 1 });
  try {
    const r = new RowRelay();
    log.onCardRow = (row) => r.feed(JSON.stringify(row) + "\n");
    log.write("cards", { type: "hide", on: true, req: 2 });
    assert.deepEqual([r.hidden, r.hideReq], [true, 2]);
  } finally {
    rmSync(log.dir, { recursive: true, force: true });
  }
});

test("after a failure, a late answer to an older press does not take the warning away", () => {
  const c = call();
  c.say({ ev: "window", state: "shown" });
  c.ctl.setHideAll(true);
  c.fire();
  c.say({ ev: "window", state: "hidden", req: 1 });
  assert.deepEqual([c.hide(), c.notes.length], ["failed", 1]);
});

type El = {
  attrs: Record<string, unknown>;
  kids: unknown[];
  hidden?: boolean;
  inert?: boolean;
  replaceChildren: (...k: unknown[]) => void;
  focus: () => void;
};
/** The cover page on a small stand-in for the document. */
async function page(
  run: (p: { cover: El; main: El; byId: (id: string) => El | undefined; focused: string[]; asked: unknown[]; text: () => unknown }) => void | Promise<void>,
  api = {},
) {
  const focused: string[] = [];
  const doc = { activeElement: undefined as unknown, querySelectorAll: () => [main], body: { classList: { toggle: () => {} } } };
  const el = (attrs: Record<string, unknown> = {}, kids: unknown[] = []): El => {
    const e: El = {
      attrs,
      kids,
      replaceChildren: (...k) => void (e.kids = k),
      focus: () => {
        focused.push(String(attrs.id));
        doc.activeElement = { id: attrs.id };
      },
    };
    return e;
  };
  const cover = el(),
    slot = el(),
    main = el();
  const all = (e: unknown): El[] => (e && typeof e === "object" && "kids" in e ? [e as El, ...(e as El).kids.flat().flatMap(all)] : []);
  const byId = (id: string) => (id === "cover" ? cover : id === "hide-slot" ? slot : [...all(cover), ...all(slot)].find((e) => e.attrs.id === id));
  const asked: unknown[] = [];
  const g = globalThis as Record<string, unknown>;
  const names = {
    h: (_t: string, a: Record<string, unknown>, ...k: unknown[]) => el(a, k),
    btn: (_l: string, a: Record<string, unknown>) => el(a),
    T: (k: string) => k,
    $: byId,
    act: (fn: () => unknown) => fn(),
    api: { stop: () => asked.push("stop"), hideAll: (on: boolean) => asked.push(on), ...api },
    document: doc,
  };
  Object.assign(g, names);
  try {
    await run({ cover, main, byId, focused, asked, text: () => byId("cover-text")?.kids[0] });
  } finally {
    for (const k of Object.keys(names)) delete g[k];
  }
}
/** A new copy of cover.js: it keeps the last state. */
const cover = () => {
  delete require.cache[require.resolve("../dashboard/cover.js")];
  return require("../dashboard/cover.js") as { draw: (s: unknown) => void; start: (again?: (fn: () => void) => void) => Promise<void> };
};
const click = (e: El | undefined) => (e!.attrs.onclick as () => void)();

test("the page covers everything, keeps Stop, and gives the content back", () =>
  page(({ cover: box, main, byId, focused, asked, text }) => {
    const { draw } = cover();
    draw({ phase: "live", hideAll: false });
    assert.equal(box.hidden, true);
    click(byId("hide-all"));
    assert.deepEqual([box.hidden, main.inert, text()], [false, true, "hide.pending"], "covered at once, not yet confirmed");
    draw({ phase: "live", hideAll: false, health: 1 });
    assert.equal(box.hidden, false, "a state that was on its way does not uncover the page");
    draw({ phase: "live", hideAll: true, hideState: "hidden" });
    assert.deepEqual([box.hidden, byId("hide-all"), text()], [false, undefined, "hide.textLive"]);
    click(byId("cover-stop"));
    draw({ phase: "idle", hideAll: true, hideState: "hidden" });
    assert.equal(byId("cover-stop"), undefined, "no call: nothing to stop");
    click(byId("cover-show"));
    draw({ phase: "idle", hideAll: false });
    assert.deepEqual([box.hidden, main.inert, box.kids.length], [true, false, 0]);
    assert.deepEqual(asked, [true, "stop", false]);
    assert.equal(focused[0], "cover-stop");
  }));

test("repeated state updates do not rebuild Stop, and a failed confirmation is an alert", () =>
  page(({ byId, text }) => {
    const { draw } = cover();
    draw({ phase: "live", hideAll: true, hideState: "pending" });
    const stop = byId("cover-stop");
    draw({ phase: "live", hideAll: true, hideState: "pending", health: { a: 1 } });
    assert.equal(byId("cover-stop"), stop, "the same button: the focus stays");
    draw({ phase: "live", hideAll: true, hideState: "failed" });
    assert.deepEqual([text(), byId("cover-text")!.attrs.role], ["hide.failed", "alert"]);
    click(byId("cover-again"));
    assert.deepEqual([text(), byId("cover-again")], ["hide.pending", undefined], "trying again waits for a new confirmation");
  }));

test("an unknown state stays covered, and a late first answer does not beat a newer event", async () => {
  let event: (s: unknown) => void = () => {};
  let answer: (s: unknown) => void = () => {};
  const retry: (() => void)[] = [];
  await page(
    async ({ cover: box, main, text }) => {
      await cover().start((fn) => void retry.push(fn));
      assert.deepEqual([box.hidden, main.inert, text(), retry.length], [false, true, "hide.unknown", 1]);
    },
    { onCallState: () => {}, callState: () => Promise.reject(new Error("gone")) },
  );
  await page(
    async ({ cover: box }) => {
      const done = cover().start();
      event({ phase: "live", hideAll: true, hideState: "hidden" });
      answer({ phase: "live", hideAll: false });
      await done;
      assert.equal(box.hidden, false);
    },
    { onCallState: (f: typeof event) => void (event = f), callState: () => new Promise((r) => (answer = r)) },
  );
});

test("the switch could not be sent: covered, with the warning", async () => {
  await page(
    async ({ cover: box, byId, text }) => {
      cover().draw({ phase: "live", hideAll: false });
      await (byId("hide-all")!.attrs.onclick as () => Promise<void>)();
      assert.deepEqual([box.hidden, text()], [false, "hide.failed"]);
    },
    { hideAll: () => Promise.reject(new Error("no window host")) },
  );
});
