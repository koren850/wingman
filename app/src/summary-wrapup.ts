// The post-call summary built from the call memory instead of the whole transcript (the default for a Live reading call). summary.ts holds the
// transcript summary and the shared types; this file builds on it.
import { Output } from "ai";
import { writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { generateOnce, providerOptionsFor } from "./providers/llm.ts";
import { isMeLabel, ME_LABEL } from "./profile.ts";
import { buildContext } from "./context/build.ts";
import { DEFAULT_BUDGETS, type Budgets } from "./context/budget.ts";
import { renderMemory } from "./session/render.ts";
import { CAPS } from "./session/caps.ts";
import { sameName } from "./session/people.ts";
import { isEmptyMemory, withArchive, type SessionMemory } from "./session/types.ts";
import { eventError } from "./errtext.ts";
import { callLanguage, type CallLang } from "./calllang.ts";

import {
  type CallData,
  type CallSummary,
  type Fields,
  type Gap,
  type NextStep,
  type RunOpts,
  type RunResult,
  coachingField,
  fieldsSchema,
  fixGreeting,
  gapNote,
  kindGuidance,
  parseSummary,
  summaryOutputTokens,
  summarySystem,
} from "./summary.ts";
import { guardEmail, ownText } from "./summary-email.ts";

// ---------- wrap-up from the call memory ----------
// The memory (calls/<id>/session.json) already holds what the call was about, who promised what and what is still open. The wrap-up reads that, with
// the last lines of the call, instead of the whole transcript. Open questions, open promises and uncovered agenda items come from the memory in code,
// so they are in the summary even when the model forgets them. The follow-up email goes through the same guards as before, plus the digit guard.
const WRAP_TAIL_LINES = 40;
const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[\s.,!?;:"'()-]+/g, " ")
    .trim();
const contains = (a: string, b: string) => a === b || a.includes(b) || b.includes(a);
/** The model's list plus the memory's items it does not have yet. A memory item is matched against the model's by containment, and against the
 *  other memory items only when equal: "use it" and "do not use it" are two decisions. */
const addUnique = (model: string[], mine: string[], max: number): string[] => {
  const out = [...model],
    base = model.map(norm);
  for (const item of mine) {
    const n = norm(item);
    if (n && out.length < max && !base.some((x) => contains(x, n)) && !out.slice(model.length).some((x) => norm(x) === n)) out.push(item);
  }
  return out;
};
const isMe = (who: string) => /^(me|i|אני|אני\.)$/i.test(who.trim()) || isMeLabel(who);

/** "The other side", unnamed: parseSummary writes "לקוח" for it, and the updater writes "them". */
const unnamed = (who: string) => who === "לקוח" || who.trim().toLowerCase() === "them";
const sameOwner = (a: string, b: string): boolean => {
  if (isMe(a) || isMe(b)) return isMe(a) && isMe(b);
  return unnamed(a) || unnamed(b) || sameName(a, b);
};

/** What the memory alone says: decisions, next steps (open promises) and open questions (open questions and agenda items not covered). Code, no model. */
export function memoryOpenLoops(mem: SessionMemory, lang: CallLang): Pick<Fields, "decisions" | "nextSteps" | "openQuestions"> {
  mem = withArchive(mem);
  const decisions = mem.decisions.map((d) => d.text);
  const nextSteps: NextStep[] = mem.commitments
    .filter((c) => c.status === "open")
    .map((c) => ({ who: isMe(c.who) ? ME_LABEL : c.who, what: c.what, ...(c.due ? { when: c.due } : {}) }));
  const label = lang === "en" ? "Not covered in the call" : "לא כוסה בשיחה";
  const openQuestions = [
    ...mem.openQuestions.filter((q) => q.status === "open").map((q) => q.text),
    ...mem.objections.filter((o) => !o.handled).map((o) => o.text),
    ...mem.mustCover.filter((m) => !m.done).map((m) => `${label}: ${m.text}`),
  ];
  return { decisions, nextSteps, openQuestions };
}

/** Summary fields from the memory with no model call (the model is down, capped or too slow). The email is a short template made of memory items. */
export function localWrapFields(mem: SessionMemory, lang: CallLang): Fields {
  const loops = memoryOpenLoops(mem, lang);
  const sentences = mem.summary
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  let bullets = sentences.slice(0, 5);
  if (!bullets.length) bullets = [mem.topic.now, ...mem.facts.filter((f) => f.src === "call").map((f) => f.text)].filter(Boolean).slice(0, 4);
  const en = lang === "en";
  const lines = [
    en ? "Hi," : "שלום,",
    "",
    en ? "Thank you for the call. A short recap:" : "תודה על השיחה. סיכום קצר:",
    ...bullets.slice(0, 3).map((b) => `- ${b}`),
    ...(loops.decisions.length ? ["", en ? "Agreed:" : "הוסכם:", ...loops.decisions.map((d) => `- ${d}`)] : []),
    ...(loops.nextSteps.length
      ? ["", en ? "Next steps:" : "הצעדים הבאים:", ...loops.nextSteps.map((n) => `- ${n.who === ME_LABEL ? (en ? "Me" : ME_LABEL) : n.who}: ${n.what}`)]
      : []),
    ...(loops.openQuestions.length ? ["", en ? "Still open:" : "עוד פתוח:", ...loops.openQuestions.map((q) => `- ${q}`)] : []),
    "",
    en ? "Best regards" : "בברכה",
  ];
  return {
    summary: bullets,
    decisions: loops.decisions.slice(0, CAPS.summaryItems),
    nextSteps: loops.nextSteps.slice(0, CAPS.summaryItems),
    openQuestions: loops.openQuestions.slice(0, CAPS.summaryItems),
    followUpEmail: bullets.length || loops.nextSteps.length ? lines.join("\n") : "",
  };
}

/** Model fields plus the memory's open loops. The memory items are added by code, without duplicates. */
export function mergeWrapFields(model: Fields | undefined, mem: SessionMemory, lang: CallLang): Fields {
  const base = model ?? localWrapFields(mem, lang);
  const loops = memoryOpenLoops(mem, lang);
  const decisions = addUnique(base.decisions, loops.decisions, CAPS.summaryItems),
    openQuestions = addUnique(base.openQuestions, loops.openQuestions, CAPS.summaryItems);
  // A memory step is already there only when the same person has the same task. Each model step stands for one memory step at most, so a model
  // step that names no one ("the client") cannot swallow the tasks of two people.
  const nextSteps = [...base.nextSteps];
  const free = new Set(base.nextSteps);
  for (const n of loops.nextSteps) {
    const what = norm(n.what);
    const found = [...free].filter((x) => sameOwner(x.who, n.who) && contains(norm(x.what), what));
    const hit = found.find((x) => norm(x.what) === what) ?? found[0];
    if (hit) free.delete(hit);
    else if (nextSteps.length < CAPS.summaryItems) nextSteps.push(n);
  }
  return { ...base, decisions, nextSteps, openQuestions };
}

export type WrapupOpts = Omit<RunOpts, "data"> & {
  mem: SessionMemory;
  /** The last lines of the call (the caller passes the whole list, only the tail is used). */
  lines: CallData["lines"];
  contextNotes?: string[];
  gaps?: Gap[];
};
const wrapBudgets: Budgets = { ...DEFAULT_BUDGETS, wrapup: { ...DEFAULT_BUDGETS.wrapup, roleInstructions: 1800 } };

/** Why the wrap-up from memory cannot run (the caller then uses the transcript summary): undefined = go. */
export function wrapupSkipReason(o: Pick<WrapupOpts, "mem" | "S" | "noAi" | "discard" | "crashed" | "force">): string | undefined {
  if (o.discard) return "discard";
  if (o.crashed) return "crashed";
  if (o.noAi) return "no-ai";
  if (isEmptyMemory(o.mem) && o.mem.ver === 0) return "no-memory";
  if (!o.force && !o.S.summary.enabled) return "disabled";
  return undefined;
}

/**
 * The post-call summary built from the call memory. One model call with the memory and the last lines (not the whole transcript). Never throws.
 * When the model is down, capped or too slow, the summary is made from the memory alone (localWrapFields), so open loops and a follow-up draft are still there.
 * Result `skipped: "no-memory"` (or discard, crashed, no-ai, disabled) means: nothing was written, use runSummary.
 */
export async function runWrapup(o: WrapupOpts): Promise<RunResult> {
  const why = wrapupSkipReason(o);
  if (why) return { ok: false, skipped: why };
  const { model, timeoutMs } = o.S.summary;
  const t0 = Date.now();
  const tail = o.lines.slice(-WRAP_TAIL_LINES);
  const memText = renderMemory(o.mem, 2400);
  const lang = callLanguage([memText, ...tail.map((l) => l.text)].join("\n"), o.S.stt.language);
  let fields: Fields | undefined;
  let usd = 0;
  let modelFailed: string | undefined;
  if (o.cost.llmState() === "capped") modelFailed = "cost-cap";
  else {
    try {
      const kind = o.mem.kind === "interview" ? "other" : o.mem.kind;
      const ctx = buildContext({
        role: "wrapup",
        roleInstructions: summarySystem(lang) + kindGuidance(kind),
        memory: o.mem,
        rawLines: tail.map((l) => ({ side: l.ch, text: l.text, ...(l.who ? { name: l.who } : {}) })),
        trigger: `${gapNote(o.gaps)}The call is over. Write the JSON object now.`,
        budgets: wrapBudgets,
      });
      const resolved = await o.registry.resolve(model, "wrapup");
      const abort = AbortSignal.any([o.signal ?? new AbortController().signal, AbortSignal.timeout(timeoutMs)]);
      let hardTimer: NodeJS.Timeout | undefined;
      const hard = new Promise<never>((_, rej) => {
        hardTimer = setTimeout(() => rej(new Error(`wrap-up timed out after ${timeoutMs} ms`)), timeoutMs + 300);
        hardTimer.unref?.();
      });
      try {
        const call = generateOnce(o.generate, {
          model: resolved,
          maxOutputTokens: summaryOutputTokens(memText.length + tail.reduce((n, l) => n + l.text.length, 0)),
          maxRetries: 0,
          abortSignal: abort,
          providerOptions: providerOptionsFor(model, { effort: "low", thinking: false }),
          output: Output.object({ schema: fieldsSchema(lang), name: "call_summary" }),
          instructions: ctx.system.map((b) => ({ role: "system" as const, content: b.text })),
          messages: ctx.messages,
        });
        call.catch(() => {});
        const r = await Promise.race([call, hard]);
        const cut = r.finishReason === "length"; // reading `output` of a cut answer throws in the SDK
        fields = (cut ? undefined : parseSummary(r.output)) ?? parseSummary(r.text);
        if (!fields) modelFailed = cut ? "truncated" : "unusable-output";
        const c = o.cost.addLlm("wrapup", model, r.usage ?? r.totalUsage, r.providerMetadata);
        usd = c.usd;
        o.write("usage", { role: "wrapup", model, usage: r.usage ?? r.totalUsage, usd: c.usd });
      } finally {
        clearTimeout(hardTimer);
      }
    } catch (e) {
      if (o.signal?.aborted) return { ok: false, skipped: "user" };
      modelFailed = String((e as Error)?.message ?? e).slice(0, 200);
    }
  }
  if (o.signal?.aborted) return { ok: false, skipped: "user" };
  if (modelFailed) o.write("events", { type: "wrapup.model-failed", reason: modelFailed });
  const merged = mergeWrapFields(fields, o.mem, lang);
  const notes = o.contextNotes ?? [];
  const trusted = ownText(notes, o.mem, o.lines);
  const tailText = tail.map((l) => l.text).join("\n");
  merged.followUpEmail = fixGreeting(merged.followUpEmail, tailText + "\n" + o.mem.roster.map((p) => `${p.name} ${p.name}`).join("\n"), [
    ...notes,
    ...o.mem.roster.map((p) => p.name),
  ]);
  const g = guardEmail(merged.followUpEmail, trusted, lang, `${memText}\n${tailText}\n${notes.join("\n")}`);
  const summary: CallSummary = {
    v: 1,
    callId: o.callId,
    generatedAt: new Date().toISOString(),
    model: modelFailed ? "memory" : model,
    ...merged,
    followUpEmail: g.text,
    guard: { replaced: g.replaced, rules: g.rules },
    costUsd: usd,
    from: "memory",
    ...coachingField(o.dir),
  };
  try {
    const file = join(o.dir, "summary.json");
    writeFileSync(file, JSON.stringify(summary, null, 2) + "\n", { mode: 0o600 });
    try {
      chmodSync(file, 0o600);
    } catch {
      /* best effort */
    }
  } catch (e) {
    const error = String((e as Error)?.message ?? e).slice(0, 300);
    o.write("events", { type: "summary.error", error: eventError(e), ms: Date.now() - t0 });
    return { ok: false, error };
  }
  o.write("events", {
    type: "summary.done",
    from: "memory",
    ms: Date.now() - t0,
    usd,
    emailGuardReplaced: g.replaced,
    openLoops: merged.openQuestions.length + merged.nextSteps.length,
  });
  return { ok: true, summary };
}
