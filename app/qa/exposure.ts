// What the user could see, second by second. The first grading method takes the last text of a card and the time the card first appeared, so a card that
// got the right words late counts as early, and a card that was taken back leaves no trace. Here every row of the call goes, in order, through the board
// of the real answer window (overlay/v2.js: one main card, a rail of chips, dimming, caps), and each change of what a card shows is kept.
// "Visible" means: on the board of an open answer window. It does not say that a person looked at it, or that the window was not hidden.
import { createRequire } from "node:module";

type Entry = { id: string; kind: string; head: string; detail: string[]; label: string; val: string; state: string };
type Board = {
  apply(row: unknown, now: number): unknown;
  tick(now: number): boolean;
  hero: Entry | null;
  rail(max?: number): { shown: Entry[]; more: Entry[] };
  has(id: string): boolean;
};
type V2 = { Board: new () => Board; isV2(row: unknown): boolean; kindOf(row: unknown): string; chipText(e: Entry, kindWord: string): string };
const V = createRequire(import.meta.url)("../overlay/v2.js") as V2;

/** One card row of a call as the engine sent it, with its time from the start of the meeting. */
export type HistoryRow = { atMs: number; id: string } & Record<string, unknown>;
export type Place = "main" | "chip" | "queue"; // queue: behind "+N" on the rail
export type Revision = {
  atMs: number;
  toMs: number;
  place: Place;
  kind: string;
  /** what the window shows in this place */ text: string;
  /** the line to say; empty for a chip */ say: string;
  dim: boolean;
};
export type Exposure = {
  id: string;
  turnId: string;
  source: string;
  revisions: Revision[];
  /** the engine took the card back */ withdrawn: boolean;
  /** all words the card had when it was delivered, visible or not */ delivered: { atMs: number; kind: string; say: string; text: string }[];
};

const STEP = 1000; // the window redraws once a second
const str = (x: unknown) => (typeof x === "string" ? x : "");
const lines = (x: unknown) => (Array.isArray(x) ? x.map(str).filter(Boolean) : []);

/** Plays the rows on the board until `endMs`. Pure: same rows in, same exposures out. Rows the engine hid, and health messages, never reach the board. */
export function exposuresOf(rows: HistoryRow[], endMs: number): Exposure[] {
  const board = new V.Board();
  const by = new Map<string, Exposure>();
  const open = new Map<string, Revision>();
  const look = (now: number) => {
    const seen = new Set<string>();
    const put = (e: Entry, place: Place) => {
      seen.add(e.id);
      const text = place === "main" ? [e.head, ...e.detail].join(" ") : place === "chip" ? V.chipText(e, e.kind) : "";
      const cur = open.get(e.id);
      const dim = e.state === "dim";
      if (cur && cur.place === place && cur.text === text && cur.dim === dim) return;
      if (cur) cur.toMs = now;
      const next: Revision = { atMs: now, toMs: endMs, place, kind: e.kind, text, say: place === "main" ? e.head : "", dim };
      open.set(e.id, next);
      by.get(e.id)?.revisions.push(next);
    };
    if (board.hero) put(board.hero, "main");
    const rail = board.rail();
    for (const e of rail.shown) put(e, "chip");
    for (const e of rail.more) put(e, "queue");
    for (const [id, r] of [...open])
      if (!seen.has(id)) {
        r.toMs = now;
        open.delete(id);
      }
  };
  let clock = 0;
  const until = (t: number) => {
    for (; clock + STEP <= t;) {
      clock += STEP;
      if (board.tick(clock)) look(clock);
    }
  };
  for (const row of [...rows].sort((a, b) => a.atMs - b.atMs)) {
    if (row.atMs > endMs) break;
    until(row.atMs);
    const known = board.has(row.id);
    const ends = !!row.withdraw || typeof row.closes === "string";
    if (row.health || row.hidden || (!V.isV2(row) && !(known && ends)) || (!known && ends)) continue;
    let x = by.get(row.id);
    if (!x) by.set(row.id, (x = { id: row.id, turnId: str(row.turnId), source: str(row.source), revisions: [], withdrawn: false, delivered: [] }));
    if (row.withdraw) x.withdrawn = true;
    else if (!row.closes) {
      const text = [str(row.say), ...lines(row.more), ...lines(row.facts)].join(" ");
      if (x.delivered.at(-1)?.text !== text) x.delivered.push({ atMs: row.atMs, kind: V.kindOf(row), say: str(row.say), text });
    }
    board.apply({ ...row, at: undefined }, row.atMs); // the board's own clock: `at` of the row is wall time
    look(row.atMs);
  }
  until(endMs);
  return [...by.values()].filter((x) => x.delivered.length);
}
