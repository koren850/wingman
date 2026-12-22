// What "auto" means for the interface language, the same for the engine, the answer window and the menu bar.
// The app puts the system language in WINGMAN_SYSTEM_LOCALE (tray/main.cjs), so every process it starts sees it.
// Without it (a call started from a terminal) "auto" stays Hebrew, as before. An English-only call is always English.
function autoLanguage(callLanguage, locale = process.env.WINGMAN_SYSTEM_LOCALE) {
  if (callLanguage === "en") return "en";
  return locale && !/^(he|iw)(?![a-z])/i.test(locale) ? "en" : "he";
}
module.exports = { autoLanguage };
