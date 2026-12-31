// "auto" follows the system language everywhere; an install that already showed Hebrew keeps it; the consent line follows the call language.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { loadSettings, resolveUiLanguage } from "./settings.ts";
import { ht } from "./htext.ts";

const require = createRequire(import.meta.url);
const { uiLanguageOf } = require("../tray/lib.cjs");
const { startMarker, keepHebrew, MARKER } = require("../tray/upgrade.cjs");

const both = (ui: "auto" | "he" | "en", stt: string) => [
  resolveUiLanguage({ ui: { language: ui }, stt: { language: stt } } as never),
  uiLanguageOf({ "ui.language": ui, "stt.language": stt }),
];

test("auto follows the system language in the engine and the menu bar", () => {
  const was = process.env.WINGMAN_SYSTEM_LOCALE;
  try {
    for (const [locale, stt, want] of [
      ["en-US", "multi", "en"],
      ["he-IL", "multi", "he"],
      ["iw", "he", "he"],
      ["he-IL", "en", "en"],
      ["de-DE", "multi", "en"],
      ["", "multi", "he"],
    ]) {
      process.env.WINGMAN_SYSTEM_LOCALE = locale;
      assert.deepEqual(both("auto", stt), [want, want], `${locale} ${stt}`);
    }
    process.env.WINGMAN_SYSTEM_LOCALE = "en-US";
    assert.deepEqual(both("he", "en"), ["he", "he"]);
  } finally {
    if (was === undefined) delete process.env.WINGMAN_SYSTEM_LOCALE;
    else process.env.WINGMAN_SYSTEM_LOCALE = was;
  }
});

async function run(used: "settings" | "calls" | "new", values: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "wm-up-")),
    settings = join(dir, "settings.yaml"),
    data = join(dir, "data");
  if (used === "settings") writeFileSync(settings, "");
  if (used === "calls") {
    mkdirSync(join(data, "calls", "c1"), { recursive: true });
    writeFileSync(join(data, "calls", "c1", "call.json"), "{}");
  }
  const written: string[] = [];
  const o = {
    dataDir: data,
    read: async () => ({ ok: true, values }),
    write: async (k: string, v: string) => (written.push(`${k}=${v}`), { ok: true }),
  };
  startMarker(data, settings, "0.0.3");
  await keepHebrew(o);
  writeFileSync(settings, "");
  startMarker(data, settings, "0.0.3"); // the second start
  await keepHebrew(o);
  const marker = JSON.parse(readFileSync(join(data, MARKER), "utf8"));
  rmSync(dir, { recursive: true, force: true });
  return { written, marker };
}

test("an install already in use keeps Hebrew, written once; a new one is left to follow the system", async () => {
  const auto = { "ui.language": "auto", "stt.language": "multi" };
  assert.deepEqual((await run("settings", auto)).written, ["ui.language=he"]);
  assert.deepEqual((await run("calls", auto)).written, ["ui.language=he"]);
  assert.deepEqual((await run("new", auto)).written, []);
  assert.deepEqual((await run("calls", { "ui.language": "en", "stt.language": "multi" })).written, []);
  assert.deepEqual((await run("calls", { "ui.language": "auto", "stt.language": "en" })).written, []);
});

test("the consent line has a built-in text per language and a user's own text stays valid", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-consent-")),
    userFile = join(dir, "settings.yaml");
  writeFileSync(userFile, "");
  assert.equal(loadSettings({ userFile, env: {}, argv: [] }).settings.privacy.consentText, "");
  writeFileSync(userFile, 'privacy:\n  consentText: "This call is being noted."\n');
  assert.equal(loadSettings({ userFile, env: {}, argv: [] }).settings.privacy.consentText, "This call is being noted.");
  rmSync(dir, { recursive: true, force: true });
  for (const k of ["consent.line", "consent.line.sound"] as const) {
    assert.ok(!/[֐-׿]/.test(ht("en", k)));
    assert.ok(/[֐-׿]/.test(ht("he", k)));
  }
  assert.match(ht("en", "consent.line.sound"), /recording/);
});
