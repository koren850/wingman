// A line aimed at another person of the call (moments/floor.ts lineForAnother): no card answers it for the user.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineForAnother } from "./moments/floor.ts";
import { createAdmission } from "./moments/admission.ts";
import { DEFAULT_SCHEDULER, newSchedulerState } from "./moments/scheduler.ts";
import type { Moment, MomentSource, MomentTag } from "./moments/types.ts";

const others = ["Dana", "Priya Nair", "מאיה"];
const me = ["Dan", "דן"];

test("the last sentence that opens with a name says who the line is for, in English and in Hebrew", () => {
  const cases: [string, boolean][] = [
    ["Dana, can you pull the invoice?", true],
    ["Fine, thanks. Priya, what is left on your list?", true],
    ["סגור, תודה. מאיה, את יכולה לשלוח את הקובץ?", true],
    ["Dana, can you pull the invoice? It is the one from May.", true],
    ["Dana, please send it. Dan, what about the price?", false],
    ["מאיה, תשלחי בבקשה. דן, מה לגבי המחיר?", false],
    ["Dan, can you ask Dana for the invoice?", false],
    ["What did Dana say about the invoice?", false],
    ["Can you pull the invoice?", false],
  ];
  for (const [line, want] of cases) assert.equal(lineForAnother(line, others, me), want, line);
  assert.equal(lineForAnother("Dana, can you pull the invoice?", [], me), false, "nobody else is known");
});

test("a card for such a line is dropped from both sources; a check stays", () => {
  const NOW = 1_000_000;
  const verdict = (tag: MomentTag, source: MomentSource, line: string, asked?: string) => {
    let state = newSchedulerState(NOW);
    const admission = createAdmission({
      now: () => NOW,
      cfg: DEFAULT_SCHEDULER,
      state: { get: () => state, set: (s) => void (state = s) },
      facts: () => ({
        memVer: 1,
        kind: "other",
        directTurn: 1,
        observerTurn: 1,
        lines: [{ side: "them", text: line, at: NOW }],
        forAnother: (t) => lineForAnother(t, others, me),
      }),
      learned: () => undefined,
    });
    const m: Moment = { tag, value: 3, aim: "me", conf: "high", say: "The March invoice is in the shared folder", why: "", more: [] };
    const a = admission.decide(m, { source, turnId: 1, cardId: "x-m", lineAt: NOW, ...(asked ? { asked } : {}) });
    return a.action === "drop" ? a.reason : a.action;
  };
  const line = "Dana, can you pull the invoice?";
  assert.equal(verdict("REPLY", "observer", line), "for-another");
  assert.equal(verdict("ANS", "direct", line, line), "for-another");
  assert.equal(verdict("CHECK", "observer", line), "show");
  // The question the card answers decides, not a line that came in while the model was writing.
  assert.equal(verdict("ANS", "direct", line, "Can you pull the invoice?"), "show");
});
