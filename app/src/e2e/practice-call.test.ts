// The Hebrew practice call must show answers: the real engine plays data/demo/demo-call.json with the practice profile, as the app does.
// Its questions once had no question marks, so the call ran without one answer card.
import "../test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../env.ts";
import { silentWav } from "../../scripts/demo.ts";
import { tsx } from "../test-platform.ts";
import { callDir, readRows } from "./helpers.ts";

test("e2e: the Hebrew practice call shows a prepared card for the slow site, the backups and the price", { timeout: 60_000 }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "wingman-practice-test-"));
  try {
    const script = join(ROOT, "data", "demo", "demo-call.json");
    const lines = JSON.parse(readFileSync(script, "utf8")) as unknown[];
    const gapMs = 1100;
    const wav = join(tmp, "silence.wav");
    writeFileSync(wav, silentWav(Math.ceil((lines.length * gapMs) / 1000) + 3));
    const data = join(tmp, "data");
    const r = spawnSync(...tsx([join(ROOT, "src", "run.ts"), "--profile", "demo", "--file", wav, "--no-brief"]), {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 50_000,
      env: {
        ...process.env,
        WINGMAN_DATA_DIR: data,
        WINGMAN_CALLS_DIR: join(data, "calls"),
        WINGMAN_USER_SETTINGS: join(tmp, "settings.yaml"),
        WINGMAN_PROFILE_FILE: join(tmp, "profile.yaml"),
        WINGMAN_PACK_DIR: join(tmp, "pack"),
        WINGMAN_DEMO: "1",
        WINGMAN_STT_SCRIPT: script,
        WINGMAN_SCRIPT_GAP_MS: String(gapMs),
      },
    });
    assert.equal(r.status, 0, `run.ts exited ${r.status}\n${r.stdout}\n${r.stderr}`);
    const rows = readRows(callDir(join(data, "calls")), "cards.jsonl");
    // the last question gets no answer and has no question mark: the answer window is still told, so the price does not stay as if it were the answer
    assert.ok(
      rows.some((c) => c.type === "asked" && String(c.text).includes("חשבונית")),
      "asked",
    );
    const said = rows.filter((c) => c.badge === "bank").map((c) => String(c.say));
    assert.equal(said.length, 3, said.join("\n"));
    for (const [i, start] of ["אתר איטי", "כן, אפשר לעבוד עם גיבויים", "המחיר תלוי"].entries()) assert.ok(said[i]!.startsWith(start), said[i]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
