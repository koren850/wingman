// All languages, in the order the detector and guards walk them (Hebrew first: it keeps the old match order).
import type { Language } from "./types.ts";
import { he } from "./he.ts";
import { en } from "./en.ts";

export type { Language, GuardPatterns, ClaimWords } from "./types.ts";
export { he, en };
export { EN_SYNTAX } from "./en.ts";
export { ISO_CODES, CURRENCY_NAMES, PERCENT_NAMES, SCALES, SHARED_PRICE, SHARED_DATE, TECH_NOUN, CLAIMABLE } from "./shared.ts";
/** Every language Wingman understands. Guards, detector and grounding read all of them at once: a call can mix languages. */
export const LANGUAGES: readonly Language[] = [he, en];
