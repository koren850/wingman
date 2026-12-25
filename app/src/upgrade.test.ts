// An upgrade must not lose or refuse what an earlier version wrote. data/test/upgrade-0.0.2/ is frozen as 0.0.2 wrote it: every setting set to a
// value of its own, every allowed value of each option, a profile, a prepared meeting, one saved call and the people list. Do not edit the
// fixtures to make this pass: a removed setting goes into RETIRED_KEYS (src/settings.ts), and a removed option value needs a mapping there.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import YAML from "yaml";
import { ROOT } from "./env.ts";
import { RETIRED_KEYS, flatten, loadSettings, unflatten } from "./settings.ts";
import { parseProfile } from "./profile.ts";
import { loadMemory } from "./session/store.ts";
import { readIndex } from "./session/people.ts";

const require = createRequire(import.meta.url);
const { createPlanStore } = require("../tray/plans.cjs");
const dash = require("../dashboard/lib.cjs");

const OLD = join(ROOT, "data", "test", "upgrade-0.0.2");
const CALL = "01KBZ0000000000000000000AA";
const snapshot = (dir: string) =>
  (readdirSync(dir, { recursive: true }) as string[])
    .sort()
    .filter((f) => statSync(join(dir, f)).isFile())
    .map((f) => [f, readFileSync(join(dir, f), "utf8")]);
function copy(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "wm-upgrade-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(OLD, dir, { recursive: true });
  return dir;
}

/** Values of the fixture that no longer exist, and what counts instead: Soniox was removed, and its model with it. */
const REPLACED: Record<string, unknown> = { "stt.provider": "deepgram", "stt.model": "nova-3" };

test("0.0.2 settings: a file with every setting loads, keeps every value that still exists and is not rewritten", (t) => {
  const file = join(copy(t), "settings.yaml");
  const before = readFileSync(file, "utf8");
  const now = flatten(loadSettings({ userFile: file, env: {} }).settings);
  for (const [k, v] of Object.entries(REPLACED)) assert.equal(now[k], v, k);
  for (const [k, v] of Object.entries(flatten(YAML.parse(before))))
    if (!RETIRED_KEYS.has(k) && !(k in REPLACED))
      assert.deepEqual(/^(budget\.prices|moments\.minValue)/.test(k) ? { ...Object(now[k]), ...Object(v) } : v, now[k], k); // tables merge over the defaults
  assert.equal(readFileSync(file, "utf8"), before);
});

test("0.0.2 settings: every key and every option value of that version is still accepted", (t) => {
  const keys = JSON.parse(readFileSync(join(OLD, "keys.json"), "utf8")) as Record<string, string[] | null>;
  const file = join(copy(t), "one.yaml");
  const now = flatten(loadSettings({ userFile: join(OLD, "none"), env: {} }).settings);
  for (const [k, values] of Object.entries(keys)) {
    assert.ok(k in now || RETIRED_KEYS.has(k), `${k} was removed: add it to RETIRED_KEYS`);
    for (const value of values ?? []) {
      if (value === "script") continue; // the offline test double
      writeFileSync(file, YAML.stringify(unflatten({ [k]: k === "stt.fallback" ? [value] : value })));
      assert.doesNotThrow(() => loadSettings({ userFile: file, env: {} }), `${k}: ${value}`);
    }
  }
});

test("0.0.2 data: the profile, a prepared meeting, a saved call and the people list load with their content, unchanged on disk", (t) => {
  const dir = copy(t);
  const before = snapshot(dir);
  const read = (f: string) => readFileSync(join(dir, f), "utf8");

  const profile = parseProfile(read("profile.yaml"));
  assert.deepEqual(profile, YAML.parse(read("profile.yaml")));

  const meeting = JSON.parse(read("briefs/plans/mupgrade1/meeting.json"));
  const [listed] = createPlanStore({ dir: join(dir, "briefs"), readOnly: true, now: () => meeting.updatedAt }).list();
  for (const [k, v] of Object.entries(meeting)) assert.deepEqual(listed[k], v, k);

  const call = join(dir, "calls", CALL);
  const memory = loadMemory(call);
  assert.equal(memory.status, "ok", memory.detail);
  assert.deepEqual(memory.mem, JSON.parse(read(`calls/${CALL}/session.json`)));
  const summary = dash.getCall(join(dir, "calls"), CALL).callSummary,
    saved = JSON.parse(read(`calls/${CALL}/summary.json`));
  for (const k of ["summary", "decisions", "openQuestions", "followUpEmail"]) assert.deepEqual(summary[k], saved[k], k);
  assert.deepEqual(
    summary.nextSteps.map((s: { what: string }) => s.what),
    saved.nextSteps.map((s: { what: string }) => s.what),
  );
  assert.deepEqual(
    dash.listCalls(join(dir, "calls")).map((r: { id: string }) => r.id),
    [CALL],
  );

  const people = readIndex(join(dir, "people.json"));
  assert.deepEqual(people, JSON.parse(read("people.json")));

  assert.deepEqual(snapshot(dir), before, "reading rewrites nothing");
});
