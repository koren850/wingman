// pnpm purge <callId|--older-than N|--all>: delete saved call folders (transcripts, cards, and the sound if it was saved).
// Top-level script: it runs on import. Exit code 2 on a bad id or usage.
import { readdirSync, rmSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import del from "../shared/delete-call.cjs";
import { CALLS, USER_DATA } from "./env.ts";
import { PEOPLE_FILE } from "./session/people.ts";
import { rescueBases } from "./log.ts";

const args = process.argv.slice(2);
const dirs = () => (existsSync(CALLS) ? readdirSync(CALLS).filter((d) => d !== "latest" && statSync(join(CALLS, d)).isDirectory()) : []);
/** Deletes one call and every copy of it. True when nothing is left. The id is checked against a strict pattern first so it can never be a path ("..", "/"). */
function purge(id: string): boolean {
  if (!/^[0-9A-Za-z]{10,40}$/.test(id)) {
    console.error(`Not a call id: ${id}`);
    process.exitCode = 2;
    return false;
  }
  const r = del.deleteCall(CALLS, id, { peopleFile: join(USER_DATA, PEOPLE_FILE), rescueBases: rescueBases() });
  if (!r.found) {
    console.error(`No such call: ${id}`);
    process.exitCode = 2;
    return false;
  }
  if (!r.ok) {
    console.error(`${id}: ${del.failText(r)}`);
    process.exitCode = 1;
    return false;
  }
  console.log(`Deleted ${id}`);
  return true;
}
if (args[0] === "--older-than") {
  const days = Number(args[1]);
  if (!Number.isFinite(days) || days < 0) {
    console.error("Usage: pnpm purge --older-than <days>");
    process.exit(2);
  }
  const cutoff = Date.now() - days * 86_400_000;
  const old = dirs().filter((d) => statSync(join(CALLS, d)).mtimeMs < cutoff);
  const n = old.filter(purge).length;
  console.log(`${n} call(s) older than ${days} day(s) deleted.`);
} else if (args[0] === "--all") {
  for (const d of dirs()) purge(d);
  for (const b of rescueBases()) rmSync(b, { recursive: true, force: true }); // rescue copies of transcripts (see CallLog.rescue)
} else if (args[0]) {
  purge(args[0]);
} else {
  console.log(
    "Usage: pnpm purge <callId> | --older-than <days> | --all\nSaved calls:\n" +
      (dirs()
        .map((d) => "  " + d)
        .join("\n") || "  (none)"),
  );
}
