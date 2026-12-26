// Strict patch validator and the pure applyPatch. The model proposes a patch; this file decides.
//   - A bad item, field or value is left out with a note; the rest of the patch applies. A patch with nothing usable is rejected with a reason,
//     and the memory is returned unchanged (the same object). Two shape slips that real models make all the time are repaired (in a recorded run: 54 of 73 recorded replies were dropped whole):
//     a fact written as a plain string is the fact {text}, and a roster entry that cannot be used (side "unknown") is left out.
//   - Ids (f1, n1, c1, q1, d1, o1, m1, p1) are assigned here, never by the model, and are never reused.
//   - Status only moves forward: done stays done, answered stays answered, handled stays handled.
//   - Lists stay inside their caps (caps.ts); what a cap pushes out of commitments, questions, decisions and objections is kept in `archive`.
//     The patch can add and update; it can never remove an item by itself.
import { voiceNumber } from "../speakers.ts";
import { CAPS, clipWords, enforceCaps } from "./caps.ts";
import {
  ADD_LISTS,
  ARCHIVED_LISTS,
  KINDS,
  userOnlyKind,
  type AddList,
  type Archive,
  type ArchivedList,
  type MemoryKind,
  type Person,
  type SessionMemory,
} from "./types.ts";

export type PatchCheck = { ok: true; patch: ValidPatch } | { ok: false; reason: string };
/** `notes`: what was left out or changed on the way, for the log. With `applied` false `mem` is the memory as it was. */
export type ApplyResult = { mem: SessionMemory; applied: boolean; reason?: string; notes: string[] };
export type ApplyCtx = { now: number; /** where new facts come from; "brief" only for seeding */ src?: "brief" | "call" | "user" };

type Rec = Record<string, unknown>;
type NewItem = { list: AddList; f: Rec };
type Upd = { id: string; f: Rec };
/** A patch after validation: every string is cleaned and clipped, every key is known. */
export type ValidPatch = {
  add: NewItem[];
  resolve: string[];
  update: Upd[];
  topic?: string;
  roster: { name: string; side: "me" | "them"; role?: string; stance?: string }[];
  summary?: string;
  kind?: MemoryKind;
  skipped: string[];
};

const PREFIX: Record<AddList | "mustCover" | "roster", string> = {
  facts: "f",
  numbers: "n",
  commitments: "c",
  openQuestions: "q",
  decisions: "d",
  objections: "o",
  mustCover: "m",
  roster: "p",
};
const LIST_OF: Record<string, AddList | "mustCover" | "roster"> = {
  f: "facts",
  n: "numbers",
  c: "commitments",
  q: "openQuestions",
  d: "decisions",
  o: "objections",
  m: "mustCover",
  p: "roster",
};
const ID_RE = /^([fncqdomp])([1-9]\d{0,5})$/;

/** Fields the model may send per list when adding: [required, optional]. Code-owned keys (id, at, status, handled, done) are ignored if sent. */
const ADD_FIELDS: Record<AddList, [string[], string[]]> = {
  facts: [["text"], ["who", "src"]],
  numbers: [["what", "value"], ["who"]],
  commitments: [["who", "what"], ["due"]],
  openQuestions: [["asker", "text"], ["to"]],
  decisions: [["text"], []],
  objections: [["who", "text"], []],
};
const IGNORED_ON_ADD = new Set(["id", "at", "status", "handled", "done"]);
/** Fields an update may change. Status fields only move forward (checked when applying). */
const UPDATE_FIELDS: Record<string, string[]> = {
  f: ["text", "who"],
  n: ["what", "value", "who"],
  c: ["who", "what", "due", "status"],
  q: ["asker", "to", "text", "status"],
  d: ["text"],
  o: ["who", "text", "handled"],
  m: ["text", "done"],
  p: ["name", "side", "role", "stance"],
};
const LONG_FIELDS = new Set(["text", "what", "stance"]);
const SHORT_FIELDS = new Set(["who", "asker", "to", "name", "role", "due", "value"]);

const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f‪-‮⁦-⁩﻿]/g;
/** One line, no control or bidi-override characters, clipped to `max` characters (by code point). Empty becomes undefined. */
export function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return undefined;
  const s = v.replace(BAD_CHARS, "").replace(/\s+/g, " ").trim();
  if (!s) return undefined;
  const cps = Array.from(s);
  return cps.length > max ? cps.slice(0, max).join("").trim() : s;
}

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const archivedOf = (m: SessionMemory, list: string): Rec[] =>
  ((ARCHIVED_LISTS as readonly string[]).includes(list) ? (m.archive?.[list as ArchivedList] ?? []) : []) as unknown as Rec[];

function fieldMax(k: string): number {
  return LONG_FIELDS.has(k) ? CAPS.text : SHORT_FIELDS.has(k) ? CAPS.short : CAPS.short;
}

/** Strict check of an unknown value. Returns a cleaned patch, or the reason it is rejected. Never throws. */
export function validatePatch(raw: unknown): PatchCheck {
  try {
    return check(raw);
  } catch (e) {
    return { ok: false, reason: `validator error: ${(e as Error).message}` };
  }
}

/** A bad item, field or value is left out and listed in `skipped`; the rest of the patch is kept. A patch with nothing usable is rejected. */
function check(raw: unknown): PatchCheck {
  if (!isObj(raw)) return { ok: false, reason: "patch is not an object" };
  const out: ValidPatch = { add: [], resolve: [], update: [], roster: [], skipped: [] };
  const skip = (why: string) => void out.skipped.push(why);
  const arr = (v: unknown, name: string): unknown[] => {
    if (v === undefined || Array.isArray(v)) return v ?? [];
    skip(`${name} is not an array`);
    return [];
  };
  const some = <T>(a: T[], max: number, name: string): T[] => {
    if (a.length > max) skip(`${name} has more than ${max} entries, the rest is left out`);
    return a.slice(0, max);
  };
  const allowed = new Set(["add", "resolve", "update", "topic", "roster", "summary", "kind"]);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) skip(`unknown key "${k}"`);

  if (raw.add !== undefined && !isObj(raw.add)) skip("add is not an object");
  for (const [list, items] of Object.entries(isObj(raw.add) ? raw.add : {})) {
    if (!(ADD_LISTS as readonly string[]).includes(list)) {
      skip(`add: unknown list "${list}"`);
      continue;
    }
    const [req, opt] = ADD_FIELDS[list as AddList];
    // as many as the list holds: what an earlier item of the same patch pushes out is archived, not lost
    item: for (const given of some(arr(items, `add.${list}`), CAPS[list as AddList], `add.${list}`)) {
      // The model often writes facts as plain strings. A string is the text of a fact; for the other lists it is still a bad item.
      const it = list === "facts" && typeof given === "string" ? { text: given } : given;
      if (!isObj(it)) {
        skip(`add.${list}: item is not an object`);
        continue;
      }
      const f: Rec = {};
      for (const [k, v] of Object.entries(it)) {
        if (IGNORED_ON_ADD.has(k)) continue;
        if (!req.includes(k) && !opt.includes(k)) {
          skip(`add.${list}: unknown field "${k}"`);
          continue;
        }
        if (k === "src") {
          // the caller says where a fact comes from (ApplyCtx.src); a model cannot call its own fact the user's
          if (v !== "call") skip(`add.${list}: bad src`);
          continue;
        }
        const c = cleanText(v, fieldMax(k));
        if (c !== undefined)
          f[k] = c; // an empty optional field is just left out
        else if (req.includes(k)) {
          skip(`add.${list}: empty or non-text "${k}"`);
          continue item;
        }
      }
      const missing = req.find((k) => f[k] === undefined);
      if (missing) skip(`add.${list}: missing "${missing}"`);
      else out.add.push({ list: list as AddList, f });
    }
  }

  for (const id of some(arr(raw.resolve, "resolve"), CAPS.resolvePerPatch, "resolve")) {
    if (typeof id === "string" && ID_RE.test(id)) out.resolve.push(id);
    else skip("resolve: bad id");
  }

  for (const u of some(arr(raw.update, "update"), CAPS.updatePerPatch, "update")) {
    if (!isObj(u) || typeof u.id !== "string" || !ID_RE.test(u.id) || !isObj(u.fields)) {
      skip("update: bad entry");
      continue;
    }
    for (const k of Object.keys(u)) if (k !== "id" && k !== "fields") skip("update: unknown key");
    const ok = UPDATE_FIELDS[u.id[0]];
    const f: Rec = {};
    for (const [k, v] of Object.entries(u.fields)) {
      if (!ok.includes(k)) skip(`update ${u.id}: field "${k}" is not allowed`);
      else if (k === "status") {
        const legal = u.id[0] === "c" ? ["open", "done"] : ["open", "answered", "dropped"];
        if (typeof v === "string" && legal.includes(v)) f[k] = v;
        else skip(`update ${u.id}: bad status`);
      } else if (k === "handled" || k === "done") {
        if (typeof v === "boolean") f[k] = v;
        else skip(`update ${u.id}: ${k} must be true or false`);
      } else if (k === "side") {
        if (v === "me" || v === "them") f[k] = v;
        else skip(`update ${u.id}: bad side`);
      } else {
        const c = cleanText(v, fieldMax(k));
        if (c !== undefined) f[k] = c;
        else if (k !== "due" && k !== "to" && k !== "role" && k !== "stance") skip(`update ${u.id}: empty "${k}"`);
      }
    }
    if (Object.keys(f).length) out.update.push({ id: u.id, f });
  }

  if (raw.topic !== undefined) {
    const t = typeof raw.topic === "string" ? cleanText(raw.topic, CAPS.short) : undefined;
    if (t === undefined) skip("topic is empty or not text");
    else out.topic = t;
  }
  if (raw.kind !== undefined) {
    if (typeof raw.kind !== "string" || !(KINDS as readonly string[]).includes(raw.kind)) skip("bad kind");
    // only the user or a plan may set these (session/types.ts)
    else if (!userOnlyKind(raw.kind)) out.kind = raw.kind as MemoryKind;
  }
  if (raw.summary !== undefined) {
    if (typeof raw.summary !== "string") skip("summary is not text");
    else {
      // The summary keeps its line breaks out, like every other text; an empty summary is ignored (the memory never goes backwards).
      const s = cleanText(raw.summary, CAPS.summaryChars);
      if (s !== undefined) out.summary = clipWords(s, CAPS.summaryWords);
    }
  }
  for (const p of some(arr(raw.roster, "roster"), CAPS.roster, "roster")) {
    if (!isObj(p)) {
      skip("roster: item is not an object");
      continue;
    }
    for (const k of Object.keys(p)) if (!["name", "side", "role", "stance", "id"].includes(k)) skip(`roster: unknown field "${k}"`);
    const name = cleanText(p.name, CAPS.short);
    if (!name) {
      skip("roster: missing name");
      continue;
    }
    if (p.side !== "me" && p.side !== "them") continue; // "unknown" or empty: we cannot place this person, so leave the entry out and keep the rest of the patch
    const e: ValidPatch["roster"][number] = { name, side: p.side };
    const role = cleanText(p.role, CAPS.short);
    if (role) e.role = role;
    const stance = cleanText(p.stance, CAPS.text);
    if (stance) e.stance = stance;
    out.roster.push(e);
  }
  const usable = out.add.length + out.resolve.length + out.update.length + out.roster.length || out.topic || out.summary || out.kind;
  if (!usable && out.skipped.length) return { ok: false, reason: out.skipped[0] };
  return { ok: true, patch: out };
}

/** Parses model output text into a checked patch. Accepts a bare JSON object or one inside a ``` fence or surrounded by text. */
export function parsePatchText(text: string): PatchCheck {
  const t = String(text ?? "");
  const a = t.indexOf("{"),
    b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return { ok: false, reason: "no JSON object in the output" };
  let raw: unknown;
  try {
    raw = JSON.parse(t.slice(a, b + 1));
  } catch (e) {
    return { ok: false, reason: `JSON parse failed: ${(e as Error).message}` };
  }
  return validatePatch(raw);
}

// ---- apply ----

const idNum = (id: string): number => Number(id.slice(1));

function nextId(mem: SessionMemory, seq: Record<string, number>, prefix: string): string {
  const list = mem[LIST_OF[prefix]] as { id: string }[];
  const maxNow = [...list, ...(archivedOf(mem, LIST_OF[prefix]) as { id: string }[])].reduce((m, it) => Math.max(m, idNum(it.id) || 0), 0);
  const n = Math.max(seq[prefix] ?? 0, maxNow) + 1;
  seq[prefix] = n;
  return `${prefix}${n}`;
}

const key = (list: AddList, f: Rec): string => {
  switch (list) {
    case "numbers":
      return norm(`${f.what} ${f.value}`);
    case "commitments":
      return norm(`${f.who} ${f.what}`);
    case "openQuestions":
      return norm(`${f.asker} ${f.text}`);
    case "objections":
      return norm(`${f.who} ${f.text}`);
    default:
      return norm(String(f.text));
  }
};
const keyOfItem = (list: AddList, it: Rec): string => key(list, it);
/** The veto key of an item (the user removed it; the updater must not add it again). */
export const vetoKey = (list: AddList, it: Rec): string => `${list}:${keyOfItem(list, it)}`;

/** Validates a patch (an unknown value, for example parsed model JSON) and applies it to a memory. Pure: the input is never changed. */
export function applyPatch(mem: SessionMemory, patch: unknown, ctx: ApplyCtx): ApplyResult {
  const chk = validatePatch(patch);
  if (!chk.ok) return { mem, applied: false, reason: chk.reason, notes: [] };
  const p = chk.patch;
  const notes: string[] = p.skipped.map((s) => `skipped: ${s}`);
  const next: SessionMemory = {
    ...mem,
    topic: { now: mem.topic.now, history: mem.topic.history.slice() },
    roster: mem.roster.map((x) => ({ ...x })),
    facts: mem.facts.map((x) => ({ ...x })),
    numbers: mem.numbers.map((x) => ({ ...x })),
    commitments: mem.commitments.map((x) => ({ ...x })),
    openQuestions: mem.openQuestions.map((x) => ({ ...x })),
    decisions: mem.decisions.map((x) => ({ ...x })),
    objections: mem.objections.map((x) => ({ ...x })),
    mustCover: mem.mustCover.map((x) => ({ ...x })),
  };
  if (mem.archive) {
    const a = { ...mem.archive } as Archive;
    for (const k of ARCHIVED_LISTS) (a[k] as object[]) = (mem.archive[k] ?? []).map((x) => ({ ...x }));
    next.archive = a;
  }
  const seq: Record<string, number> = { ...(mem.seq ?? {}) };
  let changed = false;
  const src = ctx.src ?? "call";

  if (p.kind && p.kind !== next.kind) {
    if (next.kindLocked) notes.push(`kind locked to ${next.kind}, ignored ${p.kind}`);
    else {
      next.kind = p.kind;
      changed = true;
    }
  }

  for (const { name, side, role, stance } of p.roster) {
    if (voiceNumber(name)) continue; // "Speaker 2" is a voice, not a person: it would reach the next call's "Last time"
    const have = next.roster.find((x) => norm(x.name) === norm(name));
    if (have) {
      const before = JSON.stringify(have);
      have.side = side;
      if (role) have.role = role;
      if (stance) have.stance = stance;
      if (JSON.stringify(have) !== before) changed = true;
    } else if (next.roster.length < CAPS.roster) {
      const person: Person = { id: nextId(next, seq, "p"), name, side };
      if (role) person.role = role;
      if (stance) person.stance = stance;
      next.roster.push(person);
      changed = true;
    } else notes.push(`roster full, skipped ${name}`);
  }

  for (const { list, f } of p.add) {
    const arr = next[list] as unknown as Rec[];
    const k = key(list, f);
    if (mem.vetoed?.includes(`${list}:${k}`)) {
      notes.push(`${list} item was removed by the user, skipped`);
      continue;
    }
    if ([...archivedOf(next, list), ...arr].some((it) => keyOfItem(list, it) === k && (list !== "openQuestions" || it.status === "open"))) {
      notes.push(`duplicate ${list} item skipped`);
      continue;
    }
    const id = nextId(next, seq, PREFIX[list]);
    let item: Rec;
    switch (list) {
      case "facts":
        item = { id, text: f.text, ...(f.who ? { who: f.who } : {}), at: ctx.now, src };
        break;
      case "numbers":
        item = { id, what: f.what, value: f.value, ...(f.who ? { who: f.who } : {}), at: ctx.now };
        break;
      case "commitments":
        item = { id, who: f.who, what: f.what, ...(f.due ? { due: f.due } : {}), at: ctx.now, status: "open" };
        break;
      case "openQuestions":
        item = { id, asker: f.asker, ...(f.to ? { to: f.to } : {}), text: f.text, at: ctx.now, status: "open" };
        break;
      case "decisions":
        item = { id, text: f.text, at: ctx.now };
        break;
      default:
        item = { id, who: f.who, text: f.text, at: ctx.now, handled: false };
    }
    arr.push(item);
    changed = true;
  }

  const find = (id: string): Rec | undefined => {
    const l = LIST_OF[id[0]];
    return (next[l] as unknown as Rec[]).find((it) => it.id === id) ?? archivedOf(next, l).find((it) => it.id === id);
  };

  for (const id of p.resolve) {
    const it = find(id);
    if (!it) {
      notes.push(`resolve: unknown id ${id}`);
      continue;
    }
    const before = JSON.stringify(it);
    if (id[0] === "c") it.status = "done";
    else if (id[0] === "q") {
      if (it.status === "open") it.status = "answered";
    } else if (id[0] === "o") it.handled = true;
    else if (id[0] === "m") it.done = true;
    else {
      notes.push(`resolve: ${id} cannot be resolved`);
      continue;
    }
    if (JSON.stringify(it) !== before) changed = true;
  }

  for (const { id, f } of p.update) {
    const it = find(id);
    if (!it) {
      notes.push(`update: unknown id ${id}`);
      continue;
    }
    // What the user or the plan wrote is theirs. A patch from the call may not rewrite it: what was heard is kept next to it, as a fact of the call.
    if (src === "call" && id[0] === "f" && it.src !== "call") {
      const text = String(f.text ?? "");
      const k = key("facts", { text });
      const known =
        !text || mem.vetoed?.includes(`facts:${k}`) || [...archivedOf(next, "facts"), ...next.facts].some((x) => keyOfItem("facts", x as Rec) === k);
      notes.push(`update ${id}: not from the call, left as it is`);
      if (!known) {
        next.facts.push({ id: nextId(next, seq, "f"), text, ...(f.who ? { who: String(f.who) } : {}), at: ctx.now, src });
        changed = true;
      }
      continue;
    }
    if (src === "call" && id[0] === "m" && f.text !== undefined) {
      delete f.text; // a point the user wants to cover: the call can only tick it off
      notes.push(`update ${id}: the text is the user's, left as it is`);
    }
    const before = JSON.stringify(it);
    for (const [k, v] of Object.entries(f)) {
      if (k === "status") {
        // forward only: open -> done / answered / dropped; a finished item stays finished
        if (it.status === "open" && v !== "open") it.status = v;
        else if (it.status !== "open") notes.push(`update ${id}: status is final`);
      } else if (k === "handled" || k === "done") {
        if (v === true) it[k] = true;
        else if (it[k] === true) notes.push(`update ${id}: ${k} cannot go back`);
      } else it[k] = v;
    }
    if (JSON.stringify(it) !== before) changed = true;
  }

  if (p.topic !== undefined && norm(p.topic) !== norm(next.topic.now)) {
    next.topic = { now: p.topic, history: [...next.topic.history, { label: p.topic, from: ctx.now }] };
    changed = true;
  }
  if (p.summary !== undefined && p.summary !== next.summary) {
    next.summary = p.summary;
    changed = true;
  }

  if (!changed) return { mem, applied: false, reason: "nothing to change", notes };
  const capped = enforceCaps(next);
  capped.seq = seq;
  capped.ver = mem.ver + 1;
  capped.updatedAt = ctx.now;
  return { mem: capped, applied: true, notes };
}

/**
 * The user picks the call mode (control command `mode`). A built-in kind locks it: the memory updater can no longer change it.
 * A custom mode id (from the pack) locks the current kind and sets `modeId`. "auto" unlocks and clears the custom mode, so the updater may guess again.
 * `customIds` are the ids the pack knows. An id nobody knows returns undefined (the caller says so). Pure.
 */
export function setMode(mem: SessionMemory, mode: string, now: number, customIds: readonly string[] = []): SessionMemory | undefined {
  const bump = (m: SessionMemory): SessionMemory => ({ ...m, ver: mem.ver + 1, updatedAt: now });
  const strip = ({ modeId: _m, ...rest }: SessionMemory): SessionMemory => rest;
  if (mode === "auto") return mem.kindLocked || mem.modeId ? bump(strip({ ...mem, kindLocked: false })) : mem;
  if ((KINDS as readonly string[]).includes(mode)) {
    const kind = mode as MemoryKind;
    return mem.kind === kind && mem.kindLocked && !mem.modeId ? mem : bump({ ...strip(mem), kind, kindLocked: true });
  }
  if (customIds.includes(mode)) return mem.modeId === mode && mem.kindLocked ? mem : bump({ ...mem, kindLocked: true, modeId: mode });
  return undefined;
}
