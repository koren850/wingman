// Which number decides whether a card shows. One order, for every path: the user's own mode, then the user's own setting, then the built-in mode, then the default.
// What the user did in the call (feedback) and in earlier calls (learned) only raises it.
import "./test-setup.ts";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  capFor,
  decide,
  DEFAULT_SCHEDULER,
  newSchedulerState,
  schedulerConfig,
  thresholdFor,
  type ScheduledMoment,
  type SchedulerState,
} from "./moments/scheduler.ts";
import { setCustomMode } from "./moments/modes.ts";
import { loadSettings } from "./settings.ts";

afterEach(() => setCustomMode(undefined));
const kind = (k: SchedulerState["kind"]): SchedulerState => ({ ...newSchedulerState(1000), kind: k });
const cfgOf = (yaml: string, argv: string[] = []) => {
  const userFile = join(mkdtempSync(join(tmpdir(), "wm-pol-")), "s.yaml");
  writeFileSync(userFile, yaml);
  return schedulerConfig(loadSettings({ env: {}, userFile, argv }));
};

test("no setting of the user: the built-in mode decides, then the default", () => {
  const cfg = cfgOf("");
  assert.equal(thresholdFor("PROMPT", kind("client"), cfg), 1);
  assert.equal(thresholdFor("ANS", kind("personal"), cfg), 3);
  assert.equal(thresholdFor("ANS", newSchedulerState(1000), cfg), 2);
  assert.equal(capFor(kind("team"), cfg), 2);
});

test("a number that the user set holds in every built-in mode, for every kind of card", () => {
  const cfg = cfgOf("moments:\n  minValue: 3\n");
  for (const k of ["client", "support", "personal", "interview"] as const)
    for (const tag of ["PROMPT", "ANS", "CHECK", "STALL"] as const) assert.equal(thresholdFor(tag, kind(k), cfg), 3, `${k} ${tag}`);
  assert.equal(thresholdFor("ANS", kind("personal"), cfgOf("moments:\n  minValue: 2\n")), 2, "also when it asks for more help than the mode");
});

test("a map: the kinds that the user named hold, the rest stays with the mode; a named default leaves the two protecting kinds alone", () => {
  const one = cfgOf("moments:\n  minValue: { PROMPT: 3 }\n");
  assert.equal(thresholdFor("PROMPT", kind("client"), one), 3);
  assert.equal(thresholdFor("ANS", kind("personal"), one), 3);
  assert.equal(thresholdFor("CHECK", kind("client"), one), 1);
  const def = cfgOf("moments:\n  minValue: { default: 3 }\n");
  assert.equal(thresholdFor("PROMPT", kind("client"), def), 3);
  assert.equal(thresholdFor("STALL", kind("client"), def), 1);
  assert.equal(
    thresholdFor("PROMPT", kind("client"), cfgOf("", ["--set", "moments.minValue=2"])),
    2,
    "the command line counts as the user, also with the value of the default",
  );
});

test("the user's own mode wins over the general setting", () => {
  setCustomMode({ id: "weekly", label: "Weekly", instructions: "x", minValue: 1, maxPerMinute: 5 });
  const cfg = cfgOf("moments:\n  minValue: 3\ncards:\n  maxPerMinute: 1\n");
  assert.equal(thresholdFor("ANS", kind("team"), cfg), 1);
  assert.equal(capFor(kind("team"), cfg), 5);
});

test("the user's cards per minute wins over a built-in mode", () => {
  assert.equal(capFor(kind("personal"), cfgOf("cards:\n  maxPerMinute: 4\n")), 4);
  assert.equal(capFor(kind("interview"), cfgOf("cards:\n  maxPerMinute: 1\n")), 1);
});

test("learned and feedback raise what the user set, never lower it", () => {
  const cfg = cfgOf("moments:\n  minValue: 2\n");
  assert.equal(thresholdFor("PROMPT", { ...kind("client"), learn: { PROMPT: 1 } }, cfg), 3);
  assert.equal(thresholdFor("PROMPT", { ...kind("client"), learn: { PROMPT: -1 } }, cfg), 2);
  assert.equal(thresholdFor("PROMPT", { ...kind("client"), boost: { PROMPT: 3 } }, cfg), 3);
});

test("the decision says which number it used", () => {
  const m: ScheduledMoment = { tag: "PROMPT", value: 1, aim: "me", say: "Ask about the budget", why: "", more: [], source: "observer" };
  const d = decide(m, kind("client"), cfgOf("moments:\n  minValue: 2\n"));
  assert.deepEqual([d.action, d.reason, d.threshold], ["chip", "below-min-value", 2]);
  assert.equal(decide(m, kind("client"), DEFAULT_SCHEDULER).threshold, 1);
});
