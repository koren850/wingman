// The transcript of a saved call, for everything that reads it after the call: the summary and the exported files. Files only, no model call.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Raw = Record<string, unknown>;

/** The rows of a JSONL file of a call. A missing file is no rows, a broken line is left out. */
export function readRows(dir: string, file: string): Raw[] {
  let text: string;
  try {
    text = readFileSync(join(dir, file), "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((l) => {
    if (!l) return [];
    try {
      const j: unknown = JSON.parse(l);
      return j && typeof j === "object" && !Array.isArray(j) ? [j as Raw] : [];
    } catch {
      return [];
    }
  });
}

/** One line that was said. `t` is epoch ms (NaN when the row had none). `name` wins over `spk`; neither means one voice, or voices that were not told apart. */
export type SaidLine = { kind: "said"; t: number; ch: "me" | "them"; text: string; spk?: number; name?: string };
/** A stretch that was not transcribed because the connection was lost. */
export type GapLine = { kind: "gap"; t: number; ch: "me" | "them"; from: number; to: number };
/** `corrected`: the text comes from a second pass over the saved sound. */
export type Transcript = { lines: (SaidLine | GapLine)[]; corrected: boolean };

const ORIGINAL = "transcript.jsonl";
const CORRECTED = "transcript.corrected.jsonl";

/** The file to read: the corrected transcript when there is one and the user chose it (correction.json `use`), else the original, which is never changed. */
function transcriptFile(dir: string): string {
  if (!existsSync(join(dir, CORRECTED))) return ORIGINAL;
  try {
    return (JSON.parse(readFileSync(join(dir, "correction.json"), "utf8")) as Raw | null)?.use === true ? CORRECTED : ORIGINAL;
  } catch {
    return ORIGINAL;
  }
}

/** The transcript in the order it was written, with the names the user gave to voices. */
export function readTranscript(dir: string): Transcript {
  // A voice named (or renamed) during the call: the LAST "speaker" row in cards.jsonl decides its name for every line, early ones included.
  const named = new Map<number, string>();
  for (const c of readRows(dir, "cards.jsonl"))
    if (c.type === "speaker" && typeof c.spk === "number") named.set(c.spk, typeof c.name === "string" ? c.name.trim() : "");
  const file = transcriptFile(dir);
  const lines = readRows(dir, file).flatMap((r): (SaidLine | GapLine)[] => {
    const t = typeof r.t === "number" ? r.t : NaN;
    if (r.type === "gap")
      return typeof r.from === "number" && typeof r.to === "number"
        ? [{ kind: "gap", t: Number.isFinite(t) ? t : r.to, ch: r.side === "me" ? "me" : "them", from: r.from, to: r.to }]
        : [];
    const { ch, text } = r;
    if ((ch !== "me" && ch !== "them") || typeof text !== "string" || !text.trim()) return [];
    const said: SaidLine = { kind: "said", t, ch, text };
    if (ch === "me") return [said];
    const spk = typeof r.spk === "number" ? r.spk : undefined;
    const own = typeof r.name === "string" ? r.name.trim() : "";
    const name = spk !== undefined && named.has(spk) ? named.get(spk) : own;
    return [{ ...said, ...(spk !== undefined ? { spk } : {}), ...(name ? { name } : {}) }];
  });
  return { lines, corrected: file === CORRECTED };
}
