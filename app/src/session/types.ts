// Call memory: one small JSON object that is patched during a call and read by every model call.
// The shapes below are the contract of the Wingman v2 plan (section 3.1). `seq` is the only addition (see below).

//
// All times (`at`, `from`, `updatedAt`) are epoch ms. Ids are a letter and a number ("q12"); the letter says which list the item is in.
// `who`, `asker` and `to` hold "me", a name from the roster, or "Speaker N" for a voice without a name.

/** The kinds of call. "other" also means: not known yet. The windows read the same list from shared/callkinds.js. */
export const KINDS = ["client", "support", "vendor", "project", "present", "team", "one2one", "hiring", "consult", "personal", "interview", "other"] as const;
export type MemoryKind = (typeof KINDS)[number];
/** Kinds that only the user (or their plan) may choose, never a guess: "interview" turns on candidate coaching, "hiring" is help for the interviewer. */
export const userOnlyKind = (k: unknown): boolean => k === "interview" || k === "hiring";

/** Something worth remembering that is not a number, a promise or a decision. `src` says who brought it in. */
export type Fact = {
  id: string;
  text: string;
  who?: string;
  at: number;
  src: "brief" | "call" | "user" | "past";
  /** a brief fact taken from the other side's material */ theirs?: boolean;
};
/** A figure with what it counts: what "renewal", value "$500". */
export type NumberItem = { id: string; what: string; value: string; who?: string; at: number };
/** A promise by either side. `due` is free text, as it was said ("by Friday"). */
export type Commitment = { id: string; who: string; what: string; due?: string; at: number; status: "open" | "done" };
export type OpenQuestion = { id: string; asker: string; to?: string; text: string; at: number; status: "open" | "answered" | "dropped" };
export type Decision = { id: string; text: string; at: number };
export type Objection = { id: string; who: string; text: string; at: number; handled: boolean };
export type MustCover = { id: string; text: string; done: boolean };
export type Person = { id: string; name: string; side: "me" | "them"; role?: string; stance?: string };

/** The whole call memory, as it is saved in session.json. Never changed in place: applyPatch (patch.ts) returns a new one. */
export type SessionMemory = {
  v: 1;
  updatedAt: number;
  ver: number; // +1 per applied patch
  kind: MemoryKind;
  /** True when the user (or a prepared meeting) chose the kind. A model patch cannot change a locked kind. */
  kindLocked?: boolean;
  /** Id of a custom mode from the user's pack (modes.yaml) that sits on top of `kind`. Set only by the user. */
  modeId?: string;
  topic: { now: string; history: { label: string; from: number }[] };
  roster: Person[];
  facts: Fact[];
  numbers: NumberItem[];
  commitments: Commitment[];
  openQuestions: OpenQuestion[];
  decisions: Decision[];
  objections: Objection[];
  mustCover: MustCover[];
  summary: string; // rolling, at most 250 words
  /** Next number per id prefix ("f", "n", "c", "q", "d", "o", "m", "p"). Ids are never reused, even after an item is dropped by a cap. Optional: derived from the items when missing. */
  seq?: Record<string, number>;
  /** Items pushed out of the live lists by their caps. Never rendered into a prompt; summary, export, follow-up and search read them (withArchive). */
  archive?: Archive;
  /** Lines the user removed ("list:normalised text"). The updater cannot add them back. At most 40. */
  vetoed?: string[];
};

/** The lists whose evicted items are kept. */
export const ARCHIVED_LISTS = ["commitments", "openQuestions", "decisions", "objections"] as const;
export type ArchivedList = (typeof ARCHIVED_LISTS)[number];
/** `dropped`: items lost because the archive itself reached its size limit. */
export type Archive = { commitments: Commitment[]; openQuestions: OpenQuestion[]; decisions: Decision[]; objections: Objection[]; dropped?: number };

/** The whole record of the call: each archived list in front of its live one, in id order. For readers only; never save the result. */
export function withArchive(m: SessionMemory): SessionMemory {
  if (!m.archive) return m;
  const out: SessionMemory = { ...m };
  for (const k of ARCHIVED_LISTS)
    (out[k] as { id: string }[]) = [...(m.archive[k] ?? []), ...m[k]].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  delete out.archive;
  return out;
}

/** The lists that a patch can add to (the keys of `MemoryPatch.add`). */
export const ADD_LISTS = ["facts", "numbers", "commitments", "openQuestions", "decisions", "objections"] as const;
export type AddList = (typeof ADD_LISTS)[number];

/** What the model may change in one step. It comes from a model, so it is checked (patch.ts) before it is applied. */
export type MemoryPatch = {
  add?: Partial<Record<AddList, object[]>>;
  resolve?: string[]; // ids
  update?: { id: string; fields: object }[];
  topic?: string;
  roster?: object[];
  summary?: string;
  kind?: MemoryKind;
};

/** Sent to the UI over the relay as { type: "memory", view }. Small. */
export type MemoryView = {
  ver: number;
  /** The call mode. `kindLocked` false means it is only the model's guess (the UI shows it as a guess). */
  kind: MemoryKind;
  kindLocked: boolean;
  /** Custom mode id, when one is active. */
  modeId?: string;
  topic: string;
  soFar: string[]; // max 4
  open: { id: string; text: string }[];
  promises: { id: string; who: string; text: string }[];
  coverLeft: { id: string; text: string }[];
  numbers: { id: string; what: string; value: string }[];
};

export function emptyMemory(now = 0, kind: MemoryKind = "other"): SessionMemory {
  return {
    v: 1,
    updatedAt: now,
    ver: 0,
    kind,
    topic: { now: "", history: [] },
    roster: [],
    facts: [],
    numbers: [],
    commitments: [],
    openQuestions: [],
    decisions: [],
    objections: [],
    mustCover: [],
    summary: "",
  };
}

/** True when nothing worth rendering is in the memory (a call with no context is a first-class case). */
export function isEmptyMemory(m: SessionMemory): boolean {
  return (
    !m.topic.now &&
    !m.summary &&
    !m.roster.length &&
    !m.facts.length &&
    !m.numbers.length &&
    !m.commitments.length &&
    !m.openQuestions.length &&
    !m.decisions.length &&
    !m.objections.length &&
    !m.mustCover.length
  );
}

/**
 * The kind the gates may trust: only one the user chose (or a prepared meeting stored). The model's guess is shown as a guess and does not switch
 * the prepared answer bank off: a call whose kind the updater never settled on stays "other", and that must not mean "not a customer call".
 * A custom mode locks whatever kind the call had when it was picked, so it says nothing about the kind either.
 */
export function chosenKind(m: SessionMemory): MemoryKind | undefined {
  return m.kindLocked && !m.modeId ? m.kind : undefined;
}

/** The kind the summary may write for: undefined while nobody, neither the user nor the model, has said what kind of call it is. */
export function knownKind(m: Pick<SessionMemory, "kind" | "kindLocked" | "modeId">): MemoryKind | undefined {
  return m.kind === "other" && (!m.kindLocked || !!m.modeId) ? undefined : m.kind;
}
