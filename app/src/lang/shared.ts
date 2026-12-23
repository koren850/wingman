// Guard pieces that belong to no single language: digits, symbols, version words and technical nouns.
// guards.ts uses them next to the per-language patterns in he.ts and en.ts.

export const CURRENCY_CODES = "nis|ils|usd|eur|gbp|dollars?|shekels?|euros?|pounds?|quid|bucks";
/** Technical nouns after a figure ("30 thousand requests"): not a salary. */
export const TECH_NOUN =
  "(?:requests?|users?|tokens?|rows?|records?|lines?|sites?|pages?|documents?|messages?|calls?|tasks?|files?|events?|customers?|visitors?|items?|products?|דפים|משתמשים|בקשות|שורות|אתרים|מסמכים|הודעות|קבצים|לקוחות|מוצרים)";
// A dotted "12.5" is a date unless a whole tool or version word (or a glued "v", as in "TLSv1.3") comes right before it ("python 3.12", "node 20.5") ...
const VERSIONED_THINGS =
  "version|ver|python|node|ios|android|chrome|php|java|windows|macos|react|vue|angular|wordpress|wp|tls|ssl|http|https|ipv|tcp|udp|usb|ssh|oauth|openssl|nginx|apache|mysql|mariadb|postgres|postgresql|docker|laravel|django|rails|ruby|rust|go|typescript|es|css|html|bootstrap|jquery|wpa|bluetooth|wifi|wi-fi|redis|memcached|elasticsearch|mongo|mongodb|sqlite|kafka|kubernetes|k8s|helm|terraform|ansible|ubuntu|debian|centos|alpine|linux|git|npm|pnpm|yarn|webpack|vite|tailwind|svelte|next|nuxt|cuda";
// ... or a unit or technical noun comes right after it ("4.5 years", "2.0 api", "3.5 שעות").
const MEASURE_AFTER =
  "years?|months?|hours?|weeks?|days?|x|%|k\\b|gb|mb|seconds?|handshakes?|protocol|spec|release|update|patch|build|api|sdk|runtime|compiler|kernel|שנ|חודש|שעות|ימים|אחוז";
const DOTTED_DAY_MONTH = new RegExp(
  `(?<!(?:(?<![a-z\\d])(?:${VERSIONED_THINGS})|v)\\s?)(?<![\\d.,])(?:0?[1-9]|[12]\\d|3[01])\\.(?:0?[1-9]|1[0-2])(?![\\d.,])(?!\\s?(?:${MEASURE_AFTER}))`,
  "i",
);

/** ISO currency codes, matched in capitals only ("CAD" is money, "a cad drawing" is not). */
export const ISO_CODES = "AED|AUD|BRL|CAD|CHF|CNY|CZK|DKK|EUR|GBP|HKD|HUF|ILS|INR|JPY|KRW|MXN|NOK|NZD|PLN|RUB|SAR|SEK|SGD|USD|ZAR";

/** The other ways to write a currency that has a sign of its own. Only names of that one currency: "pounds" is also a weight, "CAD" is not "$". */
export const CURRENCY_NAMES: [sign: string, names: string][] = [
  ["₪", "ש\"ח|ש״ח|ש''ח|שח|שקלים|שקל|nis|ils|shekels?"],
  ["$", "דולרים|דולר|usd|dollars?|bucks"],
  ["€", "יורו|אירו|eur|euros?"],
  ["£", "gbp"],
];

/** Thousands, millions and billions after an amount: "$18K", "$1.5 million", "5 אלף ₪". */
export const SCALES: [factor: number, names: string][] = [
  [1e3, "k|thousand|אלף"],
  [1e6, "m|mn|million|מיליון"],
  [1e9, "b|bn|billion|מיליארד"],
];

/** The percent sign in words. */
export const PERCENT_NAMES = "אחוזים|אחוז|percent|per cent";

/** Price patterns with no language of their own (currency symbols, amounts with a currency word). */
export const SHARED_PRICE: RegExp[] = [
  /\p{Sc}\s?\p{Nd}/u,
  /\p{Nd}\s?\p{Sc}/u,
  new RegExp(`(?<![\\p{L}])(?:${ISO_CODES})\\s?\\p{Nd}`, "u"),
  new RegExp(`\\p{Nd}\\s?(?:${ISO_CODES})(?![\\p{L}])`, "u"),
  new RegExp(`\\d[\\d,.]*\\s?(₪|ש"?ח|ש''ח|שקל|שקלים|דולר|יורו|${CURRENCY_CODES})(?![\\p{L}])`, "iu"),
];

/** A dash of any kind: people and programs write all of them in a date. */
const DASH = "[-\u2010-\u2013]";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH = "(?:0?[1-9]|1[0-2])";
/** Not inside a longer number, a phone number or a code ("INV-2027-04-20"). The Hebrew "on-" may stand right before it. */
const dashed = (body: string) => new RegExp(`(?<![\\d.,/]|\\d${DASH}|[a-z]${DASH}?)(?:${body})(?!\\d|${DASH}\\d)`, "i");

/** Date patterns made of digits only: 5/11, 12.5.2026, "12.5" (unless a version), clock times. */
export const SHARED_DATE: RegExp[] = [
  // numeric dates: 5/11, 5/11/26, 12.5.2026, and a two-part dotted "12.5" unless it is a version or a measure ("version 2.0", "4.5 years")
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/,
  /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/,
  DOTTED_DAY_MONTH,
  /(?<![\d:.])\d{1,2}:\d{2}(?![\d:])/,
  // with dashes: 2027-04-20, 20-04-2027, 20-04-27. Without a year only when one part has a leading zero (15-02): "10-12 days" and "2-3 users" are ranges
  dashed(`20\\d\\d${DASH}${MONTH}${DASH}${DAY}`),
  dashed(`(?:${DAY}${DASH}${MONTH}|${MONTH}${DASH}${DAY})${DASH}(?:20)?[2-4]\\d`),
  dashed(`${DAY}${DASH}0[1-9]|0[1-9]${DASH}${DAY}`),
];

/** Tools, clouds and skills an interview answer must not claim unless the user's own profile, cards or plan name them. Names are not translated. */
export const CLAIMABLE = [
  "OpenAI",
  "GPT",
  "ChatGPT",
  "Gemini",
  "Llama",
  "Mistral",
  "LangChain",
  "LlamaIndex",
  "Pinecone",
  "Weaviate",
  "Chroma",
  "pgvector",
  "AWS",
  "GCP",
  "Google Cloud",
  "Azure",
  "Kubernetes",
  "K8s",
  "Terraform",
  "Kafka",
  "Spark",
  "Airflow",
  "fine-tuning",
  "fine-tune",
  "Java",
  "C#",
  ".NET",
  "Go",
  "Golang",
  "Rust",
  "Angular",
  "Vue",
  "Django",
  "FastAPI",
  "Flask",
  "Spring",
  "PyTorch",
  "TensorFlow",
  "Snowflake",
  "Databricks",
];
