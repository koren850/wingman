// A bad web page, mail or text file cannot freeze the app, and the packaged app drops the test harness's settings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const inputs = require("../shared/inputs.cjs");
const attachments = require("../tray/attachments.cjs");
const { dropTestEnv } = require("../shared/entry-guard.cjs");

const MB = 1024 * 1024;
const fill = (unit: string) => unit.repeat(Math.ceil(MB / unit.length)).slice(0, MB);
const HOSTILE = [fill("<"), fill("<!--"), fill("<script "), fill("<title>"), " ".repeat(MB) + "x", fill("<call_transcript"), "<" + " ".repeat(MB), fill("<li")];
const fast = async (what: string, run: () => unknown) => {
  const t0 = performance.now();
  await run();
  assert.ok(performance.now() - t0 < 4000, `${what}: ${Math.round(performance.now() - t0)} ms`); // quadratic code takes minutes
};

test("every reader stays linear on 1 MB of hostile text", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-imp-"));
  try {
    for (const [i, s] of HOSTILE.entries()) {
      await fast(`htmlToText ${i}`, () => inputs.htmlToText(s));
      await fast(`cleanText ${i}`, () => inputs.cleanText(s));
      await fast(`attachments ${i}`, () => attachments.createStore({ dir, pdftotext: "" }).addFile("a.txt", Buffer.from(s)));
      await fast(`docx ${i}`, () => inputs.docxXmlToText(s.replaceAll("<script ", "<w:delText>")));
    }
    const head = "Subject: x\nFrom: a@b.example\n";
    for (const [i, mail] of [`${head}To: ${fill(",")}\n\nhi`, `${head}To: a${" ".repeat(MB)}b\n\nhi`, `${head}Date: ${" ".repeat(MB)}x\n\nhi`].entries())
      await fast(`eml ${i}`, () => inputs.readSource({ type: "eml", bytes: Buffer.from(mail) }));
    await fast("title", () => inputs.readUrl("https://page.example/", page(fill("<title>").slice(0, MB - 100) + "<p>Enough readable text here.</p>")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
const page = (body: string) => ({
  lookup: async () => [{ address: "93.184.216.34" }],
  fetch: async () => new Response(body, { headers: { "content-type": "text/html" } }),
});

test("pages and mails still read as before", async () => {
  const html = "<head><title>x</title></head><!-- no --><p>One<br/>two</p><script>bad()</script><ul><li class='a'>three</li></ul><!-- open";
  const text = inputs.htmlToText(html);
  assert.match(text, /One\ntwo/);
  assert.match(text, /- three/);
  assert.doesNotMatch(text, /bad\(\)|no -->/);
  const mail = 'Subject: s\nFrom: "Levi, Dana" <d@x.example>, noam@x.example\nDate: Mon, 2 Nov 2026 10:00:00 +0200 (IST)\n\nhello';
  const r = await inputs.readSource({ type: "eml", bytes: Buffer.from(mail) });
  assert.match(r.text, /From: Levi, Dana, noam@x\.example/);
  assert.match(r.text, /Date: Mon, 2 Nov 2026 10:00:00 \+0200\n/);
});

test("the packaged app removes the test harness settings and keeps the others", () => {
  const env: Record<string, string> = {
    WINGMAN_DIGEST_MODULE: "/x.mjs",
    WINGMAN_DASHBOARD_EVAL: "/y.js",
    WINGMAN_STT_SCRIPT: "/s.json",
    WINGMAN_LLM_MODE: "record",
    WINGMAN_CASSETTE: "/c.json",
    WINGMAN_DATA_DIR: "/d",
  };
  dropTestEnv(env);
  assert.deepEqual(Object.keys(env), ["WINGMAN_DATA_DIR"]);
});
