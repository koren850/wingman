// The words sent to the speech service: one list, decided by the setting. "off" means that no name leaves the computer this way, also not the names from the plan.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { effectiveKeyterms } from "./providers/stt/index.ts";
import { estimateTokens, fitKeyterms, KEYTERM_TOKENS } from "./providers/stt/keyterms.ts";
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

test("a long list is cut to what the speech service takes in one request (500 tokens), so that it does not refuse the whole list", () => {
  const total = (xs: string[]) => xs.reduce((n, x) => n + estimateTokens(x), 0);
  const long = Array.from({ length: 100 }, (_, i) => `תעודת אבטחה ${i}`);
  const kept = fitKeyterms(["Dana", ...long], 100);
  assert.ok(kept.length > 20 && kept.length < 100, String(kept.length));
  assert.ok(total(kept) <= KEYTERM_TOKENS);
  assert.deepEqual(kept.slice(0, 2), ["Dana", long[0]], "the order stays: names from the plan first");
  assert.deepEqual(
    fitKeyterms(["Slack", "slack ", "x".repeat(2000), "Jira"], 100),
    ["Slack", "Jira"],
    "no repeats, and one term that is too long does not stop the rest",
  );
});

test("the example pack's list is cut below what Deepgram took when it was measured: 71 of its 100 terms, 72 were refused", () => {
  const S2 = loadSettings({ env: {}, userFile: "/nonexistent/x.yaml", argv: ["--set", "stt.keyterms.file=data/example-pack/keyterms.txt"] }).settings;
  const sent = effectiveKeyterms(S2, undefined);
  assert.ok(sent.length >= 50 && sent.length <= 68, String(sent.length));
});

test("the estimate is not below the measured tokens of a list of terms (3 for each term, and its words)", () => {
  // Term and its words' tokens, measured with the real service on 31 Dec 2026.
  const measured: [string, number][] = [
    ["WordPress", 1],
    ["DNS", 2],
    ["uptime", 2],
    ["Slack", 2],
    ["Dana", 2],
    ["WooCommerce", 3],
    ["Google Tag Manager", 3],
    ["Cloudflare", 4],
    ["reCAPTCHA", 4],
    ["Core Web Vitals", 4],
    ["Let's Encrypt", 4],
    ["דנה", 4],
    ["וורדפרס", 4],
    ["קלאודפלר", 7],
    ["וו קומרס", 7],
    ["תעודת אבטחה", 8],
  ];
  for (const [term, tokens] of measured) assert.ok(estimateTokens(term) >= tokens + 3 - 1, `${term}: ${estimateTokens(term)} for ${tokens + 3}`);
  assert.ok(measured.reduce((n, [term]) => n + estimateTokens(term), 0) >= measured.reduce((n, [, t]) => n + t + 3, 0));
});
