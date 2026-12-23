// The reply parser keeps useful replies: fields on one line, a missing VALUE or AIM, and no card when the model thinks aloud.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerInsteadOfCard, parseMomentStream, parseMoment, replyBelowRemark, splitInlineFields } from "./moments/parse.ts";

// the strict parser dropped useful replies (fields on one line, no VALUE) and the model reasoned aloud on line 1.

test("parser: fields written on one line are read as separate fields", () => {
  const r = parseMoment("ANS AIM: me CONF: high VALUE: 2 SAY: כן, המידע מוצפן בהעברה ובאחסון LABEL: הצפנה");
  assert.equal(r.moment.tag, "ANS");
  assert.equal(r.moment.say, "כן, המידע מוצפן בהעברה ובאחסון");
  assert.equal(r.moment.label, "הצפנה");
  assert.equal(r.moment.value, 2);
  assert.equal(r.moment.aim, "me");
  assert.equal(r.moment.conf, "high");
  assert.equal(splitInlineFields("SAY: use WHY: carefully WHY: x"), "SAY: use\nWHY: carefully WHY: x"); // a name splits a line once
});

test("parser: a reply with a verdict, an aim and a say but no VALUE keeps its card with value 1; no SAY is still dropped", () => {
  const ok = parseMoment("ANS\nAIM: me\nCONF: high\nSAY: Yes, the data is encrypted.\nLABEL: Encryption");
  assert.equal(ok.moment.tag, "ANS");
  assert.equal(ok.moment.value, 1);
  assert.equal(ok.errors[0]?.reason, "defaulted:VALUE");
  const noSay = parseMoment("ANS\nVALUE: 2\nAIM: me");
  assert.equal(noSay.moment.tag, "SKIP");
  assert.equal(noSay.errors[0]?.reason, "missing:SAY");
});

test("parser: a bank choice or a stall kind followed by thinking aloud is no card", () => {
  for (const reply of [
    "BANK soc2-type-difference No wait, the bank list does not contain a SOC 2 card.",
    "BANK php-version Hmm, wait...",
    "STALL price hmm, actually the user already gave the price",
  ]) {
    const r = parseMoment(`${reply}\nVALUE: 2\nAIM: me\nSAY: x`);
    assert.equal(r.moment.tag, "SKIP", reply);
    assert.equal(r.errors[0]?.reason, "reasoning-aloud", reply);
  }
  // a clean choice, with or without closing punctuation, still works
  assert.equal(parseMoment("BANK dns-basics.\nVALUE: 3\nAIM: me").moment.bankId, "dns-basics");
  assert.equal(parseMoment("STALL price\nVALUE: 3\nAIM: me").moment.stall, "price");
});

test("parser: a VALUE or AIM that is absent is defaulted; one that is there but wrong still drops the reply", () => {
  assert.equal(parseMoment("ANS\nVALUE: 2\nSAY: hello there friend\n").moment.aim, "unclear");
  assert.equal(parseMoment("ANS\nAIM: me\nSAY: hello there friend\n").moment.value, 1);
  assert.equal(parseMoment("ANS\nVALUE: 9\nAIM: me\nSAY: hello there friend\n").errors[0]?.reason, "missing:VALUE");
  assert.equal(parseMoment("ANS\nVALUE: 2\nAIM: nobody\nSAY: hello there friend\n").errors[0]?.reason, "missing:AIM");
});

test("parser: an answer named after a line of the notes (BANK 1.1) is the answer in its SAY (a real reply, 22 Dec)", () => {
  const r = parseMoment(
    "BANK 1.1\nVALUE: 3\nAIM: me\nCONF: high\nSAY: החבילה העסקית עולה 640 שקלים לחודש, עד 15 אתרים.\nLABEL: מחיר חבילה עסקית\nWHY: המחיר כתוב במחירון.",
  );
  assert.equal(r.moment.tag, "ANS");
  assert.equal(r.moment.bankId, undefined);
  assert.equal(r.moment.value, 3);
  assert.match(r.moment.say, /640/);
  assert.equal(parseMoment("BANK 2.2\nVALUE: 3\nAIM: me").moment.tag, "SKIP"); // no text to show
  assert.equal(parseMoment("BANK 1.1 hmm, not in the list\nVALUE: 3\nAIM: me\nSAY: x").moment.tag, "SKIP");
});

test("parser: VAL written in place of VALUE does not make a sure answer marginal (a real reply, 22 Dec)", () => {
  const head = "ANS\nABOUT: business plan monthly price\nVAL: $180 per month\n";
  const say = "SAY: The business plan is $180 per month, covers up to 15 sites.\n";
  assert.equal(parseMoment(`${head}AIM: me\nCONF: high\n${say}`).moment.value, 2);
  assert.equal(parseMoment(`${head}AIM: me\nCONF: low\n${say}`).moment.value, 1);
  assert.equal(parseMoment(`${head}AIM: other\nCONF: high\n${say}`).moment.value, 1);
});

test("a made-up card id with the answer written out is that answer; with no text it stays nothing (a real reply, 23 Dec)", () => {
  const f = parseMomentStream("BANK 2\nVALUE: 3\nAIM: me\nCONF: high\nSAY: כן, הגיבוי היומי כלול.\nLABEL: גיבוי יומי", true).fields;
  const m = answerInsteadOfCard(f);
  assert.equal(m?.tag, "ANS");
  assert.equal(m?.bankId, undefined);
  assert.equal(m?.value, 3);
  assert.match(m?.say ?? "", /כלול/);
  assert.equal(answerInsteadOfCard(parseMomentStream("BANK 2\nVALUE: 3\nAIM: me", true).fields), undefined);
});

test("a whole reply under a remark is used for a direct question; a half one, or a mention of a verdict, is not", () => {
  // what the model really wrote in two test calls
  const en = replyBelowRemark(
    "SAY is not in the background for weekend phone support, so I cannot state it.\n\nREPLY\nVALUE: 2\nAIM: me\nCONF: low\nSAY: Let me confirm weekend phone support before I answer.\n",
  );
  assert.equal(en?.tag, "REPLY");
  assert.equal(en?.say, "Let me confirm weekend phone support before I answer.");
  const he = replyBelowRemark("BANK\nNot a bank id, so answer with it.\n\nANS\nVALUE: 3\nAIM: me\nCONF: high\nSAY: החבילה העסקית עולה 640 שקלים לחודש.\n");
  assert.equal(he?.tag, "ANS");
  const back =
    "BANK 1\nHmm, no. Wait, there is no bank list.\n\nANS\nVALUE: 3\nAIM: me\nCONF: high\nSAY: The business plan is $180 per month.\nLABEL: Plan price\nMORE:\n- Includes da";
  assert.equal(replyBelowRemark(back, true)?.say, "The business plan is $180 per month.", "cut off after the line to say");
  assert.equal(replyBelowRemark("Hmm.\nANS\nVALUE: 3\nAIM: me\nSAY: The business pl", true), undefined, "cut off inside it");
  assert.equal(replyBelowRemark("Not sure.\nANS\nVALUE: 1\nAIM: me\nSAY: Yes, we do.\n\nActually, SKIP"), undefined, "taken back again");
  assert.equal(replyBelowRemark("I can't tell from the notes.\nANS\nVALUE: 3\n"), undefined, "no line to say");
  assert.equal(replyBelowRemark("I would write ANS here, but the notes do not say.\nVALUE: 3\nAIM: me\nSAY: Yes.\n"), undefined, "no verdict line");
  assert.equal(replyBelowRemark("ANS\nVALUE: 3\nAIM: me\nSAY: Yes, we do.\n"), undefined, "nothing above it: the normal path reads it");
});
