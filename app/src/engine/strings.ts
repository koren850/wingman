// Texts of the engine's own cards (failed ask, consent, tips, reminders), in the UI language. The words live in src/htext.ts (EN and HE);
// this file only picks the language. A test (engine-strings.test.ts) keeps Hebrew letters out of the string literals of src/engine/*.ts.
import { ht } from "../htext.ts";
import { UI_LANG } from "./boot.ts";

export const askError = () => ht(UI_LANG, "ask.error");
// `control`: the call runs under the menu-bar app, so the text names a menu item or a key; without it the text names a key of the terminal.
export const consentTitle = () => ht(UI_LANG, "consent.title");
export const consentSayIt = () => ht(UI_LANG, "consent.sayit");
export const consentStop = (control: boolean) => ht(UI_LANG, control ? "consent.stop.ctl" : "consent.stop.tty");
export const consentStart = (control: boolean) => ht(UI_LANG, control ? "consent.start.ctl" : "consent.start.tty");
export const consentStarted = () => ht(UI_LANG, "consent.started");
/** Shown when an answer of the user passes 90 seconds. */
export const longAnswerTip = () => ht(UI_LANG, "tip.long");
/** "This looks like a call with ...": asks the user to confirm the client before the AI gets the details. */
export const proposeClient = (title: string) => ht(UI_LANG, "side.propose", { name: title });
export const proposeClientHow = (control: boolean) => ht(UI_LANG, control ? "side.propose.ctl" : "side.propose.tty");
export const reminderTitle = () => ht(UI_LANG, "side.reminder");
export const reminderMore = (n: number) => ht(UI_LANG, "side.more", { n });
export const speakerName = (n: number | string) => ht(UI_LANG, "flow.speaker", { n });
/** Why the AI rests: "cap" spend cap of this call, "hour" spend cap of the last hour, "down" the model does not answer, "net" no internet. */
export const aiPaused = (why: "cap" | "hour" | "down" | "net") => ht(UI_LANG, "ai.paused", { why: ht(UI_LANG, `ai.paused.${why}`) });
/** The Check card quotes the call, so it follows the language of the call (`lang`), not the language of the app: an English call must not get "You said $1,800 ... " in Hebrew. */
export const checkNumberSay = (said: string, ref: string, lang: "he" | "en" = UI_LANG) => ht(lang, "moment.check", { said, ref });
export const checkNumberWhy = (lang: "he" | "en" = UI_LANG) => ht(lang, "moment.check.why");
// Ask Wingman and Catch me up without a real answer: the AI is offline (the text comes from the notes), the call says nothing about it, or has no text yet.
export const askOffline = () => ht(UI_LANG, "ask.offline");
export const askNoCall = () => ht(UI_LANG, "ask.nocall");
export const askNothing = () => ht(UI_LANG, "ask.nothing");
export const recapEmpty = () => ht(UI_LANG, "recap.empty");
