// Where a number comes from: the commit, the grading method, the recording and how much of it was really used. Written next to every result, so a result
// can be checked later, and a release gate never rests on a number that somebody typed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../src/env.ts";
import { METHOD } from "./score2.ts";
import { METHOD3 } from "./score3.ts";
import { METHOD4 } from "./score4.ts";
import { CLASSES, type MemoryEvalResult } from "./memory-eval.ts";

const git = (...a: string[]) => {
  try {
    return execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return ""; // a downloaded copy has no git
  }
};
export const fileSha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
export const commitNow = () => (git("rev-parse", "--short=12", "HEAD") || "unknown") + (git("status", "--porcelain", "--untracked-files=no") ? "+changes" : "");

export type Evidence = {
  commit: string;
  methods: number[];
  basis: "scripted" | "recorded";
  cassettes: { file: string; sha256: string }[];
  /** model calls of the run, by role */
  calls: Record<string, number>;
  /** replay: calls the recording had no answer for */
  misses: number;
  stale: number;
};
type Run = { roleCalls: Record<string, number>; cassetteMisses?: number; cassetteStale?: number };
export function evidence(runs: Run[], cassette?: string): Evidence {
  const calls: Record<string, number> = {};
  for (const r of runs) for (const [k, n] of Object.entries(r.roleCalls)) calls[k] = (calls[k] ?? 0) + n;
  const sum = (f: (r: Run) => number | undefined) => runs.reduce((a, r) => a + (f(r) ?? 0), 0);
  return {
    commit: commitNow(),
    methods: [1, METHOD, METHOD3, METHOD4],
    basis: cassette ? "recorded" : "scripted",
    cassettes: (cassette?.split(",") ?? []).map((file) => ({ file, sha256: fileSha(file) })),
    calls,
    misses: sum((r) => r.cassetteMisses),
    stale: sum((r) => r.cassetteStale),
  };
}

/** A replay that answers too few calls measures the holes in the recording, not the model. */
export const MAX_MISS_SHARE = 0.02;
export function replayProblem(e: Evidence): string | undefined {
  if (e.basis !== "recorded") return undefined;
  const all = Object.values(e.calls).reduce((a, n) => a + n, 0);
  if (!all) return "the replay made no model call";
  const share = e.misses / all;
  return share > MAX_MISS_SHARE
    ? `${e.misses} of ${all} model calls (${(share * 100).toFixed(1)}%) had no usable recording (${e.stale} because the prompt or the model changed). Record again before judging.`
    : undefined;
}

// ---------------------------------------------------------------- the memory result
export type MemoryResult = {
  v: 1;
  kind: "memory-eval";
  mode: "model";
  commit: string;
  /** what the result depends on: the calls, the grader and the memory code with its prompts */
  inputs: string;
  cassette?: { file: string; sha256: string };
  cases: number;
  facts: number;
  worstF1: number;
  byClass: MemoryEvalResult["byClass"];
};
const CASES = join(ROOT, "data", "memory-eval");
const caseFiles = () =>
  readdirSync(CASES)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => join(CASES, f));
/** One hash over everything that can change the result. Another hash later: the result is about other code or other calls. */
export function memoryInputs(): string {
  const code = ["qa/memory-eval.ts", "src/engine/memory.ts", "src/session/patch.ts", "src/session/types.ts"].map((f) => join(ROOT, f));
  return createHash("sha256")
    .update([...code, ...caseFiles()].map(fileSha).join("\n"))
    .digest("hex");
}
/** The worst class and the smallest one, counted again from the raw counts. A class without labels says nothing. */
function worstOf(byClass: MemoryEvalResult["byClass"]) {
  const used = CLASSES.filter((c) => byClass[c]?.expected > 0).map((c) => {
    const { tp, extracted, expected } = byClass[c];
    if (![tp, extracted, expected].every(Number.isInteger) || tp < 0 || tp > extracted || tp > expected) throw new Error(`the counts of ${c} are not possible`);
    return { expected, f1: tp ? (2 * tp) / (extracted + expected) : 0 };
  });
  if (!used.length) throw new Error("no class has labels");
  return { facts: Math.min(...used.map((u) => u.expected)), worstF1: Math.min(...used.map((u) => u.f1)) }; // the worst class decides, so the smallest class is the evidence
}
export function writeMemoryResult(file: string, r: MemoryEvalResult, cassette?: string): MemoryResult {
  if (r.mode !== "model") throw new Error("only a run with the real model's answers (--mode model) is evidence");
  const out: MemoryResult = {
    v: 1,
    kind: "memory-eval",
    mode: "model",
    commit: commitNow(),
    inputs: memoryInputs(),
    ...(cassette && existsSync(cassette) ? { cassette: { file: cassette, sha256: fileSha(cassette) } } : {}),
    cases: r.cases.length,
    ...worstOf(r.byClass),
    byClass: r.byClass,
  };
  writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  return out;
}
export function readMemoryResult(file: string): MemoryResult {
  const r = JSON.parse(readFileSync(file, "utf8")) as MemoryResult;
  if (r.v !== 1 || r.kind !== "memory-eval" || r.mode !== "model" || !Number.isFinite(r.worstF1))
    throw new Error(`${file} is not a memory result of the real model`);
  const again = (why: string) => new Error(`${file}: ${why}. It proves nothing about this version; run eval:memory again.`);
  if (!r.cassette) throw again("it names no recording");
  if (!existsSync(r.cassette.file)) throw again(`its recording ${r.cassette.file} is not here, so it cannot be checked`);
  if (fileSha(r.cassette.file) !== r.cassette.sha256) throw again(`its recording ${r.cassette.file} has changed since`);
  if (r.inputs !== memoryInputs()) throw again("the memory code, the grader or the calls changed since");
  if (r.cases !== caseFiles().length) throw again(`it covers ${r.cases} of ${caseFiles().length} calls`);
  return { ...r, ...worstOf(r.byClass) }; // the summary in the file is not trusted
}
