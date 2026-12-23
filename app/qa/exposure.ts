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
const req = createRequire(import.meta.url);
const V = req("../overlay/v2.js") as V2;
const { asCard } = req("../shared/cardrow.js") as { asCard(row: unknown): Record<string, unknown> | null };

/** One card row of a call as the engine sent it, with its time from the start of the meeting. */
export type HistoryRow = { atMs: number; id: string } & Record<string, unknown>;
export type Place = "main" | "chip" | "queue"; // queue: behind "+N" on the rail
export type Revision = {
  atMs: number;
  toMs: number;
  place: Place;
  kind: string;
  /** what the window shows in this place without a click; the details of the main card are behind "More" */ text: string;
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

/** `old`: also the rows without `kind` (prepared answers, arithmetic, buy-time lines), which the real window draws too. Method 2 was made without them and stays so.
 *  Plays the rows on the board until `endMs`. Pure: same rows in, same exposures out. Rows the engine hid, and health messages, never reach the board. */
export function exposuresOf(rows: HistoryRow[], endMs: number, o: { old?: boolean } = {}): Exposure[] {
  const board = new V.Board();
  const by = new Map<string, Exposure>();
  const open = new Map<string, Revision>();
  const look = (now: number) => {
    const seen = new Set<string>();
    const put = (e: Entry, place: Place) => {
      seen.add(e.id);
      const text = place === "main" ? e.head : place === "chip" ? V.chipText(e, e.kind) : "";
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
  for (const raw of [...rows].sort((a, b) => a.atMs - b.atMs)) {
    const row = (o.old && !raw.withdraw && !raw.closes && asCard(raw) ? { ...raw, ...asCard(raw) } : raw) as HistoryRow;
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

/** One stretch of a card in the real window. "covered": paused, folded, under a sheet, or the window was hidden. */
export type Shown = { rev: number; place: "main" | "expanded" | "chip" | "queue" | "covered"; fromMs: number; toMs: number };

/**
 * What the real window showed, from the rows of a call's exposure.jsonl (written by the window itself, overlay/act.cjs). `endMs` closes what was still open.
 * undefined = the call has no such record (an older call, or no window): unknown, which is not the same as "not shown".
 */
export function shownIn(rows: Record<string, unknown>[], endMs: number): Map<string, Shown[]> | undefined {
  const mine = rows.filter((r) => r.v === 1 && typeof r.t === "number");
  if (!mine.length) return undefined;
  const out = new Map<string, Shown[]>();
  const now = new Map<string, { rev: number; place: Shown["place"] }>();
  let hidden = false;
  const put = (id: string, t: number) => {
    const c = now.get(id);
    const list = out.get(id) ?? out.set(id, []).get(id)!;
    const last = list.at(-1);
    const place = c && (hidden ? "covered" : c.place);
    const open = last && last.toMs === Infinity ? last : undefined;
    if (open && c && open.place === place && open.rev === c.rev) return;
    if (open) open.toMs = t;
    if (c) list.push({ rev: c.rev, place: place!, fromMs: t, toMs: Infinity });
  };
  for (const r of mine) {
    const t = r.t as number;
    if (r.window === "shown" || r.window === "hidden") {
      hidden = r.window === "hidden";
      for (const id of now.keys()) put(id, t);
    } else if (typeof r.id === "string" && typeof r.place === "string") {
      if (r.place === "gone") now.delete(r.id);
      else now.set(r.id, { rev: Number(r.rev) || 0, place: r.place as Shown["place"] });
      put(r.id, t);
    }
  }
  for (const list of out.values()) for (const s of list) if (s.toMs === Infinity) s.toMs = Math.max(endMs, s.fromMs);
  return out;
}
