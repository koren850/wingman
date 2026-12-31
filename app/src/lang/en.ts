// English: the word lists and patterns the question detector (detector.ts) and the guards (guards.ts) read.
// Changing a list here changes behaviour. Run `pnpm eval` and the detector and guard tests after any edit.
// An empty list means this language has no entry today (the Hebrew-only detector rules have no English twin).
import type { Language } from "./types.ts";
import { TECH_NOUN } from "./shared.ts";

const NUMBER_WORDS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|a few|a couple of|several|a";

const PRICE = [
  // currency code before the number: "USD 500", "GBP 200", "NIS 1200"
  /\b(?:nis|ils|usd|eur|gbp)\s?\d/i,
  // k / K / 1.2K / grand / spelled-out thousands, with or without a currency: "5K a month", "5 grand", "35 thousand", "thirty five thousand"
  /\d[\d,.]*\s?k\b(?!\s?(?:requests|users|tokens|rows|records|lines))/i,
  /\d[\d,.]*\s?(?:grand|thousand)\b/i,
  new RegExp(`\\b(?:${NUMBER_WORDS})(?:[- ](?:${NUMBER_WORDS}))?\\s+(?:thousand|grand\\b(?!\\s+(?:opening|total|tour|piano|slam|plan|scheme|prize)))\\b`, "i"),
  /\b(?:a|one) thousand\b/i,
  /\b(?:a|one|two|three|four|five|ten|twenty|fifty|few|couple of|several) grand\b(?!\s+(?:opening|total|tour|piano|slam|plan|scheme|prize))/i,
  // "we charge a flat 300", "quoted 1200" (a bare figure after a charging word)
  /\b(?:charge|charging|charged|flat|quote|quoted|billed?|billing)\s+(?:you\s+|a\s+|an\s+|of\s+|at\s+|is\s+|fee\s+|rate\s+|flat\s+)*\d{3,}/i,
  /\b(for free|free of charge|at no (extra )?(cost|charge)|no charge|discount)\b/i,
  /\b(it'?s|that'?s|that will be|it will be|it'?ll be|will be|would be)\s+(totally |completely |absolutely |entirely )?free\b|\bcomplimentary\b|\b(no|zero) (extra )?(cost|fee|fees)\b|\bon the house\b/i,
  // English number words before a currency: "five hundred shekels", "two thousand dollars"
  /\b(hundred|thousand|million|(?:ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|one|two|three|four|five|six|seven|eight|nine)(?:[- ]\w+)?)\s+(?:\w+\s+){0,2}(shekels?|nis|dollars?|euros?|bucks|usd|eur)\b/i,
  /\b(costs?|prices?|priced|charge[sd]?|fees?|rates?)\s+(of\s+|at\s+|is\s+|are\s+|about\s+|around\s+)?(\d|a hundred|hundreds?|thousands?)/i,
  // other money nouns followed by a figure: "a monthly retainer of 800", "a deposit of 1,500", "the budget is 20000" (3+ digits, not a measure)
  /\b(?:retainers?|deposits?|budgets?|quotes?|quoted|estimates?|invoices?|subscriptions?|instal?lments?|surcharges?|markups?)\s+(?:of\s+|at\s+|is\s+|are\s+|for\s+|about\s+|around\s+|roughly\s+)?\d[\d,.]{2,}(?![\d,.])(?!\s?(?:ms|seconds?|mb|gb|kb|requests?|users?|rows?|lines?|records?))/i,
  // spoken digits: "five fifty" (5.50), "nine ninety" (9.90): a unit word followed by a tens word, not a hyphenated compound ("three thirty-minute slots")
  /\b(?:one|two|three|four|five|six|seven|eight|nine)\s+(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b(?![- ]?(?:one|two|three|four|five|six|seven|eight|nine)\b)(?!-)/i,
  // percentage discounts and zero-price statements: "ten percent off", "20% off", "we charge nothing"
  new RegExp(`\\b(?:\\d+|(?:${NUMBER_WORDS}))\\s?(?:%|percent|per cent)\\s+(?:off|discount|cheaper|less|reduction|rebate)\\b`, "i"),
  /\b(?:charge|charging|charged|bill|billing)\s+(?:you\s+)?(?:nothing|zero)\b/i,
];
const DATE = [
  /\b(tomorrow|by (monday|tuesday|wednesday|thursday|friday)|next week|within \d+ (hours|days))\b/i,
  /\bin\s+(?:\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|a few|a couple of|a couple|several|\w+teen)\s+(?:more\s+)?(minutes?|hours?|days?|weeks?|months?|years?)\b/i,
  /\b(?:next|this coming|coming)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|year|weekend)\b/i,
  /\bon\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/i,
  /\b(?:at|by|before|after)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b\d{1,2}:\d{2}\b/i,
  // English month names and abbreviations, with or without a day ("Nov 12", "March 5th", "in November"). "may" only with a day or a preposition.
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch(?!\s+(?:of|on|to|into|through|forward)\b))?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?!-)/i,
  // the month with its day and year is one date, so it can be compared with the notes. "10 may" is not read: "all 10 may need an update"
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?\b(?:,?\s+20\d\d\b)?/i,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:,?\s+20\d\d\b)?/i,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?may,?\s+20\d\d\b/i, // with a year it is the month
  /\bmay\s+\d{1,2}\b|\b(?:in|of|by|until|till|since|from|early|late|mid|end of|beginning of)\s+may\b/i,
  /\b\d{1,2}(?:st|nd|rd|th)\b/i,
  // "on 12.3." at the end of a sentence: the shared pattern does not read a day before a full stop, because "4.5." can be any number
  /(?<=\b(?:on|until|till)\s)(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])(?=[.,](?!\d))/i,
  // weekdays, any use ("this Thursday", "see you Thursday"), quarters, vague deadlines
  /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/i,
  /\bQ[1-4]\b|\b(?:asap|a\.s\.a\.p|fortnight|(?:later|by|until|before|sometime|earlier) today)\b/i,
  /\b(?:this|next|by|end of the|by the end of the)\s+(?:week|month|quarter|year)\b/i,
  /\bwithin\s+(?:\S+\s+){0,3}?(?:minutes?|hours?|days?|weeks?|months?|years?)\b/i,
  /\bin\s+(?:the\s+)?(?:next|coming|following)\s+(?:\w+\s+)?(?:minutes?|hours?|days?|weeks?|months?|years?)\b/i,
  /\bin\s+(?:\w+[- ])?(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|\w+teen)\s+(?:minutes?|hours?|days?|weeks?|months?)\b/i,
  /\b(?:eod|eow|end of (?:the )?(?:day|week|month|quarter)|tonight|this (?:evening|afternoon|weekend))\b/i,
];
const PROMISE = [
  /\b(?:i|we)(?:'ll| will|'d| would| can| do)?\s+(?:(?!(?:cannot|can't|can’t|don't|do not|won't|never)\b)\w+\s)?(?:guarantee|promise|assure)\b/i,
  /\b(?:fully |100% |totally )?guaranteed\b(?! to be)/i,
  /\b(?:100\s?%|no risk|zero risk|risk[- ]free|without (?:any )?risk|no chance (?:of|that))\b/i,
  // Unhedged certainty about the future is a soft promise: "I am sure it will work", "we're certain this will be fine". A hedge ("pretty sure",
  // "not sure", "I think") is not in the list on purpose: only sure / certain / positive / confident, optionally with an intensifier.
  /\b(?:i(?:'m|’m| am)|we(?:'re|’re| are))\s+(?:absolutely |completely |totally |100% |entirely |dead )?(?:sure|certain|positive|confident)\s+(?:that\s+)?(?:it|this|that|we|everything|things|the \w+|your \w+)\s*(?:'ll|’ll|will|'d|would|is going to|are going to|won't|will not)\b/i,
  // More forms (English + Hebrew). Hedges ("can't promise", "I can't guarantee", "לא מבטיח") stay allowed.
  /(?<!n['’]t\s)(?<!\b(?:not|never|cannot|no|a|an|the|money-back)\s)\b(?:promise[sd]?|guarantee[sd]?)\b/i,
  /\bmy word\b|\bconsider it done\b|\bcount on (?:us|me|it)\b|\brest assured\b|\b(?:i|we)\s+swear\b/i,
  /\b(?:i|we)(?:'ll|'d| will| would| can)?\s+(?:definitely |certainly |absolutely |surely |personally )?make sure\b/i,
  /\b(?:i|we)(?:'ll| will)\s+(?:definitely|certainly|absolutely|surely)\b/i,
  /\b(?:we(?:'re| are)|i(?:'m| am)) (?:committed|commit(?:ting)?) to\b|\b(?:i|we) commit to\b/i,
  /\b(?:it|this|that)(?:'ll| will)\s+(?:definitely |certainly |absolutely )?(?:be (?:done|ready|fixed|live|sorted|resolved|finished|delivered)|get done)\b/i,
  /\b(?:i|we)(?:'ll| will)\s+(?:definitely |certainly )?get (?:it|this|that) (?:done|sorted|fixed)\b/i,
  /\bno problem\b[^.?!]{0,30}\b(?:will|'ll|by)\b/i,
];
const SALARY_FIGURE = [
  /\d[\d,.]*\s?k\b(?!\s?(?:requests?|users?|tokens?|rows?|records?|lines?|sites?|pages?|calls?|tasks?|hz|fps))/i,
  new RegExp(`\\b(?:\\d[\\d,.]*|(?:${NUMBER_WORDS})(?:[- ](?:${NUMBER_WORDS}))?)\\s+(?:thousand|grand)\\b(?!\\s+${TECH_NOUN})`, "i"),
  /\b(?:a|one) (?:thousand|grand)\b(?!\s+(?:requests?|users?|tokens?|rows?|records?|lines?|sites?|pages?|calls?|tasks?))/i,
];

/** Common English function words. A short Latin-letter card without any of these is a term or a name, not an English sentence. */
export const ENGLISH_FUNCTION_WORDS: ReadonlySet<string> = new Set(
  "the a an to you your do don't not is are was we it i this that and can will should be ask say tell with for if when but they he she".split(" "),
);

/** English clause grammar used by enQuestion() in detector.ts: auxiliaries, sentence openers, pronouns, tag questions, accent fixes. */
export const EN_SYNTAX = {
  auxiliaries: new Set([
    "is",
    "are",
    "am",
    "was",
    "were",
    "do",
    "does",
    "did",
    "have",
    "has",
    "had",
    "can",
    "could",
    "will",
    "would",
    "shall",
    "should",
    "may",
    "might",
    "must",
    "isn't",
    "aren't",
    "wasn't",
    "weren't",
    "don't",
    "doesn't",
    "didn't",
    "haven't",
    "hasn't",
    "can't",
    "couldn't",
    "won't",
    "wouldn't",
    "shouldn't",
  ]),
  openers: new Set([
    "and",
    "so",
    "but",
    "okay",
    "ok",
    "well",
    "yes",
    "yeah",
    "then",
    "also",
    "um",
    "uh",
    "hmm",
    "like",
    "now",
    "alright",
    "sorry",
    "actually",
    "just",
    "maybe",
    "perhaps",
    "right",
    "oh",
    "hi",
    "hello",
  ]),
  pronouns: new Set(["i", "we", "you", "they", "he", "she", "it"]),
  /** Tag questions without a "?": "We keep the same URLs, right". */
  tag: /,\s*(right|correct|no|yes|yeah|okay|ok|isn't it|aren't they|don't you|doesn't it|won't it|wouldn't it|can you|will you|is that right|is that correct|am I right)\s*$/i,
  /** French-accented English as speech-to-text often writes it ("ze", "zis", "wat"): folded to plain English before matching. */
  accentFixes: [
    [/\bze\b/g, "the"],
    [/\bzis\b/g, "this"],
    [/\bzat\b/g, "that"],
    [/\bzese\b/g, "these"],
    [/\bzose\b/g, "those"],
    [/\bzey\b/g, "they"],
    [/\bzem\b/g, "them"],
    [/\bzere\b/g, "there"],
    [/\bzen\b/g, "then"],
    [/\bwat\b/g, "what"],
    [/\beez\b/g, "is"],
    [/\beet\b/g, "it"],
    [/\bwiz\b/g, "with"],
    [/\bwich\b/g, "which"],
    [/\bzer\b/g, "their"],
  ] as [RegExp, string][],
};

export const en: Language = {
  id: "en",
  numberWords: NUMBER_WORDS,
  // wh-words: they open a question when they start a clause
  questionHeads: ["what", "how", "why", "when", "where", "who", "whom", "whose", "which"],
  // phrases that make an English utterance a question wherever they appear (indirect questions and polite requests)
  questionPhrases: [
    "i was wondering",
    "i am wondering",
    "i'm wondering",
    "i wonder",
    "would like to know",
    "'d like to know",
    "like to understand",
    "want to understand",
    "wanna understand",
    "want to know",
    "wanna know",
    "need to understand",
    "need to know",
    "let me ask",
    "can i ask",
    "could i ask",
    "may i ask",
    "quick question",
    "a question",
    "any idea",
    "any chance",
    "do you know",
    "walk me through",
    "tell me",
    "explain",
    "what about",
    "how about",
    "what if",
    "is it possible",
    "would it be possible",
    "could it be possible",
    "is there",
    "are there",
    "do you think",
    "can you",
    "could you",
    "would you",
    "will you",
    "can we",
    "could we",
    "should we",
    "shall we",
    "is it ok",
    "is it okay",
    "is that ok",
    "is that okay",
    "i'm not sure whether",
    "not sure if",
    "curious",
    "clarify",
    "confirm that",
    "make sure that",
  ],
  requestCues: [
    "i have a question",
    "quick question",
    "i want to know",
    "i would like to know",
    "i need to know",
    "send me",
    "give me a quote",
    "explain",
    "tell me",
    "check",
  ],
  notQuestionOpeners: [],
  fillers: ["ok", "okay", "yes", "yeah", "mm", "um", "uh", "uhm", "erm", "hmm"],
  fillerPatterns: [],
  timeAskPatterns: [],
  sendPhrases: ["send me"],
  sendThings: ["email", "e-mail", "mail", "message", "text", "link", "invite", "reminder", "whatsapp"],
  sendStopWords: ["a", "an", "the"],
  intentWords: [],
  intentPatterns: [],
  interjections: [],
  confirmWords: [],
  guards: {
    price: PRICE,
    date: DATE,
    promise: PROMISE,
    did: /(?<!\b(?:once|after|when|until|before|if|unless|as soon as)\s)\b(?:i|we)(?:['’]ve| have)?\s+(?:just\s+|already\s+)?(?:checked|looked (?:at|into)|verified|fixed|renewed|restored|repaired)\b/iu,
    salaryWords: /(salary|compensation|gross|net pay)/i,
    unknown: /\b(?:(?:do not|don['’]?t) (?:yet )?know|(?:am|are|['’]m|['’]re) not (?:yet )?sure|not known yet)\b/iu,
    asksBack: /^(?:which|who|whose|where)\b/iu,
    period: /\bthis (?:week|month|quarter|year)\b/iu,
    ahead: /\b(?:will|shall|going to|can|could|would|should|must|by|due|deliver\w*|promis\w*|ready)\b|['’](?:ll|d)\b/iu,
    salaryFigure: SALARY_FIGURE,
  },
  claims: {
    stop: new Set(
      "the an is are was were be been being it its this that these those of for to from in on at by with our your my their we you he she they will would can could should do does did has have had not no yes and or but as so if then than about around only just also all any each every per plus up over under more less most very there here what which who when where why how much many now new old again cost costs costing price prices priced pricing fee fees rate rates total amount pay paying paid charge charges run runs correction corrected update updated actually changed previous former longer never offer include includes including included used before sell sells selling sold".split(
        " ",
      ),
    ),
    units: {
      once: /\bone[- ]?(?:time|off)\b|\bonce\b/iu,
      hour: /(?:\b(?:per|an|a|each|every)\s|\/\s?)(?:hour|hr)\b|\bhourly\b/iu,
      day: /(?:\b(?:per|a|each|every)\s|\/\s?)day\b|\bdaily\b/iu,
      week: /(?:\b(?:per|a|each|every)\s|\/\s?)week\b|\bweekly\b/iu,
      month: /(?:\b(?:per|a|each|every)\s|\/\s?)(?:month|mo)\b|\bmonthly\b/iu,
      year: /(?:\b(?:per|a|each|every)\s|\/\s?)(?:year|yr)\b|\b(?:yearly|annual|annually)\b/iu,
    },
    withdrawnBefore:
      /\b(?:not|never|no|don't|doesn't|isn't|won't|was|were|used to|instead of|rather than|previous|former|outdated|expired|cancell?ed)\b(?!\s+(?:includ|count|more than|less than))|\bold\s+(?:\w+\s+){0,2}(?:price|rate|fee|offer|quote|plan)\b/iu,
    withdrawnAfter:
      /\b(?:no longer|not valid|not any ?more|cancell?ed|outdated|expired|withdrawn|is wrong|was wrong|is the old|was the old|last year|before the change)\b/iu,
    open: /\b(?:undecided|tbd|to be decided|not (?:yet )?(?:been )?(?:decided|agreed|final|set|known|confirmed)|pending|unknown|still open)\b/iu,
    current: /\b(?:correction|corrected|updated?|actually|changed to|now|new price)\b/iu,
    joins:
      /(?<!\s)\s+(?:and|but|while)\s+|(?<=\b(?:per|an?|each|every)\s\p{L}{1,12}|\/\s?\p{L}{1,12}|ly)(?<!\s)\s+or\s+(?=(?:for\s+)?\p{Sc}\s?\p{Nd})|(?<!\s)\s+(?=(?:instead of|rather than)\s)/iu,
    link: new Set("the a an of for to with our your my their this that".split(" ")),
    covered:
      /\b(?:included|covered|part of (?:the|our|your) \w+)\b|\bfree\b(?!\s+(?:to|on|from|until|trial)\b)|\b(?:plan|package|price|subscription|service|fee)\s+(?:also\s+)?(?:includes?|covers?|comes with)\b/iu,
    asksCovered: /\b(?:free|includ\w*|cover(?:s|ed)?|charge[ds]?|extra|costs?|pay)\b/iu,
    unsure: /\b(?:confirm|check|verify|ask|whether|if|unsure|not|no|\w+n['’]?t)\b/iu,
    notSubject: new Set("free part included covered cover covers come comes them everything something extra subscription".split(" ")),
    generic: new Set(
      "plan plans package packages service services product products option options website websites site sites client clients customer customers company project thing deal offer price quote monthly yearly annual annually weekly daily standing current starts start starting goes comes begins set full".split(
        " ",
      ),
    ),
    events:
      /^(?:call|calls|meeting|meetings|planning|review|reviews|demo|kickoff|workshop|training|session|proposal|draft|estimate|invoice|interview|discussion|signing|approval|survey|audit)$/iu,
    atLeast: /\b(?:from|starting (?:at|from)|starts? (?:at|from)|at least|as low as|minimum(?: of)?|no less than)\s*$/iu,
    atMost: /\b(?:up to|at most|no more than|maximum(?: of)?|capped at)\s*$/iu,
    given: /\b(?:for|with|if|at|your|those|these|you have|you need|you want)\s+(?:(?:the|your|all|about|around)\s+){0,2}$/iu,
    time: /^(?:second|minute|hour|day|week|month|year|quarter)s?$/iu,
    digits: {
      two: "2",
      three: "3",
      four: "4",
      five: "5",
      six: "6",
      seven: "7",
      eight: "8",
      nine: "9",
      ten: "10",
      eleven: "11",
      twelve: "12",
      thirteen: "13",
      fourteen: "14",
      fifteen: "15",
      sixteen: "16",
      seventeen: "17",
      eighteen: "18",
      nineteen: "19",
      twenty: "20",
      thirty: "30",
      forty: "40",
      fifty: "50",
      sixty: "60",
      seventy: "70",
      eighty: "80",
      ninety: "90",
    },
    spelled: [
      [/\bexcl?\.(?=\s)/giu, "excluding"], // its dot does not end the sentence
      [/\bincl\.(?=\s)/giu, "including"],
      [/\bone(?=\s+(?:second|minute|hour|day|week|month|quarter|year)\b)/giu, "1"],
    ],
    timeUnits: {
      second: /^sec(?:ond)?s?$/iu,
      minute: /^min(?:ute)?s?$/iu,
      hour: /^(?:hour|hr)s?$/iu,
      day: /^days?$/iu,
      week: /^weeks?$/iu,
      month: /^months?$/iu,
      quarter: /^quarters?$/iu,
      year: /^(?:year|yr)s?$/iu,
    },
    howMany: /\bhow many\s+(\p{L}+)/iu,
    months: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].map((m) => new RegExp(`^${m}\\p{L}*$`, "iu")),
    weekdays: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => new RegExp(`^${d}\\p{L}*$`, "iu")),
    dateFiller: /^(?:on|by|in|at|of|the|from|until|till|since|before|after)$/iu,
    changed:
      /\b(?:(?:was|were|is|are|has|have|had|got|been)\s+){0,2}(?:moved|postponed|delayed|rescheduled|pushed(?:\s+back|\s+out)?|shifted|brought forward|changed|raised|increased|reduced|lowered|dropped|(?:went|gone)\s+(?:up|down))\b/iu,
    changedFrom: /\bfrom\s*#\s*to\s*#$/iu,
    changedTo: /^\s*to\s*#$/iu,
    changedToFrom: /\bto\s*#\s*from\s*#$/iu,
    rangeOf: /#\s*to\s*#$|\bbetween\s*#\s*and\s*#$/iu,
    label:
      /^(?:(?:the|our|for)\s+)?(?:client|customer|company|account|project|plan|package|tier|product|service|site|supplier|vendor|prospect|lead)(?:\s+name)?$/iu,
    clientLabel: /^(?:(?:the|our|for)\s+)?(?:client|customer|account|prospect|lead)(?:\s+name)?$/iu,
    companyLabel: /^(?:(?:the|our)\s+)?company(?:\s+name)?$/iu,
    topic: new Set(
      "design redesign logo logos brand brands branding graphic graphics print ui ux web website websites site sites mobile app apps application applications software landing page pages homepage store shop ecommerce development dev programming coding code build maintenance support hosting server servers cloud domain domains email emails ssl security backup backups migration migrations monitoring updates performance speed accessibility testing qa integration integrations api automation ai data analytics reports reporting marketing digital social media seo sem ppc ads advertising campaign campaigns content copy copywriting writing blog translation photography photo photos video videos audio production consulting consultation strategy research training workshop workshops course courses setup installation onboarding implementation management accounting legal insurance shipping delivery cleaning repair repairs construction events catering warranty licences licenses licence license payment payments billing invoicing discounts budget costs timeline schedule milestones deadline deadlines dates deliverables requirements goals goal contacts contact team people meeting call questions risks tasks work labour labor hours retainer retainers extra additional technical creative standard small men women kids".split(
        " ",
      ),
    ),
    section: new Set(
      "pricing list lists note notes summary overview details detail background terms general info information agenda faq scope included includes services products plans basics facts numbers figures proposal quote contract offer our your hourly one-time extras add-ons addons options current final agreed main important remember key spring summer autumn fall winter today frequently asked good tbd todo suggested recommended possible useful common typical general".split(
        " ",
      ),
    ),
    voidHead:
      /^(?:old|previous|former|past|expired|outdated|cancell?ed|rejected|declined|not valid|no longer (?:valid|offered|available)|(?:do not|don['’]t|never) offer)(?!\p{L})/iu,
    openHead: /^(?:open questions?|open points?|open issues?|ideas?|brainstorm(?:ing)?|to (?:be )?(?:discuss(?:ed)?|decided?|confirm(?:ed)?)|tbd|tbc)$/iu,
    mineHead: /^(?:my|our|general|standard)\b/iu,
    ordinaryForm: /(?:s|ing|tion|ment|ity|ness|ed|ant|ent|al|ly|ive|ous|ful|able)$/iu,
    questionLine: /^\s*(?:q|question)\s*[:.)]\s*/iu,
    denies:
      /(?:\b(?:not|never|no longer|instead of|rather than|\w+n['’]t)\b(?!\s+(?:above|below|under|over|more|less))(?:\s+(?!(?:is|are|was|were|costs?|runs?)\b)[\p{L}'’]+){0,5}|\bno)\s*$/iu,
    past: /\b(?:was|were|used to|previously|last year|(?:old|previous|former) (?:price|rate|fee))\b/iu,
    proposes: /\b(?:our|my|the|this) (?:proposal|offer|quote)\b/iu,
    forWhom: /\bfor\s+(\p{Lu}[\p{L}\p{N}]+)|(?<=\p{L}\s)(\p{Lu}[\p{L}\p{N}]+)['’]s\b/gu,
    refusedBefore: /\b(?:cannot|can['’]t|couldn['’]t|unable to|refus(?:e|es|ed) to|declin(?:e|es|ed) to|rejected|declined|ruled out|no way)\b/iu,
    refusedAfter:
      /\b(?:not (?:possible|available|an option|acceptable|on offer|offered)|impossible|unavailable|rejected|declined|refused|ruled out|out of the question|(?:cannot|can['’]t) be (?:offered|done|given))\b/iu,
    estimateLabel: /^expected\s+[^:\n]{1,60}:/iu,
    // "may" is also a month ("by May", "early May"), and a permission ("you may cancel")
    tentative:
      /(?<=\b(?!(?:in|on|by|of|to|from|until|till|since|before|after|and|or|this|next|last|early|mid|late|end|you|party)\b)\p{L}{1,30}\s)may\s+(?=\p{L})(?!be\s+(?:made|paid|used|split|cancell?ed)\b)|^may\s+(?:be|not)\b|\b(?:might|could|maybe|perhaps|possibly|probably|likely|tentative(?:ly)?|hopefully|not sure|unsure|should be|expect(?:ed)? to|expected|propos(?:e|es|ed|ing)|suggest(?:s|ed|ing)?|consider(?:ing)?|thinking (?:of|about)|to be confirmed|tbc|ideas?|open questions?)\b|^proposal\s*:/iu,
    asks: /^(?:(?:so|and|but|or|also)\s+)?(?:(?:can|could|should|shall|may|is|are|do|does|did|will|would)\s+(?:we|i|you|they|he|she|it|there|this|that|the|our|your)|what if|how about|what about|why not)\b/iu,
    free: /\bfree\b/iu,
    ownCost: /\bcosts? (?:us|me)\b|\b(?:internal|purchase|wholesale) (?:cost|price)\b|\bcost price\b/iu,
    maybeOwnCost: /\b(?:our|my) costs?\b|\b(?:we|i) pay\b/iu,
    pronoun: /\b(?:it|them|this|that)\b/iu,
    payer: /(?<![\p{L}\p{N}])(\p{Lu}[\p{L}\p{N}]+)\s+(?:pays|paid|is paying)\b/gu,
    crowd:
      /^(?:everyone|(?:business|agenc|compan|nonprofit|startup|team|school|shop|store|restaurant|freelancer|student|member|partner|user|friend)(?:s|es|ies))$/iu,
    includes: /\b(?:includ(?:e|es|ing)|covers?|comes? with|contains?|free(?=\s+(?!of|for|with|to|on|from|until|trial|and|but|in|as)\p{L}))\b/iu,
    excludes:
      /\b(?:exclud(?:e|es|ing)|(?:not|never|no longer|\w+n['’]t)\s+(?:\w+\s+)?(?:includ(?:e|es|ing)|cover(?:ing)?|come with|contain)|except(?: for)?|other than|without|(?<!\b(?:no|not|without|\w+n['’]t)\s(?:\w+\s)?)extra (?:charge|cost|fee) for)\b/iu,
    excluded:
      /\b(?:excluded|(?:not|never|no longer|\w+n['’]t)\s+(?!only\b|just\b)(?:\w+\s+){0,2}(?:included|covered|free|part of)|(?<!\b(?:no|not|never|without|\w+n['’]t)\s(?:\w+\s)?)(?:costs? extra|is extra|are extra|extra (?:charge|cost|fee)|(?:charged|billed|sold|priced) separately))\b/iu,
    onTop:
      /(?:(?<=(?:\p{Sc}\s?\p{Nd}[\p{Nd}.,]*k?|\p{Nd}\s?\p{Sc})(?:\s*(?:\/|per|an?)\s*\p{L}+)?\s*)(?:\+|plus\b)(?![^.,;()]{0,60}\b(?:free|included)\b)(?=[^.,;()]{0,60}(?:\p{Sc}|\bfees?\b))|(?:\+|\b(?:plus|before|without|net of|not counting|ex(?:cl?)?))(?=\s*(?:vat|gst|(?:sales )?tax(?:es)?)\b))\s*/iu,
    refuses:
      /\b(?:do not|don['’]t|does not|doesn['’]t|never|no longer|cannot|can['’]t)\s+(?:\w+ly\s+)?(?:offer|provide|do|sell|have|give|support|handle)\s+|^\P{L}*(?:(?:sorry|and|but)\s+)?no\s+(?!(?:\S+\s+){0,2}(?:fees?|charges?|costs?|prices?|payments?|limits?|minimum|need|problem|worries|contract|commitment)\b)(?=\p{L}+(?:\s+\p{L}+){0,3}\s*(?:$|[.,(]))/iu,
    refused: /\b(?:is|are)\s+(?:(?:not|never|no longer)\s+(?:available|offered|provided|possible|supported)|unavailable)\b/iu,
    onlyIf:
      /(?<!\b(?:even|as)\s)\bif\b(?!\s+(?:you\s+|they\s+)?(?:need|want|like|needed|necessary|asked|relevant)\b)|\b(?:provided|as long as|on condition)\b|\bonly\s+(?:for|if|on|with|when|in|from|after|above|over)\b|\bonly\s*[.)]?\s*$/iu,
    forAll: /\b(?:every|all|each|any)\b/iu,
    otherwise: /\b(?:otherwise|else)\b/iu,
    elsewhere: /\b(?:their|theirs|they)\b|\b(?:i|we|it)\s+(?:\w+\s+)?covered\b/iu,
  },
};
