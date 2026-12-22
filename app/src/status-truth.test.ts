// The status texts say what is true: "AI paused" only when the AI is paused, and each cause has its own words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describeRung } from "./health.ts";
import { pauseBar } from "./engine/rules.ts";

const require = createRequire(import.meta.url);
const { aiState } = require("../shared/memview.js");
const lib = require("../tray/lib.cjs");

test("AI state: only the pause and no-answer bars count, whatever else is on screen", () => {
  for (const id of ["disk", "disk-space", "sleep", "idle", "cost", "spend", "minutes", "ai-anthropic:x", "mic-device", "bluetooth", "stt-them", "lang"])
    for (const level of ["amber", "red"]) assert.equal(aiState({ [`health-${id}`]: level }), "ok", id);
  assert.equal(aiState({ "health-ladder": "amber" }), "ok", "a backup provider or a slow one");
  assert.equal(aiState({ "health-ladder": "red" }), "ok", "hearing or transcription is down, the AI is not paused");
  assert.equal(aiState({ "health-ai-paused": "amber" }), "paused");
  assert.equal(aiState({ "health-ai": "amber" }), "paused");
  assert.equal(aiState({ "health-ai-paused": "amber", "health-ladder": "red" }), "offline");
});

test("the pause bar: hour and call cap differ; a transcription outage is not an AI pause", () => {
  const base = { costPaused: undefined, rung: 0, usable: 1 };
  assert.equal(pauseBar({ ...base, why: "cap", costPaused: "hour-cap" }), "hour");
  assert.equal(pauseBar({ ...base, why: "cap", costPaused: "call-cap" }), "cap");
  assert.equal(pauseBar({ ...base, why: "down", rung: 4 }), undefined);
  assert.equal(pauseBar({ ...base, why: "down", rung: 4, usable: 0 }), "down");
  assert.equal(pauseBar({ ...base, why: "net", rung: 3, usable: 0 }), "net");
});

test("no-AI bar: a cap never sends the user to the internet or the key, and each failure names itself", () => {
  const down = ["no LLM provider usable"],
    text = (reasons: string[], lang: "he" | "en", kind?: string) => describeRung(3, reasons, false, lang, kind)!.text;
  assert.doesNotMatch(text(["LLM budget cap reached"], "en"), /internet|key/i);
  assert.doesNotMatch(text(["LLM budget cap reached"], "he"), /אינטרנט|מפתח/);
  assert.match(text(down, "en", "auth"), /refused the key/);
  assert.match(text(down, "en", "quota"), /out of credit/);
  assert.match(text(down, "en", "overload"), /overloaded/);
  assert.match(text(down, "en", "network"), /internet/);
  for (const k of ["auth", "quota", "overload"]) assert.match(text(down, "he", k), /ספק ה-AI/);
  assert.doesNotMatch(describeRung(4, ["other side's transcription is down"], false, "en")!.text, /internet|AI/);
});

test("menu bar state keeps the AI pause, and the warnings that cannot wait notify", () => {
  let s = lib.initialState();
  const step = (m: Record<string, unknown>) => {
    const next = lib.reduce(s, m);
    const n = lib.notifications(s, next, m, "en");
    s = next;
    return n.length;
  };
  assert.equal(step({ ev: "health", id: "ai-paused", level: "info", text: "AI paused" }), 0);
  assert.equal(s.health["ai-paused"].text, "AI paused");
  step({ ev: "health.clear", id: "ai-paused" });
  assert.equal(s.health["ai-paused"], undefined);
  assert.equal(step({ ev: "health", id: "quiet", level: "info", text: "quiet" }), 0);
  assert.equal(s.health.quiet, undefined);
  assert.equal(step({ ev: "health", id: "disk", level: "amber", text: "Cannot save" }), 1);
  assert.equal(step({ ev: "health", id: "disk", level: "amber", text: "Cannot save" }), 0, "once");
  assert.equal(step({ ev: "health", id: "spend", level: "amber", text: "cost" }), 0);
});
