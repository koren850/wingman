// Speech-to-text noise for the second grading method. The first method's noisy copy only drops punctuation. Real transcripts also have hesitations, repeated
// words and lost small words. Figures, names and the words a label asks for are never touched, so a lost card is the engine's loss, not the label's.
// Deterministic: the same meeting always gets the same noise.
import { rng } from "./grade-golden.ts";

const FILLER = { en: ["uh", "um", "you know", "like"], he: ["אה", "אממ", "כאילו", "יעני"] };
const SMALL = { en: new Set(["the", "a", "an", "to", "of", "is", "that"]), he: new Set(["את", "של", "זה", "גם", "אז"]) };

export function asrNoise(id: string, lines: string[]): string[] {
  let seed = 7;
  for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) | 0;
  const r = rng(seed);
  return lines.map((raw) => {
    const lang = /[א-ת]/.test(raw) ? "he" : "en";
    let w = raw
      .replace(/[?!;:"]|[.,](?!\d)/g, "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (r() < 0.3) w = w.filter((x) => !(SMALL[lang].has(x) && r() < 0.5));
    if (r() < 0.3 && w.length > 3) {
      const at = Math.floor(r() * (w.length - 1));
      if (!/\d/.test(w[at]!)) w.splice(at, 0, w[at]!);
    }
    if (r() < 0.3) w.splice(Math.floor(r() * Math.min(3, w.length)), 0, FILLER[lang][Math.floor(r() * 4)]!);
    return w.join(" ") || raw;
  });
}
