// "What's new" on Home after an update (tray/whats-new.cjs, tray/upgrade.cjs whatsNew).
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";

const require = createRequire(import.meta.url);
const { startMarker, whatsNew, writeMarker } = require("../tray/upgrade.cjs");
const news = require("../tray/whats-new.cjs");

test("this version has its lines: one to three short ones, in both languages", () => {
  assert.equal(news.version, JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version, "write tray/whats-new.cjs for the new version");
  assert.ok(news.en.length >= 1 && news.en.length <= 3);
  assert.equal(news.he.length, news.en.length);
  for (const l of [...news.en, ...news.he]) assert.ok(l.length <= 120, l);
  for (const l of news.he) assert.match(l, /[א-ת]/);
});

test("shown after an update until it was closed, and never on a new install", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wm-news-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = (data: string, version: string) => whatsNew({ dataDir: join(dir, data), version, news: { version: "0.0.8", en: ["a"], he: ["א"] } });
  mkdirSync(join(dir, "old", "calls", "c1"), { recursive: true });
  writeFileSync(join(dir, "old", "calls", "c1", "call.json"), "{}");
  for (const d of ["old", "new"]) startMarker(join(dir, d), join(dir, "no-settings.yaml"), "0.0.8");
  assert.deepEqual(at("old", "0.0.8").due(), { version: "0.0.8", en: ["a"], he: ["א"] });
  assert.equal(at("new", "0.0.8").due(), null);
  at("old", "0.0.8").done();
  assert.equal(at("old", "0.0.8").due(), null);
  assert.deepEqual(at("new", "0.0.9").due(), { version: "0.0.9", en: [], he: [] }, "lines of another version are not shown as new");
  mkdirSync(join(dir, "before"));
  writeMarker(join(dir, "before"), { used: false, sound: "0.0.5" }); // written by a version without this card
  assert.equal(at("before", "0.0.8").due().version, "0.0.8");
});
