// The call view in a Hebrew window: no English chrome or screen reader labels, and Copy summary carries all four sections in the call's language.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { ROOT } from "./env.ts";
import { loadDash } from "./dash-harness.ts";

const req = createRequire(import.meta.url);
const i18n = req(`${ROOT}/dashboard/i18n.js`);

type Node = {
  nodeType: number;
  nodeValue?: string;
  attrs: Record<string, string>;
  childNodes: Node[];
  textContent: string;
  [k: string]: unknown;
};
const all: Node[] = [];
function node(nodeType = 1, nodeValue = ""): Node {
  const attrs: Record<string, string> = {};
  const listeners: Record<string, () => unknown> = {};
  const n: Node = {
    nodeType,
    nodeValue,
    attrs,
    childNodes: [] as Node[],
    listeners,
    style: { setProperty() {} },
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute: (k: string, v: string) => (attrs[k] = v),
    hasAttribute: (k: string) => k in attrs,
    addEventListener: (k: string, f: () => unknown) => (listeners[k] = f),
    append: (...x: Node[]) => void n.childNodes.push(...x),
    prepend: (...x: Node[]) => void n.childNodes.unshift(...x),
    replaceChildren: (...x: Node[]) => void (n.childNodes = x),
    querySelector: () => node(),
    querySelectorAll: () => [],
    focus() {},
    contains: () => false,
    get textContent(): string {
      return n.nodeType === 3 ? (n.nodeValue ?? "") : n.childNodes.map((c) => c.textContent).join("");
    },
    set textContent(v: string) {
      n.childNodes = v ? [node(3, String(v))] : [];
    },
  };
  return n;
}
const shown = (n: Node): string[] =>
  !Array.isArray(n?.childNodes)
    ? assert.fail("not a node: " + String(n) + " " + typeof n)
    : [
        ...(n.nodeType === 3 ? [n.nodeValue ?? ""] : []),
        ...["aria-label", "title", "placeholder"].flatMap((k) => n.attrs[k] ?? (typeof n[k] === "string" ? [n[k] as string] : [])),
        ...n.childNodes.flatMap(shown),
      ];
/** English words that stay as they are in Hebrew. */
const english = (n: Node) => shown(n).filter((s) => /[A-Za-z]{2}/.test(s.replace(/\b(AI|Wingman|p50|p95|opus|VLC|Markdown|JSON)\b/g, "")));

const detail = () => ({
  meta: { startedAt: "2026-05-01T10:00:00Z" },
  summary: { durationMs: 600_000, mode: "live", cardsTotal: 1, rated: 0, useful: 0, hours: 0.1, perHour: 0, costUsd: 0.1, bankShare: 0, questions: 1 },
  tags: {},
  cards: [{ id: "c1", t: 2000, badge: "bank", say: "אנחנו מגבים בלילה", question: "מתי הגיבוי?", turnId: "t1", dim: true, hidden: true }],
  transcript: [
    { t: 1000, ch: "them", text: "מתי הגיבוי?", spk: 2, audioAt: 1 },
    { t: 3000, ch: "me", text: "בלילה" },
  ],
  latency: [{ t: 1000, turnId: "t1", text: "מתי הגיבוי?", speechEnd: 1000, finalAt: 1500, tag: "BANK" }],
  audio: { seconds: 60, bytes: 1000, keep: false, deleteAfter: 1_800_000_000_000 } as object | null,
  events: [{ t: 1000, type: "context.note", note: "הלקוח אושר" }],
  captures: [],
  usage: [
    { role: "reflex", usd: 0.01 },
    { role: "summary", totalUsd: 0.1, llmUsd: 0.05, sttUsd: 0.05 },
  ],
  speakers: {},
  callSummary: {
    summary: ["דיברנו על גיבוי"],
    decisions: ["מגבים בלילה"],
    nextSteps: [{ who: "אני", what: "לשלוח תוכנית" }],
    openQuestions: ["כמה זמן שומרים"],
    followUpEmail: "שלום",
    model: "memory",
    costUsd: 0,
  },
});

function page() {
  const copied: string[] = [];
  const main = node();
  i18n.setLang("he");
  const dash = loadDash(["app.js", "calls.js", "callpage.js", "after.js", "audio.js", "correct.js", "review.js"], {
    WingmanI18n: i18n,
    WingmanBidi: req(`${ROOT}/dashboard/bidi.js`),
    T: (k: string, v?: object) => i18n.t("he", k, v),
    TP: (k: string, n: number, v?: object) => i18n.plural("he", k, n, v),
    document: {
      createElement: () => (all.push(node()), all.at(-1)),
      createElementNS: () => node(),
      createTextNode: (s: string) => node(3, s),
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: (id: string) => (id === "main" ? main : node()),
      addEventListener() {},
      body: node(),
      documentElement: node(),
      activeElement: null,
    },
    navigator: { clipboard: { writeText: async (s: string) => void copied.push(s) } },
    wingman: { copy: async (s: string) => (copied.push(s), true) },
    localStorage: { getItem: () => null, setItem() {} },
    trustButtons: () => node(),
    WingmanReview: req(`${ROOT}/dashboard/reviewlib.js`),
    reviewHeld: () => node(),
    reviewLearning: () => node(),
    setTimeout: () => 0,
    clearTimeout() {},
  });
  return { dash, copied, main };
}

test("Hebrew call view: summary, rate, transcript, missed, speed and cost tabs show no English labels", () => {
  const { dash } = page();
  dash.g.pane = node();
  const d = detail();
  dash.g.detail = d;
  dash.run('state.id = "01ARZ3NDEKTSV4RRFFQ69G5FAV"; state.detail = detail; state.filter = "all"');
  for (const code of [
    "tFollowup(pane, detail)",
    "pane.append(audioBar(detail, state.id))",
    "tTranscript(pane, detail, {})",
    "tMissed(pane, detail)",
    "tRate(pane, detail, {})",
    "tDetails(pane, detail)",
    "pane.append(speakerBar(detail))",
    "pane.append(callHead({ ...detail.summary, name: '', topic: '', startedAt: 0 }, false))",
    "pane.append(callRow({ ...detail.summary, id: 'x', name: '', topic: '', line: '', startedAt: 0 }))",
    "pane.append(cardEl(detail.cards[0], detail, 0, 1))",
    "subSpeed(pane, detail)",
    "subCost(pane, detail)",
    "pane.append(capturesSection(detail))",
  ]) {
    const pane = node();
    dash.g.pane = pane;
    dash.run(code);
    const left = english(pane).filter((s) => !/summary --generate|\$|memory/.test(s));
    assert.deepEqual(left, [], code);
  }
});

test("Copy summary has all four sections, headed in the language of the call", async () => {
  const { dash, copied } = page();
  i18n.setLang("en");
  const pane = node();
  dash.g.pane = pane;
  dash.g.detail = detail();
  all.length = 0;
  dash.run('state.id = "x"; state.detail = detail; tFollowup(pane, detail)');
  const button = all.find((n) => n.textContent === i18n.t("en", "fu.copySummary") && (n.listeners as Record<string, unknown>).click);
  await (button as unknown as { listeners: { click: () => Promise<void> } }).listeners.click();
  const text = copied.at(-1)!;
  for (const h of ["סיכום", "החלטות", "צעדים הבאים", "שאלות פתוחות"]) assert.ok(text.includes(h + ":"), h);
  assert.ok(text.includes("כמה זמן שומרים"));
  assert.ok(!/Me:|Decisions/.test(text));
});

test("every reason a moment did not become a card has words in both languages", () => {
  const { REASONS } = req(`${ROOT}/dashboard/reviewlib.js`) as { REASONS: Record<string, string> };
  const en = req(`${ROOT}/dashboard/strings.en.js`) as Record<string, string>,
    he = req(`${ROOT}/dashboard/strings.he.js`) as Record<string, string>;
  const guards = ["price", "date", "number", "promise", "unclaimed"].map((r) => `guard:${r}`); // the rules of guards.ts
  for (const reason of [...Object.keys(REASONS), ...guards]) {
    const key = `rev.r.${reason}`;
    assert.match(he[key], /\p{Script=Hebrew}/u, key);
    assert.equal(en[key], REASONS[reason], key);
  }
});

test("a call that stopped early shows what was saved; only one with nothing in it says there is nothing to show", () => {
  const draw = (d: ReturnType<typeof detail>) => {
    const { dash, main } = page();
    dash.g.detail = { ...d, summary: { ...d.summary, startedAt: d.meta.startedAt, crashed: true } };
    dash.run('state.id = "01ARZ3NDEKTSV4RRFFQ69G5FAV"; state.detail = detail; state.call = null; renderCall("followup")');
    return shown(main).join(" ");
  };
  const he = req(`${ROOT}/dashboard/strings.he.js`) as Record<string, string>;
  const saved = draw(detail());
  assert.ok(saved.includes(he["call.stoppedEarly"]), saved);
  assert.ok(!saved.includes(he["call.crashedNote"]));
  const none = draw({ ...detail(), transcript: [], cards: [], events: [], audio: null });
  assert.ok(none.includes(he["call.crashedNote"]), none);
  const onlySound = draw({ ...detail(), transcript: [], cards: [], events: [] });
  assert.ok(!onlySound.includes(he["call.crashedNote"]), "a call with only its sound has something in it");
});
