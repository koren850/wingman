"use strict";
// "What's new" on Home, once after an update: up to three short lines in plain words, English and Hebrew, for the version in package.json.
// Write them with each new version (src/whats-new.test.ts fails without them). The full list belongs in CHANGELOG.md.
module.exports = {
  version: "0.0.7",
  en: [
    "The sound of your calls is saved on this computer, so you can listen again. You can turn it off in Settings.",
    "You can save the transcript and the meeting summary as files.",
    "Answers now use your whole notes, and show the line they come from.",
  ],
  he: [
    "הקול של השיחות נשמר במחשב הזה, כדי שתוכל להקשיב שוב. אפשר לכבות את זה בהגדרות.",
    "אפשר לשמור את התמלול ואת סיכום הפגישה כקבצים.",
    "התשובות משתמשות עכשיו בכל ההערות שלך, ומראות את השורה שעליה הן מבוססות.",
  ],
};
