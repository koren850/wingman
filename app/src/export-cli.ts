// Child process for the buttons on the call page that save a file (dashboard/window.cjs, "calls:export").
// stdin: { id, fmt, out, notes? }. fmt: "transcript" or "summary" (a page for the browser), "md" or "json". `notes: false` leaves the user's own notes out of the summary page.
// It writes the file to `out` (mode 600) and prints one JSON line: { ok: true } or { ok: false, reason: "bad-input" | "empty" | "failed" }.
// "empty": the call has nothing to put in this file. It never prints call text.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CALLS } from "./env.ts";
import { exportCall, ExportError } from "./session/export.ts";
import { summaryPage, transcriptPage } from "./session/pages.ts";

const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const MAKE: Record<string, (dir: string, notes: boolean) => string> = {
  transcript: (dir) => transcriptPage(dir),
  summary: (dir, notes) => summaryPage(dir, { notes }),
  md: (dir) => exportCall(dir, "md"),
  json: (dir) => exportCall(dir, "json"),
};

async function main() {
  let raw = "";
  for await (const c of process.stdin) raw += c;
  const i = JSON.parse(raw) as { id?: unknown; fmt?: unknown; out?: unknown; notes?: unknown };
  const make = typeof i.fmt === "string" && Object.hasOwn(MAKE, i.fmt) ? MAKE[i.fmt] : undefined;
  if (typeof i.id !== "string" || !/^[0-9A-Za-z_-]{6,60}$/.test(i.id) || !make || typeof i.out !== "string" || !i.out)
    return out({ ok: false, reason: "bad-input" });
  writeFileSync(i.out, make(join(CALLS, i.id), i.notes !== false), { mode: 0o600 });
  chmodSync(i.out, 0o600); // `mode` counts only for a new file
  out({ ok: true });
}
main().catch((e) => out({ ok: false, reason: e instanceof ExportError ? "empty" : "failed" }));
