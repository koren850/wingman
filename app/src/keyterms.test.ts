// The words sent to the speech service: one list, decided by the setting. "off" means that no name leaves the computer this way, also not the names from the plan.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { effectiveKeyterms } from "./providers/stt/index.ts";
import { loadSettings } from "./settings.ts";

const file = join(mkdtempSync(join(tmpdir(), "wm-kt-")), "terms.txt");
writeFileSync(file, "alpha\nDana\nbeta\n");
const plan = { who: "Dana Levi (Acme HR)", title: "Renewal" } as Parameters<typeof effectiveKeyterms>[1];
const S = (...set: string[]) =>
  loadSettings({ env: {}, userFile: "/nonexistent/x.yaml", argv: [`stt.keyterms.file=${file}`, ...set].flatMap((x) => ["--set", x]) }).settings;

test("keyterms off: nothing is sent, not even the names from the plan", () => {
  assert.deepEqual(effectiveKeyterms(S("stt.keyterms.enabled=off"), plan), []);
});

test("keyterms max 0 sends nothing; a cap keeps the plan's names first; no term twice", () => {
  assert.deepEqual(effectiveKeyterms(S("stt.keyterms.max=0"), plan), []);
  assert.deepEqual(effectiveKeyterms(S("stt.keyterms.max=2"), plan), ["Dana", "Levi"]);
  const all = effectiveKeyterms(S(), plan);
  assert.equal(all.filter((t) => t === "Dana").length, 1);
  assert.ok(
    ["Levi", "Acme", "alpha", "beta"].every((t) => all.includes(t)),
    all.join(),
  );
});

test("no plan: the list from the file", () => {
  assert.deepEqual(effectiveKeyterms(S(), undefined), ["alpha", "Dana", "beta"]);
});
