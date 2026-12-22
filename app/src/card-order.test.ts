// The card rows as a versioned stream: every row has a number, every card row a revision, and the window applies them in that order whichever way they came.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CallLog } from "./log.ts";
import { exposuresOf, shownIn } from "../qa/exposure.ts";

const require = createRequire(import.meta.url);
const R = require("../overlay/resilient.cjs");
const V = require("../overlay/v2.js");
type Row = Record<string, unknown>;
const T = 1_800_000_000_000;
const card = (id: string, n: number, o: Row = {}): Row => ({
  t: T + n,
  type: "card",
  schema: 2,
  seq: n,
  rev: 1,
  id,
  kind: "answer",
  value: 3,
  say: `say ${id}`,
  at: T + n,
  ...o,
});
/** Plays rows on the window's board as main.cjs and the page do. */
function board(rows: Row[], pins: string[] = []) {
  const b = new V.Board();
  b.setPins(pins);
  for (const r of rows) b.apply(r, T + 1000);
  return b;
}

test("the log numbers every row and counts the revisions of each card; both paths carry the same row", () => {
  const log = new CallLog({});
  const pipe: Row[] = [];
  log.onCardRow = (r) => void pipe.push(r);
  log.write("cards", { type: "card", id: "a", say: "one" });
  log.write("cards", { type: "speaker", spk: 1 });
  log.write("cards", { type: "card", id: "b", say: "x" });
  log.write("cards", { type: "card", id: "a", say: "two" });
  log.write("transcript", { text: "hi" });
  const disk = readFileSync(join(log.dir, "cards.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Row);
  assert.deepEqual(disk, JSON.parse(JSON.stringify(pipe)));
  assert.deepEqual(
    disk.map((r) => [r.schema, r.seq, r.rev]),
    [
      [2, 1, 1],
      [2, 2, undefined],
      [2, 3, 1],
      [2, 4, 2],
    ],
  );
  assert.equal(JSON.parse(readFileSync(join(log.dir, "transcript.jsonl"), "utf8")).seq, undefined);
});

test("a page reload late in a call: a card that was closed long ago does not come back, a pinned one does", () => {
  const disk = [card("old", 1), card("pin", 2)];
  for (let i = 3; i < 400; i++) disk.push(card("live", i, { rev: i }));
  disk.push(card("old", 400, { rev: 2, closes: "answered" }), card("pin", 401, { rev: 2, closes: "answered" }));
  const pipe = disk.slice(-300); // what the window still has in memory: the close, not the card
  const rows = R.mergeRows(disk, pipe);
  assert.equal(rows.length, disk.length);
  const b = board(rows, ["pin"]);
  assert.notEqual(b.cards.get("old")?.state, "live");
  assert.equal(b.cards.get("pin")?.state, "live");
});

test("rows that only one path has are kept, in order; rows of older calls without numbers keep the disk order", () => {
  const all = [card("a", 1), card("a", 2, { rev: 2 }), card("b", 3)];
  assert.deepEqual(
    R.mergeRows([all[0], all[2]], [all[1], all[2]]).map((r: Row) => r.seq),
    [1, 2, 3],
  );
  const legacy = [
    { t: 1, id: "a" },
    { t: 2, id: "b" },
  ];
  assert.deepEqual(
    R.mergeRows(legacy, [legacy[1], { t: 3, id: "c" }]).map((r: Row) => r.id),
    ["a", "b", "c"],
  );
});

test("live: a row counts once, and a late older revision of a card is refused", () => {
  const o = new R.RowOrder();
  assert.equal(o.admit(card("a", 1)), true);
  assert.equal(o.admit(card("a", 1)), false, "the other path");
  assert.equal(o.admit(card("a", 5, { rev: 3, withdraw: true })), true);
  assert.equal(o.admit(card("a", 4, { rev: 2 })), false, "a stale update does not bring a withdrawn card back");
  assert.equal(o.admit({ schema: 2, seq: 2, type: "speaker", spk: 1 }), true, "a late row of another kind still counts");
  assert.equal(o.admit({ t: 1, id: "x" }), true);
  assert.equal(o.admit({ t: 1, id: "x" }), false);
  o.clear();
  assert.equal(o.admit(card("a", 1)), true);
});

// ---- what the window showed ----
test("places: only changes are written, a covered window covers every card, a card that left is gone", () => {
  const b = board([card("a", 1), card("n", 2, { kind: "fact", say: "f" })]);
  const first = V.placesOf(b);
  assert.deepEqual(V.placeChanges(new Map(), first), [
    { id: "a", rev: 1, place: "main" },
    { id: "n", rev: 1, place: "chip" },
  ]);
  assert.deepEqual(V.placeChanges(first, V.placesOf(b)), []);
  assert.deepEqual(V.placeChanges(first, V.placesOf(b, { open: (id: string) => id === "a" })), [{ id: "a", rev: 1, place: "expanded" }]);
  assert.deepEqual(
    [...V.placesOf(b, { cover: true }).values()].map((x: Row) => x.place),
    ["covered", "covered"],
  );
  b.apply(card("a", 3, { rev: 2, withdraw: true }), T + 2000);
  assert.deepEqual(V.placeChanges(first, V.placesOf(b)), [{ id: "a", rev: 1, place: "gone" }]);
});

test("places: a page can only send ids, revisions and known places; nothing is written for a deleted call", () => {
  const ok = { id: "a", rev: 1, place: "main" };
  assert.deepEqual(V.cleanPlaces([{ ...ok, say: "secret" }, { ...ok, place: "x" }, { ...ok, id: 5 }, { ...ok, rev: -1 }, null]), [ok]);
  assert.deepEqual(V.cleanPlaces("x"), []);
  const { writeExposure } = require("../overlay/act.cjs");
  const dir = mkdtempSync(join(tmpdir(), "wm-exp-"));
  assert.equal(writeExposure(dir, [ok], T).ok, true);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "exposure.jsonl"), "utf8")), { v: 1, t: T, ...ok });
  rmSync(dir, { recursive: true });
  assert.equal(writeExposure(dir, [ok], T).ok, false);
  assert.equal(existsSync(dir), false, "the folder of a deleted call is not made again");
});

test("the record gives back what was visible and when; a call without one is unknown, not unseen", () => {
  const x = (t: number, o: Row) => ({ v: 1, t, ...o });
  const got = shownIn(
    [
      x(0, { window: "shown" }),
      x(10, { id: "a", rev: 1, place: "main" }),
      x(20, { window: "hidden" }),
      x(30, { window: "shown" }),
      x(40, { id: "a", rev: 2, place: "chip" }),
      x(50, { id: "a", rev: 2, place: "gone" }),
    ],
    99,
  );
  assert.deepEqual(got!.get("a"), [
    { rev: 1, place: "main", fromMs: 10, toMs: 20 },
    { rev: 1, place: "covered", fromMs: 20, toMs: 30 },
    { rev: 1, place: "main", fromMs: 30, toMs: 40 },
    { rev: 2, place: "chip", fromMs: 40, toMs: 50 },
  ]);
  assert.equal(shownIn([], 99), undefined);
});

test("evaluation: the details of a card count as sent, not as visible, because they are behind More", () => {
  const [e] = exposuresOf([{ ...card("a", 0, { more: ["the price is 40 dollars"] }), atMs: 0, id: "a" }], 5000);
  assert.equal(e!.revisions[0]!.text, "say a");
  assert.match(e!.delivered[0]!.text, /40 dollars/);
});
