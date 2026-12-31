"use strict";
// "What's new" on Home, once after an update: up to three short lines in plain words, English and Hebrew, for the version in package.json.
// Write them with each new version (src/whats-new.test.ts fails without them). The full list belongs in CHANGELOG.md.
module.exports = {
  version: "0.0.8",
  en: [
    "New versions download by themselves, never during a call, and install with one click.",
    "The window fits any screen size, and your coming meetings are listed first.",
    "More product and company names are heard right, and quiet speakers are no longer cut up.",
  ],
  he: [
    "גרסאות חדשות יורדות לבד, אף פעם לא בזמן שיחה, ומותקנות בלחיצה אחת.",
    "החלון מתאים לכל גודל מסך, והפגישות הקרובות מופיעות ראשונות.",
    "יותר שמות של מוצרים וחברות נשמעים נכון, ומי שמדבר בשקט כבר לא נקטע.",
  ],
};
