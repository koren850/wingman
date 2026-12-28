// The kinds of call from the plan to the summary: what each kind changes, and what it must never do. Offline, invented data, temp folders.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KINDS, chosenKind, emptyMemory, knownKind, userOnlyKind, type MemoryKind, type SessionMemory } from "./session/types.ts";
import { setMode } from "./session/patch.ts";
import { cleanDigest } from "./session/digest-file.ts";
import { saveMemory } from "./session/store.ts";
import { followupForCall } from "./session/followup.ts";
import { parseCustomModes } from "./pack.ts";
import { parseDigest } from "./digest.ts";
import { modeInstructions, modeSummaryShape } from "./moments/modes.ts";
import { isAgencyKind } from "./frame.ts";
import { frameFromMemory, kindGuidance, parseSummary } from "./summary.ts";
import { localWrapFields } from "./summary-wrapup.ts";

const req = createRequire(import.meta.url);
const Kinds = req("../shared/callkinds.js") as {
  KINDS: string[];
  USER_ONLY: string[];
  points(k: string, lang: string): string[];
};
const digestkey = req("../shared/digestkey.cjs") as typeof import("../shared/digestkey.cjs");
const memlib = req("../dashboard/memlib.cjs") as { afterCall(dir: string, id: string): { kind: string } | null };
const tmp = () => mkdtempSync(join(tmpdir(), "wm-kinds-"));
const CALL = "2026-01-02T10-00-00-000Z-abc123";
const withPromise = (kind: MemoryKind, extra: Partial<SessionMemory> = {}): SessionMemory => ({
  ...emptyMemory(1),
  kind,
  kindLocked: true,
  ver: 1,
  commitments: [{ id: "c1", who: "me", what: "send the notes", at: 1, status: "open" }],
  ...extra,
});

test("one list of kinds: the engine and the windows agree, also on the kinds that are never guessed", () => {
  assert.deepEqual(Kinds.KINDS, [...KINDS]);
  assert.deepEqual(Kinds.USER_ONLY, KINDS.filter(userOnlyKind));
});

test("a guess never sets practice coaching or a hiring interview; the user can", () => {
  for (const kind of ["interview", "hiring"] as const) {
    assert.equal(cleanDigest({ kind, agenda: ["one"] })?.kind, undefined, kind);
    assert.equal(setMode(emptyMemory(1), kind, 2)?.kind, kind);
  }
  assert.equal(cleanDigest({ kind: "project", agenda: ["one"] })?.kind, "project");
});

test("Prepare keeps the kind the user chose over the kind the model read in the text", () => {
  const reply = JSON.stringify({ kind: "client", agenda: ["one"] });
  assert.equal(parseDigest(reply, "one", "vendor")?.digest.kind, "vendor");
  assert.equal(parseDigest(reply, "one")?.digest.kind, "client");
});

test("choosing the kind after Prepare does not make the digest out of date; any other change does", () => {
  const dir = tmp();
  const brief = (notes: string[], who = "Dana") => `planId: "m1"\nwho: ${JSON.stringify(who)}\nnotes: ${JSON.stringify(notes)}\nmustCover: []\n`;
  const key = digestkey.inputsKey(brief(["ask about backups"]), dir);
  assert.equal(digestkey.inputsKey(brief(["Call kind: vendor", "ask about backups"]), dir), key);
  assert.equal(digestkey.inputsKey(brief([]), dir), digestkey.inputsKey(brief(["Call kind: team"]), dir));
  assert.notEqual(digestkey.inputsKey(brief(["ask about prices"]), dir), key);
  assert.notEqual(digestkey.inputsKey(brief(["ask about backups"], "Noa"), dir), key);
});

test("a custom mode says nothing about the kind: the prepared answers stay on", () => {
  const mem = setMode(emptyMemory(1), "renewal", 2, ["renewal"])!;
  assert.equal(mem.modeId, "renewal");
  assert.equal(chosenKind(mem), undefined);
  assert.equal(knownKind(mem), undefined);
  assert.equal(chosenKind(setMode(emptyMemory(1), "vendor", 2)!), "vendor");
});

test("a custom mode that already had the name of a newer kind is kept under another id", () => {
  const modes = parseCustomModes('- id: project\n  label: My projects\n  instructions: "Watch the owners."\n- id: client\n  instructions: "x"\n');
  assert.deepEqual(
    modes.map((m) => [m.id, m.label]),
    [["my-project", "My projects"]],
  );
});

test("a project meeting and a demo keep the prepared answers; a supplier, a one-to-one and a hiring interview do not", () => {
  for (const k of ["client", "support", "project", "present"]) assert.ok(isAgencyKind(k), k);
  for (const k of ["vendor", "team", "one2one", "hiring", "consult", "personal"]) assert.ok(!isAgencyKind(k), k);
});

test("a call whose kind nobody settled is not summarised as 'not a client call'", () => {
  const unknown = emptyMemory(1);
  assert.equal(kindGuidance(knownKind(unknown)), "");
  const withList: SessionMemory = { ...unknown, mustCover: [{ id: "m1", text: "budget", done: false }] };
  const frame = frameFromMemory(withList);
  assert.equal(frame?.checklist.length, 1);
  assert.equal(kindGuidance(frame?.kind), "");
  assert.match(kindGuidance(knownKind(setMode(unknown, "other", 2)!)), /NOT a call with/);
});

test("the owner of a next step keeps their name, also when their title has the word client in it", () => {
  const who = (w: string) => parseSummary({ nextSteps: [{ who: w, what: "reply" }] })?.nextSteps[0]!.who;
  assert.equal(who("Dana, client manager"), "Dana, client manager");
  for (const w of ["client", "the client", "Customer", "them", "לקוח", "הלקוח"]) assert.equal(who(w), "לקוח", w);
});

test("no follow-up message is made up for a private call, a hiring interview or a practice interview", () => {
  for (const kind of ["personal", "hiring", "interview"] as const) {
    const dir = tmp();
    saveMemory(dir, withPromise(kind));
    writeFileSync(join(dir, "transcript.jsonl"), "");
    assert.equal(followupForCall(dir).text, "", kind);
    assert.equal(localWrapFields(withPromise(kind), "en").followUpEmail, "", kind);
    assert.equal(modeSummaryShape(kind).followUp, false, kind);
  }
  const dir = tmp();
  saveMemory(dir, withPromise("one2one"));
  writeFileSync(join(dir, "transcript.jsonl"), "");
  assert.match(followupForCall(dir).text, /send the notes/);
});

test("hiring: the live rules and the summary both rule out scoring and protected topics", () => {
  for (const text of [modeInstructions("hiring"), kindGuidance("hiring")]) {
    assert.match(text, /never rate, rank or recommend/i);
    for (const w of ["age", "family", "pregnancy", "health", "religion", "origin", "military service"]) assert.ok(text.includes(w), w);
  }
});

test("after the call the window knows the kind, unless nobody ever said it", () => {
  const calls = tmp();
  const dir = join(calls, CALL);
  mkdirSync(dir);
  for (const [mem, want] of [
    [withPromise("vendor"), "vendor"],
    [withPromise("team", { kindLocked: false }), "team"],
    [withPromise("other", { kindLocked: false }), ""],
    [withPromise("other", { modeId: "renewal" }), ""],
  ] as const) {
    saveMemory(dir, mem);
    assert.equal(memlib.afterCall(calls, CALL)?.kind, want);
  }
});

test("every kind but 'personal' and 'other' offers points to cover in both languages, short enough for the form", () => {
  for (const k of KINDS) {
    const en = Kinds.points(k, "en"),
      he = Kinds.points(k, "he");
    assert.equal(en.length, he.length, k);
    if (k === "other" || k === "personal") assert.equal(en.length, 0);
    else assert.ok(en.length >= 3 && en.join("\n").length <= 600 && he.join("\n").length <= 600, k);
    assert.ok(en.every((p) => !/[\u0590-\u05ff]/.test(p)) && he.every((p) => /[\u0590-\u05ff]/.test(p)), k);
  }
});
