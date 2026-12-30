// The two pages of a saved call: the transcript as a chat and the meeting on one page (session/pages.ts), what saves them (export-cli.ts, the CLI) and the reader behind them.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExportError } from "./session/export.ts";
import { clockOf, summaryPage, transcriptPage } from "./session/pages.ts";
import { saveMemory } from "./session/store.ts";
import { readTranscript } from "./session/transcript.ts";
import { emptyMemory, type MemoryKind, type SessionMemory } from "./session/types.ts";

const APP = join(import.meta.dirname, "..");
const ID = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const T0 = Date.parse("2026-11-09T09:00:00.000Z");
const jl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + "\n").join("");
const EN = [
  { t: T0 + 4_000, ch: "them", spk: 1, text: "Hi, can you hear us?" },
  { t: T0 + 9_000, ch: "me", text: "Yes. Who is joining?" },
  { t: T0 + 15_000, ch: "them", spk: 1, text: "I am Noa, from the bakery." },
  { t: T0 + 20_000, ch: "them", spk: 2, text: "And I look after the website." },
  { t: T0 + 90_000, type: "gap", side: "them", from: T0 + 30_000, to: T0 + 75_000 },
  { t: T0 + 3_797_000, ch: "me", text: "I will send a plan." },
];
const HE = [
  { t: T0 + 4_000, ch: "them", text: "ההזמנות נכשלות ב-checkout בערך 5% מהזמן" },
  { t: T0 + 9_000, ch: "me", text: "הבנתי, אשלח תוכנית" },
];

type Opts = { rows?: object[]; kind?: MemoryKind; mem?: Partial<SessionMemory> | false; summary?: object | false; meta?: object; events?: object[] };
function withCall(o: Opts, run: (dir: string, calls: string) => void): void {
  const data = mkdtempSync(join(tmpdir(), "wm-pages-"));
  const dir = join(data, "calls", ID);
  mkdirSync(dir, { recursive: true });
  try {
    const meta = { id: ID, startedAt: "2026-11-09T09:00:00.000Z", endedAt: "2026-11-09T10:04:00.000Z", mode: "live", ...o.meta };
    writeFileSync(join(dir, "call.json"), JSON.stringify(meta, null, 2));
    writeFileSync(join(dir, "transcript.jsonl"), jl(o.rows ?? EN));
    writeFileSync(join(dir, "cards.jsonl"), jl([{ type: "speaker", spk: 1, name: "Noa" }]));
    writeFileSync(
      join(dir, "events.jsonl"),
      jl(
        o.events ?? [
          { t: T0, type: "plan.used", title: "Bakery kickoff" },
          { t: T0, type: "context.note", note: "Do not go below $4,000" },
        ],
      ),
    );
    if (o.mem !== false)
      saveMemory(dir, {
        ...emptyMemory(T0, o.kind ?? "client"),
        topic: { now: "Failed orders", history: [] },
        summary: "The long story of the call.",
        facts: [
          { id: "f1", text: "Orders fail on phones", at: T0, src: "call" },
          { id: "f2", text: "Their budget is tight", at: T0, src: "brief" },
          { id: "f3", text: "Ask for a deposit", at: T0, src: "user" },
        ],
        numbers: [{ id: "n1", what: "Failed orders", value: "5%", at: T0 }],
        objections: [{ id: "o1", who: "Noa", text: "It may be late", at: T0, handled: true }],
        mustCover: [{ id: "m1", text: "Who approves", done: false }],
        ...o.mem,
      });
    if (o.summary !== false)
      writeFileSync(
        join(dir, "summary.json"),
        JSON.stringify({
          v: 1,
          model: "scripted:summary",
          summary: ["Orders fail at checkout"],
          decisions: ["Fix the checkout first"],
          nextSteps: [
            { who: "אני", what: "Send a plan", when: "Thursday" },
            { who: "Speaker 2", what: "Send the log" },
          ],
          openQuestions: ["Is it ready before the holiday?"],
          followUpEmail: "Hi Noa,\nWe will start.",
          ...o.summary,
        }),
      );
    run(dir, join(data, "calls"));
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
}
/** The rows of the chat: class, name over it, text, time. */
const chat = (html: string) =>
  [...html.matchAll(/<li class="([^"]+)">(?:<p class="who"><bdi>([^<]*)<\/bdi><\/p>)?([\s\S]*?)<time>([^<]*)<\/time><\/li>/g)].map((m) => ({
    cls: m[1],
    who: m[2],
    text: m[3]!.replace(/<[^>]+>/g, ""),
    time: m[4],
  }));

test("transcript page: who said what and when, in order, with the user on their own side", () => {
  withCall({}, (dir) => {
    const html = transcriptPage(dir);
    assert.match(html, /<html lang="en" dir="ltr">/);
    assert.match(html, /<h1[^>]*>Bakery kickoff<\/h1>/);
    assert.match(html, /Monday,? 9 November 2026/);
    assert.match(html, /64 min/);
    assert.deepEqual(chat(html), [
      { cls: "s0 first", who: "Noa", text: "Hi, can you hear us?", time: "0:04" },
      { cls: "me first", who: "Dan", text: "Yes. Who is joining?", time: "0:09" },
      { cls: "s0 first", who: "Noa", text: "I am Noa, from the bakery.", time: "0:15" },
      { cls: "s1 first", who: "Speaker 2", text: "And I look after the website.", time: "0:20" },
      { cls: "gap", who: undefined, text: "The other side was not heard here for 0:45: the connection was lost.", time: "0:30" },
      { cls: "me first", who: "Dan", text: "I will send a plan.", time: "1:03:17" },
    ]);
  });
});

test("transcript page: a name stands once over several lines of one person", () => {
  const rows = [1, 2, 3].map((n) => ({ t: T0 + n * 1000, ch: "them", spk: 1, text: `Line number ${n}` }));
  withCall({ rows }, (dir) =>
    assert.deepEqual(
      chat(transcriptPage(dir)).map((r) => r.who),
      ["Noa", undefined, undefined],
    ),
  );
});

test("Hebrew call: the pages are right to left with Hebrew words, and English pieces keep their order", () => {
  const he = { summary: ["ההזמנות נכשלות ב-checkout"], decisions: ["קודם מתקנים"], nextSteps: [{ who: "אני", what: "לשלוח תוכנית" }], openQuestions: [] };
  withCall({ rows: HE, summary: he }, (dir) => {
    const t = transcriptPage(dir);
    assert.match(t, /<html lang="he" dir="rtl">/);
    assert.match(t, /<bdi dir="ltr">checkout<\/bdi>/);
    assert.deepEqual(
      chat(t).map((r) => r.who),
      ["הצד השני", "דן"],
    );
    const s = summaryPage(dir);
    assert.match(s, /<html lang="he" dir="rtl">/);
    assert.match(s, /<h2>החלטות<\/h2>/);
    assert.match(s, /<bdi>דן<\/bdi>/);
  });
});

test("call text cannot add HTML, load anything or turn the reading direction", () => {
  const bad = `<img src=x onerror="alert(1)"> & 'x' \u202egnp`;
  const plan = { t: T0, type: "plan.used", title: bad };
  const rows = [...EN, { t: T0 + 5_000_000, ch: "them", name: bad, text: bad }, { t: T0 + 5_000_001, ch: "them", text: `שלום ${bad}` }];
  const mem = { summary: bad, topic: { now: bad, history: [] }, roster: [{ id: "p1", name: bad, side: "them" as const, role: bad }] };
  withCall({ rows, events: [plan, { type: "context.note", note: bad }], mem, summary: { nextSteps: [{ who: bad, what: bad, when: bad }] } }, (dir) => {
    for (const html of [transcriptPage(dir), summaryPage(dir)]) {
      assert.doesNotMatch(html, /<img|<script|\u202e/);
      assert.match(html, /&lt;/);
      assert.match(html, /default-src 'none'; style-src 'unsafe-inline'/);
      assert.doesNotMatch(html, /https?:|src=[^x]|<link/);
    }
  });
});

test("summary page: the whole meeting, and the user's own notes apart from it", () => {
  withCall({}, (dir) => {
    const html = summaryPage(dir);
    const [meeting, mine] = html.split('<section class="mine">') as [string, string];
    for (const x of ["Failed orders", "Orders fail at checkout", "Fix the checkout first", "Send a plan", "Thursday", "Is it ready before the holiday?"])
      assert.ok(meeting.includes(x), x);
    for (const x of ["The long story of the call.", "Orders fail on phones", "Failed orders: 5%", "Noa: It may be late", "(answered)", "0:45 in total"])
      assert.ok(meeting.includes(x), x);
    assert.match(meeting, /<bdi>Dan<\/bdi>/);
    for (const x of ["Do not go below $4,000", "Ask for a deposit", "Who approves", "(not covered)"]) {
      assert.ok(mine.includes(x), x);
      assert.ok(!meeting.includes(x), `private: ${x}`);
    }
    assert.ok(!html.includes("Their budget is tight"), "what the user prepared about the other side is not on the page");
    const without = summaryPage(dir, { notes: false });
    for (const x of ['class="mine"', "$4,000", "deposit", "Who approves"]) assert.ok(!without.includes(x), x);
    assert.ok(without.includes("Fix the checkout first"));
  });
});

test("summary page: a hiring call or a one-to-one shows the summary only, not the free text of the call memory", () => {
  for (const kind of ["hiring", "one2one"] as const)
    withCall({ kind }, (dir) => {
      const html = summaryPage(dir);
      assert.ok(html.includes("Orders fail at checkout"));
      for (const x of ["The long story of the call.", "Orders fail on phones", "It may be late"]) assert.ok(!html.includes(x), `${kind}: ${x}`);
    });
});

test("summary page without an AI summary says so; with nothing at all it is an ExportError", () => {
  withCall({ summary: false }, (dir) => {
    const html = summaryPage(dir);
    assert.match(html, /without a full AI summary/);
    assert.equal(html.split("The long story of the call.").length, 2, "the same text is not there twice");
  });
  withCall({ summary: false, mem: false }, (dir) => assert.throws(() => summaryPage(dir), ExportError));
  withCall({ rows: [EN[4]!] }, (dir) => assert.throws(() => transcriptPage(dir), ExportError));
});

test("the corrected transcript is used only when the user chose it, and the page says so", () => {
  withCall({}, (dir) => {
    writeFileSync(join(dir, "transcript.corrected.jsonl"), jl([{ t: T0 + 1000, ch: "them", spk: 1, text: "The corrected words" }]));
    const uses = (c?: string) => {
      if (c !== undefined) writeFileSync(join(dir, "correction.json"), c);
      return readTranscript(dir).corrected;
    };
    assert.equal(uses(), false, "no choice yet");
    assert.equal(uses("{broken"), false);
    assert.equal(uses('{"use":false}'), false);
    assert.equal(uses('{"v":1,"use":true}'), true);
    const html = transcriptPage(dir);
    assert.deepEqual(chat(html), [{ cls: "s0 first", who: "Noa", text: "The corrected words", time: "0:01" }]);
    assert.match(html, /Corrected from the saved sound/);
  });
});

test("clockOf: minutes, then hours", () => {
  assert.deepEqual([-5, 0, 59_999, 247_000, 3_600_000].map(clockOf), ["0:00", "0:00", "0:59", "4:07", "1:00:00"]);
});

test("export-cli writes each file for the user only and says when there is nothing to save", () => {
  withCall({}, (dir, calls) => {
    const run = (req: object) => {
      const r = spawnSync(process.execPath, ["--import", "tsx", "src/export-cli.ts"], {
        cwd: APP,
        input: JSON.stringify(req),
        encoding: "utf8",
        env: { ...process.env, WINGMAN_DATA_DIR: join(calls, "..") },
      });
      return JSON.parse(r.stdout);
    };
    const out = join(calls, "..", "page.html");
    writeFileSync(out, "an older file", { mode: 0o644 });
    assert.deepEqual(run({ id: ID, fmt: "summary", out, notes: false }), { ok: true });
    assert.doesNotMatch(readFileSync(out, "utf8"), /\$4,000/);
    if (process.platform !== "win32") assert.equal(statSync(out).mode & 0o777, 0o600);
    assert.deepEqual(run({ id: ID, fmt: "transcript", out }), { ok: true });
    assert.match(readFileSync(out, "utf8"), /class="chat"/);
    assert.deepEqual(run({ id: ID, fmt: "constructor", out }), { ok: false, reason: "bad-input" });
    writeFileSync(join(dir, "transcript.jsonl"), "");
    assert.deepEqual(run({ id: ID, fmt: "transcript", out }), { ok: false, reason: "empty" });
  });
});
