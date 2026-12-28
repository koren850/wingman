"use strict";
// The kinds of call, once: the engine (src/session/types.ts has the typed copy, a test keeps both equal), the windows and the tests read this list.
//   KINDS               every kind, in the order of the pickers
//   USER_ONLY           kinds that only the user may choose; a guess of the model never sets them
//   headings(kind)      the four headings of a summary of this kind: { summary, decisions, nextSteps, openQuestions }, each { en, he }
//   followUp(kind)      false: a follow-up message makes no sense for this kind
//   points(kind, lang)  points people often want to cover in this kind of call; the Plan form offers them, nothing uses them on its own
// Classic script in the pages (window.WingmanKinds), require() elsewhere.
(function (root) {
  const KINDS = ["client", "support", "vendor", "project", "present", "team", "one2one", "hiring", "consult", "personal", "interview", "other"];
  const USER_ONLY = ["hiring", "interview"];

  const H = (en, he) => ({ en, he });
  const BASE = {
    summary: H("Summary", "סיכום"),
    decisions: H("Decisions", "החלטות"),
    nextSteps: H("Next steps", "צעדים הבאים"),
    openQuestions: H("Open questions", "שאלות פתוחות"),
  };
  const OWN = {
    client: { summary: H("What we learned", "מה למדנו"), openQuestions: H("Still to find out", "מה עוד צריך לברר") },
    support: { summary: H("Ticket facts", "עובדות הפנייה"), nextSteps: H("Actions", "פעולות"), openQuestions: H("Missing information", "מידע חסר") },
    vendor: { summary: H("What they offered", "מה הוצע"), openQuestions: H("Still to ask or get in writing", "מה עוד לשאול או לקבל בכתב") },
    project: {
      summary: H("Where the project stands", "מצב הפרויקט"),
      nextSteps: H("Action items (by owner)", "משימות (לפי אחראי)"),
      openQuestions: H("Risks and open points", "סיכונים ונקודות פתוחות"),
    },
    present: { summary: H("What was shown and asked", "מה הוצג ומה נשאל"), openQuestions: H("Questions still to answer", "שאלות שעוד צריך לענות עליהן") },
    team: {
      summary: H("Discussed", "נדון"),
      nextSteps: H("Action items (by owner)", "משימות (לפי אחראי)"),
      openQuestions: H("Blockers", "חסמים"),
    },
    one2one: { summary: H("What we talked about", "על מה דיברנו"), nextSteps: H("Promises", "הבטחות"), openQuestions: H("For next time", "לפעם הבאה") },
    hiring: { summary: H("What the candidate said", "מה נאמר בריאיון"), openQuestions: H("Still to ask", "מה עוד לשאול") },
    consult: { summary: H("Advice", "ייעוץ"), openQuestions: H("To check", "לבדיקה") },
    interview: {
      summary: H("How the practice went", "איך הלך התרגול"),
      nextSteps: H("What to practise", "מה לתרגל"),
      openQuestions: H("Questions to try again", "שאלות לנסות שוב"),
    },
  };
  const NO_FOLLOW_UP = ["personal", "hiring", "interview"];

  const POINTS = {
    client: {
      en: ["The problem they want to solve", "How they handle it today", "Who decides", "When they need it", "Their budget", "The next step"],
      he: ["הבעיה שהם רוצים לפתור", "איך הם מטפלים בזה היום", "מי מחליט", "מתי הם צריכים את זה", "התקציב שלהם", "הצעד הבא"],
    },
    support: {
      en: ["What is broken", "When it started", "What changed before it", "What they already tried"],
      he: ["מה לא עובד", "מתי זה התחיל", "מה השתנה לפני כן", "מה כבר ניסו"],
    },
    vendor: {
      en: [
        "The full price, with setup and extra fees",
        "Contract length and how to leave",
        "Service level and support hours",
        "What is not included",
        "The offer in writing",
      ],
      he: ["המחיר המלא, כולל הקמה ותוספות", "אורך החוזה ואיך יוצאים ממנו", "רמת השירות ושעות התמיכה", "מה לא כלול", "ההצעה בכתב"],
    },
    project: {
      en: ["What is done since last time", "What is late or at risk", "Decisions we need", "An owner and a date for every task"],
      he: ["מה הושלם מאז הפעם הקודמת", "מה מתעכב או בסיכון", "החלטות שצריך לקבל", "אחראי ותאריך לכל משימה"],
    },
    present: {
      en: ["What the audience needs from this", "The main message", "Time for questions", "The next step"],
      he: ["מה הקהל צריך מזה", "המסר המרכזי", "זמן לשאלות", "הצעד הבא"],
    },
    team: { en: ["What is done", "What is next", "What is blocked"], he: ["מה הושלם", "מה הלאה", "מה תקוע"] },
    one2one: {
      en: ["How they are doing with their work", "What is in their way", "What we promised last time", "Feedback, both ways"],
      he: ["איך הולך להם בעבודה", "מה מפריע להם", "מה הבטחנו בפעם הקודמת", "משוב לשני הכיוונים"],
    },
    hiring: {
      en: ["An example from past work for each skill", "Why they want this role", "Their own questions", "What happens next"],
      he: ["דוגמה מעבודה קודמת לכל כישור", "למה הם רוצים את התפקיד", "השאלות שלהם", "מה קורה עכשיו"],
    },
    consult: {
      en: ["My main question", "The options and their risks", "What it costs", "What I should do next"],
      he: ["השאלה המרכזית שלי", "האפשרויות והסיכונים", "כמה זה עולה", "מה כדאי לי לעשות עכשיו"],
    },
    interview: {
      en: ["My story in one minute", "One example of a hard problem", "My questions for them"],
      he: ["הסיפור שלי בדקה", "דוגמה לבעיה קשה שפתרתי", "השאלות שלי אליהם"],
    },
  };

  const has = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  const isKind = (k) => typeof k === "string" && KINDS.includes(k);
  const headings = (kind) => ({ ...BASE, ...(has(OWN, kind) ? OWN[kind] : {}) });
  const followUp = (kind) => !NO_FOLLOW_UP.includes(kind);
  const points = (kind, lang) => (has(POINTS, kind) ? [...POINTS[kind][lang === "he" ? "he" : "en"]] : []);

  const api = { KINDS, USER_ONLY, isKind, headings, followUp, points };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WingmanKinds = api;
})(typeof window !== "undefined" ? window : globalThis);
