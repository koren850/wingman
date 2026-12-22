// Deleting a prepared meeting removes its text everywhere; "Stop and delete" cuts a running summary; notifications carry no names;
// the Clear key empties the board but Restore still works.
import { setupEngine } from "./testkit/engine-inproc.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const D = require("../dashboard/lib.cjs");
const { createPlanStore } = require("../tray/plans.cjs");
const lib = require("../tray/lib.cjs");
const V = require("../overlay/v2.js");

const allText = (dir: string): string =>
  readdirSync(dir)
    .map((n) => join(dir, n))
    .map((f) => (statSync(f).isDirectory() ? allText(f) : readFileSync(f, "utf8")))
    .join("\n");

test("a deleted or expired meeting leaves nothing of its notes in the briefs folder, old recent entries included", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-recent-"));
  let now = 1_800_000_000_000;
  const store = createPlanStore({ dir, now: () => now });
  const save = (who: string, notes: string, withId = true) => {
    const id = store.create({ who, goal: "renewal", notes }).meeting.id;
    const file = join(dir, "recent.json");
    let list = [];
    try {
      list = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      /* first */
    }
    writeFileSync(file, JSON.stringify(D.recentAdd(list, { who, goal: "renewal", notes, mustCover: "", ...(withId ? { id } : {}) })));
    return id;
  };
  const a = save("Noa Berg", "MARKER-A"),
    b = save("Old Entry", "MARKER-B", false); // written by 0.0.2: no id
  save("Kept Person", "MARKER-KEPT");
  store.remove(a);
  store.remove(b);
  assert.doesNotMatch(allText(dir), /MARKER-A|MARKER-B/);
  assert.match(allText(dir), /MARKER-KEPT/);
  now += 200 * 24 * 3600_000;
  store.list(); // the housekeeping
  assert.doesNotMatch(allText(dir), /MARKER-KEPT/);
});

test("stop-delete while already stopping aborts the summary; before that it does not need to", async () => {
  const e = await setupEngine();
  after(() => e.stop());
  const control = await import("./engine/control.ts");
  const { lifecycle } = await import("./engine/lifecycle.ts");
  const { st } = await import("./engine/state.ts");
  const { transition } = await import("./engine/phase.ts");
  let cut = 0;
  lifecycle.skipSummaryNow = () => void cut++;
  lifecycle.shutdown = async () => {};
  control.runControlCommand("stop-delete");
  assert.equal(cut, 0);
  transition("closing"); // Stop was pressed: the call is shutting down
  control.runControlCommand("stop-delete");
  assert.equal(cut, 1);
  assert.equal(st.call.discardNow, true);
});

test("the client notification names nobody, and Hide all has its own key", () => {
  const before = lib.initialState(),
    after = lib.reduce(before, { ev: "propose", title: "Quartzfield" });
  for (const lang of ["en", "he"]) assert.doesNotMatch(JSON.stringify(lib.notifications(before, after, { ev: "propose" }, lang)), /Quartzfield/);
  assert.ok(lib.KEYS.hide && !lib.OVERLAY_KEYS.includes(lib.KEYS.hide));
});

test("Clear empties the card and the chips; Restore brings the main card back first", () => {
  const board = new V.Board(),
    at = 1_000_000;
  const row = (id: string, t: number) => ({ type: "card", id, say: "Say " + id, kind: "answer", value: 2, at: t });
  for (const [i, id] of ["a", "b", "c"].entries()) board.apply(row(id, at + i), at + i);
  const main = board.hero.id;
  board.dismissAll(at + 10);
  assert.equal(board.hero, null);
  assert.equal(board.chips.length, 0);
  assert.equal(board.restoreLast(at + 11).id, main);
  assert.equal(board.hero.id, main);
});
