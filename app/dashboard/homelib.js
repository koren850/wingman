"use strict";
// Pure helpers for Home, shared by the renderer (classic script) and the unit test (src/dashboard-home.test.ts).
// No DOM here: everything takes plain data (call state from the controller, settings rows from the catalog) and returns plain data.
(function (root) {
  // Texts come from the string catalogs through `t(key, vars)`. Without one (the unit test of the English window) the English catalog is used.
  const defaultT = (key, vars) =>
    typeof module !== "undefined" && module.exports ? require("./i18n.js").t("en", key, vars) : root.WingmanI18n.t("en", key, vars);
  const Ask = typeof module !== "undefined" && module.exports ? require("../shared/ask.js") : root.WingmanAsk;
  // Ask is the shared question-timer helper (shared/ask.js): require() under node, window.WingmanAsk in the page.
  /** The stop panel: what is happening now. `call.stopPhase` ("saving" -> "summary" -> "done") comes from run.ts through the controller; when it is empty, infer from the flags. */
  function stopSteps(call, t = defaultT) {
    const c = call || {},
      ph = c.stopPhase || "";
    let save, sum;
    if (ph === "saving") {
      save = "now";
      sum = "todo";
    } else if (ph === "summary") {
      save = "done";
      sum = "now";
    } else if (ph === "done") {
      save = "done";
      sum = "done";
    } else {
      save = c.endedCleanly ? "done" : "now";
      sum = c.summaryOk || c.endedCleanly ? "done" : "now";
    }
    if (c.summarySkipped) sum = "done";
    return [
      { key: "listening", label: t("stop.listening"), state: "done" },
      { key: "saving", label: t("stop.saving"), state: save },
      { key: "summary", label: c.summarySkipped ? t("stop.summarySkipped") : t("stop.summary"), state: sum },
    ];
  }

  /** "AI on · ..." line for the Start card, from the settings rows (catalog.describe: { key, value }). Nothing is guessed: missing rows are left out. */
  function aiMode(items, t = defaultT) {
    const v = {};
    for (const i of items || []) if (i && typeof i.key === "string") v[i.key] = i.value;
    if (!("run.noAi" in v)) return null;
    if (v["run.noAi"] === false) return { on: false, text: t("ai.off") }; // run.noAi is shown inverted: false = "Use the AI at all" is off
    const me = { always: t("ai.me.always"), hotkey: t("ai.me.hotkey"), off: t("ai.me.off") }[v["assist.answerMe"]];
    const them = v["reflex.allowAns"] === false ? t("ai.them.cardsOnly") : null;
    const parts = [t("ai.on"), me, them, v["cards.quiet"] === true ? t("ai.quiet") : null].filter(Boolean);
    return { on: true, text: parts.join(" · ") };
  }

  /** Calls recent enough to ask for a rating or a follow-up. Older ones stay in Calls and do not nag on Home. */
  const WAIT_DAYS = 14;
  /**
   * The rows of "Waiting for you": one row per call (never the same call twice), crashed calls left out, only calls from the last 14 days,
   * newest first, at most `max`. `more` is how many matching calls did not fit. pendingOf(c) = cards not rated yet.
   */
  function waitingCalls(calls, now, pendingOf, max = 3) {
    const seen = new Set();
    const rows = [];
    for (const c of calls || []) {
      if (!c || c.crashed || seen.has(c.id)) continue;
      seen.add(c.id);
      if (!(pendingOf(c) > 0 || c.hasSummary)) continue;
      if (!Number.isFinite(c.startedAt) || now - c.startedAt > WAIT_DAYS * 86400000) continue; // no usable date: not recent, so no nag
      rows.push(c);
    }
    rows.sort((a, b) => b.startedAt - a.startedAt);
    return { rows: rows.slice(0, max), more: Math.max(0, rows.length - max), total: rows.length };
  }

  /** The last readiness result when it says NOT READY (BUSY and "not checked" never block). */
  const blockedBy = (d) => (d && !d.ok && d.verdict === "NOT READY" ? d : null);

  /** Prepared meetings (shared/plans.js): require() under node, window.WingmanPlans in the page. */
  const Plans = typeof module !== "undefined" && module.exports ? require("../shared/plans.js") : root.WingmanPlans;

  /** A meeting stays with the coming ones for this long after its time (a late or long call); after that it is a past one. */
  const PAST_AFTER_MS = 2 * 3600_000;
  /** "Dana Levi (Acme), Ron; טל" as [{ text, name }]: the names, and the separators between them as they were written. */
  const whoParts = (who) =>
    String(who || "")
      .split(/([,;،]\s*)/)
      .filter((x) => x !== "")
      .map((text) => ({ text, name: !/^[,;،]\s*$/.test(text) }));
  /**
   * What Home shows for the prepared meetings (list from the main process, already ready ones only): soonest first, then those
   * without a time, then the past ones (past: true), the latest of them first.
   * { next, rows } where next is the "Next: <who> at 14:30" meeting (timed, not long past) or null, and each row has the texts of one line.
   */
  function startPaths(list, now, t = defaultT, lang = "en") {
    const ready = Plans.ready(list || [], now);
    const next = Plans.nextMeeting(ready, now);
    const isPast = (m) => !!m.at && m.at < now - PAST_AFTER_MS;
    const sorted = [...ready.filter((m) => !isPast(m)), ...ready.filter(isPast).reverse()];
    const rows = sorted.map((m) => ({
      id: m.id,
      kind: typeof m.kind === "string" ? m.kind : "",
      name: Plans.label(m),
      sub: m.title ? m.who || m.goal || "" : m.who ? m.goal || "" : "",
      subIsWho: !!(m.title && m.who), // a list of people, not a sentence
      past: isPast(m),
      time: m.at ? formatWhen(m.at, now, t, lang) : "",
      timeShort: m.at
        ? formatWhen(m.at, now, t, lang) === t("when.today", { time: Plans.clock(m.at) })
          ? Plans.clock(m.at)
          : formatWhen(m.at, now, t, lang)
        : "",
      isNext: !!next && next.id === m.id,
      must: m.mustCount != null ? m.mustCount : (m.mustCover || []).length,
      files: m.files || 0,
      uses: m.uses || 0,
      pending: !!m.pending,
      stale: !!m.stale,
      startLabel: t("home.startNamed", { name: Plans.label(m).slice(0, 50) }),
    }));
    return { next: next ? rows.find((r) => r.id === next.id) : null, rows };
  }
  /** "Today 14:30", "Tomorrow 09:00", "Yesterday 16:00", else a short date and the time, in the window language. */
  function formatWhen(ms, now, t = defaultT, lang = "en") {
    if (!ms) return "";
    const d = new Date(ms),
      n = new Date(now);
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(d) - day(n)) / 86400000);
    const clock = Plans.clock(ms);
    if (diff === 0) return t("when.today", { time: clock });
    if (diff === 1) return t("when.tomorrow", { time: clock });
    if (diff === -1) return t("when.yesterday", { time: clock });
    let date;
    try {
      date = new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "short" }).format(d);
    } catch {
      date = Plans.formatAt(ms, now).replace(/ \d{2}:\d{2}$/, "");
    }
    return `${date} ${clock}`;
  }
  /** The greeting of Home for an hour of the day (0 to 23). */
  const greeting = (hour) => (hour >= 5 && hour < 12 ? "hello.morning" : hour >= 12 && hour < 18 ? "hello.afternoon" : "hello.evening");
  /** When the next meeting is, for the top line of Home: "Next, in 29 minutes" within the hour, "Now" around its time, else "Next, Today 14:30". */
  function nextWhen(at, now, t = defaultT, lang = "en") {
    const min = Math.ceil((at - now) / 60000);
    if (min <= 0) return t("hero.now");
    if (min <= 60) return min === 1 ? t("hero.inOne") : t("hero.in", { n: min });
    return t("hero.nextAt", { when: formatWhen(at, now, t, lang) });
  }
  /** "Next: Dana at 14:30" */
  const nextText = (row, t = defaultT) =>
    row.time ? t("home.nextAt", { name: row.name, time: row.timeShort || row.time }) : t("home.next", { name: row.name });
  /** Practice uses the next prepared meeting (or the only one), as the app does; none = a plain practice. */
  const practiceTarget = (list, now) => Plans.practiceDefault(list || [], now);
  const practiceLabel = (m, t = defaultT) => (m ? t("home.practiceWith", { name: Plans.label(m).slice(0, 40) }) : t("home.practice"));

  /** The combined Note / Ask input: its label, button, placeholder and the line announced after sending. */
  const composer = (mode, t = defaultT) => {
    const k = mode === "ask" ? "ask" : "note";
    return { label: t(`compose.${k}.label`), button: t(`compose.${k}.button`), placeholder: t(`compose.${k}.placeholder`), sent: t(`compose.${k}.sent`) };
  };
  /** Status line while Ctrl+Opt+A (or the Listen button) is armed: the next thing said is a question. */
  const askStatus = (call, now, t = defaultT) => {
    if (!call || !call.askArmed) return "";
    const left = Ask.askClock(call.askUntil, now == null ? Date.now() : now);
    return t("ask.armed") + (left ? " " + t("ask.left", { time: left }) : "");
  };
  /** The "Skip summary" control shows while the summary is the step in progress (not before, not after, not twice). */
  const canSkipSummary = (call) => !!call && call.phase === "stopping" && call.stopPhase === "summary" && !call.summarySkipped && !call.summaryOk;

  /** Setting and variable names are for developers. Say what they are in plain words: "ANTHROPIC_API_KEY" is "the Anthropic key". Nothing user-facing may show an upper-case name with underscores. */
  const ENV_NAMES = {
    DEEPGRAM_API_KEY: "the Deepgram key",
    ANTHROPIC_API_KEY: "the Anthropic key",
  };
  const ENV_LIKE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
  function plainText(t) {
    const out = String(t || "")
      .replace(ENV_LIKE, (m) => ENV_NAMES[m] || (/_API_KEY$|_KEY$|_TOKEN$/.test(m) ? "a key" : "a setting"))
      .replace(/\bthe the\b/gi, "the");
    return /^\s*[A-Z][A-Z0-9]*_[A-Z0-9_]+/.test(String(t || "")) ? out.replace(/^\s*[a-z]/, (c) => c.toUpperCase()) : out;
  }
  /** Doctor lines are written for the command line. Say where things are now: keys in the Keychain (Settings, Keys), permissions for Wingman. */
  function niceFix(t) {
    return plainText(
      String(t || "")
        .replace(/add it to ~?\/?[\w./-]*keys\.env/gi, "add it in Settings, Keys")
        .replace(/~?\/?[\w./-]*keys\.env/gi, "Settings, Keys")
        .replace(/\b(your )?terminal( app)?\b/gi, "Wingman")
        .replace(/\bdoctor\b/gi, "readiness check"),
    );
  }
  /**
   * Hebrew wording for the readiness lines the first run shows (keys, microphone, system audio, ffmpeg, screens). The check itself writes English
   * (src/doctor.ts is not changed for this), so the window matches the line by its shape and says it in Hebrew. A line with no match stays as the
   * check wrote it (a known gap: the rare lines, such as a battery or disk warning).
   */
  const PROVIDER_HE = {
    DEEPGRAM_API_KEY: "Deepgram",
    ANTHROPIC_API_KEY: "Anthropic",
  };
  const HE_LINES = [
    [
      /^(\w+_API_KEY) missing \((.*?)\); that fallback cannot work/,
      (m) => `חסר מפתח ${PROVIDER_HE[m[1]] || "של ספק"} (${/STT|speech/i.test(m[2]) ? "תמלול" : "תשובות"}, גיבוי). הגיבוי לא יעבוד`,
    ],
    [/^(\w+_API_KEY) missing \((.*?)\)/, (m) => `חסר מפתח ${PROVIDER_HE[m[1]] || "של ספק"} (${/STT|speech/i.test(m[2]) ? "תמלול הדיבור" : "תשובות ה-AI"})`],
    [/^Wingman → Settings → Keys: paste the key/, () => "Wingman ← הגדרות ← מפתחות: צריך להדביק את המפתח (הוא נשמר באחסון המפתחות המאובטח של המחשב)"],
    [/^no sound from the microphone/, () => "אין קול מהמיקרופון: נראה שהוא חסום"],
    [
      /^System Settings → Privacy & Security → Microphone/,
      () => "הגדרות המערכת ← פרטיות ואבטחה ← מיקרופון: צריך לאשר את Wingman ואז להפעיל אותו מחדש (או לבחור מיקרופון אחר בהגדרות)",
    ],
    [/^speak normally during the check/, () => "דבר כרגיל במהלך הבדיקה, או התקרב למיקרופון"],
    [/^mic: /, () => "שגיאת מיקרופון: לא ניתן לפתוח את ההתקן"],
    [/^ffmpeg not found/, () => "ffmpeg לא נמצא"],
    [/^install ffmpeg/, () => "צריך להתקין את ffmpeg (brew install ffmpeg) ולהריץ שוב את הבדיקה"],
    [/^macOS ([\d.]+): system audio tap needs/, (m) => `macOS ${m[1]}: הקלטת שמע המערכת דורשת גרסה 14.2 ומעלה`],
    [/^settings invalid/, () => "ההגדרות לא תקינות"],
    [/^fix the setting above/, () => "צריך לתקן את ההגדרה שמוצגת ואז להריץ שוב את הבדיקה"],
    [/^Bluetooth mic drops/, () => "מיקרופון Bluetooth יורד לאיכות שמע נמוכה"],
    [/^use the Mac microphone/, () => "השתמש במיקרופון של ה-Mac או באוזניות עם חוט"],
    [/^quit Wingman from the menu bar/, () => "צריך לצאת מ-Wingman מסרגל התפריטים ולפתוח אותו שוב"],
  ];
  /**
   * Lines of the check that need plain words in both languages: [shape of the line, English, Hebrew]. Read before HE_LINES.
   * A name from the computer (a headset) and numbers are kept.
   */
  const SERVICE = (id, he) => (/^deepgram/i.test(id) ? (he ? "שירות התמלול" : "The speech service") : he ? "שירות ה-AI" : "The AI service");
  const WHY = {
    auth: ["the key was not accepted", "המפתח לא התקבל"],
    quota: ["the account has no credit left", "נגמר הקרדיט בחשבון"],
    spend_cap: ["the spending limit is reached", "הגעת למגבלת ההוצאה"],
    rate: ["too many requests right now", "יותר מדי בקשות כרגע"],
    overload: ["the service is too busy right now", "השירות עמוס כרגע"],
    network: ["check your internet", "כדאי לבדוק את האינטרנט"],
    timeout: ["it took too long", "זה לקח יותר מדי זמן"],
  };
  const WHY_ELSE = ["something went wrong there", "משהו השתבש שם"];
  const PLAIN_LINES = [
    [
      /^only one (display|screen)\b(?!.*opens on it)/,
      () => "You have one screen, so the answers stay hidden during a call. They are saved for after the call.",
      () => "יש מסך אחד בלבד, ולכן התשובות מוסתרות בזמן השיחה. הן נשמרות לקריאה אחרי השיחה.",
    ],
    [
      /^connect (a|the) second screen/,
      () => "Connect a second screen, or choose to show the answers on this one.",
      () => "אפשר לחבר מסך שני, או להציג את התשובות במסך הזה.",
    ],
    [
      /^(\d+) saved call\(s\) older than (\d+) days/,
      (m) => `Saved calls older than ${m[2]} days: ${m[1]}.`,
      (m) => `שיחות שמורות ישנות מ-${m[2]} ימים: ${m[1]}.`,
    ],
    [
      /^nothing is deleted by itself/,
      () => "Wingman keeps your calls until you delete them. Open Calls and delete the ones you do not need.",
      () => "השיחות נשמרות עד שמוחקים אותן. אפשר לפתוח את השיחות ולמחוק את מה שלא צריך.",
    ],
    [/^battery (\d+)% and not charging/, (m) => `The battery is at ${m[1]}% and is not charging.`, (m) => `הסוללה על ${m[1]}% ולא נטענת.`],
    [
      /^the call engine was killed/i,
      () => "Wingman stopped listening before the call was over. What it heard until then is saved.",
      () => "Wingman הפסיק להקשיב לפני סוף השיחה. מה שנשמע עד אז נשמר.",
    ],
    [/^plug in$/, () => "Plug in the charger.", () => "כדאי לחבר את המטען."],
    [/^free disk (\d+) MB/, (m) => `The disk is almost full (${m[1]} MB left).`, (m) => `הדיסק כמעט מלא (נשארו ${m[1]} MB).`],
    [/^free some space/, () => "Delete files you do not need.", () => "מחק קבצים שלא צריך."],
    [
      /^hourly AI cap \S+ USD is below/,
      () => "Your AI limit per hour is low, so Wingman may give less help in a busy hour.",
      () => "מגבלת ה-AI לשעה נמוכה, ולכן ייתכן ש-Wingman יעזור פחות בשעה עמוסה.",
    ],
    [/^raise budget\.maxLlmUsdPerHour/, () => "Raise it in Settings, or set it to 0 for no limit.", () => "הגדל אותה בהגדרות, או קבע 0 ללא מגבלה."],
    [
      /^month-to-date (\$[\d.]+) reached \S+ (\$[\d.]+)/,
      (m) => `You reached your spending limit for this month (${m[1]} of ${m[2]}).`,
      (m) => `הגעת למגבלת ההוצאה לחודש הזה (${m[1]} מתוך ${m[2]}).`,
    ],
    [/^leftover ffmpeg/, () => "A part of Wingman from an earlier call is still running.", () => "חלק של Wingman משיחה קודמת עדיין פועל."],
    [
      /^(.+) is the (?:microphone|speaker output): Bluetooth/,
      (m) => `${m[1]} is connected by Bluetooth. Calls are written down less accurately with it.`,
      (m) => `${m[1]} מחובר ב-Bluetooth. התמלול פחות מדויק איתו.`,
    ],
    [/^mic is quiet/, () => "The microphone works, but your voice was quiet.", () => "המיקרופון עובד, אבל הקול היה חלש."],
    [/^client audio is silent/, () => "Wingman could not hear the sound of this computer.", () => "Wingman לא שמע את הקול של המחשב."],
    [
      /^volume up, or System Settings/,
      () => "Turn the volume up and check again. If that does not help, allow System Audio Recording for Wingman in System Settings, then restart Wingman.",
      () => "כדאי להגביר את הקול ולבדוק שוב. אם זה לא עוזר, צריך לאשר ל-Wingman הקלטת שמע מערכת בהגדרות המערכת, ואז להפעיל אותו מחדש.",
    ],
    [
      /^audio\.system\.source is off/,
      () => "Wingman is set not to hear the other people on the call.",
      () => "שמע המערכת כבוי: Wingman לא שומע את האנשים האחרים בשיחה.",
    ],
    [/^\S+: first tag \d+ ms/, () => "The AI is slow right now, so answers may come late.", () => "ה-AI איטי כרגע, ולכן ייתכן שהתשובות יתעכבו."],
    [
      /^((?:deepgram|anthropic)\S*?)(?: \(fallback\))?: .+? \[(\w+)\]/,
      (m) => `${SERVICE(m[1], false)} did not answer: ${(WHY[m[2]] || WHY_ELSE)[0]}.`,
      (m) => `${SERVICE(m[1], true)} לא ענה: ${(WHY[m[2]] || WHY_ELSE)[1]}.`,
    ],
  ];
  /** A readiness line (text or fix) in the window language: plain words from the two tables above, otherwise the English of niceFix. */
  function issueText(t, lang) {
    const raw = String(t || "");
    for (const [re, en, he] of PLAIN_LINES) {
      const m = re.exec(raw);
      if (m) return (lang === "he" ? he : en)(m);
    }
    if (lang === "he") {
      for (const [re, say] of HE_LINES) {
        const m = re.exec(raw);
        if (m) return say(m);
      }
    }
    return niceFix(raw);
  }
  /**
   * Can the person press Start now? { ready, disabled, why, code, raw }. `missing` = names of providers with no key. `doctor` = the last readiness result.
   * A key problem or a failed readiness check disables Start and gives the reason (plain words, from the first failing line) and a code for the Fix it button.
   * "Not checked yet" and "busy" never block. why is a catalog key when it needs no data; otherwise raw holds the plain text of the first problem.
   */
  function startState(doctor, missing, lang) {
    const miss = Array.isArray(missing) ? missing : [];
    if (miss.length)
      return { ready: false, disabled: true, why: "start.why.keys", code: "key-" + (/anthropic/i.test(miss[0]) ? "anthropic" : "deepgram"), raw: "" };
    const d = blockedBy(doctor);
    if (!d) return { ready: true, disabled: false, why: "", code: "", raw: "" };
    const first = (d.failing && d.failing[0]) || {};
    return {
      ready: false,
      disabled: true,
      why: "start.why.check",
      code: "",
      raw: issueText(first.text || "", lang),
      rawSource: String(first.text || "") + " " + String(first.fix || ""),
    };
  }
  /** A key name for the screen: symbols on macOS (control, option, return), words elsewhere. */
  const MAC_SYMS = { Ctrl: "⌃", Opt: "⌥", Cmd: "⌘", Shift: "⇧", Return: "↩", Esc: "⎋" };
  const keySym = (k, mac) => (mac && MAC_SYMS[k]) || k;
  /** The word for a key (the tooltip next to a symbol). */
  const KEY_NAMES = { Ctrl: "Control", Opt: "Option", Cmd: "Command", Return: "Return", Esc: "Escape" };
  const keyName = (k) => KEY_NAMES[k] || k;
  const keyRelated = (x) => /api_key|\bkeys?\b|deepgram|anthropic/i.test(String(x && x.text) + " " + String((x && x.fix) || ""));

  /** Keep keyboard focus across a re-render: remember the focused element by id (or data-fk) and its caret, give it back to the new element. */
  function focusKey(el) {
    return el ? el.id || (el.getAttribute && el.getAttribute("data-fk")) || "" : "";
  }

  /* ---------- flow states (pure): the readiness check and the Start flow ----------
   * The page keeps one small value per flow and draws from it. Nothing is read back from the DOM to decide what to do. */
  const CHECK_IDLE = Object.freeze({ status: "idle", kind: "", token: 0 });
  /** A check starts: returns the new state, or null when one that must not be overlapped is already running.
   *  The free quick check (kind "quick") may be replaced by a full one; a full check is never replaced. Every start gets a new token. */
  function checkBegin(c, kind) {
    const cur = c || CHECK_IDLE;
    if (cur.status === "running" && !(cur.kind === "quick" && kind === "full")) return null;
    return { status: "running", kind: kind === "full" ? "full" : "quick", token: cur.token + 1 };
  }
  /** A check answered with this token. accept is false for an answer that is not the current check (it was replaced); drop it. */
  function checkEnd(c, token) {
    const cur = c || CHECK_IDLE;
    if (cur.status !== "running" || cur.token !== token) return { accept: false, state: cur };
    return { accept: true, state: { status: "idle", kind: "", token: cur.token } };
  }
  const checkRunning = (c) => !!c && c.status === "running";

  const START_IDLE = Object.freeze({ status: "idle", planId: "" });
  // Which status may follow which. "gate" waits for the person (Check again, Start anyway, Cancel), so a new start may begin from it.
  const START_NEXT = {
    idle: ["saving"],
    saving: ["gate", "reviewing", "starting", "idle"],
    gate: ["saving", "idle"],
    reviewing: ["starting", "idle"],
    starting: ["idle"],
  };
  /** Move the Start flow to a status. Returns the new state, or null when that move is not allowed (a second click while one start is under way). */
  function startNext(s, to, planId) {
    const cur = s || START_IDLE;
    if (!(START_NEXT[cur.status] || []).includes(to)) return null;
    if (to === "idle") return START_IDLE;
    return { status: to, planId: planId != null ? planId : cur.planId };
  }
  /** Are the Start buttons held off by a start under way? (gate and idle are not busy: the person is free to press something.) */
  const startBusy = (s) => !!s && ["saving", "reviewing", "starting"].includes(s.status);

  const EDITOR_CLOSED = Object.freeze({ status: "closed", id: "", token: 0 });
  /** The plan editor starts loading plan `id` ("" = a new one). Every start and every close gets a new token. */
  const editorBegin = (e, id) => ({ status: "loading", id: id || "", token: ((e || EDITOR_CLOSED).token || 0) + 1 });
  /** The files and text of that plan have arrived. Returns the open state, or null when the editor was closed or moved to another plan meanwhile. */
  const editorLoaded = (e, token) => (e && e.status === "loading" && e.token === token ? { ...e, status: "open" } : null);
  const editorClose = (e) => ({ status: "closed", id: "", token: ((e || EDITOR_CLOSED).token || 0) + 1 });

  const api = {
    EDITOR_CLOSED,
    editorBegin,
    editorLoaded,
    editorClose,
    CHECK_IDLE,
    checkBegin,
    checkEnd,
    checkRunning,
    START_IDLE,
    startNext,
    startBusy,
    waitingCalls,
    WAIT_DAYS,
    stopSteps,
    aiMode,
    blockedBy,
    startPaths,
    whoParts,
    nextText,
    formatWhen,
    greeting,
    nextWhen,
    practiceTarget,
    practiceLabel,
    composer,
    askStatus,
    canSkipSummary,
    niceFix,
    issueText,
    plainText,
    startState,
    keySym,
    keyName,
    keyRelated,
    focusKey,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WingmanHome = api;
})(typeof window !== "undefined" ? window : globalThis);
