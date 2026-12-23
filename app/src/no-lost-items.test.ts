// A long meeting keeps every promise, decision, question and objection, in the saved record and in everything made from it.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { applyPatch } from "./session/patch.ts";
import { renderMemory } from "./session/render.ts";
import { CAPS } from "./session/caps.ts";
import { checkMemory, loadMemory, saveMemory } from "./session/store.ts";
import { buildExport } from "./session/export.ts";
import { followupFromMemory } from "./session/followup.ts";
import { mergeWrapFields } from "./summary-wrapup.ts";
import { parseSummary } from "./summary.ts";
import { emptyMemory, withArchive, type SessionMemory } from "./session/types.ts";

const require = createRequire(import.meta.url);
const memview = require("../shared/memview.js");
const lib = require("../dashboard/lib.cjs");

const n40 = Array.from({ length: 40 }, (_, i) => i + 1);
function long(word = (i: number) => String(i)): SessionMemory {
  let m = emptyMemory(1);
  for (const i of n40)
    m = applyPatch(
      m,
      {
        add: {
          commitments: [{ who: "Dana", what: `send item ${word(i)} end` }],
          decisions: [{ text: `decision ${word(i)} end` }],
          openQuestions: [{ asker: "Dana", text: `question ${word(i)} end` }],
          objections: [{ who: "Dana", text: `objection ${word(i)} end` }],
        },
      },
      { now: i },
    ).mem;
  return m;
}

test("40 of each kind: the live lists stay short, the record keeps all of them, in order", () => {
  const m = long();
  for (const k of ["commitments", "decisions", "openQuestions", "objections"] as const) {
    assert.equal(m[k].length, CAPS[k]);
    assert.deepEqual(
      withArchive(m)[k].map((x) => x.at),
      n40,
    );
  }
  assert.ok(checkMemory(JSON.parse(JSON.stringify(m))).ok);
  assert.ok(!renderMemory(m, 100_000).includes("decision 1 end"), "archived items do not grow the prompt");
  const again = applyPatch(m, { add: { decisions: [{ text: "decision 1 end" }] } }, { now: 99 });
  assert.equal(again.applied, false, "an archived item is not added twice");
  assert.equal(withArchive(applyPatch(m, { resolve: ["c1"] }, { now: 99 }).mem).commitments[0].status, "done");
});

test("summary, export, follow-up email and the after-call page list all of them", () => {
  const m = long();
  const w = mergeWrapFields(undefined, m, "en");
  assert.equal(w.nextSteps.length, 40);
  assert.equal(w.decisions.length, 40);
  assert.equal(w.openQuestions.length, 80, "questions and unhandled objections");
  for (const t of ["send item 1 end", "send item 40 end", "decision 1 end", "question 1 end"]) {
    assert.ok(w.followUpEmail.includes(t), t);
    assert.ok(followupFromMemory(m, "en").text.includes(t), t);
    assert.ok(memview.followupDraft(m).text.includes(t), t);
  }
  const root = mkdtempSync(join(tmpdir(), "wm-long-")),
    id = "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    dir = join(root, id);
  saveMemory(dir, m);
  writeFileSync(join(dir, "call.json"), JSON.stringify({ id, startedAt: "2026-05-01T10:00:00Z" }));
  assert.equal(loadMemory(dir).mem.archive?.decisions.length, 20);
  assert.equal(buildExport(dir).nextSteps.length, 40);
  writeFileSync(join(dir, "summary.json"), JSON.stringify({ v: 1, ...w }));
  assert.equal(buildExport(dir).decisions.length, 40);
  assert.equal(lib.getCall(root, id).callSummary.nextSteps.length, 40);
  assert.equal(parseSummary(w)?.nextSteps.length, 40);
  rmSync(root, { recursive: true });
});

test("the archive stays inside its byte limit, so the file stays readable, and what did not fit is counted", () => {
  let m = emptyMemory(1);
  const text = "א".repeat(290);
  for (let i = 0; i < 700; i++) m = applyPatch(m, { add: { decisions: [{ text: `${i} ${text}` }] } }, { now: i }).mem;
  assert.ok(Buffer.byteLength(JSON.stringify(m)) < 512 * 1024);
  assert.equal(m.archive!.decisions.length + m.archive!.dropped! + m.decisions.length, 700);
  assert.ok(m.archive!.dropped! > 0);
});
