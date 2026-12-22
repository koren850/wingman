// "Last time" facts attach only to a person who is surely the same one: one client's business never shows on another client's call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pastFactsFor, summarizeCall, type PeopleIndex } from "./session/people.ts";
import { emptyMemory } from "./session/types.ts";

const rec = (name: string, company: string, topic: string) => ({
  name,
  calls: [{ id: `01-${company}`, at: 5, topic, company, promises: [{ who: "me", text: `send ${company} the discount` }], kw: topic.toLowerCase().split(" ") }],
});
function withIndex(people: PeopleIndex["people"], run: (file: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "wm-past-"));
  try {
    const file = join(dir, "people.json");
    writeFileSync(file, JSON.stringify({ v: 1, people, done: [] }));
    run(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const facts = (file: string, who: string, about: string[] = []) => pastFactsFor([who.replace(/\s*\(.*\)/, "")], { file, who, about }).map((f) => f.text);

test("another company's person of the same first or full name gets nothing", () => {
  withIndex({ "dana levi": rec("Dana Levi", "Acme", "renewal price dispute") }, (file) => {
    assert.deepEqual(facts(file, "Dana (Globex)", ["renewal price"]), []);
    assert.deepEqual(facts(file, "Dana Levi (Globex)"), []);
    assert.deepEqual(facts(file, "Dana"), [], "a first name alone, with nothing in common");
    assert.equal(facts(file, "Dana Levi").length, 2);
    assert.match(facts(file, "Dana (Acme)")[0], /send Acme/);
    assert.match(facts(file, "Dana", ["the renewal"])[1], /^Last time with Dana Levi:/);
  });
});

test("two stored people of one first name: none without a company, the right one with it", () => {
  withIndex({ "dana levi": rec("Dana Levi", "Acme", "renewal price"), "dana cohen": rec("Dana Cohen", "Globex", "renewal terms") }, (file) => {
    assert.deepEqual(facts(file, "Dana"), []);
    assert.deepEqual(facts(file, "Dana", ["renewal"]), []);
    const g = facts(file, "Dana (Globex)");
    assert.ok(g.length && g.every((t) => !t.includes("Acme")), String(g));
  });
});

test("the company in the plan's brackets is stored with the person", () => {
  const m = emptyMemory(0);
  m.roster.push({ id: "p1", name: "Dana Levi", side: "them" });
  m.facts.push({ id: "f1", text: "On this call: Dana Levi (Acme), Noam", at: 0, src: "brief" });
  m.topic.now = "Renewal";
  assert.equal(summarizeCall("01A", 1, m)!.company("Dana Levi"), "Acme");
});
