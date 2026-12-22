// Placement contract: the scheduler decides hero or chip once, the row says it in one field, and the answer window never makes a chip the main card by itself.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { validateRowV2 } from "./engine/cards-v2.ts";

const { Board, placementOf } = createRequire(import.meta.url)("../overlay/v2.js");
const T = 1_800_000_000_000;
const row = (id: string, over: Record<string, unknown> = {}) => ({
  type: "card",
  id,
  turnId: "q1",
  badge: "ai",
  question: "",
  say: `Line ${id}`,
  facts: [],
  at: T,
  kind: "answer",
  value: 2,
  ...over,
});

test("a chip on an empty board stays a chip: apply, a late update, time, and the hero leaving", () => {
  const b = new Board();
  b.apply(row("c", { placement: "chip", placementWhy: "low-confidence" }), T);
  assert.equal(b.heroId, "", "a chip does not take an empty hero seat");
  assert.equal(b.chips.length, 1, "and it is still on the board");
  b.apply(row("c", { placement: "chip", why: "added later" }), T + 500);
  assert.equal(b.heroId, "", "a late update does not promote it");
  b.apply(row("h", { placement: "hero", at: T + 1000 }), T + 1000);
  assert.equal(b.heroId, "h");
  b.apply(row("h", { withdraw: true }), T + 2000);
  assert.equal(b.heroId, "", "the hero left: the chip does not move up");
  b.tick(T + 3000);
  assert.equal(b.heroId, "");
});

test("a chip becomes the main card only when the user picks it, also after undo", () => {
  const b = new Board();
  b.apply(row("c", { placement: "chip" }), T);
  b.remove("c", "dismissed", T + 1000);
  b.restoreLast(T + 2000);
  assert.equal(b.heroId, "", "undo brings it back as the chip it was");
  assert.equal(b.promote("c"), true);
  assert.equal(b.heroId, "c");
  b.apply(row("c", { placement: "chip", why: "more" }), T + 3000);
  assert.equal(b.heroId, "c", "an update does not take away what the user picked");
});

test("a card that was the hero and was outranked can come back when the seat is free", () => {
  const b = new Board();
  b.apply(row("a", { placement: "hero" }), T);
  b.apply(row("k", { placement: "hero", kind: "check", badge: "careful", at: T + 10 }), T + 10);
  assert.equal(b.heroId, "k");
  b.remove("k", "dismissed", T + 20);
  assert.equal(b.heroId, "a");
});

test("saved calls: rows from before the field keep their meaning", () => {
  assert.equal(placementOf(row("x")), "hero");
  assert.equal(placementOf(row("x", { chip: true })), "chip");
  assert.equal(placementOf(row("x", { dim: true })), "hero", "dim alone also meant 'you already spoke'");
  assert.equal(placementOf(row("x", { placement: "hero", chip: true })), "hero");
  assert.equal(placementOf(row("x", { placement: "sideways" })), "hero");
});

test("details show once when a row carries them in both fields", () => {
  const b = new Board();
  const e = b.apply(row("d", { more: ["Two backups a day", "Kept 30 days"], facts: ["Two backups a day", "Kept 30 days"] }), T);
  assert.deepEqual(e.detail, ["Two backups a day", "Kept 30 days"]);
  assert.deepEqual(b.apply(row("f", { facts: ["Only here"] }), T).detail, ["Only here"]);
  assert.deepEqual(b.apply(row("r", { more: ["Same", "Same "] }), T).detail, ["Same"]);
});

test("the row schema knows the field", () => {
  assert.deepEqual(validateRowV2(row("x", { placement: "chip", placementWhy: "value-1" })), []);
  assert.deepEqual(validateRowV2(row("x", { placement: "side" })), ["placement"]);
});

test("details: two amounts both stay, in either order; a repeated line and a line marked as cut show once", () => {
  const detail = (more: string[], facts: string[] = []) => {
    const b = new Board();
    b.apply({ id: "a", kind: "answer", value: 2, say: "Review both", more, facts }, 1000);
    return b.hero.detail;
  };
  for (const pair of [
    ["Cost $50", "Cost $500"],
    ["Order 5", "Order 50"],
    ["Rate 4.5", "Rate 4.55"],
    ["Due 1 May", "Due 1 May 2027"],
    ["אחסון 50 ₪", "אחסון 50 ₪ לחודש"],
  ]) {
    assert.deepEqual(detail(pair), pair);
    assert.deepEqual(detail([...pair].reverse()), [...pair].reverse());
  }
  assert.deepEqual(detail(["Cost  $50"], ["cost $50", "Cost $500"]), ["Cost  $50".replace("  ", " "), "Cost $500"]);
  assert.deepEqual(detail(["Backups run every…"], ["Backups run every night"]), ["Backups run every night"]);
  assert.deepEqual(detail(["Backups run every night"], ["Backups run every…"]), ["Backups run every night"]);
});
