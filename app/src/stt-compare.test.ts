// The comparison of speech settings (scripts/stt-compare.ts, qa/wer.ts): counting, and which clip a word belongs to. No network.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { wer, wordsRight } from "../qa/wer.ts";
import { atLevel, lineUp, price, report, score, SETUPS, speechLevel, wavToPcm, type Clip } from "../scripts/stt-compare.ts";

test("words right: numbers by value, no punctuation, a Hebrew prefix before an English word in any spelling", () => {
  assert.deepEqual(wer("It costs twenty three dollars.", "it costs $23"), { errors: 0, words: 3 });
  assert.deepEqual(wer("בעיה ב-DNS, נכון?", "בעיה בDNS נכון"), { errors: 0, words: 4 });
  assert.deepEqual(wer("one red house stands here", "a red horse stands here now"), { errors: 3, words: 5 });
  assert.equal(wer("said", "").errors, 1);
  assert.equal(wordsRight([wer("red house", "red house"), wer("big house", "big horse")]), 75);
});

test("score: words go to the clip they were said in; cut sentences, lost marks, terms and foreign lines are counted", () => {
  const sec = (n: number) => Buffer.alloc(n * 32_000);
  const clips: Clip[] = [
    { text: "Do you use DNS?", pcm: sec(3), terms: ["DNS"] },
    { text: "Is it big?", pcm: sec(2), terms: ["SSL"] },
  ];
  const { at, pcm } = lineUp(clips);
  assert.deepEqual(at, [
    { from: 2, to: 5 },
    { from: 7, to: 9 },
  ]);
  assert.equal(pcm.length / 32_000, 11);
  const words = (t: string, start: number) => t.split(" ").map((word) => ({ word, start }));
  const r = score("x", "terms", clips, at, [
    { text: "Do you", words: words("Do you", 2.1), end: true, lagMs: 300 },
    { text: "use DNS?", words: words("use DNS?", 4), end: true, lagMs: 500 },
    { text: "Is it big", words: words("Is it big", 7.2), end: true },
    { text: "привет всем", words: [], end: false },
  ]);
  assert.deepEqual([r.right, r.split, r.lostMarks, r.marks, r.terms, r.foreign, r.lagP95], [100, 1, 1, 2, 50, 1, 500]);
  assert.match(report([r], { terms: 0.2 }), /\| x \| 100\.0% \| 50% \| 1 \| 1 of 2 \| 1 \| 500 ms \/ 500 ms \|/);
});

test("a float recording becomes 16-bit sound, and another rate is refused", () => {
  const wav = (rate: number) => {
    const b = Buffer.alloc(44 + 8);
    b.write("RIFF", 0);
    b.write("WAVEfmt ", 8);
    b.writeUInt32LE(16, 16);
    b.writeUInt16LE(3, 20);
    b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24);
    b.writeUInt16LE(32, 34);
    b.write("data", 36);
    b.writeUInt32LE(8, 40);
    b.writeFloatLE(0.5, 44);
    b.writeFloatLE(-2, 48);
    return b;
  };
  const pcm = wavToPcm(wav(16_000));
  assert.deepEqual([pcm.readInt16LE(0), pcm.readInt16LE(2)], [16384, -32767]);
  assert.throws(() => wavToPcm(wav(48_000)), /16 kHz/);
});

test("the price counts each setup for the audio it hears", () => {
  assert.equal(price({}), 0);
  const he = SETUPS.filter((s) => s.sets.includes("he")).length;
  assert.ok(price({ he: 1 }) > he * 0.0048 && price({ he: 1 }) < he * 0.01);
});

test("every voice is played equally loud, pauses do not count, and high peaks are not cut off", () => {
  const tone = (peak: number, sec: number) => {
    const b = Buffer.alloc(sec * 32_000);
    for (let i = 0; i < b.length; i += 2) b.writeInt16LE(Math.round(peak * Math.sin(i / 7)), i);
    return b;
  };
  const quiet = Buffer.concat([tone(30, 3), tone(0, 1), tone(200, 6)]); // a very quiet reader with a pause
  assert.ok(speechLevel(quiet) < -45);
  for (const db of [-20, -45]) assert.ok(Math.abs(speechLevel(atLevel(quiet, db)) - db) < 1);
  const click = Buffer.concat([tone(100, 5), tone(20_000, 1)]);
  const out = atLevel(click, -20);
  let peak = 0;
  for (let i = 0; i < out.length; i += 2) peak = Math.max(peak, Math.abs(out.readInt16LE(i)));
  assert.ok(peak <= 32_000);
  assert.equal(speechLevel(Buffer.alloc(32_000)), -120);
});
