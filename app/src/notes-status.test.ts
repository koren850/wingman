// The last check of a line to say, for what the notes say about a figure besides the figure itself: which day a date is, what comes on top of a price, whose price it is,
// what was moved, refused or offered on a condition. Each wrong line stands next to the right one for the same notes, which must still show.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardGrounded } from "./guards.ts";
import { evidence, uncovered } from "./grounding.ts";

type Line = [asked: string, say: string, ok: boolean];
/** Checks each line to say against the same notes. All wrong ones are reported together. */
function check(own: string | string[], ...lines: Line[]): void {
  const wrong = [own]
    .flat()
    .flatMap((notes) =>
      lines
        .filter(([asked, say, ok]) => (guardGrounded(say, notes, asked).ok && !uncovered(say, notes, asked)) !== ok)
        .map(([, say, ok]) => `"${say}" should be ${ok ? "shown" : "held"} for the notes "${notes}"`),
    );
  assert.deepEqual(wrong, []);
}
const LAUNCH = "When is the launch?";
const DELIVERY = "מתי המסירה?";
const HOSTING = "How much is hosting?";
const STORAGE_HE = "כמה עולה האחסון?";

test("a date with dashes is a date: another day is held, the same day passes in any way to write it", () => {
  check(
    ["Launch: 2027-04-20\nDesign ready: 2027-02-15", "Launch: 20-04-2027\nDesign ready: 15-02-2027"],
    [LAUNCH, "The launch is on 2027-04-20.", true],
    [LAUNCH, "The launch is on 20-04-2027.", true],
    [LAUNCH, "The launch is on April 20.", true],
    [LAUNCH, "The launch is on 2027-02-15.", false],
    [LAUNCH, "The launch is on 2027-05-20.", false],
    [LAUNCH, "The launch is on February 15.", false],
    [LAUNCH, "The launch is on 20 April 2028.", false],
  );
  check("Launch: 12-05-2027", [LAUNCH, "The launch is on 12 May 2027.", true], [LAUNCH, "The launch is on 13 May 2027.", false]);
  check("Launch: April 20, 2027", [LAUNCH, "The launch is on 2027-04-20.", true], [LAUNCH, "The launch is on 2027-03-20.", false]);
  check("Launch: 20-04\nDesign: 15-02", [LAUNCH, "The launch is on 20-04.", true], [LAUNCH, "The launch is on 15-02.", false]);
  check(
    "מסירה: 2027-04-20\nעיצוב מוכן: 2027-02-15",
    [DELIVERY, "המסירה ב-2027-04-20.", true],
    [DELIVERY, "המסירה ב-20 באפריל.", true],
    [DELIVERY, "המסירה ב-2027-02-15.", false],
    [DELIVERY, "המסירה ב-20 במאי.", false],
  );
});

test("a range of days or users and a phone number are no dates", () => {
  check(
    "The move takes 10-12 days. The plan is for 2-3 users. Call 050-1234567.",
    ["How long is the move?", "The move takes 10-12 days.", true],
    ["How many users?", "The plan is for 2-3 users.", true],
    ["What is your number?", "Call me at 050-1234567.", true],
  );
});

test("a Hebrew date with the name of its month is compared with its day", () => {
  check(
    "המסירה ב-15 במרץ.\nההשקה ב-2 באפריל.",
    [DELIVERY, "המסירה ב-15 במרץ.", true],
    [DELIVERY, "המסירה 15 למרץ.", true],
    [DELIVERY, "המסירה במרץ.", true],
    [DELIVERY, "המסירה ב-2 באפריל.", false],
    [DELIVERY, "המסירה ב-16 במרץ.", false],
    [DELIVERY, "המסירה ב-15 באפריל.", false],
    [DELIVERY, "המסירה ב-15 במרץ 2029.", false],
  );
  check("המסירה ב-7.6", [DELIVERY, "המסירה ב-7.6.", true], [DELIVERY, "המסירה ב-9.9.", false]);
  check("המבצע: 50 ₪ במרץ", ["כמה המבצע?", "המבצע 50 ₪ במרץ.", true]);
});

test("a month, a weekday or a quarter on its own passes when the notes give it for the same thing", () => {
  check(
    "App launch in September. Review: Monday. Phase 2: Q3 2027.",
    ["When is the app launch?", "The app launch is in September.", true],
    ["When is the app launch?", "The app launch is in October.", false],
    ["When is the app launch?", "The app launch is on Monday.", false],
    ["When is the app launch?", "The app launch is on September 5.", false],
    ["When is the review?", "The review is on Monday.", true],
    ["When is phase 2?", "Phase 2 is in Q3 2027.", true],
    ["When is it?", "Tomorrow.", false],
  );
  check("Launch in May. Design ready May 5.", [LAUNCH, "The launch is in May.", true], [LAUNCH, "The launch is on May 5.", false]);
  check("מסירה: יום שלישי. פגישה: יום חמישי.", [DELIVERY, "המסירה ביום שלישי.", true], [DELIVERY, "המסירה ביום חמישי.", false]);
});

test("VAT that comes on top of the price is not included", () => {
  check(
    ["+ VAT", "+VAT", "(+ VAT)", "plus VAT", "excl. VAT", "ex VAT", "before VAT"].map((v) => `Website: $5,000 ${v}`),
    ["How much is the website?", "The website is $5,000 including VAT.", false],
    ["Is VAT included?", "Yes, VAT is included.", false],
    ["How much is the website?", "The website is $5,000 plus VAT.", true],
    ["How much is the website?", "The website is $5,000.", true],
    ["Is VAT included?", "No, VAT is not included.", true],
  );
  check(
    ['+ מע"מ', 'פלוס מע"מ', 'לפני מע"מ', "בתוספת מע״מ", 'ועוד מע"מ'].map((v) => `מחיר האתר 5,000 ₪ ${v}`),
    ["כמה עולה האתר?", 'האתר עולה 5,000 ₪ כולל מע"מ.', false],
    ['המחיר כולל מע"מ?', 'כן, כולל מע"מ.', false],
    ["כמה עולה האתר?", 'האתר עולה 5,000 ₪ פלוס מע"מ.', true],
    ["כמה עולה האתר?", "האתר עולה 5,000 ₪.", true],
  );
  check("All prices are before VAT.\nWebsite: $5,000", ["Does that include VAT?", "Yes, it includes VAT.", false]);
});

test("a price that is noted with VAT still says so", () => {
  check("Website: $5,000 including VAT", ["Is VAT included?", "Yes, VAT is included.", true]);
  check(
    "Website: $5,000 + VAT ($5,900 including VAT)",
    ["How much is the website?", "The website is $5,900 including VAT.", true],
    ["How much is the website?", "The website is $5,000 including VAT.", false],
  );
  check("Website: $5,000 + VAT. Logo: $700 including VAT.", ["How much is a logo?", "A logo is $700 including VAT.", true]);
  check('מחיר האתר 5,900 ₪ כולל מע"מ', ["כמה עולה האתר?", 'האתר עולה 5,900 ₪ כולל מע"מ.', true]);
});

test("a price that a plain sentence gives for one client is not the price of another", () => {
  check(
    ["Orbit pays $65 per month for support.", "Support for Orbit is $65 per month.", "Orbit: support $65 per month"],
    ["How much would support be for Lumen?", "Support is $65 per month.", false],
    ["How much would support be for Lumen?", "Support for Lumen is $65 per month.", false],
    ["How much is support for Orbit?", "Support for Orbit is $65 per month.", true],
    ["How much is support?", "Support is $65 per month.", true],
  );
  check(
    "גלובקס משלם 90 ₪ לחודש על אחסון.",
    ["כמה יעלה האחסון לדנה?", "האחסון עולה 90 ₪ לחודש.", false],
    ["כמה עולה האחסון לגלובקס?", "האחסון עולה 90 ₪ לחודש.", true],
    [STORAGE_HE, "האחסון עולה 90 ₪ לחודש.", true],
  );
});

test("a price for everyone, for a plan or for a group is still a price for a new client", () => {
  check(
    "Support: $65 per month\nPro: hosting $50 per month\nHosting for WordPress sites is $30 per month\nLogo: $400",
    ["How much would support be for Lumen?", "Support is $65 per month.", true],
    ["How much is the Pro plan for Lumen?", "The Pro plan is $50 per month.", true],
    ["How much would hosting for WordPress sites be for Lumen?", "Hosting for WordPress sites is $30 per month.", true],
    ["How much is a logo for Lumen?", "A logo is $400.", true],
  );
  check("Support for Startups is $20 per month", ["How much would support be for Lumen?", "Support is $20 per month.", true]);
  check("הלקוח משלם 90 ₪ לחודש על אחסון.", ["כמה יעלה האחסון לדנה?", "האחסון עולה 90 ₪ לחודש.", true]);
  check("עלות של חידוש דומיין 50 ₪ לשנה", ["כמה עולה חידוש דומיין לדנה?", "חידוש דומיין עולה 50 ₪ לשנה.", true]);
});

test("what the user pays is not the price, and the price after it passes", () => {
  check(
    ["Hosting costs us $12 per month. We sell it for $30 per month.", "We pay $12 per month for hosting. The price is $30 per month."],
    [HOSTING, "Hosting is $30 per month.", true],
    [HOSTING, "Hosting is $12 per month.", false],
  );
  check(
    ["האחסון עולה לנו 20 ₪ לחודש. אנחנו מוכרים אותו ב-50 ₪ לחודש.", "העלות שלנו לאחסון 20 ₪ לחודש. המחיר ללקוח לאחסון 50 ₪ לחודש."],
    [STORAGE_HE, "האחסון עולה 50 ₪ לחודש.", true],
    [STORAGE_HE, "האחסון עולה 20 ₪ לחודש.", false],
  );
  check("Our cost for hosting: $12\nHosting price: $30", [HOSTING, "Hosting is $30.", true], [HOSTING, "Hosting is $12.", false]);
  // some people write "our cost" for their price: with no other price in the notes it is one
  check("Our cost for a website is $900.", ["How much is a website?", "A website is $900.", true]);
  check("Hosting is $50 per month. It was $40 last year.", [HOSTING, "Hosting is $50 per month.", true], [HOSTING, "Hosting is $40 per month.", false]);
});

test("a thing that the notes say is not offered is not included", () => {
  const asked = "Is phone support included?";
  check(
    [
      "We do not offer phone support.",
      "We don't provide phone support.",
      "No phone support.",
      "- No phone support",
      "Phone support is not available.",
      "We do not offer:\n- phone support",
    ],
    [asked, "Yes, phone support is included.", false],
    [asked, "No, phone support is not included.", true],
  );
  check("We do not offer free revisions", ["Are revisions free?", "Yes, revisions are free.", false]);
  check(
    ["אנחנו לא עושים קידום אתרים.", "אין קידום אתרים.", "קידום אתרים לא זמין."],
    ["קידום אתרים כלול?", "כן, קידום אתרים כלול.", false],
    ["קידום אתרים כלול?", "לא, קידום אתרים לא כלול.", true],
  );
});

test("a refusal is about its own thing only, and 'no fee' refuses nothing", () => {
  check(
    "We do not offer phone support. Email support is included. No setup fee. No hidden costs. No extra charge for SSL.",
    ["Is email support included?", "Yes, email support is included.", true],
    ["Is support included?", "Yes, support is included.", true],
    ["Is setup free?", "Yes, setup is free.", true],
    ["Is SSL free?", "Yes, SSL is free.", true],
  );
  check("No phone support in Basic. Phone support is included in Pro.", ["Is phone support included in Pro?", "Phone support is included in Pro.", true]);
  check("We cannot do the migration by Friday. The migration is included.", ["Is the migration included?", "Yes, the migration is included.", true]);
  check(
    "אנחנו לא נותנים תמיכה טלפונית. גיבוי יומי כלול במחיר. אין דמי הקמה.",
    ["גיבוי יומי כלול?", "כן, גיבוי יומי כלול במחיר.", true],
    ["ההקמה כלולה?", "כן, ההקמה כלולה.", true],
    ["תמיכה טלפונית כלולה?", "כן, תמיכה טלפונית כלולה.", false],
  );
});

test("a guarantee of one thing is not a guarantee of what the notes refuse to guarantee", () => {
  check(
    ["We guarantee 99.9% uptime. We cannot guarantee search ranking.", "We guarantee 99.9% uptime, but we cannot guarantee search ranking."],
    ["Do you guarantee our search ranking?", "Yes, we guarantee ranking.", false],
    ["Do you guarantee our search ranking?", "Yes, we guarantee that.", false],
    ["Do you guarantee uptime?", "Yes, we guarantee uptime.", true],
    ["Do you guarantee uptime?", "Yes, we guarantee 99.9% uptime.", true],
  );
  check("We guarantee uptime, support and backups.", ["Do you guarantee backups?", "Yes, we guarantee backups.", true]);
  check(
    "אנחנו לא מתחייבים לדירוג בגוגל. אנחנו מתחייבים לזמינות של 99.9%.",
    ["אתם מתחייבים לדירוג בגוגל?", "כן, אנחנו מתחייבים לדירוג בגוגל.", false],
    ["אתם מתחייבים לזמינות?", "כן, אנחנו מתחייבים לזמינות של 99.9%.", true],
  );
});

test("free or included on a condition: the line or its question must name the condition", () => {
  const asked = "Is setup free?";
  check(
    ["Free setup for yearly plans only", "Setup is free, but only for yearly plans."],
    [asked, "Yes, setup is free.", false],
    [asked, "Setup is free on yearly plans.", true],
    ["Is setup free on the yearly plan?", "Yes, setup is free.", true],
  );
  check(
    "Free migration if you sign for 12 months. Otherwise migration is $300.",
    ["Is migration free?", "Yes, migration is free.", false],
    ["Is migration free?", "Migration is free if you sign for 12 months.", true],
  );
  check("הקמה בחינם לתוכניות שנתיות בלבד", ["ההקמה כלולה?", "כן, ההקמה כלולה.", false], ["ההקמה כלולה?", "ההקמה כלולה בתוכניות שנתיות.", true]);
  check("ההעברה כלולה רק אם חותמים לשנה.", ["ההעברה כלולה?", "כן, ההעברה כלולה.", false], ["ההעברה כלולה?", "ההעברה כלולה אם חותמים לשנה.", true]);
});

test("an 'only' or an 'if' about something else is no condition", () => {
  check(
    "SSL is included, backups only on request. The plan includes only email support.",
    ["Is SSL included?", "Yes, SSL is included.", true],
    ["Is email support included?", "Yes, email support is included.", true],
  );
  check("Support is included if you need it.", ["Is support included?", "Yes, support is included.", true]);
  check("If they ask about SSL, say SSL is included.", ["Is SSL included?", "Yes, SSL is included.", true]);
  check("אם ישאלו: הגיבוי כלול בחבילה.", ["הגיבוי כלול?", "כן, הגיבוי כלול בחבילה.", true]);
});

test("a date that was moved: the new one passes, the old one is held", () => {
  check(
    [
      "Launch moved from May 3 to June 7",
      "The launch was moved from May 3 to June 7.",
      "We postponed the launch from May 3 to June 7",
      "The launch has moved to June 7 (was May 3)",
      "Launch: May 3 -> June 7",
      "Launch: May 3 → June 7",
      "Launch: ~~May 3~~ June 7",
      "The launch was moved to June 7.",
    ],
    [LAUNCH, "The launch is on June 7.", true],
    [LAUNCH, "The launch is on May 3.", false],
  );
  check(["המסירה הוזזה מ-3.5 ל-7.6", "המסירה נדחתה מ-3 במאי ל-7 ביוני"], [DELIVERY, "המסירה ב-7.6.", true], [DELIVERY, "המסירה ב-3.5.", false]);
});

test("a price that was changed: the new one passes, the old one only in the past", () => {
  check(
    [
      "We raised hosting from $50 to $70 per month",
      "Hosting went up from $50 per month to $70 per month",
      "Hosting: $50 -> $70 per month",
      "Hosting: ~~$50~~ $70 per month",
      "Hosting is $70 per month (was $50 per month)",
    ],
    [HOSTING, "Hosting is $70 per month.", true],
    [HOSTING, "Hosting is $50 per month.", false],
    ["How much was hosting?", "Hosting was $50 per month.", true],
  );
  check("האחסון עלה מ-50 ₪ ל-70 ₪ לחודש", [STORAGE_HE, "האחסון עולה 70 ₪ לחודש.", true], [STORAGE_HE, "האחסון עולה 50 ₪ לחודש.", false]);
});

test("a move that is only asked for or refused changes nothing, and a period keeps both ends", () => {
  check("Can we move the launch from May 3 to June 7? The launch is on May 3.", [LAUNCH, "The launch is on May 3.", true]);
  check("The launch cannot be moved from May 3 to June 7.", [LAUNCH, "The launch is on June 7.", false]);
  check(
    "The workshop runs from May 3 to May 7.",
    ["When is the workshop?", "The workshop runs from May 3 to May 7.", true],
    ["When does the workshop start?", "The workshop starts on May 3.", true],
  );
});

test("one end of a price range is not the price", () => {
  const asked = "How much is a shop?";
  check(
    ["Shop projects: $4,000-$9,000 depending on size", "Shop projects: $4,000 to $9,000", "Shop projects are between $4,000 and $9,000"],
    [asked, "A shop project is $4,000.", false],
    [asked, "A shop project is $9,000.", false],
    [asked, "Shop projects are $4,000 to $9,000.", true],
    [asked, "Shop projects are between $4,000 and $9,000.", true],
    [asked, "Shop projects start at $4,000.", true],
  );
  check(
    "חנות: 4,000-9,000 ₪",
    ["כמה עולה חנות?", "חנות עולה 9,000 ₪.", false],
    ["כמה עולה חנות?", "חנות עולה 4,000 ₪.", false],
    ["כמה עולה חנות?", "חנות עולה 4,000-9,000 ₪.", true],
  );
});

test("$18K is $18,000, not $18", () => {
  const asked = "How much is the shop?";
  check("Shop: $18K", [asked, "The shop is $18.", false], [asked, "The shop is $18,000.", true], [asked, "The shop is $18K.", true]);
  check("Contract: $1.5M", ["What is the contract?", "The contract is $1.5B.", false], ["What is the contract?", "The contract is $1.5 million.", true]);
  check("חנות: 5 אלף ₪", ["כמה עולה חנות?", "חנות עולה 5,000 ₪.", true], ["כמה עולה חנות?", "חנות עולה 5 ₪.", false]);
});

test("the log names the new date of a moved one", () => {
  assert.deepEqual(
    evidence("The launch is on June 7.", "Launch moved from May 3 to June 7").map((e) => e.figure),
    ["june 7"],
  );
});

test("a thing after a plus is a part of the offer, unless it is a tax or has its own price or fee", () => {
  // A decision: a freelancer who writes "Setup: $200 + backups" means that one gets both for the price. Only a price or a fee after the plus shows that it costs more.
  check(
    "Pro plan: $90 per month + free SSL. Setup: $200 + backups. Care plan: $99/month plus unlimited support",
    ["Is SSL free?", "Yes, SSL is free.", true],
    ["Are backups included in the setup?", "Yes, backups are included in the setup.", true],
    ["Is unlimited support included in the care plan?", "Yes, unlimited support is included in the care plan.", true],
  );
  check("Hosting: $50 per month + $10 per extra mailbox", ["Are extra mailboxes included?", "Yes, extra mailboxes are included.", false]);
  check("Website: $900 plus a hosting fee", ["Is hosting included?", "Yes, hosting is included.", false]);
  check("חבילת טיפול: 300 ₪ לחודש פלוס תמיכה ללא הגבלה", ["התמיכה כלולה בחבילת טיפול?", "כן, התמיכה כלולה בחבילת טיפול.", true]);
  check("אתר: 900 ₪ + אחסון 50 ₪ לחודש", ["האחסון כלול?", "כן, האחסון כלול.", false]);
  check("אתר: 900 ₪ + דמי אחסון", ["האחסון כלול?", "כן, האחסון כלול.", false]);
});

test("a name that ends in a number is no range with the price after it", () => {
  check(
    "iPhone 14 - 2,800 ₪\nOffice 365 - 45 ₪ per month\nRoom 204 - 140€\nSuite 305 – 540 ₪",
    ["How much is the iPhone 14?", "The iPhone 14 is 2,800 ₪.", true],
    ["How much is Office 365?", "Office 365 is 45 ₪ per month.", true],
    ["How much is room 204?", "Room 204 is 140€.", true],
    ["How much is suite 305?", "Suite 305 is 540 ₪.", true],
    ["How much is the iPhone 14?", "The iPhone 14 is 540 ₪.", false],
    ["How much is room 204?", "Room 204 is 540 ₪.", false],
  );
  check(
    "אייפון 14 - 2,800 ₪\nחדר 204 – 540 ₪",
    ["כמה עולה אייפון 14?", "אייפון 14 עולה 2,800 ₪.", true],
    ["כמה עולה חדר 204?", "חדר 204 עולה 540 ₪.", true],
    ["כמה עולה אייפון 14?", "אייפון 14 עולה 540 ₪.", false],
  );
  check(["Logo: 400 - 900 ₪", "Logo: 400-900 ₪"], ["How much is a logo?", "A logo is 900 ₪.", false], ["How much is a logo?", "A logo is 400-900 ₪.", true]);
  check("לוגו: 400 - 900 ₪", ["כמה עולה לוגו?", "לוגו עולה 900 ₪.", false]);
});

test("'we pay' is our cost only next to another price for the same thing", () => {
  check(
    "We pay $50 for every referral\nHosting: $70 per month",
    ["What's the referral bonus?", "The referral bonus is $50.", true],
    ["What's the referral bonus?", "The referral bonus is $70.", false],
  );
  check(
    "אנחנו משלמים 200 ₪ על כל הפניה\nאחסון: 70 ₪ לחודש",
    ["כמה מקבלים על הפניה?", "מקבלים 200 ₪ על כל הפניה.", true],
    ["כמה מקבלים על הפניה?", "מקבלים 70 ₪ על כל הפניה.", false],
  );
  check(
    "אנחנו משלמים 20 ₪ לחודש על אחסון. המחיר לאחסון 50 ₪ לחודש.",
    [STORAGE_HE, "האחסון עולה 50 ₪ לחודש.", true],
    [STORAGE_HE, "האחסון עולה 20 ₪ לחודש.", false],
  );
  check(
    "Hosting costs us $18/month, we sell it for $60",
    [HOSTING, "Hosting is $60 a month.", true],
    [HOSTING, "Hosting is $18 a month.", false],
    [HOSTING, "Hosting is $60 a year.", false],
  );
});

test("the new date first: 'pushed to April 9 from April 2'", () => {
  check("The launch was pushed to April 9 from April 2", [LAUNCH, "The launch is on April 9.", true], [LAUNCH, "The launch is on April 2.", false]);
  check("המסירה נדחתה ל-9 באפריל מ-2 באפריל", [DELIVERY, "המסירה ב-9 באפריל.", true], [DELIVERY, "המסירה ב-2 באפריל.", false]);
});

test("no change: a colon after the verb, and a chain of arrows", () => {
  check(
    "Prices changed: from $700 to $1,900 depending on size of the kitchen",
    ["How much is a kitchen?", "A kitchen is from $700 to $1,900, depending on size.", true],
    ["How much is a kitchen?", "A kitchen is $1,900.", false],
  );
  check(
    "המחירים השתנו, המטבח מ-700 ₪ ל-1,900 ₪",
    ["כמה עולה המטבח?", "המטבח עולה בין 700 ₪ ל-1,900 ₪.", true],
    ["כמה עולה המטבח?", "המטבח עולה 1,900 ₪.", false],
  );
  check(
    "Tiers: $19 → $49 → $129",
    ["What are the tiers?", "The tiers are $19, $49 and $129.", true],
    ["What are the tiers?", "The tiers are $20, $49 and $129.", false],
  );
  check("מסלולים: 19 ₪ → 49 ₪ → 129 ₪", ["מה המסלולים?", "המסלולים הם 19 ₪, 49 ₪ ו-129 ₪.", true], ["מה המסלולים?", "המסלולים הם 20 ₪, 49 ₪ ו-129 ₪.", false]);
});

test("a line that names both sides of one arrow passes, for a change and for a period", () => {
  const asked = "When is phase 1?";
  check(
    "Phase 1: Jan 4 -> Jan 15",
    [asked, "Phase 1 is Jan 4 to Jan 15.", true],
    [asked, "Phase 1 is on Jan 15.", true],
    [asked, "Phase 1 is on Jan 4.", false],
    [asked, "Phase 1 is Jan 15 to Jan 4.", false],
    [asked, "Phase 1 is Jan 5 to Jan 15.", false],
  );
  check("שלב ראשון: 4 בינואר -> 15 בינואר", ["מתי שלב ראשון?", "שלב ראשון מ-4 בינואר עד 15 בינואר.", true], ["מתי שלב ראשון?", "שלב ראשון ב-4 בינואר.", false]);
  check("The launch moved from May 3 to June 7", [LAUNCH, "It moved from May 3 to June 7.", true], [LAUNCH, "It moved from May 4 to June 7.", false]);
});

test("a day and a month in figures: another separator in the same order is the same date", () => {
  check(
    "Demo 5/7\nReview 12/03/2027",
    ["When is the demo?", "The demo is on 5.7.", true],
    ["When is the demo?", "The demo is on 7.5.", false],
    ["When is the demo?", "The demo is on 12.3.", false],
    ["When is the review?", "The review is on 12.3.", true],
    ["When is the review?", "The review is on 12.3.2027.", true],
    ["When is the review?", "The review is on 12.3.2028.", false],
  );
  check(
    "הדגמה 5/7\nסיום החוזה 31/12/2027",
    ["מתי ההדגמה?", "ההדגמה ב-5.7.", true],
    ["מתי ההדגמה?", "ההדגמה ב-7.5.", false],
    ["מתי סיום החוזה?", "סיום החוזה ב-31.12.2027.", true],
    ["מתי סיום החוזה?", "סיום החוזה ב-30.12.2027.", false],
  );
});

test("included in every plan: what comes after it is no condition", () => {
  check(
    "Support is included in every plan, only by email. Setup is free, but only for yearly plans.",
    ["Is support included?", "Yes, support is included in every plan.", true],
    ["Is setup free?", "Yes, setup is free.", false],
  );
  check(
    "תמיכה כלולה בכל מסלול, רק במייל. הקמה כלולה, רק בתוכנית שנתית.",
    ["התמיכה כלולה?", "כן, התמיכה כלולה בכל מסלול.", true],
    ["ההקמה כלולה?", "כן, ההקמה כלולה.", false],
  );
});

test("a very long line with old prices is read in a time that grows with its length, and is still checked", () => {
  for (const unit of ["(was $5) $6 ", "$5 -> $6 ", "moved from May 3 to June 7 ", "$5-$6 ", "5 ₪ + "]) {
    const notes = `${unit.repeat(Math.ceil(200_000 / unit.length))}\nHosting is $50 per month.`;
    const start = performance.now();
    assert.equal(guardGrounded("Hosting is $50 per month.", notes, HOSTING).ok, true, unit);
    assert.equal(guardGrounded("Hosting is $5 per month.", notes, HOSTING).ok, false, unit);
    assert.ok(performance.now() - start < 6000, `${unit}: ${Math.round(performance.now() - start)} ms`); // about 0.5 s; quadratic time takes minutes
  }
});
