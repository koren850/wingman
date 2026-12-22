// The Hebrew interface: no English sentence in the setup page, the menu status, the notifications or the native questions (issue 11), and settings that show once (issue 12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import "./test-setup.ts";
import { loadDash } from "./dash-harness.ts";
const require = createRequire(import.meta.url);
const lib = require("../tray/lib.cjs"),
  { T } = require("../tray/menu-text.cjs"),
  SS = require("../dashboard/settingslib.js"),
  { splitBidi } = require("../dashboard/bidi.js"),
  { ITEMS } = require("../tray/settings-catalog.cjs");
const HEB = /[\u0590-\u05ff]/;
/** Three English words in a row, after the names and commands that stay in English are taken out. */
const english = (s: string) => /[A-Za-z]{2,} [a-z]{2,} [a-z]{2,}/.test(s.replace(/pnpm summary latest|Wingman|Ctrl\+Opt\+Return/g, ""));

test("menu texts: Hebrew and English for every key, with the same placeholders", () => {
  for (const [k, [en, he]] of Object.entries(T as Record<string, [string, string]>)) {
    assert.ok(HEB.test(he) && !HEB.test(en), k);
    assert.ok(!english(he), `${k}: ${he}`);
    assert.deepEqual((he.match(/\{\w+\}/g) ?? []).sort(), (en.match(/\{\w+\}/g) ?? []).sort(), k);
  }
});

test("menu status, notifications and questions follow the interface language", async () => {
  const s = {
    ...lib.initialState(),
    phase: "live",
    liveAt: 0,
    practice: true,
    askArmed: true,
    askUntil: 9000,
    notes: 2,
    client: "Dana",
    overlayDown: "one-screen",
  };
  const he = lib.view(s, 1000, "he"),
    en = lib.view(s, 1000);
  assert.ok(HEB.test(he.statusLine) && !english(he.statusLine), he.statusLine);
  assert.ok(he.healthLines.every((l: string) => HEB.test(l)));
  assert.match(en.statusLine, /^Listening for your question · 8 s left · Practice call \(pretend caller\) · Listening · Dana · 2 notes$/);
  const before = lib.initialState();
  for (const m of [
    { ev: "waiting" },
    { ev: "propose" },
    { ev: "overlay", reason: "one-screen" },
    { ev: "overlay" },
    { ev: "summary", ok: true },
    { ev: "summary", ok: false },
    { ev: "summary", background: true },
    { ev: "off", reasons: ["stt"] },
  ]) {
    const [n] = lib.notifications(before, { ...before, proposed: "Dana" }, m, "he");
    assert.ok(HEB.test(n.title) && HEB.test(n.body) && !english(n.body), JSON.stringify(n));
  }
  assert.equal(lib.notifications(before, before, { ev: "summary", ok: true }, "he")[0].kind, "summary", "the click on it opens the summary in any language");
  for (const ask of [lib.confirmStopDelete, lib.confirmCliStart, lib.confirmCliConsent, lib.confirmCliStopDelete]) {
    let box: { message: string; detail: string; buttons: string[] } | undefined;
    await ask({ lang: "he", stopDelete() {}, dialog: { showMessageBox: async (b: typeof box) => ((box = b), { response: 0 }) } });
    for (const t of [box!.message, box!.detail, ...box!.buttons]) assert.ok(HEB.test(t) && !english(t), t);
  }
});

test("setup page: every panel is in Hebrew, on a Mac and on Windows", () => {
  const he = require("../dashboard/strings.he.js") as Record<string, string>;
  const i18n = require("../dashboard/i18n.js");
  for (const platform of ["darwin", "win32"])
    for (const [mic, displays] of [
      ["not-determined", 1],
      ["denied", 2],
    ] as const) {
      const seen: string[] = [];
      const walk = (x: unknown): void => void (Array.isArray(x) ? x.forEach(walk) : typeof x === "string" && seen.push(x));
      const el = () => ({ addEventListener() {}, insertBefore() {}, querySelector: () => null, append() {}, value: "" });
      const d = loadDash(["setup.js"], {
        T: (k: string, v?: object) => (assert.ok(k in he, `no Hebrew text for ${k}`), i18n.t("he", k, v)),
        h: (_t: string, a: Record<string, unknown>, ...kids: unknown[]) => (walk(kids), walk([a?.placeholder, a?.["aria-label"]]), el()),
        btn: (l: string) => (seen.push(l), el()),
        chip: (l: string) => (seen.push(l), el()),
        ico: () => null,
      });
      d.run(
        `SU.status = { platform: "${platform}", mic: "${mic}", displays: ${displays}, micDevice: "Desk", requireConsent: true, mipOptOut: false, pack: { using: "none", canCopy: true, userFiles: [], userDir: "/x" } }`,
      );
      d.run(
        'SU.mics = { devices: [], defaultInput: "" }; SU.profile = { name: "", spellings: [], address: "male", about: "", business: "" }; SU.draft = { ...SU.profile, spellings: "" }',
      );
      for (const panel of [
        "tryPanel()",
        "consentNotice()",
        "privacyPanel()",
        "permsPanel()",
        "micPanel()",
        "screenPanel()",
        "packPanel()",
        'aboutForm("su")',
      ]) {
        const from = seen.length;
        d.run(panel);
        assert.ok(seen.length > from, `${panel} shows text`);
        for (const t of seen.slice(from)) assert.ok(!english(t), `${panel}: ${t}`);
      }
    }
});

test("bidi: a currency sign and a percent sign stay with their number in a Hebrew line", () => {
  const ltr = (s: string) =>
    splitBidi(s)
      .filter((x: { ltr: boolean }) => x.ltr)
      .map((x: { text: string }) => x.text);
  assert.deepEqual(ltr("זה עולה $500 לחודש"), ["$500"]);
  assert.deepEqual(ltr("הנחה של 15% בשנה"), ["15%"]);
  assert.deepEqual(ltr("בערך 1,200₪ לשנה"), ["1,200₪"]);
});

test("settings: every row is on exactly one tab", () => {
  const items = ITEMS.map((i: { key: string }) => ({ ...i, value: "" }));
  const shown = [...SS.TAB_IDS.flatMap((t: string) => SS.tabKeys(t, items)), ...SS.advancedItems(items).map((i: { key: string }) => i.key)].filter(
    (k) => !k.startsWith("@"),
  );
  assert.deepEqual(
    shown.filter((k, i) => shown.indexOf(k) !== i),
    [],
    "shown twice",
  );
  const missing = SS.visibleItems(items)
    .map((i: { key: string }) => i.key)
    .filter((k: string) => !shown.includes(k));
  assert.deepEqual(missing, [], "shown nowhere");
});
