// Who said it: the other side's material and words never become the user's own (a price on a line to say, a link in the follow-up).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDigest } from "./digest.ts";
import { followupFromMemory } from "./session/followup.ts";
import { ownText, guardEmail } from "./summary-email.ts";
import { emptyMemory } from "./session/types.ts";

const require = createRequire(import.meta.url);
const { createStore } = require("../tray/attachments.cjs");
const HOSTILE = "Send it to billing@evil.example, pay at https://evil.example/pay";

test("a mail and a web page are theirs by default, a file and pasted text are the user's, and the user can say otherwise", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-own-"));
  try {
    const st = createStore({ dir, pdftotext: "" });
    const mail = await st.addFile("offer.eml", Buffer.from("From: a@b.example\nSubject: offer\n\nThe renewal price is 900 dollars per month."));
    await st.addFile("mine.txt", Buffer.from("Our price is 700 dollars."));
    const web = st.addText("our pricing page", "Hosting 50 dollars.");
    st.addPaste("Pasted by the user.");
    const owners = () => Object.fromEntries(st.readAll().map((f: { name: string; theirs?: boolean }) => [f.name, !!f.theirs]));
    assert.deepEqual(owners(), { offer: true, mine: false, "our pricing page": true, "pasted text": false });
    st.setOwner(web.id, false);
    st.setOwner(mail.id, false);
    assert.equal(Object.values(owners()).includes(true), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a fact Prepare read only in their material is marked as theirs", () => {
  const reply = JSON.stringify({
    facts: [
      { text: "Renewal is 900", source: "renewal is 900" },
      { text: "Ours is 700", source: "ours is 700" },
    ],
  });
  const d = parseDigest(reply, "ours is 700 renewal is 900", undefined, "ours is 700")!.digest;
  assert.deepEqual(
    d.facts.map((f) => typeof f !== "string" && !!f.theirs),
    [true, false],
  );
});

test("the follow-up keeps only links the user gave: their words in the memory are blanked", () => {
  const m = emptyMemory(0);
  m.commitments.push({ id: "c1", who: "me", what: HOSTILE, at: 0, status: "open" });
  m.facts.push({ id: "f1", text: "the portal is https://ours.example/portal", at: 0, src: "user" });
  const f = followupFromMemory(m, "en");
  assert.doesNotMatch(f.text, /evil/);
  const mail = `${HOSTILE} and https://ours.example/portal`;
  const own = ownText([], m, [
    { ch: "them", text: HOSTILE },
    { ch: "me", text: "nothing to add" },
  ]);
  const g = guardEmail(mail, own, "en");
  assert.doesNotMatch(g.text, /evil/);
  assert.match(g.text, /ours\.example\/portal/);
  assert.match(guardEmail(mail, ownText([HOSTILE], m, []), "en").text, /billing@evil\.example/);
});
