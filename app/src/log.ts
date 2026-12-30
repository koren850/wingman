// Plain JSONL call log: calls/<ulid>/{events,transcript,cards,latency,usage}.jsonl plus call.json (metadata).
// Written by run.ts; read by the answer window (it tails cards.jsonl and call.json via the calls/latest link),
// the dashboard, the CLI and the summary. The sound of the call is there only when the user turned that on (recorder.ts). Files are private to the user (umask 077).
// Delete with `pnpm purge`.
import { mkdirSync, appendFileSync, writeFileSync, renameSync, rmSync, symlinkSync, readdirSync, statSync, existsSync, lstatSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ulid } from "ulid";
import { CALLS, USER_DATA } from "./env.ts";
import { usageFields } from "./cost.ts";
import { DriftTracker, DRIFT_WARN } from "./context/budget.ts";

/** Cap on rows kept in memory for the rescue copy (about 3 hours of a busy call). */
const MAX_UNSAVED_BYTES = 16 * 1024 * 1024;

process.umask(0o077); // side effect on import: every file this process creates is owner-only

/** The two places rescue() may write, in order. The temp one is shared on Linux and Windows, so it is checked before use (see privateDir). */
export const rescueBases = (): string[] => [join(USER_DATA, "rescue"), join(tmpdir(), "wingman-rescue")];

/** Creates `base` (700) or accepts an existing one only if it is a real folder (not a link) owned by this user; loosens nothing, tightens to 700. Throws otherwise. */
function privateDir(base: string) {
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const st = lstatSync(base);
  if (!st.isDirectory()) throw new Error("not a folder");
  if (process.getuid && st.uid !== process.getuid()) throw new Error("folder belongs to someone else");
  if (process.platform !== "win32" && st.mode & 0o077) chmodSync(base, 0o700);
}

/** One call's folder. The id is a ULID, so folders sort by start time. */
export class CallLog {
  readonly id = ulid();
  readonly dir = join(CALLS, this.id);
  private meta: Record<string, unknown>;
  /** Failed appends so far (disk full, folder removed...). The call keeps running; run.ts shows a red warning via onWriteFail, once per episode. */
  writeFailures = 0;
  onWriteFail?: (err: Error, count: number) => void;
  /** Writing works again and every kept row is on disk. */
  onWriteRecover?: () => void;
  private failing = false;
  /** Times the folder had vanished and was created again. Rows written before that are gone from disk. */
  recreated = 0;
  /** Rows that could not be written yet (oldest first). They are retried on the next write and, at the end, saved by rescue(). Capped by size. */
  private unsaved: { stream: string; line: string }[] = [];
  private unsavedBytes = 0;
  /** Rows dropped from `unsaved` because it was full. */
  unsavedDropped = 0;
  /** Second path for the answer window: called with every cards row (the exact object written), whether or not the disk write worked. Never throws out. */
  onCardRow?: (row: Record<string, unknown>) => void;
  constructor(meta: Record<string, unknown>) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    this.meta = { id: this.id, startedAt: new Date().toISOString(), ...meta };
    this.writeMeta();
    // calls/latest -> this call, for the answer window. A symlink to the bare id, so the whole calls/ folder can move.
    // Windows allows symlinks only with Developer Mode or administrator rights; a directory junction needs neither (its target must be a full path).
    const latest = join(CALLS, "latest");
    try {
      rmSync(latest, { force: true });
      if (process.platform === "win32") symlinkSync(this.dir, latest, "junction");
      else symlinkSync(this.id, latest);
    } catch {
      /* best effort */
    }
  }
  private closed = false;
  /** The call is being deleted: nothing is written from here on. A late row would create the folder again (see tryAppend). */
  close() {
    this.closed = true;
    this.unsaved = [];
  }
  /** Through a temp file, so a kill or a full disk leaves the old call.json whole. */
  private writeMeta() {
    const file = join(this.dir, "call.json"),
      tmp = `${file}.${process.pid}.tmp`,
      data = JSON.stringify(this.meta, null, 2);
    try {
      writeFileSync(tmp, data, { mode: 0o600 });
      try {
        renameSync(tmp, file);
      } catch {
        writeFileSync(file, data, { mode: 0o600 }); // Windows refuses the rename while a reader holds call.json
      }
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  /** Merge fields into call.json (e.g. endedAt, and run.ts's phase/liveAt: the answer window polls this file). Whole-file rewrite, best effort. */
  update(fields: Record<string, unknown>) {
    Object.assign(this.meta, fields);
    if (this.closed) return;
    try {
      this.writeMeta();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        try {
          mkdirSync(this.dir, { recursive: true, mode: 0o700 });
          this.recreated++;
          this.writeMeta();
        } catch {
          /* best effort */
        }
      }
    }
  }
  /** Rows that could not be written as plain JSON (a circular object, a BigInt). They are saved in a safe form when possible, and counted. */
  bad = 0;
  /** One row as a JSON line. A row JSON cannot hold is saved with BigInt as text and cycles cut, and counted in `bad`; if even that fails the row is dropped. */
  private encode(stream: string, full: Record<string, unknown>): string | undefined {
    try {
      return JSON.stringify(full) + "\n";
    } catch (e) {
      this.bad++;
      const why = e instanceof Error ? e.message.slice(0, 120) : "unserializable";
      try {
        const seen = new WeakSet<object>();
        const safe = JSON.stringify(full, (_k, v) => {
          if (typeof v === "bigint") return v.toString();
          if (v && typeof v === "object") {
            if (seen.has(v)) return "[circular]";
            seen.add(v);
          }
          return v;
        });
        if (this.bad <= 3 && stream !== "events") this.write("events", { type: "log.bad", stream, error: why, saved: true, count: this.bad });
        return safe + "\n";
      } catch {
        if (this.bad <= 3 && stream !== "events") this.write("events", { type: "log.bad", stream, error: why, saved: false, count: this.bad });
        return undefined;
      }
    }
  }
  private seq = 0;
  private revs = new Map<string, number>();
  /** Card rows are a versioned stream (schema 2): `seq` orders all rows of the call, `rev` the rows of one card. The window reads two copies of the stream and
   *  needs both to put them together. Rows from before schema 2 have neither. */
  private number(row: Record<string, unknown>): void {
    row.schema = 2;
    row.seq = ++this.seq;
    if (typeof row.id !== "string") return;
    const rev = (this.revs.get(row.id) ?? 0) + 1;
    this.revs.set(row.id, rev);
    row.rev = rev;
  }
  /** Appends one JSON line (with a `t` epoch-ms timestamp) to <stream>.jsonl. Never throws. */
  write(stream: "events" | "transcript" | "cards" | "latency" | "usage" | "live", row: Record<string, unknown>) {
    if (this.closed) return;
    const full: Record<string, unknown> = { t: Date.now(), ...row };
    if (stream === "cards") this.number(full);
    if (stream === "usage") this.enrichUsage(full);
    if (stream === "cards" && this.onCardRow) {
      try {
        this.onCardRow(full);
      } catch {
        /* the pipe is best effort */
      }
    }
    const line = this.encode(stream, full);
    if (line === undefined) return;
    // Rows that failed earlier go first, so the file keeps its order when the folder or the space comes back.
    while (this.unsaved.length && !this.tryAppend(this.unsaved[0].stream, this.unsaved[0].line)) {
      this.unsavedBytes -= this.unsaved.shift()!.line.length;
    }
    const err = this.unsaved.length ? new Error("earlier rows are still unsaved") : this.tryAppend(stream, line);
    if (err === undefined) {
      if (this.failing) this.tell(false);
      return;
    }
    // Best effort: a full disk or a vanished folder must not end the call.
    this.writeFailures++;
    if (stream !== "live") this.keep(stream, line);
    if (!this.failing) this.tell(true, err);
  }

  /** Flips the failing state first: the handlers write rows themselves. */
  private tell(failing: boolean, err?: Error) {
    this.failing = failing;
    try {
      if (failing) this.onWriteFail?.(err!, this.writeFailures);
      else this.onWriteRecover?.();
    } catch {
      /* never throw from the logger */
    }
  }

  /** Every usage row that carries the provider's `usage` also gets input_tokens, output_tokens, cache_read and cache_write, and (when the row has the context
   *  record `ctx`) est_tokens and drift_pct: the estimate against the real count. A role that is off by more than 25 percent is logged once in a while. */
  private enrichUsage(row: Record<string, unknown>): void {
    try {
      if (row.usage === undefined || row.input_tokens !== undefined) return;
      Object.assign(row, usageFields(row.usage, row.providerMetadata));
      const est = (row.ctx as { tokens?: unknown } | undefined)?.tokens;
      const actual = Number(row.input_tokens);
      if (typeof est === "number" && est > 0 && actual > 0) {
        const d = this.drift.note(String(row.role), est, actual, Date.now());
        row.est_tokens = est;
        if (d.pct !== undefined) row.drift_pct = d.pct;
        if (d.warn) this.write("events", { type: "tokens.drift", role: row.role, estimate: est, actual, pct: d.pct, limit: DRIFT_WARN * 100 });
      }
    } catch {
      /* the usage row is written as it is */
    }
  }
  private readonly drift = new DriftTracker();

  /** One append. A vanished folder is created again and the append retried once. Returns undefined on success, else the error. */
  private tryAppend(stream: string, line: string): Error | undefined {
    const file = join(this.dir, `${stream}.jsonl`);
    try {
      appendFileSync(file, line, { mode: 0o600 });
      return undefined;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return e as Error;
      try {
        mkdirSync(this.dir, { recursive: true, mode: 0o700 });
        this.recreated++;
        try {
          this.writeMeta();
        } catch {
          /* call.json is rewritten on the next update */
        }
        appendFileSync(file, line, { mode: 0o600 });
        return undefined;
      } catch (e2) {
        return e2 as Error;
      }
    }
  }

  private keep(stream: string, line: string) {
    this.unsaved.push({ stream, line });
    this.unsavedBytes += line.length;
    while (this.unsavedBytes > MAX_UNSAVED_BYTES && this.unsaved.length > 1) {
      this.unsavedBytes -= this.unsaved.shift()!.line.length;
      this.unsavedDropped++;
    }
  }

  /** True when this call lost rows on disk (failed writes, or the folder had to be created again). */
  get degraded() {
    return this.writeFailures > 0 || this.recreated > 0;
  }

  /** Saves what the call folder could not hold to a fallback folder (the data dir, then the OS temp dir): the unsaved rows per stream, plus
   *  `transcript.txt` built from the in-memory transcript. Returns the folder, or undefined if nothing could be written anywhere. */
  rescue(transcriptText = ""): string | undefined {
    for (const base of rescueBases()) {
      const dir = join(base, this.id);
      try {
        privateDir(base);
        mkdirSync(dir, { mode: 0o700 }); // fails if it already exists (a planted folder or link), then the next place is tried
        const byStream = new Map<string, string>();
        for (const r of this.unsaved) byStream.set(r.stream, (byStream.get(r.stream) ?? "") + r.line);
        for (const [stream, text] of byStream) writeFileSync(join(dir, `${stream}.unsaved.jsonl`), text, { mode: 0o600 });
        if (transcriptText) writeFileSync(join(dir, "transcript.txt"), transcriptText, { mode: 0o600 });
        writeFileSync(join(dir, "call.json"), JSON.stringify(this.meta, null, 2), { mode: 0o600 });
        return dir;
      } catch {
        /* try the next place */
      }
    }
    return undefined;
  }
}

/** Removes live.jsonl files that a hard exit left behind in older call folders (interim words are not worth keeping). Skips `exceptId` and files touched in the last 2 minutes. Returns how many were removed. */
export function sweepLive(callsDir: string, exceptId: string, now = Date.now()): number {
  let n = 0;
  try {
    for (const d of readdirSync(callsDir)) {
      if (d === exceptId || d === "latest") continue;
      const f = join(callsDir, d, "live.jsonl");
      try {
        if (existsSync(f) && now - statSync(f).mtimeMs > 120_000) {
          rmSync(f, { force: true });
          n++;
        }
      } catch {
        /* next */
      }
    }
  } catch {
    /* no calls folder yet */
  }
  return n;
}
