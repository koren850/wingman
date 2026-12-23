// A language pack: everything the question detector and the guards need to know about one spoken language.
// Adding a language = one file here that satisfies this type, plus one line in lang/index.ts. The type has no optional
// fields, so a language cannot compile without its guard patterns (price, date, promise, salary). lang.test.ts also
// checks that the guard families are not empty.

export type GuardPatterns = {
  /** Any money figure or price statement. A hit blocks the AI text. */
  price: RegExp[];
  /** Any date, deadline or clock time. */
  date: RegExp[];
  /** First-person promises and unhedged certainty. */
  promise: RegExp[];
  /** Practice mode: a word that marks a salary talk (a figure next to it is blocked). */
  salaryWords: RegExp;
  /** Practice mode: salary figures that need no salary word ("25k", "thirty thousand"). */
  salaryFigure: RegExp[];
};

/** Words that tell what a price or a date is about, and whether it still counts (grounding.ts). */
export type ClaimWords = {
  /** Words that are never the subject: function words, and words for "price" or "correction". */
  stop: ReadonlySet<string>;
  /** The unit of a price. The keys are shared by all languages: hour, day, week, month, year, once. */
  units: Readonly<Record<string, RegExp>>;
  /** Before a figure: it is denied, old or replaced ("do not offer the old price of"). */
  withdrawnBefore: RegExp;
  /** After a figure: it does not count any more ("is no longer valid"). */
  withdrawnAfter: RegExp;
  /** Not decided yet. */
  open: RegExp;
  /** Marks the newest statement ("correction", "now"). */
  current: RegExp;
  /** Where one sentence goes on to the next thing. */
  joins: RegExp;
  /** Words inside a name ("hosting for Acme"): they join it. Every other filler word ends the name. */
  link: ReadonlySet<string>;
  /** Words that tell two things apart from nothing ("plan", "package"): never a reason to say it is another client or tier. */
  generic: ReadonlySet<string>;
  /** Things that happen around the subject ("delivery planning call" is not the delivery). */
  events: RegExp;
  /** Right before a figure: it is a lowest or a highest price, not the price. */
  atLeast: RegExp;
  atMost: RegExp;
  /** Right before a number that is only taken as given ("for 60 people"). */
  given: RegExp;
  /** Says that something is included, covered or free. */
  covered: RegExp;
  /** The question asks for that ("is it free?", "is it included?"). */
  asksCovered: RegExp;
  /** Before such a claim: the line asks or checks, it does not claim. */
  unsure: RegExp;
  /** Words of such a claim that do not name its subject. */
  notSubject: ReadonlySet<string>;
  /** Units of time: "2 minutes" says nothing about another number of minutes. */
  time: RegExp;
  /** Number words, two to ten. */
  digits: Readonly<Record<string, string>>;
};

export type Language = {
  id: "he" | "en";
  /** Number words as a regex alternation ("one|two|..."), used inside the language's own patterns. */
  numberWords: string;

  // ---- question detector ----
  /** Question openers (Hebrew: "מה", "איך"; English: wh-words). */
  questionHeads: readonly string[];
  /** Multi-word cues that make an utterance a question. */
  questionPhrases: readonly string[];
  /** Requests that are questions in practice ("תסביר", "send me", "explain"). */
  requestCues: readonly string[];
  /** Greetings and statements that look like questions ("מה נשמע"). */
  notQuestionOpeners: readonly string[];
  /** Acknowledgements and hesitations, never answered. */
  fillers: readonly string[];
  fillerPatterns: readonly RegExp[];
  /** "Give me a second": asking for time, removed before the filler check (global regexes). */
  timeAskPatterns: readonly RegExp[];
  /** "Send me ..." phrases and the message-like things that turn them into a task, not a question. */
  sendPhrases: readonly string[];
  sendThings: readonly string[];
  sendStopWords: readonly string[];
  /** "We want / we are considering": a statement of need. */
  intentWords: readonly string[];
  intentPatterns: readonly RegExp[];
  interjections: readonly string[];
  /** "Right?" / "sure?" words that make a question only at the edges. */
  confirmWords: readonly string[];

  // ---- guards ----
  guards: GuardPatterns;
  claims: ClaimWords;
};
