// The answer window follows the call id that the engine announces. The calls/latest link may be missing (Windows), stale, or point elsewhere.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ulid } from "ulid";
import { RowRelay } from "./relay.ts";

const { createFollow, startedAt } = createRequire(import.meta.url)("../overlay/follow.cjs");
const T = 1_800_000_000_000;
function calls() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wm-follow-")));
  const make = (t: number) => {
    const id = ulid(t);
    mkdirSync(join(root, id), { mode: 0o700 });
    return id;
  };
  const link = (id: string) => {
    rmSync(join(root, "latest"), { force: true, recursive: true });
    symlinkSync(join(root, id), join(root, "latest"), process.platform === "win32" ? "junction" : "dir");
  };
  return { root, make, link };
}

test("without a link the announced call is followed", () => {
  const { root, make } = calls();
  const id = make(T);
  const f = createFollow({ calls: root, since: T - 5 });
  assert.equal(f.dir(), undefined);
  assert.equal(f.row({ type: "call", id }), true);
  assert.equal(f.dir(), join(root, id));
});

test("a link to an older call is ignored, before and after the announcement", () => {
  const { root, make, link } = calls();
  const old = make(T - 60_000);
  const id = make(T + 10);
  link(old);
  const f = createFollow({ calls: root, since: T });
  assert.equal(f.dir(), undefined, "the old call is not replayed while the engine starts");
  f.row({ type: "call", id });
  assert.equal(f.dir(), join(root, id));
});

test("no announcement (the pipe failed): a link to a call that began after the launch still works; a window opened alone follows any link", () => {
  const { root, make, link } = calls();
  const id = make(T);
  link(id);
  assert.equal(createFollow({ calls: root, since: T - 5 }).dir(), join(root, id));
  assert.equal(createFollow({ calls: root }).dir(), join(root, id));
  assert.equal(startedAt(id), T);
});

test("an id that is not a call id never becomes a path; card rows are not announcements", () => {
  const { root } = calls();
  const f = createFollow({ calls: root });
  for (const id of ["..", "../../etc", "latest", 5, null, `${ulid(T)}/..`]) assert.equal(f.row({ type: "call", id }), true);
  assert.equal(f.dir(), undefined);
  assert.equal(f.row({ type: "card", id: ulid(T) }), false);
});

test("relay: a restarted window hears the call id first, even after a flood of cards", () => {
  const relay = new RowRelay(2);
  relay.feed(`${JSON.stringify({ type: "call", id: "X" })}\n`);
  for (let n = 0; n < 5; n++) relay.feed(`${JSON.stringify({ type: "card", id: n })}\n`);
  const got: string[] = [];
  relay.attach({ writable: true, destroyed: false, write: (l: string) => got.push(l) > 0 } as never);
  assert.deepEqual(
    got.map((l) => JSON.parse(l).id),
    ["X", 3, 4],
  );
});
