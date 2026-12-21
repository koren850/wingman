// Deleting a call: one operation, used by the engine, the window, the command line and `pnpm purge`. It removes every copy, looks at the result, and never says "deleted" when something is left.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CallLog } from "./log.ts";

const require = createRequire(import.meta.url);
const { deleteCall } = require("../shared/delete-call.cjs");
const lib = require("../dashboard/lib.cjs");
const tray = require("../tray/lib.cjs");
const ID = "01CALLDELETE000000000000AB";
const OTHER = "01CALLKEEP00000000000000AB";

function world() {
  const root = mkdtempSync(join(tmpdir(), "wm-del-"));
  const calls = join(root, "calls");
  const rescue = [join(root, "rescue"), join(root, "tmp-rescue")];
  for (const id of [ID, OTHER]) {
    mkdirSync(join(calls, id), { recursive: true, mode: 0o700 });
    writeFileSync(join(calls, id, "transcript.jsonl"), "{}\n");
    for (const b of rescue) {
      mkdirSync(join(b, id), { recursive: true, mode: 0o700 });
      writeFileSync(join(b, id, "transcript.txt"), "me: hello\n");
    }
  }
  symlinkSync(join(calls, ID), join(calls, "latest"), "junction");
  const people = join(root, "people.json");
  writeFileSync(
    people,
    JSON.stringify({ v: 1, people: { dana: { name: "Dana", calls: [{ id: ID }, { id: OTHER }] }, gil: { name: "Gil", calls: [{ id: ID }] } } }),
  );
  return { root, calls, rescue, people, opts: { peopleFile: people, rescueBases: rescue } };
}
const canBlock = process.platform !== "win32" && process.getuid?.() !== 0;

test("every copy goes: the folder, the latest link, the rescue copies, the people index; another call stays whole", () => {
  const w = world();
  assert.deepEqual(deleteCall(w.calls, ID, w.opts), { ok: true, found: true, failed: [] });
  assert.deepEqual(readdirSync(w.calls), [OTHER]);
  for (const b of w.rescue) assert.deepEqual(readdirSync(b), [OTHER]);
  assert.deepEqual(JSON.parse(readFileSync(w.people, "utf8")).people, { dana: { name: "Dana", calls: [{ id: OTHER }] } });
});

test("the window's default finds the rescue copy next to the calls folder", () => {
  const w = world();
  lib.deleteCall(w.calls, ID);
  assert.ok(!existsSync(join(w.rescue[0]!, ID)));
});

test("a part that cannot be removed is reported, and a second try finishes", { skip: !canBlock && "needs file permissions" }, () => {
  const w = world();
  chmodSync(w.rescue[0]!, 0o500);
  const r = deleteCall(w.calls, ID, w.opts);
  assert.equal(r.ok, false);
  assert.deepEqual(
    r.failed.map((f: { what: string }) => f.what),
    ["rescue"],
  );
  assert.ok(!existsSync(join(w.calls, ID)), "the rest is gone");
  assert.throws(() => lib.deleteCall(w.calls, ID, w.people), /could not be deleted/i, "the window gets an error, not a success");
  chmodSync(w.rescue[0]!, 0o700);
  assert.equal(deleteCall(w.calls, ID, w.opts).ok, true);
  assert.equal(deleteCall(w.calls, ID, w.opts).found, false, "nothing left to delete");
});

test("an id is never a path", () => {
  const w = world();
  for (const bad of ["..", "../calls", "latest", "", "a/b", ID + "/.."]) assert.throws(() => deleteCall(w.calls, bad, w.opts), /call id/);
});

test("the log of a deleted call stays closed: a late write does not bring the folder back", () => {
  const log = new CallLog({ mode: "file" });
  log.write("events", { type: "x" });
  log.close();
  deleteCall(join(log.dir, ".."), log.id, { peopleFile: "/nonexistent/people.json", rescueBases: [] });
  log.write("events", { type: "late" });
  log.update({ late: true });
  assert.ok(!existsSync(log.dir));
});

test("the app says deleted only after the engine did it", () => {
  let s = tray.initialState();
  const say = (m: Record<string, unknown>) => (s = tray.reduce(s, m));
  say({ ev: "starting" });
  say({ ev: "waiting", id: ID });
  say({ ev: "consented" });
  say({ ev: "stopdelete" });
  assert.equal(s.deleted, false, "pressed is not done");
  assert.equal(s.deleting, true);
  say({ ev: "ended", id: ID, deleted: false, deleteFailed: ["rescue"] });
  say({ ev: "exit", code: 0 });
  assert.equal(s.deleted, false);
  assert.deepEqual(s.deleteFailed, ["rescue"]);
  assert.equal(s.callId, ID, "so the window can try again");
});
