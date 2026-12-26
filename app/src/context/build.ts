// buildContext: the one place that assembles the input of every v2 model call. Pure: no clock, no network, no files.
//
//   system[0]  A      shared: rules, profile, house style, answer bank index, brief digest. Same bytes for every role. Marker 1 h.
//   files      the attached files, when they are too large to repeat next to every question and small enough to send whole. The same bytes for every call
//                     that sees files, so it is written once. Marker 1 h.
//   system[1]  rules  the role's fixed instructions (the text before the per-call facts). Same bytes for every call of the role. Marker 1 h for the roles
//                     that run often (see cache.ts CACHE_POLICY).
//   system[2]  B      the memory block (with its summary). Marker 5 min for the roles that call twice between two patches. Left out when empty.
//   system[3]  data   the role's per-call facts (user name, roster, bank candidates, call frame). Never cached.
//   messages   C      one user message: small files whole, or passages found by search in very large ones, the notes that are not in the memory, the raw
//                     transcript tail, the trigger. Not cached; with `tailChunk` the tail is cut into chunks at content-defined anchors so the older part
//                     keeps the same bytes while the window grows (append-only), and the last full chunk carries a marker.
// Why this order: a cached prefix must be byte-identical, so what changes least goes first. The memory block changes every patch, the facts change
// every call, the rules never. The old order (A, B, role) cached the memory across roles but left the 700 token rules unmarked.
//
// Everything that came from people or files is untrusted: it is stripped of our tags and angle brackets are escaped.
// The strings the caller passes for rules, profile, house style and bank index are the app's own text and go in as they are.
//
// The input never goes over the role's total budget (files that are sent whole, and notes that are not in the memory, come on top of it). When it would, parts
// are cut in a fixed order (see TRIM_STEPS):
//   1 background chunks after the best one, 2 raw tail (oldest lines first), 3 memory (down to a floor; its summary detail goes before any fact),
//   4 the best background chunk, 5 memory (to nothing), 6 role instructions, 7 trigger, 8 block A.
// The best chunk stays longer than the raw tail: a question about a fact in a loaded file is answered by that chunk, and the tail is mostly in the memory too.
import type { Digest } from "../session/seed.ts";
import { escapeUntrusted, renderMemoryDetailed } from "../session/render.ts";
import { isEmptyMemory, type SessionMemory } from "../session/types.ts";
import { DEFAULT_BUDGETS, estimateTokens, MEMORY_FLOOR_TOKENS, RETRIEVE, truncateToTokens, type Budgets, type Role, type RoleBudget } from "./budget.ts";
import { CACHE_POLICY, splitRoleText, type CachePolicy } from "./cache.ts";
import { makeRecord, type CtxRecord } from "./record.ts";
import { addCounts, charCounts } from "./calibration.ts";
import {
  buildIndex,
  chunkText,
  indexChunks,
  indexPassages,
  passageText,
  search,
  searchPassages,
  type Bm25Index,
  type Chunk,
  type PassageIndex,
} from "./retrieve.ts";
import { cleanText } from "../session/patch.ts";

/** `spk`: the number of an other-side voice, shown while it has no name. */
export type RawLine = { side: "me" | "them"; text: string; name?: string; spk?: number; /** Wall ms. */ at?: number };
/** Block A: what is the same for every call of the model. The same bytes each time, so the provider's prompt cache hits. */
export type SharedContext = {
  rules?: string;
  profile?: string;
  houseStyle?: string;
  /** the answer bank as "id: title" lines */
  bankIndex?: string;
  digest?: Digest;
  /** a ready index over the background files; built from digest.chunks when missing (and cached per digest) */
  index?: Bm25Index;
  /** the chunks are files the user attached: a set that is not too large is sent whole */
  filesWhole?: boolean;
  /** the attached files as they are; made from digest.chunks when missing */
  docs?: readonly Doc[];
  /** What the user typed for this call, one note each, as it is now. A note that is not in the memory block goes next to the question. */
  notes?: readonly string[];
};
export type Doc = { source?: string; text: string };
/** One system message. `cache`: the prompt up to and with this block may be cached for this long. */
export type Block = { name: "shared" | "files" | "role" | "memory" | "data"; text: string; cache?: "1h" | "5m" };
/** A part of the user message. Only used when the tail is cached in chunks. */
export type MessagePart = { type: "text"; text: string; providerOptions?: { anthropic: { cacheControl: { type: "ephemeral"; ttl: "1h" | "5m" } } } };
/** Everything one model call may see. */
export type ContextInput = {
  role: Role;
  roleInstructions: string;
  memory: SessionMemory;
  rawLines: RawLine[];
  /** the sentence or question that caused this call */
  trigger: string;
  /** One fixed instruction of our own after the trigger, the last thing the model reads (the language to answer in). Never text from the call. */
  ending?: string;
  budgets?: Budgets;
  shared?: SharedContext;
  /** Cache markers for this call. Defaults to CACHE_POLICY[role]. */
  cache?: Partial<CachePolicy>;
};
/** What to send, and `record`: what was sent, for the log. */
export type ContextOutput = {
  system: Block[];
  /** The user message as one text (always set; this is what tests and logs read). */
  messages: { role: "user"; content: string }[];
  /** The same message in parts with the cache marker on the last closed chunk. Only set when the tail is cached (policy `tailChunk` > 0). Send this one when it is there. */
  parts?: MessagePart[];
  record: CtxRecord;
};
/** The messages to hand to the model: the parts with cache markers when there are any, else the plain message. */
export const modelMessages = (ctx: Pick<ContextOutput, "messages" | "parts">): { role: "user"; content: string | MessagePart[] }[] =>
  ctx.parts ? [{ role: "user", content: ctx.parts }] : ctx.messages;

/** What is cut first when the whole is over the total budget of the role. */
export const TRIM_STEPS = ["retrievedRest", "rawTail", "memory", "retrievedTop", "memoryAll", "roleInstructions", "trigger", "shared"] as const;

const indexCache = new WeakMap<object, Bm25Index>();
function indexFor(sh: SharedContext | undefined): Bm25Index | undefined {
  if (!sh) return undefined;
  if (sh.index) return sh.index;
  const ch = sh.digest?.chunks;
  if (!ch?.length) return undefined;
  let ix = indexCache.get(ch);
  if (!ix) {
    ix = buildIndex(ch.map((c, i): Chunk => ({ id: c.id ?? String(i + 1), text: c.text, source: c.source })));
    indexCache.set(ch, ix);
  }
  return ix;
}

const esc = escapeUntrusted;

const passageCache = new WeakMap<object, PassageIndex>();
/** The files as short passages, or the chunks as they are when only those are known. Made once per set of files. */
function passagesFor(docs: readonly Doc[] | undefined, chunks: Chunk[]): PassageIndex {
  const key = docs ?? chunks;
  let ix = passageCache.get(key);
  if (!ix) passageCache.set(key, (ix = docs ? indexPassages(docs) : indexChunks(chunks)));
  return ix;
}
const blockCache = new WeakMap<object, { text: string; tokens: number }>();
/** The files as one block, file after file: the same bytes on every call, or the cache does not hit. */
function filesBlock(docs: readonly Doc[]): { text: string; tokens: number } {
  let b = blockCache.get(docs);
  if (!b) {
    const text = `<background_files>\n${docs.map((d) => `[${esc(d.source ?? "file")}]\n${esc(d.text.trim())}\n`).join("\n")}</background_files>\n`;
    blockCache.set(docs, (b = { text, tokens: estimateTokens(text) }));
  }
  return b;
}

/** The notes that the memory block does not hold (typed after the call began, longer than a memory item, or pushed out of a full list), each with the heading
 *  above it. When they are too many: the ones closest to the question, then the newest. */
function restOfNotes(notes: readonly string[] | undefined, memoryText: string, question: string, before: string[]): string {
  let head: string | undefined;
  const missing: Chunk[] = [];
  for (const [i, raw] of (notes ?? []).entries()) {
    const text = cleanText(raw, 100_000);
    if (!text) continue;
    if (/^#|:$/.test(text)) head = text;
    const path = head && head !== text ? { path: [head] } : {};
    chunkText(text, RETRIEVE.passageTokens).forEach((t, k) => {
      if (!memoryText.includes(esc(t))) missing.push({ id: `${i}.${k}`, text: t, ...path });
    });
  }
  if (!missing.length) return "";
  const line = (c: Chunk) => `- ${[...(c.path ?? []), c.text].map(esc).join(" ")}`;
  const found = searchPassages(indexChunks(missing), question, before, RETRIEVE.notesTokens).map((h) => h.chunk);
  const keep = new Set<Chunk>();
  let left = RETRIEVE.notesTokens;
  for (const c of [...found, ...missing.toReversed()]) {
    if (keep.has(c) || estimateTokens(line(c)) + 1 > left) continue;
    keep.add(c);
    left -= estimateTokens(line(c)) + 1;
  }
  return keep.size
    ? `[notes for this call]\n${missing
        .filter((c) => keep.has(c))
        .map(line)
        .join("\n")}\n`
    : "";
}

/** Every chunk of a small set of files, the best match first (so a trim keeps it). Undefined when the files are too big to send whole. */
function wholeFiles(ix: Bm25Index, query: string): { chunk: Chunk }[] | undefined {
  if (ix.chunks.reduce((n, c) => n + estimateTokens(c.text), 0) > RETRIEVE.wholeTokens) return undefined;
  const found = search(ix, query, { topK: ix.chunks.length, maxTokens: Infinity, minScore: 0 });
  const ids = new Set(found.map((h) => h.chunk.id));
  return [...found, ...ix.chunks.filter((c) => !ids.has(c.id)).map((chunk) => ({ chunk }))];
}

/** Brief digest as text for block A: people and likely questions. (Agenda and facts go into the memory when it is seeded.) */
export function renderDigest(d: Digest | undefined): string {
  if (!d) return "";
  const lines: string[] = [];
  if (d.roster?.length)
    lines.push(
      "People:",
      ...d.roster.map((p) => `- ${esc(p.name)}${p.side || p.role ? " (" + [p.side, p.role && esc(p.role)].filter(Boolean).join(", ") + ")" : ""}`),
    );
  if (d.likelyQuestions?.length)
    lines.push("Likely questions (draft answers, not checked by the user):", ...d.likelyQuestions.map((q) => `- ${esc(q.q)}${q.a ? " -> " + esc(q.a) : ""}`));
  return lines.length ? `<wingman_context>\n${lines.join("\n")}\n</wingman_context>` : "";
}

const section = (title: string, body: string | undefined): string => (body?.trim() ? `${title}:\n${body.trim()}\n\n` : "");

/** Block A. The result depends only on `sh` and the shared cap, never on the role. */
function buildShared(sh: SharedContext | undefined, cap: number): { text: string; parts: Record<string, number>; cut: boolean } {
  const order = ["rules", "profile", "houseStyle", "bankIndex", "digest"] as const;
  const texts: Record<(typeof order)[number], string> = {
    rules: sh?.rules?.trim() ? sh.rules.trim() + "\n\n" : "",
    profile: section("Profile", sh?.profile),
    houseStyle: section("House style", sh?.houseStyle),
    bankIndex: section("Answer bank (id: title)", sh?.bankIndex),
    digest: section("Pre-meeting brief", renderDigest(sh?.digest)),
  };
  const sum = () => order.reduce((n, k) => n + estimateTokens(texts[k]), 0);
  let cut = false;
  // cut order, least important first: brief digest, bank index, house style, profile, rules
  for (const k of ["digest", "bankIndex", "houseStyle", "profile", "rules"] as const) {
    const over = sum() - cap;
    if (over <= 0) break;
    cut = true;
    texts[k] = truncateToTokens(texts[k], Math.max(0, estimateTokens(texts[k]) - over));
  }
  const parts: Record<string, number> = {};
  for (const k of order) parts[k] = estimateTokens(texts[k]);
  return { text: order.map((k) => texts[k]).join(""), parts, cut };
}

// A name on the "me" side is a second voice on the user's side (a room mic, two people at one desk): it gets its own label, "me (Voice 2)".
const lineText = (l: RawLine): string => {
  const who = l.name ?? (l.side === "them" && l.spk ? `Speaker ${l.spk}` : "");
  return `${l.side === "me" ? "me" : "them"}${who ? ` (${esc(who)})` : ""}: ${esc(l.text).replace(/\s+/g, " ").trim()}`;
};

/** A line starts a chunk when the hash of its text is a multiple of `chunk`. The anchors depend only on the text, so every call sees the same ones. */
const isAnchor = (text: string, chunk: number): boolean => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) % chunk === 0;
};

/** The tail as one text and, when `chunk` > 0 and the window holds at least two anchors, as pieces: `stable` (closed chunks, each ending in a newline; the first
 *  starts with the open tag) and `rest` (the lines after the last anchor and the close tag). `text` is what is sent: in the chunked case the lines before
 *  the first anchor are left out, so the window only moves when a whole chunk leaves it and between those moments each call extends the same bytes. */
/** How many of the OLDEST lines fit in `allowance` tokens, at least one (renderTailParts cuts a line that is too long on its own). */
export function oldestThatFit(lines: RawLine[], allowance: number): number {
  let used = estimateTokens("<call_transcript>\n\n</call_transcript>"),
    n = 0;
  while (n < lines.length && (used += estimateTokens(lineText(lines[n]) + "\n")) <= allowance) n++;
  return Math.max(n, Math.min(1, lines.length));
}

/** The newest lines that fit in `allowance` tokens, wrapped in the transcript tag. The newest line is cut when it alone is too long. */
export function renderTailParts(lines: RawLine[], allowance: number, chunk: number): { text: string; stable: string[]; rest: string } {
  const open = "<call_transcript>\n",
    close = "\n</call_transcript>";
  const wrap = (body: string) => open + body + close;
  if (estimateTokens(wrap("")) > allowance) return { text: "", stable: [], rest: "" };
  const kept: string[] = [];
  let used = estimateTokens(wrap(""));
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lineText(lines[i]);
    const c = estimateTokens(t + "\n");
    if (used + c > allowance) {
      if (!kept.length) {
        const room = allowance - used - 1;
        if (room > 8) kept.unshift(truncateToTokens(t, room));
      }
      break;
    }
    kept.unshift(t);
    used += c;
  }
  const text = wrap(kept.join("\n"));
  if (chunk <= 0 || kept.length < 3) return { text, stable: [], rest: "" };
  const anchors = kept.map((t, i) => (isAnchor(t, chunk) ? i : -1)).filter((i) => i >= 0);
  if (anchors.length < 2) return { text, stable: [], rest: "" };
  const last = anchors[anchors.length - 1];
  const stable: string[] = [];
  for (let k = 0; k < anchors.length - 1; k++) {
    const body = kept.slice(anchors[k], anchors[k + 1]).join("\n") + "\n";
    stable.push(k === 0 ? open + body : body);
  }
  const rest = kept.slice(last).join("\n") + close;
  return { text: stable.join("") + rest, stable, rest };
}

/** The label of a chunk's source for the card record: the file name only, one short line (the name came from a file the user loaded). */
const srcLabel = (s: string | undefined): string =>
  Array.from(
    String(s ?? "file")
      .replace(/^.*[\\/]/, "")
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
      .trim() || "file",
  )
    .slice(0, 40)
    .join("");

function renderRetrieved(hits: { chunk: Chunk }[], allowance: number, notes = ""): { text: string; ids: string[]; sources: { id: string; src: string }[] } {
  const ids: string[] = [];
  const sources: { id: string; src: string }[] = [];
  let body = notes;
  for (const h of hits) {
    const piece = esc(passageText(h.chunk));
    const next = body + piece;
    if (estimateTokens(`<background_files>\n${next}</background_files>\n`) > allowance) break;
    body = next;
    ids.push(h.chunk.id);
    sources.push({ id: h.chunk.id, src: srcLabel(h.chunk.source) });
  }
  return body ? { text: `<background_files>\n${body}</background_files>\n`, ids, sources } : { text: "", ids: [], sources: [] };
}

const renderTrigger = (t: string, allowance: number, ending = ""): string => {
  const body = esc(t).replace(/\s+/g, " ").trim();
  const wrap = (b: string) => `\n<trigger>${b}</trigger>${ending ? `\n${ending}` : ""}`;
  const frame = estimateTokens("\n<trigger></trigger>"); // our own ending is not taken off the question
  if (frame > allowance) return "";
  return wrap(truncateToTokens(body, allowance - frame));
};

/** Builds the messages of one model call inside the token budget of its role. Pure: no network, no clock. */
export function buildContext(inp: ContextInput): ContextOutput {
  const rb: RoleBudget = (inp.budgets ?? DEFAULT_BUDGETS)[inp.role];
  const trimmed: string[] = [];

  // ---- block A: the same for every role ----
  const A = buildShared(inp.shared, rb.shared);
  if (A.cut) trimmed.push("shared");

  // ---- allowances, cut in TRIM_STEPS order until the total fits ----
  const al = { retrieved: rb.retrieved, rawTail: rb.rawTail, memory: rb.memory, roleInstructions: rb.roleInstructions, trigger: rb.trigger };
  const pol: CachePolicy = { ...CACHE_POLICY[inp.role], ...inp.cache };
  const ix = rb.retrieved > 0 ? indexFor(inp.shared) : undefined;
  const query = [inp.trigger, ...inp.rawLines.slice(-3).map((l) => l.text)].join(" ");
  const whole = ix && inp.shared?.filesWhole ? wholeFiles(ix, query) : undefined;
  // Files that are too large for that go into a cached block, the same on every call; only larger ones are searched.
  const docs: readonly Doc[] | undefined = ix && !whole ? (inp.shared!.docs ?? ix.chunks) : undefined;
  const block = docs && inp.shared?.filesWhole && filesBlock(docs).tokens <= (rb.wholeFiles ?? RETRIEVE.wholeCachedTokens) ? filesBlock(docs) : undefined;
  const before = inp.rawLines
    .slice(-6)
    .map((l) => l.text)
    .filter((t) => !inp.trigger.includes(t))
    .slice(-3);
  const hits = whole ?? (docs && !block ? searchPassages(passagesFor(inp.shared!.docs, ix!.chunks), inp.trigger, before, rb.retrieved) : []);
  const notes =
    rb.retrieved > 0
      ? restOfNotes(inp.shared?.notes, rb.memory > 0 && !isEmptyMemory(inp.memory) ? renderMemoryDetailed(inp.memory, rb.memory).text : "", inp.trigger, before)
      : "";
  // what is sent whole rides on top of the role's budget: attaching it never costs the transcript or the memory
  const small = whole || notes ? estimateTokens(renderRetrieved(whole ?? [], Infinity, notes).text) : 0;
  const extra = small + (block?.tokens ?? 0);
  if (small) al.retrieved = small + (whole ? 0 : rb.retrieved);
  let topOnly = false; // trim step 1: only the best chunk is kept

  type Made = {
    memory: ReturnType<typeof renderMemoryDetailed>;
    retrieved: { text: string; ids: string[]; sources: { id: string; src: string }[] };
    tail: string;
    stable: string[];
    rest: string;
    role: string;
    trig: string;
  };
  const make = (): Made => ({
    memory: rb.memory > 0 && !isEmptyMemory(inp.memory) ? renderMemoryDetailed(inp.memory, al.memory) : { text: "", tokens: 0, trimmed: [] },
    retrieved: al.retrieved > 0 ? renderRetrieved(topOnly ? hits.slice(0, 1) : hits, al.retrieved, notes) : { text: "", ids: [], sources: [] },
    ...(al.rawTail > 0
      ? (({ text, stable, rest }) => ({ tail: text, stable, rest }))(renderTailParts(inp.rawLines, al.rawTail, pol.tailChunk))
      : { tail: "", stable: [], rest: "" }),
    role: truncateToTokens(inp.roleInstructions.trim(), al.roleInstructions),
    trig: renderTrigger(inp.trigger, al.trigger, inp.ending),
  });
  // Block sizes below are counted per part, exactly as the record counts them, so "over budget" and "record.tokens" agree.
  const partsOf = (m: Made): Record<string, number> => ({
    ...A.parts,
    memory: m.memory.tokens,
    roleInstructions: estimateTokens(m.role),
    retrieved: estimateTokens(m.retrieved.text) + (block?.tokens ?? 0),
    rawTail: estimateTokens(m.tail),
    trigger: estimateTokens(m.trig),
  });
  const total = (m: Made) => Object.values(partsOf(m)).reduce((a, b) => a + b, 0);

  let made = make();
  const over = () => total(made) - rb.total - extra;
  const cutTo = (cur: number): number => Math.max(0, cur - over());
  for (const step of TRIM_STEPS) {
    if (over() <= 0) break;
    const before = total(made);
    switch (step) {
      case "retrievedRest":
        topOnly = hits.length > 1;
        break;
      case "rawTail":
        al.rawTail = cutTo(estimateTokens(made.tail));
        break;
      case "memory":
        al.memory = Math.max(Math.min(MEMORY_FLOOR_TOKENS, al.memory), cutTo(made.memory.tokens));
        break;
      case "retrievedTop":
        al.retrieved = cutTo(estimateTokens(made.retrieved.text));
        break;
      case "memoryAll":
        al.memory = cutTo(made.memory.tokens);
        break;
      case "roleInstructions":
        al.roleInstructions = cutTo(estimateTokens(made.role));
        break;
      case "trigger":
        al.trigger = cutTo(estimateTokens(made.trig) - (inp.ending ? estimateTokens(`\n${inp.ending}`) : 0));
        break;
      case "shared":
        break;
    }
    if (step !== "shared") {
      made = make();
      if (total(made) < before) trimmed.push(step);
    }
  }
  let aText = A.text;
  let aParts = A.parts;
  if (over() > 0) {
    // Last resort, only for a budget table that cannot hold even the bare parts: cut block A. It then differs between roles.
    const s = buildShared(inp.shared, Math.max(0, rb.shared - over()));
    aText = s.text;
    aParts = s.parts;
    if (!trimmed.includes("shared")) trimmed.push("shared");
  }

  const parts: Record<string, number> = {
    ...aParts,
    memory: made.memory.tokens,
    roleInstructions: estimateTokens(made.role),
    retrieved: estimateTokens(made.retrieved.text) + (block?.tokens ?? 0),
    rawTail: estimateTokens(made.tail),
    trigger: estimateTokens(made.trig),
  };
  for (const t of made.memory.trimmed) trimmed.push(`memory:${t}`);

  const system: Block[] = [];
  const { rules, data } = splitRoleText(made.role);
  if (aText.trim()) system.push({ name: "shared", text: aText, cache: "1h" });
  // Before the rules, so the roles share one copy. Marked only for the roles that run often: a one-off call would pay for a write nobody reads.
  if (block) system.push({ name: "files", text: block.text, ...(pol.rules && !pol.tailChunk ? { cache: "1h" as const } : {}) });
  if (rules) system.push({ name: "role", text: rules, ...(pol.rules ? { cache: pol.rules } : {}) });
  if (made.memory.text) system.push({ name: "memory", text: made.memory.text, ...(pol.memory ? { cache: pol.memory } : {}) });
  if (data) system.push({ name: "data", text: data });
  // The user message. With a cached tail the transcript comes first (its closed chunks are the cached prefix), then the background and the trigger.
  const chunked = made.stable.length > 0;
  let content = chunked ? made.tail + made.retrieved.text + made.trig : made.retrieved.text + made.tail + made.trig;
  let msgParts: MessagePart[] | undefined;
  if (chunked) {
    const mark = { anthropic: { cacheControl: { type: "ephemeral" as const, ttl: "5m" as const } } };
    msgParts = [
      ...made.stable.map((text, i): MessagePart => ({ type: "text", text, ...(i === made.stable.length - 1 ? { providerOptions: mark } : {}) })),
      { type: "text", text: made.rest + made.retrieved.text + made.trig },
    ];
  } else if (!content) {
    content = "(no new lines)";
    parts.trigger += estimateTokens(content);
  }
  const sent = [aText, ...system.filter((b) => b.name !== "shared").map((b) => b.text), content];
  const record = makeRecord({
    role: inp.role,
    memV: inp.memory.ver,
    parts,
    trimmed,
    a: aText,
    b: (block?.text ?? "") + made.memory.text,
    chunks: block ? docs!.map((_, i) => String(i + 1)) : made.retrieved.ids,
    sources: block ? docs!.map((d, i) => ({ id: String(i + 1), src: srcLabel(d.source) })) : made.retrieved.sources,
    chars: sent.map(charCounts).reduce(addCounts, { ascii: 0, hebrew: 0, other: 0 }),
  });
  return { system, messages: [{ role: "user", content }], ...(msgParts ? { parts: msgParts } : {}), record };
}
