// The after-call pages say what really happened: still writing, failed, or made without the model; and one follow-up draft.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";

const req = createRequire(import.meta.url);
const { createController } = req("../tray/controller.cjs");
const lib = req("../tray/lib.cjs");

test("a background summary is announced when it is ready or has failed, with the call it belongs to", () => {
  for (const [status, kind] of [
    ["ready", "summary"],
    ["failed", "summary-failed"],
  ]) {
    const timers: (() => void)[] = [],
      told: [string, string | undefined][] = [];
    let answer = "pending";
    const c = Object.assign(new EventEmitter(), {
      pid: 1,
      stdin: Object.assign(new EventEmitter(), { write: () => true }),
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => {},
    });
    const ctl = createController({
      spawn: () => c,
      root: ROOT,
      tmpDir: tmpdir(),
      kill: () => {},
      logPath: "",
      setTimeout: (f: () => void, ms: number) => (ms === 5000 ? timers.push(f) : 0),
      summaryStatus: () => answer,
      notify: (_t: string, _b: string, k: string, id?: string) => void told.push([k, id]),
    });
    const say = (ev: string, data: object = {}) => c.stdout.emit("data", Buffer.from(`\n@@wingman ${JSON.stringify({ ev, ...data })}\n`));
    ctl.start({});
    say("consented", { id: "CALL1" });
    ctl.stop();
    say("summary", { ok: false, background: true, id: "CALL1" });
    say("ended", { id: "CALL1" });
    told.length = 0;
    timers.shift()!();
    assert.deepEqual(told, [], "still being written");
    answer = status;
    timers.shift()!();
    assert.deepEqual(told, [[kind, "CALL1"]]);
    assert.equal(ctl.getState().summaryState, status);
    assert.equal(timers.length, 0);
  }
});

test("a summary made without the model is announced as such", () => {
  const s = lib.initialState();
  const body = (m: object) => lib.notifications(s, s, { ev: "summary", ok: true, ...m }, "en")[0].body;
  assert.notEqual(body({ fromNotes: true }), body({}));
});

const { loadDash } = await import("./dash-harness.ts");
type El = { tag: string; attrs: Record<string, unknown>; kids: unknown[] };
const h = (tag: string, attrs: Record<string, unknown> = {}, ...kids: unknown[]): El & { append: (...x: unknown[]) => void } => {
  const el = { tag, attrs: attrs ?? {}, kids: kids.flat(9), append: (...x: unknown[]) => void el.kids.push(...x.flat(9)) };
  return el;
};
const text = (n: unknown): string => (typeof n === "string" ? n : n && typeof n === "object" && "kids" in n ? (n as El).kids.map(text).join(" ") : "");
const page = (files: string[]) =>
  loadDash(files, {
    h,
    btn: (label: string) => h("button", {}, label),
    copyBtn: (label: string, get: () => string) => h("button", { copies: get() }, label),
    ico: () => h("i"),
    chip: (t: string) => h("span", {}, t),
    state: { calls: [] },
    H: {},
    langOf: () => "en",
  });

test("home says whether the summary is being written or failed", () => {
  const d = page(["home.js"]);
  const card = (s: object) => text(d.g.afterCard({ callId: "c", endedCleanly: true, ...s }, "saved"));
  assert.match(card({ summaryState: "background" }), /after\.summaryWriting/);
  assert.match(card({ summaryState: "failed" }), /after\.summaryFailed/);
  assert.match(card({ summaryState: "none" }), /after\.noSummary/);
});

test("the after-call notes add a draft only when the summary has no email", () => {
  const d = page(["after.js"]);
  const memory = { loops: { promises: [], theirs: [], questions: [], cover: [] }, draft: "Hi,\n- agreed\n" };
  const has = (callSummary: object | null) => text(d.g.afterMemory({ memory, callSummary })).includes("agreed");
  assert.equal(has(null), true);
  assert.equal(has({ followUpEmail: "Hello" }), false);
});
