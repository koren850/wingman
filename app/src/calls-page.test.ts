// The Calls pages: the name and the line of a call in the list, renaming, the days, the walk through the answers, and who talked how much.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";
import { deferred, loadDash } from "./dash-harness.ts";

const lib = createRequire(import.meta.url)(`${ROOT}/dashboard/lib.cjs`);
const ID = "01KD5V0000AAAAAAAAAAAAAAAA";
function saved(meta: object, files: Record<string, object[] | object> = {}) {
  const calls = mkdtempSync(join(tmpdir(), "calls-page-"));
  const dir = join(calls, ID);
  mkdirSync(dir);
  writeFileSync(join(dir, "call.json"), JSON.stringify({ mode: "live", startedAt: "2026-05-01T10:00:00Z", phase: "ended", ...meta }));
  for (const [f, v] of Object.entries(files))
    writeFileSync(join(dir, f), Array.isArray(v) ? v.map((r) => JSON.stringify(r)).join("\n") + "\n" : JSON.stringify(v));
  return { calls, dir, meta: () => JSON.parse(readFileSync(join(dir, "call.json"), "utf8")) };
}

test("the list row carries the topic and the first line of the summary, on one line and without control characters", () => {
  const { calls } = saved(
    {},
    {
      "events.jsonl": [{ type: "frame", t: 1_777_629_600_000, kind: "support", topic: "Checkout\u202e error", goal: "", checklist: [] }],
      "summary.json": { v: 1, summary: ["The plugin broke\nthe checkout.", "Second line"] },
    },
  );
  const row = lib.summarize(calls, ID);
  assert.equal(row.name, "");
  assert.equal(row.topic, "Checkout error");
  assert.equal(row.line, "The plugin broke the checkout.");
  const bare = lib.summarize(saved({}).calls, ID);
  assert.deepEqual([bare.topic, bare.line, bare.hasSummary], ["", "", false]);
});

test("renaming a call changes only its title; an empty name brings the meeting's name back", () => {
  const w = saved({ profile: "sales", endedAt: "2026-05-01T10:30:00Z" }, { "events.jsonl": [{ type: "plan.used", t: 1, title: "Hosting move" }] });
  assert.equal(lib.summarize(w.calls, ID).name, "Hosting move");
  assert.equal(lib.renameCall(w.calls, ID, "  Dana\n\u202eand Noam  ").name, "Dana and Noam");
  assert.deepEqual(w.meta(), {
    mode: "live",
    startedAt: "2026-05-01T10:00:00Z",
    phase: "ended",
    profile: "sales",
    endedAt: "2026-05-01T10:30:00Z",
    title: "Dana and Noam",
  });
  if (process.platform !== "win32") assert.equal(statSync(join(w.dir, "call.json")).mode & 0o777, 0o600);
  assert.equal(lib.renameCall(w.calls, ID, "x".repeat(300)).name.length, 80);
  assert.equal(lib.renameCall(w.calls, ID, " ").name, "Hosting move");
  assert.equal("title" in w.meta(), false);
  assert.deepEqual(
    readdirSync(w.dir).filter((f) => f.endsWith(".tmp")),
    [],
  );
});

test("a rename with a bad id, a bad name or a broken call.json changes nothing", () => {
  const w = saved({});
  assert.throws(() => lib.renameCall(w.calls, "../x", "a"));
  assert.throws(() => lib.renameCall(w.calls, ID, null));
  writeFileSync(join(w.dir, "call.json"), "{broken");
  assert.throws(() => lib.renameCall(w.calls, ID, "a"));
  assert.equal(readFileSync(join(w.dir, "call.json"), "utf8"), "{broken");
});

const page = (g: Record<string, any> = {}) => {
  const d = loadDash(["app.js", "calls.js", "callpage.js"], {
    WingmanI18n: { lang: "en", t: (_l: string, k: string) => k, plural: (_l: string, k: string) => k },
    ...g,
  });
  d.run("announce = fail = () => {}"); // the live regions are not in this page
  return d;
};

test("calls are grouped by day, then the last week, then their month", () => {
  const d = page();
  const now = new Date(2026, 4, 20, 15).getTime(),
    at = (...a: [number, number, number, number]) => d.run(`callGroup(${new Date(...a).getTime()}, ${now})`);
  assert.equal(at(2026, 4, 20, 0), "day.today");
  assert.equal(at(2026, 4, 19, 23), "day.yesterday");
  assert.equal(at(2026, 4, 14, 1), "calls.week");
  assert.equal(at(2026, 4, 13, 23), "May");
  assert.equal(at(2025, 11, 3, 9), "December 2025");
});

test("the old tab names still open the right part of a call", () => {
  const d = page();
  assert.deepEqual({ ...d.run('normTab("missed")') }, { tab: "rate", missed: true });
  assert.deepEqual({ ...d.run('normTab("cards", "useful")') }, { tab: "rate", filter: "useful" });
  assert.deepEqual({ ...d.run('normTab("speed")') }, { tab: "details", sub: "speed" });
  assert.equal(d.run('normTab("nonsense").tab'), null);
});

test("one answer at a time: a second press while the first is saved does not rate the next answer", async () => {
  const gates = [deferred(), deferred()],
    sent: string[][] = [];
  const d = page({
    wingman: { setTag: (...a: string[]) => (sent.push(a), gates[sent.length - 1].promise) },
    CSS: { escape: (x: string) => x },
  });
  d.run(`state.id = "call"; state.calls = []; state.detail = { tags: { c0: "y" }, transcript: [], events: [], latency: [], summary: {},
    cards: ["c0", "c1", "c2"].map((id, i) => ({ id, t: i + 1, badge: "ai", say: "Answer " + i })) }; raterStart(state.detail, false)`);
  assert.deepEqual([...d.run("RATER.ids")], ["c1", "c2"], "rated answers are not asked again");
  const first = d.run('raterVote("y")');
  await d.run('raterVote("y")');
  assert.equal(sent.length, 1);
  gates[0].resolve({ cardsTotal: 3, rated: 2 });
  await first;
  assert.deepEqual(sent[0], ["call", "c1", "y"]);
  assert.equal(d.run("RATER.at"), 1);
  const second = d.run('raterVote("n")');
  gates[1].resolve({ cardsTotal: 3, rated: 3 });
  await second;
  assert.equal(d.run("RATER.at"), 2, "the walk ends after the last answer");
  d.run("raterStep(-1)");
  await d.run('raterVote("n")');
  assert.equal(sent.length, 2, "the same answer again is kept, not cleared");
});

test("a rating that fails to save stays on the same answer", async () => {
  const d = page({ wingman: { setTag: async () => Promise.reject(new Error("disk full")) } });
  d.run(`state.id = "call"; state.calls = []; state.detail = { tags: {}, transcript: [], events: [], latency: [], summary: {},
    cards: [{ id: "c1", t: 1, badge: "ai", say: "A" }] }; raterStart(state.detail, false)`);
  await d.run('raterVote("y")');
  assert.deepEqual([d.run("RATER.at"), d.run("RATER.busy"), d.run('"c1" in state.detail.tags')], [0, false, false]);
});

test("the share of the talk counts words, skips parts that were not heard, and is unknown with one side only", () => {
  const d = page();
  const share = (rows: object[]) => d.run(`talkShare(${JSON.stringify(rows)})`);
  assert.equal(
    share([
      { ch: "me", text: "one two three" },
      { ch: "them", text: "one" },
      { ch: "them", text: "", gap: { from: 1, to: 2 } },
    ]),
    75,
  );
  assert.equal(share([{ ch: "me", text: "alone here" }]), null);
  assert.equal(share([]), null);
});

test("the bar of who talked when: lines never overlap the next line or leave the bar", () => {
  const d = page();
  const t0 = 1_777_629_600_000;
  const line = (s: number, ch: string, n: number) => ({ t: t0 + s * 1000, ch, text: "word ".repeat(n) });
  const det = {
    meta: { startedAt: new Date(t0).toISOString() },
    summary: { durationMs: 100_000 },
    transcript: [line(0, "me", 200), line(50, "them", 5), line(99, "me", 500)],
  };
  const spans = [...d.run(`talkSpans(${JSON.stringify(det)}).spans`)] as { me: boolean; x: number; w: number }[];
  assert.deepEqual(
    spans.map((s) => [s.me, Math.round(s.x), Math.round(s.x + s.w)]),
    [
      [true, 0, 500],
      [false, 500, 520],
      [true, 990, 1000],
    ],
  );
});
