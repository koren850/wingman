// User-visible status texts of the engine (health bars, ladder, watchdogs) in Hebrew and English.
// The language is ui.language (resolveUiLanguage in settings.ts). Log events and reasons stay English; only what the user reads is translated here.
import platform from "../shared/platform.cjs";
export type UiLang = "he" | "en";
type P = Record<string, string | number>;
type Msg = { he: (p: P) => string; en: (p: P) => string };
const m = (he: string | ((p: P) => string), en: string | ((p: P) => string)): Msg => ({
  he: typeof he === "string" ? () => he : he,
  en: typeof en === "string" ? () => en : en,
});

const M = {
  // ladder bar (describeRung); {why} is the reason list, already in the right language
  "rung.1": m(
    (p) => `ה-AI איטי${p.why}. התשובות ממשיכות; תשובה שמגיעה מאוחר מדי לא תוצג. אם זה נמשך, בדוק חיבור לאינטרנט`,
    (p) => `AI is slow${p.why}. Answers keep coming; an answer that arrives too late is not shown. If it continues, check your internet connection`,
  ),
  "rung.2": m(
    (p) => `עברנו לספק גיבוי${p.why}. אין צורך לעשות כלום; אחרי השיחה בדוק את המפתח בהגדרות`,
    (p) => `Switched to a backup provider${p.why}. Nothing to do now; after the call, check the key in Settings`,
  ),
  "rung.3.user": m(
    "רק כרטיסים מוכנים מראש (בלי AI). להפעלת AI התחל שיחה חדשה בלי הבחירה הזו",
    "Prepared cards only (no AI). To use AI, start a new call without this choice",
  ),
  "rung.3": m(
    (p) => `רק כרטיסים מוכנים מראש: ה-AI לא זמין${p.why}. בדוק חיבור לאינטרנט ומפתח בהגדרות`,
    (p) => `Prepared cards only: AI is not available${p.why}. Check your internet connection and the key in Settings`,
  ),
  "rung.3.cap": m(
    "רק כרטיסים מוכנים מראש: הגעת לתקרת העלות של ה-AI בשיחה הזו. אין מה לבדוק; בשיחה הבאה ה-AI חוזר",
    "Prepared cards only: this call reached its AI budget cap. Nothing to check; the AI is back in your next call",
  ),
  "rung.3.key": m(
    "רק כרטיסים מוכנים מראש: ספק ה-AI דחה את המפתח. בדוק את המפתח בהגדרות",
    "Prepared cards only: the AI provider refused the key. Check the key in Settings",
  ),
  "rung.3.credit": m(
    "רק כרטיסים מוכנים מראש: בחשבון ספק ה-AI נגמר הקרדיט או הגעת לתקרת ההוצאה. בדוק את החשבון אצל הספק",
    "Prepared cards only: the AI provider account is out of credit or at its spending limit. Check the account with the provider",
  ),
  "rung.3.busy": m(
    "רק כרטיסים מוכנים מראש: ספק ה-AI עמוס כרגע. אין מה לעשות; זה חוזר לבד",
    "Prepared cards only: the AI provider is overloaded right now. Nothing to do; it comes back by itself",
  ),
  "rung.4": m(
    (p) => `אין כרטיסים לצד השני${p.why}. תשובות אליך (Ctrl+Opt+A) עדיין פועלות`,
    (p) => `No cards for the other side${p.why}. Answers for you (Ctrl+Opt+A) still work`,
  ),
  "rung.5": m(
    (p) => `Wingman כבוי${p.why}. פתח את חלון Wingman ופתח שיחה חדשה`,
    (p) => `Wingman is off${p.why}. Open the Wingman window and start a new call`,
  ),
  // reasons shown inside the ladder bar (the English key is the log token)
  "why.other side not heard": m("הצד השני לא נשמע", "other side not heard"),
  "why.other side's transcription is down": m("תמלול הצד השני לא עובד", "other side's transcription is down"),
  "why.bank or detector failed": m("הבנק או הזיהוי נכשלו", "bank or detector failed"),
  "why.AI off (--no-ai)": m("AI כבוי (--no-ai)", "AI off (--no-ai)"),
  "why.no LLM provider usable": m("אין ספק AI זמין", "no AI provider usable"),
  "why.LLM budget cap reached": m("הגעת לתקרת העלות של ה-AI", "AI budget cap reached"),
  "why.reflex on fallback model": m("מודל גיבוי", "backup model"),
  "why.STT on fallback provider": m("תמלול אצל ספק גיבוי", "transcription on a backup provider"),
  "why.AI slow": m("AI איטי", "AI slow"),
  "why.AI rate-limited/overloaded": m("עומס או הגבלת קצב אצל ספק ה-AI", "AI rate-limited or overloaded"),
  "why.STT slow": m("תמלול איטי", "transcription slow"),
  // AI errors
  "ai.hard": m(
    (p) => `AI ${p.err}${p.bankOnly ? ". בנק בלבד" : ""}`,
    (p) => `AI ${p.err}${p.bankOnly ? ". Prepared cards only" : ""}`,
  ),
  "ai.silent": m(
    "AI לא עונה: מוצגים רק כרטיסים מוכנים מראש. בדוק חיבור לאינטרנט ומפתח בהגדרות",
    "AI is not answering: only prepared cards are shown. Check your internet connection and the key in Settings",
  ),
  // moment engine: the calm "AI paused" bar and the Check card for a number you said
  "ai.paused": m(
    (p) => `ה-AI בהפסקה (${p.why}). ממשיכים עם כרטיסים מוכנים, חישובים ושורת קנייה בזמן`,
    (p) => `AI paused (${p.why}). Prepared cards, calculations and the buy-time line still work`,
  ),
  "ai.paused.cap": m("תקרת עלות לשיחה, עד סוף השיחה", "call spend cap, until this call ends"),
  "ai.paused.hour": m("תקרת עלות לשעה, חוזר לבד", "hourly spend cap, comes back by itself"),
  "ai.paused.down": m("המודל לא עונה", "the model is not answering"),
  "ai.paused.net": m("אין חיבור לאינטרנט", "no internet"),
  "moment.check": m(
    (p) => `אמרת ${p.said}. ברשימות או בשיחה: ${p.ref}`,
    (p) => `You said ${p.said}. Your notes or the call say: ${p.ref}`,
  ),
  "moment.check.why": m("מספר שלא תואם את מה שנאמר קודם", "A number that does not match what was said before"),
  // watchdogs
  "mic.never": m(
    "המיקרופון לא קולט. בדוק הרשאת מיקרופון בהגדרות ובחירת מיקרופון, ואז הרץ בדיקת מוכנות",
    "The microphone is not picking up sound. Check microphone permission and selection in Settings, then run the readiness check",
  ),
  "mic.long": m("לא שמעתי אותך כמה דקות. אם דיברת, בדוק את המיקרופון", "I have not heard you for a few minutes. If you spoke, check the microphone"),
  "mic.down": m(
    "המיקרופון נפל. מנסה להתחבר מחדש לבד (אם האוזניות נותקו, עובר למיקרופון המק). אם זה נמשך: חבר מיקרופון או בחר אחר בהגדרות",
    "The microphone dropped. Reconnecting by itself (if the headset was unplugged, switching to the Mac microphone). If it continues: plug in a microphone or pick another in Settings",
  ),
  "mic.denied": m(
    "אין הרשאה למיקרופון. אפשר ל-Wingman להשתמש במיקרופון בהגדרות הפרטיות של המערכת (Microphone), ואז התחל שיחה מחדש",
    "Wingman is not allowed to use the microphone. Allow it in the system privacy settings (Microphone), then start the call again",
  ),
  "mic.busy": m(
    "המיקרופון תפוס על ידי תוכנה אחרת. סגור אותה או בחר מיקרופון אחר בהגדרות. מנסה שוב לבד",
    "Another program is using the microphone. Close it or pick another microphone in Settings. Trying again by itself",
  ),
  "sys.denied": m(
    "אין גישה לשמע של המערכת. בדוק שהשמע של המחשב פועל, ואז הרץ בדיקת מוכנות",
    "Wingman cannot capture the computer's sound. Check that sound output works, then run the readiness check",
  ),
  "sys.down": m(
    "לא שומעים את הצד השני. מנסה להתחבר מחדש לבד. אם זה נמשך: בדוק את הרשאת הקלטת המסך/שמע המערכת והרץ בדיקת מוכנות",
    "Cannot hear the other side. Reconnecting by itself. If it continues: check the screen and system audio recording permission and run the readiness check",
  ),
  "tap.dead": m(
    "אין שמע מהצד השני (ערוץ השמע של המערכת לא שולח כלום). התשובות אליך עדיין פועלות. בדוק שהשמע של השיחה מופעל ושהווליום למעלה",
    "No audio from the other side (the system audio channel sends nothing). Answers for you still work. Check that the call audio is on and the volume is up",
  ),
  "sys.silent": m(
    "עוד לא נשמע שום צליל מהמחשב. ייתכן שאין הרשאה להקלטת שמע המערכת: הגדרות המערכת ← פרטיות ואבטחה ← הקלטת שמע המערכת, אפשר את Wingman ופתח אותו מחדש",
    "No sound has come from this computer yet. Permission to record system audio may be off: System Settings → Privacy & Security → System Audio Recording, allow Wingman, then reopen it",
  ),
  "only.you": m(
    "אני שומע רק אותך. כדי לקבל תשובות גם לצד השני, הצטרף לשיחה או הפעל את השמע שלה. אפשר לשאול אותי כל דבר: Ctrl+Opt+A",
    "I hear only you. To get answers for the other side too, join the call or play its audio. You can ask me anything: Ctrl+Opt+A",
  ),
  // STT channels
  "ch.me": m("(המיקרופון שלך)", "(your microphone)"),
  "ch.them": m("(הצד השני)", "(the other side)"),
  "stt.refused": m(
    (p) => `תמלול ${p.ch} – ${p.err}. בדוק את המפתח והקרדיט בהגדרות. מנסה שוב כל ${p.sec} שניות`,
    (p) => `Transcription ${p.ch}: ${p.err}. Check the key and credit in Settings. Retrying every ${p.sec} seconds`,
  ),
  "stt.noconn": m(
    (p) => `תמלול ${p.ch} אין חיבור – ${p.err}. מנסה שוב ושוב עד שיחזור. בדוק חיבור לאינטרנט`,
    (p) => `Transcription ${p.ch} has no connection: ${p.err}. Retrying until it returns. Check your internet connection`,
  ),
  "stt.connecting": m(
    (p) => `מתחבר לשירות התמלול (${p.name})…`,
    (p) => `Connecting to the transcription service (${p.name})…`,
  ),
  "stt.gap": m(
    (p) => `התמלול ${p.ch} חזר. לא נשמע מ-${p.from} עד ${p.to}`,
    (p) => `Transcription ${p.ch} is back. Not heard from ${p.from} to ${p.to}`,
  ),
  "stt.disconnected": m(
    (p) => `תמלול ${p.ch} התנתק – מנסה להתחבר מחדש. בדוק את חיבור האינטרנט`,
    (p) => `Transcription ${p.ch} disconnected. Reconnecting. Check your internet connection`,
  ),
  "stt.switched": m(
    (p) => `תמלול ${p.ch}: עברנו מ-${p.from} ל-${p.to}`,
    (p) => `Transcription ${p.ch}: switched from ${p.from} to ${p.to}`,
  ),
  // call-level notices
  "disk.write": m(
    "לא ניתן לשמור את השיחה בדיסק (אין מקום?). השיחה ממשיכה, אבל ההקלטה והסיכום עלולים להיות חלקיים. פנה מקום בדיסק",
    "The call cannot be saved to disk (no space?). The call goes on, but the recording and summary may be incomplete. Free some disk space",
  ),
  "disk.red": m(
    (p) => `כמעט אין מקום בדיסק (${p.mb} MB פנויים). השיחה עלולה לא להישמר. פנה מקום בדיסק עכשיו`,
    (p) => `Almost no disk space (${p.mb} MB free). The call may not be saved. Free some disk space now`,
  ),
  "disk.amber": m(
    (p) => `מעט מקום בדיסק (${p.mb} MB פנויים). פנה מקום כדי שהשיחה והסיכום יישמרו`,
    (p) => `Low disk space (${p.mb} MB free). Free some space so the call and summary can be saved`,
  ),
  sleep: m(
    (p) => `המחשב נרדם ל-${p.sec} שניות. חלק מהשיחה לא נשמע. אם פספסת משהו, בקש שיחזרו עליו`,
    (p) => `The computer slept for ${p.sec} seconds. Part of the call was not heard. If you missed something, ask them to repeat it`,
  ),
  idle: m(
    (p) => `אף אחד לא דיבר ${p.min} דקות. השיחה תיעצר לבד בעוד כ-2 דקות`,
    (p) => `Nobody has spoken for ${p.min} minutes. The call will stop by itself in about 2 minutes`,
  ),
  "cost.unpriced": m(
    (p) => `אין מחיר ל-${p.models}, ולכן העלות מחושבת לפי מחיר גבוה. כדאי להוסיף את המחיר לקובץ ההגדרות`,
    (p) => `No price for ${p.models}, so its cost is counted at a high rate. Add its price to the settings file`,
  ),
  "cost.ai": m(
    (p) => `עלות AI ${p.line}. אפשר להמשיך; לעצירה לחץ ״עצור שיחה״`,
    (p) => `AI cost ${p.line}. You can continue; to stop, click Stop call`,
  ),
  "cost.total": m(
    (p) => `עלות השיחה עברה $${p.limit} (${p.line}). אפשר להמשיך; לעצירה לחץ ״עצור שיחה״`,
    (p) => `This call has cost more than $${p.limit} (${p.line}). You can continue; to stop, click Stop call`,
  ),
  minutes: m(
    (p) => `השיחה רצה ${p.min} דקות. אם היא הסתיימה, לחץ ״עצור שיחה״`,
    (p) => `The call has been running ${p.min} minutes. If it is over, click Stop call`,
  ),
  quiet: m(
    "מצב שקט: הכרטיסים נשמרים אבל לא מוצגים. לחזרה כבה את ״מצב שקט״ בתפריט",
    "Quiet mode: cards are saved but not shown. To go back, turn off Quiet mode in the menu",
  ),
  orphan: m(
    (p) => `אפליקציית Wingman נסגרה. השיחה ממשיכה, ותיעצר לבד אחרי ${p.min} דקות בלי דיבור. כדי לעצור אותה עכשיו, פתח שוב את Wingman`,
    (p) => `The Wingman app was closed. The call continues and will stop by itself after ${p.min} minutes without speech. To stop it now, open Wingman again`,
  ),
  "orphan.noMic": m(
    (p) =>
      `אפליקציית Wingman נסגרה, ולכן המיקרופון שלך כבר לא נשמע. השיחה ממשיכה, ותיעצר לבד אחרי ${p.min} דקות בלי דיבור. כדי לעצור אותה עכשיו, פתח שוב את Wingman`,
    (p) =>
      `The Wingman app was closed, so your microphone is not heard any more. The call continues and will stop by itself after ${p.min} minutes without speech. To stop it now, open Wingman again`,
  ),
  strays: m("שגיאות פנימיות חוזרות. השיחה עדיין נשמרת.", "Internal errors are repeating. The call is still being recorded."),
  "bt.mic": m(
    (p) => `${p.dev} הוא המיקרופון: איכות התמלול יורדת. עדיף מיקרופון המק או אוזניות חוטיות`,
    (p) => `${p.dev} is the microphone: transcription quality drops. A Mac microphone or wired headphones are better`,
  ),
  "bt.out": m(
    (p) => `${p.dev} ברמקולים: אם המיקרופון שלהן ייפתח, האיכות תרד`,
    (p) => `${p.dev} is the speaker: if its microphone opens, quality will drop`,
  ),
  // fact cards and the short call summary printed at the end of a call
  "fact.server": m(
    (p) => `שרת: ${p.v}`,
    (p) => `Server: ${p.v}`,
  ),
  "fact.more": m(
    (p) => `ועוד ${p.n} אתרים`,
    (p) => `and ${p.n} more sites`,
  ),
  "fact.sslExpired": m(
    (p) => `⚠ SSL פג לפני ${p.n} ימים`,
    (p) => `⚠ SSL expired ${p.n} days ago`,
  ),
  "fact.sslSoon": m(
    (p) => `⚠ SSL פג בעוד ${p.n} ימים`,
    (p) => `⚠ SSL expires in ${p.n} days`,
  ),
  "fact.sslUntil": m(
    (p) => `SSL עד ${p.date}`,
    (p) => `SSL until ${p.date}`,
  ),
  "fact.suspended": m("⚠ מושעה", "⚠ suspended"),
  "sum.title": m("📋 סיכום השיחה", "📋 Call summary"),
  "sum.next": m("צעדים הבאים:", "Next steps:"),
  "sum.open": m(
    (p) => `שאלות פתוחות: ${p.n}`,
    (p) => `Open questions: ${p.n}`,
  ),
  "sum.email": m("טיוטת מייל", "Email draft"),
  "sum.ready": m("מוכנה", "ready"),
  "sum.none": m("אין", "none"),
  "sum.replaced": m(
    (p) => ` (${p.n} משפטים הוחלפו ב-[להשלים])`,
    (p) => ` (${p.n} sentences replaced with [fill in])`,
  ),
  "mic.gone": m(
    (p) => `המיקרופון "${p.name}" לא מחובר. משתמש במיקרופון ברירת המחדל; אפשר לבחור מיקרופון אחר בהגדרות`,
    (p) => `The microphone "${p.name}" is not connected. Using the default microphone; you can pick another one in Settings`,
  ),
  // engine cards the user reads (engine/strings.ts)
  "ask.notsure": m("לא בטוח — נסה לנסח שוב", "Not sure. Try asking again."),
  "ask.error": m("לא הצלחתי לקבל תשובה מה-AI — נסה שוב", "Could not get an answer from the AI. Try again."),
  "ask.offline": m("ה-AI לא זמין: תשובה מתוך ההערות", "AI offline: from notes"),
  "ask.nocall": m("אין על זה כלום בשיחה עד עכשיו", "Nothing about that in the call so far."),
  "ask.nothing": m("אין עדיין מה לחפש בשיחה", "Nothing to search in the call yet."),
  "recap.empty": m("עוד אין מה לסכם", "Nothing to catch up on yet."),
  "recap.where": m("איפה אנחנו", "Where we are"),
  "recap.decided": m("הוחלט", "Decided"),
  "recap.open": m("פתוח", "Open"),
  "recap.promised": m("הבטחת", "You promised"),
  "recap.asked": m("ביקשו ממך", "They asked of you"),
  "fu.hello": m("שלום,", "Hi,"),
  "fu.thanks": m("תודה על השיחה. מה שסיכמנו:", "Thanks for the call. This is what we agreed:"),
  "fu.next": m("הצעדים הבאים:", "Next steps:"),
  "fu.open": m("מה שעדיין פתוח:", "Still open:"),
  "fu.bye": m("בברכה", "Best regards"),
  "fu.none": m("אין עדיין מה לכתוב: לא נשמר מידע מהשיחה", "Nothing to write yet: no call details were saved"),
  "consent.title": m("תחילת שיחה", "Start of the call"),
  "consent.sayit": m("אפשר להגיד את זה בתחילת השיחה", "You can say this at the start of the call"),
  "consent.stop.ctl": m("לא רוצים להקליט: עצור ומחק מהתפריט", "Do not want to record: Stop and delete from the menu"),
  "consent.stop.tty": m("לא רוצים להקליט: Ctrl+C", "Do not want to record: Ctrl+C"),
  "consent.start.ctl": m("להתחלת האזנה: Ctrl+Opt+Return", "To start listening: Ctrl+Opt+Return"),
  "consent.start.tty": m("להתחלת האזנה: Enter", "To start listening: Enter"),
  "consent.line": m(
    "יש לי כלי תמלול ועוזר AI שמעבדים את השיחה בענן, רק בשבילי, כדי לסכם ולהזכיר לי נקודות. זה בסדר מבחינתך? אם לא, אכבה אותו.",
    "I have a transcription tool and an AI assistant that process this conversation in the cloud, only for me, to sum up and remind me of points. Is that all right with you? If not, I will turn it off.",
  ),
  "consent.started": m("ההאזנה התחילה. התמלול פעיל.", "Listening has started. Transcription is on."),
  "tip.long": m("התשובה עברה 90 שניות: סכם במשפט אחד ושאל אם להרחיב.", "This answer passed 90 seconds. Sum it up in one sentence and ask if they want more."),
  "side.propose": m(
    (p) => `נראה שזו שיחה עם ${p.name}`,
    (p) => `This looks like a call with ${p.name}`,
  ),
  "side.propose.ctl": m("לאשר בתפריט למעלה (״אשר לקוח״) = ה-AI יקבל את הפרטים", "Confirm in the menu above (Confirm client) = the AI gets the details"),
  "side.propose.tty": m("y בטרמינל = לאשר ולתת ל-AI את הפרטים", "y in the terminal = confirm and give the AI the details"),
  "side.reminder": m("עוד לא דיברתם על:", "Not covered yet:"),
  "side.more": m(
    (p) => `ועוד ${p.n}`,
    (p) => `and ${p.n} more`,
  ),
  "flow.speaker": m(
    (p) => `דובר ${p.n}`,
    (p) => `Speaker ${p.n}`,
  ),
  // language not supported
  "lang.unsupported": m(
    "השפה הזו עדיין לא נתמכת. Wingman מבין אנגלית ועברית, ולכן לא יוצעו כאן משפטים לומר.",
    "This language is not supported yet. Wingman understands English and Hebrew, so it suggests no lines to say here.",
  ),
} satisfies Record<string, Msg>;

export type HKey = keyof typeof M;
/** All message keys (tests check that each has both languages). */
export const HKEYS = Object.keys(M) as HKey[];

/** Text for `key` in `lang` (unknown language = Hebrew, the default UI language). */
export function ht(lang: UiLang | undefined, key: HKey, p: P = {}): string {
  return platform.keyText(M[key][lang === "en" ? "en" : "he"](p));
}
/** Ladder reason (English log token) in the UI language; unknown reasons (a fatal text) pass through unchanged. */
export function reasonText(lang: UiLang | undefined, reason: string): string {
  const k = `why.${reason}` as HKey;
  return k in M ? ht(lang, k) : reason;
}
