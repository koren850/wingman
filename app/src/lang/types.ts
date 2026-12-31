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
  /** The user says that they did something ("I checked", "we renewed"). Not "after I check" or "I did not check". */
  did: RegExp;
  /** Practice mode: a word that marks a salary talk (a figure next to it is blocked). */
  salaryWords: RegExp;
  /** The speaker does not know: "I do not know yet who prepares it". No commitment, so a day of the question may be named in it. */
  unknown: RegExp;
  /** A question back that asks for a detail ("Which weeks in August?"). Not "what about Friday?" or "why not Friday?": those offer the day. */
  asksBack: RegExp;
  /** The running period, without a day: "this year". In a sentence about the past it is no deadline. */
  period: RegExp;
  /** The line also speaks about what will happen ("was late, will be done this week"). */
  ahead: RegExp;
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
  /** Number words: two to nineteen as one word, and the tens. "Twenty five" is put together from two of them. */
  digits: Readonly<Record<string, string>>;
  /** Number and unit written in another way ("one month", "יומיים"), and the same with a digit. */
  spelled: readonly (readonly [RegExp, string])[];
  /** The noun of a length of time ("2 months"). The keys are shared by all languages. */
  timeUnits: Readonly<Record<"second" | "minute" | "hour" | "day" | "week" | "month" | "quarter" | "year", RegExp>>;
  /** The question asks for a count: group 1 is the thing counted. */
  howMany: RegExp;

  // ---- dates, read by their parts: "April 20", "20 April 2027" and "2027-04-20" are one day ----
  /** January to December, one pattern each, for one word of a date. */
  months: readonly RegExp[];
  /** Sunday to Saturday, the same. */
  weekdays: readonly RegExp[];
  /** Other words inside a date that change nothing ("the 5th of May"). */
  dateFiller: RegExp;

  // ---- two figures in one sentence. "#" stands for a figure in the patterns below ----
  /** The verb that says a date or a price is another one now ("was moved", "went up"), with its auxiliary. */
  changed: RegExp;
  /** The words around the old and the new figure after such a verb ("from # to #"), and before a new one alone ("to #"). */
  changedFrom: RegExp;
  changedTo: RegExp;
  /** The new figure first ("to # from #"). */
  changedToFrom: RegExp;
  /** The two ends of a range ("# to #", "between # and #"). */
  rangeOf: RegExp;

  // ---- lines that stand above other lines (headings.ts) ----
  /** The left side of "Client: Globex": the right side says whom or what the next lines are about. */
  label: RegExp;
  /** The labels that always name another party ("Client"). */
  clientLabel: RegExp;
  /** The labels for a business, most often the user's own ("Company"). */
  companyLabel: RegExp;
  /** Ordinary services and topics ("Design", "Hosting", "Timeline"): a heading made of these is about a thing, not about a client. */
  topic: ReadonlySet<string>;
  /** Heading words that name a part of the document ("Pricing", "Notes"), never a client or a service. */
  section: ReadonlySet<string>;
  /** A heading over things that do not count: only this ("Rejected"), or this and a word for a price or an offer ("Old prices"). "Old Town" is a name. */
  voidHead: RegExp;
  /** A heading over things that are not decided ("Open questions", "Ideas"): the whole heading. */
  openHead: RegExp;
  /** A heading about everyone, it ends what is under a client ("My rates"). */
  mineHead: RegExp;
  /** The form of an ordinary word ("Objections", "Opening", "Recommended"): never taken for a name. */
  ordinaryForm: RegExp;
  /** A line that asks, in notes made of questions and answers: "Q: ...". */
  questionLine: RegExp;
  /** The name of the one it is for ("for Acme", "Acme's"): group 1 or 2. */
  forWhom: RegExp;

  // ---- what a line to say does with its figure
  /** Right before a figure: the line itself denies it ("it is not $500"). "The setup was $500" states it. */
  denies: RegExp;
  /** The line tells what a price or a date was. */
  past: RegExp;
  /** The line itself says that it is a proposal ("our proposal is $4,000"). */
  proposes: RegExp;

  // ---- the status of a statement: none of these backs a plain yes ----
  /** Before a figure: it is refused ("we cannot offer"). */
  refusedBefore: RegExp;
  /** After a figure: the same ("is not possible"). */
  refusedAfter: RegExp;
  /** Only possible, proposed or expected. */
  tentative: RegExp;
  /** A label that names an estimate ("Expected traffic: 40,000 visits"): its count is what the user expects, not a maybe. */
  estimateLabel: RegExp;
  /** A sentence that opens as a question, also without a question mark. */
  asks: RegExp;

  // ---- our own cost, and who pays ----
  /** What the user pays, never the price: "hosting costs us". */
  ownCost: RegExp;
  /** The same in words that can also mean the price ("our cost") or what others get ("we pay $50 for a referral"): only when the notes give another price for the thing. */
  maybeOwnCost: RegExp;
  /** The only subject of a sentence that goes on about the last one ("we sell it for"). */
  pronoun: RegExp;
  /** Someone who pays a price of their own ("Globex pays"): group 1 is the name. */
  payer: RegExp;
  /** A group of people, not the name of one client ("for Startups"). */
  crowd: RegExp;

  // ---- included or not ----
  /** Says that something is free. */
  free: RegExp;
  /** "The plan includes X": the thing comes after it. */
  includes: RegExp;
  /** "The plan does not include X", "except X": the thing comes after it. */
  excludes: RegExp;
  /** "X is excluded", "X is not included": the thing comes before it. */
  excluded: RegExp;
  /**
   * Comes on top of a price: the thing comes after it. Only a tax ("+ VAT", "before tax"), or a thing with a price or a fee of its own ("+ $10 per extra site").
   * "$99 a month plus unlimited support" is what one gets for the price.
   */
  onTop: RegExp;
  /** The user does not have it or do it ("we do not offer X", "no X"): the thing comes after it. */
  refuses: RegExp;
  /** The same after the thing ("X is not available"). */
  refused: RegExp;
  /** A condition after such a claim ("free if you sign for a year", "for yearly plans only"). */
  onlyIf: RegExp;
  /** It holds for everyone ("included in every plan, only by email"): what comes after it is no condition. */
  forAll: RegExp;
  /** It is included or free only for some ("free for yearly customers, otherwise $200"). */
  otherwise: RegExp;
  /** Such a claim about someone else's offer, or not about an offer at all. */
  elsewhere: RegExp;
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
