// Does the text that answers a question reach the model? Invented notes and questions (data/notes-bench), no model, no network.
//   npx tsx qa/notes-bench.ts            the tune part: change the search against this one
//   npx tsx qa/notes-bench.ts --held     the held part: read it at the end, never tune on it
//   ... --search                         as if every set were too large to send whole (measures the search alone)
//   ... --misses                         list the questions whose answer did not reach the prompt
// Each meeting is asked at two sizes: `near` = its files plus the files of the other meetings of the split in the same language, `far` = the same plus an
// archive of made-up past meetings about the same kinds of things (other clients, other figures), which is what a person who attaches a whole folder does.
// "Reached" is a check of the prompt text. It does not prove that the model uses it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { sharedFiles } from "../src/attachments.ts";
import { buildContext, type RawLine } from "../src/context/build.ts";
import { DEFAULT_BUDGETS, estimateTokens, RETRIEVE, type Budgets } from "../src/context/budget.ts";
import { emptyMemory } from "../src/session/types.ts";

export type Split = "tune" | "held";
type File = { name: string; text: string };
type Question = { kind: string; q: string; answer: string; with?: string; prev: string[] };
type Meeting = { id: string; lang: "en" | "he"; files: File[]; questions: Question[] };
const DIR = join(import.meta.dirname, "..", "data", "notes-bench");

export function loadMeetings(split: Split): Meeting[] {
  return readdirSync(join(DIR, split))
    .sort()
    .map((f) => {
      const y = YAML.parse(readFileSync(join(DIR, split, f), "utf8")) as { lang: "en" | "he"; files: File[]; questions: [string, string, string, object?][] };
      return {
        id: f.replace(/\.yaml$/, ""),
        lang: y.lang,
        files: y.files,
        questions: y.questions.map(([kind, q, answer, o]) => ({ kind, q, answer, prev: [], ...o })),
      };
    });
}

// ---- the archive: past meetings from a few sentence patterns, the same on every run ----
const PARTS = {
  en: {
    client: ["Copperline", "Fenwick Oats", "Sable Yoga", "Marlow Print", "Quill and Co", "Tidewater", "Ostrich Books", "Pepperfield", "Junction 9", "Mossback"],
    who: ["Ada", "Bruno", "Celia", "Dov", "Edie", "Felix", "Greta", "Hugo"],
    line: [
      "{w} asked how much a new site costs. We said {n} dollars, with {k} rounds of changes.",
      "The contract runs until the {k}th of the month and they want {k} more users.",
      "{w} was unhappy about the slow answers. We promised a reply within {k} hours.",
      "They pay {n} a month for care. {w} wants a discount for a longer contract.",
      "The launch moved by {k} weeks because the texts were late.",
      "{w} starts in the new role next month and will work from home {k} days a week.",
      "Backups are kept for {k} days. {w} asked to see a restore.",
      "The budget for the year is {n}. {w} signs anything above {k} percent.",
      "Interview with a candidate: {k} years of experience, asked for {n}.",
      "Delivery was late {k} times this month. {w} talks to the supplier.",
      "Holiday: {w} is away for {k} days. {w} covers the phone.",
      "The booking form fails for some patients on old phones. {w} looks at it.",
      "Training for {k} people at their office, {n} for the day.",
      "{w} wants the data to stay in the country and asked who can read it.",
    ],
    head: "Meeting with {c}",
  },
  he: {
    client: ["נגריית ארז", "מכון לוטוס", "דפוס שלהבת", "חוות צאלים", "גלידת פסגה", "סטודיו מרום", "קפה נמל", "ספרי ירח", "אופני גליל", "מעבדת אלה"],
    who: ["אורי", "ברכה", "גדי", "הילה", "ורד", "זיו", "חן", "טל"],
    line: [
      "{w} שאלה כמה עולה אתר חדש. אמרנו {n} שקלים, עם {k} סבבי תיקונים.",
      "החוזה נגמר בעוד {k} שבועות והם רוצים להוסיף {k} משתמשים.",
      "{w} לא מרוצה מהמענה האיטי. הבטחנו תשובה תוך {k} שעות.",
      "הם משלמים {n} בחודש. {w} מבקש הנחה על חוזה ארוך.",
      "ההשקה נדחתה ב-{k} שבועות כי הטקסטים איחרו.",
      "{w} עובר לתפקיד חדש ויעבוד מהבית {k} ימים בשבוע.",
      "הגיבוי נשמר {k} ימים. {w} רוצה לראות שחזור.",
      "התקציב השנתי הוא {n}. מעל {k} אחוזים צריך אישור של {w}.",
      "ראיון עם מועמד: {k} שנות ניסיון, ביקש {n}.",
      "המשלוחים איחרו {k} פעמים החודש. {w} מדבר עם הספק.",
      "חופשה: {w} לא נמצא {k} ימים.",
      "האירוע היה עם {n} אורחים, והאולם התלונן על הרעש.",
      "הדרכה ל-{k} אנשים אצלם במשרד, {n} ליום.",
      "{w} מבקשת שהנתונים יישארו בארץ ושאלה מי יכול לקרוא אותם.",
    ],
    head: "פגישה עם {c}",
  },
};
export function archive(lang: "en" | "he", tokens: number): File {
  let seed = 11;
  const r = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), (seed >>> 8) % n);
  const P = PARTS[lang];
  const pick = (xs: string[]) => xs[r(xs.length)]!;
  let text = "";
  while (estimateTokens(text) < tokens) {
    const lines = Array.from({ length: 4 + r(4) }, () =>
      pick(P.line)
        .replace(/\{w\}/g, () => pick(P.who))
        .replace(/\{k\}/g, () => String(2 + r(27)))
        .replace(/\{n\}/g, () => String((3 + r(90)) * 100)),
    );
    text += `${P.head.replace("{c}", pick(P.client))}\n${lines.join("\n")}\n\n`;
  }
  return { name: lang === "en" ? "old meetings" : "פגישות קודמות", text };
}

// ---- scoring ----
export type Size = "near" | "far";
export type BenchRole = "moment" | "observer";
export type Row = {
  meeting: string;
  size: Size;
  role: BenchRole;
  kind: string;
  q: string;
  reached: boolean;
  bg: number;
  useful: number;
  cached: number;
  ms: number;
};
const squash = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");

export function runBench(split: Split, o: { searchOnly?: boolean } = {}): Row[] {
  const all = loadMeetings(split);
  const rows: Row[] = [];
  const budgets: Budgets = o.searchOnly
    ? { ...DEFAULT_BUDGETS, moment: { ...DEFAULT_BUDGETS.moment, wholeFiles: 0 }, observer: { ...DEFAULT_BUDGETS.observer, wholeFiles: 0 } }
    : DEFAULT_BUDGETS;
  for (const m of all)
    for (const size of ["near", "far"] as const) {
      const near = [...m.files, ...all.filter((x) => x !== m && x.lang === m.lang).flatMap((x) => x.files)];
      const files = size === "near" ? near : [archive(m.lang, m.lang === "en" ? 9000 : 8000), ...near];
      const shared = sharedFiles(files);
      m.questions.forEach((q, i) => {
        // what was said before: the two questions above it in the file, so the talk was about something else a moment ago
        const before = [m.questions.at(i - 2)!, m.questions.at(i - 1)!].map((x) => x.q);
        const rawLines: RawLine[] = [...before, ...q.prev, q.q].map((text) => ({ side: "them", text }));
        for (const role of ["moment", "observer"] as const) {
          const trigger = role === "moment" ? q.q : [...q.prev, q.q].join(" / ");
          const t0 = performance.now();
          const ctx = buildContext({ role, roleInstructions: "Help.", memory: emptyMemory(0), rawLines, trigger, shared, budgets });
          const ms = performance.now() - t0;
          const inSystem = ctx.system.find((b) => b.name === "files")?.text ?? "";
          const inMessage = /<background_files>\n([\s\S]*)<\/background_files>/.exec(ctx.messages[0]!.content)?.[1] ?? "";
          // a piece starts with its label in brackets; the heading a fact belongs to must be in the same piece
          const pieces = [inMessage, inSystem].flatMap((t) => t.split(/^(?=\[)/m)).map(squash);
          const good = q.answer ? pieces.filter((p) => p.includes(squash(q.answer)) && (!q.with || p.includes(q.with))) : [];
          rows.push({
            meeting: m.id,
            size,
            role,
            kind: q.kind,
            q: q.q,
            reached: good.length > 0,
            bg: estimateTokens(inMessage),
            useful: inSystem ? 0 : estimateTokens(good.join("\n")),
            cached: estimateTokens(inSystem),
            ms,
          });
        }
      });
    }
  return rows;
}

const asks = (r: Row) => r.kind !== "absent" && r.kind !== "smalltalk";
/** `reach`: share of the questions with an answer in the notes whose answer is in the prompt. */
export const reach = (rows: Row[]): number => {
  const xs = rows.filter(asks);
  return xs.length ? xs.filter((r) => r.reached).length / xs.length : 0;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function report(rows: Row[]): string[] {
  const out = ["role      size  reached        tokens sent  unrelated  no-answer: tokens  silent on small talk  cached tokens"];
  for (const role of ["moment", "observer"] as const)
    for (const size of ["near", "far"] as const) {
      const xs = rows.filter((r) => r.role === role && r.size === size);
      const a = xs.filter(asks);
      const absent = xs.filter((r) => r.kind === "absent");
      const small = xs.filter((r) => r.kind === "smalltalk");
      out.push(
        `${role.padEnd(9)} ${size.padEnd(5)} ${String(a.filter((r) => r.reached).length).padStart(3)} of ${a.length} ${(reach(a) * 100).toFixed(0).padStart(3)}%  ` +
          `${mean(a.map((r) => r.bg))
            .toFixed(0)
            .padStart(11)}  ${mean(a.map((r) => r.bg - r.useful))
            .toFixed(0)
            .padStart(9)}  ${mean(absent.map((r) => r.bg))
            .toFixed(0)
            .padStart(17)}  ${small.filter((r) => !r.bg).length} of ${small.length}`.padEnd(75) +
          `  ${mean(xs.map((r) => r.cached)).toFixed(0)}`,
      );
    }
  const kinds = [...new Set(rows.filter(asks).map((r) => r.kind))];
  for (const role of ["moment", "observer"] as const)
    out.push(
      `${role} by kind (far): ` +
        kinds
          .map((k) => {
            const xs = rows.filter((r) => r.role === role && r.kind === k && r.size === "far");
            return `${k} ${xs.filter((r) => r.reached).length}/${xs.length}`;
          })
          .join(", "),
    );
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  out.push(`time to build one prompt: p50 ${ms[Math.floor(ms.length / 2)]!.toFixed(1)} ms, p95 ${ms[Math.floor(ms.length * 0.95)]!.toFixed(1)} ms`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const split: Split = process.argv.includes("--held") ? "held" : "tune";
  const rows = runBench(split, { searchOnly: process.argv.includes("--search") });
  console.log(`${split}, whole files up to ${process.argv.includes("--search") ? 0 : RETRIEVE.wholeCachedTokens} tokens`);
  console.log(report(rows).join("\n"));
  if (process.argv.includes("--misses"))
    for (const r of rows.filter((x) => asks(x) && !x.reached && x.size === "far")) console.log(`  ${r.role} ${r.meeting} [${r.kind}] ${r.q}`);
}
