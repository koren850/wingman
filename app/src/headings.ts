// Which lines of the user's notes stand above a line: "Client: Globex", "# Globex", "Globex:" or a short line over a list. The line itself often does not repeat
// the name, so without this a price of one client looks like a price for everyone. Text only, one pass, no meaning is judged here (grounding.ts does that).
import { LANGUAGES } from "./lang/index.ts";

/** Between two sources of the user's material (a file, a note, a prepared card): a heading of one never stands above a line of the next. */
export const SOURCE_BREAK = "\u001e";

/** A line that says who the user is: a heading with this name is never another client. Written by the engine, from the profile. */
export const OWN_NAME = "\u001f";

export type Head = {
  text: string;
  /** "client" for a label, "##" for a Markdown heading, "" for a title: a line with a colon at its end, or a short line. */
  kind: string;
  /** All headings of the same kind in the same place, this one too: "# Globex", "# Acme". */
  siblings: Set<string>;
  /** A title over a list ends with the list. */
  list?: boolean;
  /** What it says of the lines below it ("Old prices", "Not included") still holds. A title without a list says it only up to the next empty line. */
  live: boolean;
  /** A title with indented lines below it ends with them. */
  indent?: number;
};

const LABELS = LANGUAGES.map((l) => l.claims.label);
const MINE = LANGUAGES.map((l) => l.claims.mineHead);
const QUESTION = LANGUAGES.map((l) => l.claims.questionLine);
const BULLET = /^\s*(?:[-*•–]|\p{Nd}{1,2}[.)])\s+/u;
const MAX_TITLE_WORDS = 6;
const MAX_SHORT_WORDS = 3;
const indentOf = (line: string) => line.length - line.trimStart().length;
const wordCount = (s: string) => s.split(/\s+/).length;

/** "Client: Globex, since May" -> client, Globex. A label with a figure ("Project: $5000") names nobody. */
function labelOf(text: string): { key: string; value: string } | undefined {
  const m = /^([^:=–—]{2,30}?)(?:\s*[:=]\s*|\s+[-–—]\s+)([^.,;(]+)/u.exec(text);
  if (!m || !LABELS.some((r) => r.test(m[1]!)) || /[\p{Sc}%]|(?<!\p{L})\p{Nd}+(?!\p{L})/u.test(m[2]!)) return undefined;
  return { key: m[1]!.toLowerCase(), value: m[2]!.trim() };
}

const plainWords = (s: string) => ` ${(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
/** The headings in `text` that name the user: the whole heading stands in one of `names` (the user's name, or a sentence about the business). */
export function ownHeadings(text: string, names: readonly string[]): string[] {
  const own = names.map(plainWords);
  const heads = new Set(headsOf(text.split("\n")).flatMap((list) => list.map((h) => h.text)));
  return [...heads].filter((h) => plainWords(h).trim() && own.some((o) => o.includes(plainWords(h))));
}

/** For each line, the headings above it, the outermost first. A label also stands over the rest of its own line. */
export function headsOf(lines: readonly string[]): Head[][] {
  let stack: Head[] = [];
  let families = new Map<string, Set<string>>();
  let top = new Map<Head, Map<string, Set<string>>>();
  const push = (h: Omit<Head, "siblings" | "live">) => {
    const parent = stack.at(-1);
    const family = parent ? (top.get(parent) ?? top.set(parent, new Map()).get(parent)!) : families;
    const siblings = family.get(h.kind) ?? new Set<string>();
    family.set(h.kind, siblings.add(h.text));
    stack.push({ ...h, siblings, live: true });
  };
  let afterBlank = true;
  let afterHead = false;
  /** Ends the first heading that `ends` picks, and all inside it. */
  const cut = (ends: (h: Head) => boolean) => {
    const i = stack.findIndex(ends);
    if (i >= 0) stack = stack.slice(0, i);
    return i >= 0;
  };
  return lines.map((line, i) => {
    if (line === SOURCE_BREAK) {
      stack = [];
      families = new Map();
      top = new Map();
      afterBlank = true;
      afterHead = false;
      return [];
    }
    if (!line.trim()) {
      afterBlank = true;
      if (!afterHead) stack = stack.map((h) => (h.kind === "" && !h.list ? { ...h, live: false } : h)).filter((h) => h.kind !== "q");
      return [];
    }
    const indent = indentOf(line);
    const bullet = BULLET.test(line);
    const text = line
      .replace(BULLET, "")
      .replace(/[*_`]+/g, "")
      .trim();
    const next = (lines[i + 1]?.trim() ? lines[i + 1] : lines[i + 2]) ?? ""; // an empty line may stand between a heading and its text
    const over = { list: !bullet && BULLET.test(next), indented: !!next.trim() && indentOf(next) > indent };
    cut((h) => h.indent !== undefined && indent <= h.indent);
    const listEnded = !bullet && cut((h) => !!h.list);

    // "Q: How much is hosting?" stands above its answer
    const question = QUESTION.find((r) => r.test(text));
    if (question) {
      cut((h) => h.kind === "q");
      push({ kind: "q", text: text.replace(question, "") });
      afterHead = true;
      afterBlank = false;
      return stack.slice(0, -1);
    }
    const md = /^\s*(#{1,6})\s+(.+)$/.exec(line);
    const label = md ? undefined : labelOf(text);
    const colon = !md && !label && /:$/.test(text) && !/\p{Nd}/u.test(text) && wordCount(text) <= MAX_TITLE_WORDS;
    const short =
      !md &&
      !label &&
      !colon &&
      !/[\p{Nd}\p{Sc}.,;:!?]/u.test(text) &&
      wordCount(text) <= MAX_SHORT_WORDS &&
      !!next.trim() &&
      next !== SOURCE_BREAK &&
      (over.list || over.indented || (!bullet && afterBlank));
    if (md) {
      cut((h) => h.kind === "" || (h.kind[0] === "#" && h.kind.length >= md[1]!.length));
      push({ kind: md[1]!, text: md[2]!.replace(/[\s#]+$/, "") });
    } else if (label) {
      cut((h) => h.kind === label.key);
      push({ kind: label.key, text: label.value });
    } else if (colon || short) {
      // Right under another heading, or after a list with its own title, it is a part of what stands above. Else it takes the place of the last title,
      // and after an empty line the place of all of them.
      if (afterBlank && !afterHead && MINE.some((r) => r.test(text))) stack = [];
      else if (!afterHead && !(listEnded && over.list)) {
        const last = stack.findLastIndex((h) => h.kind === "" && h.indent === undefined);
        if (afterBlank) cut((h) => h.kind === "" && h.indent === undefined);
        else if (last >= 0) stack = stack.slice(0, last);
      }
      push({ kind: "", text: text.replace(/:$/, ""), ...(over.indented ? { indent } : over.list ? { list: true } : {}) });
    }
    const isHead = !!md || !!label || colon || short;
    afterHead = isHead;
    afterBlank = false;
    // a heading does not stand above itself, but a label does: "Client: Globex. Hosting is $500."
    return isHead && !label ? stack.slice(0, -1) : [...stack];
  });
}
