// Texts of the menu-bar menu and its quit confirmation, in English and Hebrew (the interface language setting, ui.language).
// Same idea as src/htext.ts: one table, both languages side by side. A test (src/tray-menu-text.test.ts) keeps the keys equal.
"use strict";
const { keyText } = require("../shared/platform.cjs");

const T = {
  open: ["Open Wingman", "פתח את Wingman"],
  update: ["Update to Wingman {version}", "עדכן ל-Wingman {version}"],
  updating: ["Updating to {version}…", "מעדכן ל-{version}…"],
  quick: ["Start quick call", "התחל שיחה מהירה"],
  prepared: ["Start prepared meeting", "התחל פגישה מוכנה"],
  noPrepared: ["No prepared meetings", "אין פגישות מוכנות"],
  prepare: ["Prepare a meeting…", "הכן פגישה…"],
  practice: ["Practice call (free)", "שיחת תרגול (בחינם)"],
  startListening: ["Start listening", "התחל להאזין"],
  askArmed: ["Listening for your question", "מאזין לשאלה שלך"],
  askLeft: ["{left} left", "נשארו {left}"],
  ask: ["Ask Wingman: my next sentence is for you", "שאל את Wingman: המשפט הבא שלי הוא אליו"],
  recap: ["Catch me up: where we are", "עדכן אותי: איפה אנחנו"],
  note: ["Add a note for the AI…", "הוסף הערה ל-AI…"],
  quiet: ["Quiet mode (hide cards in the answer window)", "מצב שקט (הסתר כרטיסים בחלון התשובות)"],
  record: ["Save the sound of this call", "שמור את השמע של השיחה הזאת"],
  hideAll: ["Hide all meeting content", "הסתר את כל תוכן הפגישה"],
  stopping: ["Stopping…", "עוצר…"],
  stop: ["Stop call", "עצור שיחה"],
  stopDelete: ["Stop and delete this call…", "עצור ומחק את השיחה…"],
  checking: ["Checking…", "בודק…"],
  doctor: ["Run readiness check", "הרץ בדיקת מוכנות"],
  log: ["Show log", "הצג יומן"],
  quitRunning: ["Quit Wingman…", "צא מ-Wingman…"],
  quit: ["Quit Wingman", "צא מ-Wingman"],
  noFolder: ["Wingman cannot start", "Wingman לא יכול להתחיל"],
  noFolderBody: [
    "The folder for your calls could not be created or opened:\n{dir}\n\n{why}\n\nCheck that this folder, or the one above it, is not a file and that you may write to it. Then open Wingman again.",
    "לא הצלחנו ליצור או לפתוח את התיקייה של השיחות שלך:\n{dir}\n\n{why}\n\nבדוק שהתיקייה הזאת, או זו שמעליה, אינה קובץ ושיש לך הרשאה לכתוב בה. אחר כך פתח שוב את Wingman.",
  ],
  notStarted: ["Wingman could not start: {why}", "Wingman לא הצליח להתחיל: {why}"],
  quitKeep: ["Keep the call running", "השאר את השיחה פועלת"],
  quitStop: ["Stop the call and quit", "עצור את השיחה וצא"],
  quitMessage: ["A call is running.", "יש שיחה פועלת."],
  quitDetail: [
    "Quitting stops the call first: it is saved and the summary is written (up to 20 seconds), then Wingman closes.",
    "יציאה עוצרת קודם את השיחה: היא נשמרת והסיכום נכתב (עד 20 שניות), ואז Wingman נסגר.",
  ],
  // status line and health lines of the menu
  stIdle: ["Wingman · no call", "Wingman · אין שיחה"],
  stStarting: ["Starting…", "מתחיל…"],
  stWaiting: ["Waiting for you to start listening: nothing is sent yet", "מחכה לאישור שלך להאזין: עוד לא נשלח דבר"],
  stAsk: ["Listening for your question", "מאזין לשאלה שלך"],
  stPractice: ["Practice call (pretend caller)", "שיחת תרגול (מתקשר מדומה)"],
  stLive: ["Listening", "מאזין"],
  stRecording: ["Saving the sound", "שומר את השמע"],
  stNotes: ["{n} notes", "{n} הערות"],
  stSavingShort: ["Saving the call (summary skipped)…", "שומר את השיחה (בלי סיכום)…"],
  stSaving: ["Saving the call and writing the summary…", "שומר את השיחה וכותב את הסיכום…"],
  stOneScreen: ["No answer window (only one screen): cards are saved", "אין חלון תשובות (מסך אחד בלבד): הכרטיסים נשמרים"],
  stOverlayClosed: ["Answer window closed", "חלון התשובות נסגר"],
  // notifications
  nReady: ["Wingman is ready", "Wingman מוכן"],
  nReadyBody: [
    "Waiting for you to start listening. Press Ctrl+Opt+Return or choose Start listening in the menu bar. Nothing is sent before that.",
    "מחכה לאישור שלך להאזין. לחץ Ctrl+Opt+Return או בחר בתפריט ״התחל להאזין״. לפני כן לא נשלח דבר.",
  ],
  nOverlay: ["Answer window is not showing", "חלון התשובות לא מוצג"],
  nOverlayOne: [
    "Only one screen, so the answer window stays closed and never shows in a screen share. Still listening; cards are saved. Connect a second screen before the next call.",
    "יש מסך אחד בלבד, ולכן חלון התשובות נשאר סגור ולא יופיע בשיתוף מסך. ההאזנה נמשכת והכרטיסים נשמרים. חבר מסך שני לפני השיחה הבאה.",
  ],
  nOverlayClosed: [
    "It closed. Still listening; cards are saved. Open the Wingman window to see them.",
    "הוא נסגר. ההאזנה נמשכת והכרטיסים נשמרים. פתח את חלון Wingman כדי לראות אותם.",
  ],
  nSumLater: ["Call summary is being written", "סיכום השיחה נכתב"],
  nSumLaterBody: [
    "A long call takes more time. It is finishing in the background and will show in the call when it is ready.",
    "שיחה ארוכה דורשת יותר זמן. הסיכום מסתיים ברקע ויופיע בשיחה כשיהיה מוכן.",
  ],
  nSum: ["Call summary ready", "סיכום השיחה מוכן"],
  nSumBody: ["Summary, next steps and a draft follow-up email: click here to open it.", "סיכום, צעדים הבאים וטיוטת מייל מעקב: לחץ כאן כדי לפתוח."],
  nSumNotesBody: [
    "Made from the call notes because the AI was not available. Click here to check it or write it again.",
    "נבנה מהערות השיחה כי ה-AI לא היה זמין. לחץ כאן כדי לבדוק אותו או לכתוב מחדש.",
  ],
  nNoSum: ["No call summary", "אין סיכום לשיחה"],
  nNoSumBody: [
    "It could not be written. Open the call in Wingman and press Write summary.",
    "לא הצלחנו לכתוב אותו. פתח את השיחה ב-Wingman ולחץ על כתיבת הסיכום.",
  ],
  nOff: ["Wingman turned itself off", "Wingman כיבה את עצמו"],
  nOffBody: [
    "Not listening any more ({why}). Check the Wingman window, then start a new call.",
    "ההאזנה הופסקה ({why}). בדוק את חלון Wingman ואז התחל שיחה חדשה.",
  ],
  nProblem: ["Wingman problem", "בעיה ב-Wingman"],
  nCrash: ["Wingman stopped unexpectedly", "Wingman נעצר במפתיע"],
  nNotLive: ["Wingman is not listening yet", "Wingman עוד לא מקשיב"],
  nNotLiveBody: ["Start listening first, then press the key again.", "התחל להאזין ואז לחץ שוב על המקש."],
  nHideFailed: ["Cannot confirm the answer window is hidden", "אי אפשר לוודא שחלון התשובות מוסתר"],
  nHideFailedBody: ["Stop sharing your screen, or stop the call to close the window.", "הפסק את שיתוף המסך, או עצור את השיחה כדי לסגור את החלון."],
  nLeft: ["A call is still running", "שיחה עדיין פועלת"],
  nLeftBody: [
    "Wingman was closed while it ran. The call goes on and is saved, but your microphone may not be heard. From here you can only stop it.",
    "Wingman נסגר בזמן השיחה. השיחה ממשיכה ונשמרת, אבל ייתכן שהמיקרופון שלך לא נשמע. מכאן אפשר רק לעצור אותה.",
  ],
  nCrashBody: [
    "{why}. Start a new call when you are ready; Show log in the menu bar has the details.",
    "{why}. התחל שיחה חדשה כשתהיה מוכן; הפרטים בתפריט, ״הצג יומן״.",
  ],
  nNoStart: ["Wingman could not start", "Wingman לא הצליח להתחיל"],
  nNoStartBody: [
    "{why}. Quit Wingman from the menu bar and open it again; if it keeps happening, choose Show log.",
    "{why}. צא מ-Wingman דרך התפריט ופתח אותו שוב; אם זה חוזר, בחר ״הצג יומן״.",
  ],
  nPractice: ["Practice call", "שיחת תרגול"],
  nPracticeBody: [
    "A pretend caller is talking{plan}. Watch the answer window; on a real call it goes on your second screen. Nothing is sent anywhere.",
    "מתקשר מדומה מדבר{plan}. הסתכל על חלון התשובות; בשיחה אמיתית הוא במסך השני. שום דבר לא נשלח.",
  ],
  nPracticePlan: [", and your prepared meeting is in use", ", והפגישה המוכנה שלך בשימוש"],
  nMoved: [
    "Your calls and meetings now live in {dir}. The old copy in the Wingman folder was left in place.",
    "השיחות והפגישות שלך נמצאות עכשיו ב-{dir}. העותק הישן בתיקיית Wingman נשאר במקומו.",
  ],
  nMoveFailed: ["Could not copy your old data to the new folder. See Show log.", "לא הצלחנו להעתיק את הנתונים הישנים לתיקייה החדשה. ראה ״הצג יומן״."],
  // questions
  cancel: ["Cancel", "ביטול"],
  qDelete: ["Stop and delete", "עצור ומחק"],
  qDeleteAsk: ["Stop this call and delete it?", "לעצור את השיחה ולמחוק אותה?"],
  qDeleteDetail: [
    "The transcript, cards, summary and saved sound of this call are erased for good. This cannot be undone.",
    "התמלול, הכרטיסים, הסיכום והשמע השמור של השיחה יימחקו לתמיד. אי אפשר לבטל את זה.",
  ],
  delete: ["Delete", "מחק"],
  qCallTitle: ["Delete call", "מחיקת שיחה"],
  // the names of exported files
  fileTranscript: ["transcript", "תמלול"],
  fileSummary: ["summary", "סיכום"],
  fileWebPage: ["Web page", "דף אינטרנט"],
  qCallAsk: ["Delete “{name}”?", "למחוק את ״{name}״?"],
  qCallAskDate: ["Delete the call of {date}?", "למחוק את השיחה מ-{date}?"],
  qCallAskPlain: ["Delete this call?", "למחוק את השיחה הזאת?"],
  qCallDetail: [
    "The transcript, cards, summary, ratings and saved sound of this call are erased for good. This cannot be undone.",
    "התמלול, הכרטיסים, הסיכום, הדירוגים והשמע השמור של השיחה יימחקו לתמיד. אי אפשר לבטל את זה.",
  ],
  qAudioTitle: ["Delete the saved sound", "מחיקת השמע השמור"],
  qAudioAsk: ["Delete the saved sound of this call?", "למחוק את השמע השמור של השיחה הזאת?"],
  qAudioDetail: [
    "Only the sound is erased for good. The transcript, cards and summary stay. A copy that you exported stays where you saved it.",
    "רק השמע יימחק לתמיד. התמלול, הכרטיסים והסיכום נשארים. עותק שייצאת נשאר במקום ששמרת אותו.",
  ],
  qPlanTitle: ["Delete meeting", "מחיקת פגישה"],
  qPlanDetail: [
    "The prepared meeting, with its text and files, is erased for good. This cannot be undone.",
    "הפגישה המוכנה, עם הטקסט והקבצים שלה, תימחק לתמיד. אי אפשר לבטל את זה.",
  ],
  qKeyTitle: ["Remove key", "הסרת מפתח"],
  qKeyAsk: ["Remove the {name} key from this computer?", "להסיר את המפתח של {name} מהמחשב הזה?"],
  qKeyDetail: ["Calls need it. You can paste it again later.", "השיחות צריכות אותו. אפשר להדביק אותו שוב אחר כך."],
  remove: ["Remove", "הסר"],
  qStart: ["Start the call", "התחל שיחה"],
  qStartAsk: ["A program on this computer wants to start a Wingman call.", "תוכנה במחשב הזה רוצה להתחיל שיחת Wingman."],
  qStartDetail: [
    "It used the wingman command. Starting means Wingman listens to the microphone and sends the audio for transcription. Only start if you asked for this.",
    "היא השתמשה בפקודה wingman. אם תתחיל, Wingman יאזין למיקרופון וישלח את השמע לתמלול. התחל רק אם ביקשת את זה.",
  ],
  qListenAsk: ["A program on this computer wants Wingman to start listening.", "תוכנה במחשב הזה רוצה ש-Wingman יתחיל להאזין."],
  qListenDetail: [
    "You asked Wingman to wait for your go-ahead. Starting means it listens to the microphone and sends the audio for transcription. Only continue if you asked for this.",
    "ביקשת ש-Wingman יחכה לאישור שלך. אם תאשר, הוא יאזין למיקרופון וישלח את השמע לתמלול. המשך רק אם ביקשת את זה.",
  ],
  qCliDeleteAsk: ["A program on this computer wants to stop this call and delete it.", "תוכנה במחשב הזה רוצה לעצור את השיחה ולמחוק אותה."],
  qCliDeleteDetail: [
    "It used the wingman command. The recording, transcript, cards and summary are erased for good. Only continue if you asked for this.",
    "היא השתמשה בפקודה wingman. ההקלטה, התמלול, הכרטיסים והסיכום יימחקו לתמיד. המשך רק אם ביקשת את זה.",
  ],
};

/** Text for `key` in `lang` ("en" or "he"; anything else = Hebrew, like src/htext.ts). {name} style placeholders are filled from `p`. */
function tt(lang, key, p = {}) {
  const row = T[key];
  if (!row) return key;
  return keyText(row[lang === "en" ? 0 : 1]).replace(/\{(\w+)\}/g, (_m, k) => (k in p ? String(p[k]) : ""));
}

module.exports = { tt, T };
