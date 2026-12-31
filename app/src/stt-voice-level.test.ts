// The stall guard's idea of a voice (providers/stt/voice-level.ts): the same sentence ends at the same place at any loudness. No network.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { VoiceLevel } from "./providers/stt/voice-level.ts";

/** Peaks of 20 ms pieces: words that swing between loud and soft (a fifth), short stops between them, then a long silence. */
const word = [1, 0.8, 0.5, 0.3, 0.2, 0.3, 0.6, 0.9];
const sentence = [...Array(15).keys()].flatMap(() => [...word, ...word, ...word, 0.01, 0.01, 0.01, 0.01]);
const quietMs = (level: VoiceLevel, peaks: number[]) => {
  let run = 0;
  let longest = 0;
  for (const p of peaks) longest = Math.max(longest, (run = level.hears(p, 20) ? 0 : run + 20));
  return longest;
};

test("no silence inside a sentence, and silence after it, for a loud and for a quiet voice", () => {
  for (const loud of [20_000, 6000, 1600, 700]) {
    const level = new VoiceLevel();
    assert.ok(
      quietMs(
        level,
        sentence.map((p) => p * loud),
      ) <= 100,
      `voice of ${loud}`,
    );
    assert.equal(quietMs(level, Array(50).fill(5)), 1000, `silence after a voice of ${loud}`);
  }
});

test("steady room noise under a voice counts as silence once the voice stops", () => {
  for (const [voice, noise] of [
    [15_000, 900],
    [3000, 200],
  ]) {
    const level = new VoiceLevel();
    quietMs(
      level,
      sentence.map((p) => Math.max(p * voice!, noise!)),
    );
    assert.ok(quietMs(level, Array(50).fill(noise)) >= 600, `noise of ${noise}`);
  }
});

test("a quiet speaker after a loud one is heard, and an empty channel has no voice", () => {
  const level = new VoiceLevel();
  quietMs(
    level,
    sentence.map((p) => p * 20_000),
  );
  quietMs(level, Array(100).fill(5)); // two seconds
  assert.ok(
    quietMs(
      level,
      sentence.map((p) => p * 2500),
    ) <= 100,
  );
  assert.equal(quietMs(new VoiceLevel(), Array(50).fill(3)), 1000);
});
