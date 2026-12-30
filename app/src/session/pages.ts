// Two files of a saved call that open in any browser: the transcript as a chat, and the meeting on one page.
//   transcriptPage(dir)  who said what and when
//   summaryPage(dir)     what the meeting was about, decisions, next steps, open questions, key points; the user's own notes come last, under their own heading
// Everything is read from the call folder. No model call, no network. Each page is one file with no script and nothing loaded from outside, so it can be
// sent or printed as it is. Its words and its direction follow the language of the call.
// Call text is untrusted: every piece goes through esc() or textHtml().
import { createRequire } from "node:module";
import { callLanguage, type CallLang } from "../calllang.ts";
import { modeSummaryShape } from "../moments/modes.ts";
import { getProfile, isMeLabel, ME_LABEL } from "../profile.ts";
import { buildExport, ExportError, readJson } from "./export.ts";
import { loadMemory } from "./store.ts";
import { readRows, readTranscript, type SaidLine, type Transcript } from "./transcript.ts";
import { withArchive, type MemoryKind } from "./types.ts";

// The packaging script rewrites the path in exactly this form (scripts/package-app.cjs loadsFromSrc).
const { splitBidi } = createRequire(import.meta.url)("../../dashboard/bidi.js") as { splitBidi(text: string): { text: string; ltr: boolean }[] };
const { callName } = createRequire(import.meta.url)("../../shared/callname.cjs") as typeof import("../../shared/callname.cjs");

const L = {
  en: {
    transcript: "Transcript",
    summary: "Meeting summary",
    call: "Call",
    practice: "Practice call",
    me: "Me",
    them: "The other side",
    client: "Client",
    speaker: "Speaker {n}",
    people: "People",
    min: "min",
    heard: "Written by speech recognition during the call, so some words can be wrong. The times count from the start of the call.",
    corrected: "Corrected from the saved sound of the call. Some words can still be wrong. The times count from the start of the call.",
    gapMe: "Your side was not heard here for {t}: the connection was lost.",
    gapThem: "The other side was not heard here for {t}: the connection was lost.",
    about: "What it was about",
    topics: "Topics, in order",
    more: "In more detail",
    facts: "Key points",
    numbers: "Numbers that came up",
    concerns: "Concerns that were raised",
    handled: "answered",
    mine: "My notes",
    mineNote: "What you prepared and typed yourself. To share the page without this part, save it again with “Include my notes” off.",
    typed: "Typed during the call",
    added: "Added by you",
    cover: "What you wanted to cover",
    covered: "covered",
    notCovered: "not covered",
    ai: "Written by AI from the call. Check names, numbers and dates before you rely on them.",
    fromNotes: "Made from the notes that Wingman kept during the call, without a full AI summary. It may miss part of the call.",
    missing: "Wingman did not hear all of the call: the connection was lost for {t} in total. What was said then is not on this page.",
  },
  he: {
    transcript: "תמלול",
    summary: "סיכום פגישה",
    call: "שיחה",
    practice: "שיחת תרגול",
    me: ME_LABEL,
    them: "הצד השני",
    client: "לקוח",
    speaker: "דובר {n}",
    people: "משתתפים",
    min: "דק׳",
    heard: "נכתב בזיהוי דיבור בזמן השיחה, ולכן ייתכנו מילים שגויות. הזמנים נספרים מתחילת השיחה.",
    corrected: "תוקן לפי ההקלטה השמורה של השיחה. עדיין ייתכנו מילים שגויות. הזמנים נספרים מתחילת השיחה.",
    gapMe: "הצד שלך לא נשמע כאן במשך {t}: החיבור נותק.",
    gapThem: "הצד השני לא נשמע כאן במשך {t}: החיבור נותק.",
    about: "על מה דיברנו",
    topics: "הנושאים, לפי הסדר",
    more: "בהרחבה",
    facts: "נקודות מרכזיות",
    numbers: "מספרים שעלו",
    concerns: "חששות שעלו",
    handled: "נענה",
    mine: "ההערות שלי",
    mineNote: "מה שהכנת והקלדת בעצמך. כדי לשתף את הדף בלי החלק הזה, יש לשמור אותו שוב כשהאפשרות ״לכלול את ההערות שלי״ כבויה.",
    typed: "הוקלד בזמן השיחה",
    added: "נוסף על ידך",
    cover: "מה רצית לכסות",
    covered: "עלה בשיחה",
    notCovered: "לא עלה בשיחה",
    ai: "נכתב על ידי AI מתוך השיחה. כדאי לבדוק שמות, מספרים ותאריכים לפני שמסתמכים עליהם.",
    fromNotes: "נבנה מההערות ש-Wingman רשם בזמן השיחה, בלי סיכום AI מלא. ייתכן שחסר בו חלק מהשיחה.",
    missing: "Wingman לא שמע את כל השיחה: החיבור נותק למשך {t} בסך הכול. מה שנאמר אז לא מופיע בדף הזה.",
  },
} as const;

// ---------- text to HTML ----------
const ENTITY: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Control characters and direction overrides out (they could show a text in another order than it was written), then the HTML characters. */
const esc = (s: string): string =>
  s
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .replace(/[&<>"']/g, (c) => ENTITY[c]!);
const HEBREW = /[\u0590-\u05FF]/;
/** Call text with English words and numbers kept in one piece inside Hebrew, as in the Wingman window. */
const textHtml = (s: string): string => {
  if (!HEBREW.test(s)) return esc(s);
  // esc() trims, so the spaces around a piece are put back
  return splitBidi(s)
    .map((p) => (p.ltr ? `<bdi dir="ltr">${esc(p.text)}</bdi>` : p.text.replace(/\S(?:[\s\S]*\S)?/, (x) => esc(x))))
    .join("");
};
/** The direction of one piece of call text: a Hebrew call has English lines and the other way round. */
const dir = (s: string): string => (HEBREW.test(s) ? ' dir="rtl" lang="he"' : /[A-Za-z]/.test(s) ? ' dir="ltr" lang="en"' : ' dir="auto"');
const block = (tag: string, s: string, tail = ""): string => `<${tag}${dir(s)}>${textHtml(s)}${tail}</${tag}>`;

const pad = (n: number) => String(n).padStart(2, "0");
/** "4:07", from one hour on "1:04:07". */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

// ---------- the page around the content ----------
const STYLE = `
:root{color-scheme:light dark;--bg:#fef7ec;--card:#fffdf8;--line:#eadfcb;--text:#3b2414;--muted:#6a5645;--accent:#a15c00;--me:#f9e3c4;--c0:#2a68b0;--c1:#17714a;--c2:#6a4fb0;--c3:#b0287a;--c4:#8a4b12;--c5:#0f6b78}
@media (prefers-color-scheme:dark){:root{--bg:#120e0b;--card:#241c16;--line:#3a2f26;--text:#f6ede0;--muted:#bbad98;--accent:#f5b942;--me:#4a3216;--c0:#8fbdec;--c1:#6fcf9c;--c2:#b8a9ec;--c3:#f28ccf;--c4:#e0b27d;--c5:#6fc9d6}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Hebrew",Arial,sans-serif;overflow-wrap:anywhere;font-variant-ligatures:none}
main{max-width:760px;margin:0 auto;padding:32px 20px 56px}
h1{font-size:28px;line-height:1.25;margin:0 0 6px}
h2{font-size:18px;line-height:1.35;margin:32px 0 10px}
h3{font-size:15px;margin:18px 0 6px;color:var(--muted)}
p{margin:0 0 8px}
.kicker{color:var(--accent);font-weight:600;margin:0 0 4px}
.meta,.note{color:var(--muted);font-size:14px}
.note{margin-top:14px}
.lead{font-size:18px}
ul{margin:0;padding-inline-start:22px}
li{margin:0 0 7px}
time,.n{font-variant-numeric:tabular-nums}
.chat{list-style:none;margin:28px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.chat li{margin:0;max-width:82%;align-self:flex-start;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px 14px}
.chat .first{margin-top:12px;border-start-start-radius:4px}
.chat .me{align-self:flex-end;background:var(--me);border-color:transparent}
.chat .me.first{border-start-start-radius:14px;border-start-end-radius:4px}
.chat .who{font-weight:650;font-size:14px;margin:0}
.chat p{margin:0}
.chat time{display:block;font-size:12px;color:var(--muted);text-align:end}
.chat .me .who{color:var(--accent)}
${[0, 1, 2, 3, 4, 5].map((i) => `.chat .s${i} .who{color:var(--c${i})}`).join("")}
.chat .gap{align-self:center;max-width:100%;background:none;border-style:dashed;color:var(--muted);font-size:14px;margin:12px 0;text-align:center}
.steps{list-style:none;padding:0;border-top:1px solid var(--line)}
.steps li{display:grid;grid-template-columns:minmax(90px,150px) 1fr;gap:2px 16px;margin:0;padding:10px 0;border-bottom:1px solid var(--line)}
.steps b{color:var(--accent)}
.steps p{margin:0}
.when,.tag{color:var(--muted)}
.topics{list-style:none;padding:0}
.topics li{display:grid;grid-template-columns:64px 1fr;gap:12px}
.topics .n{color:var(--muted)}
.mine{margin-top:44px;padding:4px 20px 14px;border:1px solid var(--line);border-radius:14px;background:var(--card)}
.mine h2{margin-top:16px}
@media (max-width:520px){main{padding:22px 14px 40px}.chat li{max-width:92%}.steps li{grid-template-columns:1fr}}
@media print{:root{color-scheme:light;--bg:#fff;--card:#fff;--line:#ccc;--text:#111;--muted:#555;--accent:#7a4600;--me:#f4ead9;--c0:#2a68b0;--c1:#17714a;--c2:#6a4fb0;--c3:#b0287a;--c4:#8a4b12;--c5:#0f6b78}body{font-size:11pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}main{max-width:none;padding:0}.chat li,.steps li,li{break-inside:avoid}h2,h3{break-after:avoid}.mine{break-before:page}}
`.trim();

type Head = { kind: string; title: string; lang: CallLang; meta: string[]; people: string[] };
function page(x: Head, body: string[]): string {
  const t = L[x.lang];
  return `<!DOCTYPE html>
<html lang="${x.lang}" dir="${x.lang === "he" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${x.title} · ${x.kind}`)}</title>
<style>
${STYLE}
</style>
</head>
<body>
<main>
<header>
<p class="kicker">${esc(x.kind)}</p>
${block("h1", x.title)}
${x.meta.length ? `<p class="meta">${x.meta.map((m) => `<bdi>${esc(m)}</bdi>`).join(" · ")}</p>` : ""}
${x.people.length ? `<p class="meta">${esc(t.people)}: ${x.people.map((p) => `<bdi>${esc(p)}</bdi>`).join(", ")}</p>` : ""}
</header>
${body.filter(Boolean).join("\n")}
</main>
</body>
</html>
`;
}

// ---------- what both pages need ----------
/** The user's name as the call would write it, else "Me". */
function myName(lang: CallLang): string {
  const p = getProfile();
  const fits = [p.name, ...p.spellings].find((x) => x && HEBREW.test(x) === (lang === "he"));
  return fits ?? (p.name || L[lang].me);
}
const speakerOf = (l: SaidLine, lang: CallLang): string =>
  l.ch === "me" ? myName(lang) : l.name || (l.spk !== undefined ? L[lang].speaker.replace("{n}", String(l.spk)) : L[lang].them);
const speakersOf = (tr: Transcript, lang: CallLang): string[] => [...new Set(tr.lines.flatMap((l) => (l.kind === "said" ? [speakerOf(l, lang)] : [])))];
const spokenText = (tr: Transcript): string => tr.lines.map((l) => (l.kind === "said" ? l.text : "")).join("\n");

function callFacts(callDir: string, lang: CallLang, firstLine: number | undefined) {
  const t = L[lang];
  const meta = readJson(callDir, "call.json") ?? {};
  const at = (x: unknown) => (typeof x === "string" ? Date.parse(x) : NaN);
  const saved = at(meta.startedAt);
  const start = Number.isFinite(saved) ? saved : firstLine;
  const end = at(meta.endedAt);
  const title = callName(meta, readRows(callDir, "events.jsonl")) || (meta.mode === "live" || !meta.mode ? t.call : t.practice);
  const when =
    start === undefined
      ? ""
      : new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", {
          dateStyle: "full",
          timeStyle: "short",
          timeZone: getProfile().timezone || undefined,
        }).format(start);
  const min = start !== undefined && end >= start ? `${Math.max(1, Math.round((end - start) / 60_000))} ${t.min}` : "";
  return { title, start: start ?? 0, meta: [when, min].filter(Boolean) };
}

// ---------- the transcript ----------
/** The transcript as a chat: the user on one side, everybody else on the other, each line with its time. Throws ExportError when nothing was transcribed. */
export function transcriptPage(callDir: string): string {
  const tr = readTranscript(callDir);
  if (!tr.lines.some((l) => l.kind === "said")) throw new ExportError("This call has no transcript.");
  const lang = callLanguage(spokenText(tr));
  const t = L[lang];
  const f = callFacts(callDir, lang, tr.lines.find((l) => Number.isFinite(l.t))?.t);
  const people = speakersOf(tr, lang);
  const others = [...new Set(tr.lines.flatMap((l) => (l.kind === "said" && l.ch === "them" ? [speakerOf(l, lang)] : [])))];
  let last: string | undefined; // who spoke in the row above: the name stands only over the first of several lines
  const rows = tr.lines.map((l) => {
    const at = l.kind === "gap" ? l.from : l.t;
    const time = Number.isFinite(at) ? `<time>${clockOf(at - f.start)}</time>` : "";
    if (l.kind === "gap") {
      last = undefined;
      return `<li class="gap">${esc((l.ch === "me" ? t.gapMe : t.gapThem).replace("{t}", clockOf(l.to - l.from)))}${time}</li>`;
    }
    const who = speakerOf(l, lang);
    const first = `${l.ch}:${who}` !== last;
    last = `${l.ch}:${who}`;
    const side = l.ch === "me" ? "me" : `s${others.indexOf(who) % 6}`;
    return `<li class="${side}${first ? " first" : ""}">${first ? `<p class="who"><bdi>${esc(who)}</bdi></p>` : ""}${block("p", l.text)}${time}</li>`;
  });
  return page({ kind: t.transcript, title: f.title, lang, meta: f.meta, people }, [
    `<p class="note">${esc(tr.corrected ? t.corrected : t.heard)}</p>`,
    `<ol class="chat">\n${rows.join("\n")}\n</ol>`,
  ]);
}

// ---------- the meeting ----------
/** Kinds whose summary leaves things out on purpose (health, family, what a candidate is like). The call memory has no such limit, so its free text stays off the page. */
const SUMMARY_ONLY: readonly MemoryKind[] = ["hiring", "one2one"];

/** The whole meeting on one page. `notes`: with the user's own notes (default yes). Throws ExportError when there is neither a summary nor a call memory. */
export function summaryPage(callDir: string, o: { notes?: boolean } = {}): string {
  const x = buildExport(callDir);
  const lang = x.lang;
  const t = L[lang];
  const mem = withArchive(loadMemory(callDir).mem);
  const tr = readTranscript(callDir);
  const f = callFacts(callDir, lang, x.startedAt ? Date.parse(x.startedAt) : tr.lines.find((l) => Number.isFinite(l.t))?.t);
  const free = !SUMMARY_ONLY.includes(x.kind);
  const byAi = x.source === "summary" && !x.fromNotes;

  const me = myName(lang);
  const nameOf = (who: string): string => {
    if (isMeLabel(who) || /^(me|i|אני)$/i.test(who)) return me;
    if (/^(client|לקוח)$/i.test(who)) return t.client;
    if (/^(them|הצד השני)$/i.test(who)) return t.them;
    const n = /^speaker (\d{1,2})$/i.exec(who);
    return n ? t.speaker.replace("{n}", n[1]!) : who;
  };
  // the named voices of the transcript, then the people the call memory knows
  const people = new Map<string, string>([[me, me]]);
  for (const l of tr.lines) if (l.kind === "said" && l.name) people.set(l.name, l.name);
  for (const p of mem.roster) if (p.side === "them" && p.name.trim() && !isMeLabel(p.name)) people.set(p.name, p.role ? `${p.name} (${p.role})` : p.name);

  const section = (title: string, html: string) => (html ? `<section>\n<h2>${esc(title)}</h2>\n${html}\n</section>` : "");
  const list = (items: string[]) => (items.length ? `<ul>\n${items.join("\n")}\n</ul>` : "");
  const plain = (items: string[]) => list(items.map((i) => block("li", i)));
  const tag = (s: string) => ` <span class="tag">(${esc(s)})</span>`;
  const by = (who: string | undefined, text: string) => (who && nameOf(who) !== me ? `${nameOf(who)}: ${text}` : text);

  const h = modeSummaryShape(x.kind).heading;
  const steps = x.nextSteps.map(
    (n) =>
      `<li><b><bdi>${esc(nameOf(n.who))}</bdi></b><div>${block("p", n.what)}${n.when ? `<p class="when"><bdi>${textHtml(n.when)}</bdi></p>` : ""}</div></li>`,
  );
  const topics = mem.topic.history.filter((p) => p.label.trim());
  const lost = tr.lines.reduce((ms, l) => ms + (l.kind === "gap" ? Math.max(0, l.to - l.from) : 0), 0);

  const body = [
    byAi ? "" : `<p class="note">${esc(t.fromNotes)}</p>`,
    lost ? `<p class="note">${esc(t.missing.replace("{t}", clockOf(lost)))}</p>` : "",
    x.topic ? section(t.about, `<p class="lead"${dir(x.topic)}>${textHtml(x.topic)}</p>`) : "",
    section(h.summary[lang], plain(x.summary)),
    section(h.decisions[lang], plain(x.decisions)),
    section(h.nextSteps[lang], steps.length ? `<ul class="steps">\n${steps.join("\n")}\n</ul>` : ""),
    section(h.openQuestions[lang], plain(x.openQuestions)),
    // without an AI summary the text of the memory is already the summary above
    byAi && free && mem.summary.trim() ? section(t.more, block("p", mem.summary)) : "",
    free ? section(t.facts, plain(mem.facts.filter((i) => i.src === "call").map((i) => by(i.who, i.text)))) : "",
    free ? section(t.numbers, plain(mem.numbers.map((i) => `${i.what}: ${i.value}`))) : "",
    free ? section(t.concerns, list(mem.objections.map((i) => block("li", by(i.who, i.text), i.handled ? tag(t.handled) : "")))) : "",
    topics.length > 1
      ? section(
          t.topics,
          `<ul class="topics">\n${topics.map((p) => `<li><span class="n">${clockOf(p.from - f.start)}</span>${block("span", p.label)}</li>`).join("\n")}\n</ul>`,
        )
      : "",
    byAi ? `<p class="note">${esc(t.ai)}</p>` : "",
  ];

  if (o.notes !== false) {
    const typed = readRows(callDir, "events.jsonl").flatMap((e) => (e.type === "context.note" && typeof e.note === "string" && e.note.trim() ? [e.note] : []));
    const part = (title: string, html: string) => (html ? `<h3>${esc(title)}</h3>\n${html}` : "");
    const mine = [
      part(t.typed, plain(typed)),
      part(t.added, plain(mem.facts.filter((i) => i.src === "user").map((i) => i.text))),
      part(t.cover, list(mem.mustCover.map((i) => block("li", i.text, tag(i.done ? t.covered : t.notCovered))))),
    ].filter(Boolean);
    if (mine.length) body.push(`<section class="mine">\n<h2>${esc(t.mine)}</h2>\n<p class="note">${esc(t.mineNote)}</p>\n${mine.join("\n")}\n</section>`);
  }
  return page({ kind: t.summary, title: f.title, lang, meta: f.meta, people: [...people.values()] }, body);
}
