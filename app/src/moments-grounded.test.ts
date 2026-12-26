// A direct answer may keep a price or a date when the user's own notes state that exact figure; a figure from nowhere, or a near miss, is still guarded.
// In-process on the virtual clock and the policy fake model (one engine per test process).
import "./test-setup.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupEngine, type Engine } from "./testkit/engine-inproc.ts";
import { guardGrounded } from "./guards.ts";
import { setProfile } from "./profile.ts";

let e: Engine;
before(async () => {
  e = await setupEngine();
});
after(() => e?.stop());

const reply = (say: string) => `ANS\nVALUE: 3\nAIM: me\nSAY: ${say}\nWHY: direct question`;
const userFact = (text: string) => {
  e.st.m.mem = { ...e.st.m.mem, facts: [{ id: "f1", text, at: 0, src: "user" as const }] };
};
async function ask(q: string, say: string) {
  await e.reset();
  return { q, say };
}
async function run(notes: string | undefined, q: string, say: string) {
  await ask(q, say);
  if (notes) userFact(notes);
  e.pm.reply({ role: "moment", lastLine: q }, reply(say), { ms: 300 });
  e.say("them", q);
  await e.vc.advance(2500);
  return e.screen();
}

const EN_Q = "What does the Pro plan run per month for a team of five?";
const HE_Q = "מה דמי ההקמה של הפרויקט?";

test("figure in the notes: English and Hebrew answers keep it", async () => {
  const en = await run("The Pro plan is $49 per month for a team.", EN_Q, "The Pro plan is $49 per month");
  assert.ok(
    en.some((c) => c.badge === "ai" && /\$49/.test(String(c.say))),
    JSON.stringify(en),
  );
  const he = await run("דמי ההקמה הם 490 ₪ חד פעמי.", HE_Q, "דמי ההקמה הם 490 ₪");
  assert.ok(
    he.some((c) => c.badge === "ai" && /490/.test(String(c.say))),
    JSON.stringify(he),
  );
});

test("a plain claim: the card quotes the line of the notes that says it, and stays without a label when there is none", async () => {
  const q = "How often do you test the restores?";
  const backed = await run("Restores are tested every quarter.", q, "We test the restores every quarter");
  assert.deepEqual(backed.find((c) => c.badge === "ai")?.backed, { from: "notes", line: "Restores are tested every quarter." }, JSON.stringify(backed));
  const alone = await run("The site moves to the new server at night.", q, "We test the restores every quarter");
  const card = alone.find((c) => c.badge === "ai");
  assert.ok(card, "the card is still shown");
  assert.equal(card.backed, undefined);
});

test("figure not in the notes, or a near miss: no figure on screen", async () => {
  const cases: [string | undefined, string, string, RegExp][] = [
    [undefined, EN_Q, "The Pro plan is $49 per month", /\$49/],
    ["The Pro plan is $49 per month for a team.", EN_Q, "The Pro plan is $45 per month", /\$45/],
    ["The Pro plan is $450 per month for a team.", EN_Q, "The Pro plan is $45 per month", /\$45/],
    [undefined, HE_Q, "דמי ההקמה הם 490 ₪", /490/],
    ["דמי ההקמה הם 490 ₪ חד פעמי.", HE_Q, "דמי ההקמה הם 450 ₪", /450/],
  ];
  for (const [notes, q, say, re] of cases) {
    const s = await run(notes, q, say);
    assert.ok(!s.some((c) => re.test(String(c.say))), `${say}: ${JSON.stringify(s)}`);
  }
});

test("what the other side said is not the user's material", async () => {
  await e.reset();
  e.say("them", "Our budget is $49 per month, no more than that.");
  await e.vc.advance(300);
  e.pm.reply({ role: "moment", lastLine: EN_Q }, reply("The Pro plan is $49 per month"), { ms: 300 });
  e.say("them", EN_Q);
  await e.vc.advance(2500);
  assert.ok(!e.screen().some((c) => /\$49/.test(String(c.say))), JSON.stringify(e.screen()));
});

test("guardGrounded: figures, dates and promises", () => {
  const own = "Pro plan: $1,500 per month. Delivery by Friday. Kickoff 5/11 at 14:30.";
  assert.equal(guardGrounded("It is $1500 per month", own).ok, true);
  assert.equal(guardGrounded("It is $1,500 per month", own).ok, true);
  assert.equal(guardGrounded("It is $150 per month", own).ok, false);
  assert.equal(guardGrounded("It is $15,000 per month", own).ok, false);
  assert.equal(guardGrounded("Kickoff is 5/11 at 14:30", own).ok, true);
  assert.equal(guardGrounded("Kickoff is 5/12 at 14:30", own).ok, false);
  assert.equal(guardGrounded("We deliver by Friday", own).ok, true);
  assert.equal(guardGrounded("We deliver by Friday", "Delivery is flexible").ok, false);
  assert.equal(guardGrounded("We deliver tomorrow", "Call tomorrow").ok, false);
  assert.equal(guardGrounded("I guarantee it", own).ok, false);
  assert.equal(guardGrounded("It is $1,500 per month", "").ok, false);
});

test("a guarded answer to a question that opens with another person's name gives no stall line; the same question to the user still does", async () => {
  const roster = (e2: Engine) => {
    e2.st.m.mem = { ...e2.st.m.mem, roster: [{ id: "p1", name: "Dana", side: "them" as const }] };
  };
  const q = "What does the Pro plan run per month for a team of five?";
  for (const [line, stall] of [
    [`Dana, ${q.charAt(0).toLowerCase()}${q.slice(1)}`, false],
    [q, true],
  ] as const) {
    await e.reset();
    roster(e);
    e.pm.reply({ role: "moment", lastLine: line }, reply("The Pro plan is $49 per month"), { ms: 300 });
    e.say("them", line);
    await e.vc.advance(2500);
    assert.equal(
      e.screen().some((c) => c.badge === "stall"),
      stall,
      line + JSON.stringify(e.screen()),
    );
  }
});

test("the price of another thing in the notes never reaches the screen; the right one does", async () => {
  const notes = "Website design is $500. Hosting is $50 per month.";
  const q = "What does hosting run per month for a shop like ours?";
  const wrong = await run(notes, q, "Hosting is $500 per month");
  assert.ok(!wrong.some((c) => /\$500/.test(String(c.say))), JSON.stringify(wrong));
  const right = await run(notes, q, "Hosting is $50 per month");
  assert.ok(
    right.some((c) => /\$50 per month/.test(String(c.say))),
    JSON.stringify(right),
  );
});

test("detail lines follow the same rule: a detail with a wrong price is left out, the card and the other details stay", async () => {
  await e.reset();
  userFact("Website design is $500. Hosting is $50 per month.");
  const q = "What is part of the hosting plan?";
  e.pm.reply(
    { role: "moment", lastLine: q },
    "ANS\nVALUE: 3\nAIM: me\nSAY: Hosting covers backups and updates\nWHY: direct question\nMORE:\n- Backups run every night\n- Hosting is $500 per month\n- Hosting is $50 per month",
    { ms: 300 },
  );
  e.say("them", q);
  await e.vc.advance(2500);
  const card = e.screen().find((c) => /backups and updates/.test(String(c.say)));
  assert.ok(card, JSON.stringify(e.screen()));
  assert.deepEqual(card.more, ["Backups run every night", "Hosting is $50 per month"]);
});

test("sayAllowed: the model's confidence never makes an unknown 'included' true, and a heading stays inside its own source", async () => {
  await e.reset();
  const cards = e.boot.bank.splice(0); // Hebrew prepared cards: the notes below are all there is
  const allowed = (notes: string[], q: string, say: string, conf: "high" | "low") => {
    e.st.m.mem = { ...e.st.m.mem, facts: notes.map((text, i) => ({ id: `f${i}`, text, at: 0, src: "user" as const })) };
    return e.moments.sayAllowed({ tag: "ANS", say, conf, more: [], value: 3, aim: "me" } as never, q, "en").ok;
  };
  const NOTES = ["Hosting is $50 per month."];
  const cases: [string[], string, string, high: boolean, low: boolean][] = [
    [NOTES, "Is backup included?", "Backup is included.", false, false],
    [["Hosting is $50 per month and includes backup."], "Is backup included?", "Backup is included.", true, true],
    [["Backup is not included."], "Is backup included?", "Backup is included.", false, false],
    // what the model knows about others needs no note, only a sure model
    [NOTES, "Is SSL included with Cloudflare?", "Yes, SSL is included with Cloudflare.", true, false],
    [NOTES, "Is WordPress free?", "Yes, WordPress is free.", true, false],
    [NOTES, "The other company offered less. What do I ask?", "What does their offer include?", true, true],
    [["Client: Globex\nHosting is $500 per month."], "How much is Acme hosting?", "Acme hosting is $500 per month.", false, false],
    [["Client: Globex", "Hosting is $500 per month."], "How much is Acme hosting?", "Acme hosting is $500 per month.", true, true],
  ];
  for (const [notes, q, say, high, low] of cases)
    for (const [conf, want] of [
      ["high", high],
      ["low", low],
    ] as const)
      assert.equal(allowed(notes, q, say, conf), want, `${say} | ${notes.join(" / ")} | ${conf}`);
  e.boot.bank.push(...cards);
});

test("sayAllowed: the user's own business over the prices is not another client; someone else's name is", async () => {
  await e.reset();
  const cards = e.boot.bank.splice(0);
  const shown = (head: string, business: string, say = "Hosting is $50 per month.", q = "How much is hosting for Acme?") => {
    setProfile({ name: "Dan", business });
    e.st.m.mem = { ...e.st.m.mem, facts: [{ id: "f1", text: `${head}\n${say}`, at: 0, src: "user" as const }] };
    return e.moments.sayAllowed({ tag: "ANS", say, conf: "high", more: [], value: 3, aim: "me" } as never, q).ok;
  };
  try {
    assert.equal(shown("# Rocket Studio", "Rocket Studio, web design for small shops"), true, "own business");
    assert.equal(shown("Dan:", ""), true, "own name");
    assert.equal(shown("# Rocket Studio", ""), false, "a name that the profile does not know");
    assert.equal(shown("# Globex", "Rocket Studio, web design for small shops. Globex is a client."), false, "a client in the profile");
    assert.equal(shown("# Globex", "I build sites for Globex"), false, "a client in the first sentence");
    assert.equal(shown("# סטודיו רקטה", "סטודיו רקטה, בניית אתרים", "האחסון עולה 50 ₪ לחודש.", "כמה עולה האחסון לדנה?"), true, "he own business");
    assert.equal(shown("לקוח: גלובקס", "סטודיו רקטה, בניית אתרים", "האחסון עולה 50 ₪ לחודש.", "כמה עולה האחסון לדנה?"), false, "he client");
  } finally {
    setProfile(undefined);
    e.boot.bank.push(...cards);
  }
});
