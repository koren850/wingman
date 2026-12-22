// The preparation of a meeting is kept: it survives a save that changes nothing, is not used once the plan or its files change, and its likely
// questions and meeting kind reach the call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanDigest, digestFileNear, readDigestNear, writeDigestFile } from "./session/digest-file.ts";

const require = createRequire(import.meta.url);
const { createPlanStore } = require("../tray/plans.cjs");
const { keyNear } = require("../shared/digestkey.cjs");

test("a digest is used until the plan or its files change", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-keep-"));
  try {
    const plans = createPlanStore({ dir, pdftotext: "" });
    const id = plans.create({ title: "Renewal", who: "Noa", context: "The licence renews in May." }).meeting.id;
    plans.files(id).addPaste("Support is included.");
    const { briefFile } = plans.exportBrief(id);
    const file = digestFileNear(briefFile);
    writeDigestFile(file, cleanDigest({ agenda: ["renewal"] })!, keyNear(file));
    const used = () => (plans.exportBrief(id), !!readDigestNear(briefFile));
    const unchanged = () => !plans.get(id).stale && used();

    plans.update(id, { title: "Renewal", who: "Noa", context: "The licence renews in May.", at: Date.now() + 3_600_000 });
    assert.ok(unchanged(), "saving the same text, or only a new time, keeps the preparation");

    for (const change of [
      () => plans.update(id, { context: "The licence renews in June." }),
      () => plans.files(id).addPaste("A second offer."),
      () => plans.files(id).remove(plans.files(id).list().files[0].id),
    ]) {
      writeDigestFile(file, cleanDigest({ agenda: ["renewal"] })!, (plans.exportBrief(id), keyNear(file)));
      assert.ok(unchanged());
      change();
      assert.equal(plans.get(id).stale, true);
      assert.equal(used(), false);
      assert.ok(existsSync(file), "the file stays until Prepare replaces it");
    }
    writeDigestFile(file, cleanDigest({ agenda: ["renewal"] })!);
    assert.ok(used(), "a digest of 0.0.2, with no key, is still used");
    assert.equal(dirname(file), dirname(briefFile));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a preparation made by 0.0.2 is kept after the upgrade, and is out of date once the meeting is edited", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-keep-"));
  try {
    const old = createPlanStore({ dir, pdftotext: "" });
    const id = old.create({ title: "Renewal", who: "Noa", context: "The licence renews in May." }).meeting.id;
    const file = digestFileNear(old.exportBrief(id).briefFile);
    writeDigestFile(file, cleanDigest({ agenda: ["renewal"] })!);
    const plans = createPlanStore({ dir, pdftotext: "" }); // the new version starts
    assert.equal(plans.get(id).stale, false);
    assert.deepEqual(readDigestNear(plans.exportBrief(id).briefFile)?.agenda, ["renewal"]);
    plans.update(id, { context: "The licence renews in June." });
    assert.equal(plans.get(id).stale, true);
    assert.equal(readDigestNear(plans.exportBrief(id).briefFile), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("likely questions keep their draft answers, and the meeting kind is kept except the practice mode", () => {
  const d = cleanDigest({ kind: "vendor", agenda: ["a"], likelyQuestions: [{ q: "When does it renew?", a: "In May." }, "Who signs?"] })!;
  assert.deepEqual(d.likelyQuestions, [{ q: "When does it renew?", a: "In May." }, { q: "Who signs?" }]);
  assert.equal(d.kind, "vendor");
  assert.equal(cleanDigest({ kind: "interview", agenda: ["a"] })!.kind, undefined);
});
