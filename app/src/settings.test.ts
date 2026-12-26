// Layered settings loader (settings.ts + defaults.yaml): precedence, env/CLI mapping, validation errors, redact, starter file.
// Uses a shared temp dir for user and profile files; the real user file is never read.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSettings, SettingsError, parseScalar, flatten, redact, RETIRED_KEYS, STARTER } from "./settings.ts";

const dir = mkdtempSync(join(tmpdir(), "wingman-settings-"));
const write = (name: string, text: string) => {
  const f = join(dir, name);
  writeFileSync(f, text);
  return f;
};
const load = (o: Parameters<typeof loadSettings>[0] = {}) => loadSettings({ env: {}, userFile: join(dir, "absent.yaml"), ...o });

test("defaults.yaml is complete and valid; legacy behaviour constants are the defaults", () => {
  const { settings: s, sources } = load();
  assert.equal(s.stt.endpointMs, 200);
  assert.equal(s.reflex.stallAfterMs, 1800);
  assert.equal(s.reflex.dropStaleMs, 4000);
  assert.equal(s.cards.maxPerMinute, 3);
  assert.equal(s.llm.reflex.model, "anthropic:claude-haiku-5-5");
  assert.equal(s.audio.mic.device, ":default");
  assert.equal(s.stt.provider, "deepgram");
  assert.deepEqual(s.stt.fallback, []);
  assert.ok(Object.values(sources).every((x) => x.layer === "default"));
});

test("precedence: default < user < profile < env < cli, with source tags", () => {
  const user = write("u.yaml", "stt:\n  endpointMs: 500\ncards:\n  maxOnScreen: 5\nreflex:\n  stallAfterMs: 2000\n  dropStaleMs: 5000\n");
  const pdir = join(dir, "profiles");
  mkdirSync(pdir, { recursive: true });
  writeFileSync(join(pdir, "x.yaml"), "stt:\n  endpointMs: 600\nreflex:\n  stallAfterMs: 2100\n  dropStaleMs: 5100\n");
  const l = load({
    userFile: user,
    profilesDir: pdir,
    argv: ["--profile", "x", "--endpoint-ms", "900", "--set", "reflex.dropStaleMs=5200"],
    env: { WINGMAN_ENDPOINT_MS: "800" },
  });
  assert.equal(l.settings.stt.endpointMs, 900);
  assert.equal(l.sources["stt.endpointMs"].layer, "cli"); // cli beats env, profile, user
  assert.equal(l.settings.reflex.dropStaleMs, 5200);
  assert.equal(l.sources["reflex.dropStaleMs"].layer, "cli");
  assert.equal(l.settings.reflex.stallAfterMs, 2100);
  assert.equal(l.sources["reflex.stallAfterMs"].layer, "profile"); // profile beats user
  assert.equal(l.settings.cards.maxOnScreen, 5);
  assert.equal(l.sources["cards.maxOnScreen"].layer, "user");
  const e = load({ userFile: user, env: { WINGMAN_ENDPOINT_MS: "800" } });
  assert.equal(e.settings.stt.endpointMs, 800);
  assert.equal(e.sources["stt.endpointMs"].layer, "env"); // env beats user
});

test("a settings file with a retired key still loads; the key is ignored and a typo is still an error", () => {
  const user = write("retired.yaml", "cards:\n  maxOnScreen: 4\n  lockoutMs: 900\nprivacy:\n  storeAudio: true\nframe:\n  enabled: false\n");
  const l = load({ userFile: user });
  assert.equal(l.settings.cards.maxOnScreen, 4);
  assert.equal(l.sources["cards.lockoutMs"]?.layer ?? "default", "default");
  const typo = write("typo.yaml", "cards:\n  maxOnScren: 4\n");
  assert.throws(() => load({ userFile: typo }));
});

test("a number that became a constant is ignored in an old settings file, also when its section is empty", () => {
  const user = write(
    "constants.yaml",
    "llm:\n  reflex:\n    timeoutMs: 9000\nctx:\n  rawTailTokens: 300\nframe:\nfacts:\naudio:\n  watchdog:\n    micPeak: 0.5\n",
  );
  assert.deepEqual(load({ userFile: user }).settings, load().settings);
  for (const k of RETIRED_KEYS) assert.ok(!(k in flatten(load().settings)), `${k} is retired but still a setting`);
});

test("a settings file that names a removed provider loads and gets the defaults; an unknown one is still an error", () => {
  const user = write(
    "removed.yaml",
    'stt:\n  provider: soniox\n  model: stt-rt-v5\n  fallback: [gladia, deepgram]\nllm:\n  reflex:\n    model: "openai:gpt-5-mini"\n    fallbacks: ["groq:x", "anthropic:claude-sonnet-5-6"]\nsummary:\n  model: "Google:gemini-x"\n',
  );
  const s = load({ userFile: user }).settings;
  assert.deepEqual([s.stt.provider, s.stt.model, s.stt.fallback], ["deepgram", "nova-3", ["deepgram"]]);
  assert.deepEqual([s.llm.reflex.model, s.llm.reflex.fallbacks], ["anthropic:claude-haiku-5-5", ["anthropic:claude-sonnet-5-6"]]);
  assert.match(s.summary.model, /^anthropic:/);
  const own = write("own-model.yaml", "stt:\n  model: nova-3-medical\n");
  assert.equal(load({ userFile: own }).settings.stt.model, "nova-3-medical", "a model of Deepgram's own stays");
  assert.throws(() => load({ userFile: write("unknown.yaml", "stt:\n  provider: whisperx\n") }), SettingsError);
});

test("removed providers: every setting that holds a model is covered", () => {
  const flat = flatten(load({}).settings);
  for (const k of Object.keys(flat).filter((k) => k.endsWith(".model") && k !== "stt.model")) {
    const [a, b, c] = k.split(".");
    const yaml = c ? `${a}:\n  ${b}:\n    ${c}: "mistral:x"\n` : `${a}:\n  ${b}: "mistral:x"\n`;
    assert.match(String(flatten(load({ userFile: write("one-model.yaml", yaml) }).settings)[k]), /^anthropic:/, k);
  }
});

test("existing WINGMAN_* env vars map onto keys", () => {
  const l = load({ env: { WINGMAN_MIC: ":2", WINGMAN_ALLOW_PRIMARY: "1", WINGMAN_SHOW_IN_CAPTURE: "1", WINGMAN_ENDPOINT_MS: "700" } });
  assert.equal(l.settings.audio.mic.device, ":2");
  assert.equal(l.settings.overlay.allowPrimary, true);
  assert.equal(l.settings.overlay.contentProtection, false);
  assert.equal(l.settings.stt.endpointMs, 700);
  assert.equal(l.sources["audio.mic.device"].detail, "WINGMAN_MIC");
});

test("CLI flags: --file, --no-ai, --discard, --stt-fallback list", () => {
  const l = load({
    argv: ["--file", "x.wav", "--no-ai", "--discard", "--stt-fallback", "deepgram,script", "--model", "anthropic:claude-sonnet-5-6", "--count", "3"],
  });
  assert.equal(l.settings.run.file, "x.wav");
  assert.equal(l.settings.run.noAi, true);
  assert.equal(l.settings.run.discard, true);
  assert.deepEqual(l.settings.stt.fallback, ["deepgram", "script"]);
  assert.equal(l.settings.llm.reflex.model, "anthropic:claude-sonnet-5-6");
});

test("price tables merge key by key across layers", () => {
  const user = write("prices.yaml", 'budget:\n  prices:\n    llm:\n      "anthropic:claude-custom-1": { inUsdPerM: 0.4, outUsdPerM: 1.6 }\n');
  const p = load({ userFile: user }).settings.budget.prices.llm;
  assert.ok(p["anthropic:claude-custom-1"]);
  assert.ok(p["anthropic:claude-haiku-5-5"]);
});

test("validation errors name the file, key path and allowed values; exit-2 path is a SettingsError", () => {
  const user = write("bad.yaml", "stt:\n  provider: whisperx\ncards:\n  maxOnScreen: 0\nllm:\n  reflex:\n    typoKey: 1\n");
  try {
    load({ userFile: user });
    assert.fail("should throw");
  } catch (e) {
    assert.ok(e instanceof SettingsError);
    const by = Object.fromEntries(e.issues.map((i) => [i.key, i]));
    assert.equal(by["stt.provider"].file, user);
    assert.match(by["stt.provider"].allowed!, /deepgram \| script/);
    assert.equal(by["cards.maxOnScreen"].file, user);
    assert.match(by["cards.maxOnScreen"].allowed!, />=1/);
    assert.equal(by["llm.reflex.typoKey"].file, user);
    assert.match(by["llm.reflex.typoKey"].message, /unknown key/);
  }
  assert.throws(() => load({ argv: ["--profile", "nope"] }), SettingsError);
  assert.throws(() => load({ argv: ["--set", "noequals"] }), SettingsError);
  assert.throws(
    () => load({ argv: ["--set", "llm.reflex.model=badmodel"] }),
    (e: any) => /provider:model/.test(e.issues[0].message),
  );
  const badYaml = write("broken.yaml", "stt: [unclosed\n");
  assert.throws(() => load({ userFile: badYaml }), SettingsError);
});

test("parseScalar and flatten", () => {
  assert.equal(parseScalar("350", 0), 350);
  assert.equal(parseScalar("true", false), true);
  assert.equal(parseScalar("null", null), null);
  assert.deepEqual(parseScalar("a, b", []), ["a", "b"]);
  assert.deepEqual(parseScalar("[a, b]", []), ["a", "b"]);
  assert.equal(parseScalar("1234", "x"), "1234");
  assert.deepEqual(flatten({ a: { b: 1, c: [1, 2] } }), { "a.b": 1, "a.c": [1, 2] });
});

test("redact never prints secrets", () => {
  assert.equal(redact("x.apiKey", "abc"), "***");
  assert.equal(redact("x.note", "sk-ant-abcdefghijklmnopqrstuv"), '"***"');
  assert.equal(redact("stt.provider", "deepgram"), '"deepgram"');
});

test("starter user file is created only when absent, and is all comments", () => {
  const f = join(dir, "new", "settings.yaml");
  load({ userFile: f, createStarter: true });
  assert.ok(existsSync(f));
  assert.equal(readFileSync(f, "utf8"), STARTER);
  assert.ok(STARTER.split("\n").every((l) => !l.trim() || l.trim().startsWith("#")));
  writeFileSync(f, "# mine\n");
  load({ userFile: f, createStarter: true });
  assert.equal(readFileSync(f, "utf8"), "# mine\n");
  load({ userFile: f }); // the starter itself is valid
});
