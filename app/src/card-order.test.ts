// The card rows as a versioned stream: every row has a number, every card row a revision, and the window applies them in that order whichever way they came.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CallLog } from "./log.ts";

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
