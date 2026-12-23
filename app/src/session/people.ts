// People across calls: a small local index of finished calls by the names on their roster, so a new call can start with a few "Last time" facts
// about people you have met before (open promises, the last topic). Everything is local and needs no model call.
//   indexFinishedCalls(o)  reads the calls that ended since the last run (calls/<id>/call.json + session.json) and updates people.json
//   pastFactsFor(names, o) up to 5 facts for the names, newest first, open promises before topics (src "past" once they are in a memory)
// The index holds short strings that came from the user's own saved calls. It lives in the data folder (mode 600) and is never sent anywhere
// except inside the call memory, like any other fact. Turn it off with context.pastCalls.
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanText } from "./patch.ts";
import { loadMemory } from "./store.ts";
import { voiceNumber } from "../speakers.ts";
import { withArchive, type SessionMemory } from "./types.ts";

/** The index of people from finished calls, in the data folder. */
export const PEOPLE_FILE = "people.json";
/** At most this many "last time" facts for one meeting. */
export const MAX_PAST_FACTS = 5;
const MAX_PEOPLE = 300;
const MAX_CALLS_PER_PERSON = 3;
const MAX_DONE = 600;
const MAX_BLOCKED = 200;
const MAX_KW = 12;
const MAX_SCAN = 300;
const MAX_PROMISES = 3;

/** `kw`: up to 12 plain words that say what the call was about (company, topic, summary). Local bag of words, no model.
 *  `company`: what stood in brackets after this person's name in the meeting plan ("Dana Levi (Acme)"). */
export type PastCall = { id: string; at: number; topic?: string; promises: { who: string; text: string }[]; kw?: string[]; company?: string };
/** One person and the finished calls they were on. */
export type PersonRec = { name: string; calls: PastCall[] };
/** `blocked`: names (normalised) the user deleted from the list. A later call does not bring them back. */
export type PeopleIndex = { v: 1; people: Record<string, PersonRec>; done: string[]; blocked?: string[] };
/** A fact about an earlier call, before it becomes a memory fact. `at` is the end of that call (epoch ms). */
export type PastFact = { text: string; who: string; at: number; callId: string; kind: "promise" | "topic" };

/** The person kept under this key. Own keys only: "constructor" is also a name that every object has. */
const stored = (idx: PeopleIndex, key: string): PersonRec | undefined => (Object.hasOwn(idx.people, key) ? idx.people[key] : undefined);
const empty = (): PeopleIndex => ({ v: 1, people: {}, done: [] });

/** Lower case, no accents or punctuation, single spaces. Works for Hebrew and Latin letters. */
export const normName = (n: string): string =>
  String(n ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const tokenSet = (n: string) =>
  new Set(
    normName(n)
      .split(" ")
      .filter((t) => t.length >= 2),
  );
/** Same person: equal names, or every word of the shorter name is in the longer one ("Dana" and "Dana Levi"). One-letter words never count. */
export function sameName(a: string, b: string): boolean {
  const na = normName(a),
    nb = normName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = tokenSet(a),
    tb = tokenSet(b);
  if (!ta.size || !tb.size) return false;
  const [small, big] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  return [...small].every((t) => big.has(t));
}

/** "unreadable": the file is there but is damaged, too big or from a newer version. It holds the list of deleted names, so nothing may write over it. */
export function loadIndex(file: string): { state: "ok" | "missing" | "unreadable"; idx: PeopleIndex } {
  const bad = { state: "unreadable" as const, idx: empty() };
  try {
    if (statSync(file).size > 4_000_000) return bad;
    const j = JSON.parse(readFileSync(file, "utf8")) as Partial<PeopleIndex>;
    if (!j || j.v !== 1 || typeof j.people !== "object" || !j.people) return bad;
    const people: Record<string, PersonRec> = {};
    for (const [k, p] of Object.entries(j.people)) {
      if (!p || typeof p.name !== "string" || !Array.isArray(p.calls)) continue;
      const calls = p.calls.flatMap((c): PastCall[] => {
        if (!c || typeof c.id !== "string" || !Number.isFinite(c.at)) return [];
        const topic = cleanText(c.topic, 120);
        const promises = (Array.isArray(c.promises) ? c.promises : []).flatMap((x) => {
          const who = cleanText(x?.who, 60),
            text = cleanText(x?.text, 140);
          return who && text ? [{ who, text }] : [];
        });
        const kw = (Array.isArray(c.kw) ? c.kw : []).filter((w): w is string => typeof w === "string" && w.length >= 2 && w.length <= 30).slice(0, MAX_KW);
        const company = cleanText(c.company, 60);
        return [
          {
            id: c.id.slice(0, 60),
            at: c.at,
            ...(topic ? { topic } : {}),
            promises: promises.slice(0, MAX_PROMISES),
            ...(kw.length ? { kw } : {}),
            ...(company ? { company } : {}),
          },
        ];
      });
      const name = cleanText(p.name, 80);
      if (name && calls.length) people[k] = { name, calls: calls.slice(0, MAX_CALLS_PER_PERSON) };
    }
    const blocked = (Array.isArray(j.blocked) ? j.blocked : []).filter((x): x is string => typeof x === "string").slice(-MAX_BLOCKED);
    const done = Array.isArray(j.done) ? j.done.filter((x) => typeof x === "string").slice(-MAX_DONE) : [];
    return { state: "ok", idx: { v: 1, people, done, ...(blocked.length ? { blocked } : {}) } };
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? { state: "missing", idx: empty() } : bad;
  }
}
/** The index, or an empty one when the file is missing or bad. */
export const readIndex = (file: string): PeopleIndex => loadIndex(file).idx;

/**
 * The user's reset of a list that cannot be read: the file is kept as people.bad and a new list starts. The calls that are already saved count as
 * read, so nobody the user had deleted comes back from them. Returns false when the list was fine (nothing is changed).
 */
export function resetPast(file: string, callsDir: string): boolean {
  if (loadIndex(file).state !== "unreadable") return false;
  let done: string[] = [];
  try {
    done = readdirSync(callsDir)
      .filter((n) => n !== "latest")
      .sort()
      .slice(-MAX_DONE);
  } catch {
    /* no calls yet */
  }
  renameSync(file, join(file, "..", "people.bad"));
  writeIndex(file, { ...empty(), done });
  return true;
}
function writeIndex(file: string, idx: PeopleIndex): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(idx), { mode: 0o600 });
  renameSync(tmp, file);
}

const ME = /^(me|i|myself|אני|אנכי)$/i;

const wordSeg = new Intl.Segmenter("und", { granularity: "word" });
/**
 * Plain words that say what a call was about: the words of the topic and the other side's roles ("CTO at Acme"), then the most repeated longer words of the
 * summary. No word list: a word counts when it is long enough (4+ letters, 2+ for a topic or role) and, for the summary, repeated or capitalised. Lower case, at most 12.
 */
export function callKeywords(parts: { topic?: string; roles?: string[]; summary?: string }): string[] {
  const out: string[] = [];
  const add = (w: string) => {
    if (w && !out.includes(w)) out.push(w);
  };
  const words = (t: string) => [...wordSeg.segment(normName(t))].filter((x) => x.isWordLike).map((x) => x.segment);
  for (const t of [parts.topic ?? "", ...(parts.roles ?? [])]) for (const w of words(t)) if (w.length >= 3) add(w);
  const freq = new Map<string, number>();
  for (const w of words(parts.summary ?? "")) if (w.length >= 4) freq.set(w, (freq.get(w) ?? 0) + 1);
  for (const [w] of [...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 6)) add(w);
  return out.slice(0, MAX_KW);
}
const isMe = (who: string) => ME.test(who.trim());
/** The plain words of 3+ letters of a text. */
const plainWords = (t: string): string[] => [...wordSeg.segment(normName(t))].filter((x) => x.isWordLike && x.segment.length >= 3).map((x) => x.segment);
/** "Dana Levi (Acme), Noam" -> each name with what stands in brackets after it. */
const companies = (who: string): { name: string; company: string }[] =>
  who.split(/[,;\n]/).flatMap((w) => {
    const m = /^([^(]*)\(([^)]*)\)/.exec(w);
    return m && m[1].trim() && m[2].trim() ? [{ name: m[1].trim(), company: m[2].trim() }] : [];
  });

/** What one finished call says about the people on its roster (the other side only): the last topic and the promises still open. Null when there is nothing to remember. */
export function summarizeCall(
  id: string,
  at: number,
  mem: SessionMemory,
): { names: string[]; call: PastCall; company: (name: string) => string | undefined } | null {
  mem = withArchive(mem);
  const names = mem.roster.filter((p) => p.side !== "me").map((p) => p.name);
  if (!names.length) return null;
  const topic = cleanText(mem.topic.now || mem.topic.history.at(-1)?.label, 120);
  const promises = mem.commitments
    .filter((c) => c.status === "open")
    .slice(-MAX_PROMISES)
    .flatMap((c) => {
      const text = cleanText(c.what, 140);
      // a voice number of that call means nothing in the next one
      return text ? [{ who: isMe(c.who) ? "me" : voiceNumber(c.who) ? "them" : (cleanText(c.who, 60) ?? "?"), text }] : [];
    });
  if (!topic && !promises.length) return null;
  const kw = callKeywords({
    topic: mem.topic.now || topic,
    roles: mem.roster.filter((p) => p.side !== "me").flatMap((p) => (p.role ? [p.role] : [])),
    summary: mem.summary,
  });
  // the plan's "who joins" is kept as a fact of the call (seedForCall), with the companies in brackets
  const planned = mem.facts.filter((f) => f.src === "brief").flatMap((f) => companies(f.text.replace(/^[^:(]*:/, "")));
  const company = (name: string) => cleanText(planned.find((p) => sameName(p.name, name))?.company, 60);
  return { names, call: { id, at, ...(topic ? { topic } : {}), promises, ...(kw.length ? { kw } : {}) }, company };
}

export type IndexOptions = {
  callsDir: string;
  file: string;
  /** a call that is running now (its folder is skipped) */
  skipId?: string;
};
/**
 * Adds the calls that have ended since the last run to the index. Only real calls (mode "live") with endedAt are read, newest first, at most 300 a run.
 * Returns how many calls were new. Never throws.
 */
export function indexFinishedCalls(o: IndexOptions): number {
  try {
    mkdirSync(join(o.file, ".."), { recursive: true, mode: 0o700 });
    const { state, idx } = loadIndex(o.file);
    if (state === "unreadable") return 0;
    const done = new Set(idx.done);
    let ids: string[] = [];
    try {
      ids = readdirSync(o.callsDir).filter((n) => n !== "latest" && n !== o.skipId && !done.has(n));
    } catch {
      return 0;
    }
    ids = ids.sort().reverse().slice(0, MAX_SCAN);
    let added = 0;
    for (const id of ids) {
      const dir = join(o.callsDir, id);
      let meta: { mode?: string; endedAt?: string; startedAt?: string };
      try {
        meta = JSON.parse(readFileSync(join(dir, "call.json"), "utf8"));
      } catch {
        continue; // not a call folder yet: look again next time
      }
      if (!meta.endedAt) continue; // still running, or it crashed: look again next time
      const loaded = loadMemory(dir, Date.parse(meta.endedAt) || 0);
      if (loaded.status === "unsupported") continue; // a newer version wrote it: read it after the update
      idx.done.push(id);
      if (meta.mode !== "live") continue;
      const at = Date.parse(meta.endedAt) || Date.parse(meta.startedAt ?? "") || 0;
      if (!at) continue;
      const s = summarizeCall(id, at, loaded.mem);
      if (!s) continue;
      const blocked = new Set(idx.blocked ?? []);
      for (const name of s.names) {
        const k = normName(name);
        if (!k || blocked.has(k)) continue;
        const rec = stored(idx, k) ?? { name, calls: [] };
        const company = s.company(name);
        rec.calls = [{ ...s.call, ...(company ? { company } : {}) }, ...rec.calls.filter((c) => c.id !== id)]
          .sort((a, b) => b.at - a.at)
          .slice(0, MAX_CALLS_PER_PERSON);
        idx.people[k] = rec;
      }
      added++;
    }
    idx.done = idx.done.slice(-MAX_DONE);
    const keys = Object.keys(idx.people);
    if (keys.length > MAX_PEOPLE) {
      keys.sort((a, b) => (idx.people[b].calls[0]?.at ?? 0) - (idx.people[a].calls[0]?.at ?? 0));
      for (const k of keys.slice(MAX_PEOPLE)) delete idx.people[k];
    }
    if (added || ids.length) writeIndex(o.file, idx);
    return added;
  } catch {
    return 0;
  }
}

const HE = /[֐-׿]/;
/** "Last time" wording. Neutral about gender. Language: Hebrew when the remembered text is Hebrew, else English. */
export function pastText(kind: "promise" | "topic", name: string, text: string, who?: string): string {
  const he = HE.test(text);
  if (kind === "topic") return he ? `בפעם הקודמת עם ${name}: ${text}` : `Last time with ${name}: ${text}`;
  if (who && isMe(who)) return he ? `בפעם הקודמת, הבטחה פתוחה שלך: ${text}` : `Last time, you promised: ${text}`;
  return he ? `בפעם הקודמת, הבטחה פתוחה של ${who || name}: ${text}` : `Last time, open promise from ${who || name}: ${text}`;
}

/**
 * The one stored person that `name` surely means, with their newest fitting call. A first name or a part of a name needs one single stored person AND a word
 * in common: the company in brackets when the meeting gives one, else the meeting's words (`about`). A full name of two or more words is enough, but not
 * against what the meeting says: when the stored call has a company and the meeting has words ("Dana Levi, Acme", "hosting for Acme"), one of them must be that
 * company or the topic of that call. Another company never matches. In doubt: nothing, because a wrong match shows one client's business on another client's call.
 */
function samePerson(recs: PersonRec[], name: string, hint: string[], about: Set<string>, exclude: string | undefined) {
  const named = recs.filter((r) => sameName(name, r.name));
  const full = tokenSet(name).size >= 2 ? named.filter((r) => normName(r.name) === normName(name)) : [];
  const fits = (full.length ? full : named).flatMap((rec) => {
    for (const call of [...rec.calls].sort((a, b) => b.at - a.at)) {
      if (call.id === exclude) continue;
      const theirs = plainWords(call.company ?? "");
      if (hint.length && theirs.length && !hint.some((w) => theirs.includes(w))) continue;
      const known = [...theirs, ...(call.kw ?? [])];
      const enough = full.length && (hint.length || !theirs.length || !about.size); // (another company in brackets has been left out above)
      if (!enough && !(hint.length ? hint.some((w) => known.includes(w)) : known.some((w) => about.has(w)))) continue;
      return [{ rec, call }];
    }
    return [];
  });
  // without a company to tell them apart, two stored people of that name are one too many
  if (!hint.length && !full.length && named.length > 1) return undefined;
  return fits.length === 1 ? fits[0] : undefined;
}

/** Who is asked about, and in which index file. */
export type PastQuery = {
  file: string;
  max?: number;
  exclude?: string;
  /** "who joins" as written, for the companies in brackets */
  who?: string;
  /** what the meeting is about (title, goal, notes, agenda), for a match by first name only */
  about?: string[];
};

/**
 * Up to 5 facts about people you met before, for the names on a new call (see samePerson). Open promises come first (they can be acted on), then the
 * last topic of each person, newest call first. One call's facts are not repeated for two names. The stored name is shown, so a wrong match is seen.
 * `exclude` is a call folder to leave out (the call itself).
 */
export function pastFactsFor(names: string[], o: PastQuery): PastFact[] {
  const idx = readIndex(o.file);
  const recs = Object.values(idx.people);
  const promises: PastFact[] = [],
    topics: PastFact[] = [];
  const seenPerson = new Set<string>();
  const planned = companies(o.who ?? "");
  // a name is not a topic: it would match every call with that person
  const nameWords = new Set(names.flatMap(plainWords));
  const text = plainWords((o.about ?? []).join(" "));
  // "Dana Levi, Acme": a part of "who joins" that is nobody we have met may be the company, so its words count as words of the meeting
  const strangers = namesForCall(undefined, o.who).filter((p) => !recs.some((r) => sameName(p, r.name)));
  for (const name of names) {
    const others = strangers.filter((p) => !sameName(p, name)).flatMap(plainWords);
    const about = new Set([...text.filter((w) => !nameWords.has(w) || others.includes(w)), ...others]);
    const hint = plainWords(planned.find((p) => sameName(p.name, name))?.company ?? "");
    const hit = samePerson(recs, name, hint, about, o.exclude);
    if (!hit || seenPerson.has(normName(hit.rec.name))) continue;
    seenPerson.add(normName(hit.rec.name));
    const { rec, call } = hit;
    const at = { at: call.at, callId: call.id, who: rec.name };
    for (const p of call.promises) promises.push({ text: pastText("promise", rec.name, p.text, p.who), ...at, kind: "promise" });
    if (call.topic) topics.push({ text: pastText("topic", rec.name, call.topic), ...at, kind: "topic" });
  }
  const byNew = (a: PastFact, b: PastFact) => b.at - a.at;
  return [...promises.sort(byNew), ...topics.sort(byNew)].slice(0, Math.max(0, o.max ?? MAX_PAST_FACTS));
}

/** Names on the roster of a digest and in "who joins" ("Dana Levi, Noam Bar"), without the user, duplicates removed. */
export function namesForCall(roster: { name: string; side?: string }[] | undefined, who: string | undefined): string[] {
  const out: string[] = [];
  const add = (n: string | undefined) => {
    const c = cleanText(n, 80);
    if (c && !isMe(c) && !out.some((x) => sameName(x, c))) out.push(c);
  };
  for (const p of roster ?? []) if (p.side !== "me") add(p.name);
  for (const w of String(who ?? "").split(/[,;\n]/)) add(w.replace(/\(.*?\)/g, ""));
  return out.slice(0, 12);
}

// ---------------------------------------------------------------- Last time v2: by company and topic, list, delete
/** The words of a meeting (title, who, topic, goal) the way callKeywords reads them. */
export const meetingWords = (parts: { title?: string; who?: string; topic?: string; goal?: string; notes?: string }): string[] =>
  callKeywords({ topic: [parts.title, parts.topic, parts.goal].filter(Boolean).join(" "), roles: [parts.who ?? ""], summary: parts.notes });

/**
 * Earlier calls that look like the same recurring meeting when no name matches: the topic or company words overlap in at least `minShared` words
 * (default 2). Newest first, at most `max` (default 3). Returns each call with the person it was filed under.
 */
export function pastCallsLike(words: string[], o: { file: string; max?: number; minShared?: number; exclude?: string }): (PastCall & { person: string })[] {
  const want = new Set(words.map((w) => w.toLowerCase()));
  if (!want.size) return [];
  const idx = readIndex(o.file);
  const seen = new Set<string>();
  const out: (PastCall & { person: string })[] = [];
  for (const rec of Object.values(idx.people))
    for (const c of rec.calls) {
      if (c.id === o.exclude || seen.has(c.id)) continue;
      const shared = (c.kw ?? []).filter((w) => want.has(w)).length;
      if (shared >= (o.minShared ?? 2)) {
        seen.add(c.id);
        out.push({ ...c, person: rec.name });
      }
    }
  return out.sort((a, b) => b.at - a.at).slice(0, Math.max(0, o.max ?? 3));
}

/** What is stored about each person, for the Settings list: [{ key, name, calls: [{ id, at, topic, promises }] }], newest person first. */
export function listPast(file: string): { key: string; name: string; calls: Omit<PastCall, "kw">[] }[] {
  const idx = readIndex(file);
  return Object.entries(idx.people)
    .map(([key, r]) => ({ key, name: r.name, calls: r.calls.map(({ kw: _kw, ...c }) => c) }))
    .sort((a, b) => (b.calls[0]?.at ?? 0) - (a.calls[0]?.at ?? 0));
}

/**
 * Deletes what is stored about one person (`key` from listPast), or one stored call of that person (`callId`). The name is blocked, so a later call does
 * not bring it back until the user clears the list. Returns true when something was removed.
 */
export function forgetPast(file: string, key: string, callId?: string): boolean {
  const idx = readIndex(file);
  const rec = stored(idx, key);
  if (!rec) return false;
  // The other people of those calls keep their own notes, without what the forgotten person promised
  const gone = new Set(callId ? [callId] : rec.calls.map((c) => c.id));
  for (const other of Object.values(idx.people))
    if (other !== rec) for (const c of other.calls) if (gone.has(c.id)) c.promises = c.promises.filter((p) => isMe(p.who) || !sameName(p.who, rec.name));
  if (callId) {
    rec.calls = rec.calls.filter((c) => c.id !== callId);
    if (!rec.calls.length) delete idx.people[key];
    idx.blocked = [...new Set([...(idx.blocked ?? []), `call:${callId}`])].slice(-MAX_BLOCKED); // the search of finished calls leaves this call out too
  } else {
    delete idx.people[key];
    idx.blocked = [...new Set([...(idx.blocked ?? []), key])].slice(-MAX_BLOCKED);
  }
  mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
  writeIndex(file, idx);
  return true;
}

/** Is this saved call or person on the user's deleted list? (`names` are the roster names of the call.) */
export function isForgotten(blocked: readonly string[] | undefined, callId: string, names: string[]): boolean {
  if (!blocked?.length) return false;
  const b = new Set(blocked);
  return b.has(`call:${callId}`) || names.some((n) => b.has(normName(n)));
}

/** The user wants the list back (clear the blocked names). */
export function unblockPast(file: string): void {
  const idx = readIndex(file);
  if (!idx.blocked) return;
  delete idx.blocked;
  writeIndex(file, idx);
}
